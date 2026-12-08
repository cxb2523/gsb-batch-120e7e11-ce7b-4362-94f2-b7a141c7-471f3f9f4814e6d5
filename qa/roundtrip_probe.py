#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
TerraCraft 10-round chunk streaming / save-reload / memory probe.

This is the terminal validation harness for the chunk-streaming fix. It drives
the REAL game stack (pyglet window + SceneManager + GameScene + Model +
WorldGenerator + SaveManager) either:

  * ``all``   : one process, 10 fixed round-trips. Every round moves the
                player across a sector boundary and back, digs a boundary
                block and restores it, saves the world, then reloads the save
                into a fresh Model (simulating exit/reload) and verifies the
                block snapshot is identical. Per-round visible-sector count,
                total block count and process RSS peak are recorded.
  * ``worker``: one round in a fresh process (used by ``parent`` to exercise
                real multi-process launches; round N>1 boots straight into
                the saved world through GameScene's own load path).
  * ``parent``: spawns 10 ``worker`` processes sequentially, aggregates the
                metrics and applies the 30% memory-growth / count-stability
                gates.

No third-party dependency beyond pyglet is required.

Exit code 0 means every acceptance gate passed.
"""

from __future__ import annotations

import argparse
import ctypes
import gc
import json
import math
import os
import pickle
import shutil
import sys
import threading
import time
import traceback
from ctypes import wintypes
from pathlib import Path

QA_DIR = Path(__file__).resolve().parent
REPO_DIR = QA_DIR.parent
RESULTS_DIR = QA_DIR / "results"
DEFAULT_WORKDIR = QA_DIR / ".probe-home"
SEED = 20261209
ROUNDS = 10
MEMORY_GROWTH_LIMIT = 0.30  # peak RSS round N vs round 1 must stay <= +30%

sys.path.insert(0, str(REPO_DIR))
os.chdir(str(REPO_DIR))


# ---------------------------------------------------------------------------
# Process memory sampling (Windows, no psutil dependency)
# ---------------------------------------------------------------------------

class _ProcessMemoryCounters(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("PageFaultCount", wintypes.DWORD),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


class MemoryMonitor:
    """Background RSS sampler plus per-round peak bookkeeping."""

    def __init__(self, interval=0.05):
        self.interval = interval
        self._samples: list[tuple[float, int]] = []
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._sample, daemon=True)
        self._psapi = ctypes.WinDLL("psapi.dll", use_last_error=True)
        self._kernel32 = ctypes.WinDLL("kernel32.dll", use_last_error=True)
        # Without explicit signatures the pseudo-handle (HANDLE)-1 is
        # truncated to 32 bits and GetProcessMemoryInfo fails silently.
        self._kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        self._psapi.GetProcessMemoryInfo.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(_ProcessMemoryCounters),
            wintypes.DWORD,
        ]
        self._psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        self._thread.start()

    def _read_rss_kb(self) -> int:
        pmc = _ProcessMemoryCounters()
        pmc.cb = ctypes.sizeof(_ProcessMemoryCounters)
        handle = self._kernel32.GetCurrentProcess()
        ok = self._psapi.GetProcessMemoryInfo(
            handle, ctypes.byref(pmc), pmc.cb)
        if not ok:
            return 0
        return int(pmc.WorkingSetSize // 1024)

    def _sample(self):
        while not self._stop.is_set():
            try:
                self._samples.append((time.perf_counter(), self._read_rss_kb()))
            except Exception:
                pass
            self._stop.wait(self.interval)

    def start_round(self) -> int:
        return len(self._samples)

    def end_round(self, mark: int) -> dict:
        time.sleep(0.02)
        rss_now = self._read_rss_kb()
        window = [rss for _t, rss in self._samples[mark:]] + [rss_now]
        return {"peak_rss_kb": max(window), "end_rss_kb": rss_now}

    def process_peak_kb(self) -> int:
        pmc = _ProcessMemoryCounters()
        pmc.cb = ctypes.sizeof(_ProcessMemoryCounters)
        self._psapi.GetProcessMemoryInfo(
            self._kernel32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb)
        return int(pmc.PeakWorkingSetSize // 1024)
    def stop(self):
        self._stop.set()


# ---------------------------------------------------------------------------
# Game stack construction
# ---------------------------------------------------------------------------

def setup_pyglet_window(width=960, height=640, visible=False):
    import pyglet
    import pyglet.resource
    from pyglet.gl import Config

    pyglet.resource.path = [
        str(REPO_DIR / "assets"),
        str(REPO_DIR / "assets" / "images"),
        str(REPO_DIR / "assets" / "sounds"),
    ]
    pyglet.resource.reindex()

    candidates = [
        Config(alpha_size=8, double_buffer=True, depth_size=24,
               major_version=3, minor_version=3),
        Config(alpha_size=8, double_buffer=True, depth_size=24,
               major_version=2, minor_version=1),
        None,
    ]
    window = None
    for cfg in candidates:
        try:
            if cfg is None:
                window = pyglet.window.Window(
                    width=width, height=height, visible=visible, vsync=False)
            else:
                window = pyglet.window.Window(
                    width=width, height=height, visible=visible,
                    vsync=False, config=cfg)
            break
        except Exception:
            continue
    if window is None:
        raise RuntimeError("could not create any pyglet window/config")
    return window


def build_scene(workdir: Path, window):
    """Construct the real SceneManager/GameScene with an isolated save dir."""
    import pyglet.resource
    workdir.mkdir(parents=True, exist_ok=True)
    # SaveManager.__init__ calls pyglet.resource.get_settings_path; redirect
    # it to the probe work directory before the SceneManager is created.
    pyglet.resource.get_settings_path = lambda name: str(workdir)

    from game.scenemanager import SceneManager
    sm = SceneManager(window=window)
    sm.save.save_slot = 1
    gs = sm.scenes["GameScene"]
    # Headless/hidden probe: do not touch the OS mouse capture.
    gs.set_exclusive_mouse = lambda exclusive: None
    return sm, gs


def drain_model(model, max_wait=180.0):
    """Pump the main-thread queue until background streaming settles."""
    deadline = time.time() + max_wait
    stable = 0
    last_sectors = -1
    while time.time() < deadline:
        model.process_entire_queue()
        if not model.requested and len(model.queue) == 0:
            count = len(model.sectors)
            stable = stable + 1 if count == last_sectors else 0
            last_sectors = count
            if stable >= 3:
                model.process_entire_queue()
                return True
        else:
            stable = 0
        time.sleep(0.03)
    return False


def settle_scene(gs, frames=20, dt=1 / 60):
    for _ in range(frames):
        gs.update(dt)
    return drain_model(gs.model)


def save_snapshot(model):
    return {pos: (block.name, tuple(block.tex_coords))
            for pos, block in model.snapshot_blocks().items()}


# ---------------------------------------------------------------------------
# The fixed round scenario
# ---------------------------------------------------------------------------

def top_solid_at(model, x, z, y_max=48, y_min=-8):
    for y in range(y_max, y_min - 1, -1):
        block = model.get_block((x, y, z))
        if block is not None:
            return (x, y, z), block
    return None, None


def move_x(gs, target_x: float, direction: int, frame_cap=900):
    """Fly horizontally along X using the real update/motion/collision path."""
    gs.flying = True
    gs.rotation = (90.0 if direction > 0 else -90.0, 0.0)
    gs.strafe[0] = -1  # W / forward in the current facing
    frames = 0
    while frames < frame_cap:
        gs.update(1 / 30)
        frames += 1
        x = gs.position[0]
        if direction > 0 and x >= target_x:
            break
        if direction < 0 and x <= target_x:
            break
    gs.strafe[0] = 0
    gs.dy = 0.0
    return frames, gs.position


def run_round_scenario(gs, anchor_pos, round_index, results_dir: Path | None = None):
    """One fixed round: cross the x=8 sector boundary outward, dig the border
    block, verify the adjacent sector streams, restore the block, return.

    Returns a dict of observable metrics/checks for this round.
    """
    model = gs.model
    checks = []
    detail = {}

    anchor_x = float(anchor_pos[0])
    anchor_z = float(anchor_pos[2])

    # Fly the round-trip at a safe altitude above every solid block in the
    # route columns so terrain steps/trees cannot block the fixed crossing.
    # Flight is one of the movement modes the task asks to exercise.
    outbound_target = anchor_x + 11.0  # from x~4 to x~15 (sector x=1)
    route_top = 0
    for rx in range(int(math.floor(anchor_x)), int(math.ceil(outbound_target)) + 1):
        top, _blk = top_solid_at(model, rx, int(round(anchor_z)))
        if top is not None:
            route_top = max(route_top, top[1])
    cruise_y = float(max(anchor_pos[1] + 3.0, route_top + 3.0, 12.0))
    gs.flying = True
    gs.position = (anchor_x, cruise_y, anchor_z)
    gs.dy = 0.0
    detail["cruise_y"] = cruise_y
    detail["route_top_y"] = route_top

    # --- Outbound: cross at least one sector boundary toward +X -----------
    frames_out, pos_far = move_x(gs, outbound_target, +1)
    detail["frames_out"] = frames_out
    detail["pos_far"] = tuple(round(v, 3) for v in pos_far)
    drained_far = drain_model(model)
    detail["drained_far"] = drained_far

    far_sector = sectorize_safe(pos_far)
    detail["far_sector"] = far_sector
    checks.append({
        "id": "A1-window-follows",
        "ok": far_sector in model.shown_sectors and far_sector in model.sectors,
        "detail": "far sector %s shown=%s loaded=%s" % (
            far_sector, far_sector in model.shown_sectors,
            far_sector in model.sectors),
    })

    # --- Dig a block sitting exactly on the x=8 sector border -------------
    target_pos, target_block = top_solid_at(model, 8, int(round(anchor_z)))
    if target_pos is None:
        # Fallback: any border block near the route.
        target_pos, target_block = top_solid_at(model, 8, 4)
    assert target_pos is not None, "could not find a boundary block to dig"
    target_sector = sectorize_safe(target_pos)
    neighbor_sectors = sorted({
        sectorize_safe((target_pos[0] + dx, target_pos[1] + dy, target_pos[2] + dz))
        for dx, dy, dz in [(1, 0, 0), (-1, 0, 0), (0, 1, 0),
                           (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    })
    detail["dig_target"] = [target_pos, target_block.name, target_sector]
    detail["boundary_neighbor_sectors"] = neighbor_sectors

    model.remove_block(target_pos)
    drain_model(model, max_wait=30)
    build_err_after_dig = model.last_build_error
    checks.append({
        "id": "A1-boundary-dig-rebuild",
        "ok": build_err_after_dig is None and target_sector in model._shown,
        "detail": "sector %s mesh=%s build_error=%r" % (
            target_sector, target_sector in model._shown, build_err_after_dig),
    })
    checks.append({
        "id": "A1-neighbors-present",
        "ok": all(ns in model.sectors for ns in neighbor_sectors
                  if ns in model.shown_sectors or True),
        "detail": "neighbor sectors loaded: %s" % [
            ns for ns in neighbor_sectors if ns in model.sectors],
    })

    # Restore the dug block so every round ends on the canonical world.
    model.add_block(target_pos, target_block)
    drain_model(model, max_wait=30)
    restored = model.get_block(target_pos)
    checks.append({
        "id": "round-restore",
        "ok": restored is target_block or (
            restored is not None and restored.name == target_block.name),
        "detail": "restored %s at %s" % (target_block.name, target_pos),
    })

    # --- Return to the anchor x ------------------------------------------------
    frames_back, pos_back = move_x(gs, anchor_x, -1)
    detail["frames_back"] = frames_back
    detail["pos_back"] = tuple(round(v, 3) for v in pos_back)

    # Put the player back on the exact safe anchor and let collision settle.
    gs.flying = False
    gs.rotation = (0.0, 0.0)
    gs.position = tuple(anchor_pos)
    gs.dy = 0.0
    gs._settle_player(steps=30)
    # The harness teleports the position back directly (real gameplay only
    # moves through update()); run one normal update so the frustum window
    # recomputes and the show/hide set follows the restored anchor sector.
    gs.frustum_updated = True
    gs.update(1 / 60)
    drained_home = drain_model(model)
    detail["drained_home"] = drained_home
    detail["pos_end"] = tuple(round(v, 3) for v in gs.position)

    if results_dir is not None and round_index in (1, ROUNDS):
        try:
            gs.on_draw()
            shot = results_dir / ("shot-round%02d.png" % round_index)
            import pyglet
            pyglet.image.get_buffer_manager().get_color_buffer().save(str(shot))
            detail["screenshot"] = str(shot)
        except Exception as exc:
            detail["screenshot_error"] = repr(exc)

    metrics = {
        "round": round_index,
        "block_total": model.count_blocks(),
        "visible_sectors": len(model.shown_sectors),
        "drawn_sectors": model.drawn_sector_count(),
        "loaded_sectors": len(model.sectors),
        "requested": len(model.requested),
        "queue_len": len(model.queue),
        "pending_edits": sum(len(v) for v in model.pending.values()),
        "build_error": repr(model.last_build_error) if model.last_build_error else None,
        "queue_errors": list(model.queue_errors),
        "position": [round(v, 3) for v in gs.position],
        "checks": checks,
        "detail": detail,
    }
    return metrics


def sectorize_safe(position):
    from game.utilities import sectorize
    return sectorize(position)


# ---------------------------------------------------------------------------
# Concurrency / boundary race check (A2 + A6)
# ---------------------------------------------------------------------------

def run_concurrency_check(gs):
    """Rapid duplicate requests and edits into a not-yet-loaded sector."""
    from game.world import Model
    from game.genworld import WorldGenerator
    from game.blocks import DIRT

    m2 = Model(batch=gs.batch, group=gs.block_group)
    gen2 = WorldGenerator(seed=SEED ^ 0x55)
    m2.generator = gen2
    try:
        center = gen2.generate((0, 0, 0))
        m2.register_sector(center)
        m2.show_only_sectors([
            (0, 0, 0), (1, 0, 0), (-1, 0, 0),
            (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
        ])
        # Duplicate requests must be deduped.
        m2.request_sector((1, 0, 0))
        m2.request_sector((1, 0, 0))
        # Rapid add/remove into sector (1,0,0) while it is still streaming.
        for i in range(24):
            pos = (8, 4, i % 8)
            m2.add_block(pos, DIRT)
            m2.remove_block(pos)
        ok = drain_model(m2, max_wait=60)
        pending = sum(len(v) for v in m2.pending.values())
        unique_positions = len(m2.sectors) == len(set(m2.sectors))
        shown_resource_keys = set(m2._shown.keys()) <= set(m2.shown_sectors)
        no_build_error = m2.last_build_error is None
        no_queue_errors = not m2.queue_errors
        # The deferred operations were replayed (pending map empty).
        return {
            "ok": ok and pending == 0 and unique_positions
                  and shown_resource_keys and no_build_error and no_queue_errors,
            "drained": ok,
            "sectors": sorted(m2.sectors.keys()),
            "pending_left": pending,
            "unique_sector_registration": unique_positions,
            "shown_keys_subset": shown_resource_keys,
            "build_error": repr(m2.last_build_error) if m2.last_build_error else None,
            "queue_errors": list(m2.queue_errors),
            "blocks": m2.count_blocks(),
        }
    finally:
        try:
            m2.close()
        except Exception:
            pass
        try:
            gen2.executor.shutdown(wait=True, cancel_futures=True)
        except Exception:
            pass
        gc.collect()


# ---------------------------------------------------------------------------
# Modes
# ---------------------------------------------------------------------------

def run_all(workdir: Path, results_dir: Path, rounds: int):
    results_dir.mkdir(parents=True, exist_ok=True)
    # Start from a canonical empty save so round 1 is a fresh world and the
    # per-round comparison is fully deterministic.
    shutil.rmtree(workdir, ignore_errors=True)
    workdir.mkdir(parents=True, exist_ok=True)
    monitor = MemoryMonitor()
    report = {"mode": "all", "seed": SEED, "rounds": rounds, "rows": [],
              "checks": [], "verdict": None}
    window = None
    sm = gs = None
    try:
        os.environ["TERRACRAFT_QA_SEED"] = str(SEED)
        window = setup_pyglet_window()
        sm, gs = build_scene(workdir, window)

        # Initial new-world boot through the real GameScene.update init path.
        gs.update(1 / 60)
        settle_scene(gs, frames=10)
        anchor_pos = tuple(gs.position)
        report["anchor_position"] = [round(v, 3) for v in anchor_pos]
        baseline = {
            "block_total": gs.model.count_blocks(),
            "visible_sectors": len(gs.model.shown_sectors),
            "drawn_sectors": gs.model.drawn_sector_count(),
        }
        report["baseline"] = baseline
        print("BASELINE anchor=%s %s" % (anchor_pos, baseline), flush=True)

        # A2/A6 race / dedup check (shares the GL batch/group).
        conc = run_concurrency_check(gs)
        report["concurrency_check"] = conc
        print("CONCURRENCY CHECK:", json.dumps(conc, ensure_ascii=False), flush=True)

        for r in range(1, rounds + 1):
            mark = monitor.start_round()
            row = run_round_scenario(gs, anchor_pos, r, results_dir)

            # Save the canonical world, then reload it into a fresh Model the
            # way "exit and load the same save" would (in-process equivalent).
            save_path = sm.save.save_world(
                gs.model, player_position=gs.position,
                seed=gs.model.generator.seed)
            before = save_snapshot(gs.model)

            old_model = gs.model
            old_gen = old_model.generator
            old_model.close()
            try:
                old_gen.executor.shutdown(wait=True, cancel_futures=True)
            except Exception:
                pass
            gc.collect()

            from game.world import Model
            new_model = Model(batch=gs.batch, group=gs.block_group)
            gs.model = new_model
            gs.initialized = False
            gs.sector = None
            gs.frustum_updated = True
            gs.position = (4, SECTOR_INIT_Y, 4)
            gs.dy = 0.0
            gs.update(1 / 60)  # runs the save-load init branch
            settle_scene(gs, frames=10)

            after = save_snapshot(gs.model)
            consistency = before == after
            row["save_file"] = str(save_path)
            row["save_consistency"] = consistency
            row["reload_block_total"] = gs.model.count_blocks()
            row["end"] = {
                "block_total": gs.model.count_blocks(),
                "visible_sectors": len(gs.model.shown_sectors),
                "drawn_sectors": gs.model.drawn_sector_count(),
                "loaded_sectors": len(gs.model.sectors),
            }
            row["memory"] = monitor.end_round(mark)
            report["rows"].append(row)
            print("ROUND %02d end blocks=%d visible=%d drawn=%d mem_peak=%dKB mem_end=%dKB "
                  "save_consistent=%s build_err=%s" % (
                      r, row["end"]["block_total"], row["end"]["visible_sectors"],
                      row["end"]["drawn_sectors"], row["memory"]["peak_rss_kb"],
                      row["memory"]["end_rss_kb"], consistency,
                      row["build_error"]), flush=True)

        report["process_peak_rss_kb"] = monitor.process_peak_kb()
        report["final_live_world_lists"] = len(gs.model._shown)

        # --- Gate evaluation -------------------------------------------------
        ends = [row["end"] for row in report["rows"]]
        block_values = {e["block_total"] for e in ends}
        visible_values = {e["visible_sectors"] for e in ends}
        peaks = [row["memory"]["peak_rss_kb"] for row in report["rows"]]
        ends_rss = [row["memory"]["end_rss_kb"] for row in report["rows"]]
        later_peak_max = max(peaks[1:], default=peaks[0])
        later_end_max = max(ends_rss[1:], default=ends_rss[0])
        peak_ratio = later_peak_max / max(1, peaks[0])
        end_rss_ratio = later_end_max / max(1, ends_rss[0])

        gates = [
            {"id": "A5-block-count-stable",
             "ok": len(block_values) == 1,
             "detail": "distinct block totals across rounds: %s" % sorted(block_values)},
            {"id": "A5-visible-count-stable",
             "ok": len(visible_values) == 1,
             "detail": "distinct visible counts across rounds: %s" % sorted(visible_values)},
            {"id": "A4-save-reload-consistent",
             "ok": all(row["save_consistency"] for row in report["rows"]),
             "detail": "every round snapshot matched after reload"},
            {"id": "A3-memory-growth<=30pct",
             "ok": peak_ratio <= 1 + MEMORY_GROWTH_LIMIT,
             "detail": ("round peaks KB=%s; round1=%d; max later=%d; ratio=%.3f"
                        % (peaks, peaks[0], later_peak_max, peak_ratio))},
            {"id": "A3-end-rss-growth<=30pct",
             "ok": end_rss_ratio <= 1 + MEMORY_GROWTH_LIMIT,
             "detail": "round end RSS KB=%s; ratio=%.3f" % (ends_rss, end_rss_ratio)},
            {"id": "A2-concurrency-dedup",
             "ok": bool(conc["ok"]),
             "detail": json.dumps(conc, ensure_ascii=False)},
            {"id": "no-build-errors",
             "ok": all(row["build_error"] is None and not row["queue_errors"]
                       for row in report["rows"]),
             "detail": "no sector mesh rebuild or queue operation raised"},
            {"id": "A1-round-checks",
             "ok": all(c["ok"] for row in report["rows"] for c in row["checks"]),
             "detail": "all per-round stream/dig/restore checks passed"},
        ]
        report["gates"] = gates
        report["verdict"] = "PASS" if all(g["ok"] for g in gates) else "FAIL"

        (results_dir / "all-metrics.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        write_markdown_report(report, results_dir / "all-report.md")
        print("\n==== PROBE VERDICT: %s ====" % report["verdict"], flush=True)
        for g in gates:
            print(("[PASS] " if g["ok"] else "[FAIL] ") + g["id"] + " -- " + g["detail"],
                  flush=True)
        return 0 if report["verdict"] == "PASS" else 1
    except Exception:
        traceback.print_exc()
        report["verdict"] = "ERROR"
        report["traceback"] = traceback.format_exc()
        try:
            (results_dir / "all-metrics.json").write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        return 2
    finally:
        monitor.stop()
        try:
            if window is not None:
                window.close()
        except Exception:
            pass


SECTOR_INIT_Y = 6


def run_worker(workdir: Path, out_file: Path, round_index: int):
    """One fresh-process round: boot (loading the prior save when present),
    run the fixed scenario, save, report metrics."""
    out_file.parent.mkdir(parents=True, exist_ok=True)
    monitor = MemoryMonitor()
    window = None
    try:
        os.environ.setdefault("TERRACRAFT_QA_SEED", str(SEED))
        window = setup_pyglet_window()
        sm, gs = build_scene(workdir, window)

        gs.update(1 / 60)  # init: loads saveworld1.dat for round>1
        settle_scene(gs, frames=10)
        anchor_pos = tuple(gs.position)
        boot = {
            "round": round_index,
            "boot_blocks": gs.model.count_blocks(),
            "boot_visible": len(gs.model.shown_sectors),
            "boot_position": [round(v, 3) for v in gs.position],
            "save_existed_at_boot": sm.save.has_save_game(),
        }
        print("WORKER %02d boot %s" % (round_index, boot), flush=True)

        mark = monitor.start_round()
        row = run_round_scenario(gs, anchor_pos, round_index, None)
        save_path = sm.save.save_world(
            gs.model, player_position=gs.position,
            seed=gs.model.generator.seed)
        row["memory"] = monitor.end_round(mark)
        row["process_peak_rss_kb"] = monitor.process_peak_kb()
        row["boot"] = boot

        # Read the save back independently and count persisted blocks.
        saved_blocks = None
        try:
            with open(save_path, "rb") as fh:
                payload = pickle.load(fh)
            if isinstance(payload, dict) and "__terracraft_save__" in payload:
                saved_blocks = len(payload.get("blocks", {}))
            else:
                saved_blocks = len(payload)
        except Exception as exc:
            saved_blocks = {"error": repr(exc)}
        row["saved_block_count"] = saved_blocks

        row["ok"] = (
            row["build_error"] is None
            and not row.get("queue_errors")
            and all(c["ok"] for c in row["checks"])
            and row["block_total"] > 0
        )
        out_file.write_text(json.dumps(row, ensure_ascii=False, indent=2),
                            encoding="utf-8")
        print("WORKER %02d result blocks=%d visible=%d peak=%dKB ok=%s saved=%s"
              % (round_index, row["block_total"], row["visible_sectors"],
                 row["memory"]["peak_rss_kb"], row["ok"], saved_blocks), flush=True)
        return 0 if row["ok"] else 1
    except Exception:
        traceback.print_exc()
        out_file.write_text(json.dumps(
            {"round": round_index, "ok": False,
             "traceback": traceback.format_exc()}, ensure_ascii=False, indent=2),
            encoding="utf-8")
        return 2
    finally:
        monitor.stop()
        try:
            if window is not None:
                window.close()
        except Exception:
            pass


def run_parent(workdir: Path, results_dir: Path, rounds: int):
    """Spawn `rounds` fresh worker processes and aggregate their metrics."""
    import subprocess
    results_dir.mkdir(parents=True, exist_ok=True)
    if workdir.exists():
        shutil.rmtree(workdir, ignore_errors=True)
    workdir.mkdir(parents=True, exist_ok=True)

    worker_json = []
    env = dict(os.environ)
    env["TERRACRAFT_QA_SEED"] = str(SEED)
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUNBUFFERED"] = "1"

    for r in range(1, rounds + 1):
        out = results_dir / ("worker-r%02d.json" % r)
        log = results_dir / ("worker-r%02d.log" % r)
        cmd = [sys.executable, str(Path(__file__).resolve()), "worker",
               "--round", str(r), "--workdir", str(workdir),
               "--out", str(out)]
        print("PARENT launching worker %d/%d: %s" % (r, rounds, cmd), flush=True)
        with open(log, "wb") as logf:
            proc = subprocess.run(cmd, cwd=str(REPO_DIR), env=env,
                                  stdout=logf, stderr=subprocess.STDOUT,
                                  timeout=600)
        print("PARENT worker %d exit=%d" % (r, proc.returncode), flush=True)
        if out.exists():
            worker_json.append(json.loads(out.read_text(encoding="utf-8")))
        else:
            worker_json.append({"round": r, "ok": False, "missing_output": True})

    table = []
    for row in worker_json:
        mem = row.get("memory", {})
        table.append({
            "round": row.get("round"),
            "block_total": row.get("block_total"),
            "visible_sectors": row.get("visible_sectors"),
            "drawn_sectors": row.get("drawn_sectors"),
            "peak_rss_kb": mem.get("peak_rss_kb"),
            "process_peak_rss_kb": row.get("process_peak_rss_kb"),
            "saved_block_count": row.get("saved_block_count"),
            "ok": row.get("ok"),
        })

    block_values = {t["block_total"] for t in table}
    visible_values = {t["visible_sectors"] for t in table}
    peaks = [t["peak_rss_kb"] or 0 for t in table]
    proc_peaks = [t["process_peak_rss_kb"] or 0 for t in table]
    gates = [
        {"id": "worker-all-ok", "ok": all(t["ok"] for t in table),
         "detail": "every worker scenario self-check passed"},
        {"id": "A5-block-count-stable", "ok": len(block_values) == 1,
         "detail": "distinct block totals: %s" % sorted(block_values)},
        {"id": "A5-visible-count-stable", "ok": len(visible_values) == 1,
         "detail": "distinct visible counts: %s" % sorted(visible_values)},
        {"id": "A3-child-peak-growth<=30pct",
         "ok": bool(peaks) and max(peaks[1:], default=peaks[0]) <= peaks[0] * (1 + MEMORY_GROWTH_LIMIT),
         "detail": "sampled peaks KB=%s ratio=%.3f" % (
             peaks, (max(peaks[1:], default=peaks[0]) / max(1, peaks[0])) if peaks else 0)},
        {"id": "A3-process-peak-growth<=30pct",
         "ok": bool(proc_peaks) and max(proc_peaks[1:], default=proc_peaks[0]) <= proc_peaks[0] * (1 + MEMORY_GROWTH_LIMIT),
         "detail": "lifetime peaks KB=%s ratio=%.3f" % (
             proc_peaks, (max(proc_peaks[1:], default=proc_peaks[0]) / max(1, proc_peaks[0])) if proc_peaks else 0)},
    ]
    verdict = "PASS" if all(g["ok"] for g in gates) else "FAIL"
    report = {"mode": "parent", "seed": SEED, "rounds": rounds,
              "table": table, "gates": gates, "verdict": verdict}
    (results_dir / "parent-metrics.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    write_markdown_report(report, results_dir / "parent-report.md", mode="parent")
    print("\n==== PARENT VERDICT: %s ====" % verdict, flush=True)
    for t in table:
        print("R%02d blocks=%s visible=%s peak=%sKB procpeak=%sKB ok=%s" % (
            t["round"], t["block_total"], t["visible_sectors"],
            t["peak_rss_kb"], t["process_peak_rss_kb"], t["ok"]), flush=True)
    for g in gates:
        print(("[PASS] " if g["ok"] else "[FAIL] ") + g["id"] + " -- " + g["detail"],
              flush=True)
    return 0 if verdict == "PASS" else 1


def write_markdown_report(report: dict, path: Path, mode: str = "all"):
    lines = ["# TerraCraft 10-round probe report (%s)" % mode, "",
             "- seed: `%s`" % report.get("seed"),
             "- rounds: %s" % report.get("rounds"),
             "- verdict: **%s**" % report.get("verdict"), ""]
    if mode == "all":
        lines += [
            "## Per-round metrics (post save/reload settle)", "",
            "| Round | Blocks | Visible sectors | Drawn lists | Loaded sectors | RSS peak (KB) | RSS end (KB) | Save/reload identical |",
            "|---:|---:|---:|---:|---:|---:|---:|:---:|",
        ]
        for row in report["rows"]:
            end = row["end"]
            mem = row["memory"]
            lines.append("| {r} | {b} | {v} | {d} | {s} | {p} | {e} | {c} |".format(
                r=row["round"], b=end["block_total"], v=end["visible_sectors"],
                d=end["drawn_sectors"], s=end["loaded_sectors"],
                p=mem["peak_rss_kb"], e=mem["end_rss_kb"],
                c="yes" if row["save_consistency"] else "NO"))
        lines += ["", "Process lifetime peak RSS: **%s KB**"
                  % report.get("process_peak_rss_kb"), "",
                  "## Gates", ""]
        for g in report["gates"]:
            lines.append("- [%s] **%s** — %s" % (
                "x" if g["ok"] else " ", g["id"], g["detail"]))
        cc = report.get("concurrency_check")
        if cc:
            lines += ["", "## Concurrency / boundary check", "",
                      "```json", json.dumps(cc, ensure_ascii=False, indent=2), "```"]
    else:
        lines += ["## Per-worker-process metrics", "",
                  "| Round | Blocks | Visible | Drawn | RSS sampled peak (KB) | Process peak (KB) | Saved blocks | OK |",
                  "|---:|---:|---:|---:|---:|---:|---:|:---:|"]
        for t in report["table"]:
            lines.append("| {r} | {b} | {v} | {d} | {p} | {pp} | {s} | {ok} |".format(
                r=t["round"], b=t["block_total"], v=t["visible_sectors"],
                d=t["drawn_sectors"], p=t["peak_rss_kb"],
                pp=t["process_peak_rss_kb"], s=t["saved_block_count"],
                ok="yes" if t["ok"] else "NO"))
        lines += ["", "## Gates", ""]
        for g in report["gates"]:
            lines.append("- [%s] **%s** — %s" % (
                "x" if g["ok"] else " ", g["id"], g["detail"]))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description="TerraCraft streaming probe")
    sub = parser.add_subparsers(dest="mode")

    p_all = sub.add_parser("all", help="run 10 in-process rounds")
    p_all.add_argument("--workdir", default=str(DEFAULT_WORKDIR))
    p_all.add_argument("--results", default=str(RESULTS_DIR))
    p_all.add_argument("--rounds", type=int, default=ROUNDS)

    p_worker = sub.add_parser("worker", help="run one round in a fresh process")
    p_worker.add_argument("--round", type=int, required=True)
    p_worker.add_argument("--workdir", required=True)
    p_worker.add_argument("--out", required=True)

    p_parent = sub.add_parser("parent", help="spawn 10 worker processes")
    p_parent.add_argument("--workdir", default=str(QA_DIR / ".parent-home"))
    p_parent.add_argument("--results", default=str(RESULTS_DIR))
    p_parent.add_argument("--rounds", type=int, default=ROUNDS)

    args = parser.parse_args(argv)
    if args.mode == "all":
        return run_all(Path(args.workdir), Path(args.results), args.rounds)
    if args.mode == "worker":
        return run_worker(Path(args.workdir), Path(args.out), args.round)
    if args.mode == "parent":
        return run_parent(Path(args.workdir), Path(args.results), args.rounds)
    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

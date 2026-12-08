# TerraCraft QA — 10-round streaming / save-reload / memory probe

This directory contains the terminal validation harness for the chunk
streaming, boundary completion, save consistency and display-resource
lifecycle fixes in `game/`.

## Run it

From the repository root (Git Bash on Windows; the runner also works on
Linux/macOS with a Python that has `pyglet==2.1.19`):

```bash
# One process, 10 fixed round-trips (move across a sector boundary and back,
# dig a boundary block and restore it, save, reload into a fresh Model,
# compare snapshots, sample RSS per round).
bash qa/run_probe.sh all

# Ten fresh worker processes (one per round), each booting the real
# SceneManager/GameScene from the shared save slot; aggregates cross-process
# memory peaks and count stability.
bash qa/run_probe.sh parent
```

The runner prefers an existing virtualenv that already has pyglet (including
the sibling `../run/venv` used during development), otherwise it creates
`qa/.venv` and installs `pyglet==2.1.19`. You can also point it at a specific
interpreter with `PYTHON=/path/to/python bash qa/run_probe.sh all`.

Direct invocation:

```bash
python qa/roundtrip_probe.py all
python qa/roundtrip_probe.py parent
python qa/roundtrip_probe.py worker --round 1 \
    --workdir qa/.probe-home --out qa/results/worker-r01.json
```

A fixed seed (`TERRACRAFT_QA_SEED`, default `20261209`) makes the scripted
world deterministic; normal play never sets that environment variable.

## What each round does

1. Boots the **real** `pyglet` window + `SceneManager` + `GameScene` stack
   (hidden window is enough — GL context and vertex-list creation are real).
2. Pumps the main-thread queue until background streaming settles.
3. Flies along +X across the `x = 8` sector boundary into the next sector,
   verifies the far sector is in the shown set and loaded.
4. Digs the topmost solid block on the `x = 8` border through the real
   `Model.remove_block` path, drains, and checks the sector mesh rebuilds
   without error and the adjacent sectors are present.
5. Restores the dug block (canonical world at every round end).
6. Flies back to the anchor and lets collision settle the player.
7. Records **block total** (`Model.count_blocks`), **visible sector count**
   (`len(Model.shown_sectors)`), drawn vertex lists, loaded sectors and the
   round's process RSS peak/end (Win32 `GetProcessMemoryInfo` sampler).
8. Saves with `SaveManager` (versioned atomic pickle with seed + player
   position), then reloads the save into a brand-new `Model` — the in-process
   equivalent of "exit and load the same save" — and asserts the normalized
   block snapshot is identical.

A separate concurrency check fires duplicate `request_sector` calls and
rapid add/remove edits at a sector that is still generating, and asserts
single registration, pending-edit replay, no queue/build errors and that
every shown sector has at most one display resource.

## Acceptance gates (mirrors the task contract A1–A6)

- `A1-window-follows` / `A1-boundary-dig-rebuild` / `A1-neighbors-present`
- `A2-concurrency-dedup`
- `A3-memory-growth<=30pct` and `A3-end-rss-growth<=30pct`
  (later round peak RSS vs round 1 must not grow more than 30%)
- `A4-save-reload-consistent`
- `A5-block-count-stable` / `A5-visible-count-stable`
- `no-build-errors` / `no-queue-errors`

## Outputs

- `qa/results/all-metrics.json` / `all-report.md` — per-round table + gates
  for the in-process run.
- `qa/results/parent-metrics.json` / `parent-report.md` — the 10-process run.
- `qa/results/worker-r%02d.json` and `worker-r%02d.log` — per-process data.
- `qa/results/shot-round01.png`, `shot-round10.png` — rendered frames.
- `qa/results/console-*.log` — full console output via the runner (git-ignored
  by the repository's `*.log` rule).

The probe exits `0` only when every gate passes.

## Recorded validation on this machine (Windows 11, Python 3.12, pyglet 2.1.19, Intel GL 4.6)

Deterministic seed `20261209`, isolated save home, hidden real GL window.

**`all` mode — one process, 10 rounds with save → fresh-Model reload each round**
(`qa/results/all-report.md`):

| Metric | Round 1 | Rounds 2–10 | Gate | Result |
|---|---:|---:|---|---|
| Block total after round end | 35,972 | 35,972 every round | identical | PASS |
| Visible sectors | 565 | 565 every round | identical | PASS |
| Drawn vertex lists | 209 | 209 every round | — | stable |
| Round RSS peak (KB) | 416,456 | 395,000–469,816 | max later / r1 ≤ 1.30 → **1.128** | PASS |
| Round-end RSS (KB) | 379,296 | 369,852–391,660 | ratio **1.033** | PASS |
| Save snapshot == post-reload snapshot | yes | yes every round | A4 | PASS |
| Concurrency/dedup check | ok (7 sectors, 0 pending, 0 errors) | — | A2/A6 | PASS |

**`parent` mode — 10 independent OS processes launched sequentially**
(`qa/results/parent-report.md`); workers 2–10 boot through the real
`GameScene` save-load path on the shared slot:

| Metric | R1 | R2–R10 | Gate | Result |
|---|---:|---:|---|---|
| Block total | 35,972 | 35,972 ×9 | identical | PASS |
| Visible sectors | 565 | 565 ×9 | identical | PASS |
| Sampled RSS peak (KB) | 245,404 | 246,220–269,952 | ratio **1.100** | PASS |
| Process lifetime peak (KB) | 255,812 | 257,784–281,116 | ratio **1.099** | PASS |
| Worker exit / self-check | 0 / ok | 0 / ok ×9, no tracebacks | A1–A6 | PASS |

A separate headless input check drove the real `GameScene.on_mouse_press`
and `on_key_press` handlers: left-click removed the focused sand block
(29,984 → 29,983), right-click placed one (→ 29,984), number-key/Tab/Space/F5
handlers behaved correctly, and `main.py` was launched from a terminal and
stayed alive through menu/resize with no traceback.

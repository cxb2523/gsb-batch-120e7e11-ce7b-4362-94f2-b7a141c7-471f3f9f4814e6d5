//! Headless mining-chain harness.
//!
//! Drives the same world_6 scenario as `front/mining/index.js` (same blueprints,
//! jobs, geometry parameters and frame = `Gravithrust::ticks()` = 32 sub-ticks),
//! records per-frame stage timings and per-warehouse material totals, and checks
//! the invariants called out in the task.
//!
//! This module is intentionally written against the *existing* public/crate
//! surface so the exact same file can be compiled against the pristine baseline
//! (for before/after measurement) and the fixed tree.

use crate::blueprint::Blueprint;
use crate::blueprint::RawBlueprint;
use crate::blueprint::load_raw_blueprint;
use crate::gravithrust::Gravithrust;
use crate::job::Job;
use crate::math::Vector;
use crate::particle::QuantityKind;
use serde_json;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

const DIAMETER: f32 = 0.0025;
const SUB_STEPS: usize = 32; // 16*2*1 as in front/mining/index.js
const GRID_SIDE: u32 = 128;

fn root_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn report_dir() -> PathBuf {
    match std::env::var("MINING_REPORT_DIR") {
        Ok(p) => PathBuf::from(p),
        Err(_) => PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../reports"),
    }
}

fn label() -> String {
    std::env::var("MINING_LABEL").unwrap_or_else(|_| "run".to_string())
}

/// Tiny deterministic LCG so scenario start positions are identical in every
/// process / every round (the browser world_6 uses Math.random here).
struct Lcg(u64);
impl Lcg {
    fn new(seed: u64) -> Self {
        Lcg(seed)
    }
    fn next_f32(&mut self) -> f32 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) as u32 as f32) / (1u32 << 31) as f32
    }
    /// Position in [lo, hi) matching `Math.random()*(hi-lo)+lo`.
    fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + self.next_f32() * (hi - lo)
    }
}

struct Group {
    label: String,
    pids: Vec<usize>,
}

pub(crate) struct Scenario {
    pub(crate) g: Gravithrust,
    groups: Vec<Group>,
    ship_labels: Vec<String>,
}

fn load_blueprint(root: &PathBuf, name: &str) -> Blueprint {
    let yml = fs::read_to_string(root.join("resources/blueprint").join(format!("{name}.yml")))
        .unwrap_or_else(|e| panic!("read blueprint {name}: {e}"));
    let raw: RawBlueprint = serde_yaml::from_str(&yml).unwrap_or_else(|e| panic!("parse {name}: {e}"));
    load_raw_blueprint(&raw, DIAMETER)
}

fn load_job(root: &PathBuf, name: &str) -> Job {
    let json = fs::read_to_string(root.join("resources/job").join(format!("{name}.json")))
        .unwrap_or_else(|e| panic!("read job {name}: {e}"));
    serde_json::from_str(&json).unwrap_or_else(|e| panic!("parse job {name}: {e}"))
}

fn add_structure(g: &mut Gravithrust, bp: &Blueprint, label: &str, x: f32, y: f32, groups: &mut Vec<Group>) {
    let pids = g.add_structure_internal(bp, Vector { x, y }, None);
    groups.push(Group {
        label: label.to_string(),
        pids,
    });
}

fn add_ship(
    g: &mut Gravithrust,
    bp: &Blueprint,
    root: &PathBuf,
    job_name: &str,
    label: &str,
    x: f32,
    y: f32,
    groups: &mut Vec<Group>,
    ship_labels: &mut Vec<String>,
) {
    let sid = g.add_ship_internal(bp, Vector { x, y });
    let job = load_job(root, job_name);
    g.set_job_internal(sid, job);
    let pids = g.ships_more[sid].pids.clone();
    groups.push(Group {
        label: label.to_string(),
        pids,
    });
    ship_labels.push(label.to_string());
}

/// Build the deterministic world_6 scenario. `pos_seed` only perturbs the two
/// luciole start positions; the canonical report uses a fixed seed.
pub(crate) fn build_scenario(pos_seed: u64, collector_pairs: usize) -> Scenario {
    let root = root_dir();
    let mut g = Gravithrust::new(
        DIAMETER,
        SUB_STEPS,
        0.000000004, // max_rotation_speed
        GRID_SIDE,
        0.00001, // max_speed_at_target
        0.0001,  // forward_max_speed
        30.0,    // forward_max_angle
        35.0,    // slow_down_max_angle
        0.00025, // slow_down_max_speed_to_target_ratio
        0.00005, // booster_acceleration
    );

    let coal_ast = load_blueprint(&root, "coal_asteroid");
    let coal_dep = load_blueprint(&root, "coal_depot");
    let iron_ast = load_blueprint(&root, "iron_asteroid");
    let iron_dep = load_blueprint(&root, "iron_ore_depot");
    let coal_col = load_blueprint(&root, "coal_collector");
    let iron_col = load_blueprint(&root, "iron_ore_collector_2");
    let luciole = load_blueprint(&root, "luciole_5");

    let mut groups = Vec::new();
    let mut ship_labels = Vec::new();

    // Scene warehouses (world_6 layout).
    add_structure(&mut g, &coal_ast, "coal_asteroid", 0.4, 0.4, &mut groups);
    add_structure(&mut g, &coal_dep, "coal_depot", 0.4, 0.6, &mut groups);
    add_structure(&mut g, &iron_ast, "iron_asteroid", 0.6, 0.4, &mut groups);
    add_structure(&mut g, &iron_dep, "iron_ore_depot", 0.6, 0.6, &mut groups);

    let mut rng = Lcg::new(pos_seed);
    // Two motherships (luciole_5) with the energy job, deterministic positions.
    for k in 0..2 {
        let x = rng.range(0.3, 0.7);
        let y = rng.range(0.3, 0.7);
        add_ship(
            &mut g,
            &luciole,
            &root,
            "mothership",
            &format!("luciole_5#{k}"),
            x,
            y,
            &mut groups,
            &mut ship_labels,
        );
    }

    if collector_pairs == 2 {
        // Exact world_6 collector layout.
        add_ship(&mut g, &coal_col, &root, "coal_collector", "coal_collector#0", 0.5, 0.6, &mut groups, &mut ship_labels);
        add_ship(&mut g, &iron_col, &root, "iron_ore_collector", "iron_ore_collector#0", 0.5, 0.4, &mut groups, &mut ship_labels);
        add_ship(&mut g, &coal_col, &root, "coal_collector", "coal_collector#1", 0.4, 0.5, &mut groups, &mut ship_labels);
        add_ship(&mut g, &iron_col, &root, "iron_ore_collector", "iron_ore_collector#1", 0.6, 0.5, &mut groups, &mut ship_labels);
    } else {
        // Scaling layout: `collector_pairs` coal + iron collectors spread on a
        // deterministic grid around the four scene warehouses.
        let mut rng2 = Lcg::new(0xC0FFEE ^ (collector_pairs as u64));
        for k in 0..collector_pairs {
            let x = 0.15 + rng2.next_f32() * 0.7;
            let y = 0.15 + rng2.next_f32() * 0.7;
            add_ship(
                &mut g,
                &coal_col,
                &root,
                "coal_collector",
                &format!("coal_collector#{k}"),
                x,
                y,
                &mut groups,
                &mut ship_labels,
            );
            let x = 0.15 + rng2.next_f32() * 0.7;
            let y = 0.15 + rng2.next_f32() * 0.7;
            add_ship(
                &mut g,
                &iron_col,
                &root,
                "iron_ore_collector",
                &format!("iron_ore_collector#{k}"),
                x,
                y,
                &mut groups,
                &mut ship_labels,
            );
        }
    }

    Scenario { g, groups, ship_labels }
}

fn qk_name(qk: QuantityKind) -> &'static str {
    match qk {
        QuantityKind::Invalid => "Invalid",
        QuantityKind::None => "None",
        QuantityKind::Heat => "Heat",
        QuantityKind::Energy => "Energy",
        QuantityKind::Matter => "Matter",
        QuantityKind::Iron => "Iron",
        QuantityKind::Water => "Water",
        QuantityKind::Ice => "Ice",
        QuantityKind::IronGangue => "IronGangue",
        QuantityKind::Coal => "Coal",
        QuantityKind::IronOre => "IronOre",
        QuantityKind::WaterDroplet => "WaterDroplet",
        QuantityKind::Nectar => "Nectar",
    }
}

/// Totals of every quantity kind inside one logical warehouse group.
fn group_totals(g: &Gravithrust, group: &Group) -> BTreeMap<String, (u32, u32)> {
    let mut acc: BTreeMap<String, (u32, u32)> = BTreeMap::new();
    for pid in &group.pids {
        let p = &g.particles[*pid];
        for qk in p.qks() {
            let name = qk_name(*qk).to_string();
            let e = acc.entry(name).or_insert((0, 0));
            e.0 = e.0.saturating_add(p.quantity(*qk));
            e.1 = e.1.saturating_add(p.capacity(*qk));
        }
    }
    acc
}

/// All per-particle capacity violations (quantity must never exceed capacity).
fn cap_violations(g: &Gravithrust) -> Vec<String> {
    let mut out = Vec::new();
    for p in &g.particles {
        for qk in p.qks() {
            let q = p.quantity(*qk);
            let c = p.capacity(*qk);
            if q > c {
                out.push(format!(
                    "pid={} kind={:?} qk={} q={} cap={}",
                    p.idx, p.k, qk_name(*qk), q, c
                ));
            }
        }
    }
    out
}

fn global_totals(g: &Gravithrust) -> BTreeMap<String, u64> {
    let mut acc: BTreeMap<String, u64> = BTreeMap::new();
    for p in &g.particles {
        for qk in p.qks() {
            *acc.entry(qk_name(*qk).to_string()).or_insert(0) += p.quantity(*qk) as u64;
        }
    }
    acc
}

struct FrameSample {
    frame: u32,
    frame_us: u128,
    stage_ms: [f64; 6],
}

struct RunResult {
    samples: Vec<FrameSample>,
    /// (frame, sid, label, old_target, new_target) boundary transitions.
    transitions: Vec<(u32, usize, String, String, String)>,
    transitions_per_ship: BTreeMap<String, u64>,
    warehouse_rows: Vec<(u32, String, String, u32, u32)>,
    violations: Vec<String>,
    final_global: BTreeMap<String, u64>,
    hash: String,
    ring_durations: usize,
    ring_avg: usize,
    ring_avg_vec: usize,
    particles: usize,
    ships: usize,
    links: usize,
}

fn target_name(g: &Gravithrust, t: Option<usize>) -> String {
    match t {
        None => "-".to_string(),
        Some(pid) => format!("p#{}({:?})", pid, g.particles[pid].k),
    }
}

/// Run `frames` real frontend frames (`g.ticks()` = 32 sub-ticks each).
fn run_canonical(pos_seed: u64, collector_pairs: usize, frames: u32, snapshot_every: u32) -> RunResult {
    let mut sc = build_scenario(pos_seed, collector_pairs);
    let g = &mut sc.g;

    let mut prev_targets: Vec<Option<usize>> = (0..g.ships_more.len())
        .map(|sid| g.ships_more[sid].target_pid)
        .collect();

    let mut samples = Vec::with_capacity(frames as usize);
    let mut transitions = Vec::new();
    let mut transitions_per_ship: BTreeMap<String, u64> = BTreeMap::new();
    let mut warehouse_rows = Vec::new();
    let mut violations = Vec::new();

    // frame 0 snapshot (initial stocks).
    if snapshot_every > 0 {
        for grp in &sc.groups {
            for (qk, (q, c)) in group_totals(g, grp) {
                warehouse_rows.push((0, grp.label.clone(), qk, q, c));
            }
        }
    }

    for frame in 1..=frames {
        let t0 = Instant::now();
        g.ticks();
        let frame_us = t0.elapsed().as_micros();

        let mut stage_ms = [0.0f64; 6];
        for d in g.durations.iter().rev().take(SUB_STEPS) {
            stage_ms[0] += d.a as f64 * 1000.0;
            stage_ms[1] += d.b as f64 * 1000.0;
            stage_ms[2] += d.c as f64 * 1000.0;
            stage_ms[3] += d.d as f64 * 1000.0;
            stage_ms[4] += d.e as f64 * 1000.0;
            stage_ms[5] += d.f as f64 * 1000.0;
        }
        samples.push(FrameSample { frame, frame_us, stage_ms });

        // Boundary target transitions (same methodology for baseline & fixed).
        for sid in 0..g.ships_more.len() {
            let now = g.ships_more[sid].target_pid;
            if now != prev_targets[sid] {
                let label = sc.ship_labels.get(sid).cloned().unwrap_or_else(|| format!("sid{sid}"));
                let old = target_name(g, prev_targets[sid]);
                let new = target_name(g, now);
                transitions.push((frame, sid, label.clone(), old, new));
                *transitions_per_ship.entry(label).or_insert(0) += 1;
                prev_targets[sid] = now;
            }
        }

        if frame % snapshot_every == 0 || frame == frames {
            for v in cap_violations(g) {
                if violations.len() < 64 {
                    violations.push(format!("frame {frame}: {v}"));
                }
            }
            for grp in &sc.groups {
                for (qk, (q, c)) in group_totals(g, grp) {
                    warehouse_rows.push((frame, grp.label.clone(), qk, q, c));
                }
            }
        }
    }

    // Final violation scan (all particles).
    for v in cap_violations(g) {
        if violations.len() < 64 {
            violations.push(format!("final: {v}"));
        }
    }

    let final_global = global_totals(g);
    let hash = hash_rows(&warehouse_rows, &transitions_per_ship);

    RunResult {
        samples,
        transitions,
        transitions_per_ship,
        warehouse_rows,
        violations,
        final_global,
        hash,
        ring_durations: g.durations.len(),
        ring_avg: g.avg_durations.len(),
        ring_avg_vec: g.avg_durations_vec.len(),
        particles: g.particles.len(),
        ships: g.ships.len(),
        links: g.links.len(),
    }
}

fn hash_rows(rows: &[(u32, String, String, u32, u32)], transitions: &BTreeMap<String, u64>) -> String {
    // FNV-1a 64 over the canonical snapshot + transition counts.
    let mut h: u64 = 0xcbf29ce484222325;
    let feed = |s: &str, h: &mut u64| {
        for b in s.bytes() {
            *h ^= b as u64;
            *h = h.wrapping_mul(0x100000001b3);
        }
    };
    for (f, grp, qk, q, c) in rows {
        feed(&format!("{f}|{grp}|{qk}|{q}|{c}\n"), &mut h);
    }
    for (k, v) in transitions {
        feed(&format!("T|{k}|{v}\n"), &mut h);
    }
    format!("{h:016x}")
}

fn window_stats(samples: &[FrameSample], lo: usize, hi: usize) -> (f64, f64, u128) {
    let seg: Vec<u128> = samples[lo.min(samples.len())..hi.min(samples.len())]
        .iter()
        .map(|s| s.frame_us)
        .collect();
    if seg.is_empty() {
        return (0.0, 0.0, 0);
    }
    let sum: u128 = seg.iter().sum();
    let mean = sum as f64 / seg.len() as f64;
    let mut sorted = seg.clone();
    sorted.sort_unstable();
    let idx = ((sorted.len() as f64 * 0.95) as usize).min(sorted.len() - 1);
    let p95 = sorted[idx] as f64;
    (mean, p95, *sorted.last().unwrap())
}

fn write_csv(path: &PathBuf, header: &str, rows: Vec<String>) {
    let mut text = String::new();
    text.push_str(header);
    text.push('\n');
    for r in rows {
        text.push_str(&r);
        text.push('\n');
    }
    fs::write(path, text).unwrap_or_else(|e| panic!("write {}: {e}", path.display()));
}

/// Heavy observation run: writes the required records and prints a summary.
#[test]
#[ignore = "long benchmark; run explicitly with --ignored"]
fn mining_chain_report() {
    let dir = report_dir();
    fs::create_dir_all(&dir).expect("report dir");
    let lab = label();
    let frames: u32 = std::env::var("MINING_FRAMES").ok().and_then(|s| s.parse().ok()).unwrap_or(3000);
    let snap_every: u32 = 25;

    let t_start = Instant::now();
    let run = run_canonical(0x5EED_1234, 2, frames, snap_every);
    let elapsed = t_start.elapsed();

    // Warehouse totals CSV.
    let wrows: Vec<String> = run
        .warehouse_rows
        .iter()
        .map(|(f, grp, qk, q, c)| format!("{f},{grp},{qk},{q},{c}"))
        .collect();
    write_csv(
        &dir.join(format!("warehouse_{lab}.csv")),
        "frame,group,qk,quantity,capacity",
        wrows,
    );

    // Per-frame timing + stages CSV.
    let trows: Vec<String> = run
        .samples
        .iter()
        .map(|s| {
            format!(
                "{},{},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6}",
                s.frame, s.frame_us, s.stage_ms[0], s.stage_ms[1], s.stage_ms[2],
                s.stage_ms[3], s.stage_ms[4], s.stage_ms[5]
            )
        })
        .collect();
    write_csv(
        &dir.join(format!("timing_{lab}.csv")),
        "frame,frame_us,grid_ms,alchemy_ms,collision_ms,link_ms,update_particles_ms,update_ships_ms",
        trows,
    );

    // Reassignment (target change) events CSV.
    let rrows: Vec<String> = run
        .transitions
        .iter()
        .map(|(f, sid, lab_, old, new)| format!("{f},{sid},{lab_},{old},{new}"))
        .collect();
    write_csv(
        &dir.join(format!("reassign_{lab}.csv")),
        "frame,sid,ship,old_target,new_target",
        rrows,
    );

    // Timing windows (early vs late) to detect time-dependent growth.
    let n = run.samples.len();
    let w_first = window_stats(&run.samples, 0, 100);
    let w_early = window_stats(&run.samples, 250, 500);
    let w_mid = window_stats(&run.samples, n / 2, n / 2 + 100);
    let w_late = window_stats(&run.samples, n.saturating_sub(250), n.saturating_sub(150));
    let w_last = window_stats(&run.samples, n.saturating_sub(100), n);
    let overall_mean = run.samples.iter().map(|s| s.frame_us as f64).sum::<f64>() / n.max(1) as f64;

    // Repeatability: two fresh identical rounds (shorter) compare canonical hash.
    let repeat_frames = frames.min(1200);
    let r1 = run_canonical(0x5EED_1234, 2, repeat_frames, 50);
    let r2 = run_canonical(0x5EED_1234, 2, repeat_frames, 50);
    let determinism_match = r1.hash == r2.hash && r1.transitions_per_ship == r2.transitions_per_ship;

    let summary = serde_json::json!({
        "label": lab,
        "frames": frames,
        "sub_steps_per_frame": SUB_STEPS,
        "wall_elapsed_s": elapsed.as_secs_f64(),
        "particles": run.particles,
        "ships": run.ships,
        "links": run.links,
        "frame_us": {
            "overall_mean": overall_mean,
            "first_100_mean": w_first.0, "first_100_p95": w_first.1, "first_100_max": w_first.2,
            "frames_250_500_mean": w_early.0,
            "mid_mean": w_mid.0, "mid_p95": w_mid.1,
            "last_250_minus_150_mean": w_late.0,
            "last_100_mean": w_last.0, "last_100_p95": w_last.1, "last_100_max": w_last.2,
            "late_over_early_ratio": if w_early.0 > 0.0 { w_last.0 / w_early.0 } else { 0.0 },
        },
        "ring_sizes": {"durations": run.ring_durations, "avg_durations": run.ring_avg, "avg_durations_vec": run.ring_avg_vec},
        "cap_violation_count": run.violations.len(),
        "cap_violations_sample": run.violations.iter().take(12).collect::<Vec<_>>(),
        "target_transition_total": run.transitions.len(),
        "target_transitions_per_ship": run.transitions_per_ship,
        "final_global_totals": run.final_global,
        "determinism_repeat": {"frames": repeat_frames, "match": determinism_match, "hash_a": r1.hash, "hash_b": r2.hash,
            "transitions_a": r1.transitions_per_ship, "transitions_b": r2.transitions_per_ship},
        "hash_full_run": run.hash,
    });
    fs::write(
        dir.join(format!("summary_{lab}.json")),
        serde_json::to_string_pretty(&summary).unwrap(),
    )
    .expect("write summary");

    println!("\n===== MINING CHAIN REPORT [{}] =====", lab);
    println!("frames={frames} particles={} ships={} links={}", run.particles, run.ships, run.links);
    println!("wall elapsed: {:.2}s", elapsed.as_secs_f64());
    println!(
        "frame us mean={:.1} first100={:.1} last100={:.1} (p95 {:.1}, max {}) late/early={:.3}",
        overall_mean, w_first.0, w_last.0, w_last.1, w_last.2,
        if w_early.0 > 0.0 { w_last.0 / w_early.0 } else { 0.0 }
    );
    println!(
        "rings: durations={} avg_durations={} avg_durations_vec={} (bounded at 10000/1000/1000)",
        run.ring_durations, run.ring_avg, run.ring_avg_vec
    );
    println!("cap violations: {}", run.violations.len());
    for v in run.violations.iter().take(8) {
        println!("  VIOLATION {v}");
    }
    println!("target boundary transitions total={}", run.transitions.len());
    for (k, v) in &run.transitions_per_ship {
        println!("  {k}: {v}");
    }
    println!("final global totals: {:?}", run.final_global);
    println!(
        "repeatability over {repeat_frames} frames: {}",
        if determinism_match { "IDENTICAL" } else { "DIFFER" }
    );
    println!("reports in {}", dir.display());
}

/// Linear-scaling observation across several ship/warehouse counts.
#[test]
#[ignore = "long scaling benchmark; run explicitly with --ignored"]
fn mining_scaling_report() {
    let dir = report_dir();
    fs::create_dir_all(&dir).expect("report dir");
    let lab = label();
    let warmup: u32 = 60;
    let measured: u32 = 200;

    let mut rows = Vec::new();
    let mut csv_rows = Vec::new();
    for pairs in [2usize, 4, 8, 16] {
        let mut sc = build_scenario(0xABCDEF, pairs);
        for _ in 0..warmup {
            sc.g.ticks();
        }
        let mut times = Vec::with_capacity(measured as usize);
        for _ in 0..measured {
            let t0 = Instant::now();
            sc.g.ticks();
            times.push(t0.elapsed().as_micros());
        }
        times.sort_unstable();
        let mean = times.iter().sum::<u128>() as f64 / times.len() as f64;
        let median = times[times.len() / 2] as f64;
        let p95_idx = ((times.len() as f64 * 0.95) as usize).min(times.len() - 1);
        let p95 = times[p95_idx] as f64;
        let n_particles = sc.g.particles.len();
        let n_ships = sc.g.ships.len();
        let n_links = sc.g.links.len();
        rows.push(serde_json::json!({
            "collector_pairs": pairs, "particles": n_particles, "ships": n_ships, "links": n_links,
            "frame_mean_us": mean, "frame_median_us": median, "frame_p95_us": p95,
        }));
        csv_rows.push(format!("{pairs},{n_particles},{n_ships},{n_links},{mean:.2},{median:.2},{p95:.2}"));
        println!(
            "scaling pairs={pairs:2} particles={n_particles:4} ships={n_ships:2} links={n_links:4} mean={mean:9.1}us median={median:9.1} p95={p95:9.1}"
        );
    }
    write_csv(
        &dir.join(format!("scaling_{lab}.csv")),
        "collector_pairs,particles,ships,links,frame_mean_us,frame_median_us,frame_p95_us",
        csv_rows,
    );
    fs::write(
        dir.join(format!("scaling_{lab}.json")),
        serde_json::to_string_pretty(&rows).unwrap(),
    )
    .expect("write scaling summary");
}

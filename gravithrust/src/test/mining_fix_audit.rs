//! Strong acceptance checks for the repaired mining material chain.
//!
//! These run as ordinary `cargo test` tests (debug and release). The long
//! timing/CSV report lives in [`super::mining_chain`] behind `#[ignore]`.

use crate::gravithrust::Gravithrust;
use crate::kind::Kind;
use crate::material::MaterialLedger;
use crate::material::transfer_between;
use crate::particle::QuantityKind;
use crate::test::mining_chain::build_scenario;
use std::collections::BTreeMap;

fn assert_no_cap_violations(g: &Gravithrust, frame: u32) {
    for p in &g.particles {
        for qk in p.qks() {
            let q = p.quantity(*qk);
            let c = p.capacity(*qk);
            assert!(
                q <= c,
                "frame {frame}: over-capacity pid={} kind={:?} qk={:?} q={q} cap={c}",
                p.idx,
                p.k,
                qk_name(*qk)
            );
        }
    }
}

fn qk_name(qk: QuantityKind) -> &'static str {
    match qk {
        QuantityKind::Coal => "Coal",
        QuantityKind::IronOre => "IronOre",
        QuantityKind::Energy => "Energy",
        other => panic!("unexpected qk {other:?} in audit"),
    }
}

fn kind_qk_total(g: &Gravithrust, kind: Kind, qk: QuantityKind) -> u64 {
    g.particles
        .iter()
        .filter(|p| p.k == kind && p.qks().contains(&qk))
        .map(|p| p.quantity(qk) as u64)
        .sum()
}

fn global_qk(g: &Gravithrust) -> BTreeMap<QuantityKind, u64> {
    let mut acc = BTreeMap::new();
    for p in &g.particles {
        for qk in p.qks() {
            *acc.entry(*qk).or_insert(0) += p.quantity(*qk) as u64;
        }
    }
    acc
}

/// Full per-particle stock fingerprint (pid, qk discriminant-ish name -> q).
fn stock_fingerprint(g: &Gravithrust) -> BTreeMap<(usize, u8), u32> {
    let mut fp = BTreeMap::new();
    for p in &g.particles {
        for qk in p.qks() {
            let tag = match qk {
                QuantityKind::Coal => 1,
                QuantityKind::IronOre => 2,
                QuantityKind::Energy => 3,
                _ => 9,
            };
            fp.insert((p.idx, tag), p.quantity(*qk));
        }
    }
    fp
}

fn run_frames(g: &mut Gravithrust, frames: u32, scan_every_frame: bool) {
    for frame in 1..=frames {
        g.ticks();
        if scan_every_frame || frame % 8 == 0 {
            assert_no_cap_violations(g, frame);
        }
    }
}

#[test]
fn audit_chain_conserves_and_is_deterministic() {
    // Canonical world_6 layout at a moderate horizon: every frame must stay
    // within capacity, the ledger balance must close, and two identical runs
    // must produce identical stocks and reassignment counters. The full
    // collect->deliver loop mechanics are covered by
    // `audit_adjacent_collect_deliver_loop_closes`; the long-horizon canonical
    // flow/timing evidence is the `#[ignore]` mining_chain_report release run.
    const FRAMES: u32 = 300;

    let mut sc1 = build_scenario(0x5EED_1234, 2);
    run_frames(&mut sc1.g, FRAMES, true);

    // Sources never exceed their own small buffers.
    assert!(kind_qk_total(&sc1.g, Kind::CoalAsteroid, QuantityKind::Coal) <= 36);
    assert!(kind_qk_total(&sc1.g, Kind::IronAsteroid, QuantityKind::IronOre) <= 36);

    // Global balance: every stock unit is either initial (zero), produced or
    // consumed; transfers cancel globally.
    let glob1 = global_qk(&sc1.g);
    for (qk, produced) in &sc1.g.material_ledger.produced {
        let global = glob1.get(qk).copied().unwrap_or(0);
        let consumed = sc1.g.material_ledger.consumed.get(qk).copied().unwrap_or(0);
        assert_eq!(
            global as i64,
            *produced as i64 - consumed as i64,
            "material balance broken for {qk:?}: global={global} produced={produced} consumed={consumed}"
        );
    }
    assert!(sc1.g.material_ledger.move_events > 0);
    assert!(sc1.g.material_ledger.target_changes > 0, "no target reassignment occurred");

    // Repeat the identical initial condition in a fresh simulation: every
    // warehouse stock and every accounting/reassignment counter must match.
    let mut sc2 = build_scenario(0x5EED_1234, 2);
    run_frames(&mut sc2.g, FRAMES, true);

    assert_eq!(
        stock_fingerprint(&sc1.g),
        stock_fingerprint(&sc2.g),
        "per-warehouse stocks diverged across identical runs"
    );
    assert_eq!(
        sc1.g.material_ledger, sc2.g.material_ledger,
        "ledger / reassignment counts diverged across identical runs"
    );
    assert_eq!(global_qk(&sc1.g), global_qk(&sc2.g));
}

#[test]
fn audit_many_ships_delivering_to_one_depot_never_overfills() {
    // 8 coal + 8 iron collector pairs all sharing the same four scene warehouses.
    let mut sc = build_scenario(0x7777, 8);
    run_frames(&mut sc.g, 140, true);

    // Every depot part individually respects its 100-unit capacity.
    for p in &sc.g.particles {
        if p.k == Kind::CoalDepot || p.k == Kind::IronOreDepot {
            for qk in p.qks() {
                assert!(p.quantity(*qk) <= p.capacity(*qk));
            }
        }
    }
    // Conservation still holds under the heavier same-frame contention.
    let glob = global_qk(&sc.g);
    for (qk, produced) in &sc.g.material_ledger.produced {
        let global = glob.get(qk).copied().unwrap_or(0);
        let consumed = sc.g.material_ledger.consumed.get(qk).copied().unwrap_or(0);
        assert_eq!(global as i64, *produced as i64 - consumed as i64);
    }
}

#[test]
fn audit_transfer_primitive_is_clamped_and_conserving() {
    let mut g = Gravithrust::new(
        0.01, 1, 0.0, 32, 0.0, 0.0, 30.0, 35.0, 0.0, 0.0,
    );
    let src = g.add_particle(0.5, 0.5, "coal_depot");
    let dst = g.add_particle(0.5, 0.5, "coal_depot");
    g.particles[src].add_quantity(QuantityKind::Coal, 100);
    g.particles[dst].add_quantity(QuantityKind::Coal, 99); // 1 free slot

    let mut ledger = MaterialLedger::default();
    let mut moved_total = 0u32;
    // Many same-frame deliveries of a large batch toward the nearly-full dst.
    for _ in 0..200 {
        moved_total += transfer_between(
            &mut g.particles,
            src,
            dst,
            QuantityKind::Coal,
            100,
            &mut ledger,
        );
    }
    assert_eq!(g.particles[dst].quantity(QuantityKind::Coal), 100, "destination overfilled");
    assert_eq!(g.particles[src].quantity(QuantityKind::Coal), 99, "source lost more than available");
    assert_eq!(moved_total, 1, "only the single free slot may move");
    assert_eq!(ledger.moved[&QuantityKind::Coal], 1);

    // Exhausting the source must never underflow it.
    let empty_src = g.add_particle(0.2, 0.2, "coal_asteroid"); // cap 2
    g.particles[empty_src].add_quantity(QuantityKind::Coal, 2);
    let sink = g.add_particle(0.8, 0.8, "coal_depot");
    for _ in 0..50 {
        transfer_between(
            &mut g.particles,
            empty_src,
            sink,
            QuantityKind::Coal,
            10,
            &mut ledger,
        );
    }
    assert_eq!(g.particles[empty_src].quantity(QuantityKind::Coal), 0);
    assert_eq!(g.particles[sink].quantity(QuantityKind::Coal), 2);
}

#[test]
fn audit_reset_clears_stocks_targets_and_summary() {
    let mut sc = build_scenario(0x5EED_1234, 2);
    run_frames(&mut sc.g, 160, false);
    assert!(sc.g.material_ledger.target_changes > 0);
    assert!(sc.g.step > 0);
    assert!(!sc.g.durations.is_empty());
    assert!(!sc.g.avg_durations.is_empty());

    sc.g.reset_world();

    assert_eq!(sc.g.particles.len(), 0, "particles survived reset");
    assert_eq!(sc.g.ships.len(), 0, "ships survived reset");
    assert_eq!(sc.g.links.len(), 0, "links survived reset");
    assert_eq!(sc.g.ships_more.len(), 0);
    assert_eq!(sc.g.step, 0, "step/progress survived reset");
    assert_eq!(sc.g.points, 0);
    assert!(sc.g.durations.is_empty(), "timing summary survived reset");
    assert!(sc.g.avg_durations.is_empty(), "avg summary survived reset");
    assert!(sc.g.avg_durations_vec.is_empty());
    assert_eq!(sc.g.material_ledger, MaterialLedger::default());
    assert!(sc.g.state.quantity.is_empty() && sc.g.state.capacity.is_empty());

    // After reset, rebuilding the same initial condition reproduces the same
    // run as a brand-new simulation (RNG seed and all summaries were reset).
    let mut after = build_scenario(0x5EED_1234, 2);
    run_frames(&mut after.g, 120, false);
    let mut fresh = build_scenario(0x5EED_1234, 2);
    run_frames(&mut fresh.g, 120, false);
    assert_eq!(
        stock_fingerprint(&after.g),
        stock_fingerprint(&fresh.g),
        "post-reset run differs from a fresh run"
    );
    assert_eq!(after.g.material_ledger, fresh.g.material_ledger);
}

#[test]
fn audit_adjacent_collect_deliver_loop_closes() {
    // Fast, deterministic full collect -> deliver loop with the real
    // blueprints/jobs but warehouses placed within docking range, so the
    // assertion does not depend on the quirky long-range flight controller.
    use crate::blueprint::{RawBlueprint, load_raw_blueprint};
    use crate::math::Vector;
    use crate::test::helpers::repo_root;

    let root = repo_root();
    let diameter = 0.0025;
    let load = |name: &str| {
        let yml = std::fs::read_to_string(root.join("resources/blueprint").join(format!("{name}.yml"))).unwrap();
        let raw: RawBlueprint = serde_yaml::from_str(&yml).unwrap();
        load_raw_blueprint(&raw, diameter)
    };
    let job: crate::job::Job = serde_json::from_str(
        &std::fs::read_to_string(root.join("resources/job/coal_collector.json")).unwrap(),
    )
    .unwrap();

    let mut g = Gravithrust::new(
        diameter, 32, 0.000000004, 128, 0.00001, 0.0001, 30.0, 35.0, 0.00025, 0.00005,
    );
    g.dock_radius = 0.06;
    let coal_ast = load("coal_asteroid");
    let coal_dep = load("coal_depot");
    let collector = load("coal_collector");
    g.add_structure_internal(&coal_ast, Vector { x: 0.40, y: 0.40 }, None);
    g.add_structure_internal(&coal_dep, Vector { x: 0.40, y: 0.47 }, None);
    let sid = g.add_ship_internal(&collector, Vector { x: 0.40, y: 0.435 });
    g.set_job_internal(sid, job);

    let mut depot_seen = 0u64;
    for frame in 1..=240u32 {
        g.ticks();
        assert_no_cap_violations(&g, frame);
        depot_seen = kind_qk_total(&g, Kind::CoalDepot, QuantityKind::Coal);
        if depot_seen > 0 && frame > 40 {
            break;
        }
    }
    assert!(
        depot_seen > 0,
        "adjacent ship never delivered coal (depot total={depot_seen})"
    );
    // Conservation across the whole loop.
    let glob = global_qk(&g);
    for (qk, produced) in &g.material_ledger.produced {
        let global = glob.get(qk).copied().unwrap_or(0);
        let consumed = g.material_ledger.consumed.get(qk).copied().unwrap_or(0);
        assert_eq!(global as i64, *produced as i64 - consumed as i64);
    }
    assert!(g.material_ledger.target_changes >= 2, "expected collect+deliver repoints");
}

#[test]
fn audit_summary_rings_are_bounded_after_long_run() {
    let mut sc = build_scenario(0x5EED_1234, 2);
    run_frames(&mut sc.g, 700, false); // 700 frames * 32 ticks = 22400 ticks
    // ticks() trims the per-tick ring to 10000 and the per-frame average ring
    // to 1000; neither may grow with runtime.
    assert!(sc.g.durations.len() <= 10_000);
    assert!(sc.g.avg_durations.len() <= 1_000);
    assert!(sc.g.avg_durations_vec.len() <= 1_000);
    // Ledger maps are keyed by the fixed QuantityKind enum set.
    assert!(sc.g.material_ledger.produced.len() <= 13);
    assert!(sc.g.material_ledger.consumed.len() <= 13);
}

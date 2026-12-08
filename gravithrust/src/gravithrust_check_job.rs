use crate::gravithrust::Gravithrust;
use crate::job::Action;
use crate::job::Condition;
use crate::kind::Kind;
use crate::material::FlowDirection;
use crate::material::MaterialIntent;
use crate::material::TargetSelect;
use crate::material::choose_target;
use crate::material::settle_intent;
use crate::material::ship_target_distance_sqrd;
use crate::material::target_still_valid;
use crate::particle::Particle;
use crate::particle::QuantityKind;
use crate::rng::DeterministicRng;
use crate::ship::ShipMore;
use std::collections::HashMap;

/// Bulk materials settle at most this many units per tick while docked
/// (the rule-level alchemy rate is 1 unit per pair per tick; the job driver
/// consolidates the ship's several storage parts into one bounded batch).
const BULK_SETTLE_BUDGET: u32 = 8;
/// Energy batches match the alchemy energy throughput.
const ENERGY_SETTLE_BUDGET: u32 = 10_000;

pub fn remaining_capacity(ship_more: &ShipMore, particles: &[Particle], qk: QuantityKind) -> u32 {
    let mut rc = 0;
    for pid in &ship_more.pids {
        let p = &particles[*pid];
        if p.qks().contains(&qk) {
            rc += p.remaining_capacity(qk);
        }
    }
    rc
}
pub fn quantity(ship_more: &ShipMore, particles: &[Particle], qk: QuantityKind) -> u32 {
    let mut q = 0;
    for pid in &ship_more.pids {
        let p = &particles[*pid];
        if p.qks().contains(&qk) {
            q += p.quantity(qk);
        }
    }
    q
}

fn all_conditions_ok(
    particles: &[Particle],
    ship_more: &ShipMore,
    conditions: &[Condition],
    rng: &mut DeterministicRng,
) -> bool {
    for condition in conditions {
        let r = match condition {
            Condition::CoalStorageEmpty => quantity(ship_more, particles, QuantityKind::Coal) == 0,
            Condition::CoalStorageFull => {
                remaining_capacity(ship_more, particles, QuantityKind::Coal) == 0
            }
            Condition::IronOreStorageEmpty => {
                quantity(ship_more, particles, QuantityKind::IronOre) == 0
            }
            Condition::IronOreStorageFull => {
                remaining_capacity(ship_more, particles, QuantityKind::IronOre) == 0
            }
            Condition::EnergyStorageEmpty => {
                quantity(ship_more, particles, QuantityKind::Energy) == 0
            }
            Condition::EnergyStorageFull => {
                remaining_capacity(ship_more, particles, QuantityKind::Energy) == 0
            }
            Condition::Random1Per1000 => rng.chance(0.001),
            Condition::Random1Per10 => rng.chance(0.1),
            Condition::Random1Per100 => rng.chance(0.01),
        };
        if !r {
            return r;
        }
    }
    true
}

/// Map a job action to the persistent material-flow intent it drives.
fn intent_for_action(action: Action) -> MaterialIntent {
    match action {
        Action::CollectCoal => MaterialIntent {
            direction: FlowDirection::Collect,
            kind: Kind::CoalAsteroid,
            qk: QuantityKind::Coal,
            budget: BULK_SETTLE_BUDGET,
            select: TargetSelect::Nearest,
        },
        Action::DeliverCoal => MaterialIntent {
            direction: FlowDirection::Deliver,
            kind: Kind::CoalDepot,
            qk: QuantityKind::Coal,
            budget: BULK_SETTLE_BUDGET,
            select: TargetSelect::Nearest,
        },
        Action::CollectEnergy => MaterialIntent {
            direction: FlowDirection::Collect,
            kind: Kind::EnergyDepot,
            qk: QuantityKind::Energy,
            budget: ENERGY_SETTLE_BUDGET,
            select: TargetSelect::Nearest,
        },
        Action::DeliverEnergy => MaterialIntent {
            direction: FlowDirection::Deliver,
            kind: Kind::Battery,
            qk: QuantityKind::Energy,
            budget: ENERGY_SETTLE_BUDGET,
            select: TargetSelect::LeastQuantity,
        },
        Action::CollectIronOre => MaterialIntent {
            direction: FlowDirection::Collect,
            kind: Kind::IronAsteroid,
            qk: QuantityKind::IronOre,
            budget: BULK_SETTLE_BUDGET,
            select: TargetSelect::Nearest,
        },
        Action::DeliverIronOre => MaterialIntent {
            direction: FlowDirection::Deliver,
            kind: Kind::IronOreDepot,
            qk: QuantityKind::IronOre,
            budget: BULK_SETTLE_BUDGET,
            select: TargetSelect::Nearest,
        },
        Action::ResetTarget => panic!("ResetTarget is handled before intent mapping"),
    }
}

impl Gravithrust {
    /// Rebuild the `Kind -> particle ids` index at most once per simulation
    /// tick (`self.step` is stable for all ships processed in one tick).
    fn refresh_kind_index(&mut self) {
        if self.kind_index_stamp == self.step {
            return;
        }
        let mut index: HashMap<Kind, Vec<usize>> = HashMap::new();
        for p in &self.particles {
            index.entry(p.k).or_default().push(p.idx);
        }
        self.kind_index = index;
        self.kind_index_stamp = self.step;
    }

    pub fn check_job(&mut self, sid: usize) {
        self.refresh_kind_index();

        // Phase 1: evaluate the job rule list. The first task whose conditions
        // all hold owns this tick; its action either resets the objective or
        // (re)asserts the material-flow intent. When no task matches (the
        // partially-loaded hysteresis gap) the previous intent is retained so
        // the ship keeps working toward the same phase.
        let mut reset_target = false;
        let mut asserted_intent: Option<MaterialIntent> = None;
        {
            let ship_more = &self.ships_more[sid];
            if let Some(job) = &ship_more.job {
                for task in &job.tasks {
                    if !all_conditions_ok(&self.particles, ship_more, &task.conditions, &mut self.rng)
                    {
                        continue;
                    }
                    match task.action {
                        Action::ResetTarget => reset_target = true,
                        other => asserted_intent = Some(intent_for_action(other)),
                    }
                    break;
                }
            }
        }

        let ship_more = &mut self.ships_more[sid];

        if reset_target {
            ship_more.intent = None;
            if ship_more.target_pid.take().is_some() {
                self.material_ledger.record_target_change();
            }
            return;
        }

        if let Some(intent) = asserted_intent {
            ship_more.intent = Some(intent);
        }
        let Some(intent) = ship_more.intent else {
            return;
        };

        // Phase 2: validate the current target against LIVE warehouse state.
        // A target whose source is empty or whose destination is full is stale:
        // clear it and deterministically pick a fresh valid warehouse. This is
        // what prevents ships from flying to a filled/emptied old target.
        let ship_position = self.ships[sid].p;
        let for_collect = intent.direction == FlowDirection::Collect;
        let current = ship_more.target_pid;
        let current_valid = current.is_some_and(|t| {
            target_still_valid(
                &self.particles,
                t,
                intent.kind,
                intent.qk,
                for_collect,
            )
        });

        let target = if current_valid {
            current
        } else {
            if current.is_some() {
                // Stale target due to warehouse state change: count the invalid
                // clear once (the ledger stays bounded counters).
                self.material_ledger.record_invalid_clear();
            }
            let chosen = choose_target(
                &self.particles,
                &self.kind_index,
                intent.kind,
                intent.qk,
                intent.select,
                ship_position,
                for_collect,
            );
            ship_more.target_pid = chosen;
            if chosen.is_some() {
                self.material_ledger.record_target_change();
            }
            chosen
        };

        let Some(target_pid) = target else {
            // No valid warehouse exists right now (e.g. destination fully
            // saturated): drop the pointer so movement goes idle instead of
            // running to a dead target. Re-selection is retried every tick.
            return;
        };

        // Phase 3: docked settlement. The proximity gate uses the closest
        // qk-bearing part of the ship and the target part; once docked the
        // bounded, clamped transfer moves material with exact conservation.
        let dist_sq = ship_target_distance_sqrd(
            &self.particles,
            &ship_more.pids,
            target_pid,
            intent.qk,
        );
        if dist_sq <= self.dock_radius * self.dock_radius {
            settle_intent(
                &mut self.particles,
                &ship_more.pids,
                target_pid,
                intent,
                &mut self.material_ledger,
            );
        }
    }
}

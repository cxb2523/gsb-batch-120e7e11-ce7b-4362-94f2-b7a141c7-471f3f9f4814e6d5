//! Material accounting, capacity-safe transfers and job-driven settlement.
//!
//! All material movement in the simulation funnels through [`transfer_safe`]
//! (or the [`settle`] driver built on it), so every move is
//!
//! * conserved: exactly `amount` leaves the source and `amount` enters the
//!   destination;
//! * capacity-bounded: `amount = min(wanted, source stock, destination free
//!   capacity)`, which makes same-frame multi-ship delivery to one warehouse
//!   incapable of exceeding a cap or producing negative stock;
//! * deterministic: callers iterate particle ids in insertion order and use
//!   smallest-id tie-breaks instead of random choice.
//!
//! [`MaterialLedger`] keeps only cumulative counters (a fixed set of quantity
//! kinds) plus a few scalar event counters. It never grows with frame count, so
//! long runs cannot accumulate unbounded summary data here.

use crate::kind::Kind;
use crate::math::wrap_around;
use crate::particle::Particle;
use crate::particle::QuantityKind;
use std::collections::HashMap;

/// Cumulative, bounded accounting for the whole scenario.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MaterialLedger {
    /// Units created by production/transform rules (asteroids, cores, ...).
    pub produced: HashMap<QuantityKind, u64>,
    /// Units destroyed by consumption (booster burn, recipe inputs, ...).
    pub consumed: HashMap<QuantityKind, u64>,
    /// Units moved between warehouses through any transfer path.
    pub moved: HashMap<QuantityKind, u64>,
    /// Number of successful individual transfer moves.
    pub move_events: u64,
    /// Number of job-driven docked settlement batches.
    pub settlement_events: u64,
    /// Number of target pointer changes (task reassignment / re-pointing).
    pub target_changes: u64,
    /// Number of times a stale/invalid target was cleared because no valid
    /// warehouse existed anymore.
    pub invalid_targets_cleared: u64,
}

impl MaterialLedger {
    pub fn reset(&mut self) {
        *self = MaterialLedger::default();
    }

    fn bump(map: &mut HashMap<QuantityKind, u64>, qk: QuantityKind, n: u32) {
        if n > 0 {
            *map.entry(qk).or_insert(0) += u64::from(n);
        }
    }

    pub fn record_produce(&mut self, qk: QuantityKind, n: u32) {
        Self::bump(&mut self.produced, qk, n);
    }

    pub fn record_consume(&mut self, qk: QuantityKind, n: u32) {
        Self::bump(&mut self.consumed, qk, n);
    }

    pub fn record_move(&mut self, qk: QuantityKind, n: u32) {
        Self::bump(&mut self.moved, qk, n);
        if n > 0 {
            self.move_events += 1;
        }
    }

    pub fn record_target_change(&mut self) {
        self.target_changes += 1;
    }

    pub fn record_invalid_clear(&mut self) {
        self.invalid_targets_cleared += 1;
        self.target_changes += 1;
    }
}

/// Which way material flows for a job intent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FlowDirection {
    /// From a scene source warehouse (asteroid / energy depot) into the ship.
    Collect,
    /// From the ship into a scene destination warehouse (depot / battery).
    Deliver,
}

/// How a destination/source particle is chosen when no valid current target.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TargetSelect {
    /// Nearest warehouse particle (wrap-around distance), smallest id on ties.
    Nearest,
    /// Warehouse particle with the smallest current stock (load balancing),
    /// smallest id on ties.
    LeastQuantity,
}

/// The active material-flow phase of a ship's job. Kept on [`crate::ship::ShipMore`]
/// so the flow continues through the hysteresis gap where no task condition
/// matches (ship partially loaded).
#[derive(Clone, Copy, Debug)]
pub struct MaterialIntent {
    pub direction: FlowDirection,
    /// Endpoint warehouse kind (source for Collect, destination for Deliver).
    pub kind: Kind,
    pub qk: QuantityKind,
    /// Max units settled per tick while docked.
    pub budget: u32,
    pub select: TargetSelect,
}

/// Split a slice into two disjoint mutable references at two distinct indices.
fn two_mut(particles: &mut [Particle], a: usize, b: usize) -> (&mut Particle, &mut Particle) {
    debug_assert!(a != b, "transfer endpoints must differ");
    if a < b {
        let (left, right) = particles.split_at_mut(b);
        (&mut left[a], &mut right[0])
    } else {
        let (left, right) = particles.split_at_mut(a);
        (&mut right[0], &mut left[b])
    }
}

/// Move up to `want` units of `qk` from `src` to `dst` with strict conservation
/// and capacity clamping. Returns the amount actually moved.
pub fn transfer_safe(
    src: &mut Particle,
    dst: &mut Particle,
    qk: QuantityKind,
    want: u32,
    ledger: Option<&mut MaterialLedger>,
) -> u32 {
    if want == 0 || src.live == 0 || dst.live == 0 {
        return 0;
    }
    // Callers only pair particles that both support qk; the position lookup is
    // therefore infallible in practice.
    let stock = src.quantity(qk);
    let room = dst.capacity(qk).saturating_sub(dst.quantity(qk));
    let amount = want.min(stock).min(room);
    if amount == 0 {
        return 0;
    }
    // amount <= stock and amount <= room, so the unchecked helpers cannot
    // underflow or overflow the destination capacity.
    src.remove_quantity(qk, amount);
    dst.add_quantity(qk, amount);
    if let Some(ledger) = ledger {
        ledger.record_move(qk, amount);
    }
    amount
}

/// Index-based wrapper used by the per-ship settlement loop.
pub fn transfer_between(
    particles: &mut [Particle],
    from: usize,
    to: usize,
    qk: QuantityKind,
    want: u32,
    ledger: &mut MaterialLedger,
) -> u32 {
    if from == to {
        return 0;
    }
    let (src, dst) = two_mut(particles, from, to);
    transfer_safe(src, dst, qk, want, Some(ledger))
}

/// Squared wrap-around distance between the closest qk-bearing ship part and
/// the target particle. `f32::INFINITY` when the ship has no qk-bearing part.
pub fn ship_target_distance_sqrd(
    particles: &[Particle],
    ship_pids: &[usize],
    target_pid: usize,
    qk: QuantityKind,
) -> f32 {
    let target = &particles[target_pid];
    let mut best = f32::INFINITY;
    for pid in ship_pids {
        let p = &particles[*pid];
        if p.live == 0 || !p.qks().contains(&qk) {
            continue;
        }
        let wa = wrap_around(p.p, target.p);
        if wa.d_sqrd < best {
            best = wa.d_sqrd;
        }
    }
    best
}

/// Execute one tick of job-driven settlement between a ship and its current
/// target warehouse particle. Transfers are spread across the ship's qk-bearing
/// parts in pid order; every move is clamped per destination.
///
/// Returns the total amount moved this tick.
pub fn settle_intent(
    particles: &mut [Particle],
    ship_pids: &[usize],
    target_pid: usize,
    intent: MaterialIntent,
    ledger: &mut MaterialLedger,
) -> u32 {
    let qk = intent.qk;
    if target_pid >= particles.len() || particles[target_pid].live == 0 {
        return 0;
    }
    if !particles[target_pid].qks().contains(&qk) {
        return 0;
    }
    let ship_parts: Vec<usize> = ship_pids
        .iter()
        .copied()
        .filter(|pid| *pid < particles.len() && particles[*pid].qks().contains(&qk))
        .collect();
    if ship_parts.is_empty() {
        return 0;
    }

    let mut budget = intent.budget;
    let mut total = 0u32;
    match intent.direction {
        FlowDirection::Collect => {
            // target warehouse -> ship storage parts (pid order).
            for dst in ship_parts {
                if budget == 0 {
                    break;
                }
                let moved = transfer_between(particles, target_pid, dst, qk, budget, ledger);
                budget = budget.saturating_sub(moved);
                total = total.saturating_add(moved);
            }
        }
        FlowDirection::Deliver => {
            // ship storage parts -> target warehouse (pid order).
            for src in ship_parts {
                if budget == 0 {
                    break;
                }
                let moved = transfer_between(particles, src, target_pid, qk, budget, ledger);
                budget = budget.saturating_sub(moved);
                total = total.saturating_add(moved);
            }
        }
    }
    if total > 0 {
        ledger.settlement_events += 1;
    }
    total
}

/// Choose the best candidate target particle from a prebuilt `Kind -> pids`
/// index. The availability predicate is evaluated live so capacities/stocks are
/// always current. Deterministic: strict improvement with smallest-id tie break.
pub fn choose_target(
    particles: &[Particle],
    kind_index: &HashMap<Kind, Vec<usize>>,
    kind: Kind,
    qk: QuantityKind,
    select: TargetSelect,
    ship_position: crate::math::Vector,
    for_collect: bool,
) -> Option<usize> {
    let candidates = kind_index.get(&kind)?;
    let mut best_pid: Option<usize> = None;
    let mut best_key: (f32, u32) = (f32::INFINITY, u32::MAX);
    for pid in candidates.iter().copied() {
        let p = &particles[pid];
        if p.live == 0 || !p.qks().contains(&qk) {
            continue;
        }
        let available = if for_collect {
            p.quantity(qk) > 0
        } else {
            p.remaining_capacity(qk) > 0
        };
        if !available {
            continue;
        }
        let key = match select {
            TargetSelect::Nearest => {
                let wa = wrap_around(p.p, ship_position);
                (wa.d_sqrd, pid as u32)
            }
            TargetSelect::LeastQuantity => (p.quantity(qk) as f32, pid as u32),
        };
        if key < best_key {
            best_key = key;
            best_pid = Some(pid);
        }
    }
    best_pid
}

/// Whether an existing target still satisfies the flow's availability and kind.
pub fn target_still_valid(
    particles: &[Particle],
    target_pid: usize,
    kind: Kind,
    qk: QuantityKind,
    for_collect: bool,
) -> bool {
    let Some(p) = particles.get(target_pid) else {
        return false;
    };
    if p.live == 0 || p.k != kind || !p.qks().contains(&qk) {
        return false;
    }
    if for_collect {
        p.quantity(qk) > 0
    } else {
        p.remaining_capacity(qk) > 0
    }
}

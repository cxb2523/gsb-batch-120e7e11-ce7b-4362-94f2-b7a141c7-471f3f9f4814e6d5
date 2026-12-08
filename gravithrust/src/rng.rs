//! Deterministic seedable PRNG used by the mining job rules.
//!
//! The previous implementation drew from the process-global thread RNG inside
//! `all_conditions_ok` (and from `rand`'s random tie-break), so two runs with
//! identical initial conditions produced different random job resets and different
//! target choices, which made the task-reassignment counts non-reproducible.
//!
//! A `DeterministicRng` is owned by every [`crate::gravithrust::Gravithrust`]
//! and always starts from the same seed in [`crate::gravithrust::Gravithrust::new`]
//! (and after [`crate::gravithrust::Gravithrust::reset`]), so the whole decision
//! sequence is a pure function of the initial scenario and the fixed tick order.

#[derive(Clone, Debug)]
pub struct DeterministicRng {
    state: u64,
}

impl DeterministicRng {
    /// Fixed seed for the canonical scenario; any other seed can be injected via
    /// [`DeterministicRng::reseed`] for multi-seed campaigns.
    pub const DEFAULT_SEED: u64 = 0x_5EED_1234_9E37_79B9;

    pub fn new(seed: u64) -> Self {
        let mut r = DeterministicRng { state: seed };
        // Warm up so the first draw is not correlated with the seed.
        for _ in 0..4 {
            r.next_u64();
        }
        r
    }

    pub fn reseed(&mut self, seed: u64) {
        *self = DeterministicRng::new(seed);
    }

    /// `SplitMix64` step: deterministic, fast, good enough for game probabilities.
    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x_9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0x_BF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x_94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Uniform float in `[0.0, 1.0)` (24 bits of mantissa, exact for the
    /// probability thresholds used by the job conditions).
    pub fn next_f32(&mut self) -> f32 {
        ((self.next_u64() >> 40) as u32) as f32 / (1u32 << 24) as f32
    }

    /// Bernoulli trial with probability `p` (`p` clamped to `[0, 1]`).
    pub fn chance(&mut self, p: f32) -> bool {
        let p = p.clamp(0.0, 1.0);
        self.next_f32() < p
    }
}

impl Default for DeterministicRng {
    fn default() -> Self {
        DeterministicRng::new(Self::DEFAULT_SEED)
    }
}

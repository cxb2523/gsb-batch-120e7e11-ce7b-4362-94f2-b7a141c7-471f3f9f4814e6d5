use crate::gravithrust::Gravithrust;
use std::fs;
pub fn setup_simulation_grid_side(grid_side: u32) -> Gravithrust {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../resources/blueprint/plasma_collector.yml");
    let yaml = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_error) => panic!("Could not read file {}", path.display()),
    };
    let mut gravithrust = Gravithrust::new(
        0.005,       // diameter
        32,          // substep per tick
        0.000000004, // max_rotation_speed
        grid_side,   // grid_side
        0.00001,     // max_speed_at_target
        0.0001,      // forward_max_speed
        30.0,        // forward_max_angle
        35.0,        // slow_down_max_angle
        0.00025,     // slow_down_max_speed_to_target_ratio
        0.00005,     // booster_acceleration
    );
    // Deterministic LCG in place of the previous rand_chacha usage so the bench
    // setup stays reproducible without pulling rand into the library.
    let mut state: u64 = 0x1234_5678_9abc_def0;
    let mut next_f32 = || -> f32 {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((state >> 33) as u32 as f32) / (1u32 << 31) as f32
    };
    for _ in 0..100 {
        gravithrust.add_ship(&yaml, next_f32(), next_f32());
    }
    gravithrust
}

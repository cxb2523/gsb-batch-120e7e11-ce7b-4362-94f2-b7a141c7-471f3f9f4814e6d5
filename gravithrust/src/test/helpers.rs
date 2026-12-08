use crate::gravithrust::Gravithrust;
use anyhow::Result;
use std::path::PathBuf;

/// Repository root: prefer `CARGO_MANIFEST_DIR/..` (the `gravithrust/` crate
/// dir), then the legacy `$HOME/github.com/loicbourgois/gravitle` layout.
pub fn repo_root() -> PathBuf {
    if let Ok(manifest) = std::env::var("CARGO_MANIFEST_DIR") {
        let p = PathBuf::from(manifest).join("..");
        if p.join("resources/blueprint").exists() {
            return p.canonicalize().unwrap_or(p);
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("github.com/loicbourgois/gravitle");
    }
    PathBuf::from(".")
}

pub fn setup_simulation() -> Gravithrust {
    let path = repo_root()
        .join("resources/blueprint/plasma_collector.yml")
        .to_string_lossy()
        .into_owned();
    let yaml = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_error) => panic!("Could not read file {path}"),
    };
    let mut gravithrust = Gravithrust::new(
        0.005,       // diameter
        32,          // substep per tick
        0.000000004, // max_rotation_speed
        32,          // grid_side
        0.00001,     // max_speed_at_target
        0.0001,      // forward_max_speed
        30.0,        // forward_max_angle
        35.0,        // slow_down_max_angle
        0.00025,     // slow_down_max_speed_to_target_ratio
        0.00005,     // booster_acceleration
    );
    let _ = gravithrust.add_ship(&yaml, 0.55, 0.5);
    gravithrust
}
pub fn set_job_by_path(g: &mut Gravithrust, path: &str) -> Result<()> {
    let job_json = std::fs::read_to_string(path)?;
    g.set_job(0, &job_json);
    Ok(())
}

pub mod alchemy;
pub mod helpers;

use std::path::PathBuf;

/// Locate the gravitle repository root.
///
/// The original build scripts hard-coded `$HOME/github.com/loicbourgois/gravitle`.
/// The evaluation checkout lives elsewhere, so prefer (in order):
///   1. `GRAVITLE_ROOT` override;
///   2. the parent of `CARGO_MANIFEST_DIR` (the `gravithrust/` crate dir);
///   3. the legacy `$HOME/github.com/loicbourgois/gravitle` layout.
pub fn gravitle_root() -> PathBuf {
    if let Ok(p) = std::env::var("GRAVITLE_ROOT")
        && !p.is_empty()
    {
        return PathBuf::from(p);
    }
    if let Ok(manifest) = std::env::var("CARGO_MANIFEST_DIR") {
        let manifest_dir = PathBuf::from(manifest);
        if let Some(parent) = manifest_dir.parent()
            && parent.join("resources/template/kind_generated.rs").exists()
        {
            return parent.to_path_buf();
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("github.com/loicbourgois/gravitle");
    }
    PathBuf::from(".")
}

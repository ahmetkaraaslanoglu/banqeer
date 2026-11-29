//! Disk-backed response body store (ADR-0006). Only startup cleanup so far.

use std::io;
use std::path::{Path, PathBuf};

/// Name of the temporary body directory inside the app cache directory.
pub const RESPONSES_DIR_NAME: &str = "responses";

/// Deletes and recreates `<cache_dir>/responses/`, removing files left by a
/// previous session or a crash. Returns the (empty) directory path.
pub fn reset_responses_dir(cache_dir: &Path) -> io::Result<PathBuf> {
    let dir = cache_dir.join(RESPONSES_DIR_NAME);
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_missing_directory() {
        let cache = tempfile::tempdir().unwrap();
        let dir = reset_responses_dir(cache.path()).unwrap();
        assert!(dir.is_dir());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    }

    #[test]
    fn empties_existing_directory() {
        let cache = tempfile::tempdir().unwrap();
        let dir = cache.path().join(RESPONSES_DIR_NAME);
        std::fs::create_dir_all(dir.join("nested")).unwrap();
        std::fs::write(dir.join("old.body"), b"leftover").unwrap();

        let dir = reset_responses_dir(cache.path()).unwrap();
        assert!(dir.is_dir());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    }
}

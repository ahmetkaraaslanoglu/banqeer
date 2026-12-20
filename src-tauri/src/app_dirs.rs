//! Where the app keeps its data and cache.
//!
//! Development builds (`pnpm tauri dev`, debug) use their own folders,
//! `<identifier>.dev`, so trying unreleased changes (such as a new migration)
//! never touches the data of an installed banqeer (ADR-0020, task 0036).

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

/// Appended to the folder names of development builds.
pub const DEV_SUFFIX: &str = ".dev";

/// `path` with [`DEV_SUFFIX`] on its last component when `dev` is set.
pub fn for_build(path: &Path, dev: bool) -> PathBuf {
    if !dev {
        return path.to_path_buf();
    }
    let mut name = path.file_name().map(ToOwned::to_owned).unwrap_or_default();
    name.push(DEV_SUFFIX);
    path.with_file_name(name)
}

/// The data folder (database) of this build.
pub fn data_dir<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    Ok(for_build(
        &app.path().app_data_dir()?,
        cfg!(debug_assertions),
    ))
}

/// The cache folder (temporary response bodies) of this build.
pub fn cache_dir<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    Ok(for_build(
        &app.path().app_cache_dir()?,
        cfg!(debug_assertions),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dev_builds_get_their_own_folder() {
        let installed = Path::new("/Users/me/Library/Application Support/dev.banqeer.desktop");
        assert_eq!(for_build(installed, false), installed);
        assert_eq!(
            for_build(installed, true),
            Path::new("/Users/me/Library/Application Support/dev.banqeer.desktop.dev")
        );
    }
}

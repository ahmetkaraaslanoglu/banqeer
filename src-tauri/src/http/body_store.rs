//! Disk-backed response body store (ADR-0006): one temporary file per
//! execution in `<app cache dir>/responses/`, a session budget, and cleanup
//! at startup and exit. File names come from the parsed execution UUID only.
//! Nothing here logs paths.

use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use uuid::Uuid;

use crate::error::{AppError, ErrorCode};
use crate::models::response::SavedBody;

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

/// At most this many body files are kept per session.
pub const MAX_FILES: usize = 50;
/// At most this many bytes of body files are kept per session (1 GiB).
pub const MAX_TOTAL_BYTES: u64 = 1024 * 1024 * 1024;

/// Deletes the whole responses directory (normal exit; best effort).
pub fn remove_responses_dir(dir: &Path) -> io::Result<()> {
    match std::fs::remove_dir_all(dir) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

fn remove_file_quietly(path: &Path) {
    if let Err(error) = std::fs::remove_file(path)
        && error.kind() != io::ErrorKind::NotFound
    {
        log::warn!("body store: could not delete a temporary body file");
    }
}

/// Suffix of the temporary file a save writes next to its target.
pub const PART_SUFFIX: &str = ".banqeer-part";

fn body_gone() -> AppError {
    AppError::new(
        ErrorCode::NotFound,
        "The response body is no longer available. Send the request again.",
    )
}

/// Temporary body files of this session, oldest first, plus the paths the
/// user saved bodies to (never cleaned up, ADR-0006).
pub struct BodyStore {
    dir: PathBuf,
    max_files: usize,
    max_total_bytes: u64,
    /// `(execution id, size in bytes)` of every completed body, oldest first.
    entries: Mutex<VecDeque<(Uuid, u64)>>,
    /// Last saved copy per execution (this session only).
    saved: Mutex<HashMap<Uuid, PathBuf>>,
}

impl BodyStore {
    /// A store over `dir` (already created by [`reset_responses_dir`]) with
    /// the ADR-0006 budget.
    pub fn new(dir: PathBuf) -> Self {
        Self::with_budget(dir, MAX_FILES, MAX_TOTAL_BYTES)
    }

    /// A store with a custom budget (tests).
    pub fn with_budget(dir: PathBuf, max_files: usize, max_total_bytes: u64) -> Self {
        Self {
            dir,
            max_files,
            max_total_bytes,
            entries: Mutex::new(VecDeque::new()),
            saved: Mutex::new(HashMap::new()),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// `<dir>/<uuid>.body`.
    pub fn path_for(&self, id: &Uuid) -> PathBuf {
        self.dir.join(format!("{}.body", id.hyphenated()))
    }

    /// Records a completed body, then deletes the oldest other files while
    /// the budget is exceeded.
    pub fn register(&self, id: Uuid, size: u64) {
        let Ok(mut entries) = self.entries.lock() else {
            return;
        };
        entries.retain(|(existing, _)| *existing != id);
        entries.push_back((id, size));
        let mut total: u64 = entries.iter().map(|(_, size)| size).sum();
        while entries.len() > 1 && (entries.len() > self.max_files || total > self.max_total_bytes)
        {
            if let Some((old, old_size)) = entries.pop_front() {
                total -= old_size;
                remove_file_quietly(&self.path_for(&old));
            }
        }
    }

    /// Deletes the file of `id` (partial or complete) and forgets it.
    pub fn discard(&self, id: &Uuid) {
        if let Ok(mut entries) = self.entries.lock() {
            entries.retain(|(existing, _)| existing != id);
        }
        remove_file_quietly(&self.path_for(id));
    }

    /// The body file of a completed execution, if it still exists.
    pub fn get(&self, id: &Uuid) -> Option<PathBuf> {
        let known = self
            .entries
            .lock()
            .ok()?
            .iter()
            .any(|(existing, _)| existing == id);
        let path = self.path_for(id);
        (known && path.is_file()).then_some(path)
    }

    /// Whether `target` lies inside the temporary responses directory.
    fn is_inside_store(&self, target: &Path) -> bool {
        if target.starts_with(&self.dir) {
            return true;
        }
        let (Some(parent), Ok(dir)) = (target.parent(), self.dir.canonicalize()) else {
            return false;
        };
        parent
            .canonicalize()
            .is_ok_and(|parent| parent.starts_with(dir))
    }

    /// Copies the full body of `id` to `target` (through a part file and a
    /// rename) and records `target` as its saved copy.
    pub fn save_body(&self, id: &Uuid, target: &Path) -> Result<SavedBody, AppError> {
        let source = self.get(id).ok_or_else(body_gone)?;
        let invalid =
            || AppError::validation("filePath", "Choose a different place to save the file.");
        let Some(file_name) = target.file_name() else {
            return Err(invalid());
        };
        if !target.is_absolute() || self.is_inside_store(target) {
            return Err(invalid());
        }

        let mut part_name = OsString::from(file_name);
        part_name.push(PART_SUFFIX);
        let part = target.with_file_name(part_name);
        let copied = std::fs::copy(&source, &part).and_then(|bytes| {
            std::fs::rename(&part, target)?;
            Ok(bytes)
        });
        let bytes_written = match copied {
            Ok(bytes) => bytes,
            Err(_) => {
                remove_file_quietly(&part);
                return Err(AppError::new(
                    ErrorCode::Io,
                    "The response body could not be saved.",
                ));
            }
        };

        if let Ok(mut saved) = self.saved.lock() {
            saved.insert(*id, target.to_path_buf());
        }
        Ok(SavedBody {
            saved_path: target.to_string_lossy().into_owned(),
            bytes_written,
        })
    }

    /// The saved copy of `id`, if one was recorded and still exists.
    pub fn saved_file(&self, id: &Uuid) -> Result<PathBuf, AppError> {
        let path = self
            .saved
            .lock()
            .ok()
            .and_then(|saved| saved.get(id).cloned());
        match path {
            Some(path) if path.is_file() => Ok(path),
            _ => Err(AppError::new(
                ErrorCode::NotFound,
                "The saved file was not found.",
            )),
        }
    }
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

    fn store_with(files: usize, bytes: u64) -> (tempfile::TempDir, BodyStore) {
        let cache = tempfile::tempdir().unwrap();
        let dir = reset_responses_dir(cache.path()).unwrap();
        (cache, BodyStore::with_budget(dir, files, bytes))
    }

    fn write_body(store: &BodyStore, size: usize) -> Uuid {
        let id = Uuid::now_v7();
        std::fs::write(store.path_for(&id), vec![b'x'; size]).unwrap();
        store.register(id, size as u64);
        id
    }

    #[test]
    fn path_uses_the_hyphenated_uuid() {
        let (_cache, store) = store_with(5, 100);
        let id = Uuid::parse_str("A0B1C2D3-E4F5-4A6B-8C7D-9E0F1A2B3C4D").unwrap();
        assert_eq!(
            store.path_for(&id),
            store
                .dir()
                .join("a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d.body")
        );
    }

    #[test]
    fn evicts_the_oldest_files_by_count() {
        let (_cache, store) = store_with(2, 1_000);
        let first = write_body(&store, 1);
        let second = write_body(&store, 1);
        let third = write_body(&store, 1);
        assert_eq!(store.get(&first), None);
        assert!(!store.path_for(&first).exists());
        assert!(store.get(&second).is_some());
        assert!(store.get(&third).is_some());
    }

    #[test]
    fn evicts_the_oldest_files_by_size_but_keeps_the_new_one() {
        let (_cache, store) = store_with(10, 10);
        let first = write_body(&store, 4);
        let second = write_body(&store, 4);
        let third = write_body(&store, 4);
        assert!(store.get(&first).is_none());
        assert!(store.get(&second).is_some());
        assert!(store.get(&third).is_some());

        let big = write_body(&store, 50);
        assert!(store.get(&big).is_some(), "the new body is never evicted");
        assert!(store.get(&second).is_none());
        assert!(store.get(&third).is_none());
    }

    #[test]
    fn discard_deletes_partial_and_known_files() {
        let (_cache, store) = store_with(5, 100);
        let partial = Uuid::now_v7();
        std::fs::write(store.path_for(&partial), b"part").unwrap();
        store.discard(&partial);
        assert!(!store.path_for(&partial).exists());

        let known = write_body(&store, 3);
        store.discard(&known);
        assert!(store.get(&known).is_none());
        assert!(!store.path_for(&known).exists());
        store.discard(&Uuid::now_v7());
    }

    fn expect_code(result: Result<impl Sized, AppError>, code: ErrorCode) {
        let Err(error) = result else {
            panic!("expected an error");
        };
        assert_eq!(error.code, code);
    }

    #[test]
    fn save_copies_the_full_body_and_records_the_path() {
        let (_cache, store) = store_with(5, u64::MAX);
        let size = 3 * 1024 * 1024 + 7;
        let id = Uuid::now_v7();
        let body: Vec<u8> = (0..size).map(|i| (i % 251) as u8).collect();
        std::fs::write(store.path_for(&id), &body).unwrap();
        store.register(id, size as u64);
        let out = tempfile::tempdir().unwrap();
        let target = out.path().join("body.bin");
        std::fs::write(&target, b"old").unwrap();

        let saved = store.save_body(&id, &target).unwrap();
        assert_eq!(saved.bytes_written, size as u64);
        assert_eq!(saved.saved_path, target.to_string_lossy());
        assert_eq!(std::fs::read(&target).unwrap(), body);
        assert_eq!(store.saved_file(&id).unwrap(), target);
        assert_eq!(
            std::fs::read_dir(out.path()).unwrap().count(),
            1,
            "no part file"
        );

        // A later save replaces the record.
        let second = out.path().join("again.bin");
        store.save_body(&id, &second).unwrap();
        assert_eq!(store.saved_file(&id).unwrap(), second);

        // The saved file disappearing hides it.
        std::fs::remove_file(&second).unwrap();
        expect_code(store.saved_file(&id), ErrorCode::NotFound);
        expect_code(store.saved_file(&Uuid::now_v7()), ErrorCode::NotFound);
    }

    #[test]
    fn save_needs_a_live_body() {
        let (_cache, store) = store_with(1, 1_000);
        let out = tempfile::tempdir().unwrap();
        let target = out.path().join("a.txt");
        expect_code(
            store.save_body(&Uuid::now_v7(), &target),
            ErrorCode::NotFound,
        );

        let discarded = write_body(&store, 2);
        store.discard(&discarded);
        expect_code(store.save_body(&discarded, &target), ErrorCode::NotFound);

        let evicted = write_body(&store, 2);
        store.save_body(&evicted, &target).unwrap();
        write_body(&store, 2);
        expect_code(store.save_body(&evicted, &target), ErrorCode::NotFound);
        // Eviction keeps the saved copy and its record.
        assert_eq!(store.saved_file(&evicted).unwrap(), target);
    }

    #[test]
    fn save_rejects_bad_targets() {
        let (_cache, store) = store_with(5, 1_000);
        let id = write_body(&store, 4);
        let check = |target: &Path, code: ErrorCode| {
            expect_code(store.save_body(&id, target), code);
        };
        check(Path::new("relative.txt"), ErrorCode::Validation);
        check(&store.dir().join("inside.txt"), ErrorCode::Validation);
        check(Path::new("/"), ErrorCode::Validation);

        let out = tempfile::tempdir().unwrap();
        let missing = out.path().join("missing").join("a.txt");
        check(&missing, ErrorCode::Io);
        assert!(!out.path().join("missing").exists());
        expect_code(store.saved_file(&id), ErrorCode::NotFound);
    }

    #[test]
    fn remove_responses_dir_deletes_everything_and_tolerates_absence() {
        let (_cache, store) = store_with(5, 100);
        write_body(&store, 3);
        remove_responses_dir(store.dir()).unwrap();
        assert!(!store.dir().exists());
        remove_responses_dir(store.dir()).unwrap();
    }
}

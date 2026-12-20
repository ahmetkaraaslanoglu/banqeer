//! The workspace registry, `workspaces.json` in the data folder (ADR-0021).
//!
//! Each workspace is one SQLite file. The Default workspace is the original
//! `banqeer.db`, which also holds the shared settings; others live in
//! `workspaces/<id>.db`. Names are the user's: never log them.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::DB_FILE_NAME;
use crate::error::{AppError, ErrorCode};

/// Registry file name in the data folder.
pub const REGISTRY_FILE: &str = "workspaces.json";
/// Folder of the non-default workspace files.
pub const WORKSPACES_DIR: &str = "workspaces";
/// Name of the workspace created on first start.
pub const DEFAULT_NAME: &str = "Default";
/// Longest workspace name, in characters.
pub const MAX_NAME_CHARS: usize = 64;

/// One workspace as stored in the registry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEntry {
    /// Stable id, kept on rename (ready for cloud linking, ADR-0021).
    pub id: String,
    pub name: String,
    /// Database file, relative to the data folder.
    pub file: String,
    pub created_at: String,
}

impl WorkspaceEntry {
    /// The Default workspace is the original database file.
    pub fn is_default(&self) -> bool {
        self.file == DB_FILE_NAME
    }
}

/// The whole registry file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    pub version: u32,
    pub active_id: String,
    pub workspaces: Vec<WorkspaceEntry>,
}

fn registry_error() -> AppError {
    AppError::new(ErrorCode::Io, "The workspace list could not be saved.")
}

fn not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The workspace was not found.")
}

impl Registry {
    /// A registry with only the Default workspace.
    pub fn new_default(created_at: &str) -> Self {
        let id = Uuid::now_v7().to_string();
        Self {
            version: 1,
            active_id: id.clone(),
            workspaces: vec![WorkspaceEntry {
                id,
                name: DEFAULT_NAME.to_owned(),
                file: DB_FILE_NAME.to_owned(),
                created_at: created_at.to_owned(),
            }],
        }
    }

    pub fn find(&self, id: &str) -> Result<&WorkspaceEntry, AppError> {
        self.workspaces
            .iter()
            .find(|workspace| workspace.id == id)
            .ok_or_else(not_found)
    }

    pub fn default_entry(&self) -> &WorkspaceEntry {
        self.workspaces
            .iter()
            .find(|workspace| workspace.is_default())
            .unwrap_or(&self.workspaces[0])
    }

    pub fn active(&self) -> &WorkspaceEntry {
        self.find(&self.active_id)
            .unwrap_or_else(|_| self.default_entry())
    }

    /// The trimmed name, or a `validation` error (required, at most 64
    /// characters, unique ignoring case; `except` is the workspace being
    /// renamed).
    pub fn checked_name(&self, name: &str, except: Option<&str>) -> Result<String, AppError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::validation("name", "The name is required."));
        }
        if name.chars().count() > MAX_NAME_CHARS {
            return Err(AppError::validation(
                "name",
                "The name is too long (64 characters at most).",
            ));
        }
        let lower = name.to_lowercase();
        if self.workspaces.iter().any(|workspace| {
            Some(workspace.id.as_str()) != except && workspace.name.to_lowercase() == lower
        }) {
            return Err(AppError::validation(
                "name",
                "A workspace with this name already exists.",
            ));
        }
        Ok(name.to_owned())
    }

    /// Adds a workspace and returns it (not activated).
    pub fn add(&mut self, name: &str, created_at: &str) -> Result<WorkspaceEntry, AppError> {
        let name = self.checked_name(name, None)?;
        let id = Uuid::now_v7().to_string();
        let entry = WorkspaceEntry {
            file: format!("{WORKSPACES_DIR}/{id}.db"),
            id,
            name,
            created_at: created_at.to_owned(),
        };
        self.workspaces.push(entry.clone());
        Ok(entry)
    }

    pub fn rename(&mut self, id: &str, name: &str) -> Result<(), AppError> {
        let name = self.checked_name(name, Some(id))?;
        let entry = self
            .workspaces
            .iter_mut()
            .find(|workspace| workspace.id == id)
            .ok_or_else(not_found)?;
        entry.name = name;
        Ok(())
    }

    /// Removes a workspace from the list (not Default, not the active one)
    /// and returns it, so its file can be deleted.
    pub fn remove(&mut self, id: &str) -> Result<WorkspaceEntry, AppError> {
        let entry = self.find(id)?.clone();
        if entry.is_default() {
            return Err(AppError::validation(
                "id",
                "The Default workspace can't be deleted.",
            ));
        }
        if self.active_id == id {
            return Err(AppError::validation(
                "id",
                "Switch to another workspace before deleting this one.",
            ));
        }
        self.workspaces.retain(|workspace| workspace.id != id);
        Ok(entry)
    }
}

/// Path of the registry file.
pub fn registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join(REGISTRY_FILE)
}

/// Path of a workspace's database file.
pub fn database_path(data_dir: &Path, entry: &WorkspaceEntry) -> PathBuf {
    data_dir.join(&entry.file)
}

/// Reads the registry; `None` when it does not exist yet. An unreadable or
/// invalid file is an error (it is never silently replaced).
pub fn load(data_dir: &Path) -> Result<Option<Registry>, AppError> {
    let path = registry_path(data_dir);
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => {
            return Err(AppError::new(
                ErrorCode::Io,
                "The workspace list could not be read.",
            ));
        }
    };
    let registry: Registry = serde_json::from_slice(&bytes)
        .map_err(|_| AppError::new(ErrorCode::Parse, "The workspace list is damaged."))?;
    if registry.workspaces.is_empty() || !registry.workspaces.iter().any(WorkspaceEntry::is_default)
    {
        return Err(AppError::new(
            ErrorCode::Parse,
            "The workspace list is damaged.",
        ));
    }
    Ok(Some(registry))
}

/// Writes the registry through a temporary file and a rename.
pub fn save(data_dir: &Path, registry: &Registry) -> Result<(), AppError> {
    let path = registry_path(data_dir);
    let temporary = data_dir.join(format!("{REGISTRY_FILE}.tmp"));
    let mut bytes = serde_json::to_vec_pretty(registry).map_err(|_| registry_error())?;
    bytes.push(b'\n');
    std::fs::write(&temporary, bytes)
        .and_then(|()| std::fs::rename(&temporary, &path))
        .map_err(|_| {
            let _ = std::fs::remove_file(&temporary);
            registry_error()
        })
}

/// Deletes a workspace database with its WAL and shared-memory files.
pub fn delete_files(path: &Path) -> Result<(), AppError> {
    for suffix in ["", "-wal", "-shm"] {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        match std::fs::remove_file(PathBuf::from(name)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => {
                return Err(AppError::new(
                    ErrorCode::Io,
                    "The workspace file could not be deleted.",
                ));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "workspaces_tests.rs"]
mod tests;

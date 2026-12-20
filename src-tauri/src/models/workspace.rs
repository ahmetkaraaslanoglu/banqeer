//! Workspace IPC types (ADR-0021, `ipc-contracts.md#workspaces`).

use serde::{Deserialize, Serialize};

/// A workspace as shown in the UI. Names are the user's: never log them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Workspace {
    pub id: String,
    pub name: String,
    /// The original workspace (`banqeer.db`); can't be deleted.
    pub is_default: bool,
    pub created_at: String,
}

/// Every workspace and the active one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceList {
    pub active_id: String,
    pub workspaces: Vec<Workspace>,
}

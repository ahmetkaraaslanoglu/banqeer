//! Collection, folder, and saved request commands
//! (`ipc-contracts.md#collections-folders-requests`).

use tauri::State;

use crate::db;
use crate::error::AppError;
use crate::models::collection::{
    Collection, CollectionTree, Folder, FolderNode, MoveItemInput, SaveRequestInput, SavedRequest,
};
use crate::state::AppState;

/// `collection_list`: every collection with its full tree.
#[tauri::command]
pub async fn collection_list(state: State<'_, AppState>) -> Result<Vec<CollectionTree>, AppError> {
    db::collections::list(&state.db()).await
}

/// `collection_create`: a new collection, placed last.
#[tauri::command]
pub async fn collection_create(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> Result<Collection, AppError> {
    db::collections::create_collection(&state.db(), &name, description.as_deref()).await
}

/// `collection_update`: rename and replace the description.
#[tauri::command]
pub async fn collection_update(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
) -> Result<Collection, AppError> {
    db::collections::update_collection(&state.db(), &id, &name, description.as_deref()).await
}

/// `collection_delete`: delete a collection with its contents.
#[tauri::command]
pub async fn collection_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::collections::delete_collection(&state.db(), &id).await
}

/// `collection_duplicate`: deep copy, placed after the original.
#[tauri::command]
pub async fn collection_duplicate(
    state: State<'_, AppState>,
    id: String,
) -> Result<CollectionTree, AppError> {
    db::collections::duplicate_collection(&state.db(), &id).await
}

/// `folder_create`: a new folder, placed last among its sibling folders.
#[tauri::command]
pub async fn folder_create(
    state: State<'_, AppState>,
    collection_id: String,
    parent_folder_id: Option<String>,
    name: String,
) -> Result<Folder, AppError> {
    db::collections::create_folder(
        &state.db(),
        &collection_id,
        parent_folder_id.as_deref(),
        &name,
    )
    .await
}

/// `folder_update`: rename a folder.
#[tauri::command]
pub async fn folder_update(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<Folder, AppError> {
    db::collections::update_folder(&state.db(), &id, &name).await
}

/// `folder_set_description`: replace a folder's markdown description
/// (`null` or blank clears it; ADR-0020).
#[tauri::command]
pub async fn folder_set_description(
    state: State<'_, AppState>,
    id: String,
    description: Option<String>,
) -> Result<Folder, AppError> {
    db::collections::set_folder_description(&state.db(), &id, description.as_deref()).await
}

/// `folder_delete`: delete a folder with its contents.
#[tauri::command]
pub async fn folder_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::collections::delete_folder(&state.db(), &id).await
}

/// `folder_duplicate`: deep copy, placed after the original.
#[tauri::command]
pub async fn folder_duplicate(
    state: State<'_, AppState>,
    id: String,
) -> Result<FolderNode, AppError> {
    db::collections::duplicate_folder(&state.db(), &id).await
}

/// `request_get`: one saved request with its draft.
#[tauri::command]
pub async fn request_get(state: State<'_, AppState>, id: String) -> Result<SavedRequest, AppError> {
    db::collections::get_request(&state.db(), &id).await
}

/// `request_save`: create (`id` missing) or update a saved request.
#[tauri::command]
pub async fn request_save(
    state: State<'_, AppState>,
    input: SaveRequestInput,
) -> Result<SavedRequest, AppError> {
    db::collections::save_request(&state.db(), &input).await
}

/// `request_delete`: delete a saved request.
#[tauri::command]
pub async fn request_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::collections::delete_request(&state.db(), &id).await
}

/// `request_duplicate`: copy, placed after the original.
#[tauri::command]
pub async fn request_duplicate(
    state: State<'_, AppState>,
    id: String,
) -> Result<SavedRequest, AppError> {
    db::collections::duplicate_request(&state.db(), &id).await
}

/// `item_move`: move a folder or request.
#[tauri::command]
pub async fn item_move(state: State<'_, AppState>, input: MoveItemInput) -> Result<(), AppError> {
    db::collections::move_item(&state.db(), &input).await
}

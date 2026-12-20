//! banqeer native core: Tauri builder, plugins, startup, command registration.

pub mod app_dirs;
pub mod codecs;
pub mod commands;
pub mod db;
pub mod error;
pub mod http;
pub mod menu;
pub mod models;
pub mod state;
pub mod update;
pub mod variables;
pub mod window_size;
pub mod workspaces;

use tauri::{Manager, RunEvent};

use crate::state::AppState;

/// Opens the data, applies the stored theme, and registers the state.
fn setup_state(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app_dirs::data_dir(app.handle())?;
    let cache_dir = app_dirs::cache_dir(app.handle())?;
    let state = tauri::async_runtime::block_on(AppState::initialize(&data_dir, &cache_dir))?;
    // Set the window theme before the webview loads its page, so the
    // first paint already uses the stored theme (ADR-0013).
    let theme = tauri::async_runtime::block_on(db::settings::get_ui(&state.settings_db))
        .map(|settings| settings.theme)
        .unwrap_or_else(|_| {
            log::warn!("startup: theme could not be read, following the system");
            models::settings::Theme::System
        });
    commands::settings::apply_window_theme(app, theme);
    app.manage(state);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // macOS: our own menu, so Cmd+W closes the active request tab, not the
    // window. Windows and Linux keep no native menu.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build);
    let result = builder
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        // Used from Rust only (reveal saved files); no `opener:*` permission
        // is granted to the webview.
        .plugin(tauri_plugin_opener::init())
        .on_menu_event(|app, event| menu::handle(app, &event))
        .setup(|app| {
            log::info!("startup: begin");
            let started = setup_state(app);
            // The window is created hidden; it is sized and shown after the
            // theme is set, and also when a step above failed.
            window_size::fit_main_window(app);
            started?;
            log::info!("startup: complete");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::app::app_open_link,
            commands::collections::collection_list,
            commands::collections::collection_create,
            commands::collections::collection_update,
            commands::collections::collection_delete,
            commands::collections::collection_duplicate,
            commands::collections::folder_create,
            commands::collections::folder_update,
            commands::collections::folder_set_description,
            commands::examples::example_list,
            commands::examples::example_create,
            commands::examples::example_rename,
            commands::examples::example_delete,
            commands::workspaces::workspace_list,
            commands::workspaces::workspace_create,
            commands::workspaces::workspace_rename,
            commands::workspaces::workspace_delete,
            commands::workspaces::workspace_switch,
            commands::settings::update_check,
            commands::settings::update_settings_get,
            commands::settings::update_settings_update,
            commands::collections::folder_delete,
            commands::collections::folder_duplicate,
            commands::collections::request_get,
            commands::collections::request_save,
            commands::collections::request_delete,
            commands::collections::request_duplicate,
            commands::collections::item_move,
            commands::environments::environment_list,
            commands::environments::environment_save,
            commands::environments::environment_delete,
            commands::environments::environment_set_active,
            commands::environments::environment_group_list,
            commands::environments::environment_group_save,
            commands::environments::environment_group_delete,
            commands::data::data_settings_get,
            commands::data::data_settings_update,
            commands::data::data_location,
            commands::data::data_reveal,
            commands::data::data_reset,
            commands::history::history_list,
            commands::history::history_get,
            commands::history::history_delete,
            commands::history::history_clear,
            commands::http::http_execute,
            commands::http::http_cancel,
            commands::import_export::curl_import,
            commands::import_export::curl_export,
            commands::import_export::collection_export,
            commands::import_export::collection_import,
            commands::import_export::postman_import,
            commands::import_export::postman_export,
            commands::import_export::openapi_import,
            commands::import_export::openapi_export,
            commands::response::response_save_body,
            commands::response::response_reveal_saved_file,
            commands::settings::settings_get,
            commands::settings::settings_update,
            commands::settings::ui_settings_get,
            commands::settings::ui_settings_update,
            commands::tabs::tabs_load,
            commands::tabs::tabs_save,
        ])
        .build(tauri::generate_context!());

    match result {
        Ok(app) => app.run(|handle, event| {
            if let RunEvent::Exit = event {
                remove_response_files(handle);
            }
        }),
        Err(error) => {
            log::error!("banqeer failed to start: {error}");
            log::logger().flush();
            eprintln!("banqeer failed to start: {error}");
            std::process::exit(1);
        }
    }
}

/// Deletes the temporary response directory on normal exit (best effort;
/// the next startup resets it anyway, ADR-0006).
fn remove_response_files(handle: &tauri::AppHandle) {
    if let Some(state) = handle.try_state::<AppState>()
        && http::body_store::remove_responses_dir(state.body_store.dir()).is_err()
    {
        log::warn!("exit: could not delete the temporary response directory");
    }
}

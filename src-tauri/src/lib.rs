//! Banqeer native core: Tauri builder, plugins, startup, command registration.

pub mod codecs;
pub mod commands;
pub mod db;
pub mod error;
pub mod http;
pub mod models;
pub mod state;
pub mod variables;

use tauri::Manager;

use crate::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        // Used from Rust only (reveal saved files); no `opener:*` permission
        // is granted to the webview.
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            log::info!("startup: begin");
            let paths = app.path();
            let data_dir = paths.app_data_dir()?;
            let cache_dir = paths.app_cache_dir()?;
            let state =
                tauri::async_runtime::block_on(AppState::initialize(&data_dir, &cache_dir))?;
            app.manage(state);
            log::info!("startup: complete");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::environments::environment_list,
            commands::environments::environment_save,
            commands::environments::environment_delete,
            commands::environments::environment_set_active,
            commands::settings::settings_get,
            commands::settings::settings_update,
        ])
        .run(tauri::generate_context!());

    if let Err(error) = result {
        log::error!("Banqeer failed to start: {error}");
        log::logger().flush();
        eprintln!("Banqeer failed to start: {error}");
        std::process::exit(1);
    }
}

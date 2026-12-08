//! The native application menu (macOS).
//!
//! The default macOS menu binds Cmd+W to "Close Window", which closed the
//! whole app window while the user wanted to close a request tab. This menu
//! binds Cmd+W to "Close Tab", which asks the webview to close its active
//! tab, and moves "Close Window" to Cmd+Shift+W. On Windows and Linux there
//! is no native menu; the webview handles Ctrl+W itself.

use tauri::menu::{Menu, MenuBuilder, MenuEvent, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// Menu item id of "Close Tab".
pub const CLOSE_TAB_ID: &str = "close-tab";
/// Menu item id of "Close Window".
pub const CLOSE_WINDOW_ID: &str = "close-window";
/// Event the webview listens to (`src/features/tabs/close-tab-shortcut.ts`).
pub const CLOSE_TAB_EVENT: &str = "menu://close-tab";

/// The app, File, Edit, View, and Window menus. Edit keeps the standard
/// items so copy and paste work in the webview.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let app_menu = SubmenuBuilder::new(app, "banqeer")
        .about(None)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let close_tab = MenuItemBuilder::with_id(CLOSE_TAB_ID, "Close Tab")
        .accelerator("CmdOrCtrl+W")
        .build(app)?;
    let close_window = MenuItemBuilder::with_id(CLOSE_WINDOW_ID, "Close Window")
        .accelerator("CmdOrCtrl+Shift+W")
        .build(app)?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&close_tab)
        .item(&close_window)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View").fullscreen().build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&app_menu, &file, &edit, &view, &window])
        .build()
}

/// What a menu click does: "Close Tab" goes to the webview, "Close Window"
/// closes the main window.
pub fn handle<R: Runtime>(app: &AppHandle<R>, event: &MenuEvent) {
    match event.id().as_ref() {
        CLOSE_TAB_ID => {
            if let Err(error) = app.emit_to("main", CLOSE_TAB_EVENT, ()) {
                log::warn!("menu: close tab could not be sent: {error}");
            }
        }
        CLOSE_WINDOW_ID => {
            if let Some(window) = app.get_webview_window("main")
                && let Err(error) = window.close()
            {
                log::warn!("menu: close window failed: {error}");
            }
        }
        _ => {}
    }
}

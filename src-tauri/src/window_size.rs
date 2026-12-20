//! The main window's first size, fitted to the screen it opens on.
//!
//! A fixed 1200 × 800 window is too large on many Windows laptops (for
//! example 1366 × 768 or 1920 × 1080 at 150 % scaling), so the window
//! starts smaller on Windows and never larger than 85 % of the screen.

use tauri::{LogicalSize, Manager, Runtime};

/// Preferred size on macOS and Linux, in logical pixels.
pub const DEFAULT_SIZE: (f64, f64) = (1200.0, 800.0);
/// Preferred size on Windows, in logical pixels.
pub const WINDOWS_SIZE: (f64, f64) = (1100.0, 700.0);
/// The window never starts smaller than this (the configured minimum).
pub const MIN_SIZE: (f64, f64) = (800.0, 500.0);
/// Largest share of the screen the window starts with.
pub const MAX_SCREEN_SHARE: f64 = 0.85;

/// The first size for a screen of `screen` logical pixels.
pub fn initial_size(screen: (f64, f64), windows: bool) -> (f64, f64) {
    let preferred = if windows { WINDOWS_SIZE } else { DEFAULT_SIZE };
    let fit = |preferred: f64, screen: f64, min: f64| {
        preferred.min(screen * MAX_SCREEN_SHARE).max(min).round()
    };
    (
        fit(preferred.0, screen.0, MIN_SIZE.0),
        fit(preferred.1, screen.1, MIN_SIZE.1),
    )
}

/// Sizes and centers the main window for its screen, then shows it. The
/// window is created hidden (`tauri.conf.json`), so it never appears at the
/// wrong size; it is shown even if sizing fails.
pub fn fit_main_window<R: Runtime>(app: &tauri::App<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Ok(Some(monitor)) = window.current_monitor() {
        let scale = monitor.scale_factor();
        let physical = monitor.size();
        let screen = (
            f64::from(physical.width) / scale,
            f64::from(physical.height) / scale,
        );
        let (width, height) = initial_size(screen, cfg!(target_os = "windows"));
        if window.set_size(LogicalSize::new(width, height)).is_err() {
            log::warn!("startup: the window size could not be set");
        }
        let _ = window.center();
    }
    if window.show().is_err() {
        log::warn!("startup: the window could not be shown");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_the_preferred_size_on_large_screens() {
        assert_eq!(initial_size((2560.0, 1440.0), false), (1200.0, 800.0));
        assert_eq!(initial_size((2560.0, 1440.0), true), (1100.0, 700.0));
    }

    #[test]
    fn fits_small_or_scaled_screens() {
        // 1920 × 1080 at 150 %: 1280 × 720 logical.
        assert_eq!(initial_size((1280.0, 720.0), true), (1088.0, 612.0));
        // 1366 × 768 laptop.
        assert_eq!(initial_size((1366.0, 768.0), true), (1100.0, 653.0));
    }

    #[test]
    fn never_goes_below_the_minimum() {
        assert_eq!(initial_size((800.0, 480.0), true), (800.0, 500.0));
    }
}

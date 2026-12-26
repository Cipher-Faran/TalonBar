use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

pub const BAR_WIDTH: f64 = 820.0;
pub const PEEK_WIDTH: f64 = 148.0;
pub const PEEK_HEIGHT: f64 = 14.0;
/// Height used until the frontend reports its measured height.
pub const EXPANDED_HEIGHT: f64 = 560.0;

/// Shared window shell state. `expanded` mirrors the frontend layout,
/// `edge` is "top", "left" or "right".
pub struct BarFlags {
    pub expanded: AtomicBool,
    pub edge: Mutex<String>,
    /// True while the user drags the window with the mouse.
    pub dragging: AtomicBool,
    /// True after the user moved the bar away from the docked edge.
    pub floating: AtomicBool,
    /// Top-left window position (physical pixels) chosen by the user.
    pub manual_pos: Mutex<Option<(i32, i32)>>,
}

impl Default for BarFlags {
    fn default() -> Self {
        Self {
            expanded: AtomicBool::new(true),
            edge: Mutex::new("top".into()),
            dragging: AtomicBool::new(false),
            floating: AtomicBool::new(false),
            manual_pos: Mutex::new(None),
        }
    }
}

#[derive(Clone, Serialize)]
pub struct BarState {
    pub expanded: bool,
}

pub fn normalize_edge(edge: &str) -> String {
    match edge {
        "left" => "left".into(),
        "right" => "right".into(),
        _ => "top".into(),
    }
}

pub fn current_edge(app: &AppHandle) -> String {
    app.state::<BarFlags>()
        .edge
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_else(|_| "top".into())
}

/// Resize and dock the transparent window. A height of 14 px or less is the
/// collapsed "peek pill" state; anything taller is the expanded bar.
pub fn apply_size(app: &AppHandle, height: f64, mark_expanded: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window is not ready".to_string())?;
    let expanded = height > 20.0;
    if mark_expanded {
        app.state::<BarFlags>()
            .expanded
            .store(expanded, Ordering::Relaxed);
    }
    let edge = current_edge(app);
    let width_logical = if expanded { BAR_WIDTH } else { PEEK_WIDTH };

    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let (scale, mon_x, mon_y, mon_w, mon_h) = match monitor {
        Some(m) => {
            let s = m.scale_factor() as f64;
            let pos = m.position();
            let size = m.size();
            (s, pos.x as f64, pos.y as f64, size.width as f64, size.height as f64)
        }
        None => (1.0, 0.0, 0.0, 1920.0, 1080.0),
    };

    let w_phys = (width_logical * scale).round().max(1.0) as u32;
    let h_phys = (height * scale).round().max(1.0) as u32;
    let w = w_phys as f64;
    let h = h_phys as f64;
    let margin = 8.0 * scale;

    let (mut x, mut y) = if expanded {
        match edge.as_str() {
            "left" => (mon_x + margin, mon_y + margin),
            "right" => (mon_x + mon_w - w - margin, mon_y + margin),
            _ => (mon_x + (mon_w - w) / 2.0, mon_y + margin * 0.5),
        }
    } else {
        // Collapsed: a small pill pinned to the selected edge.
        match edge.as_str() {
            "left" => (mon_x + margin * 0.5, mon_y + (mon_h - h) / 2.0),
            "right" => (mon_x + mon_w - w - margin * 0.5, mon_y + (mon_h - h) / 2.0),
            _ => (mon_x + (mon_w - w) / 2.0, mon_y + 2.0 * scale),
        }
    };

    // If the user dragged the bar somewhere, keep that spot on every resize.
    let floating = app.state::<BarFlags>().floating.load(Ordering::Relaxed);
    let manual = app
        .state::<BarFlags>()
        .manual_pos
        .lock()
        .ok()
        .and_then(|guard| *guard);
    if floating {
        if let Some((mx, my)) = manual {
            if expanded {
                x = mx as f64;
                y = my as f64;
            } else {
                x = mx as f64 + ((BAR_WIDTH - PEEK_WIDTH) * scale) / 2.0;
                y = my as f64;
            }
            let pad = margin * 0.25;
            let min_x = mon_x + pad;
            let max_x = mon_x + mon_w - w - pad;
            let min_y = mon_y + pad;
            let max_y = mon_y + mon_h - h - pad;
            if max_x >= min_x {
                x = x.clamp(min_x, max_x);
            }
            if max_y >= min_y {
                y = y.clamp(min_y, max_y);
            }
        }
    }

    window
        .set_size(PhysicalSize::new(w_phys, h_phys))
        .map_err(|e| format!("Could not resize the bar: {e}"))?;
    window
        .set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))
        .map_err(|e| format!("Could not move the bar: {e}"))?;
    Ok(())
}

/// Alt + Space: collapse to the pill, or expand and focus the search field.
pub fn toggle_bar(app: &AppHandle) {
    let was_expanded = app
        .state::<BarFlags>()
        .expanded
        .load(Ordering::Relaxed);
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if was_expanded {
        let _ = apply_size(app, PEEK_HEIGHT, true);
        let _ = app.emit("talon://bar-state", BarState { expanded: false });
    } else {
        let _ = window.show();
        let _ = apply_size(app, EXPANDED_HEIGHT, true);
        let _ = window.set_focus();
        let _ = app.emit("talon://bar-state", BarState { expanded: true });
    }
}

/// Show, expand and focus the bar (tray click / menu action).
pub fn show_bar(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = apply_size(app, EXPANDED_HEIGHT, true);
        let _ = window.set_focus();
        let _ = app.emit("talon://bar-state", BarState { expanded: true });
    }
}

/// Background watcher for auto-hide. It checks the real cursor position while
/// the bar is expanded and emits `talon://pointer-left` after the cursor stays
/// outside the window for 0.9 s. The frontend then collapses the bar to the
/// peek pill (unless a panel, shelf or text input is active).
pub fn spawn_autohide_watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut outside_since: Option<Instant> = None;
        let mut sent = false;
        let mut auto_hide = true;
        let mut tick: u32 = 0;
        loop {
            std::thread::sleep(Duration::from_millis(250));
            tick = tick.wrapping_add(1);
            if tick % 4 == 0 {
                auto_hide = crate::settings::read_settings(&app).auto_hide;
            }
            let flags = app.state::<BarFlags>();
            let expanded = flags.expanded.load(Ordering::Relaxed);
            let dragging = flags.dragging.load(Ordering::Relaxed);
            if !expanded || dragging || !auto_hide {
                outside_since = None;
                sent = false;
                continue;
            }
            let Some(window) = app.get_webview_window("main") else {
                continue;
            };
            if !window.is_visible().unwrap_or(false) {
                continue;
            }
            let (cursor, pos, size) = match (
                window.cursor_position(),
                window.outer_position(),
                window.outer_size(),
            ) {
                (Ok(cursor), Ok(pos), Ok(size)) => (cursor, pos, size),
                _ => continue,
            };
            let inside = cursor.x >= pos.x as f64
                && cursor.x < (pos.x + size.width as i32) as f64
                && cursor.y >= pos.y as f64
                && cursor.y < (pos.y + size.height as i32) as f64;
            if inside {
                outside_since = None;
                sent = false;
            } else if let Some(since) = outside_since {
                if !sent && since.elapsed() >= Duration::from_millis(900) {
                    sent = true;
                    let _ = app.emit("talon://pointer-left", ());
                }
            } else {
                outside_since = Some(Instant::now());
                sent = false;
            }
        }
    });
}

#[tauri::command]
pub fn set_bar_size(app: AppHandle, height: f64) -> Result<(), String> {
    apply_size(&app, height.clamp(PEEK_HEIGHT, 960.0), true)
}

/// Start a native window drag. The bar keeps its new spot until a dock edge is picked.
pub fn handle_moved(app: &AppHandle, pos: PhysicalPosition<i32>) {
    let flags = app.state::<BarFlags>();
    if !flags.dragging.load(Ordering::Relaxed) {
        return;
    }
    if let Ok(mut guard) = flags.manual_pos.lock() {
        *guard = Some((pos.x, pos.y));
    }
    flags.floating.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn start_bar_drag(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window is not ready".to_string())?;
    let flags = app.state::<BarFlags>();
    flags.dragging.store(true, Ordering::Relaxed);
    let result = window
        .start_dragging()
        .map_err(|e| format!("Could not drag the bar: {e}"));
    if result.is_ok() {
        if let Ok(pos) = window.outer_position() {
            if let Ok(mut guard) = flags.manual_pos.lock() {
                *guard = Some((pos.x, pos.y));
            }
            flags.floating.store(true, Ordering::Relaxed);
        }
    }
    flags.dragging.store(false, Ordering::Relaxed);
    result
}

#[tauri::command]
pub fn apply_edge(app: AppHandle, edge: String) -> Result<(), String> {
    let normalized = normalize_edge(&edge);
    let flags = app.state::<BarFlags>();
    {
        let mut guard = flags
            .edge
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        *guard = normalized;
    }
    // Choosing a dock edge snaps the bar back from a free position.
    flags.floating.store(false, Ordering::Relaxed);
    if let Ok(mut guard) = flags.manual_pos.lock() {
        *guard = None;
    }
    let expanded = flags.expanded.load(Ordering::Relaxed);
    let height = if expanded { EXPANDED_HEIGHT } else { PEEK_HEIGHT };
    apply_size(&app, height, false)
}

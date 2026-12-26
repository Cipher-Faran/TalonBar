use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// Folder for settings, macros, scratchpad and cached models.
pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No app data folder: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create app data folder: {e}"))?;
    Ok(dir)
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PinnedItem {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub edge: String,
    pub auto_hide: bool,
    pub hotkey: String,
    pub pinned: Vec<PinnedItem>,
    pub onboarded: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "obsidian".into(),
            edge: "top".into(),
            auto_hide: true,
            hotkey: "Alt + Space".into(),
            pinned: Vec::new(),
            onboarded: false,
        }
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("settings.json"))
}

pub fn read_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .unwrap_or_default()
}

pub fn write_settings(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app)?;
    let raw = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| format!("Could not save settings: {e}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: String,
    pub hotkey: String,
    pub data_dir: String,
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Settings {
    read_settings(&app)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    write_settings(&app, &settings)
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.to_string(),
        hotkey: "Alt + Space".into(),
        data_dir: data_dir(&app)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}

/* ----------------------------- Scratchpad ----------------------------- */

fn scratchpad_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("scratchpad.txt"))
}

#[tauri::command]
pub fn load_scratchpad(app: AppHandle) -> String {
    scratchpad_path(&app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub fn save_scratchpad(app: AppHandle, text: String) -> Result<(), String> {
    let path = scratchpad_path(&app)?;
    fs::write(path, text).map_err(|e| format!("Could not save scratchpad: {e}"))
}

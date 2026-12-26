//! One-click workspace macros: launch a group of apps, folders and URLs.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::commands::launch;
use crate::launcher::resolve_by_name;
use crate::settings::data_dir;

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Macro {
    pub id: String,
    pub name: String,
    pub items: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroRunResult {
    pub launched: usize,
    pub skipped: Vec<String>,
}

fn default_macros() -> Vec<Macro> {
    vec![
        Macro {
            id: "dev-mode".into(),
            name: "Dev Mode".into(),
            items: vec![
                "code".into(),
                "wt".into(),
                "https://github.com".into(),
                "http://localhost:3000".into(),
            ],
        },
        Macro {
            id: "focus".into(),
            name: "Focus".into(),
            items: vec!["notepad".into(), "https://calendar.google.com".into()],
        },
    ]
}

fn macros_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("macros.json"))
}

fn read_macros(app: &AppHandle) -> Vec<Macro> {
    macros_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Vec<Macro>>(&raw).ok())
        .unwrap_or_else(default_macros)
}

#[tauri::command]
pub fn list_macros(app: AppHandle) -> Vec<Macro> {
    read_macros(&app)
}

#[tauri::command]
pub fn save_macros(app: AppHandle, macros: Vec<Macro>) -> Result<(), String> {
    let path = macros_path(&app)?;
    let raw = serde_json::to_string_pretty(&macros).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| format!("Could not save macros: {e}"))
}

/// Expand %VAR% (Windows style), $VAR and ${VAR}, plus a leading "~/".
fn expand_env(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::new();
    let mut index = 0;
    while index < chars.len() {
        let current = chars[index];
        if current == '%' {
            if let Some(offset) = chars[index + 1..].iter().position(|ch| *ch == '%') {
                let name: String = chars[index + 1..index + 1 + offset].iter().collect();
                if let Ok(value) = std::env::var(&name) {
                    out.push_str(&value);
                    index += offset + 2;
                    continue;
                }
            }
        } else if current == '$' && index + 1 < chars.len() {
            if chars[index + 1] == '{' {
                if let Some(offset) = chars[index + 2..].iter().position(|ch| *ch == '}') {
                    let name: String = chars[index + 2..index + 2 + offset].iter().collect();
                    if let Ok(value) = std::env::var(&name) {
                        out.push_str(&value);
                        index += offset + 3;
                        continue;
                    }
                }
            } else {
                let mut end = index + 1;
                while end < chars.len() && (chars[end].is_ascii_alphanumeric() || chars[end] == '_')
                {
                    end += 1;
                }
                let name: String = chars[index + 1..end].iter().collect();
                if !name.is_empty() {
                    if let Ok(value) = std::env::var(&name) {
                        out.push_str(&value);
                        index = end;
                        continue;
                    }
                }
            }
        }
        out.push(current);
        index += 1;
    }
    if let Some(rest) = out.strip_prefix("~/") {
        if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
            return PathBuf::from(home).join(rest).to_string_lossy().to_string();
        }
    }
    out
}

#[tauri::command]
pub async fn run_macro(app: AppHandle, id: String) -> Result<MacroRunResult, String> {
    let definition = read_macros(&app)
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "Macro not found".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut launched = 0usize;
        let mut skipped: Vec<String> = Vec::new();
        for raw in &definition.items {
            let item = expand_env(raw.trim());
            if item.is_empty() {
                continue;
            }
            // URLs open in the default browser.
            if item.starts_with("http://") || item.starts_with("https://") {
                if launch(&item).is_ok() {
                    launched += 1;
                } else {
                    skipped.push(raw.clone());
                }
                continue;
            }
            // Full paths open directly.
            let path = PathBuf::from(&item);
            if path.exists() {
                if launch(&item).is_ok() {
                    launched += 1;
                } else {
                    skipped.push(raw.clone());
                }
                continue;
            }
            // Short names such as "code" or "Notepad" resolve through the launcher index.
            if let Some(found) = resolve_by_name(&app, &item) {
                if launch(&found).is_ok() {
                    launched += 1;
                    continue;
                }
            }
            skipped.push(raw.clone());
        }
        MacroRunResult { launched, skipped }
    })
    .await
    .map_err(|e| e.to_string())
}

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::AppHandle;
use walkdir::WalkDir;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherItem {
    pub id: String,
    pub name: String,
    pub path: String,
    /// "app", "folder" or "pinned"
    pub kind: String,
}

static INDEX: OnceLock<Mutex<Vec<LauncherItem>>> = OnceLock::new();

fn index_lock() -> &'static Mutex<Vec<LauncherItem>> {
    INDEX.get_or_init(|| Mutex::new(Vec::new()))
}

const SHORTCUT_EXTS: &[&str] = &["lnk", "url", "exe", "appref-ms", "bat", "cmd"];

fn start_menu_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(program_data) = std::env::var("ProgramData") {
        dirs.push(
            PathBuf::from(program_data).join("Microsoft\\Windows\\Start Menu\\Programs"),
        );
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    dirs
}

fn clean_name(stem: &str) -> String {
    let trimmed = stem.trim();
    let without_suffix = trimmed.strip_suffix(" - Shortcut").unwrap_or(trimmed);
    without_suffix.trim().to_string()
}

/// Index the Windows Start Menu shortcuts. On other platforms this returns an
/// empty list (pinned items still work), which keeps Linux/macOS dev builds simple.
fn scan_start_menu() -> Vec<LauncherItem> {
    let mut items = Vec::new();
    for dir in start_menu_dirs() {
        if !dir.is_dir() {
            continue;
        }
        for entry in WalkDir::new(&dir)
            .max_depth(5)
            .into_iter()
            .filter_map(|entry| entry.ok())
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let ext = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_lowercase();
            if !SHORTCUT_EXTS.contains(&ext.as_str()) {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|value| value.to_str()) else {
                continue;
            };
            let name = clean_name(stem);
            let lower = name.to_lowercase();
            if name.is_empty() || lower.starts_with("uninstall") {
                continue;
            }
            items.push(LauncherItem {
                id: format!("sm-{}", items.len()),
                name,
                path: path.to_string_lossy().to_string(),
                kind: "app".into(),
            });
        }
    }
    items
}

fn pinned_items(app: &AppHandle) -> Vec<LauncherItem> {
    crate::settings::read_settings(app)
        .pinned
        .into_iter()
        .map(|pin| LauncherItem {
            id: format!("pin-{}", pin.id),
            name: pin.name,
            path: pin.path,
            kind: "pinned".into(),
        })
        .collect()
}

/// Rebuild the cached index (Start Menu + pinned items). Returns the item count.
pub fn rebuild(app: &AppHandle) -> usize {
    let mut items = pinned_items(app);
    items.extend(scan_start_menu());
    let count = items.len();
    if let Ok(mut guard) = index_lock().lock() {
        *guard = items;
    }
    count
}

#[tauri::command]
pub async fn reindex_launcher(app: AppHandle) -> usize {
    tauri::async_runtime::spawn_blocking(move || rebuild(&app))
        .await
        .unwrap_or(0)
}

fn score(query: &str, item: &LauncherItem) -> Option<i32> {
    let name = item.name.to_lowercase();
    let path = item.path.to_lowercase();
    let mut total: Option<i32> = fuzzy_score(query, &name);
    if query.chars().count() >= 2 {
        if let Some(path_score) = fuzzy_score(query, &path) {
            // Path matches are helpful (e.g. "code" -> "...\Microsoft VS Code\"), but weaker.
            let adjusted = path_score - 220;
            total = Some(total.map_or(adjusted, |best| best.max(adjusted)));
        }
    }
    total.map(|value| {
        if item.kind == "pinned" {
            value + 60
        } else {
            value
        }
    })
}

/// Fuzzy score: contiguous matches win, then subsequence matches with bonuses
/// for word starts and consecutive letters. `None` means no match.
fn fuzzy_score(query: &str, text: &str) -> Option<i32> {
    if query.is_empty() {
        return Some(0);
    }
    let chars: Vec<char> = text.chars().collect();
    let q: Vec<char> = query.chars().collect();

    if let Some(pos) = text.find(query) {
        let mut score = 1400 - (pos as i32) * 4 - (chars.len() as i32 - q.len() as i32).max(0);
        if pos == 0 {
            score += 200;
        }
        return Some(score);
    }

    let mut qi = 0usize;
    let mut score = 0i32;
    let mut last_match: Option<usize> = None;
    let mut consecutive = 0i32;
    for (index, ch) in chars.iter().enumerate() {
        if qi >= q.len() {
            break;
        }
        if *ch == q[qi] {
            let mut bonus = 10;
            if index == 0 || !chars[index - 1].is_alphanumeric() {
                bonus += 30;
            }
            if let Some(last) = last_match {
                if index == last + 1 {
                    consecutive += 1;
                    bonus += 35 + consecutive * 8;
                } else {
                    consecutive = 0;
                }
            }
            score += bonus;
            last_match = Some(index);
            qi += 1;
        }
    }
    if qi == q.len() {
        Some(score - (chars.len() as i32).min(80))
    } else {
        None
    }
}

#[tauri::command]
pub fn search_launcher(app: AppHandle, query: String, limit: usize) -> Vec<LauncherItem> {
    let q = query.trim().to_lowercase();
    let limit = limit.clamp(1, 50);

    // Pinned items are read fresh so the settings panel takes effect immediately.
    let pinned = pinned_items(&app);
    let mut seen: HashMap<String, ()> = HashMap::new();
    let mut all: Vec<LauncherItem> = Vec::new();
    for item in pinned {
        seen.insert(item.path.to_lowercase(), ());
        all.push(item);
    }
    if let Ok(guard) = index_lock().lock() {
        for item in guard.iter() {
            if !seen.contains_key(&item.path.to_lowercase()) {
                all.push(item.clone());
                seen.insert(item.path.to_lowercase(), ());
            }
        }
    }

    if q.is_empty() {
        return all.into_iter().take(limit).collect();
    }

    let mut scored: Vec<(i32, LauncherItem)> = all
        .into_iter()
        .filter_map(|item| score(&q, &item).map(|value| (value, item)))
        .collect();
    scored.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.name.chars().count().cmp(&b.1.name.chars().count()))
            .then_with(|| a.1.name.to_lowercase().cmp(&b.1.name.to_lowercase()))
    });
    scored.into_iter().take(limit).map(|(_, item)| item).collect()
}

/// Find the best launcher match for a macro item such as "code" or "Notepad".
pub fn resolve_by_name(app: &AppHandle, name: &str) -> Option<String> {
    search_launcher(app.clone(), name.to_string(), 1)
        .into_iter()
        .next()
        .map(|item| item.path)
}

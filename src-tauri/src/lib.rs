mod bundle;
mod paths;
mod reader;
mod recipes;
mod save;
mod strings;

use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedCatalog {
    game_path: PathBuf,
    #[serde(flatten)]
    catalog: recipes::Catalog,
}

#[derive(Serialize)]
struct SaveInfo {
    name: String,
    /// Milliseconds since the Unix epoch.
    modified: u64,
}

/// Loads recipes from `path` if given (a folder the user picked), else from the detected install.
#[tauri::command(async)]
fn load_catalog(path: Option<PathBuf>) -> Result<LoadedCatalog, String> {
    let game_path = match path {
        Some(p) => paths::resolve_game_dir(&p)
            .ok_or_else(|| format!("{} is not a Witcher 3 folder", p.display()))?,
        None => paths::find_game().ok_or("The Witcher 3 was not found on this computer")?,
    };
    Ok(LoadedCatalog { catalog: recipes::load(&game_path)?, game_path })
}

fn saves_dir(custom: Option<PathBuf>) -> Result<PathBuf, String> {
    match custom {
        Some(p) if p.is_dir() => Ok(p),
        Some(p) => Err(format!("{} does not exist", p.display())),
        None => paths::find_saves().ok_or_else(|| "No Witcher 3 save folder found".into()),
    }
}

/// Newest first.
#[tauri::command(async)]
fn list_saves(dir: Option<PathBuf>) -> Result<Vec<SaveInfo>, String> {
    let entries = std::fs::read_dir(saves_dir(dir)?).map_err(|e| e.to_string())?;
    let mut saves: Vec<_> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("sav")))
        .filter_map(|e| {
            let modified = e.metadata().ok()?.modified().ok()?;
            let modified = modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
            Some(SaveInfo { name: e.file_name().into_string().ok()?, modified })
        })
        .collect();
    saves.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| b.name.cmp(&a.name)));
    Ok(saves)
}

#[tauri::command(async)]
fn load_inventory(dir: Option<PathBuf>, name: String) -> Result<save::Inventory, String> {
    // Only a bare file name is accepted, so this cannot reach outside the save folder.
    if Path::new(&name).file_name() != Some(name.as_ref()) {
        return Err("Invalid save name".into());
    }
    let data = std::fs::read(saves_dir(dir)?.join(&name)).map_err(|e| format!("{name}: {e}"))?;
    save::read_inventory(&data)
}

/// Emits `saves-changed` once the save folder has been quiet for a moment, because the game
/// writes several files per save.
fn watch_saves(app: AppHandle) {
    if let Some(dir) = paths::find_saves() {
        watch_folder(dir, move || {
            let _ = app.emit("saves-changed", ());
        });
    }
}

fn watch_folder(dir: PathBuf, on_change: impl Fn() + Send + 'static) {
    std::thread::spawn(move || {
        let (tx, rx) = mpsc::channel();
        let Ok(mut watcher) = notify::recommended_watcher(move |event: notify::Result<_>| {
            if event.is_ok_and(|e: notify::Event| !e.kind.is_access()) {
                let _ = tx.send(());
            }
        }) else {
            return;
        };
        if watcher.watch(&dir, RecursiveMode::NonRecursive).is_err() {
            return;
        }
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(800)).is_ok() {}
            on_change();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watcher_reports_a_burst_of_writes_once() {
        let dir = std::env::temp_dir().join(format!("w3-watch-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (tx, rx) = mpsc::channel();
        watch_folder(dir.clone(), move || {
            let _ = tx.send(());
        });
        std::thread::sleep(Duration::from_millis(300));
        for i in 0..5 {
            std::fs::write(dir.join(format!("{i}.sav")), "x").unwrap();
        }
        assert!(rx.recv_timeout(Duration::from_secs(5)).is_ok());
        assert!(rx.recv_timeout(Duration::from_millis(1200)).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            watch_saves(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_catalog, list_saves, load_inventory])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

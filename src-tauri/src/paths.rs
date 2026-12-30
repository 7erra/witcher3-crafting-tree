//! Locates the game install and the save folder.

use std::path::{Path, PathBuf};

const GAME_DIR: &str = "The Witcher 3";

pub fn is_game_dir(path: &Path) -> bool {
    path.join("content/content0/bundles/xml.bundle").is_file()
}

/// Accepts the game folder itself or any folder inside it.
pub fn resolve_game_dir(path: &Path) -> Option<PathBuf> {
    path.ancestors().find(|p| is_game_dir(p)).map(Path::to_path_buf)
}

pub fn find_game() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for steam in steam_dirs() {
        let libraries = std::fs::read_to_string(steam.join("steamapps/libraryfolders.vdf"))
            .map(|text| library_paths(&text))
            .unwrap_or_default();
        for library in std::iter::once(steam).chain(libraries) {
            candidates.push(library.join("steamapps/common").join(GAME_DIR));
        }
    }
    candidates.extend(gog_dirs());
    candidates.into_iter().find(|p| is_game_dir(p))
}

pub fn find_saves() -> Option<PathBuf> {
    let dir = dirs::document_dir()?.join(GAME_DIR).join("gamesaves");
    dir.is_dir().then_some(dir)
}

/// Pulls `"path"  "D:\\SteamLibrary"` entries out of Steam's library list.
fn library_paths(vdf: &str) -> Vec<PathBuf> {
    vdf.lines()
        .filter_map(|line| {
            let mut parts = line.trim().split('"').filter(|s| !s.trim().is_empty());
            (parts.next()? == "path").then(|| parts.next())?
        })
        .map(|p| PathBuf::from(p.replace("\\\\", "\\")))
        .collect()
}

#[cfg(windows)]
fn registry(root: winreg::HKEY, key: &str, value: &str) -> Option<PathBuf> {
    let key = winreg::RegKey::predef(root).open_subkey(key).ok()?;
    key.get_value::<String, _>(value).ok().map(PathBuf::from)
}

#[cfg(windows)]
fn steam_dirs() -> Vec<PathBuf> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    [
        registry(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
        registry(HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
        Some(PathBuf::from(r"C:\Program Files (x86)\Steam")),
    ]
    .into_iter()
    .flatten()
    .collect()
}

#[cfg(windows)]
fn gog_dirs() -> Vec<PathBuf> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    // Standard and Game of the Year editions.
    ["1207664663", "1495134320"]
        .iter()
        .filter_map(|id| {
            let key = format!(r"SOFTWARE\WOW6432Node\GOG.com\Games\{id}");
            registry(HKEY_LOCAL_MACHINE, &key, "path")
        })
        .collect()
}

#[cfg(not(windows))]
fn steam_dirs() -> Vec<PathBuf> {
    dirs::home_dir().map(|h| vec![h.join(".steam/steam")]).unwrap_or_default()
}

#[cfg(not(windows))]
fn gog_dirs() -> Vec<PathBuf> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_library_folders() {
        let vdf = "\"0\"\n{\n\t\"path\"\t\t\"D:\\\\Games\\\\Steam\"\n\t\"label\"\t\t\"\"\n}";
        assert_eq!(library_paths(vdf), [PathBuf::from(r"D:\Games\Steam")]);
    }
}

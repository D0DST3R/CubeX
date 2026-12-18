use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::error::{AppResult, LauncherError};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerFileEntry {
    pub name: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

pub fn resolve_safe_subpath(root: &Path, rel: &str) -> AppResult<PathBuf> {
    let clean = rel.trim().trim_start_matches(['/', '\\']);
    let mut out = root.to_path_buf();
    for comp in Path::new(clean).components() {
        match comp {
            Component::Normal(seg) => out.push(seg),
            Component::CurDir => {}
            _ => {
                return Err(LauncherError::Message(
                    "Недопустимый путь внутри папки сервера".to_string(),
                ))
            }
        }
    }
    Ok(out)
}

pub fn list_dir_entries(root: &Path, rel: &str) -> AppResult<Vec<ServerFileEntry>> {
    let dir = resolve_safe_subpath(root, rel)?;
    if !dir.exists() || !dir.is_dir() {
        return Err(LauncherError::Message("Папка не найдена".to_string()));
    }

    let mut items = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".cubex_disk_reserve.img" || name == ".container_tmp" {
            continue;
        }
        let is_dir = path.is_dir();
        let size_bytes = if is_dir {
            0
        } else {
            entry.metadata().map(|m| m.len()).unwrap_or(0)
        };
        let rel_path = if rel.trim().is_empty() {
            name.clone()
        } else {
            format!("{}/{}", rel.trim_end_matches(['/', '\\']), name)
        };
        items.push(ServerFileEntry {
            name,
            rel_path,
            is_dir,
            size_bytes,
        });
    }

    items.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(items)
}

pub fn read_text_file(root: &Path, rel: &str) -> AppResult<String> {
    let path = resolve_safe_subpath(root, rel)?;
    if !path.is_file() {
        return Err(LauncherError::Message("Файл не найден".to_string()));
    }
    let meta = fs::metadata(&path)?;
    if meta.len() > 1024 * 1024 {
        return Err(LauncherError::Message(
            "Файл слишком большой для встроенного редактора (макс. 1 МБ)".to_string(),
        ));
    }
    let bytes = fs::read(&path)?;
    String::from_utf8(bytes)
        .map_err(|_| LauncherError::Message("Файл не является текстовым".to_string()))
}

pub fn write_text_file(root: &Path, rel: &str, content: &str) -> AppResult<()> {
    let path = resolve_safe_subpath(root, rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, content)?;
    Ok(())
}

pub fn create_folder(root: &Path, rel: &str) -> AppResult<()> {
    let path = resolve_safe_subpath(root, rel)?;
    fs::create_dir_all(path)?;
    Ok(())
}

pub fn delete_entry(root: &Path, rel: &str) -> AppResult<()> {
    let path = resolve_safe_subpath(root, rel)?;
    if path == root {
        return Err(LauncherError::Message(
            "Нельзя удалить корневую папку сервера".to_string(),
        ));
    }
    if path.is_dir() {
        fs::remove_dir_all(path)?;
    } else if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn copy_into_server(root: &Path, rel_dir: &str, src_file: &str) -> AppResult<()> {
    let dest_dir = resolve_safe_subpath(root, rel_dir)?;
    fs::create_dir_all(&dest_dir)?;
    let src = Path::new(src_file);
    let file_name = src
        .file_name()
        .ok_or_else(|| LauncherError::Message("Некорректный файл".to_string()))?;
    fs::copy(src, dest_dir.join(file_name))?;
    Ok(())
}

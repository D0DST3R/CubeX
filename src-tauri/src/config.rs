use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

use crate::error::{AppResult, LauncherError};
use crate::options_txt::GameOptions;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherConfig {
    pub instances_dir: PathBuf,
    pub memory_mb: u32,
    pub java_path: Option<String>,
    pub jvm_args: String,
    pub window_width: u32,
    pub window_height: u32,
    pub close_on_launch: bool,
    #[serde(default)]
    pub ms_client_id: String,
    #[serde(default)]
    pub language: Option<String>,
    pub game_options: GameOptions,
}

impl Default for LauncherConfig {
    fn default() -> Self {
        let base = default_data_dir();
        let sys_mb = get_system_memory_mb();
        let default_mem = (sys_mb / 2).clamp(2048, 8192);
        Self {
            instances_dir: base.join("instances"),
            memory_mb: (default_mem / 512) * 512,
            java_path: None,
            jvm_args: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200".to_string(),
            window_width: 1280,
            window_height: 720,
            close_on_launch: false,
            ms_client_id: String::new(),
            language: None,
            game_options: GameOptions::default(),
        }
    }
}

#[cfg(target_os = "windows")]
pub fn get_system_memory_mb() -> u32 {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    }

    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };

    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok != 0 && status.ull_total_phys > 0 {
        (status.ull_total_phys / (1024 * 1024)) as u32
    } else {
        8192
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_system_memory_mb() -> u32 {
    8192
}

pub fn default_data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("CubeX")
}

pub fn config_path() -> PathBuf {
    default_data_dir().join("config.json")
}

pub fn assets_dir() -> PathBuf {
    default_data_dir().join("assets")
}

pub fn libraries_dir() -> PathBuf {
    default_data_dir().join("libraries")
}

pub fn versions_dir() -> PathBuf {
    default_data_dir().join("versions")
}

pub fn accounts_path() -> PathBuf {
    default_data_dir().join("accounts.json")
}

pub fn covers_dir() -> PathBuf {
    default_data_dir().join("covers")
}

pub fn random_preset_cover() -> String {
    const PRESETS: [&str; 4] = [
        "preset:preset-1.webp",
        "preset:preset-2.webp",
        "preset:preset-3.webp",
        "preset:preset-4.webp",
    ];
    let idx = (Uuid::new_v4().as_bytes()[0] as usize) % PRESETS.len();
    PRESETS[idx].to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomCover {
    pub id: String,
    pub data_url: String,
}

pub fn list_custom_covers() -> AppResult<Vec<CustomCover>> {
    let dir = covers_dir();
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime = match ext.as_str() {
            "webp" => "image/webp",
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            _ => continue,
        };
        if let Ok(bytes) = fs::read(&p) {
            let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
            out.push(CustomCover {
                id: format!("custom:{name}"),
                data_url: format!("data:{mime};base64,{b64}"),
            });
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

pub fn save_custom_cover(data_url: &str) -> AppResult<CustomCover> {
    let (mime, b64) = data_url
        .split_once(',')
        .ok_or_else(|| LauncherError::Message("Некорректный формат изображения".to_string()))?;
    let ext = if mime.contains("image/webp") {
        "webp"
    } else if mime.contains("image/png") {
        "png"
    } else if mime.contains("image/jpeg") || mime.contains("image/jpg") {
        "jpg"
    } else {
        return Err(LauncherError::Message(
            "Поддерживаются только изображения PNG, JPG и WebP".to_string(),
        ));
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| LauncherError::Message("Не удалось декодировать изображение".to_string()))?;
    if bytes.len() > 5 * 1024 * 1024 {
        return Err(LauncherError::Message("Изображение слишком большое (макс. 5 МБ)".to_string()));
    }
    let dir = covers_dir();
    fs::create_dir_all(&dir)?;
    let filename = format!("cover-{}.{ext}", Uuid::new_v4());
    fs::write(dir.join(&filename), &bytes)?;
    Ok(CustomCover {
        id: format!("custom:{filename}"),
        data_url: data_url.to_string(),
    })
}

pub fn load_config() -> AppResult<LauncherConfig> {
    let path = config_path();
    if !path.exists() {
        let cfg = LauncherConfig::default();
        save_config(&cfg)?;
        return Ok(cfg);
    }
    let raw = fs::read_to_string(path)?;
    let cfg: LauncherConfig = serde_json::from_str(&raw)?;
    Ok(cfg)
}

pub fn save_config(cfg: &LauncherConfig) -> AppResult<()> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::create_dir_all(&cfg.instances_dir)?;
    let raw = serde_json::to_string_pretty(cfg)?;
    fs::write(path, raw)?;
    Ok(())
}

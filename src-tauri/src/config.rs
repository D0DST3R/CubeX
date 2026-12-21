use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

use crate::error::{AppResult, LauncherError};
use crate::options_txt::GameOptions;

fn default_true() -> bool {
    true
}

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
    #[serde(default = "default_true")]
    pub discord_rpc: bool,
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
            discord_rpc: true,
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
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    let mb = (sys.total_memory() / (1024 * 1024)) as u32;
    if mb > 0 { mb } else { 8192 }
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

pub fn save_cover_from_bytes(
    bytes: &[u8],
    content_type: Option<&str>,
    url_hint: Option<&str>,
) -> Option<String> {
    if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return None;
    }
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "webp"
    } else {
        let ct = content_type.unwrap_or("").to_ascii_lowercase();
        let hint = url_hint.unwrap_or("").to_ascii_lowercase();
        if ct.contains("webp") || hint.ends_with(".webp") {
            "webp"
        } else if ct.contains("png") || hint.ends_with(".png") {
            "png"
        } else if ct.contains("jpeg") || ct.contains("jpg") || hint.ends_with(".jpg") || hint.ends_with(".jpeg") {
            "jpg"
        } else {
            return None;
        }
    };

    let dir = covers_dir();
    fs::create_dir_all(&dir).ok()?;
    let filename = format!("modpack-{}.{ext}", Uuid::new_v4());
    fs::write(dir.join(&filename), bytes).ok()?;
    Some(format!("custom:{filename}"))
}

pub fn delete_custom_cover(id: &str) -> AppResult<()> {
    let filename = id
        .strip_prefix("custom:")
        .ok_or_else(|| LauncherError::Message("Базовые фоны нельзя удалить".to_string()))?;
    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
    {
        return Err(LauncherError::Message("Некорректное имя файла фона".to_string()));
    }
    let path = covers_dir().join(filename);
    if path.is_file() {
        fs::remove_file(path)?;
    }
    Ok(())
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
    crate::i18n::set_lang(cfg.language.as_deref());
    Ok(cfg)
}

pub fn save_config(cfg: &LauncherConfig) -> AppResult<()> {
    crate::i18n::set_lang(cfg.language.as_deref());
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::create_dir_all(&cfg.instances_dir)?;
    let raw = serde_json::to_string_pretty(cfg)?;
    fs::write(path, raw)?;
    Ok(())
}

pub fn export_launcher_profile(dest_path: &Path) -> AppResult<()> {
    let cfg = load_config()?;
    let file = fs::File::create(dest_path)?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("config.json", opts)?;
    let raw_cfg = serde_json::to_string_pretty(&cfg)?;
    std::io::Write::write_all(&mut zip, raw_cfg.as_bytes())?;

    let cdir = covers_dir();
    if cdir.exists() {
        for entry in fs::read_dir(&cdir)? {
            let entry = entry?;
            let p = entry.path();
            if p.is_file() {
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    zip.start_file(format!("covers/{name}"), opts)?;
                    let mut f = fs::File::open(&p)?;
                    std::io::copy(&mut f, &mut zip)?;
                }
            }
        }
    }
    zip.finish()?;
    Ok(())
}

pub fn import_launcher_profile(src_path: &Path) -> AppResult<LauncherConfig> {
    let file = fs::File::open(src_path)?;
    let mut archive = zip::ZipArchive::new(file)?;

    let mut cfg: LauncherConfig = {
        let mut entry = archive.by_name("config.json").map_err(|_| {
            LauncherError::Message("В архиве профиля не найден config.json".to_string())
        })?;
        let mut raw = String::new();
        std::io::Read::read_to_string(&mut entry, &mut raw)?;
        serde_json::from_str(&raw)?
    };

    let current = load_config().unwrap_or_default();
    if !cfg.instances_dir.exists() {
        cfg.instances_dir = current.instances_dir;
    }

    let cdir = covers_dir();
    fs::create_dir_all(&cdir)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if let Some(name) = rel_str.strip_prefix("covers/") {
            if !name.is_empty() && !entry.is_dir() && crate::mojang::is_safe_segment(name) {
                let mut out_f = fs::File::create(cdir.join(name))?;
                std::io::copy(&mut entry, &mut out_f)?;
            }
        }
    }

    save_config(&cfg)?;
    Ok(cfg)
}

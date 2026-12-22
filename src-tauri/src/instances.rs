use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

use crate::config::{default_data_dir, load_config, random_preset_cover};
use crate::error::{AppResult, LauncherError};
use crate::options_txt::GameOptions;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ModLoader {
    Vanilla,
    Fabric,
    Forge,
    NeoForge,
    Quilt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub custom_settings: bool,
    pub memory_mb: Option<u32>,
    pub jvm_args: Option<String>,
    pub java_path: Option<String>,
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    pub game_options: Option<GameOptions>,
    pub created_at: DateTime<Utc>,
    pub last_played: Option<DateTime<Utc>>,
    #[serde(default)]
    pub play_time_seconds: u64,
    #[serde(default)]
    pub ready: bool,
    #[serde(default)]
    pub cover: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceRequest {
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub custom_settings: bool,
    pub custom_dir: Option<PathBuf>,
    pub memory_mb: Option<u32>,
    pub jvm_args: Option<String>,
    pub java_path: Option<String>,
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    pub game_options: Option<GameOptions>,
    #[serde(default)]
    pub cover: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstanceRequest {
    pub id: String,
    pub name: String,
    pub custom_settings: bool,
    pub memory_mb: Option<u32>,
    pub jvm_args: Option<String>,
    pub java_path: Option<String>,
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    pub game_options: Option<GameOptions>,
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub loader: Option<ModLoader>,
    #[serde(default)]
    pub loader_version: Option<String>,
}

fn index_path() -> PathBuf {
    default_data_dir().join("instances_index.json")
}

fn load_extra_paths() -> Vec<PathBuf> {
    let path = index_path();
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<PathBuf>>(&s).ok())
        .unwrap_or_default()
}

fn save_extra_paths(paths: &[PathBuf]) -> AppResult<()> {
    let path = index_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(paths)?)?;
    Ok(())
}

fn sanitize_folder_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        return "instance".to_string();
    }
    let upper = trimmed.to_ascii_uppercase();
    let reserved = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if reserved.contains(&upper.as_str()) {
        format!("_{trimmed}")
    } else {
        trimmed.to_string()
    }
}

fn unique_dir(base: &Path, name: &str) -> PathBuf {
    let folder = sanitize_folder_name(name);
    let candidate = base.join(&folder);
    if !candidate.exists() {
        return candidate;
    }
    for i in 2..1000 {
        let next = base.join(format!("{folder}_{i}"));
        if !next.exists() {
            return next;
        }
    }
    base.join(format!("{folder}_{}", Uuid::new_v4()))
}

fn read_instance_file(dir: &Path) -> Option<Instance> {
    let meta_path = dir.join("instance.json");
    let raw = fs::read_to_string(&meta_path).ok()?;
    let mut inst: Instance = serde_json::from_str(&raw).ok()?;
    inst.path = dir.to_path_buf();
    Some(inst)
}

pub fn list_instances() -> AppResult<Vec<Instance>> {
    let cfg = load_config()?;
    let mut dirs_to_scan = Vec::new();

    if cfg.instances_dir.exists() {
        for entry in fs::read_dir(&cfg.instances_dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.is_dir() && path.join("instance.json").exists() {
                dirs_to_scan.push(path);
            }
        }
    }

    for extra in load_extra_paths() {
        if extra.is_dir()
            && extra.join("instance.json").exists()
            && !dirs_to_scan.iter().any(|p| p == &extra)
        {
            dirs_to_scan.push(extra);
        }
    }

    let mut instances: Vec<Instance> = dirs_to_scan
        .iter()
        .filter_map(|p| read_instance_file(p))
        .collect();

    instances.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(instances)
}

pub fn get_instance(id: &str) -> AppResult<Instance> {
    list_instances()?
        .into_iter()
        .find(|i| i.id == id)
        .ok_or_else(|| LauncherError::Message("Сборка не найдена".to_string()))
}

pub fn create_instance(req: CreateInstanceRequest) -> AppResult<Instance> {
    let name = req.name.trim().to_string();
    if name.is_empty() {
        return Err(LauncherError::Message("Укажите название сборки".to_string()));
    }

    let cfg = load_config()?;
    let (instance_dir, is_custom_root) = match req.custom_dir {
        Some(dir) if !dir.as_os_str().is_empty() => (unique_dir(&dir, &name), true),
        _ => (unique_dir(&cfg.instances_dir, &name), false),
    };

    fs::create_dir_all(&instance_dir)?;
    fs::create_dir_all(instance_dir.join("mods"))?;
    fs::create_dir_all(instance_dir.join("saves"))?;
    fs::create_dir_all(instance_dir.join("resourcepacks"))?;

    let instance = Instance {
        id: Uuid::new_v4().to_string(),
        name,
        path: instance_dir.clone(),
        mc_version: req.mc_version,
        loader: req.loader,
        loader_version: req.loader_version,
        custom_settings: req.custom_settings,
        memory_mb: req.memory_mb,
        jvm_args: req.jvm_args,
        java_path: req.java_path,
        window_width: req.window_width,
        window_height: req.window_height,
        game_options: req.game_options,
        created_at: Utc::now(),
        last_played: None,
        play_time_seconds: 0,
        ready: false,
        cover: Some(
            req.cover
                .filter(|c| !c.trim().is_empty())
                .unwrap_or_else(random_preset_cover),
        ),
    };

    save_instance(&instance)?;

    if is_custom_root {
        let mut extras = load_extra_paths();
        if !extras.iter().any(|p| p == &instance_dir) {
            extras.push(instance_dir);
            save_extra_paths(&extras)?;
        }
    }

    Ok(instance)
}

pub fn save_instance(instance: &Instance) -> AppResult<()> {
    let meta_path = instance.path.join("instance.json");
    let raw = serde_json::to_string_pretty(instance)?;
    fs::write(meta_path, raw)?;
    Ok(())
}

pub fn update_instance(req: UpdateInstanceRequest) -> AppResult<Instance> {
    let mut inst = get_instance(&req.id)?;
    let name = req.name.trim().to_string();
    if name.is_empty() {
        return Err(LauncherError::Message("Название сборки не может быть пустым".to_string()));
    }
    inst.name = name;
    inst.custom_settings = req.custom_settings;
    inst.memory_mb = req.memory_mb;
    inst.jvm_args = req.jvm_args;
    inst.java_path = req.java_path;
    inst.window_width = req.window_width;
    inst.window_height = req.window_height;
    inst.game_options = req.game_options;
    if req.cover.is_some() {
        inst.cover = req.cover.filter(|c| !c.trim().is_empty());
    }
    if let Some(next_mc) = req.mc_version.filter(|s| !s.trim().is_empty()) {
        if !crate::mojang::is_safe_segment(&next_mc) {
            return Err(LauncherError::Message("Некорректная версия Minecraft".to_string()));
        }
        if inst.mc_version != next_mc {
            inst.mc_version = next_mc;
            inst.ready = false;
        }
    }
    if let Some(next_loader) = req.loader {
        let next_lv = req.loader_version.filter(|s| !s.trim().is_empty());
        if inst.loader != next_loader || inst.loader_version != next_lv {
            inst.loader = next_loader;
            inst.loader_version = next_lv;
            inst.ready = false;
        }
    }
    save_instance(&inst)?;
    Ok(inst)
}

pub fn delete_instance(id: &str) -> AppResult<()> {
    let inst = get_instance(id)?;
    if inst.path.exists() {
        for entry in fs::read_dir(&inst.path)? {
            let entry = entry?;
            let p = entry.path();
            if p.file_name().and_then(|n| n.to_str()) == Some("instance.json") {
                continue;
            }
            if p.is_dir() {
                fs::remove_dir_all(&p)?;
            } else {
                fs::remove_file(&p)?;
            }
        }
        let meta = inst.path.join("instance.json");
        if meta.exists() {
            fs::remove_file(&meta)?;
        }
        let _ = fs::remove_dir(&inst.path);
    }
    let mut extras = load_extra_paths();
    let before = extras.len();
    extras.retain(|p| p != &inst.path);
    if extras.len() != before {
        save_extra_paths(&extras)?;
    }
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> AppResult<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_name = entry.file_name();
        if file_name == "natives" || file_name == "instance.json" {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(&file_name);
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

pub fn clone_instance(id: &str) -> AppResult<Instance> {
    let src = get_instance(id)?;
    let cfg = load_config()?;
    let new_name = format!("{} (копия)", src.name);
    let parent_dir = src.path.parent().unwrap_or(&cfg.instances_dir);
    let dest_dir = unique_dir(parent_dir, &new_name);

    copy_dir_recursive(&src.path, &dest_dir)?;

    let cloned = Instance {
        id: Uuid::new_v4().to_string(),
        name: new_name,
        path: dest_dir.clone(),
        mc_version: src.mc_version,
        loader: src.loader,
        loader_version: src.loader_version,
        custom_settings: src.custom_settings,
        memory_mb: src.memory_mb,
        jvm_args: src.jvm_args,
        java_path: src.java_path,
        window_width: src.window_width,
        window_height: src.window_height,
        game_options: src.game_options,
        created_at: Utc::now(),
        last_played: None,
        play_time_seconds: 0,
        ready: src.ready,
        cover: src.cover,
    };

    save_instance(&cloned)?;

    if parent_dir != cfg.instances_dir {
        let mut extras = load_extra_paths();
        if !extras.iter().any(|p| p == &dest_dir) {
            extras.push(dest_dir);
            save_extra_paths(&extras)?;
        }
    }

    Ok(cloned)
}

pub fn read_instance_log(id: &str) -> AppResult<String> {
    let inst = get_instance(id)?;
    let launch_log = inst.path.join("latest_launch.log");
    if launch_log.exists() {
        return Ok(fs::read_to_string(launch_log)?);
    }
    let mc_log = inst.path.join("logs").join("latest.log");
    if mc_log.exists() {
        return Ok(fs::read_to_string(mc_log)?);
    }
    Ok(crate::i18n::tr(
        "Лог для этой сборки пока пуст. Запустите сборку, чтобы увидеть журнал работы.",
        "The log for this instance is empty. Launch the instance to see its output.",
    )
    .to_string())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MrpackIndex {
    format_version: u32,
    game: String,
    version_id: String,
    name: String,
    #[serde(default)]
    dependencies: std::collections::HashMap<String, String>,
    #[serde(default)]
    files: Vec<MrpackFile>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MrpackEnv {
    client: Option<String>,
    server: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MrpackHashes {
    sha1: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MrpackFile {
    path: String,
    #[serde(default)]
    downloads: Vec<String>,
    env: Option<MrpackEnv>,
    hashes: Option<MrpackHashes>,
}

fn add_overrides_dir<W: std::io::Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    src_root: &Path,
    cur: &Path,
) -> AppResult<()> {
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for entry in fs::read_dir(cur)? {
        let entry = entry?;
        let p = entry.path();
        let rel = p.strip_prefix(src_root).unwrap_or(&p);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str == "instance.json"
            || rel_str == "latest_launch.log"
            || rel_str.starts_with("logs")
            || rel_str.starts_with("crash-reports")
            || rel_str.starts_with("natives")
            || rel_str.starts_with("saves")
        {
            continue;
        }
        let zip_name = format!("overrides/{rel_str}");
        if p.is_dir() {
            let _ = zip.add_directory(format!("{zip_name}/"), opts);
            add_overrides_dir(zip, src_root, &p)?;
        } else if p.is_file() {
            zip.start_file(zip_name, opts)?;
            let mut f = fs::File::open(&p)?;
            std::io::copy(&mut f, zip)?;
        }
    }
    Ok(())
}

pub fn export_instance_mrpack(id: &str, dest_path: &Path) -> AppResult<()> {
    let inst = get_instance(id)?;
    let mut deps = std::collections::HashMap::new();
    deps.insert("minecraft".to_string(), inst.mc_version.clone());
    if let Some(lv) = inst.loader_version.clone() {
        let key = match inst.loader {
            ModLoader::Fabric => Some("fabric-loader"),
            ModLoader::Forge => Some("forge"),
            ModLoader::NeoForge => Some("neoforge"),
            ModLoader::Quilt => Some("quilt-loader"),
            ModLoader::Vanilla => None,
        };
        if let Some(k) = key {
            deps.insert(k.to_string(), lv);
        }
    }

    let index = MrpackIndex {
        format_version: 1,
        game: "minecraft".to_string(),
        version_id: "1.0.0".to_string(),
        name: inst.name.clone(),
        dependencies: deps,
        files: Vec::new(),
    };

    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = fs::File::create(dest_path)?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("modrinth.index.json", opts)?;
    let json_bytes = serde_json::to_vec_pretty(&index)?;
    std::io::Write::write_all(&mut zip, &json_bytes)?;
    add_overrides_dir(&mut zip, &inst.path, &inst.path)?;
    zip.finish()?;
    Ok(())
}

pub async fn import_instance_mrpack(
    app: Option<&tauri::AppHandle>,
    src_path: &Path,
    custom_name: Option<String>,
    cover: Option<String>,
    cancel_flag: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,
) -> AppResult<Instance> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tauri::Emitter;
    let is_cancelled = || {
        cancel_flag
            .as_ref()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };
    let emit_step = |msg: String| {
        if let Some(a) = app {
            let _ = a.emit("modpack-install-log", crate::i18n::localize(&msg));
        }
    };

    let file = fs::File::open(src_path)?;
    let mut archive = zip::ZipArchive::new(file)?;

    let index: MrpackIndex = {
        let mut idx_entry = archive.by_name("modrinth.index.json").map_err(|_| {
            LauncherError::Message("В архиве не найден modrinth.index.json".to_string())
        })?;
        let mut buf = String::new();
        std::io::Read::read_to_string(&mut idx_entry, &mut buf)?;
        serde_json::from_str(&buf)?
    };

    let mc_version = index
        .dependencies
        .get("minecraft")
        .cloned()
        .ok_or_else(|| LauncherError::Message("В .mrpack не указана версия Minecraft".to_string()))?;

    let (loader, loader_version) = if let Some(v) = index.dependencies.get("fabric-loader") {
        (ModLoader::Fabric, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("neoforge") {
        (ModLoader::NeoForge, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("forge") {
        (ModLoader::Forge, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("quilt-loader") {
        (ModLoader::Quilt, Some(v.clone()))
    } else {
        (ModLoader::Vanilla, None)
    };

    if is_cancelled() {
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    let inst_name = custom_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| index.name.clone());

    emit_step(format!(
        "Создание сборки «{inst_name}» (Minecraft {mc_version})..."
    ));

    let inst = create_instance(CreateInstanceRequest {
        name: inst_name,
        mc_version,
        loader,
        loader_version,
        custom_settings: false,
        custom_dir: None,
        memory_mb: None,
        jvm_args: None,
        java_path: None,
        window_width: None,
        window_height: None,
        game_options: None,
        cover,
    })?;

    emit_step("Распаковка конфигураций и файлов сборки (overrides)...".to_string());
    for i in 0..archive.len() {
        if is_cancelled() {
            let _ = delete_instance(&inst.id);
            return Err(LauncherError::Message("Установка сборки отменена".to_string()));
        }
        let mut entry = archive.by_index(i)?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let stripped = if let Some(s) = rel_str.strip_prefix("overrides/") {
            Some(s)
        } else {
            rel_str.strip_prefix("client-overrides/")
        };
        let Some(sub) = stripped else {
            continue;
        };
        if sub.is_empty() {
            continue;
        }
        let out_path = inst.path.join(sub);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out_f = fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_f)?;
        }
    }

    use futures_util::stream::{self, StreamExt};

    if is_cancelled() {
        let _ = delete_instance(&inst.id);
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    let client = crate::mojang::http_client();
    let tasks: Vec<(PathBuf, Vec<String>, Option<String>, String)> = index
        .files
        .into_iter()
        .filter_map(|f| {
            if f.env.as_ref().and_then(|e| e.client.as_deref()) == Some("unsupported") {
                return None;
            }
            let rel = Path::new(&f.path);
            if rel.is_absolute()
                || rel
                    .components()
                    .any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::RootDir))
            {
                return None;
            }
            let fname = rel
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&f.path)
                .to_string();
            let sha1 = f.hashes.and_then(|h| h.sha1);
            Some((inst.path.join(rel), f.downloads, sha1, fname))
        })
        .collect();

    let total_files = tasks.len();
    let done_counter = Arc::new(AtomicUsize::new(0));
    let app_arc = app.cloned();
    let client_arc = Arc::new(client);

    let cancel_arc = cancel_flag.clone();

    let download_fut = stream::iter(tasks)
        .map(|(dest, urls, sha1, fname)| {
            let c = Arc::clone(&client_arc);
            let counter = Arc::clone(&done_counter);
            let app_opt = app_arc.clone();
            let cflag = cancel_arc.clone();
            async move {
                if cflag
                    .as_ref()
                    .map(|f| f.load(Ordering::Relaxed))
                    .unwrap_or(false)
                {
                    return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                }
                let mut ok = false;
                for url in &urls {
                    if cflag
                        .as_ref()
                        .map(|f| f.load(Ordering::Relaxed))
                        .unwrap_or(false)
                    {
                        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                    }
                    if crate::mojang::download_file(&c, url, &dest, sha1.as_deref())
                        .await
                        .is_ok()
                    {
                        ok = true;
                        break;
                    }
                }
                if !ok && !cflag.as_ref().map(|f| f.load(Ordering::Relaxed)).unwrap_or(false) {
                    if let Some(hash) = sha1.as_deref() {
                        let lookup_url =
                            format!("https://api.modrinth.com/v2/version_file/{hash}?algorithm=sha1");
                        if let Ok(resp) = c.get(&lookup_url).send().await {
                            if resp.status().is_success() {
                                if let Ok(v) = resp.json::<serde_json::Value>().await {
                                    if let Some(files_arr) = v.get("files").and_then(|x| x.as_array()) {
                                        for item in files_arr {
                                            if let Some(dl) = item.get("url").and_then(|u| u.as_str()) {
                                                if crate::mojang::download_file(&c, dl, &dest, Some(hash))
                                                    .await
                                                    .is_ok()
                                                {
                                                    ok = true;
                                                    break;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if cflag
                    .as_ref()
                    .map(|f| f.load(Ordering::Relaxed))
                    .unwrap_or(false)
                {
                    return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                }
                let n = counter.fetch_add(1, Ordering::SeqCst) + 1;
                if let Some(a) = &app_opt {
                    let msg = if ok {
                        format!("Скачивание [{n}/{total_files}]: {fname}")
                    } else {
                        format!("Не удалось скачать [{n}/{total_files}]: {fname}")
                    };
                    let _ = a.emit("modpack-install-log", crate::i18n::localize(&msg));
                }
                Ok(())
            }
        })
        .buffer_unordered(8)
        .collect::<Vec<AppResult<()>>>();

    let cancel_wait = async {
        if cancel_flag.is_none() {
            std::future::pending::<()>().await;
        }
        loop {
            if is_cancelled() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        }
    };

    let results: Vec<AppResult<()>> = tokio::select! {
        res = download_fut => res,
        _ = cancel_wait => {
            let _ = delete_instance(&inst.id);
            return Err(LauncherError::Message("Установка сборки отменена".to_string()));
        }
    };

    for r in results {
        if let Err(e) = r {
            if is_cancelled() {
                let _ = delete_instance(&inst.id);
                return Err(LauncherError::Message("Установка сборки отменена".to_string()));
            }
            return Err(e);
        }
    }

    if is_cancelled() {
        let _ = delete_instance(&inst.id);
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    emit_step(format!("Сборка «{}» полностью готова.", inst.name));
    Ok(inst)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceBackupEntry {
    pub filename: String,
    pub world_name: String,
    pub size_bytes: u64,
    pub created_at: String,
}

pub fn list_instance_worlds(id: &str) -> AppResult<Vec<String>> {
    let inst = get_instance(id)?;
    let saves = inst.path.join("saves");
    if !saves.exists() {
        return Ok(Vec::new());
    }
    let mut worlds = Vec::new();
    for entry in fs::read_dir(&saves)? {
        let entry = entry?;
        if entry.path().is_dir() {
            if let Some(name) = entry.file_name().to_str() {
                worlds.push(name.to_string());
            }
        }
    }
    worlds.sort();
    Ok(worlds)
}

fn add_world_dir_to_zip<W: std::io::Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    saves_root: &Path,
    cur: &Path,
) -> AppResult<()> {
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for entry in fs::read_dir(cur)? {
        let entry = entry?;
        let p = entry.path();
        let rel = p.strip_prefix(saves_root).unwrap_or(&p);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if p.is_dir() {
            let _ = zip.add_directory(format!("{rel_str}/"), opts);
            add_world_dir_to_zip(zip, saves_root, &p)?;
        } else if p.is_file() {
            zip.start_file(rel_str, opts)?;
            let mut f = fs::File::open(&p)?;
            std::io::copy(&mut f, zip)?;
        }
    }
    Ok(())
}

pub fn create_instance_world_backup(id: &str, world_name: &str) -> AppResult<InstanceBackupEntry> {
    if !crate::mojang::is_safe_segment(world_name) {
        return Err(LauncherError::Message("Некорректное имя мира".to_string()));
    }
    let inst = get_instance(id)?;
    let saves_dir = inst.path.join("saves");
    let world_dir = saves_dir.join(world_name);
    if !world_dir.is_dir() {
        return Err(LauncherError::Message("Мир не найден".to_string()));
    }
    let backups_dir = inst.path.join("backups");
    fs::create_dir_all(&backups_dir)?;

    let safe_w = sanitize_folder_name(world_name);
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let filename = format!("{safe_w}__{ts}.zip");
    let dest = backups_dir.join(&filename);

    let file = fs::File::create(&dest)?;
    let mut zip = zip::ZipWriter::new(file);
    add_world_dir_to_zip(&mut zip, &saves_dir, &world_dir)?;
    zip.finish()?;

    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(InstanceBackupEntry {
        filename,
        world_name: world_name.to_string(),
        size_bytes,
        created_at: chrono::Local::now().format("%d.%m.%Y %H:%M").to_string(),
    })
}

pub fn list_instance_backups(id: &str) -> AppResult<Vec<InstanceBackupEntry>> {
    let inst = get_instance(id)?;
    let backups_dir = inst.path.join("backups");
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&backups_dir)? {
        let entry = entry?;
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("zip") {
            let fname = entry.file_name().to_string_lossy().to_string();
            let world_name = fname
                .split("__")
                .next()
                .unwrap_or("Мир")
                .to_string();
            let meta = entry.metadata().ok();
            let created_at = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .map(|t| {
                    let dt: DateTime<chrono::Local> = t.into();
                    dt.format("%d.%m.%Y %H:%M").to_string()
                })
                .unwrap_or_default();
            out.push(InstanceBackupEntry {
                filename: fname,
                world_name,
                size_bytes: meta.map(|m| m.len()).unwrap_or(0),
                created_at,
            });
        }
    }
    out.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(out)
}

pub fn restore_instance_backup(id: &str, filename: &str) -> AppResult<()> {
    if !crate::mojang::is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let inst = get_instance(id)?;
    let zip_path = inst.path.join("backups").join(filename);
    if !zip_path.exists() {
        return Err(LauncherError::Message("Файл бэкапа не найден".to_string()));
    }
    let saves_dir = inst.path.join("saves");
    fs::create_dir_all(&saves_dir)?;
    let file = fs::File::open(&zip_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = saves_dir.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out_f = fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_f)?;
        }
    }
    Ok(())
}

pub fn delete_instance_backup(id: &str, filename: &str) -> AppResult<()> {
    if !crate::mojang::is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let inst = get_instance(id)?;
    let p = inst.path.join("backups").join(filename);
    if p.exists() {
        fs::remove_file(p)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotEntry {
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
    pub data_url: String,
}

pub fn list_instance_screenshots(id: &str) -> AppResult<Vec<ScreenshotEntry>> {
    use base64::Engine;
    let inst = get_instance(id)?;
    let dir = inst.path.join("screenshots");
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut items: Vec<(String, u64, String, PathBuf)> = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let p = entry.path();
        if p.is_file() {
            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                let low = name.to_lowercase();
                if low.ends_with(".png") || low.ends_with(".jpg") || low.ends_with(".jpeg") {
                    let meta = entry.metadata().ok();
                    let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                    let created_at = meta
                        .and_then(|m| m.modified().ok())
                        .map(|t| {
                            let dt: DateTime<Utc> = t.into();
                            dt.with_timezone(&chrono::Local)
                                .format("%d.%m.%Y %H:%M")
                                .to_string()
                        })
                        .unwrap_or_default();
                    items.push((name.to_string(), size_bytes, created_at, p));
                }
            }
        }
    }
    items.sort_by(|a, b| b.0.cmp(&a.0));
    items.truncate(40);

    let mut out = Vec::with_capacity(items.len());
    for (filename, size_bytes, created_at, p) in items {
        if let Ok(bytes) = fs::read(&p) {
            let mime = if filename.to_lowercase().ends_with(".png") {
                "image/png"
            } else {
                "image/jpeg"
            };
            let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
            out.push(ScreenshotEntry {
                filename,
                size_bytes,
                created_at,
                data_url: format!("data:{mime};base64,{b64}"),
            });
        }
    }
    Ok(out)
}

pub fn delete_instance_screenshot(id: &str, filename: &str) -> AppResult<()> {
    if !crate::mojang::is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let inst = get_instance(id)?;
    let p = inst.path.join("screenshots").join(filename);
    if p.exists() {
        fs::remove_file(p)?;
    }
    Ok(())
}

pub fn delete_instance_world(id: &str, world_name: &str) -> AppResult<()> {
    if !crate::mojang::is_safe_segment(world_name) {
        return Err(LauncherError::Message("Некорректное имя мира".to_string()));
    }
    let inst = get_instance(id)?;
    let world_dir = inst.path.join("saves").join(world_name);
    if world_dir.exists() {
        fs::remove_dir_all(world_dir)?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfManifest {
    name: Option<String>,
    overrides: Option<String>,
    minecraft: CfManifestMc,
    #[serde(default)]
    files: Vec<CfManifestFile>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfManifestMc {
    version: String,
    #[serde(default)]
    mod_loaders: Vec<CfManifestLoader>,
}

#[derive(Debug, Deserialize)]
struct CfManifestLoader {
    id: String,
    primary: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfManifestFile {
    #[serde(rename = "projectID")]
    project_id: u64,
    #[serde(rename = "fileID")]
    file_id: u64,
}

#[derive(Debug, Deserialize)]
struct CfWidgetProject {
    files: Option<Vec<CfWidgetFile>>,
}

#[derive(Debug, Deserialize)]
struct CfWidgetFile {
    id: u64,
    name: String,
}

pub async fn import_instance_curseforge_zip(
    app: Option<&tauri::AppHandle>,
    src_path: &Path,
    custom_name: Option<String>,
    cancel_flag: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,
) -> AppResult<Instance> {
    use futures_util::stream::{self, StreamExt};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tauri::Emitter;

    let emit_step = |msg: String| {
        if let Some(a) = app {
            let _ = a.emit("modpack-install-log", crate::i18n::localize(&msg));
        }
    };
    let is_cancelled = || {
        cancel_flag
            .as_ref()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };

    if is_cancelled() {
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    emit_step("Чтение архива CurseForge (.zip)...".to_string());
    let file = fs::File::open(src_path)?;
    let mut archive = zip::ZipArchive::new(file)?;

    let manifest: CfManifest = {
        let mut idx_entry = archive.by_name("manifest.json").map_err(|_| {
            LauncherError::Message("В архиве не найден manifest.json (это не модпак CurseForge)".to_string())
        })?;
        let mut raw = String::new();
        std::io::Read::read_to_string(&mut idx_entry, &mut raw)?;
        serde_json::from_str(&raw)?
    };

    let mc_version = manifest.minecraft.version.clone();
    let primary_loader = manifest
        .minecraft
        .mod_loaders
        .iter()
        .find(|l| l.primary.unwrap_or(false))
        .or_else(|| manifest.minecraft.mod_loaders.first());

    let (loader, loader_version) = match primary_loader {
        Some(l) if l.id.starts_with("fabric-") => (
            ModLoader::Fabric,
            Some(l.id.trim_start_matches("fabric-").to_string()),
        ),
        Some(l) if l.id.starts_with("quilt-") => (
            ModLoader::Quilt,
            Some(l.id.trim_start_matches("quilt-").to_string()),
        ),
        Some(l) if l.id.starts_with("neoforge-") => (
            ModLoader::NeoForge,
            Some(l.id.trim_start_matches("neoforge-").to_string()),
        ),
        Some(l) if l.id.starts_with("forge-") => (
            ModLoader::Forge,
            Some(l.id.trim_start_matches("forge-").to_string()),
        ),
        _ => (ModLoader::Vanilla, None),
    };

    let name = custom_name
        .filter(|s| !s.trim().is_empty())
        .or(manifest.name)
        .unwrap_or_else(|| "CurseForge Modpack".to_string());

    let inst = create_instance(CreateInstanceRequest {
        name,
        mc_version,
        loader,
        loader_version,
        custom_settings: false,
        custom_dir: None,
        memory_mb: None,
        jvm_args: None,
        java_path: None,
        window_width: None,
        window_height: None,
        game_options: None,
        cover: None,
    })?;

    let overrides_prefix = manifest
        .overrides
        .unwrap_or_else(|| "overrides".to_string())
        .trim_end_matches('/')
        .to_string();
    let prefix_slash = format!("{overrides_prefix}/");

    emit_step(format!("Распаковка overrides в «{}»...", inst.name));
    for i in 0..archive.len() {
        if is_cancelled() {
            let _ = fs::remove_dir_all(&inst.path);
            let _ = delete_instance(&inst.id);
            return Err(LauncherError::Message("Установка сборки отменена".to_string()));
        }
        let mut entry = archive.by_index(i)?;
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let rel_str = rel_path.to_string_lossy().replace('\\', "/");
        if let Some(stripped) = rel_str.strip_prefix(&prefix_slash) {
            if stripped.is_empty() {
                continue;
            }
            let out_path = inst.path.join(stripped);
            if entry.is_dir() {
                fs::create_dir_all(&out_path)?;
            } else {
                if let Some(parent) = out_path.parent() {
                    fs::create_dir_all(parent)?;
                }
                let mut out_f = fs::File::create(&out_path)?;
                std::io::copy(&mut entry, &mut out_f)?;
            }
        }
    }

    if is_cancelled() {
        let _ = fs::remove_dir_all(&inst.path);
        let _ = delete_instance(&inst.id);
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    let mods_dir = inst.path.join("mods");
    fs::create_dir_all(&mods_dir)?;

    let total_files = manifest.files.len();
    emit_step(format!("Загрузка модов CurseForge ({total_files} шт.)..."));

    let client = crate::mojang::http_client();
    let counter = Arc::new(AtomicUsize::new(0));
    let app_opt = app.cloned();
    let cancel_shared = cancel_flag.clone();

    let results: Vec<AppResult<()>> = stream::iter(manifest.files)
        .map(|f| {
            let client = client.clone();
            let mods_dir = mods_dir.clone();
            let counter = Arc::clone(&counter);
            let app_opt = app_opt.clone();
            let cancel_shared = cancel_shared.clone();
            async move {
                if cancel_shared
                    .as_ref()
                    .map(|c| c.load(Ordering::Relaxed))
                    .unwrap_or(false)
                {
                    return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                }

                let mut fname = format!("{}-{}.jar", f.project_id, f.file_id);
                let mut ok = false;

                #[derive(Deserialize)]
                struct CtSingleFileResp {
                    data: CtSingleFile,
                }
                #[derive(Deserialize)]
                struct CtSingleFile {
                    #[serde(rename = "fileName")]
                    file_name: String,
                    #[serde(rename = "downloadUrl")]
                    download_url: Option<String>,
                }

                let ct_url = format!(
                    "https://api.curse.tools/v1/mods/{}/files/{}",
                    f.project_id, f.file_id
                );
                let mut dl_url: Option<String> = None;
                if let Ok(resp) = client
                    .get(&ct_url)
                    .timeout(std::time::Duration::from_secs(10))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(parsed) = resp.json::<CtSingleFileResp>().await {
                            if crate::mojang::is_safe_segment(&parsed.data.file_name) {
                                fname = parsed.data.file_name;
                                dl_url = parsed.data.download_url;
                            }
                        }
                    }
                }

                if cancel_shared
                    .as_ref()
                    .map(|c| c.load(Ordering::Relaxed))
                    .unwrap_or(false)
                {
                    return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                }

                let hi = f.file_id / 1000;
                let lo = f.file_id % 1000;
                let encoded = fname.replace(' ', "%20");
                let fallback_cdn =
                    format!("https://mediafilez.forgecdn.net/files/{hi}/{lo}/{encoded}");
                let dest = mods_dir.join(&fname);

                if let Some(u) = dl_url.as_deref().filter(|u| !u.is_empty()) {
                    if crate::mojang::download_file(&client, u, &dest, None)
                        .await
                        .is_ok()
                    {
                        ok = true;
                    }
                }
                if !ok && !fname.starts_with(&format!("{}-", f.project_id)) {
                    if crate::mojang::download_file(&client, &fallback_cdn, &dest, None)
                        .await
                        .is_ok()
                    {
                        ok = true;
                    }
                }

                if cancel_shared
                    .as_ref()
                    .map(|c| c.load(Ordering::Relaxed))
                    .unwrap_or(false)
                {
                    return Err(LauncherError::Message("Установка сборки отменена".to_string()));
                }

                let n = counter.fetch_add(1, Ordering::SeqCst) + 1;
                if let Some(a) = &app_opt {
                    let msg = if ok {
                        format!("Скачивание [{n}/{total_files}]: {fname}")
                    } else {
                        format!("Пропущено [{n}/{total_files}]: {fname}")
                    };
                    let _ = a.emit("modpack-install-log", crate::i18n::localize(&msg));
                }
                Ok(())
            }
        })
        .buffer_unordered(8)
        .collect()
        .await;

    let had_cancel = is_cancelled() || results.iter().any(|r| r.is_err());
    if had_cancel {
        let _ = fs::remove_dir_all(&inst.path);
        let _ = delete_instance(&inst.id);
        for r in results {
            r?;
        }
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    emit_step(format!("Сборка «{}» полностью готова.", inst.name));
    Ok(inst)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceSnapshot {
    pub id: String,
    pub label: String,
    pub created_at: String,
    pub mod_count: usize,
    pub size_mb: u64,
}

fn snapshots_root(inst: &Instance) -> PathBuf {
    inst.path.join(".cubex_snapshots")
}

fn copy_dir_sized(src: &Path, dst: &Path) -> AppResult<u64> {
    let mut total = 0u64;
    if !src.is_dir() {
        return Ok(0);
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let p = entry.path();
        let target = dst.join(entry.file_name());
        if p.is_dir() {
            total += copy_dir_sized(&p, &target)?;
        } else if p.is_file() {
            if let Ok(m) = entry.metadata() {
                total += m.len();
            }
            let _ = fs::copy(&p, &target);
        }
    }
    Ok(total)
}

pub fn create_instance_snapshot(id: &str, label: Option<String>) -> AppResult<InstanceSnapshot> {
    let inst = get_instance(id)?;
    let snap_id = chrono::Utc::now().format("%Y%m%d_%H%M%S").to_string();
    let dir = snapshots_root(&inst).join(&snap_id);
    fs::create_dir_all(&dir)?;

    let mut total_bytes = 0u64;
    let mut mod_count = 0usize;
    let src_mods = inst.path.join("mods");
    if src_mods.is_dir() {
        let dst_mods = dir.join("mods");
        fs::create_dir_all(&dst_mods)?;
        for entry in fs::read_dir(&src_mods)? {
            let entry = entry?;
            let p = entry.path();
            if p.is_file() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.ends_with(".jar") || name.ends_with(".jar.disabled") {
                    if let Ok(m) = entry.metadata() {
                        total_bytes += m.len();
                    }
                    let _ = fs::copy(&p, dst_mods.join(entry.file_name()));
                    mod_count += 1;
                }
            }
        }
    }

    let src_cfg = inst.path.join("config");
    if src_cfg.is_dir() {
        total_bytes += copy_dir_sized(&src_cfg, &dir.join("config"))?;
    }

    let snap = InstanceSnapshot {
        id: snap_id,
        label: label.unwrap_or_else(|| {
            crate::i18n::tr("Снапшот перед обновлением модов", "Pre-update mod snapshot")
                .to_string()
        }),
        created_at: chrono::Utc::now().to_rfc3339(),
        mod_count,
        size_mb: (total_bytes / (1024 * 1024)).max(if total_bytes > 0 { 1 } else { 0 }),
    };

    fs::write(
        dir.join("manifest.json"),
        serde_json::to_string_pretty(&snap)?,
    )?;

    // Keep last 8 snapshots to avoid bloating disk
    if let Ok(mut list) = list_instance_snapshots(id) {
        if list.len() > 8 {
            for old in list.drain(8..) {
                let _ = fs::remove_dir_all(snapshots_root(&inst).join(&old.id));
            }
        }
    }

    Ok(snap)
}

pub fn list_instance_snapshots(id: &str) -> AppResult<Vec<InstanceSnapshot>> {
    let inst = get_instance(id)?;
    let root = snapshots_root(&inst);
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if !entry.path().is_dir() {
            continue;
        }
        let manifest = entry.path().join("manifest.json");
        if let Ok(raw) = fs::read_to_string(manifest) {
            if let Ok(snap) = serde_json::from_str::<InstanceSnapshot>(&raw) {
                out.push(snap);
            }
        }
    }
    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

pub fn restore_instance_snapshot(id: &str, snapshot_id: &str) -> AppResult<InstanceSnapshot> {
    if !crate::mojang::is_safe_segment(snapshot_id) {
        return Err(LauncherError::Message(
            crate::i18n::tr("Некорректный ID снапшота", "Invalid snapshot ID").to_string(),
        ));
    }
    let inst = get_instance(id)?;
    let dir = snapshots_root(&inst).join(snapshot_id);
    if !dir.is_dir() {
        return Err(LauncherError::Message(
            crate::i18n::tr("Снапшот не найден", "Snapshot not found").to_string(),
        ));
    }
    let snap: InstanceSnapshot = serde_json::from_str(&fs::read_to_string(dir.join("manifest.json"))?)?;

    let target_mods = inst.path.join("mods");
    if target_mods.is_dir() {
        for entry in fs::read_dir(&target_mods)? {
            let entry = entry?;
            let p = entry.path();
            if p.is_file() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.ends_with(".jar") || name.ends_with(".jar.disabled") {
                    let _ = fs::remove_file(&p);
                }
            }
        }
    } else {
        fs::create_dir_all(&target_mods)?;
    }

    let snap_mods = dir.join("mods");
    if snap_mods.is_dir() {
        for entry in fs::read_dir(&snap_mods)? {
            let entry = entry?;
            if entry.path().is_file() {
                let _ = fs::copy(entry.path(), target_mods.join(entry.file_name()));
            }
        }
    }

    let snap_cfg = dir.join("config");
    if snap_cfg.is_dir() {
        let target_cfg = inst.path.join("config");
        let _ = fs::remove_dir_all(&target_cfg);
        copy_dir_sized(&snap_cfg, &target_cfg)?;
    }

    Ok(snap)
}

pub fn delete_instance_snapshot(id: &str, snapshot_id: &str) -> AppResult<()> {
    if !crate::mojang::is_safe_segment(snapshot_id) {
        return Err(LauncherError::Message(
            crate::i18n::tr("Некорректный ID снапшота", "Invalid snapshot ID").to_string(),
        ));
    }
    let inst = get_instance(id)?;
    let dir = snapshots_root(&inst).join(snapshot_id);
    if dir.is_dir() {
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use sysinfo::{Disks, Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::config::{default_data_dir, get_system_memory_mb, random_preset_cover};
use crate::error::{AppResult, LauncherError};
use crate::instances::ModLoader;
use crate::launch::pick_or_install_java;
use crate::mojang::{
    download_file, ensure_vanilla_meta, fetch_loader_versions, http_client, is_safe_segment,
    maven_coord_to_path, read_lossy_lines, LoaderVersionEntry,
};
use crate::modrinth::{search_modrinth, ModrinthSearchResult};
use crate::server_props::ServerProperties;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ServerCore {
    Vanilla,
    Paper,
    Purpur,
    Folia,
    Leaf,
    Fabric,
    Quilt,
    Forge,
    NeoForge,
    Arclight,
    CatServer,
}

pub const DEFAULT_SERVER_JVM_ARGS: &str =
    "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200";

fn default_server_jvm_args() -> String {
    DEFAULT_SERVER_JVM_ARGS.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerConfig {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
    pub mc_version: String,
    pub core: ServerCore,
    pub core_version: Option<String>,
    pub memory_mb: u32,
    pub cpu_threads: u32,
    pub gpu_mode: String,
    pub disk_limit_gb: u32,
    #[serde(default = "default_server_jvm_args")]
    pub jvm_args: String,
    pub eula_accepted: bool,
    pub port: u16,
    pub created_at: DateTime<Utc>,
    #[serde(default)]
    pub ready: bool,
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub auto_restart_on_crash: bool,
    #[serde(default)]
    pub scheduled_restart_minutes: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateServerRequest {
    pub name: String,
    pub mc_version: String,
    pub core: ServerCore,
    pub core_version: Option<String>,
    pub memory_mb: u32,
    pub cpu_threads: u32,
    pub gpu_mode: String,
    pub disk_limit_gb: u32,
    pub eula_accepted: bool,
    pub port: u16,
    pub custom_dir: Option<PathBuf>,
    #[serde(default)]
    pub cover: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSpecs {
    pub total_ram_mb: u32,
    pub cpu_threads: u32,
    pub gpu_name: String,
    pub free_disk_gb: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerMetrics {
    pub running: bool,
    pub pid: Option<u32>,
    pub cpu_percent: f32,
    pub ram_used_mb: u64,
    pub disk_used_mb: u64,
    pub uptime_sec: u64,
    pub online_players: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerLogEvent {
    pub server_id: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatusEvent {
    pub server_id: String,
    pub running: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerContentFile {
    pub filename: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerBackupEntry {
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
}

pub struct RunningServerHandle {
    pub pid: u32,
    pub stdin: Option<ChildStdin>,
    pub child: Arc<Mutex<Option<Child>>>,
    pub started_at: i64,
    pub logs: Vec<String>,
    pub manual_stop: bool,
    pub online_players: Vec<String>,
    pub _container: Option<crate::container::ServerContainer>,
    pub ram_reservation: Option<crate::container::RamReservation>,
}

#[derive(Default)]
pub struct ServerManagerState(pub Mutex<HashMap<String, RunningServerHandle>>);

#[derive(Debug, Deserialize)]
struct PaperFillBuild {
    id: u64,
    channel: Option<String>,
    downloads: Option<HashMap<String, PaperFillDownload>>,
}

#[derive(Debug, Deserialize)]
struct PaperFillDownload {
    url: String,
}

#[derive(Debug, Deserialize)]
struct PurpurBuildsResp {
    builds: Option<PurpurBuildsList>,
}

#[derive(Debug, Deserialize)]
struct PurpurBuildsList {
    latest: Option<String>,
    #[serde(default)]
    all: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct FabricInstallerEntry {
    version: String,
    stable: bool,
    url: Option<String>,
}

pub fn servers_root_dir() -> PathBuf {
    default_data_dir().join("servers")
}

fn servers_index_path() -> PathBuf {
    default_data_dir().join("servers_index.json")
}

fn load_extra_server_paths() -> Vec<PathBuf> {
    let path = servers_index_path();
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<PathBuf>>(&s).ok())
        .unwrap_or_default()
}

fn save_extra_server_paths(paths: &[PathBuf]) -> AppResult<()> {
    let path = servers_index_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(paths)?)?;
    Ok(())
}

pub fn get_free_disk_gb_for_path(target: Option<&Path>) -> u32 {
    let default_root = servers_root_dir();
    let raw_target = target.filter(|p| !p.as_os_str().is_empty()).unwrap_or(&default_root);
    let normalized = raw_target
        .to_string_lossy()
        .replace('/', "\\")
        .to_ascii_lowercase();

    let disks = Disks::new_with_refreshed_list();
    let mut best_len = 0usize;
    let mut best_gb: Option<u32> = None;

    for d in disks.iter() {
        let mp = d
            .mount_point()
            .to_string_lossy()
            .replace('/', "\\")
            .to_ascii_lowercase();
        if normalized.starts_with(&mp) && mp.len() >= best_len {
            best_len = mp.len();
            best_gb = Some((d.available_space() / (1024 * 1024 * 1024)) as u32);
        }
    }

    best_gb.unwrap_or_else(|| {
        disks
            .iter()
            .map(|d| (d.available_space() / (1024 * 1024 * 1024)) as u32)
            .max()
            .unwrap_or(100)
    })
}

pub fn get_system_specs() -> SystemSpecs {
    let total_ram_mb = get_system_memory_mb();
    let cpu_threads = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(4);

    let mut gpu_name = crate::i18n::tr("Встроенная графика", "Integrated graphics").to_string();
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-Command",
            "(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)",
        ]);
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
        if let Ok(out) = cmd.output() {
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !txt.is_empty() {
                gpu_name = txt;
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("sh")
            .args(["-c", "lspci 2>/dev/null | grep -iE 'vga|3d|display' | head -n 1 | cut -d: -f3"])
            .output()
        {
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !txt.is_empty() {
                gpu_name = txt;
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("sh")
            .args(["-c", "system_profiler SPDisplaysDataType 2>/dev/null | awk -F': ' '/Chipset Model:/{print $2; exit}'"])
            .output()
        {
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !txt.is_empty() {
                gpu_name = txt;
            }
        }
    }

    let free_disk_gb = get_free_disk_gb_for_path(None);

    SystemSpecs {
        total_ram_mb,
        cpu_threads,
        gpu_name,
        free_disk_gb,
    }
}

fn sanitize_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "server".to_string()
    } else {
        trimmed.to_string()
    }
}

fn unique_server_dir(base: &Path, name: &str) -> PathBuf {
    let folder = sanitize_name(name);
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

fn read_server_file(dir: &Path) -> Option<ServerConfig> {
    let raw = fs::read_to_string(dir.join("server_config.json")).ok()?;
    let mut cfg: ServerConfig = serde_json::from_str(&raw).ok()?;
    cfg.path = dir.to_path_buf();
    let eula_path = dir.join("eula.txt");
    if let Ok(eula_raw) = fs::read_to_string(eula_path) {
        cfg.eula_accepted = eula_raw.lines().any(|l| l.trim().eq_ignore_ascii_case("eula=true"));
    }
    Some(cfg)
}

pub fn save_server_config(cfg: &ServerConfig) -> AppResult<()> {
    fs::create_dir_all(&cfg.path)?;
    fs::write(
        cfg.path.join("server_config.json"),
        serde_json::to_string_pretty(cfg)?,
    )?;
    Ok(())
}

pub fn list_servers() -> AppResult<Vec<ServerConfig>> {
    let root = servers_root_dir();
    fs::create_dir_all(&root)?;
    let mut dirs = Vec::new();

    for entry in fs::read_dir(&root)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() && path.join("server_config.json").exists() {
            dirs.push(path);
        }
    }

    for extra in load_extra_server_paths() {
        if extra.is_dir()
            && extra.join("server_config.json").exists()
            && !dirs.iter().any(|p| p == &extra)
        {
            dirs.push(extra);
        }
    }

    let mut list: Vec<ServerConfig> = dirs.iter().filter_map(|p| read_server_file(p)).collect();
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(list)
}

pub fn get_server(id: &str) -> AppResult<ServerConfig> {
    list_servers()?
        .into_iter()
        .find(|s| s.id == id)
        .ok_or_else(|| LauncherError::Message("Сервер не найден".to_string()))
}

pub fn create_server(req: CreateServerRequest) -> AppResult<ServerConfig> {
    let name = req.name.trim().to_string();
    if name.is_empty() {
        return Err(LauncherError::Message("Укажите название сервера".to_string()));
    }
    if !is_safe_segment(&req.mc_version) {
        return Err(LauncherError::Message("Некорректная версия Minecraft".to_string()));
    }

    let root = servers_root_dir();
    let (dir, is_custom) = match req.custom_dir {
        Some(d) if !d.as_os_str().is_empty() => (unique_server_dir(&d, &name), true),
        _ => (unique_server_dir(&root, &name), false),
    };

    fs::create_dir_all(&dir)?;

    let mut props = ServerProperties::default();
    props.server_port = req.port;
    props.motd = name.clone();
    props.write_to_file(&dir.join("server.properties"))?;

    let eula_val = if req.eula_accepted { "true" } else { "false" };
    fs::write(
        dir.join("eula.txt"),
        format!("#Mojang EULA\neula={eula_val}\n"),
    )?;

    let srv = ServerConfig {
        id: Uuid::new_v4().to_string(),
        name,
        path: dir.clone(),
        mc_version: req.mc_version,
        core: req.core,
        core_version: req.core_version.filter(|s| !s.trim().is_empty()),
        memory_mb: req.memory_mb.max(512),
        cpu_threads: req.cpu_threads.max(1),
        gpu_mode: req.gpu_mode,
        disk_limit_gb: req.disk_limit_gb.max(1),
        jvm_args: DEFAULT_SERVER_JVM_ARGS.to_string(),
        eula_accepted: req.eula_accepted,
        port: req.port,
        created_at: Utc::now(),
        ready: false,
        cover: Some(
            req.cover
                .filter(|c| !c.trim().is_empty())
                .unwrap_or_else(random_preset_cover),
        ),
        auto_restart_on_crash: false,
        scheduled_restart_minutes: 0,
    };

    save_server_config(&srv)?;
    sync_disk_reservation(&srv.path, srv.disk_limit_gb);

    if is_custom {
        let mut extras = load_extra_server_paths();
        if !extras.iter().any(|p| p == &dir) {
            extras.push(dir);
            save_extra_server_paths(&extras)?;
        }
    }

    Ok(srv)
}

pub fn delete_server(app: &AppHandle, id: &str) -> AppResult<()> {
    {
        let mgr = app.state::<ServerManagerState>();
        if mgr.0.lock().unwrap().contains_key(id) {
            return Err(LauncherError::Message(
                "Сначала остановите сервер перед удалением".to_string(),
            ));
        }
    }
    crate::network::stop_server_firewall(app, id);
    let srv = get_server(id)?;
    if srv.path.exists() {
        fs::remove_dir_all(&srv.path)?;
    }
    let mut extras = load_extra_server_paths();
    let before = extras.len();
    extras.retain(|p| p != &srv.path);
    if extras.len() != before {
        save_extra_server_paths(&extras)?;
    }
    Ok(())
}

pub fn sign_server_eula(id: &str) -> AppResult<ServerConfig> {
    let mut srv = get_server(id)?;
    fs::write(
        srv.path.join("eula.txt"),
        "#Mojang EULA\neula=true\n",
    )?;
    srv.eula_accepted = true;
    save_server_config(&srv)?;
    Ok(srv)
}

pub fn update_server_cover(id: &str, cover: Option<String>) -> AppResult<ServerConfig> {
    let mut srv = get_server(id)?;
    srv.cover = cover.filter(|c| !c.trim().is_empty());
    save_server_config(&srv)?;
    Ok(srv)
}

pub fn update_server_resources(
    id: &str,
    memory_mb: u32,
    cpu_threads: u32,
    disk_limit_gb: u32,
    jvm_args: String,
) -> AppResult<ServerConfig> {
    let mut srv = get_server(id)?;
    srv.memory_mb = memory_mb.max(512);
    srv.cpu_threads = cpu_threads.max(1);
    srv.disk_limit_gb = disk_limit_gb.max(1);
    srv.jvm_args = jvm_args.trim().to_string();
    save_server_config(&srv)?;
    sync_disk_reservation(&srv.path, srv.disk_limit_gb);
    Ok(srv)
}

pub fn update_server_automation(
    id: &str,
    auto_restart_on_crash: bool,
    scheduled_restart_minutes: u32,
) -> AppResult<ServerConfig> {
    let mut srv = get_server(id)?;
    srv.auto_restart_on_crash = auto_restart_on_crash;
    srv.scheduled_restart_minutes = scheduled_restart_minutes;
    save_server_config(&srv)?;
    Ok(srv)
}

fn add_dir_to_zip<W: Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    base: &Path,
    cur: &Path,
) -> AppResult<()> {
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for entry in fs::read_dir(cur)? {
        let entry = entry?;
        let p = entry.path();
        let rel = p.strip_prefix(base).unwrap_or(&p);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str == "backups" || rel_str.starts_with("backups/") || rel_str == "logs" || rel_str.starts_with("logs/") || rel_str == "installer.jar" {
            continue;
        }
        if p.is_dir() {
            let _ = zip.add_directory(format!("{rel_str}/"), opts);
            add_dir_to_zip(zip, base, &p)?;
        } else if p.is_file() {
            zip.start_file(rel_str, opts)?;
            let mut f = fs::File::open(&p)?;
            std::io::copy(&mut f, zip)?;
        }
    }
    Ok(())
}

pub fn create_server_backup(id: &str, label: Option<&str>) -> AppResult<ServerBackupEntry> {
    let srv = get_server(id)?;
    let backups_dir = srv.path.join("backups");
    fs::create_dir_all(&backups_dir)?;
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let suffix = label
        .map(sanitize_name)
        .filter(|s| !s.is_empty() && s != "server")
        .map(|s| format!("-{s}"))
        .unwrap_or_default();
    let filename = format!("backup-{ts}{suffix}.zip");
    let dest = backups_dir.join(&filename);

    let file = fs::File::create(&dest)?;
    let mut zip = zip::ZipWriter::new(file);
    add_dir_to_zip(&mut zip, &srv.path, &srv.path)?;
    zip.finish()?;

    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(ServerBackupEntry {
        filename,
        size_bytes,
        created_at: chrono::Local::now().format("%d.%m.%Y %H:%M").to_string(),
    })
}

pub fn list_server_backups(id: &str) -> AppResult<Vec<ServerBackupEntry>> {
    let srv = get_server(id)?;
    let backups_dir = srv.path.join("backups");
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(&backups_dir)? {
        let entry = entry?;
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("zip") {
            let meta = entry.metadata().ok();
            let modified = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .map(|t| {
                    let dt: DateTime<chrono::Local> = t.into();
                    dt.format("%d.%m.%Y %H:%M").to_string()
                })
                .unwrap_or_default();
            items.push(ServerBackupEntry {
                filename: entry.file_name().to_string_lossy().to_string(),
                size_bytes: meta.map(|m| m.len()).unwrap_or(0),
                created_at: modified,
            });
        }
    }
    items.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(items)
}

pub fn restore_server_backup(app: &AppHandle, id: &str, filename: &str) -> AppResult<()> {
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    {
        let mgr = app.state::<ServerManagerState>();
        if mgr.0.lock().unwrap().contains_key(id) {
            return Err(LauncherError::Message(
                "Остановите сервер перед восстановлением бэкапа".to_string(),
            ));
        }
    }
    let srv = get_server(id)?;
    let zip_path = srv.path.join("backups").join(filename);
    if !zip_path.exists() {
        return Err(LauncherError::Message("Файл бэкапа не найден".to_string()));
    }
    let file = fs::File::open(&zip_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = srv.path.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out_file = fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_file)?;
        }
    }
    Ok(())
}

pub fn delete_server_backup(id: &str, filename: &str) -> AppResult<()> {
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let srv = get_server(id)?;
    let p = srv.path.join("backups").join(filename);
    if p.exists() {
        fs::remove_file(p)?;
    }
    Ok(())
}

pub fn get_server_properties(id: &str) -> AppResult<ServerProperties> {
    let srv = get_server(id)?;
    ServerProperties::from_file(&srv.path.join("server.properties"))
}

pub fn save_server_properties(id: &str, props: ServerProperties) -> AppResult<ServerConfig> {
    let mut srv = get_server(id)?;
    props.write_to_file(&srv.path.join("server.properties"))?;
    srv.port = props.server_port;
    save_server_config(&srv)?;
    Ok(srv)
}

fn parse_player_event(line: &str) -> Option<(bool, String)> {
    if let Some(idx) = line.find(" joined the game") {
        let prefix = line[..idx].trim();
        let name = prefix.rsplit([' ', ':']).next()?.trim();
        if !name.is_empty() && name.len() <= 20 && !name.contains('[') {
            return Some((true, name.to_string()));
        }
    } else if let Some(idx) = line.find(" left the game") {
        let prefix = line[..idx].trim();
        let name = prefix.rsplit([' ', ':']).next()?.trim();
        if !name.is_empty() && name.len() <= 20 && !name.contains('[') {
            return Some((false, name.to_string()));
        }
    }
    None
}

fn emit_server_log(app: &AppHandle, server_id: &str, line: &str) {
    let localized = if line.starts_with("[CubeX]") {
        crate::i18n::localize(line)
    } else {
        line.to_string()
    };
    let player_ev = parse_player_event(&localized);
    {
        let mgr = app.state::<ServerManagerState>();
        let mut guard = mgr.0.lock().unwrap();
        if let Some(handle) = guard.get_mut(server_id) {
            if let Some((joined, pname)) = player_ev {
                if joined {
                    if !handle.online_players.contains(&pname) {
                        handle.online_players.push(pname);
                    }
                } else {
                    handle.online_players.retain(|p| p != &pname);
                }
            }
            handle.logs.push(localized.clone());
            if handle.logs.len() > 600 {
                let drain = handle.logs.len() - 600;
                handle.logs.drain(0..drain);
            }
        }
    }
    let _ = app.emit(
        "server-log",
        ServerLogEvent {
            server_id: server_id.to_string(),
            line: localized,
        },
    );
}

#[derive(Debug, Deserialize)]
struct VanillaServerMeta {
    downloads: Option<VanillaServerDownloads>,
}

#[derive(Debug, Deserialize)]
struct VanillaServerDownloads {
    server: Option<VanillaServerArtifact>,
}

#[derive(Debug, Deserialize)]
struct VanillaServerArtifact {
    url: String,
    sha1: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GhReleaseItem {
    tag_name: String,
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GhReleaseAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct GhReleaseAsset {
    name: String,
    browser_download_url: String,
}

fn gh_releases_cache() -> &'static std::sync::Mutex<HashMap<String, Vec<GhReleaseItem>>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<HashMap<String, Vec<GhReleaseItem>>>> =
        std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(HashMap::new()))
}

async fn fetch_gh_core_assets(
    repo: &str,
    mc: &str,
    filter_fn: impl Fn(&str, &str) -> bool,
) -> AppResult<Vec<(String, String, bool)>> {
    let cached = gh_releases_cache()
        .lock()
        .ok()
        .and_then(|map| map.get(repo).cloned());

    let releases = if let Some(list) = cached {
        list
    } else {
        let url = format!("https://api.github.com/repos/{repo}/releases?per_page=30");
        let resp = http_client()
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await?;
        if !resp.status().is_success() {
            return Ok(Vec::new());
        }
        let list: Vec<GhReleaseItem> = resp.json().await.unwrap_or_default();
        if !list.is_empty() {
            if let Ok(mut map) = gh_releases_cache().lock() {
                map.insert(repo.to_string(), list.clone());
            }
        }
        list
    };
    let mut out = Vec::new();
    for rel in releases {
        for a in rel.assets {
            if a.name.ends_with(".jar") && filter_fn(&a.name, mc) {
                let nl = a.name.to_ascii_lowercase();
                let is_stable = !rel.prerelease
                    && !nl.contains("snapshot")
                    && !nl.contains("beta")
                    && !nl.contains("alpha")
                    && !nl.contains("rc");
                let label = format!("{} ({})", a.name.trim_end_matches(".jar"), rel.tag_name);
                out.push((label, a.browser_download_url, is_stable));
            }
        }
    }
    Ok(out)
}

fn mark_single_recommended(mut entries: Vec<LoaderVersionEntry>) -> Vec<LoaderVersionEntry> {
    let mut marked = false;
    for e in &mut entries {
        if e.stable && !marked {
            marked = true;
        } else {
            e.stable = false;
        }
    }
    if !marked {
        if let Some(first) = entries.first_mut() {
            first.stable = true;
        }
    }
    entries
}

pub async fn fetch_supported_mc_for_core(core: &ServerCore) -> AppResult<Vec<String>> {
    if *core == ServerCore::Vanilla {
        return Ok(Vec::new());
    }
    static CORE_SUPPORTED_CACHE: std::sync::OnceLock<
        std::sync::Mutex<HashMap<String, Vec<String>>>,
    > = std::sync::OnceLock::new();
    let cache = CORE_SUPPORTED_CACHE.get_or_init(|| std::sync::Mutex::new(HashMap::new()));
    let key = format!("{core:?}");
    if let Ok(map) = cache.lock() {
        if let Some(list) = map.get(&key).cloned() {
            return Ok(list);
        }
    }

    let mut set = std::collections::HashSet::new();
    match core {
        ServerCore::Vanilla => {}
        ServerCore::Paper | ServerCore::Folia => {
            #[derive(Deserialize)]
            struct FillProject {
                #[serde(default)]
                versions: HashMap<String, Vec<String>>,
            }
            let proj = if *core == ServerCore::Folia { "folia" } else { "paper" };
            let url = format!("https://fill.papermc.io/v3/projects/{proj}");
            if let Ok(resp) = http_client()
                .get(&url)
                .timeout(std::time::Duration::from_secs(10))
                .send()
                .await
            {
                if let Ok(data) = resp.json::<FillProject>().await {
                    for list in data.versions.into_values() {
                        for v in list {
                            set.insert(v);
                        }
                    }
                }
            }
        }
        ServerCore::Purpur => {
            #[derive(Deserialize)]
            struct PurpurProj {
                #[serde(default)]
                versions: Vec<String>,
            }
            if let Ok(resp) = http_client()
                .get("https://api.purpurmc.org/v2/purpur")
                .timeout(std::time::Duration::from_secs(10))
                .send()
                .await
            {
                if let Ok(data) = resp.json::<PurpurProj>().await {
                    for v in data.versions {
                        set.insert(v);
                    }
                }
            }
        }
        ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => {
            let repo = match core {
                ServerCore::Leaf => "Winds-Studio/Leaf",
                ServerCore::Arclight => "IzzelAliz/Arclight",
                _ => "Luohuayu/CatServer",
            };
            let _ = fetch_gh_core_assets(repo, "", |_, _| false).await;
            let releases = gh_releases_cache()
                .lock()
                .ok()
                .and_then(|m| m.get(repo).cloned())
                .unwrap_or_default();
            for rel in releases {
                for a in rel.assets {
                    if !a.name.ends_with(".jar") {
                        continue;
                    }
                    let nl = a.name.to_ascii_lowercase();
                    match core {
                        ServerCore::Leaf => {
                            if let Some(rest) = nl.strip_prefix("leaf-") {
                                if let Some((mc, _)) = rest.split_once('-') {
                                    set.insert(mc.to_string());
                                }
                            }
                        }
                        ServerCore::Arclight => {
                            for part in nl.trim_end_matches(".jar").split('-') {
                                if (part.starts_with("1.") || part.starts_with("26."))
                                    && part.chars().all(|c| c.is_ascii_digit() || c == '.')
                                {
                                    set.insert(part.to_string());
                                    break;
                                }
                            }
                        }
                        ServerCore::CatServer => {
                            let mut matched = false;
                            for part in nl.trim_end_matches(".jar").split('-') {
                                if (part.starts_with("1.") || part.starts_with("26."))
                                    && part.chars().all(|c| c.is_ascii_digit() || c == '.')
                                {
                                    set.insert(part.to_string());
                                    matched = true;
                                    break;
                                }
                            }
                            if !matched && nl.contains("universal") {
                                set.insert("1.12.2".to_string());
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
        ServerCore::Fabric => {
            if let Ok(v) = crate::mojang::fetch_supported_mc_for_loader(&ModLoader::Fabric).await {
                set.extend(v);
            }
        }
        ServerCore::Quilt => {
            if let Ok(v) = crate::mojang::fetch_supported_mc_for_loader(&ModLoader::Quilt).await {
                set.extend(v);
            }
        }
        ServerCore::Forge => {
            if let Ok(v) = crate::mojang::fetch_supported_mc_for_loader(&ModLoader::Forge).await {
                set.extend(v);
            }
        }
        ServerCore::NeoForge => {
            if let Ok(v) = crate::mojang::fetch_supported_mc_for_loader(&ModLoader::NeoForge).await {
                set.extend(v);
            }
        }
    }

    let list: Vec<String> = set.into_iter().collect();
    if !list.is_empty() {
        if let Ok(mut map) = cache.lock() {
            map.insert(key, list.clone());
        }
    }
    Ok(list)
}

pub async fn fetch_server_core_versions(
    core: &ServerCore,
    mc: &str,
) -> AppResult<Vec<LoaderVersionEntry>> {
    if !is_safe_segment(mc) {
        return Err(LauncherError::Message("Некорректная версия Minecraft".to_string()));
    }
    let client = http_client();
    match core {
        ServerCore::Vanilla => Ok(vec![LoaderVersionEntry {
            version: mc.to_string(),
            stable: true,
        }]),
        ServerCore::Paper | ServerCore::Folia => {
            let proj = if *core == ServerCore::Folia { "folia" } else { "paper" };
            let url = format!("https://fill.papermc.io/v3/projects/{proj}/versions/{mc}/builds");
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                return Ok(Vec::new());
            }
            let builds: Vec<PaperFillBuild> = resp.json().await.unwrap_or_default();
            let entries: Vec<LoaderVersionEntry> = builds
                .into_iter()
                .map(|b| LoaderVersionEntry {
                    version: b.id.to_string(),
                    stable: b.channel.as_deref() == Some("STABLE"),
                })
                .collect();
            Ok(mark_single_recommended(entries))
        }
        ServerCore::Purpur => {
            let url = format!("https://api.purpurmc.org/v2/purpur/{mc}");
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                return Ok(Vec::new());
            }
            let data: PurpurBuildsResp = resp.json().await.unwrap_or(PurpurBuildsResp { builds: None });
            let Some(builds) = data.builds else {
                return Ok(Vec::new());
            };
            let latest = builds.latest.unwrap_or_default();
            let entries = builds
                .all
                .into_iter()
                .rev()
                .map(|b| {
                    let is_latest = !latest.is_empty() && b == latest;
                    LoaderVersionEntry {
                        version: b,
                        stable: is_latest,
                    }
                })
                .collect();
            Ok(mark_single_recommended(entries))
        }
        ServerCore::Leaf => {
            let assets = fetch_gh_core_assets("Winds-Studio/Leaf", mc, |name, mc_v| {
                name.starts_with(&format!("leaf-{mc_v}-"))
            })
            .await?;
            Ok(mark_single_recommended(
                assets
                    .into_iter()
                    .map(|(v, _, s)| LoaderVersionEntry { version: v, stable: s })
                    .collect(),
            ))
        }
        ServerCore::Arclight => {
            let assets = fetch_gh_core_assets("IzzelAliz/Arclight", mc, |name, mc_v| {
                let nl = name.to_ascii_lowercase();
                nl.starts_with("arclight-") && nl.contains(&format!("-{mc_v}-"))
            })
            .await?;
            Ok(mark_single_recommended(
                assets
                    .into_iter()
                    .map(|(v, _, s)| LoaderVersionEntry { version: v, stable: s })
                    .collect(),
            ))
        }
        ServerCore::CatServer => {
            let assets = fetch_gh_core_assets("Luohuayu/CatServer", mc, |name, mc_v| {
                name.contains(mc_v) || (mc_v == "1.12.2" && name.contains("universal"))
            })
            .await?;
            Ok(mark_single_recommended(
                assets
                    .into_iter()
                    .map(|(v, _, s)| LoaderVersionEntry { version: v, stable: s })
                    .collect(),
            ))
        }
        ServerCore::Fabric => fetch_loader_versions(&ModLoader::Fabric, mc).await,
        ServerCore::Quilt => fetch_loader_versions(&ModLoader::Quilt, mc).await,
        ServerCore::Forge => fetch_loader_versions(&ModLoader::Forge, mc).await,
        ServerCore::NeoForge => fetch_loader_versions(&ModLoader::NeoForge, mc).await,
    }
}

async fn download_server_file(
    app: &AppHandle,
    server_id: &str,
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    label: &str,
    cancel_flag: Option<&std::sync::Arc<std::sync::atomic::AtomicBool>>,
) -> AppResult<()> {
    use futures_util::StreamExt;
    use std::io::Write;
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};

    let is_cancelled = || {
        cancel_flag
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };

    if is_cancelled() {
        return Err(LauncherError::Message("Установка сервера отменена".to_string()));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp_path = dest.with_extension("part");
    let _ = fs::remove_file(&tmp_path);

    let cancel_wait = async {
        if cancel_flag.is_none() {
            std::future::pending::<()>().await;
        }
        loop {
            if is_cancelled() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(80)).await;
        }
    };

    let resp = tokio::select! {
        r = client.get(url).timeout(Duration::from_secs(600)).send() => r?,
        _ = cancel_wait => {
            return Err(LauncherError::Message("Установка сервера отменена".to_string()));
        }
    };

    if !resp.status().is_success() {
        return Err(LauncherError::Message(format!(
            "Ошибка скачивания {label}: HTTP {}",
            resp.status()
        )));
    }

    let total = resp.content_length();
    let mut stream = resp.bytes_stream();
    let mut file = fs::File::create(&tmp_path)?;
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    loop {
        if is_cancelled() {
            drop(file);
            let _ = fs::remove_file(&tmp_path);
            return Err(LauncherError::Message("Установка сервера отменена".to_string()));
        }
        let next_chunk = tokio::select! {
            c = stream.next() => c,
            _ = async {
                if cancel_flag.is_none() {
                    std::future::pending::<()>().await;
                }
                loop {
                    if is_cancelled() {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(80)).await;
                }
            } => {
                drop(file);
                let _ = fs::remove_file(&tmp_path);
                return Err(LauncherError::Message("Установка сервера отменена".to_string()));
            }
        };

        match next_chunk {
            Some(Ok(chunk)) => {
                file.write_all(&chunk)?;
                downloaded += chunk.len() as u64;
                if last_emit.elapsed() >= Duration::from_millis(1200) {
                    last_emit = Instant::now();
                    let mb = downloaded as f64 / (1024.0 * 1024.0);
                    if let Some(tot) = total.filter(|&t| t > 0) {
                        let tot_mb = tot as f64 / (1024.0 * 1024.0);
                        let pct = ((downloaded as f64 / tot as f64) * 100.0).min(100.0);
                        emit_server_log(
                            app,
                            server_id,
                            &format!("[CubeX] {label}: {mb:.1} / {tot_mb:.1} МБ ({pct:.0}%)"),
                        );
                    } else {
                        emit_server_log(
                            app,
                            server_id,
                            &format!("[CubeX] {label}: {mb:.1} МБ..."),
                        );
                    }
                }
            }
            Some(Err(e)) => {
                drop(file);
                let _ = fs::remove_file(&tmp_path);
                return Err(LauncherError::from(e));
            }
            None => break,
        }
    }

    file.flush()?;
    drop(file);
    if dest.exists() {
        let _ = fs::remove_file(dest);
    }
    fs::rename(&tmp_path, dest)?;
    Ok(())
}

pub async fn prepare_server_core(
    app: &AppHandle,
    server_id: &str,
    cancel_flag: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,
) -> AppResult<ServerConfig> {
    use std::sync::atomic::Ordering;
    let is_cancelled = || {
        cancel_flag
            .as_ref()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };

    let mut srv = get_server(server_id)?;
    let client = http_client();
    let mc = srv.mc_version.clone();

    emit_server_log(app, server_id, &format!("[CubeX] Подготовка ядра {:?} ({mc})...", srv.core));
    if is_cancelled() {
        return Err(LauncherError::Message("Установка сервера отменена".to_string()));
    }

    match srv.core {
        ServerCore::Vanilla => {
            let _ = ensure_vanilla_meta(&mc).await?;
            let meta_path = crate::config::versions_dir()
                .join(&mc)
                .join(format!("{mc}.json"));
            let raw = fs::read_to_string(meta_path)?;
            let parsed: VanillaServerMeta = serde_json::from_str(&raw)?;
            let dest = srv.path.join("server.jar");
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            emit_server_log(app, server_id, "[CubeX] Скачивание server.jar...");

            if let Some(dl) = parsed.downloads.and_then(|d| d.server) {
                download_server_file(
                    app,
                    server_id,
                    &client,
                    &dl.url,
                    &dest,
                    "Vanilla server.jar",
                    cancel_flag.as_ref(),
                )
                .await?;
            } else {
                let series = mc.split('.').take(2).collect::<Vec<_>>().join(".");
                let mut candidates = vec![format!(
                    "https://files.betacraft.uk/server-archive/release/{series}/{mc}.jar"
                )];
                if mc == "1.0" {
                    candidates.push(
                        "https://files.betacraft.uk/server-archive/release/1.0/1.0.0.jar"
                            .to_string(),
                    );
                    candidates.push(
                        "https://files.betacraft.uk/server-archive/release/1.0/1.0.1.jar"
                            .to_string(),
                    );
                }
                let mut downloaded = false;
                for url in candidates {
                    if download_file(&client, &url, &dest, None).await.is_ok() {
                        downloaded = true;
                        break;
                    }
                }
                if !downloaded {
                    return Err(LauncherError::Message(format!(
                        "Для версии {mc} нет серверного файла Vanilla"
                    )));
                }
            }
            srv.core_version = Some(mc);
        }
        ServerCore::Paper | ServerCore::Folia => {
            let (proj, label_name) = if srv.core == ServerCore::Folia {
                ("folia", "Folia")
            } else {
                ("paper", "Paper")
            };
            let url = format!("https://fill.papermc.io/v3/projects/{proj}/versions/{mc}/builds");
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                return Err(LauncherError::Message(format!(
                    "{label_name} не найден для версии Minecraft {mc}"
                )));
            }
            let builds: Vec<PaperFillBuild> = resp.json().await?;
            let chosen = if let Some(req_ver) = srv.core_version.as_deref() {
                let target_num = req_ver.trim_start_matches("build-");
                builds
                    .iter()
                    .find(|b| b.id.to_string() == target_num)
                    .or_else(|| builds.first())
            } else {
                builds
                    .iter()
                    .find(|b| b.channel.as_deref() == Some("STABLE"))
                    .or_else(|| builds.first())
            }
            .ok_or_else(|| LauncherError::Message(format!("Нет сборок {label_name} для {mc}")))?;

            let dl_url = chosen
                .downloads
                .as_ref()
                .and_then(|d| d.get("server:default"))
                .map(|d| d.url.clone())
                .ok_or_else(|| {
                    LauncherError::Message(format!("Не найдена ссылка на {label_name} #{}", chosen.id))
                })?;

            let dest = srv.path.join("server.jar");
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            emit_server_log(
                app,
                server_id,
                &format!("[CubeX] Скачивание {label_name} #{}...", chosen.id),
            );
            download_server_file(
                app,
                server_id,
                &client,
                &dl_url,
                &dest,
                &format!("{label_name} #{}", chosen.id),
                cancel_flag.as_ref(),
            )
            .await?;
            srv.core_version = Some(chosen.id.to_string());
            fs::create_dir_all(srv.path.join("plugins"))?;
        }
        ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => {
            let (repo, core_label, is_hybrid): (&str, &str, bool) = match srv.core {
                ServerCore::Leaf => ("Winds-Studio/Leaf", "Leaf", false),
                ServerCore::Arclight => ("IzzelAliz/Arclight", "Arclight", true),
                _ => ("Luohuayu/CatServer", "CatServer", true),
            };
            let assets = fetch_gh_core_assets(repo, &mc, |name, mc_v| match srv.core {
                ServerCore::Leaf => name.starts_with(&format!("leaf-{mc_v}-")),
                ServerCore::Arclight => {
                    let nl = name.to_ascii_lowercase();
                    nl.starts_with("arclight-") && nl.contains(&format!("-{mc_v}-"))
                }
                _ => name.contains(mc_v) || (mc_v == "1.12.2" && name.contains("universal")),
            })
            .await?;
            let chosen = srv
                .core_version
                .as_deref()
                .and_then(|req| assets.iter().find(|(lbl, _, _)| lbl == req))
                .or_else(|| assets.iter().find(|(_, _, stable)| *stable))
                .or_else(|| assets.first())
                .ok_or_else(|| {
                    LauncherError::Message(format!("{core_label} не найден для версии Minecraft {mc}"))
                })?;

            let dest = srv.path.join("server.jar");
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            emit_server_log(
                app,
                server_id,
                &format!("[CubeX] Скачивание {core_label}: {}...", chosen.0),
            );
            download_server_file(
                app,
                server_id,
                &client,
                &chosen.1,
                &dest,
                core_label,
                cancel_flag.as_ref(),
            )
            .await?;
            srv.core_version = Some(chosen.0.clone());
            fs::create_dir_all(srv.path.join("plugins"))?;
            if is_hybrid {
                fs::create_dir_all(srv.path.join("mods"))?;
            }
        }
        ServerCore::Quilt => {
            let loaders = fetch_loader_versions(&ModLoader::Quilt, &mc).await?;
            let loader_ver = srv
                .core_version
                .clone()
                .filter(|v| loaders.iter().any(|l| &l.version == v))
                .or_else(|| {
                    loaders
                        .iter()
                        .find(|l| l.stable)
                        .or_else(|| loaders.first())
                        .map(|l| l.version.clone())
                })
                .ok_or_else(|| LauncherError::Message(format!("Quilt не найден для {mc}")))?;

            let dl_url = format!(
                "https://meta.quiltmc.org/v3/versions/loader/{mc}/{loader_ver}/server/jar"
            );
            let dest = srv.path.join("server.jar");
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            emit_server_log(
                app,
                server_id,
                &format!("[CubeX] Скачивание Quilt Server {loader_ver}..."),
            );
            download_server_file(
                app,
                server_id,
                &client,
                &dl_url,
                &dest,
                &format!("Quilt Server {loader_ver}"),
                cancel_flag.as_ref(),
            )
            .await?;
            srv.core_version = Some(loader_ver);
            fs::create_dir_all(srv.path.join("mods"))?;
        }
        ServerCore::Purpur => {
            let url = format!("https://api.purpurmc.org/v2/purpur/{mc}");
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                return Err(LauncherError::Message(format!(
                    "Purpur не найден для версии Minecraft {mc}"
                )));
            }
            let data: PurpurBuildsResp = resp.json().await?;
            let build_id = srv
                .core_version
                .clone()
                .filter(|v| !v.is_empty() && v != "latest")
                .or_else(|| data.builds.and_then(|b| b.latest))
                .unwrap_or_else(|| "latest".to_string());

            let dl_url = format!("https://api.purpurmc.org/v2/purpur/{mc}/{build_id}/download");
            let dest = srv.path.join("server.jar");
            if dest.exists() {
                let _ = fs::remove_file(&dest);
            }
            emit_server_log(
                app,
                server_id,
                &format!("[CubeX] Скачивание Purpur #{build_id}..."),
            );
            download_server_file(
                app,
                server_id,
                &client,
                &dl_url,
                &dest,
                &format!("Purpur #{build_id}"),
                cancel_flag.as_ref(),
            )
            .await?;
            srv.core_version = Some(build_id);
            fs::create_dir_all(srv.path.join("plugins"))?;
        }
        ServerCore::Fabric => {
            let loaders = fetch_loader_versions(&ModLoader::Fabric, &mc).await?;
            let loader_ver = srv
                .core_version
                .clone()
                .filter(|v| loaders.iter().any(|l| &l.version == v))
                .or_else(|| {
                    loaders
                        .iter()
                        .find(|l| l.stable)
                        .or_else(|| loaders.first())
                        .map(|l| l.version.clone())
                })
                .ok_or_else(|| LauncherError::Message(format!("Fabric не найден для {mc}")))?;

            let installers: Vec<FabricInstallerEntry> = client
                .get("https://meta.fabricmc.net/v2/versions/installer")
                .send()
                .await?
                .json()
                .await?;
            let inst_entry = installers
                .iter()
                .find(|i| i.stable)
                .or_else(|| installers.first())
                .ok_or_else(|| LauncherError::Message("Не найден установщик Fabric".to_string()))?;
            let inst_ver = inst_entry.version.clone();

            let mut installed_with_cli = false;
            if let Some(installer_url) = inst_entry.url.as_deref() {
                let vanilla = ensure_vanilla_meta(&mc).await?;
                let req_java = vanilla
                    .java_version
                    .as_ref()
                    .map(|j| j.major_version)
                    .unwrap_or(21);
                let (java_bin, _) = pick_or_install_java(None, None, req_java).await?;

                let inst_dir = default_data_dir().join("temp");
                fs::create_dir_all(&inst_dir)?;
                let inst_jar = inst_dir.join(format!("fabric-installer-{inst_ver}.jar"));
                if !inst_jar.exists() {
                    emit_server_log(
                        app,
                        server_id,
                        &format!("[CubeX] Скачивание Fabric Installer {inst_ver}..."),
                    );
                    download_server_file(
                        app,
                        server_id,
                        &client,
                        installer_url,
                        &inst_jar,
                        &format!("Fabric Installer {inst_ver}"),
                        cancel_flag.as_ref(),
                    )
                    .await?;
                }

                let _ = fs::remove_file(srv.path.join("fabric-server-launch.jar"));
                let _ = fs::remove_file(srv.path.join("server.jar"));

                emit_server_log(
                    app,
                    server_id,
                    &format!("[CubeX] Установка Fabric Server {loader_ver} + Minecraft {mc}..."),
                );
                let mut cmd = tokio::process::Command::new(&java_bin);
                cmd.current_dir(&srv.path)
                    .arg("-Djava.net.preferIPv4Stack=true")
                    .arg("-Dfile.encoding=UTF-8")
                    .arg("-Dstdout.encoding=UTF-8")
                    .arg("-Dstderr.encoding=UTF-8")
                    .arg("-jar")
                    .arg(&inst_jar)
                    .arg("server")
                    .arg("-mcversion")
                    .arg(&mc)
                    .arg("-loader")
                    .arg(&loader_ver)
                    .arg("-downloadMinecraft")
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());
                #[cfg(target_os = "windows")]
                {
                    cmd.creation_flags(0x08000000);
                }
                if let Ok(mut child) = cmd.spawn() {
                    let spawn_lossy = |pipe: Option<tokio::process::ChildStdout>, ah: AppHandle, sid: String| {
                        pipe.map(|out| {
                            tokio::spawn(async move {
                                use tokio::io::{AsyncBufReadExt, BufReader};
                                let mut br = BufReader::new(out);
                                let mut buf = Vec::new();
                                loop {
                                    buf.clear();
                                    match br.read_until(b'\n', &mut buf).await {
                                        Ok(0) | Err(_) => break,
                                        Ok(_) => {
                                            while matches!(buf.last(), Some(b'\n' | b'\r')) {
                                                buf.pop();
                                            }
                                            let line = String::from_utf8_lossy(&buf);
                                            if !line.trim().is_empty() {
                                                emit_server_log(&ah, &sid, &line);
                                            }
                                        }
                                    }
                                }
                            })
                        })
                    };
                    let t_out = spawn_lossy(child.stdout.take(), app.clone(), server_id.to_string());
                    let t_err = child.stderr.take().map(|err| {
                        let ah = app.clone();
                        let sid = server_id.to_string();
                        tokio::spawn(async move {
                            use tokio::io::{AsyncBufReadExt, BufReader};
                            let mut br = BufReader::new(err);
                            let mut buf = Vec::new();
                            loop {
                                buf.clear();
                                match br.read_until(b'\n', &mut buf).await {
                                    Ok(0) | Err(_) => break,
                                    Ok(_) => {
                                        while matches!(buf.last(), Some(b'\n' | b'\r')) {
                                            buf.pop();
                                        }
                                        let line = String::from_utf8_lossy(&buf);
                                        if !line.trim().is_empty() {
                                            emit_server_log(&ah, &sid, &line);
                                        }
                                    }
                                }
                            }
                        })
                    });
                    let wait_res = tokio::select! {
                        st = child.wait() => Some(st),
                        _ = async {
                            if cancel_flag.is_none() {
                                std::future::pending::<()>().await;
                            }
                            loop {
                                if is_cancelled() {
                                    break;
                                }
                                tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                            }
                        } => {
                            let _ = child.kill().await;
                            None
                        }
                    };
                    if let Some(t) = t_out {
                        let _ = t.await;
                    }
                    if let Some(t) = t_err {
                        let _ = t.await;
                    }
                    if wait_res.is_none() {
                        return Err(LauncherError::Message("Установка сервера отменена".to_string()));
                    }
                    if let Some(Ok(status)) = wait_res {
                        if status.success()
                            && srv.path.join("fabric-server-launch.jar").exists()
                            && srv.path.join("server.jar").exists()
                        {
                            installed_with_cli = true;
                        }
                    }
                }
            }

            if !installed_with_cli {
                let dl_url = format!(
                    "https://meta.fabricmc.net/v2/versions/loader/{mc}/{loader_ver}/{inst_ver}/server/jar"
                );
                let dest = srv.path.join("server.jar");
                if dest.exists() {
                    let _ = fs::remove_file(&dest);
                }
                let _ = fs::remove_file(srv.path.join("fabric-server-launch.jar"));
                emit_server_log(
                    app,
                    server_id,
                    &format!("[CubeX] Скачивание Fabric Server {loader_ver}..."),
                );
                download_server_file(
                    app,
                    server_id,
                    &client,
                    &dl_url,
                    &dest,
                    &format!("Fabric Server {loader_ver}"),
                    cancel_flag.as_ref(),
                )
                .await?;
            }
            srv.core_version = Some(loader_ver);
            fs::create_dir_all(srv.path.join("mods"))?;
        }
        ServerCore::Forge | ServerCore::NeoForge => {
            let ml = if srv.core == ServerCore::Forge {
                ModLoader::Forge
            } else {
                ModLoader::NeoForge
            };
            let versions = fetch_loader_versions(&ml, &mc).await?;
            let lv = srv
                .core_version
                .clone()
                .filter(|v| versions.iter().any(|x| &x.version == v))
                .or_else(|| {
                    versions
                        .iter()
                        .find(|v| v.stable)
                        .or_else(|| versions.first())
                        .map(|v| v.version.clone())
                })
                .ok_or_else(|| {
                    LauncherError::Message(format!("Не найдена версия загрузчика для {mc}"))
                })?;

            let installer_url = if srv.core == ServerCore::Forge {
                format!(
                    "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc}-{lv}/forge-{mc}-{lv}-installer.jar"
                )
            } else {
                format!(
                    "https://maven.neoforged.net/releases/net/neoforged/neoforge/{lv}/neoforge-{lv}-installer.jar"
                )
            };

            let installer_jar = srv.path.join("installer.jar");
            emit_server_log(app, server_id, "[CubeX] Скачивание установщика сервера...");
            let dl_res = download_server_file(
                app,
                server_id,
                &client,
                &installer_url,
                &installer_jar,
                "Установщик ядра",
                cancel_flag.as_ref(),
            )
            .await;
            if let Err(e) = dl_res {
                if srv.core == ServerCore::Forge && !is_cancelled() {
                    let legacy_url = format!(
                        "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc}-{lv}-{mc}/forge-{mc}-{lv}-{mc}-installer.jar"
                    );
                    download_server_file(
                        app,
                        server_id,
                        &client,
                        &legacy_url,
                        &installer_jar,
                        "Установщик ядра",
                        cancel_flag.as_ref(),
                    )
                    .await
                    .map_err(|_| e)?;
                } else {
                    return Err(e);
                }
            }

            let vanilla = ensure_vanilla_meta(&mc).await?;
            let req_java = vanilla
                .java_version
                .as_ref()
                .map(|j| j.major_version)
                .unwrap_or(8);
            let (java_bin, _) = pick_or_install_java(None, None, req_java).await?;
            if is_cancelled() {
                let _ = fs::remove_file(&installer_jar);
                return Err(LauncherError::Message("Установка сервера отменена".to_string()));
            }

            let run_installer = |attempt_label: &str| {
                let java_bin = java_bin.clone();
                let srv_path = srv.path.clone();
                let installer_jar = installer_jar.clone();
                let app_c = app.clone();
                let sid = server_id.to_string();
                let cflag_blk = cancel_flag.clone();
                let label = attempt_label.to_string();
                async move {
                    emit_server_log(&app_c, &sid, &label);
                    let mut cmd = Command::new(&java_bin);
                    cmd.current_dir(&srv_path)
                        .arg("-Djava.net.preferIPv4Stack=true")
                        .arg("-Dfile.encoding=UTF-8")
                        .arg("-Dstdout.encoding=UTF-8")
                        .arg("-Dstderr.encoding=UTF-8")
                        .arg("-jar")
                        .arg(&installer_jar)
                        .arg("--installServer")
                        .stdout(Stdio::piped())
                        .stderr(Stdio::piped());

                    #[cfg(target_os = "windows")]
                    {
                        use std::os::windows::process::CommandExt;
                        cmd.creation_flags(0x08000000);
                    }

                    tokio::task::spawn_blocking(
                        move || -> AppResult<(std::process::ExitStatus, Vec<String>)> {
                            let mut child = cmd.spawn()?;
                            let stdout = child.stdout.take();
                            let stderr = child.stderr.take();
                            let lines_buf: Arc<Mutex<Vec<String>>> =
                                Arc::new(Mutex::new(Vec::new()));
                            let a1 = app_c.clone();
                            let s1 = sid.clone();
                            let lb1 = Arc::clone(&lines_buf);
                            let t1 = stdout.map(|o| {
                                std::thread::spawn(move || {
                                    read_lossy_lines(o, |line| {
                                        emit_server_log(&a1, &s1, line);
                                        if let Ok(mut b) = lb1.lock() {
                                            b.push(line.to_string());
                                        }
                                    });
                                })
                            });
                            let a2 = app_c.clone();
                            let s2 = sid.clone();
                            let lb2 = Arc::clone(&lines_buf);
                            let t2 = stderr.map(|e| {
                                std::thread::spawn(move || {
                                    read_lossy_lines(e, |line| {
                                        emit_server_log(&a2, &s2, line);
                                        if let Ok(mut b) = lb2.lock() {
                                            b.push(line.to_string());
                                        }
                                    });
                                })
                            });
                            let st = loop {
                                if cflag_blk
                                    .as_ref()
                                    .map(|f| f.load(Ordering::Relaxed))
                                    .unwrap_or(false)
                                {
                                    let _ = child.kill();
                                    let _ = child.wait();
                                    if let Some(h) = t1 {
                                        let _ = h.join();
                                    }
                                    if let Some(h) = t2 {
                                        let _ = h.join();
                                    }
                                    return Err(LauncherError::Message(
                                        "Установка сервера отменена".to_string(),
                                    ));
                                }
                                if let Some(done) = child.try_wait()? {
                                    break done;
                                }
                                std::thread::sleep(std::time::Duration::from_millis(100));
                            };
                            if let Some(h) = t1 {
                                let _ = h.join();
                            }
                            if let Some(h) = t2 {
                                let _ = h.join();
                            }
                            let captured = lines_buf.lock().unwrap().clone();
                            Ok((st, captured))
                        },
                    )
                    .await
                    .map_err(|e| LauncherError::Message(e.to_string()))?
                }
            };

            let (mut status, mut captured_lines) =
                run_installer("[CubeX] Установка серверных библиотек...").await?;

            if !status.success() && !is_cancelled() {
                let mut missing_coords: Vec<String> = Vec::new();
                for line in &captured_lines {
                    let t = line.trim();
                    let colons = t.chars().filter(|&c| c == ':').count();
                    if (colons == 2 || colons == 3)
                        && !t.contains(' ')
                        && !t.contains('/')
                        && !t.contains('\\')
                        && t.chars()
                            .all(|c| c.is_ascii_alphanumeric() || "._-:@".contains(c))
                    {
                        let clean = t.split('@').next().unwrap_or(t).to_string();
                        if !missing_coords.contains(&clean) {
                            missing_coords.push(clean);
                        }
                    }
                }
                if !missing_coords.is_empty() {
                    emit_server_log(
                        app,
                        server_id,
                        &format!(
                            "[CubeX] Докачка {} недостающих библиотек по HTTPS...",
                            missing_coords.len()
                        ),
                    );
                    let mut recovered = 0usize;
                    for coord in &missing_coords {
                        if is_cancelled() {
                            break;
                        }
                        if let Some(rel) = maven_coord_to_path(coord) {
                            let lib_dest = srv.path.join("libraries").join(&rel);
                            let mirrors = [
                                format!("https://repo1.maven.org/maven2/{rel}"),
                                format!("https://libraries.minecraft.net/{rel}"),
                                format!("https://maven.minecraftforge.net/{rel}"),
                            ];
                            for m_url in mirrors {
                                if download_file(&client, &m_url, &lib_dest, None).await.is_ok() {
                                    recovered += 1;
                                    break;
                                }
                            }
                        }
                    }
                    if recovered > 0 && !is_cancelled() {
                        let (st2, lines2) = run_installer(
                            "[CubeX] Повторный запуск установщика после докачки библиотек...",
                        )
                        .await?;
                        status = st2;
                        captured_lines = lines2;
                    }
                }
            }

            let _ = fs::remove_file(&installer_jar);
            let _ = fs::remove_file(srv.path.join("installer.jar.log"));
            if !status.success() {
                let tail = captured_lines
                    .iter()
                    .rev()
                    .find(|l| !l.trim().is_empty())
                    .cloned()
                    .unwrap_or_default();
                return Err(LauncherError::Message(if tail.is_empty() {
                    format!(
                        "Ошибка при установке серверного ядра (код {})",
                        status.code().unwrap_or(-1)
                    )
                } else {
                    format!("Ошибка при установке серверного ядра: {tail}")
                }));
            }
            srv.core_version = Some(lv);
            fs::create_dir_all(srv.path.join("mods"))?;
        }
    }

    srv.ready = true;
    save_server_config(&srv)?;
    emit_server_log(app, server_id, "[CubeX] Ядро сервера готово к запуску.");
    Ok(srv)
}

pub async fn change_server_core(
    app: &AppHandle,
    server_id: &str,
    core: ServerCore,
    mc_version: String,
    core_version: Option<String>,
) -> AppResult<ServerConfig> {
    {
        let mgr = app.state::<ServerManagerState>();
        if mgr.0.lock().unwrap().contains_key(server_id) {
            return Err(LauncherError::Message(
                "Остановите сервер перед сменой ядра".to_string(),
            ));
        }
    }
    if !is_safe_segment(&mc_version) {
        return Err(LauncherError::Message("Некорректная версия".to_string()));
    }
    let mut srv = get_server(server_id)?;
    if srv.path.join("world").exists() {
        let _ = create_server_backup(server_id, Some("before-core-switch"));
    }
    srv.core = core;
    srv.mc_version = mc_version;
    srv.core_version = core_version.filter(|s| !s.trim().is_empty());
    srv.ready = false;
    save_server_config(&srv)?;
    prepare_server_core(app, server_id, None).await
}

const DISK_RESERVE_FILE: &str = ".cubex_disk_reserve.img";

fn sync_disk_reservation(server_dir: &Path, disk_limit_gb: u32) {
    let reserve_path = server_dir.join(DISK_RESERVE_FILE);
    let used_bytes = dir_size_bytes(server_dir);
    let limit_bytes = (disk_limit_gb as u64).saturating_mul(1024 * 1024 * 1024);
    let target_reserve = limit_bytes.saturating_sub(used_bytes);
    if target_reserve == 0 {
        let _ = fs::remove_file(&reserve_path);
        return;
    }
    if let Ok(file) = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .open(&reserve_path)
    {
        let _ = file.set_len(target_reserve);
    }
}

fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.file_name().and_then(|n| n.to_str()) == Some(DISK_RESERVE_FILE) {
                continue;
            }
            if p.is_dir() {
                total += dir_size_bytes(&p);
            } else if let Ok(m) = entry.metadata() {
                total += m.len();
            }
        }
    }
    total
}

fn find_win_args_file(dir: &Path) -> Option<PathBuf> {
    let target_name = if cfg!(target_os = "windows") {
        "win_args.txt"
    } else {
        "unix_args.txt"
    };
    let lib_root = dir.join("libraries");
    let mut stack = vec![lib_root];
    while let Some(cur) = stack.pop() {
        if let Ok(entries) = fs::read_dir(cur) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if p.file_name().and_then(|n| n.to_str()) == Some(target_name) {
                    return Some(p);
                }
            }
        }
    }
    None
}

fn find_forge_jar(dir: &Path) -> Option<PathBuf> {
    let mut fallback: Option<PathBuf> = None;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            if lower.starts_with("forge-") && lower.ends_with(".jar") && !lower.ends_with("-installer.jar") {
                if lower.ends_with("-shim.jar") {
                    return Some(p);
                }
                fallback = Some(p);
            }
        }
    }
    fallback
}

pub async fn start_server(app: &AppHandle, server_id: &str) -> AppResult<()> {
    let srv = get_server(server_id)?;
    {
        let mgr = app.state::<ServerManagerState>();
        let guard = mgr.0.lock().unwrap();
        if guard.contains_key(server_id) {
            return Err(LauncherError::Message("Сервер уже запущен".to_string()));
        }
        for other_id in guard.keys() {
            if let Ok(other) = get_server(other_id) {
                if other.port == srv.port {
                    return Err(LauncherError::Message(format!(
                        "Порт {} уже занят сервером «{}». Измените порт в server.properties.",
                        srv.port, other.name
                    )));
                }
            }
        }
    }

    if !srv.eula_accepted {
        return Err(LauncherError::Message(
            "Подпишите лицензионное соглашение EULA перед запуском сервера".to_string(),
        ));
    }

    let _ = crate::network::sync_server_firewall(app, server_id).await;
    let used_mb = dir_size_bytes(&srv.path) / (1024 * 1024);
    let limit_mb = (srv.disk_limit_gb as u64) * 1024;
    if used_mb > limit_mb {
        return Err(LauncherError::Message(format!(
            "Превышена дисковая квота сервера ({used_mb} МБ / {limit_mb} МБ)"
        )));
    }

    let mut sys = System::new();
    sys.refresh_memory();
    let avail_mb = sys.available_memory() / (1024 * 1024);
    if avail_mb < srv.memory_mb as u64 {
        return Err(LauncherError::Message(format!(
            "Недостаточно свободной ОЗУ на ПК: доступно {avail_mb} МБ, требуется {} МБ",
            srv.memory_mb
        )));
    }

    let srv = if !srv.ready {
        prepare_server_core(app, server_id, None).await?
    } else {
        srv
    };

    let vanilla = ensure_vanilla_meta(&srv.mc_version).await?;
    let req_java = vanilla
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);
    let (java_bin, _) = pick_or_install_java(None, None, req_java).await?;

    let container_tmp = srv.path.join(".container_tmp");
    let _ = fs::create_dir_all(&container_tmp);

    let mut cmd = Command::new(&java_bin);
    cmd.current_dir(&srv.path)
        .env_clear()
        .env("TEMP", &container_tmp)
        .env("TMP", &container_tmp)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    for var_key in [
        "SystemRoot",
        "WINDIR",
        "PATH",
        "PATHEXT",
        "COMSPEC",
        "HOME",
        "LANG",
        "LC_ALL",
        "LD_LIBRARY_PATH",
        "DYLD_LIBRARY_PATH",
        "TERM",
    ] {
        if let Ok(val) = std::env::var(var_key) {
            cmd.env(var_key, val);
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    cmd.arg(format!("-Xmx{}M", srv.memory_mb));
    cmd.arg("-Xms1M");
    cmd.arg(format!("-XX:ActiveProcessorCount={}", srv.cpu_threads));
    cmd.arg("-Dfile.encoding=UTF-8");
    cmd.arg("-Dstdout.encoding=UTF-8");
    cmd.arg("-Dstderr.encoding=UTF-8");
    cmd.arg("-Dterminal.jline=false");
    cmd.arg("-Djline.terminal=jline.UnsupportedTerminal");
    for flag in srv.jvm_args.split_whitespace() {
        cmd.arg(flag);
    }

    let fabric_launch = srv.path.join("fabric-server-launch.jar");
    let server_jar = srv.path.join("server.jar");
    if srv.core == ServerCore::Fabric && fabric_launch.exists() {
        cmd.arg("-jar").arg(&fabric_launch).arg("nogui");
    } else if matches!(srv.core, ServerCore::Forge | ServerCore::NeoForge) {
        if let Some(args_file) = find_win_args_file(&srv.path) {
            cmd.arg(format!("@{}", args_file.to_string_lossy())).arg("nogui");
        } else if let Some(forge_jar) = find_forge_jar(&srv.path) {
            cmd.arg("-jar").arg(&forge_jar).arg("nogui");
        } else if server_jar.exists() {
            cmd.arg("-jar").arg(&server_jar).arg("nogui");
        } else {
            return Err(LauncherError::Message(
                "Не найден запускаемый файл сервера (переустановите ядро)".to_string(),
            ));
        }
    } else if server_jar.exists() {
        cmd.arg("-jar").arg(&server_jar).arg("nogui");
    } else if let Some(args_file) = find_win_args_file(&srv.path) {
        cmd.arg(format!("@{}", args_file.to_string_lossy())).arg("nogui");
    } else {
        return Err(LauncherError::Message(
            "Не найден запускаемый файл сервера (переустановите ядро)".to_string(),
        ));
    }

    let ram_reservation = Some(crate::container::RamReservation::new(srv.memory_mb));
    let mut child = cmd.spawn()?;
    let pid = child.id();
    let container = crate::container::attach_server_container(pid, srv.cpu_threads);
    let container_active = container.is_some();
    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child_arc = Arc::new(Mutex::new(Some(child)));

    {
        let mgr = app.state::<ServerManagerState>();
        mgr.0.lock().unwrap().insert(
            server_id.to_string(),
            RunningServerHandle {
                pid,
                stdin,
                child: Arc::clone(&child_arc),
                started_at: Utc::now().timestamp(),
                logs: vec![format!(
                    "[CubeX] Запуск сервера «{}» (порт {}, ОЗУ {} МБ, CPU {} потоков, контейнер: {})",
                    srv.name,
                    srv.port,
                    srv.memory_mb,
                    srv.cpu_threads,
                    if container_active { "изолирован" } else { "стандартный" }
                )],
                manual_stop: false,
                online_players: Vec::new(),
                _container: container,
                ram_reservation,
            },
        );
    }

    let _ = app.emit(
        "server-status",
        ServerStatusEvent {
            server_id: server_id.to_string(),
            running: true,
        },
    );

    if let Some(out) = stdout {
        let ah = app.clone();
        let sid = server_id.to_string();
        std::thread::spawn(move || {
            read_lossy_lines(out, |line| {
                emit_server_log(&ah, &sid, line);
            });
        });
    }

    if let Some(err) = stderr {
        let ah = app.clone();
        let sid = server_id.to_string();
        std::thread::spawn(move || {
            read_lossy_lines(err, |line| {
                emit_server_log(&ah, &sid, &format!("[ERR] {line}"));
            });
        });
    }

    if srv.scheduled_restart_minutes > 0 {
        let ah_sched = app.clone();
        let sid_sched = server_id.to_string();
        let mins = srv.scheduled_restart_minutes;
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs((mins as u64) * 60));
            let is_same = {
                let mgr = ah_sched.state::<ServerManagerState>();
                let guard = mgr.0.lock().unwrap();
                guard.get(&sid_sched).map(|h| h.pid == pid).unwrap_or(false)
            };
            if is_same {
                let _ = send_server_command(
                    &ah_sched,
                    &sid_sched,
                    "say Плановый перезапуск сервера через 10 секунд...",
                );
                std::thread::sleep(std::time::Duration::from_secs(10));
                {
                    let mgr = ah_sched.state::<ServerManagerState>();
                    let mut guard = mgr.0.lock().unwrap();
                    if let Some(h) = guard.get_mut(&sid_sched) {
                        if h.pid == pid {
                            h.manual_stop = true;
                        }
                    }
                }
                let _ = stop_server(&ah_sched, &sid_sched, false);
                for _ in 0..30 {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    let running = ah_sched
                        .state::<ServerManagerState>()
                        .0
                        .lock()
                        .unwrap()
                        .contains_key(&sid_sched);
                    if !running {
                        break;
                    }
                }
                let _ = tauri::async_runtime::block_on(start_server(&ah_sched, &sid_sched));
            }
        });
    }

    let ah_wait = app.clone();
    let sid_wait = server_id.to_string();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(400));
        let mut guard = child_arc.lock().unwrap();
        let exited = match guard.as_mut() {
            Some(c) => match c.try_wait() {
                Ok(Some(st)) => Some(st.code().unwrap_or(0)),
                Ok(None) => None,
                Err(_) => Some(-1),
            },
            None => Some(0),
        };
        if let Some(code) = exited {
            drop(guard);
            emit_server_log(
                &ah_wait,
                &sid_wait,
                &format!("[CubeX] Сервер остановлен (код {code})"),
            );
            let was_manual = {
                let mgr = ah_wait.state::<ServerManagerState>();
                let mut mguard = mgr.0.lock().unwrap();
                let m = mguard.get(&sid_wait).map(|h| h.manual_stop).unwrap_or(true);
                mguard.remove(&sid_wait);
                m
            };
            let _ = ah_wait.emit(
                "server-status",
                ServerStatusEvent {
                    server_id: sid_wait.clone(),
                    running: false,
                },
            );
            if !was_manual && code != 0 {
                if let Ok(cfg) = get_server(&sid_wait) {
                    if cfg.auto_restart_on_crash {
                        let ah_re = ah_wait.clone();
                        let sid_re = sid_wait.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(5));
                            let _ = tauri::async_runtime::block_on(start_server(&ah_re, &sid_re));
                        });
                    }
                }
            }
            break;
        }
    });

    Ok(())
}

pub fn send_server_command(app: &AppHandle, server_id: &str, command: &str) -> AppResult<()> {
    let clean = command.trim();
    if clean.is_empty() {
        return Ok(());
    }
    {
        let mgr = app.state::<ServerManagerState>();
        let mut guard = mgr.0.lock().unwrap();
        let handle = guard
            .get_mut(server_id)
            .ok_or_else(|| LauncherError::Message("Сервер не запущен".to_string()))?;
        if let Some(stdin) = handle.stdin.as_mut() {
            writeln!(stdin, "{clean}")?;
            stdin.flush()?;
        }
    }
    emit_server_log(app, server_id, &format!("> {clean}"));
    Ok(())
}

pub fn stop_server(app: &AppHandle, server_id: &str, force: bool) -> AppResult<()> {
    let mgr = app.state::<ServerManagerState>();
    let mut guard = mgr.0.lock().unwrap();
    let handle = guard
        .get_mut(server_id)
        .ok_or_else(|| LauncherError::Message("Сервер не запущен".to_string()))?;

    handle.manual_stop = true;
    if force {
        if let Some(child) = handle.child.lock().unwrap().as_mut() {
            let _ = child.kill();
        }
    } else if let Some(stdin) = handle.stdin.as_mut() {
        writeln!(stdin, "stop")?;
        stdin.flush()?;
    }
    Ok(())
}

pub fn get_server_logs(app: &AppHandle, server_id: &str) -> AppResult<Vec<String>> {
    let mgr = app.state::<ServerManagerState>();
    let guard = mgr.0.lock().unwrap();
    if let Some(h) = guard.get(server_id) {
        return Ok(h.logs.clone());
    }
    Ok(Vec::new())
}

pub fn get_server_metrics(app: &AppHandle, server_id: &str) -> AppResult<ServerMetrics> {
    let srv = get_server(server_id)?;
    let disk_used_mb = dir_size_bytes(&srv.path) / (1024 * 1024);

    let (running, pid, started_at, online_players) = {
        let mgr = app.state::<ServerManagerState>();
        let guard = mgr.0.lock().unwrap();
        if let Some(h) = guard.get(server_id) {
            (true, Some(h.pid), h.started_at, h.online_players.clone())
        } else {
            (false, None, 0, Vec::new())
        }
    };

    if let Some(p) = pid {
        let mut sys = System::new();
        let sys_pid = Pid::from_u32(p);
        sys.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[sys_pid]),
            true,
            ProcessRefreshKind::everything(),
        );
        std::thread::sleep(std::time::Duration::from_millis(120));
        sys.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[sys_pid]),
            true,
            ProcessRefreshKind::everything(),
        );
        let total_cores = sys.cpus().len().max(1) as f32;
        let (cpu_percent, ram_used_mb) = sys
            .process(sys_pid)
            .map(|proc| {
                (
                    (proc.cpu_usage() / total_cores).clamp(0.0, 100.0),
                    proc.memory() / (1024 * 1024),
                )
            })
            .unwrap_or((0.0, 0));

        {
            let mgr = app.state::<ServerManagerState>();
            if let Ok(mut guard) = mgr.0.lock() {
                if let Some(h) = guard.get_mut(server_id) {
                    if let Some(res) = h.ram_reservation.as_mut() {
                        let target_res = srv.memory_mb.saturating_sub(ram_used_mb as u32);
                        res.set_mb(target_res);
                    }
                }
            };
        }

        let uptime_sec = (Utc::now().timestamp() - started_at).max(0) as u64;
        return Ok(ServerMetrics {
            running,
            pid,
            cpu_percent,
            ram_used_mb,
            disk_used_mb,
            uptime_sec,
            online_players,
        });
    }

    Ok(ServerMetrics {
        running: false,
        pid: None,
        cpu_percent: 0.0,
        ram_used_mb: 0,
        disk_used_mb,
        uptime_sec: 0,
        online_players: Vec::new(),
    })
}

fn server_datapacks_dir(srv: &ServerConfig) -> PathBuf {
    let level = ServerProperties::from_file(&srv.path.join("server.properties"))
        .map(|p| p.level_name)
        .unwrap_or_else(|_| "world".to_string());
    let clean = if level.trim().is_empty() {
        "world".to_string()
    } else {
        level
    };
    srv.path.join(clean).join("datapacks")
}

pub async fn search_server_content(
    server_id: &str,
    query: &str,
    offset: u32,
    content_kind: Option<String>,
) -> AppResult<ModrinthSearchResult> {
    let srv = get_server(server_id)?;
    if content_kind.as_deref() == Some("datapack") {
        let facets_json = format!(
            r#"[["project_type:datapack"],["versions:{}"]]"#,
            srv.mc_version
        );
        let resp = http_client()
            .get("https://api.modrinth.com/v2/search")
            .query(&[
                ("query", query),
                ("facets", facets_json.as_str()),
                ("limit", "20"),
                ("offset", &offset.to_string()),
            ])
            .send()
            .await?;
        return Ok(resp.json().await?);
    }
    match srv.core {
        ServerCore::Paper | ServerCore::Purpur | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => {
            let mut facets = vec![
                r#"["project_type:plugin"]"#.to_string(),
                format!(r#"["versions:{}"]"#, srv.mc_version),
            ];
            let cat = if srv.core == ServerCore::Purpur {
                "purpur"
            } else {
                "paper"
            };
            facets.push(format!(r#"["categories:{cat}","categories:spigot"]"#));
            let facets_json = format!("[{}]", facets.join(","));
            let resp = http_client()
                .get("https://api.modrinth.com/v2/search")
                .query(&[
                    ("query", query),
                    ("facets", facets_json.as_str()),
                    ("limit", "20"),
                    ("offset", &offset.to_string()),
                ])
                .send()
                .await?;
            Ok(resp.json().await?)
        }
        ServerCore::Fabric => {
            search_modrinth(query, "mod", &srv.mc_version, &ModLoader::Fabric, offset).await
        }
        ServerCore::Quilt => {
            search_modrinth(query, "mod", &srv.mc_version, &ModLoader::Quilt, offset).await
        }
        ServerCore::Forge => {
            search_modrinth(query, "mod", &srv.mc_version, &ModLoader::Forge, offset).await
        }
        ServerCore::NeoForge => {
            search_modrinth(query, "mod", &srv.mc_version, &ModLoader::NeoForge, offset).await
        }
        ServerCore::Vanilla => Ok(ModrinthSearchResult {
            hits: Vec::new(),
            total_hits: 0,
        }),
    }
}

#[derive(Debug, Deserialize)]
struct ModrinthVer {
    version_type: String,
    files: Vec<ModrinthFileItem>,
}

#[derive(Debug, Deserialize)]
struct ModrinthFileItem {
    url: String,
    filename: String,
    primary: bool,
}

pub async fn install_server_content(
    server_id: &str,
    project_id: &str,
    content_kind: Option<String>,
) -> AppResult<String> {
    if !is_safe_segment(project_id) {
        return Err(LauncherError::Message("Некорректный ID".to_string()));
    }
    let srv = get_server(server_id)?;
    let is_datapack = content_kind.as_deref() == Some("datapack");
    let (target_dir, loader_filter) = if is_datapack {
        (server_datapacks_dir(&srv), None)
    } else {
        match srv.core {
            ServerCore::Paper | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => {
                (srv.path.join("plugins"), Some(r#"["paper","spigot","bukkit"]"#))
            }
            ServerCore::Purpur => (srv.path.join("plugins"), Some(r#"["purpur","paper","spigot"]"#)),
            ServerCore::Fabric => (srv.path.join("mods"), Some(r#"["fabric"]"#)),
            ServerCore::Quilt => (srv.path.join("mods"), Some(r#"["quilt","fabric"]"#)),
            ServerCore::Forge => (srv.path.join("mods"), Some(r#"["forge"]"#)),
            ServerCore::NeoForge => (srv.path.join("mods"), Some(r#"["neoforge"]"#)),
            ServerCore::Vanilla => {
                return Err(LauncherError::Message(
                    "Vanilla-сервер не поддерживает моды и плагины".to_string(),
                ))
            }
        }
    };
    fs::create_dir_all(&target_dir)?;

    let mut params = vec![("game_versions", format!(r#"["{}"]"#, srv.mc_version))];
    if let Some(lf) = loader_filter {
        params.push(("loaders", lf.to_string()));
    }

    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version");
    let versions: Vec<ModrinthVer> = http_client().get(url).query(&params).send().await?.json().await?;
    let chosen = versions
        .iter()
        .find(|v| v.version_type == "release")
        .or_else(|| versions.first())
        .ok_or_else(|| LauncherError::Message("Нет совместимой версии".to_string()))?;

    let file = chosen
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| chosen.files.first())
        .ok_or_else(|| LauncherError::Message("Файл не найден".to_string()))?;

    if !is_safe_segment(&file.filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let dest = target_dir.join(&file.filename);
    download_file(&http_client(), &file.url, &dest, None).await?;
    Ok(file.filename.clone())
}

pub fn list_server_content(
    server_id: &str,
    content_kind: Option<String>,
) -> AppResult<Vec<ServerContentFile>> {
    let srv = get_server(server_id)?;
    let dir = if content_kind.as_deref() == Some("datapack") {
        server_datapacks_dir(&srv)
    } else {
        let folder = match srv.core {
            ServerCore::Paper | ServerCore::Purpur | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => "plugins",
            _ => "mods",
        };
        srv.path.join(folder)
    };
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.path().is_file() {
            items.push(ServerContentFile {
                filename: entry.file_name().to_string_lossy().to_string(),
                size_bytes: entry.metadata().map(|m| m.len()).unwrap_or(0),
            });
        }
    }
    items.sort_by(|a, b| a.filename.to_lowercase().cmp(&b.filename.to_lowercase()));
    Ok(items)
}

pub fn remove_server_content(
    server_id: &str,
    filename: &str,
    content_kind: Option<String>,
) -> AppResult<()> {
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let srv = get_server(server_id)?;
    let p = if content_kind.as_deref() == Some("datapack") {
        server_datapacks_dir(&srv).join(filename)
    } else {
        let folder = match srv.core {
            ServerCore::Paper | ServerCore::Purpur | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => "plugins",
            _ => "mods",
        };
        srv.path.join(folder).join(filename)
    };
    if p.exists() {
        fs::remove_file(p)?;
    }
    Ok(())
}

pub async fn update_server_content(server_id: &str) -> AppResult<u32> {
    let srv = get_server(server_id)?;
    let (dir, loaders): (PathBuf, Vec<&str>) = match srv.core {
        ServerCore::Paper | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => {
            (srv.path.join("plugins"), vec!["paper", "spigot", "bukkit"])
        }
        ServerCore::Purpur => (srv.path.join("plugins"), vec!["purpur", "paper", "spigot"]),
        ServerCore::Fabric => (srv.path.join("mods"), vec!["fabric"]),
        ServerCore::Quilt => (srv.path.join("mods"), vec!["quilt", "fabric"]),
        ServerCore::Forge => (srv.path.join("mods"), vec!["forge"]),
        ServerCore::NeoForge => (srv.path.join("mods"), vec!["neoforge"]),
        ServerCore::Vanilla => return Ok(0),
    };
    crate::modrinth::update_modrinth_folder(&dir, &srv.mc_version, &loaders).await
}

pub fn copy_local_file_to_server_content(
    server_id: &str,
    content_kind: Option<String>,
    src_path: &str,
) -> AppResult<String> {
    let srv = get_server(server_id)?;
    let src = Path::new(src_path);
    if !src.is_file() {
        return Err(LauncherError::Message("Файл не найден".to_string()));
    }
    let filename = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| LauncherError::Message("Некорректное имя файла".to_string()))?;
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let dir = if content_kind.as_deref() == Some("datapack") {
        server_datapacks_dir(&srv)
    } else {
        match srv.core {
            ServerCore::Paper | ServerCore::Purpur | ServerCore::Folia | ServerCore::Leaf | ServerCore::Arclight | ServerCore::CatServer => srv.path.join("plugins"),
            ServerCore::Fabric | ServerCore::Quilt | ServerCore::Forge | ServerCore::NeoForge => srv.path.join("mods"),
            ServerCore::Vanilla => {
                return Err(LauncherError::Message(
                    "Vanilla-сервер не поддерживает моды и плагины".to_string(),
                ))
            }
        }
    };
    fs::create_dir_all(&dir)?;
    fs::copy(src, dir.join(filename))?;
    Ok(filename.to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFromServerResult {
    pub instance: crate::instances::Instance,
    pub copied_mods: u32,
}

pub fn create_instance_from_server(
    server_id: &str,
    custom_name: Option<String>,
) -> AppResult<CreateFromServerResult> {
    let srv = get_server(server_id)?;
    let (loader, loader_version, is_modded) = match srv.core {
        ServerCore::Fabric => (ModLoader::Fabric, srv.core_version.clone(), true),
        ServerCore::Quilt => (ModLoader::Quilt, srv.core_version.clone(), true),
        ServerCore::Forge => (ModLoader::Forge, srv.core_version.clone(), true),
        ServerCore::NeoForge => (ModLoader::NeoForge, srv.core_version.clone(), true),
        ServerCore::Arclight => (ModLoader::Forge, None, true),
        ServerCore::CatServer => (ModLoader::Forge, None, true),
        ServerCore::Vanilla | ServerCore::Paper | ServerCore::Purpur | ServerCore::Folia | ServerCore::Leaf => {
            (ModLoader::Vanilla, None, false)
        }
    };
    let inst_name = custom_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{} (Client)", srv.name));

    let instance = crate::instances::create_instance(crate::instances::CreateInstanceRequest {
        name: inst_name,
        mc_version: srv.mc_version.clone(),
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
        cover: srv.cover.clone(),
    })?;

    let mut copied_mods: u32 = 0;
    if is_modded {
        let src_mods = srv.path.join("mods");
        if src_mods.is_dir() {
            let dst_mods = instance.path.join("mods");
            fs::create_dir_all(&dst_mods)?;
            for entry in fs::read_dir(&src_mods)? {
                let entry = entry?;
                let p = entry.path();
                if p.is_file() {
                    let fname = entry.file_name();
                    let lower = fname.to_string_lossy().to_ascii_lowercase();
                    if lower.ends_with(".jar") {
                        fs::copy(&p, dst_mods.join(&fname))?;
                        copied_mods += 1;
                    }
                }
            }
        }
    }

    Ok(CreateFromServerResult {
        instance,
        copied_mods,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionInfo {
    pub dimension: String,
    pub filename: String,
    pub size_mb: f64,
    pub center_x: i64,
    pub center_z: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerLagReport {
    pub region_files: Vec<RegionInfo>,
    pub total_world_mb: f64,
    pub overload_warnings: Vec<String>,
    pub last_tps: Option<String>,
    pub spark_present: bool,
    pub recommendations: Vec<String>,
}

fn scan_region_dir(dir: &Path, dimension: &str, out: &mut Vec<RegionInfo>) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("r.") || !name.ends_with(".mca") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let len = meta.len();
        total += len;
        let mut parts = name.trim_start_matches("r.").trim_end_matches(".mca").split('.');
        let rx: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
        let rz: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
        out.push(RegionInfo {
            dimension: dimension.to_string(),
            filename: name,
            size_mb: ((len as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0,
            center_x: rx * 512 + 256,
            center_z: rz * 512 + 256,
        });
    }
    total
}

pub fn inspect_server_lag(app: &AppHandle, server_id: &str) -> AppResult<ServerLagReport> {
    let srv = get_server(server_id)?;
    let en = crate::i18n::is_en();

    let props = get_server_properties(server_id).unwrap_or_default();
    let world_name = if props.level_name.trim().is_empty() {
        "world".to_string()
    } else {
        props.level_name.trim().to_string()
    };

    let mut regions = Vec::new();
    let mut total_bytes = 0u64;
    total_bytes += scan_region_dir(&srv.path.join(&world_name).join("region"), "Overworld", &mut regions);
    total_bytes += scan_region_dir(&srv.path.join(&world_name).join("DIM-1").join("region"), "Nether", &mut regions);
    total_bytes += scan_region_dir(&srv.path.join(&world_name).join("DIM1").join("region"), "End", &mut regions);
    total_bytes += scan_region_dir(&srv.path.join(format!("{world_name}_nether")).join("DIM-1").join("region"), "Nether", &mut regions);
    total_bytes += scan_region_dir(&srv.path.join(format!("{world_name}_the_end")).join("DIM1").join("region"), "End", &mut regions);

    regions.sort_by(|a, b| b.size_mb.partial_cmp(&a.size_mb).unwrap_or(std::cmp::Ordering::Equal));
    regions.truncate(12);

    let mut lines: Vec<String> = Vec::new();
    {
        let mgr = app.state::<ServerManagerState>();
        if let Ok(guard) = mgr.0.lock() {
            if let Some(h) = guard.get(server_id) {
                lines.extend(h.logs.iter().cloned());
            }
        };
    }
    if lines.len() < 100 {
        let log_file = srv.path.join("logs").join("latest.log");
        if let Ok(raw) = fs::read_to_string(&log_file) {
            for l in raw.lines().rev().take(400) {
                lines.push(l.to_string());
            }
        }
    }

    let mut overload_warnings = Vec::new();
    let mut last_tps: Option<String> = None;
    for l in &lines {
        let low = l.to_ascii_lowercase();
        if low.contains("can't keep up!") || low.contains("outofmemoryerror") || low.contains("gc pause") || low.contains("moving too quickly") {
            if overload_warnings.len() < 12 && !overload_warnings.contains(l) {
                overload_warnings.push(l.clone());
            }
        }
        if low.contains("tps from last") || low.contains("overall tps") {
            last_tps = Some(l.clone());
        }
    }

    let mut spark_present = false;
    for dir_name in ["plugins", "mods"] {
        let d = srv.path.join(dir_name);
        if let Ok(entries) = fs::read_dir(d) {
            for e in entries.flatten() {
                let n = e.file_name().to_string_lossy().to_ascii_lowercase();
                if n.contains("spark") && n.ends_with(".jar") {
                    spark_present = true;
                    break;
                }
            }
        }
    }

    let mut recommendations = Vec::new();
    if let Some(top) = regions.first() {
        if top.size_mb >= 12.0 {
            recommendations.push(if en {
                format!(
                    "Heaviest region {} ({} MB) near X:{} Z:{}. Inspect farms, redstone clocks, or mob buildup there.",
                    top.filename, top.size_mb, top.center_x, top.center_z
                )
            } else {
                format!(
                    "Самый тяжёлый регион {} ({} МБ) рядом с X:{} Z:{}. Проверьте фермы, редстоун-часы и скопления мобов.",
                    top.filename, top.size_mb, top.center_x, top.center_z
                )
            });
        }
    }
    if !overload_warnings.is_empty() {
        recommendations.push(if en {
            "Server overload warnings found in logs. Lower view-distance/simulation-distance in server.properties or switch JVM preset to Aikar's Flags.".to_string()
        } else {
            "В логах найдены предупреждения о перегрузке. Уменьшите view-distance / simulation-distance в server.properties или включите пресет JVM Aikar's Flags.".to_string()
        });
    }
    if !spark_present {
        recommendations.push(if en {
            "Install the Spark plugin/mod from the Core & Plugins tab for live tick profiling.".to_string()
        } else {
            "Установите плагин/мод Spark во вкладке «Ядро и плагины» для детального профилирования тиков.".to_string()
        });
    }
    if recommendations.is_empty() {
        recommendations.push(if en {
            "No obvious lag sources found in logs or region sizes.".to_string()
        } else {
            "Явных источников лагов в логах и размерах регионов не обнаружено.".to_string()
        });
    }

    Ok(ServerLagReport {
        region_files: regions,
        total_world_mb: ((total_bytes as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0,
        overload_warnings,
        last_tps,
        spark_present,
        recommendations,
    })
}

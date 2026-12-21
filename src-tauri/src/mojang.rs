use futures_util::StreamExt;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::net::SocketAddr;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;

use crate::config::{assets_dir, libraries_dir, versions_dir};
use crate::error::{AppResult, LauncherError};
use crate::instances::ModLoader;

const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String,
    pub url: String,
    pub release_time: String,
}

#[derive(Debug, Deserialize)]
struct ManifestResponse {
    versions: Vec<McVersionEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionEntry {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProgressEvent {
    pub stage: String,
    pub current: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionMeta {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: Option<String>,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
    pub libraries: Vec<LibraryEntry>,
    pub downloads: Option<VersionDownloads>,
    #[serde(rename = "assetIndex")]
    pub asset_index: Option<AssetIndexInfo>,
    pub arguments: Option<ArgumentsBlock>,
    #[serde(rename = "minecraftArguments")]
    pub minecraft_arguments: Option<String>,
    #[serde(rename = "javaVersion")]
    pub java_version: Option<JavaVersionReq>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct JavaVersionReq {
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionDownloads {
    pub client: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AssetIndexInfo {
    pub id: String,
    pub sha1: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DownloadArtifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryEntry {
    pub name: String,
    pub downloads: Option<LibraryDownloads>,
    pub url: Option<String>,
    pub rules: Option<Vec<OsRule>>,
    pub natives: Option<std::collections::HashMap<String, String>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryDownloads {
    pub artifact: Option<DownloadArtifact>,
    pub classifiers: Option<std::collections::HashMap<String, DownloadArtifact>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OsRule {
    pub action: String,
    pub os: Option<OsCondition>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OsCondition {
    pub name: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ArgumentsBlock {
    pub game: Option<Vec<serde_json::Value>>,
    pub jvm: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
struct AssetIndexFile {
    objects: std::collections::HashMap<String, AssetObject>,
}

#[derive(Debug, Deserialize)]
struct AssetObject {
    hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadLogEvent {
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct ForgePromotions {
    promos: std::collections::HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderResponse {
    loader: FabricLoaderInfo,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderInfo {
    version: String,
    stable: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct NeoForgeVersionsResponse {
    versions: Vec<String>,
}

static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static MC_VERSIONS_CACHE: OnceLock<Mutex<Option<Vec<McVersionEntry>>>> = OnceLock::new();
static FORGE_PROMOS_CACHE: OnceLock<Mutex<Option<HashMap<String, String>>>> = OnceLock::new();
static NEOFORGE_RELEASES_CACHE: OnceLock<Mutex<Option<Vec<String>>>> = OnceLock::new();
static LOADER_CACHE: OnceLock<Mutex<HashMap<String, Vec<LoaderVersionEntry>>>> = OnceLock::new();

struct Ipv4DnsResolver;

impl Resolve for Ipv4DnsResolver {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let host = name.as_str().to_string();
            let addrs = tokio::net::lookup_host((host.as_str(), 0)).await?;
            let v4: Vec<SocketAddr> = addrs.filter(|a| a.is_ipv4()).collect();
            let iter: Addrs = Box::new(v4.into_iter());
            Ok(iter)
        })
    }
}

pub fn http_client() -> reqwest::Client {
    HTTP_CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent("CubeX-Launcher/0.1.0")
                .dns_resolver(Arc::new(Ipv4DnsResolver))
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(180))
                .pool_max_idle_per_host(64)
                .build()
                .unwrap_or_default()
        })
        .clone()
}

pub async fn preload_all_caches() {
    let mc_list = fetch_mc_versions().await.unwrap_or_default();
    let _ = fetch_forge_promos().await;
    let _ = fetch_neoforge_releases().await;

    let top_releases: Vec<String> = mc_list
        .into_iter()
        .filter(|v| v.version_type == "release")
        .take(5)
        .map(|v| v.id)
        .collect();

    for mc in top_releases {
        let _ = fetch_loader_versions(&ModLoader::Fabric, &mc).await;
        let _ = fetch_loader_versions(&ModLoader::Quilt, &mc).await;
    }
}

async fn fetch_forge_promos() -> AppResult<HashMap<String, String>> {
    let cache = FORGE_PROMOS_CACHE.get_or_init(|| Mutex::new(None));
    if let Some(cached) = cache.lock().unwrap().clone() {
        return Ok(cached);
    }
    let promos_url =
        "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
    let promos: ForgePromotions = http_client().get(promos_url).send().await?.json().await?;
    *cache.lock().unwrap() = Some(promos.promos.clone());
    Ok(promos.promos)
}

async fn fetch_neoforge_releases() -> AppResult<Vec<String>> {
    let cache = NEOFORGE_RELEASES_CACHE.get_or_init(|| Mutex::new(None));
    if let Some(cached) = cache.lock().unwrap().clone() {
        return Ok(cached);
    }
    let url = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";
    let resp: NeoForgeVersionsResponse = http_client().get(url).send().await?.json().await?;
    *cache.lock().unwrap() = Some(resp.versions.clone());
    Ok(resp.versions)
}

pub async fn fetch_mc_versions() -> AppResult<Vec<McVersionEntry>> {
    let cache = MC_VERSIONS_CACHE.get_or_init(|| Mutex::new(None));
    if let Some(cached) = cache.lock().unwrap().clone() {
        return Ok(cached);
    }
    let resp: ManifestResponse = http_client().get(MANIFEST_URL).send().await?.json().await?;
    *cache.lock().unwrap() = Some(resp.versions.clone());
    Ok(resp.versions)
}

pub async fn fetch_supported_mc_for_loader(loader: &ModLoader) -> AppResult<Vec<String>> {
    if *loader == ModLoader::Vanilla {
        return Ok(Vec::new());
    }
    static SUPPORTED_CACHE: OnceLock<Mutex<HashMap<String, Vec<String>>>> = OnceLock::new();
    let cache = SUPPORTED_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let key = format!("{loader:?}");
    if let Some(list) = cache.lock().unwrap().get(&key).cloned() {
        return Ok(list);
    }

    let mut set = std::collections::HashSet::new();
    match loader {
        ModLoader::Vanilla => {}
        ModLoader::Fabric => {
            #[derive(Deserialize)]
            struct GameVer {
                version: String,
            }
            if let Ok(resp) = http_client()
                .get("https://meta.fabricmc.net/v2/versions/game")
                .timeout(std::time::Duration::from_secs(10))
                .send()
                .await
            {
                if let Ok(items) = resp.json::<Vec<GameVer>>().await {
                    for it in items {
                        set.insert(it.version);
                    }
                }
            }
        }
        ModLoader::Quilt => {
            #[derive(Deserialize)]
            struct GameVer {
                version: String,
            }
            if let Ok(resp) = http_client()
                .get("https://meta.quiltmc.org/v3/versions/game")
                .timeout(std::time::Duration::from_secs(10))
                .send()
                .await
            {
                if let Ok(items) = resp.json::<Vec<GameVer>>().await {
                    for it in items {
                        set.insert(it.version);
                    }
                }
            }
        }
        ModLoader::Forge => {
            if let Ok(promos) = fetch_forge_promos().await {
                for k in promos.keys() {
                    if let Some((mc, _)) = k.split_once('-') {
                        set.insert(mc.to_string());
                    }
                }
            }
        }
        ModLoader::NeoForge => {
            if let Ok(releases) = fetch_neoforge_releases().await {
                for r in releases {
                    let parts: Vec<&str> = r.split('.').collect();
                    if parts.len() >= 2 {
                        let major = parts[0];
                        let minor = parts[1];
                        if major.chars().all(|c| c.is_ascii_digit())
                            && minor.chars().all(|c| c.is_ascii_digit())
                        {
                            let maj_n: u32 = major.parse().unwrap_or(0);
                            if maj_n >= 20 && maj_n < 26 {
                                if minor == "0" {
                                    set.insert(format!("1.{maj_n}"));
                                } else {
                                    set.insert(format!("1.{maj_n}.{minor}"));
                                }
                            } else if maj_n >= 26 {
                                set.insert(format!("{maj_n}.{minor}"));
                            }
                        }
                    }
                }
            }
        }
    }

    let list: Vec<String> = set.into_iter().collect();
    if !list.is_empty() {
        cache.lock().unwrap().insert(key, list.clone());
    }
    Ok(list)
}

pub async fn fetch_loader_versions(
    loader: &ModLoader,
    mc_version: &str,
) -> AppResult<Vec<LoaderVersionEntry>> {
    if *loader == ModLoader::Vanilla {
        return Ok(Vec::new());
    }

    let cache_key = format!("{loader:?}:{mc_version}");
    let cache = LOADER_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(cached) = cache.lock().unwrap().get(&cache_key).cloned() {
        return Ok(cached);
    }

    let client = http_client();
    let result_res: AppResult<Vec<LoaderVersionEntry>> = match loader {
        ModLoader::Vanilla => Ok(Vec::new()),
        ModLoader::Fabric => {
            let url = format!("https://meta.fabricmc.net/v2/versions/loader/{mc_version}");
            let items: Vec<FabricLoaderResponse> = client.get(url).send().await?.json().await?;
            let mut found_rec = false;
            Ok(items
                .into_iter()
                .map(|i| {
                    let is_rec = !found_rec && i.loader.stable.unwrap_or(false);
                    if is_rec {
                        found_rec = true;
                    }
                    LoaderVersionEntry {
                        version: i.loader.version,
                        stable: is_rec,
                    }
                })
                .collect())
        }
        ModLoader::Quilt => {
            let url = format!("https://meta.quiltmc.org/v3/versions/loader/{mc_version}");
            let items: Vec<FabricLoaderResponse> = client.get(url).send().await?.json().await?;
            let mut found_rec = false;
            let mut list: Vec<LoaderVersionEntry> = items
                .into_iter()
                .map(|i| {
                    let vl = i.loader.version.to_ascii_lowercase();
                    let is_stable = !vl.contains("beta")
                        && !vl.contains("alpha")
                        && !vl.contains("rc")
                        && !vl.contains("pre")
                        && !vl.contains("snapshot");
                    let is_rec = !found_rec && is_stable;
                    if is_rec {
                        found_rec = true;
                    }
                    LoaderVersionEntry {
                        version: i.loader.version,
                        stable: is_rec,
                    }
                })
                .collect();
            if !found_rec {
                if let Some(first) = list.first_mut() {
                    first.stable = true;
                }
            }
            Ok(list)
        }
        ModLoader::NeoForge => {
            let releases = fetch_neoforge_releases().await?;
            let prefix = mc_version.strip_prefix("1.").unwrap_or(mc_version);
            let dot_prefix = format!("{prefix}.");
            let mut list: Vec<LoaderVersionEntry> = releases
                .into_iter()
                .filter(|v| v.starts_with(&dot_prefix))
                .map(|v| {
                    let vl = v.to_ascii_lowercase();
                    LoaderVersionEntry {
                        stable: !vl.contains("beta")
                            && !vl.contains("alpha")
                            && !vl.contains("rc")
                            && !vl.contains("pre")
                            && !vl.contains("snapshot"),
                        version: v,
                    }
                })
                .collect();
            list.reverse();
            list.sort_by(|a, b| b.stable.cmp(&a.stable));
            let mut marked = false;
            for item in &mut list {
                if item.stable && !marked {
                    marked = true;
                } else {
                    item.stable = false;
                }
            }
            if !marked {
                if let Some(first) = list.first_mut() {
                    first.stable = true;
                }
            }
            Ok(list)
        }
        ModLoader::Forge => {
            let promos = fetch_forge_promos().await?;
            let recommended = promos.get(&format!("{mc_version}-recommended")).cloned();
            let latest = promos.get(&format!("{mc_version}-latest")).cloned();

            let mut list = Vec::new();
            if let Some(rec) = &recommended {
                list.push(LoaderVersionEntry {
                    version: rec.clone(),
                    stable: true,
                });
            }
            if let Some(lat) = &latest {
                if recommended.as_ref() != Some(lat) {
                    list.push(LoaderVersionEntry {
                        version: lat.clone(),
                        stable: recommended.is_none(),
                    });
                }
            }
            Ok(list)
        }
    };
    let result = result_res?;

    cache.lock().unwrap().insert(cache_key, result.clone());
    Ok(result)
}

pub fn read_lossy_lines<R: std::io::Read, F: FnMut(&str)>(reader: R, mut on_line: F) {
    let mut br = BufReader::new(reader);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match br.read_until(b'\n', &mut buf) {
            Ok(0) => break,
            Ok(_) => {
                while matches!(buf.last(), Some(b'\n' | b'\r')) {
                    buf.pop();
                }
                let line = String::from_utf8_lossy(&buf);
                on_line(&line);
            }
            Err(_) => break,
        }
    }
}

pub fn current_mojang_os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

pub fn rule_allows_current_os(rules: &Option<Vec<OsRule>>) -> bool {
    let Some(rules) = rules else {
        return true;
    };
    let current = current_mojang_os();
    let mut allowed = false;
    for rule in rules {
        let matches = match &rule.os {
            None => true,
            Some(os) => os.name.as_deref() == Some(current),
        };
        if matches {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

pub fn is_safe_segment(s: &str) -> bool {
    !s.is_empty() && !s.contains("..") && !s.contains('/') && !s.contains('\\')
}

pub fn maven_coord_to_path(coord: &str) -> Option<String> {
    let parts: Vec<&str> = coord.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    if parts.iter().any(|p| p.contains("..") || p.contains('/')) {
        return None;
    }
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).map(|c| format!("-{c}")).unwrap_or_default();
    Some(format!(
        "{group}/{artifact}/{version}/{artifact}-{version}{classifier}.jar"
    ))
}

pub async fn download_file(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
) -> AppResult<()> {
    if let Ok(meta) = fs::metadata(dest) {
        if meta.len() > 0 {
            return Ok(());
        }
    }
    let _ = expected_sha1;

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut last_err: Option<LauncherError> = None;
    for attempt in 0..3 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(600 * attempt as u64)).await;
        }
        match client.get(url).send().await {
            Ok(resp) => {
                if !resp.status().is_success() {
                    last_err = Some(LauncherError::Message(format!(
                        "Ошибка загрузки ({}): {}",
                        resp.status(),
                        url
                    )));
                    continue;
                }
                let mut stream = resp.bytes_stream();
                let mut buf = Vec::new();
                let mut stream_err = None;
                while let Some(chunk) = stream.next().await {
                    match chunk {
                        Ok(data) => buf.extend_from_slice(&data),
                        Err(e) => {
                            stream_err = Some(LauncherError::from(e));
                            break;
                        }
                    }
                }
                if let Some(e) = stream_err {
                    last_err = Some(e);
                    continue;
                }
                fs::write(dest, &buf)?;
                return Ok(());
            }
            Err(e) => {
                last_err = Some(LauncherError::from(e));
            }
        }
    }

    Err(last_err.unwrap_or_else(|| LauncherError::Message(format!("Ошибка загрузки: {url}"))))
}

fn emit_progress(app: &AppHandle, stage: &str, current: usize, total: usize) {
    let _ = app.emit(
        "launch-progress",
        LaunchProgressEvent {
            stage: crate::i18n::localize(stage),
            current,
            total,
        },
    );
}

pub async fn ensure_vanilla_meta(mc_version: &str) -> AppResult<VersionMeta> {
    if !is_safe_segment(mc_version) {
        return Err(LauncherError::Message("Некорректная версия Minecraft".to_string()));
    }
    let ver_dir = versions_dir().join(mc_version);
    let json_path = ver_dir.join(format!("{mc_version}.json"));

    if json_path.exists() {
        let raw = fs::read_to_string(&json_path)?;
        if let Ok(meta) = serde_json::from_str::<VersionMeta>(&raw) {
            return Ok(meta);
        }
    }

    let manifest = fetch_mc_versions().await?;
    let entry = manifest
        .into_iter()
        .find(|v| v.id == mc_version)
        .ok_or_else(|| LauncherError::Message(format!("Версия {mc_version} не найдена")))?;

    let client = http_client();
    let raw = client.get(&entry.url).send().await?.text().await?;
    fs::create_dir_all(&ver_dir)?;
    fs::write(&json_path, &raw)?;
    let meta: VersionMeta = serde_json::from_str(&raw)?;
    Ok(meta)
}

pub async fn ensure_loader_meta(
    app: Option<&AppHandle>,
    mc_version: &str,
    loader: &ModLoader,
    loader_version: Option<&str>,
) -> AppResult<Option<VersionMeta>> {
    if !is_safe_segment(mc_version) {
        return Err(LauncherError::Message("Некорректная версия Minecraft".to_string()));
    }
    if let Some(lv) = loader_version {
        if !is_safe_segment(lv) {
            return Err(LauncherError::Message("Некорректная версия загрузчика".to_string()));
        }
    }
    let client = http_client();
    match loader {
        ModLoader::Vanilla => Ok(None),
        ModLoader::Fabric | ModLoader::Quilt => {
            let lv = loader_version
                .ok_or_else(|| LauncherError::Message("Не выбрана версия загрузчика".to_string()))?;
            let prefix = if *loader == ModLoader::Fabric {
                "fabric-loader"
            } else {
                "quilt-loader"
            };
            let id = format!("{prefix}-{lv}-{mc_version}");
            let ver_dir = versions_dir().join(&id);
            let json_path = ver_dir.join(format!("{id}.json"));

            if json_path.exists() {
                let raw = fs::read_to_string(&json_path)?;
                if let Ok(meta) = serde_json::from_str::<VersionMeta>(&raw) {
                    return Ok(Some(meta));
                }
            }

            let url = if *loader == ModLoader::Fabric {
                format!("https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{lv}/profile/json")
            } else {
                format!("https://meta.quiltmc.org/v3/versions/loader/{mc_version}/{lv}/profile/json")
            };

            let raw = client.get(url).send().await?.text().await?;
            fs::create_dir_all(&ver_dir)?;
            fs::write(&json_path, &raw)?;
            let meta: VersionMeta = serde_json::from_str(&raw)?;
            Ok(Some(meta))
        }
        ModLoader::Forge | ModLoader::NeoForge => {
            let lv = loader_version
                .ok_or_else(|| LauncherError::Message("Не выбрана версия загрузчика".to_string()))?;
            let id = if *loader == ModLoader::Forge {
                format!("{mc_version}-forge-{lv}")
            } else {
                format!("neoforge-{lv}")
            };
            let json_path = versions_dir().join(&id).join(format!("{id}.json"));
            if json_path.exists() {
                let raw = fs::read_to_string(&json_path)?;
                let meta: VersionMeta = serde_json::from_str(&raw)?;
                return Ok(Some(meta));
            }

            let vanilla = ensure_vanilla_meta(mc_version).await?;
            if let Some(dl) = vanilla.downloads.as_ref().and_then(|d| d.client.as_ref()) {
                let jar_path = versions_dir()
                    .join(&vanilla.id)
                    .join(format!("{}.jar", vanilla.id));
                download_file(&client, &dl.url, &jar_path, dl.sha1.as_deref()).await?;
            }

            let data_dir = crate::config::default_data_dir();
            let profiles_json = data_dir.join("launcher_profiles.json");
            if !profiles_json.exists() {
                fs::create_dir_all(&data_dir)?;
                fs::write(&profiles_json, r#"{"profiles":{}}"#)?;
            }

            let installer_url = if *loader == ModLoader::Forge {
                format!(
                    "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc_version}-{lv}/forge-{mc_version}-{lv}-installer.jar"
                )
            } else {
                format!(
                    "https://maven.neoforged.net/releases/net/neoforged/neoforge/{lv}/neoforge-{lv}-installer.jar"
                )
            };

            if let Some(a) = app {
                emit_log(a, &format!("Скачивание установщика {id}..."));
                emit_progress(a, "Установка загрузчика", 0, 2);
            }

            let installer_path = data_dir.join("cache").join(format!("{id}-installer.jar"));
            download_file(&client, &installer_url, &installer_path, None).await?;

            if let Some(a) = app {
                emit_log(a, "Запуск установщика загрузчика...");
                emit_progress(a, "Установка загрузчика", 1, 2);
            }

            let req_java = vanilla
                .java_version
                .as_ref()
                .map(|j| j.major_version)
                .unwrap_or(17)
                .max(17);
            let (java_bin, _) = crate::launch::pick_or_install_java(None, None, req_java).await?;

            let mut cmd = Command::new(&java_bin);
            cmd.arg("-jar")
                .arg(&installer_path)
                .arg("--installClient")
                .arg(&data_dir)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }

            let app_clone = app.cloned();
            let status = tokio::task::spawn_blocking(move || -> AppResult<std::process::ExitStatus> {
                let mut child = cmd.spawn()?;
                let stdout = child.stdout.take();
                let stderr = child.stderr.take();

                let a1 = app_clone.clone();
                let t1 = stdout.map(|out| {
                    std::thread::spawn(move || {
                        read_lossy_lines(out, |line| {
                            if let Some(ref a) = a1 {
                                emit_log(a, line);
                            }
                        });
                    })
                });

                let a2 = app_clone.clone();
                let t2 = stderr.map(|err| {
                    std::thread::spawn(move || {
                        read_lossy_lines(err, |line| {
                            if let Some(ref a) = a2 {
                                emit_log(a, line);
                            }
                        });
                    })
                });

                let st = child.wait()?;
                if let Some(h) = t1 {
                    let _ = h.join();
                }
                if let Some(h) = t2 {
                    let _ = h.join();
                }
                Ok(st)
            })
            .await
            .map_err(|e| LauncherError::Message(e.to_string()))??;

            let _ = fs::remove_file(&installer_path);

            if !status.success() {
                return Err(LauncherError::Message(
                    "Установщик загрузчика завершился с ошибкой".to_string(),
                ));
            }

            if let Some(a) = app {
                emit_progress(a, "Установка загрузчика", 2, 2);
                emit_log(a, "Загрузчик установлен.");
            }

            if json_path.exists() {
                let raw = fs::read_to_string(&json_path)?;
                let meta: VersionMeta = serde_json::from_str(&raw)?;
                return Ok(Some(meta));
            }

            Err(LauncherError::Message(format!(
                "Не найден профиль {id} после установки"
            )))
        }
    }
}

pub fn emit_log(app: &AppHandle, msg: &str) {
    let _ = app.emit(
        "download-log",
        DownloadLogEvent {
            message: crate::i18n::localize(msg),
        },
    );
}

pub async fn download_version_resources(
    app: &AppHandle,
    vanilla: &VersionMeta,
    extra: Option<&VersionMeta>,
    cancel_flag: Option<Arc<AtomicBool>>,
) -> AppResult<Vec<PathBuf>> {
    let is_cancelled = || {
        cancel_flag
            .as_ref()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };
    let client = Arc::new(http_client());

    emit_log(app, &format!("Проверка клиента Minecraft {}...", vanilla.id));
    emit_progress(app, "Загрузка клиента", 0, 1);
    if let Some(dl) = vanilla.downloads.as_ref().and_then(|d| d.client.as_ref()) {
        let jar_path = versions_dir()
            .join(&vanilla.id)
            .join(format!("{}.jar", vanilla.id));
        download_file(&client, &dl.url, &jar_path, dl.sha1.as_deref()).await?;
    }
    emit_progress(app, "Загрузка клиента", 1, 1);
    emit_log(app, "Клиент загружен.");

    let mut lib_tasks: Vec<(String, PathBuf, Option<String>)> = Vec::new();
    let mut native_jars: Vec<PathBuf> = Vec::new();

    let mut all_libs = vanilla.libraries.clone();
    if let Some(ext) = extra {
        all_libs.extend(ext.libraries.clone());
    }

    for lib in &all_libs {
        if !rule_allows_current_os(&lib.rules) {
            continue;
        }

        if let Some(downloads) = &lib.downloads {
            if let Some(art) = &downloads.artifact {
                if !art.url.trim().is_empty() {
                    let rel = art
                        .path
                        .clone()
                        .or_else(|| maven_coord_to_path(&lib.name));
                    if let Some(rel_path) = rel {
                        lib_tasks.push((
                            art.url.clone(),
                            libraries_dir().join(rel_path),
                            art.sha1.clone(),
                        ));
                    }
                }
            }
            if let (Some(natives), Some(classifiers)) = (&lib.natives, &downloads.classifiers) {
                if let Some(key) = natives.get(current_mojang_os()) {
                    let resolved_key = key.replace("${arch}", "64");
                    if let Some(native_art) = classifiers.get(&resolved_key) {
                        if let Some(rel) = &native_art.path {
                            let dest = libraries_dir().join(rel);
                            native_jars.push(dest.clone());
                            lib_tasks.push((
                                native_art.url.clone(),
                                dest,
                                native_art.sha1.clone(),
                            ));
                        }
                    }
                }
            }
        } else if let Some(rel) = maven_coord_to_path(&lib.name) {
            let base = lib
                .url
                .as_deref()
                .unwrap_or("https://libraries.minecraft.net/");
            let base_trimmed = base.trim_end_matches('/');
            let url = format!("{base_trimmed}/{rel}");
            lib_tasks.push((url, libraries_dir().join(rel), None));
        }
    }

    let pending_libs: Vec<_> = lib_tasks
        .into_iter()
        .filter(|(_, dest, _)| {
            !fs::metadata(dest).map(|m| m.len() > 0).unwrap_or(false)
        })
        .collect();

    let total_libs = pending_libs.len();
    if total_libs > 0 {
        emit_log(app, &format!("Загрузка библиотек ({total_libs})..."));
        emit_progress(app, "Загрузка библиотек", 0, total_libs);

        let sem = Arc::new(Semaphore::new(8));
        let mut handles = Vec::with_capacity(total_libs);
        for (url, dest, sha1) in pending_libs {
            let c = Arc::clone(&client);
            let s = Arc::clone(&sem);
            handles.push(tokio::spawn(async move {
                let _permit = s.acquire().await;
                download_file(&c, &url, &dest, sha1.as_deref()).await
            }));
        }

        for (idx, h) in handles.into_iter().enumerate() {
            if is_cancelled() {
                return Err(LauncherError::Message("Загрузка отменена".to_string()));
            }
            h.await
                .map_err(|e| LauncherError::Message(e.to_string()))??;
            if idx % 5 == 0 || idx + 1 == total_libs {
                emit_progress(app, "Загрузка библиотек", idx + 1, total_libs);
            }
        }
    } else {
        emit_progress(app, "Загрузка библиотек", 1, 1);
    }

    if let Some(idx_info) = &vanilla.asset_index {
        let idx_path = assets_dir()
            .join("indexes")
            .join(format!("{}.json", idx_info.id));
        download_file(&client, &idx_info.url, &idx_path, Some(&idx_info.sha1)).await?;

        let raw = fs::read_to_string(&idx_path)?;
        let parsed: AssetIndexFile = serde_json::from_str(&raw)?;
        let pending_assets: Vec<_> = parsed
            .objects
            .into_values()
            .filter_map(|obj| {
                let prefix = &obj.hash[..2];
                let dest = assets_dir().join("objects").join(prefix).join(&obj.hash);
                if fs::metadata(&dest).map(|m| m.len() > 0).unwrap_or(false) {
                    return None;
                }
                let url = format!("https://resources.download.minecraft.net/{prefix}/{}", obj.hash);
                Some((url, dest, obj.hash))
            })
            .collect();

        let total_assets = pending_assets.len();
        if total_assets > 0 {
            emit_log(app, &format!("Загрузка ресурсов ({total_assets})..."));
            emit_progress(app, "Загрузка ресурсов", 0, total_assets);

            let sem = Arc::new(Semaphore::new(8));
            let done_counter = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let mut asset_handles = Vec::with_capacity(total_assets);
            for (url, dest, sha) in pending_assets {
                let c = Arc::clone(&client);
                let s = Arc::clone(&sem);
                let app_c = app.clone();
                let dc = Arc::clone(&done_counter);
                asset_handles.push(tokio::spawn(async move {
                    let _permit = s.acquire().await;
                    let res = download_file(&c, &url, &dest, Some(&sha)).await;
                    let done = dc.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                    if done == 1 || done % 20 == 0 || done == total_assets {
                        emit_progress(&app_c, "Загрузка ресурсов", done, total_assets);
                    }
                    res
                }));
            }

            for h in asset_handles {
                if is_cancelled() {
                    return Err(LauncherError::Message("Загрузка отменена".to_string()));
                }
                h.await
                    .map_err(|e| LauncherError::Message(e.to_string()))??;
            }
            emit_progress(app, "Загрузка ресурсов", total_assets, total_assets);
        } else {
            emit_progress(app, "Загрузка ресурсов", 1, 1);
        }
    }

    Ok(native_jars)
}

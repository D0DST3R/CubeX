use serde::{Deserialize, Serialize};
use std::fs;

use crate::config::{covers_dir, default_data_dir, save_cover_from_bytes};
use crate::error::{AppResult, LauncherError};
use crate::instances::{get_instance, import_instance_mrpack, Instance, ModLoader};
use crate::mojang::{download_file, http_client, is_safe_segment};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthHit {
    #[serde(alias = "project_id")]
    pub project_id: String,
    pub title: String,
    pub description: String,
    #[serde(alias = "icon_url")]
    pub icon_url: Option<String>,
    pub author: String,
    pub downloads: u64,
    #[serde(alias = "project_type")]
    pub project_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthSearchResult {
    pub hits: Vec<ModrinthHit>,
    #[serde(alias = "total_hits")]
    pub total_hits: u64,
}

#[derive(Debug, Deserialize)]
struct ModrinthDep {
    project_id: Option<String>,
    dependency_type: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersion {
    version_type: String,
    files: Vec<ModrinthFile>,
    #[serde(default)]
    dependencies: Vec<ModrinthDep>,
}

#[derive(Debug, Deserialize)]
struct ModrinthFile {
    url: String,
    filename: String,
    primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFile {
    pub filename: String,
    pub size_bytes: u64,
    pub disabled: bool,
}

fn loader_slug(loader: &ModLoader) -> Option<&'static str> {
    match loader {
        ModLoader::Vanilla => None,
        ModLoader::Fabric => Some("fabric"),
        ModLoader::Forge => Some("forge"),
        ModLoader::NeoForge => Some("neoforge"),
        ModLoader::Quilt => Some("quilt"),
    }
}

fn resolve_content_type(project_type: &str) -> (&'static str, &'static str) {
    match project_type {
        "resourcepack" => ("resourcepack", "resourcepacks"),
        "shader" => ("shader", "shaderpacks"),
        "modpack" => ("modpack", "modpacks"),
        _ => ("mod", "mods"),
    }
}

pub async fn search_modrinth(
    query: &str,
    project_type: &str,
    mc_version: &str,
    loader: &ModLoader,
    offset: u32,
) -> AppResult<ModrinthSearchResult> {
    let (pt, _) = resolve_content_type(project_type);

    let mut facets = vec![format!(r#"["project_type:{pt}"]"#)];
    if !mc_version.trim().is_empty() {
        facets.push(format!(r#"["versions:{mc_version}"]"#));
    }
    if pt == "mod" {
        if let Some(slug) = loader_slug(loader) {
            facets.push(format!(r#"["categories:{slug}"]"#));
        }
    }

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

    if !resp.status().is_success() {
        let status = resp.status();
        return Err(LauncherError::Message(format!(
            "Ошибка поиска на Modrinth ({status})"
        )));
    }

    let parsed: ModrinthSearchResult = resp.json().await?;
    Ok(parsed)
}

pub async fn install_modrinth_project(
    instance_id: &str,
    project_id: &str,
    project_type: &str,
) -> AppResult<String> {
    if !is_safe_segment(project_id) {
        return Err(LauncherError::Message("Некорректный ID проекта".to_string()));
    }

    let inst = get_instance(instance_id)?;
    let (pt, folder) = resolve_content_type(project_type);

    let mut params: Vec<(&str, String)> = vec![(
        "game_versions",
        format!(r#"["{}"]"#, inst.mc_version),
    )];

    if pt == "mod" {
        if let Some(slug) = loader_slug(&inst.loader) {
            params.push(("loaders", format!(r#"["{slug}"]"#)));
        }
    }

    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version");
    let resp = http_client().get(url).query(&params).send().await?;
    if !resp.status().is_success() {
        return Err(LauncherError::Message(
            "Не удалось получить список версий файла на Modrinth".to_string(),
        ));
    }

    let versions: Vec<ModrinthVersion> = resp.json().await?;
    let chosen = versions
        .iter()
        .find(|v| v.version_type == "release")
        .or_else(|| versions.first())
        .ok_or_else(|| {
            LauncherError::Message(format!(
                "Нет совместимой версии для Minecraft {}",
                inst.mc_version
            ))
        })?;

    let file = chosen
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| chosen.files.first())
        .ok_or_else(|| LauncherError::Message("В релизе нет файла для скачивания".to_string()))?;

    if !is_safe_segment(&file.filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }

    let dir = inst.path.join(folder);
    fs::create_dir_all(&dir)?;
    let dest = dir.join(&file.filename);
    download_file(&http_client(), &file.url, &dest, None).await?;

    if pt == "mod" {
        for dep in &chosen.dependencies {
            if dep.dependency_type.as_deref() == Some("required") {
                if let Some(dep_id) = dep.project_id.as_deref() {
                    if dep_id != project_id && is_safe_segment(dep_id) {
                        let _ = Box::pin(install_modrinth_project_no_deps(
                            &inst.mc_version,
                            &inst.loader,
                            &dir,
                            dep_id,
                        ))
                        .await;
                    }
                }
            }
        }
    }

    Ok(file.filename.clone())
}

async fn install_modrinth_project_no_deps(
    mc_version: &str,
    loader: &ModLoader,
    dir: &std::path::Path,
    project_id: &str,
) -> AppResult<()> {
    let mut params: Vec<(&str, String)> =
        vec![("game_versions", format!(r#"["{mc_version}"]"#))];
    if let Some(slug) = loader_slug(loader) {
        params.push(("loaders", format!(r#"["{slug}"]"#)));
    }
    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version");
    let resp = http_client().get(url).query(&params).send().await?;
    if !resp.status().is_success() {
        return Ok(());
    }
    let versions: Vec<ModrinthVersion> = resp.json().await?;
    let Some(chosen) = versions
        .iter()
        .find(|v| v.version_type == "release")
        .or_else(|| versions.first())
    else {
        return Ok(());
    };
    let Some(file) = chosen
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| chosen.files.first())
    else {
        return Ok(());
    };
    if !is_safe_segment(&file.filename) {
        return Ok(());
    }
    let dest = dir.join(&file.filename);
    if !dest.exists() {
        download_file(&http_client(), &file.url, &dest, None).await?;
    }
    Ok(())
}

pub async fn update_modrinth_folder(
    dir: &std::path::Path,
    mc_version: &str,
    loaders: &[&str],
) -> AppResult<u32> {
    use sha1::{Digest, Sha1};
    if !dir.exists() {
        return Ok(0);
    }
    let mut hash_to_path: std::collections::HashMap<String, std::path::PathBuf> =
        std::collections::HashMap::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Ok(bytes) = fs::read(&p) else {
            continue;
        };
        let mut hasher = Sha1::new();
        hasher.update(&bytes);
        let hex_hash = hex::encode(hasher.finalize());
        hash_to_path.insert(hex_hash, p);
    }
    if hash_to_path.is_empty() {
        return Ok(0);
    }

    let hashes: Vec<&String> = hash_to_path.keys().collect();
    let body = serde_json::json!({
        "hashes": hashes,
        "algorithm": "sha1",
        "loaders": loaders,
        "game_versions": [mc_version],
    });

    let resp = http_client()
        .post("https://api.modrinth.com/v2/version_files/update")
        .json(&body)
        .send()
        .await?;
    if !resp.status().is_success() {
        return Ok(0);
    }

    let updates: std::collections::HashMap<String, ModrinthVersion> = resp.json().await?;
    let mut updated_count = 0u32;
    for (old_hash, new_ver) in updates {
        let Some(old_path) = hash_to_path.get(&old_hash) else {
            continue;
        };
        let Some(file) = new_ver
            .files
            .iter()
            .find(|f| f.primary)
            .or_else(|| new_ver.files.first())
        else {
            continue;
        };
        if !is_safe_segment(&file.filename) {
            continue;
        }
        let old_name = old_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        if old_name == file.filename {
            continue;
        }
        let dest = dir.join(&file.filename);
        if download_file(&http_client(), &file.url, &dest, None)
            .await
            .is_ok()
        {
            let _ = fs::remove_file(old_path);
            updated_count += 1;
        }
    }
    Ok(updated_count)
}

pub async fn update_instance_mods(instance_id: &str) -> AppResult<u32> {
    let inst = get_instance(instance_id)?;
    let Some(slug) = loader_slug(&inst.loader) else {
        return Ok(0);
    };
    update_modrinth_folder(&inst.path.join("mods"), &inst.mc_version, &[slug]).await
}

pub fn copy_local_file_to_instance(
    instance_id: &str,
    project_type: &str,
    src_path: &str,
) -> AppResult<String> {
    let inst = get_instance(instance_id)?;
    let (_, folder) = resolve_content_type(project_type);
    let src = std::path::Path::new(src_path);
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
    let dir = inst.path.join(folder);
    fs::create_dir_all(&dir)?;
    fs::copy(src, dir.join(filename))?;
    Ok(filename.to_string())
}

pub fn list_installed_content(instance_id: &str, project_type: &str) -> AppResult<Vec<InstalledFile>> {
    let inst = get_instance(instance_id)?;
    let (_, folder) = resolve_content_type(project_type);
    let dir = inst.path.join(folder);
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut files = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                files.push(InstalledFile {
                    filename: name.to_string(),
                    size_bytes,
                    disabled: name.ends_with(".disabled"),
                });
            }
        }
    }
    files.sort_by(|a, b| a.filename.to_lowercase().cmp(&b.filename.to_lowercase()));
    Ok(files)
}

pub fn remove_installed_content(
    instance_id: &str,
    project_type: &str,
    filename: &str,
) -> AppResult<()> {
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let inst = get_instance(instance_id)?;
    let (_, folder) = resolve_content_type(project_type);
    let path = inst.path.join(folder).join(filename);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn toggle_installed_content(
    instance_id: &str,
    project_type: &str,
    filename: &str,
) -> AppResult<bool> {
    if !is_safe_segment(filename) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }
    let inst = get_instance(instance_id)?;
    let (_, folder) = resolve_content_type(project_type);
    let dir = inst.path.join(folder);
    let src = dir.join(filename);
    if !src.exists() {
        return Err(LauncherError::Message("Файл не найден".to_string()));
    }
    let (next_name, now_disabled) = if let Some(stripped) = filename.strip_suffix(".disabled") {
        (stripped.to_string(), false)
    } else {
        (format!("{filename}.disabled"), true)
    };
    fs::rename(&src, dir.join(next_name))?;
    Ok(now_disabled)
}

pub async fn install_modrinth_modpack(
    app: Option<&tauri::AppHandle>,
    project_id: &str,
    icon_url: Option<&str>,
    cancel_flag: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,
) -> AppResult<Instance> {
    use std::sync::atomic::Ordering;
    use tauri::Emitter;
    let is_cancelled = || {
        cancel_flag
            .as_ref()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false)
    };
    if !is_safe_segment(project_id) {
        return Err(LauncherError::Message("Некорректный ID сборки".to_string()));
    }
    if is_cancelled() {
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }
    if let Some(a) = app {
        let _ = a.emit("modpack-install-log", "Получение информации о сборке...");
    }
    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version");
    let resp = http_client().get(url).send().await?;
    if !resp.status().is_success() {
        return Err(LauncherError::Message(
            "Не удалось получить список версий сборки на Modrinth".to_string(),
        ));
    }
    let versions: Vec<ModrinthVersion> = resp.json().await?;
    let chosen = versions
        .iter()
        .find(|v| v.version_type == "release")
        .or_else(|| versions.first())
        .ok_or_else(|| LauncherError::Message("Нет доступных версий сборки".to_string()))?;

    let file = chosen
        .files
        .iter()
        .find(|f| f.filename.ends_with(".mrpack"))
        .or_else(|| chosen.files.iter().find(|f| f.primary))
        .or_else(|| chosen.files.first())
        .ok_or_else(|| LauncherError::Message("Файл сборки (.mrpack) не найден".to_string()))?;

    if let Some(a) = app {
        let _ = a.emit(
            "modpack-install-log",
            format!("Скачивание архива {}...", file.filename),
        );
    }

    let tmp_dir = default_data_dir().join("temp");
    fs::create_dir_all(&tmp_dir)?;
    let tmp_path = tmp_dir.join(format!("{project_id}.mrpack"));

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

    let client = http_client();
    tokio::select! {
        dl_res = download_file(&client, &file.url, &tmp_path, None) => dl_res?,
        _ = cancel_wait => {
            let _ = fs::remove_file(&tmp_path);
            return Err(LauncherError::Message("Установка сборки отменена".to_string()));
        }
    }

    if is_cancelled() {
        let _ = fs::remove_file(&tmp_path);
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    let mut cover: Option<String> = None;
    if let Some(u) = icon_url.map(str::trim).filter(|u| u.starts_with("https://")) {
        if let Ok(img_resp) = http_client().get(u).send().await {
            if img_resp.status().is_success() {
                let ct = img_resp
                    .headers()
                    .get(reqwest::header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_string);
                if let Ok(bytes) = img_resp.bytes().await {
                    cover = save_cover_from_bytes(&bytes, ct.as_deref(), Some(u));
                }
            }
        }
    }

    if is_cancelled() {
        let _ = fs::remove_file(&tmp_path);
        if let Some(ref c) = cover {
            if let Some(name) = c.strip_prefix("custom:") {
                let _ = fs::remove_file(covers_dir().join(name));
            }
        }
        return Err(LauncherError::Message("Установка сборки отменена".to_string()));
    }

    let res = import_instance_mrpack(app, &tmp_path, None, cover.clone(), cancel_flag).await;
    let _ = fs::remove_file(&tmp_path);
    if res.is_err() {
        if let Some(ref c) = cover {
            if let Some(name) = c.strip_prefix("custom:") {
                let _ = fs::remove_file(covers_dir().join(name));
            }
        }
    }
    res
}

#[derive(Debug, Deserialize)]
struct CfWidgetResp {
    title: Option<String>,
    summary: Option<String>,
    thumbnail: Option<String>,
    members: Option<Vec<CfMember>>,
    downloads: Option<CfDownloads>,
    #[serde(default)]
    files: Vec<CfFile>,
}

#[derive(Debug, Deserialize)]
struct CfMember {
    username: Option<String>,
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CfDownloads {
    total: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct CfFile {
    id: u64,
    name: String,
    #[serde(rename = "type")]
    release_type: Option<String>,
    version: Option<String>,
    #[serde(default)]
    versions: Vec<String>,
}

fn cf_section(project_type: &str) -> &'static str {
    match project_type {
        "resourcepack" => "texture-packs",
        "shader" => "shaders",
        _ => "mc-mods",
    }
}

fn cf_popular_slugs(project_type: &str) -> &'static [&'static str] {
    match project_type {
        "resourcepack" => &[
            "faithful-32x",
            "xalis-enhanced-vanilla",
            "stay-true",
            "fresh-animations",
            "dramatic-skys",
            "default-dark-mode",
        ],
        "shader" => &[
            "complementary-reimagined",
            "complementary-unbound",
            "bsl-shaders",
            "sildurs-vibrant-shaders",
            "irisshaders",
            "solas-shader",
        ],
        _ => &[
            "jei",
            "journeymap",
            "create",
            "appleskin",
            "jade",
            "waystones",
            "biomes-o-plenty",
            "sophisticated-backpacks",
            "mouse-tweaks",
            "clumps",
            "iron-chests",
            "alexs-mobs",
            "twilight-forest",
        ],
    }
}

async fn fetch_cfwidget_hit(section: &str, slug_or_id: &str, project_type: &str) -> Option<ModrinthHit> {
    let url = if slug_or_id.chars().all(|c| c.is_ascii_digit()) {
        format!("https://api.cfwidget.com/{slug_or_id}")
    } else {
        format!("https://api.cfwidget.com/minecraft/{section}/{slug_or_id}")
    };
    let resp = http_client().get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let data: CfWidgetResp = resp.json().await.ok()?;
    let title = data.title?;
    let author = data
        .members
        .and_then(|m| m.into_iter().next())
        .and_then(|m| m.username.or(m.title))
        .unwrap_or_else(|| "CurseForge".to_string());
    Some(ModrinthHit {
        project_id: format!("cf:{section}/{slug_or_id}"),
        title,
        description: data.summary.unwrap_or_default(),
        icon_url: data.thumbnail,
        author,
        downloads: data.downloads.and_then(|d| d.total).unwrap_or(0),
        project_type: project_type.to_string(),
    })
}

pub async fn search_curseforge(
    query: &str,
    project_type: &str,
    offset: u32,
) -> AppResult<ModrinthSearchResult> {
    let section = cf_section(project_type);
    let q = query.trim();
    let mut candidates: Vec<String> = Vec::new();

    if !q.is_empty() {
        if offset > 0 {
            return Ok(ModrinthSearchResult {
                hits: Vec::new(),
                total_hits: 0,
            });
        }
        let extracted = if let Some(rest) = q.split("curseforge.com/minecraft/").nth(1) {
            rest.split('/').nth(1).unwrap_or(q).to_string()
        } else {
            q.to_lowercase()
                .replace(' ', "-")
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
                .collect()
        };
        if !extracted.is_empty() {
            candidates.push(extracted);
        }
        let q_low = q.to_lowercase();
        for &slug in cf_popular_slugs(project_type) {
            if slug.contains(&q_low) || q_low.contains(slug) {
                let s = slug.to_string();
                if !candidates.contains(&s) {
                    candidates.push(s);
                }
            }
        }
    } else {
        candidates = cf_popular_slugs(project_type)
            .iter()
            .skip(offset as usize)
            .take(8)
            .map(|s| s.to_string())
            .collect();
    }

    let total_all = cf_popular_slugs(project_type).len() as u64;
    let futs = candidates
        .into_iter()
        .take(8)
        .map(|slug| async move { fetch_cfwidget_hit(section, &slug, project_type).await });
    let results = futures_util::future::join_all(futs).await;
    let hits: Vec<ModrinthHit> = results.into_iter().flatten().collect();
    let total_hits = if q.is_empty() { total_all } else { hits.len() as u64 };
    Ok(ModrinthSearchResult { hits, total_hits })
}

pub async fn install_curseforge_project(
    instance_id: &str,
    project_id: &str,
    project_type: &str,
) -> AppResult<String> {
    let inst = get_instance(instance_id)?;
    let (_, folder) = resolve_content_type(project_type);

    let clean = project_id.strip_prefix("cf:").unwrap_or(project_id);
    let url = if clean.chars().all(|c| c.is_ascii_digit()) {
        format!("https://api.cfwidget.com/{clean}")
    } else {
        format!("https://api.cfwidget.com/minecraft/{clean}")
    };

    let resp = http_client().get(&url).send().await?;
    if !resp.status().is_success() {
        return Err(LauncherError::Message(
            "Не удалось получить данные проекта на CurseForge".to_string(),
        ));
    }
    let data: CfWidgetResp = resp.json().await?;
    let loader_name = match inst.loader {
        ModLoader::Fabric => Some("Fabric"),
        ModLoader::Forge => Some("Forge"),
        ModLoader::NeoForge => Some("NeoForge"),
        ModLoader::Quilt => Some("Quilt"),
        ModLoader::Vanilla => None,
    };

    let mut matching: Vec<&CfFile> = data
        .files
        .iter()
        .filter(|f| {
            let ver_ok = f.version.as_deref() == Some(inst.mc_version.as_str())
                || f.versions.iter().any(|v| v == &inst.mc_version);
            if !ver_ok {
                return false;
            }
            if project_type == "mod" {
                if let Some(ln) = loader_name {
                    return f.versions.iter().any(|v| v.eq_ignore_ascii_case(ln));
                }
            }
            true
        })
        .collect();

    if matching.is_empty() && project_type != "mod" {
        matching = data.files.iter().collect();
    }

    let chosen = matching
        .iter()
        .find(|f| f.release_type.as_deref() == Some("release"))
        .or_else(|| matching.first())
        .copied()
        .ok_or_else(|| {
            LauncherError::Message(format!(
                "На CurseForge нет совместимой версии для Minecraft {}",
                inst.mc_version
            ))
        })?;

    if !is_safe_segment(&chosen.name) {
        return Err(LauncherError::Message("Некорректное имя файла".to_string()));
    }

    let dir = inst.path.join(folder);
    fs::create_dir_all(&dir)?;
    let dest = dir.join(&chosen.name);

    let hi = chosen.id / 1000;
    let lo = chosen.id % 1000;
    let cdn1 = format!("https://mediafilez.forgecdn.net/files/{hi}/{lo}/{}", chosen.name);
    let cdn2 = format!("https://edge.forgecdn.net/files/{hi}/{lo}/{}", chosen.name);

    let client = http_client();
    if download_file(&client, &cdn1, &dest, None).await.is_err() {
        download_file(&client, &cdn2, &dest, None).await?;
    }

    Ok(chosen.name.clone())
}

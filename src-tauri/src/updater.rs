use serde::{Deserialize, Serialize};
use std::fs;
use std::process::Command;

use crate::config::default_data_dir;
use crate::error::{AppResult, LauncherError};
use crate::mojang::{download_file, http_client, is_safe_segment};

const GITHUB_RELEASES_API: &str = "https://api.github.com/repos/D0DST3R/CubeX/releases/latest";
const GITHUB_RELEASES_PAGE: &str = "https://github.com/D0DST3R/CubeX/releases";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub notes: String,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    body: Option<String>,
    html_url: String,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
}

fn parse_semver(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches('v').split('-').next().unwrap_or("");
    let mut parts = clean.split('.').map(|s| s.parse::<u32>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub async fn check_github_update() -> AppResult<UpdateCheckResult> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let resp = http_client()
        .get(GITHUB_RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?;

    if resp.status().as_u16() == 404 {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            notes: String::new(),
            release_url: GITHUB_RELEASES_PAGE.to_string(),
            download_url: None,
            asset_name: None,
        });
    }

    if !resp.status().is_success() {
        return Err(LauncherError::Message(format!(
            "GitHub API returned status {}",
            resp.status()
        )));
    }

    let rel: GhRelease = resp.json().await?;
    let latest = rel.tag_name.trim_start_matches('v').to_string();
    let has_update = parse_semver(&latest) > parse_semver(&current);

    #[cfg(target_os = "windows")]
    let asset = rel
        .assets
        .iter()
        .find(|a| a.name.ends_with("-setup.exe") || a.name.ends_with(".msi"))
        .or_else(|| rel.assets.iter().find(|a| a.name.ends_with(".exe")));
    #[cfg(target_os = "linux")]
    let asset = rel
        .assets
        .iter()
        .find(|a| a.name.ends_with(".AppImage"))
        .or_else(|| rel.assets.iter().find(|a| a.name.ends_with(".deb")));
    #[cfg(target_os = "macos")]
    let asset = rel
        .assets
        .iter()
        .find(|a| a.name.ends_with(".dmg"));

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest,
        has_update,
        notes: rel.body.unwrap_or_default(),
        release_url: rel.html_url,
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_name: asset.map(|a| a.name.clone()),
    })
}

pub async fn download_and_run_update(download_url: &str, asset_name: &str) -> AppResult<()> {
    if !download_url.starts_with("https://github.com/D0DST3R/CubeX/")
        && !download_url.starts_with("https://objects.githubusercontent.com/")
    {
        return Err(LauncherError::Message(
            "Invalid update download URL".to_string(),
        ));
    }
    if !is_safe_segment(asset_name) {
        return Err(LauncherError::Message("Invalid installer filename".to_string()));
    }

    let dir = default_data_dir().join("updates");
    fs::create_dir_all(&dir)?;
    let dest = dir.join(asset_name);
    download_file(&http_client(), download_url, &dest, None).await?;

    let pid = std::process::id();
    let current_exe = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let dest_str = dest.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let dest_escaped = dest_str.replace('\'', "''");
        let exe_escaped = current_exe.replace('\'', "''");
        let install_cmd = if asset_name.to_lowercase().ends_with(".msi") {
            format!(
                "Start-Process -FilePath 'msiexec.exe' -ArgumentList '/i','{}','/passive' -Wait",
                dest_escaped
            )
        } else {
            format!(
                "Start-Process -FilePath '{}' -ArgumentList '/S' -Wait",
                dest_escaped
            )
        };
        let relaunch_cmd = if !exe_escaped.is_empty() {
            format!(
                "; if (Test-Path '{}') {{ Start-Process -FilePath '{}' }}",
                exe_escaped, exe_escaped
            )
        } else {
            String::new()
        };
        let script = format!(
            "$userD = [Environment]::GetFolderPath('Desktop'); $pubD = [Environment]::GetFolderPath('CommonDesktopDirectory'); $hadUser = Test-Path (Join-Path $userD 'CubeX.lnk'); $hadPub = Test-Path (Join-Path $pubD 'CubeX.lnk'); Wait-Process -Id {} -Timeout 20 -ErrorAction SilentlyContinue; Stop-Process -Id {} -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; {}; if (-not $hadUser) {{ $lnk = Join-Path $userD 'CubeX.lnk'; if (Test-Path $lnk) {{ Remove-Item $lnk -Force -ErrorAction SilentlyContinue }} }}; if (-not $hadPub) {{ $lnk = Join-Path $pubD 'CubeX.lnk'; if (Test-Path $lnk) {{ Remove-Item $lnk -Force -ErrorAction SilentlyContinue }} }}{}",
            pid, pid, install_cmd, relaunch_cmd
        );

        Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
    }

    #[cfg(target_os = "linux")]
    {
        if asset_name.ends_with(".AppImage") {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&dest) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&dest, perms);
            }
            Command::new(&dest).spawn()?;
        } else {
            Command::new("xdg-open").arg(&dest).spawn()?;
        }
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&dest).spawn()?;
    }

    Ok(())
}

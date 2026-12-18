use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallation {
    pub path: String,
    pub version: String,
    pub major: u32,
}

fn parse_major_version(output: &str) -> Option<(String, u32)> {
    for line in output.lines() {
        if let Some(start) = line.find('"') {
            let rest = &line[start + 1..];
            if let Some(end) = rest.find('"') {
                let ver = &rest[..end];
                let mut parts = ver.split('.');
                let first = parts.next()?.parse::<u32>().ok()?;
                let major = if first == 1 {
                    parts.next()?.parse::<u32>().ok()?
                } else {
                    first
                };
                return Some((ver.to_string(), major));
            }
        }
    }
    None
}

pub fn probe_java(path: &Path) -> Option<JavaInstallation> {
    if !path.exists() {
        return None;
    }

    let mut cmd = Command::new(path);
    cmd.arg("-version");

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let output = cmd.output().ok()?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let combined = format!("{stderr}\n{stdout}");

    let (version, major) = parse_major_version(&combined)?;
    Some(JavaInstallation {
        path: path.to_string_lossy().to_string(),
        version,
        major,
    })
}

pub fn detect_java_installations() -> Vec<JavaInstallation> {
    let mut candidates: HashSet<PathBuf> = HashSet::new();

    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        let bin = PathBuf::from(java_home).join("bin").join("javaw.exe");
        candidates.insert(bin);
    }

    let search_roots = [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\AdoptOpenJDK",
        r"C:\Program Files\Zulu",
        r"C:\Program Files\Microsoft",
        r"C:\Program Files\BellSoft",
        r"C:\Program Files\Amazon Corretto",
    ];

    for root in search_roots {
        let root_path = Path::new(root);
        if let Ok(entries) = std::fs::read_dir(root_path) {
            for entry in entries.flatten() {
                let javaw = entry.path().join("bin").join("javaw.exe");
                if javaw.exists() {
                    candidates.insert(javaw);
                }
            }
        }
    }

    let runtimes_dir = crate::config::default_data_dir().join("runtimes");
    if let Ok(entries) = std::fs::read_dir(&runtimes_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            let direct = p.join("bin").join("javaw.exe");
            if direct.exists() {
                candidates.insert(direct);
            } else if let Ok(sub) = std::fs::read_dir(&p) {
                for s in sub.flatten() {
                    let nested = s.path().join("bin").join("javaw.exe");
                    if nested.exists() {
                        candidates.insert(nested);
                    }
                }
            }
        }
    }

    let mut where_cmd = Command::new("where");
    where_cmd.arg("javaw");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        where_cmd.creation_flags(0x08000000);
    }
    if let Ok(output) = where_cmd.output() {
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let p = PathBuf::from(line.trim());
            if p.exists() {
                candidates.insert(p);
            }
        }
    }

    let mut found: Vec<JavaInstallation> = candidates
        .iter()
        .filter_map(|p| probe_java(p))
        .collect();

    found.sort_by(|a, b| b.major.cmp(&a.major));
    found
}

pub async fn ensure_java_runtime(
    required_major: u32,
    app: Option<&tauri::AppHandle>,
) -> crate::error::AppResult<JavaInstallation> {
    if let Some(found) = detect_java_installations()
        .into_iter()
        .find(|j| j.major == required_major)
    {
        return Ok(found);
    }

    let target_major = match required_major {
        0..=8 => 8,
        9..=17 => 17,
        _ => 21,
    };

    if let Some(found) = detect_java_installations()
        .into_iter()
        .find(|j| j.major == target_major)
    {
        return Ok(found);
    }

    if let Some(a) = app {
        use tauri::Emitter;
        let _ = a.emit(
            "launch-progress",
            crate::mojang::LaunchProgressEvent {
                stage: format!("Скачивание Java {target_major}..."),
                current: 0,
                total: 1,
            },
        );
        crate::mojang::emit_log(
            a,
            &format!("Установка Java {target_major} (Adoptium JRE)..."),
        );
    }

    let runtimes_dir = crate::config::default_data_dir().join("runtimes");
    let dest_dir = runtimes_dir.join(format!("java-{target_major}"));
    let zip_path = runtimes_dir.join(format!("jre-{target_major}.zip"));
    std::fs::create_dir_all(&dest_dir)?;

    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{target_major}/ga/windows/x64/jre/hotspot/normal/eclipse"
    );
    let client = crate::mojang::http_client();
    crate::mojang::download_file(&client, &url, &zip_path, None).await?;

    let zip_file = std::fs::File::open(&zip_path)?;
    let mut archive = zip::ZipArchive::new(zip_file)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let mut comps = rel.components();
        let _root = comps.next();
        let stripped: PathBuf = comps.collect();
        if stripped.as_os_str().is_empty() {
            continue;
        }
        let out_path = dest_dir.join(&stripped);
        if entry.is_dir() {
            std::fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out_f = std::fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_f)?;
        }
    }
    let _ = std::fs::remove_file(&zip_path);

    let javaw = dest_dir.join("bin").join("javaw.exe");
    probe_java(&javaw).ok_or_else(|| {
        crate::error::LauncherError::Message(format!(
            "Не удалось установить Java {target_major}"
        ))
    })
}

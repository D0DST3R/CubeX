use chrono::Utc;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use zip::ZipArchive;

use crate::auth::Account;
use crate::config::{assets_dir, libraries_dir, load_config, versions_dir};
use crate::error::{AppResult, LauncherError};
use crate::instances::{get_instance, save_instance};
use crate::java::detect_java_installations;
use crate::mojang::{
    download_version_resources, ensure_loader_meta, ensure_vanilla_meta, maven_coord_to_path,
    read_lossy_lines, rule_allows_current_os, VersionMeta,
};

#[derive(Default)]
pub struct RunningState(pub Mutex<HashMap<String, u32>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceExitEvent {
    pub instance_id: String,
    pub exit_code: i32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceStartedEvent {
    pub instance_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceLogEvent {
    pub instance_id: String,
    pub line: String,
}

fn extract_natives(jars: &[PathBuf], natives_dir: &Path) -> AppResult<()> {
    if natives_dir.exists() {
        let _ = fs::remove_dir_all(natives_dir);
    }
    fs::create_dir_all(natives_dir)?;

    for jar_path in jars {
        if !jar_path.exists() {
            continue;
        }
        let file = fs::File::open(jar_path)?;
        let mut archive = ZipArchive::new(file)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let name = entry.name().to_string();
            if entry.is_dir() || name.starts_with("META-INF/") {
                continue;
            }
            if let Some(file_name) = Path::new(&name).file_name() {
                let out_path = natives_dir.join(file_name);
                let mut out_file = fs::File::create(out_path)?;
                io::copy(&mut entry, &mut out_file)?;
            }
        }
    }
    Ok(())
}

fn collect_classpath(vanilla: &VersionMeta, extra: Option<&VersionMeta>) -> AppResult<String> {
    let mut paths: Vec<PathBuf> = Vec::new();

    let mut libs = vanilla.libraries.clone();
    if let Some(ext) = extra {
        libs.extend(ext.libraries.clone());
    }

    for lib in libs {
        if !rule_allows_current_os(&lib.rules) {
            continue;
        }
        let rel = lib
            .downloads
            .as_ref()
            .and_then(|d| d.artifact.as_ref())
            .and_then(|a| a.path.clone())
            .or_else(|| maven_coord_to_path(&lib.name));

        if let Some(r) = rel {
            let p = libraries_dir().join(r);
            if p.exists() && !paths.contains(&p) {
                paths.push(p);
            }
        }
    }

    let skip_vanilla_jar = extra
        .and_then(|e| e.arguments.as_ref())
        .and_then(|a| a.jvm.as_ref())
        .map(|list| {
            list.iter().any(|v| {
                v.as_str()
                    .map(|s| s.contains("ignoreList") || s.contains("BootstrapLauncher"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false)
        || extra
            .map(|e| e.main_class.contains("BootstrapLauncher"))
            .unwrap_or(false);

    if !skip_vanilla_jar {
        let client_jar = versions_dir()
            .join(&vanilla.id)
            .join(format!("{}.jar", vanilla.id));
        paths.push(client_jar);
    }

    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let joined = paths
        .into_iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(sep);

    Ok(joined)
}

pub(crate) async fn pick_or_install_java(
    app: Option<&AppHandle>,
    preferred: Option<&str>,
    required_major: u32,
) -> AppResult<(String, u32)> {
    if let Some(path) = preferred {
        if !path.trim().is_empty() && Path::new(path).exists() {
            let major = crate::java::probe_java(Path::new(path))
                .map(|j| j.major)
                .unwrap_or(required_major);
            return Ok((path.to_string(), major));
        }
    }

    let installed = detect_java_installations();
    if let Some(exact) = installed.iter().find(|j| j.major == required_major) {
        return Ok((exact.path.clone(), exact.major));
    }

    let installed_rt = crate::java::ensure_java_runtime(required_major, app).await?;
    Ok((installed_rt.path, installed_rt.major))
}

fn replace_vars(input: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = input.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("${{{k}}}"), v);
    }
    out
}

fn collect_game_args(
    vanilla: &VersionMeta,
    extra: Option<&VersionMeta>,
    vars: &HashMap<&str, String>,
) -> Vec<String> {
    let mut args = Vec::new();

    if let Some(legacy) = &vanilla.minecraft_arguments {
        for part in legacy.split_whitespace() {
            args.push(replace_vars(part, vars));
        }
        return args;
    }

    let mut raw_entries = Vec::new();
    if let Some(g) = vanilla.arguments.as_ref().and_then(|a| a.game.as_ref()) {
        raw_entries.extend(g.iter().cloned());
    }
    if let Some(ext) = extra {
        if let Some(g) = ext.arguments.as_ref().and_then(|a| a.game.as_ref()) {
            raw_entries.extend(g.iter().cloned());
        }
    }

    for item in raw_entries {
        if let Some(s) = item.as_str() {
            args.push(replace_vars(s, vars));
        }
    }

    args
}

fn supports_quick_play(mc_version: &str) -> bool {
    let mut parts = mc_version.split('.');
    let major: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    let minor: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    major > 1 || minor >= 20
}

pub fn stop_running_instance(app: &AppHandle, instance_id: &str) -> AppResult<()> {
    let pid = {
        let running = app.state::<RunningState>();
        let guard = running.0.lock().unwrap();
        guard.get(instance_id).copied()
    };
    let Some(pid) = pid else {
        return Err(LauncherError::Message("Сборка не запущена".to_string()));
    };

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .output();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill").args(["-9", &pid.to_string()]).output();
    }
    Ok(())
}

pub async fn launch_instance(
    app: &AppHandle,
    instance_id: &str,
    account: &Account,
    quick_play_server: Option<String>,
) -> AppResult<()> {
    {
        let running = app.state::<RunningState>();
        let guard = running.0.lock().unwrap();
        if guard.contains_key(instance_id) {
            return Err(LauncherError::Message(
                "Эта сборка уже запущена".to_string(),
            ));
        }
    }

    let cfg = load_config()?;
    let mut instance = get_instance(instance_id)?;

    let options_to_apply = if instance.custom_settings {
        instance
            .game_options
            .clone()
            .unwrap_or_else(|| cfg.game_options.clone())
    } else {
        cfg.game_options.clone()
    };
    options_to_apply.write_to_file_for_version(&instance.path.join("options.txt"), &instance.mc_version)?;

    let vanilla = ensure_vanilla_meta(&instance.mc_version).await?;
    let extra = ensure_loader_meta(
        Some(app),
        &instance.mc_version,
        &instance.loader,
        instance.loader_version.as_deref(),
    )
    .await?;

    let native_jars = download_version_resources(app, &vanilla, extra.as_ref(), None).await?;

    let natives_dir = instance.path.join("natives");
    extract_natives(&native_jars, &natives_dir)?;

    let required_java = vanilla
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);

    let java_pref = if instance.custom_settings {
        instance.java_path.as_deref().or(cfg.java_path.as_deref())
    } else {
        cfg.java_path.as_deref()
    };
    let (java_bin, found_major) = pick_or_install_java(Some(app), java_pref, required_java).await?;

    let sys_ram = crate::config::get_system_memory_mb();
    let memory_mb = if instance.custom_settings {
        instance.memory_mb.unwrap_or(cfg.memory_mb)
    } else {
        cfg.memory_mb
    }
    .clamp(512, sys_ram.max(1024));

    let jvm_args_str = if instance.custom_settings {
        instance
            .jvm_args
            .clone()
            .unwrap_or_else(|| cfg.jvm_args.clone())
    } else {
        cfg.jvm_args.clone()
    };

    let win_w = if instance.custom_settings {
        instance.window_width.unwrap_or(cfg.window_width)
    } else {
        cfg.window_width
    }
    .max(320);
    let win_h = if instance.custom_settings {
        instance.window_height.unwrap_or(cfg.window_height)
    } else {
        cfg.window_height
    }
    .max(240);

    let classpath = collect_classpath(&vanilla, extra.as_ref())?;
    let asset_index_id = vanilla
        .asset_index
        .as_ref()
        .map(|a| a.id.clone())
        .unwrap_or_else(|| "legacy".to_string());

    let user_type = match account.account_type {
        crate::auth::AccountType::Microsoft => "msa",
        crate::auth::AccountType::Offline => "legacy",
    };

    let version_id = extra
        .as_ref()
        .map(|e| e.id.clone())
        .unwrap_or_else(|| vanilla.id.clone());

    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("auth_player_name", account.username.clone());
    vars.insert("version_name", version_id.clone());
    vars.insert("game_directory", instance.path.to_string_lossy().to_string());
    vars.insert("assets_root", assets_dir().to_string_lossy().to_string());
    vars.insert("assets_index_name", asset_index_id);
    vars.insert("auth_uuid", account.uuid.replace('-', ""));
    vars.insert(
        "auth_access_token",
        account
            .access_token
            .clone()
            .unwrap_or_else(|| "0".to_string()),
    );
    vars.insert("user_type", user_type.to_string());
    vars.insert(
        "version_type",
        vanilla
            .version_type
            .clone()
            .unwrap_or_else(|| "release".to_string()),
    );
    vars.insert("clientid", "cubex".to_string());
    vars.insert("auth_xuid", account.xuid.clone().unwrap_or_default());
    vars.insert("user_properties", "{}".to_string());
    vars.insert(
        "auth_session",
        account
            .access_token
            .clone()
            .unwrap_or_else(|| "0".to_string()),
    );
    vars.insert(
        "game_assets",
        assets_dir().join("virtual").join("legacy").to_string_lossy().to_string(),
    );
    vars.insert("library_directory", libraries_dir().to_string_lossy().to_string());
    vars.insert(
        "classpath_separator",
        if cfg!(target_os = "windows") { ";" } else { ":" }.to_string(),
    );
    vars.insert("natives_directory", natives_dir.to_string_lossy().to_string());
    vars.insert("launcher_name", "CubeX".to_string());
    vars.insert("launcher_version", env!("CARGO_PKG_VERSION").to_string());

    let main_class = extra
        .as_ref()
        .map(|e| e.main_class.clone())
        .unwrap_or_else(|| vanilla.main_class.clone());

    let log_path = instance.path.join("latest_launch.log");
    let mut header = crate::i18n::localize(&format!(
        "[CubeX] Запуск сборки «{}» (Minecraft {}, Java {}: {})\n",
        instance.name, instance.mc_version, found_major, java_bin
    ));
    if found_major < required_java {
        header.push_str(&crate::i18n::localize(&format!(
            "[CubeX] ВНИМАНИЕ: Для Minecraft {} требуется Java {}, а используется Java {}!\n",
            instance.mc_version, required_java, found_major
        )));
    }
    fs::write(&log_path, &header)?;

    let mut cmd = Command::new(&java_bin);
    cmd.current_dir(&instance.path);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    cmd.arg(format!("-Xmx{memory_mb}M"));
    cmd.arg(format!("-Xms{}M", (memory_mb / 2).max(512)));
    for arg in jvm_args_str.split_whitespace() {
        cmd.arg(arg);
    }

    if let Some(ext) = &extra {
        if let Some(jvm_list) = ext.arguments.as_ref().and_then(|a| a.jvm.as_ref()) {
            let mut skip_next = false;
            for item in jvm_list {
                if let Some(s) = item.as_str() {
                    if skip_next {
                        skip_next = false;
                        continue;
                    }
                    if s == "-cp" {
                        skip_next = true;
                        continue;
                    }
                    if s.contains("${classpath}") {
                        continue;
                    }
                    cmd.arg(replace_vars(s, &vars));
                }
            }
        }
    }

    cmd.arg(format!(
        "-Djava.library.path={}",
        natives_dir.to_string_lossy()
    ));
    cmd.arg("-Dminecraft.launcher.brand=CubeX");
    cmd.arg("-Dminecraft.launcher.version=0.1.0");
    cmd.arg("-cp");
    cmd.arg(&classpath);
    cmd.arg(&main_class);

    let mut game_args = collect_game_args(&vanilla, extra.as_ref(), &vars);
    game_args.push("--width".to_string());
    game_args.push(win_w.to_string());
    game_args.push("--height".to_string());
    game_args.push(win_h.to_string());

    if let Some(addr) = quick_play_server.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if supports_quick_play(&instance.mc_version) {
            game_args.push("--quickPlayMultiplayer".to_string());
            game_args.push(addr.to_string());
        } else if let Some((host, port)) = addr.rsplit_once(':') {
            game_args.push("--server".to_string());
            game_args.push(host.to_string());
            game_args.push("--port".to_string());
            game_args.push(port.to_string());
        } else {
            game_args.push("--server".to_string());
            game_args.push(addr.to_string());
        }
    }

    cmd.args(game_args);
    let started_at = std::time::Instant::now();
    let mut child = cmd.spawn()?;
    let child_pid = child.id();

    {
        let running = app.state::<RunningState>();
        running.0.lock().unwrap().insert(instance_id.to_string(), child_pid);
    }
    let _ = app.emit(
        "instance-started",
        InstanceStartedEvent {
            instance_id: instance_id.to_string(),
        },
    );

    let minimize_on_launch = cfg.close_on_launch;
    if minimize_on_launch {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.minimize();
        }
    }

    {
        let d_state = app.state::<crate::discord::DiscordState>();
        let loader_str = format!("{:?}", instance.loader);
        crate::discord::update_presence(
            &d_state,
            cfg.discord_rpc,
            &crate::i18n::localize(&format!("Играет в {}", instance.name)),
            &format!("Minecraft {} {}", instance.mc_version, loader_str),
        );
    }

    instance.last_played = Some(Utc::now());
    instance.ready = true;
    let _ = save_instance(&instance);

    let log_file = Arc::new(Mutex::new(
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)?,
    ));

    if let Some(stdout) = child.stdout.take() {
        let lf = Arc::clone(&log_file);
        let ah = app.clone();
        let iid = instance_id.to_string();
        std::thread::spawn(move || {
            read_lossy_lines(stdout, |line| {
                if let Ok(mut f) = lf.lock() {
                    let _ = writeln!(f, "{line}");
                }
                let _ = ah.emit(
                    "instance-log",
                    InstanceLogEvent {
                        instance_id: iid.clone(),
                        line: line.to_string(),
                    },
                );
            });
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let lf = Arc::clone(&log_file);
        let ah = app.clone();
        let iid = instance_id.to_string();
        std::thread::spawn(move || {
            read_lossy_lines(stderr, |line| {
                let formatted = format!("[STDERR] {line}");
                if let Ok(mut f) = lf.lock() {
                    let _ = writeln!(f, "{formatted}");
                }
                let _ = ah.emit(
                    "instance-log",
                    InstanceLogEvent {
                        instance_id: iid.clone(),
                        line: formatted,
                    },
                );
            });
        });
    }

    let app_handle = app.clone();
    let inst_id = instance_id.to_string();
    std::thread::spawn(move || {
        let exit_code = child
            .wait()
            .ok()
            .and_then(|s| s.code())
            .unwrap_or(-1);

        if let Ok(mut f) = log_file.lock() {
            let _ = writeln!(
                f,
                "{}",
                crate::i18n::localize(&format!("[CubeX] Процесс завершился с кодом {exit_code}"))
            );
        }

        let running = app_handle.state::<RunningState>();
        running.0.lock().unwrap().remove(&inst_id);

        let elapsed_secs = started_at.elapsed().as_secs();
        if elapsed_secs > 0 {
            if let Ok(mut inst) = get_instance(&inst_id) {
                inst.play_time_seconds = inst.play_time_seconds.saturating_add(elapsed_secs);
                let _ = save_instance(&inst);
            }
        }

        if minimize_on_launch {
            if let Some(win) = app_handle.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }

        if let Ok(latest_cfg) = load_config() {
            let d_state = app_handle.state::<crate::discord::DiscordState>();
            crate::discord::update_presence(
                &d_state,
                latest_cfg.discord_rpc,
                crate::i18n::tr("В меню лаунчера", "In launcher menu"),
                "CubeX Launcher",
            );
        }

        let _ = app_handle.emit(
            "instance-exited",
            InstanceExitEvent {
                instance_id: inst_id,
                exit_code,
            },
        );
    });

    Ok(())
}

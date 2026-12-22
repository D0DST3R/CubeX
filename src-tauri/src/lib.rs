mod auth;
mod config;
mod container;
mod discord;
mod error;
mod i18n;
mod instances;
mod java;
mod launch;
mod modrinth;
mod mojang;
mod network;
mod options_txt;
mod server_files;
mod server_props;
mod servers;
mod updater;

use auth::{
    add_offline_account, complete_microsoft_live_auth, get_active_account, get_minecraft_capes,
    load_accounts, microsoft_live_auth_url, poll_microsoft_device_auth, remove_account,
    set_active_account, set_minecraft_cape, start_microsoft_device_auth, upload_minecraft_skin,
    DeviceCodeInfo, MinecraftCape, PublicAccountStore, LIVE_REDIRECT_URI,
};
use config::{
    delete_custom_cover as remove_custom_cover, export_launcher_profile, get_system_memory_mb,
    import_launcher_profile, list_custom_covers, load_config, save_config, save_custom_cover,
    CustomCover, LauncherConfig,
};
use error::AppResult;
use instances::{
    clone_instance, create_instance, create_instance_snapshot, create_instance_world_backup,
    delete_instance, delete_instance_backup, delete_instance_screenshot, delete_instance_snapshot,
    delete_instance_world, export_instance_mrpack, get_instance, import_instance_curseforge_zip,
    import_instance_mrpack, list_instance_backups, list_instance_screenshots,
    list_instance_snapshots, list_instance_worlds, list_instances, read_instance_log,
    restore_instance_backup, restore_instance_snapshot, save_instance, update_instance,
    CreateInstanceRequest, Instance, InstanceBackupEntry, InstanceSnapshot, ModLoader,
    ScreenshotEntry, UpdateInstanceRequest,
};
use java::{detect_java_installations, JavaInstallation};
use launch::RunningState;
use modrinth::{
    copy_local_file_to_instance, install_curseforge_modpack, install_curseforge_project,
    install_modrinth_modpack, install_modrinth_project, list_installed_content,
    remove_installed_content, search_curseforge, search_modrinth, toggle_installed_content, update_instance_mods,
    InstalledFile, ModrinthSearchResult,
};
use mojang::{
    download_version_resources, emit_log, ensure_loader_meta, ensure_vanilla_meta,
    fetch_loader_versions, fetch_mc_versions, fetch_supported_mc_for_loader, preload_all_caches,
    LoaderVersionEntry, McVersionEntry,
};
use network::{
    add_firewall_ip_rule, add_firewall_port_rule, get_network_info, sync_server_firewall,
    update_firewall_config, FirewallConfig, FirewallManagerState, NetworkInfo,
};
use server_files::{
    copy_into_server, create_folder, delete_entry, list_dir_entries, read_text_file,
    write_text_file, ServerFileEntry,
};
use server_props::ServerProperties;
use servers::{
    change_server_core, copy_local_file_to_server_content, create_server, create_server_backup,
    delete_server, delete_server_backup, fetch_server_core_versions, fetch_supported_mc_for_core,
    get_free_disk_gb_for_path, inspect_server_lag, ServerLagReport,
    get_server, get_server_logs, get_server_metrics, get_server_properties, get_system_specs,
    install_server_content, list_server_backups, list_server_content, list_servers,
    prepare_server_core, remove_server_content, restore_server_backup, save_server_properties,
    search_server_content, send_server_command, sign_server_eula, start_server, stop_server,
    update_server_automation, update_server_content, update_server_cover, update_server_resources,
    CreateServerRequest,
    ServerBackupEntry, ServerConfig, ServerContentFile, ServerCore, ServerManagerState,
    ServerMetrics, SystemSpecs,
};
use updater::{check_github_update, download_and_run_update, UpdateCheckResult};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
struct DownloadCancelState(Mutex<HashMap<String, Arc<AtomicBool>>>);

#[tauri::command]
async fn is_winter_season() -> bool {
    use chrono::Datelike;
    let client = mojang::http_client();
    let urls = [
        "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json",
        "https://api.github.com/",
    ];
    for url in urls {
        if let Ok(resp) = client.head(url).send().await {
            if let Some(date_hdr) = resp.headers().get(reqwest::header::DATE) {
                if let Ok(date_str) = date_hdr.to_str() {
                    if let Ok(dt) = chrono::DateTime::parse_from_rfc2822(date_str) {
                        let utc = dt.with_timezone(&chrono::Utc);
                        let m = utc.month();
                        let d = utc.day();
                        return m == 12 || m == 1 || (m == 2 && d == 1);
                    }
                }
            }
        }
    }
    false
}

#[tauri::command]
fn get_system_memory() -> u32 {
    get_system_memory_mb()
}

struct TrayMenuState {
    show: tauri::menu::MenuItem<tauri::Wry>,
    hide: tauri::menu::MenuItem<tauri::Wry>,
    quit: tauri::menu::MenuItem<tauri::Wry>,
}

#[tauri::command]
fn set_ui_lang(app: AppHandle, lang: String) {
    i18n::set_lang(Some(&lang));
    if let Some(st) = app.try_state::<TrayMenuState>() {
        let _ = st.show.set_text(i18n::tr("Открыть CubeX", "Open CubeX"));
        let _ = st.hide.set_text(i18n::tr("Свернуть", "Minimize"));
        let _ = st.quit.set_text(i18n::tr("Выход", "Exit"));
    }
}

#[tauri::command]
fn get_config() -> AppResult<LauncherConfig> {
    load_config()
}

#[tauri::command]
fn update_config(app: AppHandle, cfg: LauncherConfig) -> AppResult<LauncherConfig> {
    save_config(&cfg)?;
    let d_state = app.state::<discord::DiscordState>();
    if cfg.discord_rpc {
        discord::update_presence(&d_state, true, i18n::tr("В меню лаунчера", "In launcher menu"), "CubeX Launcher");
    } else {
        discord::clear_presence(&d_state);
    }
    Ok(cfg)
}

#[tauri::command]
fn export_profile(dest_path: String) -> AppResult<()> {
    export_launcher_profile(std::path::Path::new(&dest_path))
}

#[tauri::command]
fn import_profile(app: AppHandle, src_path: String) -> AppResult<LauncherConfig> {
    let cfg = import_launcher_profile(std::path::Path::new(&src_path))?;
    let d_state = app.state::<discord::DiscordState>();
    if cfg.discord_rpc {
        discord::update_presence(&d_state, true, i18n::tr("В меню лаунчера", "In launcher menu"), "CubeX Launcher");
    } else {
        discord::clear_presence(&d_state);
    }
    Ok(cfg)
}

#[tauri::command]
fn get_instances() -> AppResult<Vec<Instance>> {
    list_instances()
}

#[tauri::command]
fn create_new_instance(req: CreateInstanceRequest) -> AppResult<Instance> {
    create_instance(req)
}

#[tauri::command]
fn save_instance_changes(req: UpdateInstanceRequest) -> AppResult<Instance> {
    update_instance(req)
}

#[tauri::command]
fn remove_instance(app: AppHandle, id: String) -> AppResult<()> {
    {
        let running = app.state::<RunningState>();
        if running.0.lock().unwrap().contains_key(&id) {
            return Err(error::LauncherError::Message(
                "Нельзя удалить запущенную сборку".to_string(),
            ));
        }
    }
    {
        let downloading = app.state::<DownloadCancelState>();
        if downloading.0.lock().unwrap().contains_key(&id) {
            return Err(error::LauncherError::Message(
                "Нельзя удалить сборку во время загрузки".to_string(),
            ));
        }
    }
    delete_instance(&id)
}

#[tauri::command]
fn clone_existing_instance(id: String) -> AppResult<Instance> {
    clone_instance(&id)
}

#[tauri::command]
fn get_instance_log(id: String) -> AppResult<String> {
    read_instance_log(&id)
}

#[tauri::command]
fn get_running_instances(app: AppHandle) -> Vec<String> {
    let running = app.state::<RunningState>();
    let guard = running.0.lock().unwrap();
    guard.keys().cloned().collect()
}

#[tauri::command]
fn stop_instance(app: AppHandle, instance_id: String) -> AppResult<()> {
    launch::stop_running_instance(&app, &instance_id)
}

#[tauri::command]
fn open_instance_folder(id: String) -> AppResult<()> {
    let inst = get_instance(&id)?;
    tauri_plugin_opener::open_path(inst.path, None::<&str>)
        .map_err(|e| error::LauncherError::Message(e.to_string()))
}

#[tauri::command]
async fn detect_java() -> Vec<JavaInstallation> {
    tokio::task::spawn_blocking(detect_java_installations)
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn list_mc_versions() -> AppResult<Vec<McVersionEntry>> {
    fetch_mc_versions().await
}

#[tauri::command]
async fn list_supported_mc_for_loader(loader: ModLoader) -> AppResult<Vec<String>> {
    fetch_supported_mc_for_loader(&loader).await
}

#[tauri::command]
async fn list_supported_mc_for_core(core: ServerCore) -> AppResult<Vec<String>> {
    fetch_supported_mc_for_core(&core).await
}

#[tauri::command]
async fn list_loader_versions(
    loader: ModLoader,
    mc_version: String,
) -> AppResult<Vec<LoaderVersionEntry>> {
    fetch_loader_versions(&loader, &mc_version).await
}

#[tauri::command]
fn get_accounts() -> AppResult<PublicAccountStore> {
    Ok(load_accounts()?.into())
}

#[tauri::command]
fn create_offline_account(username: String) -> AppResult<PublicAccountStore> {
    Ok(add_offline_account(&username)?.into())
}

#[tauri::command]
fn select_account(id: String) -> AppResult<PublicAccountStore> {
    Ok(set_active_account(&id)?.into())
}

#[tauri::command]
fn delete_account(id: String) -> AppResult<PublicAccountStore> {
    Ok(remove_account(&id)?.into())
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct MsAuthFinishedEvent {
    ok: bool,
    store: Option<PublicAccountStore>,
    error: Option<String>,
}

#[tauri::command]
async fn ms_live_login(app: AppHandle) -> AppResult<()> {
    if let Some(existing) = app.get_webview_window("ms-login") {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url: tauri::Url = microsoft_live_auth_url()
        .parse()
        .map_err(|e| error::LauncherError::Message(format!("{e}")))?;

    let app_for_main = app.clone();
    app.run_on_main_thread(move || {
        let completed = Arc::new(AtomicBool::new(false));
        let completed_nav = Arc::clone(&completed);
        let completed_evt = Arc::clone(&completed);

        let app_nav = app_for_main.clone();
        let app_evt = app_for_main.clone();
        let app_load = app_for_main.clone();

        let webview_dir = config::default_data_dir().join("ms_webview");
        let built = WebviewWindowBuilder::new(&app_for_main, "ms-login", WebviewUrl::External(url))
            .title(i18n::tr("Вход в Microsoft - CubeX", "Microsoft Sign-In - CubeX"))
            .inner_size(480.0, 680.0)
            .center()
            .data_directory(webview_dir)
            .additional_browser_args("--disable-features=msSmartScreenProtection --disable-background-networking")
            .on_page_load(move |_, payload| {
                match payload.event() {
                    tauri::webview::PageLoadEvent::Started => {
                        let _ = app_load.emit("ms-auth-stage", i18n::tr("Загрузка страницы входа Microsoft...", "Loading Microsoft sign-in page..."));
                    }
                    tauri::webview::PageLoadEvent::Finished => {
                        let _ = app_load.emit("ms-auth-stage", i18n::tr("Страница загружена. Войдите в аккаунт Microsoft.", "Page loaded. Sign in to your Microsoft account."));
                    }
                }
            })
            .on_navigation(move |nav_url| {
                let s = nav_url.as_str();
                if s.starts_with(LIVE_REDIRECT_URI) {
                    if completed_nav.swap(true, Ordering::SeqCst) {
                        return false;
                    }

                    let code = nav_url
                        .query_pairs()
                        .find(|(k, _)| k == "code")
                        .map(|(_, v)| v.to_string());
                    let err_desc = nav_url
                        .query_pairs()
                        .find(|(k, _)| k == "error_description" || k == "error")
                        .map(|(_, v)| v.to_string());

                    let ah_close = app_nav.clone();
                    let _ = app_nav.run_on_main_thread(move || {
                        if let Some(w) = ah_close.get_webview_window("ms-login") {
                            let _ = w.close();
                        }
                        if let Some(main_w) = ah_close.get_webview_window("main") {
                            let _ = main_w.set_focus();
                        }
                    });

                    let ah = app_nav.clone();
                    if let Some(auth_code) = code {
                        let _ = ah.emit("ms-auth-stage", i18n::tr("Получаем профиль Minecraft...", "Fetching Minecraft profile..."));
                        tauri::async_runtime::spawn(async move {
                            match complete_microsoft_live_auth(&auth_code).await {
                                Ok(store) => {
                                    let _ = ah.emit(
                                        "ms-auth-finished",
                                        MsAuthFinishedEvent {
                                            ok: true,
                                            store: Some(store.into()),
                                            error: None,
                                        },
                                    );
                                }
                                Err(e) => {
                                    let _ = ah.emit(
                                        "ms-auth-finished",
                                        MsAuthFinishedEvent {
                                            ok: false,
                                            store: None,
                                            error: Some(e.to_string()),
                                        },
                                    );
                                }
                            }
                        });
                    } else {
                        let _ = ah.emit(
                            "ms-auth-finished",
                            MsAuthFinishedEvent {
                                ok: false,
                                store: None,
                                error: Some(err_desc.unwrap_or_else(|| i18n::tr("Вход отменён", "Sign-in cancelled").to_string())),
                            },
                        );
                    }
                    return false;
                }
                true
            })
            .build();

        match built {
            Ok(win) => {
                win.on_window_event(move |event| {
                    if matches!(event, tauri::WindowEvent::Destroyed) {
                        if let Some(main_win) = app_evt.get_webview_window("main") {
                            let _ = main_win.set_focus();
                        }
                        if !completed_evt.swap(true, Ordering::SeqCst) {
                            let _ = app_evt.emit(
                                "ms-auth-finished",
                                MsAuthFinishedEvent {
                                    ok: false,
                                    store: None,
                                    error: Some(i18n::tr("Вход отменён", "Sign-in cancelled").to_string()),
                                },
                            );
                        }
                    }
                });
            }
            Err(e) => {
                let _ = app_for_main.emit(
                    "ms-auth-finished",
                    MsAuthFinishedEvent {
                        ok: false,
                        store: None,
                        error: Some(e.to_string()),
                    },
                );
            }
        }
    })
    .map_err(|e| error::LauncherError::Message(e.to_string()))?;

    Ok(())
}

#[tauri::command]
async fn ms_live_cancel(app: AppHandle) {
    if let Some(w) = app.get_webview_window("ms-login") {
        let _ = w.close();
    }
}

#[tauri::command]
async fn ms_auth_start() -> AppResult<DeviceCodeInfo> {
    start_microsoft_device_auth().await
}

#[tauri::command]
async fn ms_auth_poll(device_code: String) -> AppResult<Option<PublicAccountStore>> {
    Ok(poll_microsoft_device_auth(&device_code).await?.map(Into::into))
}

#[tauri::command]
async fn get_capes(account_id: String) -> AppResult<Vec<MinecraftCape>> {
    get_minecraft_capes(&account_id).await
}

#[tauri::command]
async fn equip_cape(account_id: String, cape_id: Option<String>) -> AppResult<Vec<MinecraftCape>> {
    set_minecraft_cape(&account_id, cape_id.as_deref()).await
}

#[tauri::command]
fn import_local_instance_file(
    instance_id: String,
    project_type: String,
    src_path: String,
) -> AppResult<String> {
    copy_local_file_to_instance(&instance_id, &project_type, &src_path)
}

#[tauri::command]
fn import_local_server_content(
    id: String,
    content_kind: Option<String>,
    src_path: String,
) -> AppResult<String> {
    copy_local_file_to_server_content(&id, content_kind, &src_path)
}

#[tauri::command]
async fn update_inst_mods(instance_id: String) -> AppResult<u32> {
    let _ = create_instance_snapshot(&instance_id, None);
    update_instance_mods(&instance_id).await
}

#[tauri::command]
fn list_inst_snapshots(id: String) -> AppResult<Vec<InstanceSnapshot>> {
    list_instance_snapshots(&id)
}

#[tauri::command]
fn create_inst_snapshot(id: String, label: Option<String>) -> AppResult<InstanceSnapshot> {
    create_instance_snapshot(&id, label)
}

#[tauri::command]
fn restore_inst_snapshot(id: String, snapshot_id: String) -> AppResult<InstanceSnapshot> {
    restore_instance_snapshot(&id, &snapshot_id)
}

#[tauri::command]
fn delete_inst_snapshot(id: String, snapshot_id: String) -> AppResult<()> {
    delete_instance_snapshot(&id, &snapshot_id)
}

#[tauri::command]
fn server_inspect_lag(app: AppHandle, id: String) -> AppResult<ServerLagReport> {
    inspect_server_lag(&app, &id)
}

#[tauri::command]
async fn update_srv_content(id: String) -> AppResult<u32> {
    update_server_content(&id).await
}

#[tauri::command]
async fn change_skin(
    account_id: String,
    file_path: String,
    variant: String,
) -> AppResult<PublicAccountStore> {
    Ok(upload_minecraft_skin(&account_id, &file_path, &variant).await?.into())
}

#[tauri::command]
fn cancel_download(app: AppHandle, instance_id: String) {
    let state = app.state::<DownloadCancelState>();
    let guard = state.0.lock().unwrap();
    if let Some(flag) = guard.get(&instance_id) {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
async fn download_instance(app: AppHandle, instance_id: String) -> AppResult<Instance> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<DownloadCancelState>();
        state
            .0
            .lock()
            .unwrap()
            .insert(instance_id.clone(), Arc::clone(&cancel_flag));
    }

    let result = async {
        let mut inst = get_instance(&instance_id)?;
        emit_log(
            &app,
            &format!(
                "Подготовка сборки «{}» (Minecraft {})...",
                inst.name, inst.mc_version
            ),
        );
        let vanilla = ensure_vanilla_meta(&inst.mc_version).await?;
        let extra = ensure_loader_meta(
            Some(&app),
            &inst.mc_version,
            &inst.loader,
            inst.loader_version.as_deref(),
        )
        .await?;
        download_version_resources(&app, &vanilla, extra.as_ref(), Some(cancel_flag.clone()))
            .await?;
        inst.ready = true;
        save_instance(&inst)?;
        emit_log(&app, "Все файлы загружены. Сборка готова к запуску.");
        Ok(inst)
    }
    .await;

    {
        let state = app.state::<DownloadCancelState>();
        state.0.lock().unwrap().remove(&instance_id);
    }

    result
}

#[tauri::command]
async fn verify_instance(app: AppHandle, instance_id: String) -> AppResult<Instance> {
    emit_log(&app, "Проверка целостности файлов сборки...");
    download_instance(app, instance_id).await
}

#[tauri::command]
async fn play_instance(
    app: AppHandle,
    instance_id: String,
    quick_play_server: Option<String>,
) -> AppResult<()> {
    let account = get_active_account()?;
    let account = auth::ensure_valid_mc_account(account).await?;
    launch::launch_instance(&app, &instance_id, &account, quick_play_server).await
}

#[tauri::command]
async fn modrinth_search(
    query: String,
    project_type: String,
    mc_version: String,
    loader: ModLoader,
    offset: u32,
) -> AppResult<ModrinthSearchResult> {
    search_modrinth(&query, &project_type, &mc_version, &loader, offset).await
}

#[tauri::command]
async fn modrinth_install(
    instance_id: String,
    project_id: String,
    project_type: String,
) -> AppResult<String> {
    install_modrinth_project(&instance_id, &project_id, &project_type).await
}

#[tauri::command]
async fn modrinth_install_modpack(
    app: AppHandle,
    project_id: String,
    icon_url: Option<String>,
) -> AppResult<Instance> {
    let key = format!("modpack:{project_id}");
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<DownloadCancelState>();
        state
            .0
            .lock()
            .unwrap()
            .insert(key.clone(), Arc::clone(&cancel_flag));
    }
    let res = install_modrinth_modpack(
        Some(&app),
        &project_id,
        icon_url.as_deref(),
        Some(cancel_flag),
    )
    .await;
    {
        let state = app.state::<DownloadCancelState>();
        state.0.lock().unwrap().remove(&key);
    }
    res
}

#[tauri::command]
async fn curseforge_search(
    query: String,
    project_type: String,
    offset: u32,
) -> AppResult<ModrinthSearchResult> {
    search_curseforge(&query, &project_type, offset).await
}

#[tauri::command]
async fn curseforge_install(
    instance_id: String,
    project_id: String,
    project_type: String,
) -> AppResult<String> {
    install_curseforge_project(&instance_id, &project_id, &project_type).await
}

#[tauri::command]
async fn curseforge_install_modpack(
    app: AppHandle,
    project_id: String,
    icon_url: Option<String>,
) -> AppResult<Instance> {
    let key = format!("modpack:{project_id}");
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<DownloadCancelState>();
        state
            .0
            .lock()
            .unwrap()
            .insert(key.clone(), Arc::clone(&cancel_flag));
    }
    let res = install_curseforge_modpack(
        Some(&app),
        &project_id,
        icon_url.as_deref(),
        Some(cancel_flag),
    )
    .await;
    {
        let state = app.state::<DownloadCancelState>();
        state.0.lock().unwrap().remove(&key);
    }
    res
}

#[tauri::command]
fn list_inst_worlds(id: String) -> AppResult<Vec<String>> {
    list_instance_worlds(&id)
}

#[tauri::command]
fn create_inst_backup(id: String, world_name: String) -> AppResult<InstanceBackupEntry> {
    create_instance_world_backup(&id, &world_name)
}

#[tauri::command]
fn list_inst_backups(id: String) -> AppResult<Vec<InstanceBackupEntry>> {
    list_instance_backups(&id)
}

#[tauri::command]
fn restore_inst_backup(id: String, filename: String) -> AppResult<()> {
    restore_instance_backup(&id, &filename)
}

#[tauri::command]
fn delete_inst_backup(id: String, filename: String) -> AppResult<()> {
    delete_instance_backup(&id, &filename)
}

#[tauri::command]
fn list_instance_content(
    instance_id: String,
    project_type: String,
) -> AppResult<Vec<InstalledFile>> {
    list_installed_content(&instance_id, &project_type)
}

#[tauri::command]
fn delete_instance_content(
    instance_id: String,
    project_type: String,
    filename: String,
) -> AppResult<()> {
    remove_installed_content(&instance_id, &project_type, &filename)
}

#[tauri::command]
async fn check_app_update() -> AppResult<UpdateCheckResult> {
    check_github_update().await
}

#[tauri::command]
async fn install_app_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> AppResult<()> {
    download_and_run_update(&download_url, &asset_name).await?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn get_custom_covers() -> AppResult<Vec<CustomCover>> {
    list_custom_covers()
}

#[tauri::command]
fn upload_custom_cover(data_url: String) -> AppResult<CustomCover> {
    save_custom_cover(&data_url)
}

#[tauri::command]
fn delete_custom_cover(id: String) -> AppResult<()> {
    remove_custom_cover(&id)
}

#[tauri::command]
fn set_server_cover(id: String, cover: Option<String>) -> AppResult<ServerConfig> {
    update_server_cover(&id, cover)
}

#[tauri::command]
fn get_pc_specs() -> SystemSpecs {
    get_system_specs()
}

#[tauri::command]
fn get_disk_free_gb(path: Option<String>) -> u32 {
    let p = path.filter(|s| !s.trim().is_empty()).map(std::path::PathBuf::from);
    get_free_disk_gb_for_path(p.as_deref())
}

#[tauri::command]
async fn list_server_core_versions(
    core: ServerCore,
    mc_version: String,
) -> AppResult<Vec<LoaderVersionEntry>> {
    fetch_server_core_versions(&core, &mc_version).await
}

#[tauri::command]
fn get_servers() -> AppResult<Vec<ServerConfig>> {
    list_servers()
}

#[tauri::command]
fn create_new_server(req: CreateServerRequest) -> AppResult<ServerConfig> {
    create_server(req)
}

#[tauri::command]
async fn setup_server_core(app: AppHandle, server_id: String) -> AppResult<ServerConfig> {
    let key = format!("server:{server_id}");
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<DownloadCancelState>();
        state
            .0
            .lock()
            .unwrap()
            .insert(key.clone(), Arc::clone(&cancel_flag));
    }
    let res = prepare_server_core(&app, &server_id, Some(Arc::clone(&cancel_flag))).await;
    {
        let state = app.state::<DownloadCancelState>();
        state.0.lock().unwrap().remove(&key);
    }
    if res.is_err() && cancel_flag.load(Ordering::Relaxed) {
        let _ = delete_server(&app, &server_id);
    }
    res
}

#[tauri::command]
async fn switch_server_core(
    app: AppHandle,
    server_id: String,
    core: ServerCore,
    mc_version: String,
    core_version: Option<String>,
) -> AppResult<ServerConfig> {
    change_server_core(&app, &server_id, core, mc_version, core_version).await
}

#[tauri::command]
fn remove_server(app: AppHandle, id: String) -> AppResult<()> {
    delete_server(&app, &id)
}

#[tauri::command]
fn accept_server_eula(id: String) -> AppResult<ServerConfig> {
    sign_server_eula(&id)
}

#[tauri::command]
fn open_server_folder(id: String) -> AppResult<()> {
    let srv = get_server(&id)?;
    tauri_plugin_opener::open_path(srv.path, None::<&str>)
        .map_err(|e| error::LauncherError::Message(e.to_string()))
}

#[tauri::command]
async fn run_server(app: AppHandle, id: String) -> AppResult<()> {
    start_server(&app, &id).await
}

#[tauri::command]
fn halt_server(app: AppHandle, id: String, force: bool) -> AppResult<()> {
    stop_server(&app, &id, force)
}

#[tauri::command]
fn server_console_cmd(app: AppHandle, id: String, command: String) -> AppResult<()> {
    send_server_command(&app, &id, &command)
}

#[tauri::command]
fn fetch_server_logs(app: AppHandle, id: String) -> AppResult<Vec<String>> {
    get_server_logs(&app, &id)
}

#[tauri::command]
fn fetch_server_metrics(app: AppHandle, id: String) -> AppResult<ServerMetrics> {
    get_server_metrics(&app, &id)
}

#[tauri::command]
fn read_server_props(id: String) -> AppResult<ServerProperties> {
    get_server_properties(&id)
}

#[tauri::command]
fn write_server_props(id: String, props: ServerProperties) -> AppResult<ServerConfig> {
    save_server_properties(&id, props)
}

#[tauri::command]
fn server_list_files(id: String, rel_path: String) -> AppResult<Vec<ServerFileEntry>> {
    let srv = get_server(&id)?;
    list_dir_entries(&srv.path, &rel_path)
}

#[tauri::command]
fn server_read_file(id: String, rel_path: String) -> AppResult<String> {
    let srv = get_server(&id)?;
    read_text_file(&srv.path, &rel_path)
}

#[tauri::command]
fn server_write_file(id: String, rel_path: String, content: String) -> AppResult<()> {
    let srv = get_server(&id)?;
    write_text_file(&srv.path, &rel_path, &content)
}

#[tauri::command]
fn server_create_folder(id: String, rel_path: String) -> AppResult<()> {
    let srv = get_server(&id)?;
    create_folder(&srv.path, &rel_path)
}

#[tauri::command]
fn server_delete_file(id: String, rel_path: String) -> AppResult<()> {
    let srv = get_server(&id)?;
    delete_entry(&srv.path, &rel_path)
}

#[tauri::command]
fn server_upload_file(id: String, rel_dir: String, src_path: String) -> AppResult<()> {
    let srv = get_server(&id)?;
    copy_into_server(&srv.path, &rel_dir, &src_path)
}

#[tauri::command]
fn export_mrpack(id: String, dest_path: String) -> AppResult<()> {
    export_instance_mrpack(&id, std::path::Path::new(&dest_path))
}

#[tauri::command]
async fn import_mrpack(
    app: AppHandle,
    src_path: String,
    custom_name: Option<String>,
) -> AppResult<Instance> {
    import_instance_mrpack(
        Some(&app),
        std::path::Path::new(&src_path),
        custom_name,
        None,
        None,
    )
    .await
}

#[tauri::command]
async fn import_curseforge_zip(
    app: AppHandle,
    src_path: String,
    custom_name: Option<String>,
) -> AppResult<Instance> {
    import_instance_curseforge_zip(Some(&app), std::path::Path::new(&src_path), custom_name, None).await
}

#[tauri::command]
fn toggle_inst_content(
    instance_id: String,
    project_type: String,
    filename: String,
) -> AppResult<bool> {
    toggle_installed_content(&instance_id, &project_type, &filename)
}

#[tauri::command]
fn list_inst_screenshots(id: String) -> AppResult<Vec<ScreenshotEntry>> {
    list_instance_screenshots(&id)
}

#[tauri::command]
fn delete_inst_screenshot(id: String, filename: String) -> AppResult<()> {
    delete_instance_screenshot(&id, &filename)
}

#[tauri::command]
fn open_inst_screenshots_folder(id: String) -> AppResult<()> {
    let inst = get_instance(&id)?;
    let dir = inst.path.join("screenshots");
    std::fs::create_dir_all(&dir)?;
    tauri_plugin_opener::open_path(dir, None::<&str>)
        .map_err(|e| error::LauncherError::Message(e.to_string()))
}

#[tauri::command]
fn open_inst_world_folder(id: String, world_name: String) -> AppResult<()> {
    if !mojang::is_safe_segment(&world_name) {
        return Err(error::LauncherError::Message("Некорректное имя мира".to_string()));
    }
    let inst = get_instance(&id)?;
    let dir = inst.path.join("saves").join(world_name);
    if !dir.exists() {
        return Err(error::LauncherError::Message("Мир не найден".to_string()));
    }
    tauri_plugin_opener::open_path(dir, None::<&str>)
        .map_err(|e| error::LauncherError::Message(e.to_string()))
}

#[tauri::command]
fn delete_inst_world(id: String, world_name: String) -> AppResult<()> {
    delete_instance_world(&id, &world_name)
}

#[tauri::command]
fn server_update_resources(
    id: String,
    memory_mb: u32,
    cpu_threads: u32,
    disk_limit_gb: u32,
    jvm_args: String,
) -> AppResult<ServerConfig> {
    update_server_resources(&id, memory_mb, cpu_threads, disk_limit_gb, jvm_args)
}

#[tauri::command]
fn server_update_automation(
    id: String,
    auto_restart_on_crash: bool,
    scheduled_restart_minutes: u32,
) -> AppResult<ServerConfig> {
    update_server_automation(&id, auto_restart_on_crash, scheduled_restart_minutes)
}

#[tauri::command]
fn server_create_backup(id: String, label: Option<String>) -> AppResult<ServerBackupEntry> {
    create_server_backup(&id, label.as_deref())
}

#[tauri::command]
fn server_list_backups(id: String) -> AppResult<Vec<ServerBackupEntry>> {
    list_server_backups(&id)
}

#[tauri::command]
fn server_restore_backup(app: AppHandle, id: String, filename: String) -> AppResult<()> {
    restore_server_backup(&app, &id, &filename)
}

#[tauri::command]
fn server_delete_backup(id: String, filename: String) -> AppResult<()> {
    delete_server_backup(&id, &filename)
}

#[tauri::command]
async fn server_search_content(
    id: String,
    query: String,
    offset: u32,
    content_kind: Option<String>,
) -> AppResult<ModrinthSearchResult> {
    search_server_content(&id, &query, offset, content_kind).await
}

#[tauri::command]
async fn server_install_content(
    id: String,
    project_id: String,
    content_kind: Option<String>,
) -> AppResult<String> {
    install_server_content(&id, &project_id, content_kind).await
}

#[tauri::command]
fn server_list_content(
    id: String,
    content_kind: Option<String>,
) -> AppResult<Vec<ServerContentFile>> {
    list_server_content(&id, content_kind)
}

#[tauri::command]
fn server_delete_content(
    id: String,
    filename: String,
    content_kind: Option<String>,
) -> AppResult<()> {
    remove_server_content(&id, &filename, content_kind)
}

#[tauri::command]
async fn server_network_info(app: AppHandle, id: String) -> AppResult<NetworkInfo> {
    let info = get_network_info(&app, &id)?;
    if info.active_forwards.is_empty() && info.config.ports.iter().any(|p| p.open && p.listen_port != p.target_port) {
        return sync_server_firewall(&app, &id).await;
    }
    Ok(info)
}

#[tauri::command]
async fn server_update_firewall(
    app: AppHandle,
    id: String,
    config: FirewallConfig,
) -> AppResult<NetworkInfo> {
    update_firewall_config(&app, &id, config).await
}

#[tauri::command]
async fn server_add_fw_port(
    app: AppHandle,
    id: String,
    listen_port: u16,
    target_port: u16,
    protocol: String,
    note: String,
) -> AppResult<NetworkInfo> {
    add_firewall_port_rule(&app, &id, listen_port, target_port, protocol, note).await
}

#[tauri::command]
async fn server_add_fw_ip(
    app: AppHandle,
    id: String,
    ip: String,
    action: String,
    note: String,
) -> AppResult<NetworkInfo> {
    add_firewall_ip_rule(&app, &id, ip, action, note).await
}

#[tauri::command]
fn get_running_servers(app: AppHandle) -> Vec<String> {
    let mgr = app.state::<ServerManagerState>();
    let guard = mgr.0.lock().unwrap();
    guard.keys().cloned().collect()
}

#[tauri::command]
fn create_client_from_server(
    server_id: String,
    custom_name: Option<String>,
) -> AppResult<servers::CreateFromServerResult> {
    servers::create_instance_from_server(&server_id, custom_name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(RunningState::default())
        .manage(DownloadCancelState::default())
        .manage(ServerManagerState::default())
        .manage(FirewallManagerState::default())
        .manage(discord::DiscordState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            network::warmup_lan_ip();
            use tauri::menu::{MenuBuilder, MenuItemBuilder};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

            let show_item = MenuItemBuilder::with_id("show", i18n::tr("Открыть CubeX", "Open CubeX")).build(app)?;
            let hide_item = MenuItemBuilder::with_id("hide", i18n::tr("Свернуть", "Minimize")).build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", i18n::tr("Выход", "Exit")).build(app)?;
            app.manage(TrayMenuState {
                show: show_item.clone(),
                hide: hide_item.clone(),
                quit: quit_item.clone(),
            });
            let tray_menu = MenuBuilder::new(app)
                .items(&[&show_item, &hide_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("CubeX")
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = ev
                    {
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(cfg) = load_config() {
                    if cfg.discord_rpc {
                        let d_state = app_handle.state::<discord::DiscordState>();
                        discord::update_presence(&d_state, true, i18n::tr("В меню лаунчера", "In launcher menu"), "CubeX Launcher");
                    }
                }
                preload_all_caches().await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            is_winter_season,
            get_system_memory,
            get_config,
            set_ui_lang,
            update_config,
            export_profile,
            import_profile,
            get_instances,
            create_new_instance,
            save_instance_changes,
            remove_instance,
            clone_existing_instance,
            export_mrpack,
            import_mrpack,
            import_curseforge_zip,
            toggle_inst_content,
            list_inst_screenshots,
            delete_inst_screenshot,
            open_inst_screenshots_folder,
            open_inst_world_folder,
            delete_inst_world,
            get_instance_log,
            get_running_instances,
            stop_instance,
            open_instance_folder,
            detect_java,
            list_mc_versions,
            list_loader_versions,
            list_supported_mc_for_loader,
            list_supported_mc_for_core,
            get_accounts,
            create_offline_account,
            select_account,
            delete_account,
            ms_live_login,
            ms_live_cancel,
            ms_auth_start,
            ms_auth_poll,
            change_skin,
            get_capes,
            equip_cape,
            update_inst_mods,
            list_inst_snapshots,
            create_inst_snapshot,
            restore_inst_snapshot,
            delete_inst_snapshot,
            server_inspect_lag,
            update_srv_content,
            import_local_instance_file,
            import_local_server_content,
            cancel_download,
            download_instance,
            verify_instance,
            play_instance,
            modrinth_search,
            modrinth_install,
            modrinth_install_modpack,
            curseforge_search,
            curseforge_install,
            curseforge_install_modpack,
            list_inst_worlds,
            create_inst_backup,
            list_inst_backups,
            restore_inst_backup,
            delete_inst_backup,
            list_instance_content,
            delete_instance_content,
            get_custom_covers,
            check_app_update,
            install_app_update,
            upload_custom_cover,
            delete_custom_cover,
            set_server_cover,
            get_pc_specs,
            get_disk_free_gb,
            list_server_core_versions,
            get_servers,
            create_new_server,
            setup_server_core,
            switch_server_core,
            remove_server,
            accept_server_eula,
            open_server_folder,
            run_server,
            halt_server,
            server_console_cmd,
            fetch_server_logs,
            fetch_server_metrics,
            read_server_props,
            write_server_props,
            server_list_files,
            server_read_file,
            server_write_file,
            server_create_folder,
            server_delete_file,
            server_upload_file,
            server_search_content,
            server_install_content,
            server_list_content,
            server_delete_content,
            server_update_resources,
            server_update_automation,
            server_create_backup,
            server_list_backups,
            server_restore_backup,
            server_delete_backup,
            server_network_info,
            server_update_firewall,
            server_add_fw_port,
            server_add_fw_ip,
            get_running_servers,
            create_client_from_server,
        ])
        .run(tauri::generate_context!())
        .expect("error while running cubex");
}

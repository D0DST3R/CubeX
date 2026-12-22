import { invoke } from "@tauri-apps/api/core";
import type {
  AccountStore,
  CustomCover,
  DeviceCodeInfo,
  FirewallConfig,
  GameOptions,
  InstanceBackupEntry,
  InstalledFile,
  InstanceSnapshot,
  ServerLagReport,
  Instance,
  JavaInstallation,
  LauncherConfig,
  LoaderVersionEntry,
  McVersionEntry,
  MinecraftCape,
  ModLoader,
  ModrinthSearchResult,
  NetworkInfo,
  ScreenshotEntry,
  ServerBackupEntry,
  ServerConfig,
  ServerCore,
  ServerFileEntry,
  ServerMetrics,
  ServerProperties,
  SystemSpecs,
  CreateFromServerResult,
  UpdateCheckResult,
} from "./types";

export const api = {
  isWinterSeason: () => invoke<boolean>("is_winter_season"),
  getSystemMemory: () => invoke<number>("get_system_memory"),
  getConfig: () => invoke<LauncherConfig>("get_config"),
  setUiLang: (lang: string) => invoke<void>("set_ui_lang", { lang }),
  updateConfig: (cfg: LauncherConfig) => invoke<LauncherConfig>("update_config", { cfg }),
  exportProfile: (destPath: string) => invoke<void>("export_profile", { destPath }),
  importProfile: (srcPath: string) => invoke<LauncherConfig>("import_profile", { srcPath }),

  getInstances: () => invoke<Instance[]>("get_instances"),
  createInstance: (req: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    customSettings: boolean;
    customDir: string | null;
    memoryMb: number | null;
    jvmArgs: string | null;
    javaPath: string | null;
    windowWidth: number | null;
    windowHeight: number | null;
    gameOptions: GameOptions | null;
    cover?: string | null;
  }) => invoke<Instance>("create_new_instance", { req }),

  updateInstance: (req: {
    id: string;
    name: string;
    customSettings: boolean;
    memoryMb: number | null;
    jvmArgs: string | null;
    javaPath: string | null;
    windowWidth: number | null;
    windowHeight: number | null;
    gameOptions: GameOptions | null;
    cover?: string | null;
    mcVersion?: string | null;
    loader?: ModLoader;
    loaderVersion?: string | null;
  }) => invoke<Instance>("save_instance_changes", { req }),

  removeInstance: (id: string) => invoke<void>("remove_instance", { id }),
  cloneInstance: (id: string) => invoke<Instance>("clone_existing_instance", { id }),
  exportMrpack: (id: string, destPath: string) =>
    invoke<void>("export_mrpack", { id, destPath }),
  importMrpack: (srcPath: string, customName: string | null) =>
    invoke<Instance>("import_mrpack", { srcPath, customName }),
  importCurseforgeZip: (srcPath: string, customName: string | null) =>
    invoke<Instance>("import_curseforge_zip", { srcPath, customName }),
  getInstanceLog: (id: string) => invoke<string>("get_instance_log", { id }),
  getRunningInstances: () => invoke<string[]>("get_running_instances"),
  stopInstance: (instanceId: string) => invoke<void>("stop_instance", { instanceId }),
  openFolder: (id: string) => invoke<void>("open_instance_folder", { id }),

  detectJava: () => invoke<JavaInstallation[]>("detect_java"),
  listMcVersions: () => invoke<McVersionEntry[]>("list_mc_versions"),
  listLoaderVersions: (loader: ModLoader, mcVersion: string) =>
    invoke<LoaderVersionEntry[]>("list_loader_versions", { loader, mcVersion }),
  listSupportedMcForLoader: (loader: ModLoader) =>
    invoke<string[]>("list_supported_mc_for_loader", { loader }),
  listSupportedMcForCore: (core: ServerCore) =>
    invoke<string[]>("list_supported_mc_for_core", { core }),

  getAccounts: () => invoke<AccountStore>("get_accounts"),
  createOfflineAccount: (username: string) =>
    invoke<AccountStore>("create_offline_account", { username }),
  selectAccount: (id: string) => invoke<AccountStore>("select_account", { id }),
  deleteAccount: (id: string) => invoke<AccountStore>("delete_account", { id }),

  msLiveLogin: () => invoke<void>("ms_live_login"),
  msLiveCancel: () => invoke<void>("ms_live_cancel"),
  msAuthStart: () => invoke<DeviceCodeInfo>("ms_auth_start"),
  msAuthPoll: (deviceCode: string) => invoke<AccountStore | null>("ms_auth_poll", { deviceCode }),

  changeSkin: (accountId: string, filePath: string, variant: string) =>
    invoke<AccountStore>("change_skin", { accountId, filePath, variant }),
  getCapes: (accountId: string) =>
    invoke<MinecraftCape[]>("get_capes", { accountId }),
  equipCape: (accountId: string, capeId: string | null) =>
    invoke<MinecraftCape[]>("equip_cape", { accountId, capeId }),
  updateInstMods: (instanceId: string) =>
    invoke<number>("update_inst_mods", { instanceId }),
  listInstSnapshots: (id: string) =>
    invoke<InstanceSnapshot[]>("list_inst_snapshots", { id }),
  createInstSnapshot: (id: string, label?: string | null) =>
    invoke<InstanceSnapshot>("create_inst_snapshot", { id, label: label ?? null }),
  restoreInstSnapshot: (id: string, snapshotId: string) =>
    invoke<InstanceSnapshot>("restore_inst_snapshot", { id, snapshotId }),
  deleteInstSnapshot: (id: string, snapshotId: string) =>
    invoke<void>("delete_inst_snapshot", { id, snapshotId }),
  serverInspectLag: (id: string) =>
    invoke<ServerLagReport>("server_inspect_lag", { id }),
  updateSrvContent: (id: string) =>
    invoke<number>("update_srv_content", { id }),
  importLocalInstanceFile: (
    instanceId: string,
    projectType: "mod" | "resourcepack" | "shader",
    srcPath: string
  ) =>
    invoke<string>("import_local_instance_file", {
      instanceId,
      projectType,
      srcPath,
    }),
  importLocalServerContent: (
    id: string,
    contentKind: string | null,
    srcPath: string
  ) =>
    invoke<string>("import_local_server_content", {
      id,
      contentKind,
      srcPath,
    }),

  cancelDownload: (instanceId: string) =>
    invoke<void>("cancel_download", { instanceId }),
  downloadInstance: (instanceId: string) =>
    invoke<Instance>("download_instance", { instanceId }),
  verifyInstance: (instanceId: string) =>
    invoke<Instance>("verify_instance", { instanceId }),
  playInstance: (instanceId: string, quickPlayServer: string | null = null) =>
    invoke<void>("play_instance", { instanceId, quickPlayServer }),

  modrinthSearch: (
    query: string,
    projectType: "mod" | "resourcepack" | "shader" | "modpack",
    mcVersion: string,
    loader: ModLoader,
    offset = 0
  ) =>
    invoke<ModrinthSearchResult>("modrinth_search", {
      query,
      projectType,
      mcVersion,
      loader,
      offset,
    }),

  modrinthInstallModpack: (projectId: string, iconUrl?: string | null) =>
    invoke<Instance>("modrinth_install_modpack", {
      projectId,
      iconUrl: iconUrl ?? null,
    }),

  modrinthInstall: (
    instanceId: string,
    projectId: string,
    projectType: "mod" | "resourcepack" | "shader"
  ) =>
    invoke<string>("modrinth_install", {
      instanceId,
      projectId,
      projectType,
    }),

  curseforgeSearch: (
    query: string,
    projectType: "mod" | "resourcepack" | "shader" | "modpack",
    offset = 0
  ) =>
    invoke<ModrinthSearchResult>("curseforge_search", {
      query,
      projectType,
      offset,
    }),

  curseforgeInstallModpack: (projectId: string, iconUrl?: string | null) =>
    invoke<Instance>("curseforge_install_modpack", {
      projectId,
      iconUrl: iconUrl ?? null,
    }),

  curseforgeInstall: (
    instanceId: string,
    projectId: string,
    projectType: "mod" | "resourcepack" | "shader"
  ) =>
    invoke<string>("curseforge_install", {
      instanceId,
      projectId,
      projectType,
    }),

  listInstWorlds: (id: string) => invoke<string[]>("list_inst_worlds", { id }),
  createInstBackup: (id: string, worldName: string) =>
    invoke<InstanceBackupEntry>("create_inst_backup", { id, worldName }),
  listInstBackups: (id: string) =>
    invoke<InstanceBackupEntry[]>("list_inst_backups", { id }),
  restoreInstBackup: (id: string, filename: string) =>
    invoke<void>("restore_inst_backup", { id, filename }),
  deleteInstBackup: (id: string, filename: string) =>
    invoke<void>("delete_inst_backup", { id, filename }),
  toggleInstContent: (
    instanceId: string,
    projectType: "mod" | "resourcepack" | "shader",
    filename: string
  ) =>
    invoke<boolean>("toggle_inst_content", {
      instanceId,
      projectType,
      filename,
    }),
  listInstScreenshots: (id: string) =>
    invoke<ScreenshotEntry[]>("list_inst_screenshots", { id }),
  deleteInstScreenshot: (id: string, filename: string) =>
    invoke<void>("delete_inst_screenshot", { id, filename }),
  openInstScreenshotsFolder: (id: string) =>
    invoke<void>("open_inst_screenshots_folder", { id }),
  openInstWorldFolder: (id: string, worldName: string) =>
    invoke<void>("open_inst_world_folder", { id, worldName }),
  deleteInstWorld: (id: string, worldName: string) =>
    invoke<void>("delete_inst_world", { id, worldName }),

  listInstanceContent: (
    instanceId: string,
    projectType: "mod" | "resourcepack" | "shader"
  ) =>
    invoke<InstalledFile[]>("list_instance_content", {
      instanceId,
      projectType,
    }),

  deleteInstanceContent: (
    instanceId: string,
    projectType: "mod" | "resourcepack" | "shader",
    filename: string
  ) =>
    invoke<void>("delete_instance_content", {
      instanceId,
      projectType,
      filename,
    }),

  getCustomCovers: () => invoke<CustomCover[]>("get_custom_covers"),
  checkAppUpdate: () => invoke<UpdateCheckResult>("check_app_update"),
  installAppUpdate: (downloadUrl: string, assetName: string) =>
    invoke<void>("install_app_update", { downloadUrl, assetName }),
  uploadCustomCover: (dataUrl: string) =>
    invoke<CustomCover>("upload_custom_cover", { dataUrl }),
  deleteCustomCover: (id: string) =>
    invoke<void>("delete_custom_cover", { id }),
  setServerCover: (id: string, cover: string | null) =>
    invoke<ServerConfig>("set_server_cover", { id, cover }),
  getPcSpecs: () => invoke<SystemSpecs>("get_pc_specs"),
  getDiskFreeGb: (path: string | null) =>
    invoke<number>("get_disk_free_gb", { path }),
  listServerCoreVersions: (core: ServerCore, mcVersion: string) =>
    invoke<LoaderVersionEntry[]>("list_server_core_versions", {
      core,
      mcVersion,
    }),
  getServers: () => invoke<ServerConfig[]>("get_servers"),
  createServer: (req: {
    name: string;
    mcVersion: string;
    core: ServerCore;
    coreVersion: string | null;
    memoryMb: number;
    cpuThreads: number;
    gpuMode: string;
    diskLimitGb: number;
    eulaAccepted: boolean;
    port: number;
    customDir: string | null;
    cover?: string | null;
  }) => invoke<ServerConfig>("create_new_server", { req }),
  setupServerCore: (serverId: string) =>
    invoke<ServerConfig>("setup_server_core", { serverId }),
  switchServerCore: (
    serverId: string,
    core: ServerCore,
    mcVersion: string,
    coreVersion: string | null
  ) =>
    invoke<ServerConfig>("switch_server_core", {
      serverId,
      core,
      mcVersion,
      coreVersion,
    }),
  removeServer: (id: string) => invoke<void>("remove_server", { id }),
  acceptServerEula: (id: string) => invoke<ServerConfig>("accept_server_eula", { id }),
  openServerFolder: (id: string) => invoke<void>("open_server_folder", { id }),
  runServer: (id: string) => invoke<void>("run_server", { id }),
  haltServer: (id: string, force: boolean) =>
    invoke<void>("halt_server", { id, force }),
  serverConsoleCmd: (id: string, command: string) =>
    invoke<void>("server_console_cmd", { id, command }),
  fetchServerLogs: (id: string) => invoke<string[]>("fetch_server_logs", { id }),
  fetchServerMetrics: (id: string) =>
    invoke<ServerMetrics>("fetch_server_metrics", { id }),
  readServerProps: (id: string) => invoke<ServerProperties>("read_server_props", { id }),
  writeServerProps: (id: string, props: ServerProperties) =>
    invoke<ServerConfig>("write_server_props", { id, props }),
  serverListFiles: (id: string, relPath: string) =>
    invoke<ServerFileEntry[]>("server_list_files", { id, relPath }),
  serverReadFile: (id: string, relPath: string) =>
    invoke<string>("server_read_file", { id, relPath }),
  serverWriteFile: (id: string, relPath: string, content: string) =>
    invoke<void>("server_write_file", { id, relPath, content }),
  serverCreateFolder: (id: string, relPath: string) =>
    invoke<void>("server_create_folder", { id, relPath }),
  serverDeleteFile: (id: string, relPath: string) =>
    invoke<void>("server_delete_file", { id, relPath }),
  serverUploadFile: (id: string, relDir: string, srcPath: string) =>
    invoke<void>("server_upload_file", { id, relDir, srcPath }),
  serverSearchContent: (
    id: string,
    query: string,
    offset = 0,
    contentKind: string | null = null
  ) =>
    invoke<ModrinthSearchResult>("server_search_content", {
      id,
      query,
      offset,
      contentKind,
    }),
  serverInstallContent: (
    id: string,
    projectId: string,
    contentKind: string | null = null
  ) =>
    invoke<string>("server_install_content", { id, projectId, contentKind }),
  serverListContent: (id: string, contentKind: string | null = null) =>
    invoke<InstalledFile[]>("server_list_content", { id, contentKind }),
  serverDeleteContent: (
    id: string,
    filename: string,
    contentKind: string | null = null
  ) =>
    invoke<void>("server_delete_content", { id, filename, contentKind }),
  serverUpdateResources: (
    id: string,
    memoryMb: number,
    cpuThreads: number,
    diskLimitGb: number,
    jvmArgs: string
  ) =>
    invoke<ServerConfig>("server_update_resources", {
      id,
      memoryMb,
      cpuThreads,
      diskLimitGb,
      jvmArgs,
    }),
  serverUpdateAutomation: (
    id: string,
    autoRestartOnCrash: boolean,
    scheduledRestartMinutes: number
  ) =>
    invoke<ServerConfig>("server_update_automation", {
      id,
      autoRestartOnCrash,
      scheduledRestartMinutes,
    }),
  serverCreateBackup: (id: string, label: string | null = null) =>
    invoke<ServerBackupEntry>("server_create_backup", { id, label }),
  serverListBackups: (id: string) =>
    invoke<ServerBackupEntry[]>("server_list_backups", { id }),
  serverRestoreBackup: (id: string, filename: string) =>
    invoke<void>("server_restore_backup", { id, filename }),
  serverDeleteBackup: (id: string, filename: string) =>
    invoke<void>("server_delete_backup", { id, filename }),
  serverNetworkInfo: (id: string) => invoke<NetworkInfo>("server_network_info", { id }),
  serverUpdateFirewall: (id: string, config: FirewallConfig) =>
    invoke<NetworkInfo>("server_update_firewall", { id, config }),
  serverAddFwPort: (
    id: string,
    listenPort: number,
    targetPort: number,
    protocol: string,
    note: string
  ) =>
    invoke<NetworkInfo>("server_add_fw_port", {
      id,
      listenPort,
      targetPort,
      protocol,
      note,
    }),
  serverAddFwIp: (id: string, ip: string, action: string, note: string) =>
    invoke<NetworkInfo>("server_add_fw_ip", { id, ip, action, note }),
  getRunningServers: () => invoke<string[]>("get_running_servers"),
  createClientFromServer: (serverId: string, customName?: string | null) =>
    invoke<CreateFromServerResult>("create_client_from_server", {
      serverId,
      customName: customName ?? null,
    }),
};

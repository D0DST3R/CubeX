export type ModLoader = "vanilla" | "fabric" | "forge" | "neoforge" | "quilt";

export interface GameOptions {
  lang: string;
  renderDistance: number;
  simulationDistance: number;
  maxFps: number;
  fov: number;
  guiScale: number;
  fullscreen: boolean;
  enableVsync: boolean;
  graphicsMode: number;
  renderClouds: string;
  particles: number;
  entityShadows: boolean;
  bobView: boolean;
  autoJump: boolean;
  gamma: number;
  mipmapLevels: number;
  biomeBlendRadius: number;
  ao: boolean;
  entityDistanceScaling: number;
  mouseSensitivity: number;
  rawMouseInput: boolean;
  showSubtitles: boolean;
  darknessEffectScale: number;
  soundMaster: number;
  soundMusic: number;
  soundHostile: number;
  soundPlayers: number;
  soundWeather: number;
  soundBlock: number;
  soundAmbient: number;
}

export interface LauncherConfig {
  instancesDir: string;
  memoryMb: number;
  javaPath: string | null;
  jvmArgs: string;
  windowWidth: number;
  windowHeight: number;
  closeOnLaunch: boolean;
  msClientId: string;
  language?: string | null;
  discordRpc?: boolean;
  gameOptions: GameOptions;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
}

export interface Instance {
  id: string;
  name: string;
  path: string;
  mcVersion: string;
  loader: ModLoader;
  loaderVersion: string | null;
  customSettings: boolean;
  memoryMb: number | null;
  jvmArgs: string | null;
  javaPath: string | null;
  windowWidth: number | null;
  windowHeight: number | null;
  gameOptions: GameOptions | null;
  createdAt: string;
  lastPlayed: string | null;
  playTimeSeconds?: number;
  ready: boolean;
  cover?: string | null;
}

export interface CustomCover {
  id: string;
  dataUrl: string;
}

export interface JavaInstallation {
  path: string;
  version: string;
  major: number;
}

export interface McVersionEntry {
  id: string;
  type: string;
  url: string;
  releaseTime: string;
}

export interface LoaderVersionEntry {
  version: string;
  stable: boolean;
}

export type AccountType = "offline" | "microsoft";

export interface Account {
  id: string;
  username: string;
  uuid: string;
  accountType: AccountType;
  skinUrl: string | null;
  skinVariant: string | null;
}

export interface AccountStore {
  activeId: string | null;
  accounts: Account[];
}

export interface MinecraftCape {
  id: string;
  state: string;
  url: string;
  alias: string;
}

export interface DeviceCodeInfo {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface LaunchProgressEvent {
  stage: string;
  current: number;
  total: number;
}

export interface DownloadLogEvent {
  message: string;
}

export interface ModrinthHit {
  projectId: string;
  title: string;
  description: string;
  iconUrl: string | null;
  author: string;
  downloads: number;
  projectType: string;
}

export interface ModrinthSearchResult {
  hits: ModrinthHit[];
  totalHits: number;
}

export interface InstalledFile {
  filename: string;
  sizeBytes: number;
  disabled?: boolean;
}

export interface InstanceSnapshot {
  id: string;
  label: string;
  createdAt: string;
  modCount: number;
  sizeMb: number;
}

export interface RegionInfo {
  dimension: string;
  filename: string;
  sizeMb: number;
  centerX: number;
  centerZ: number;
}

export interface ServerLagReport {
  regionFiles: RegionInfo[];
  totalWorldMb: number;
  overloadWarnings: string[];
  lastTps: string | null;
  sparkPresent: boolean;
  recommendations: string[];
}

export interface ScreenshotEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  dataUrl: string;
}

export type ServerCore =
  | "vanilla"
  | "paper"
  | "purpur"
  | "folia"
  | "leaf"
  | "fabric"
  | "quilt"
  | "forge"
  | "neoforge"
  | "arclight"
  | "catserver";

export interface ServerConfig {
  id: string;
  name: string;
  path: string;
  mcVersion: string;
  core: ServerCore;
  coreVersion: string | null;
  memoryMb: number;
  cpuThreads: number;
  gpuMode: string;
  diskLimitGb: number;
  jvmArgs?: string;
  eulaAccepted: boolean;
  port: number;
  createdAt: string;
  ready: boolean;
  cover?: string | null;
  autoRestartOnCrash?: boolean;
  scheduledRestartMinutes?: number;
}

export interface ServerBackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface InstanceBackupEntry {
  filename: string;
  worldName: string;
  sizeBytes: number;
  createdAt: string;
}

export interface SystemSpecs {
  totalRamMb: number;
  cpuThreads: number;
  gpuName: string;
  freeDiskGb: number;
}

export interface ServerMetrics {
  running: boolean;
  pid: number | null;
  cpuPercent: number;
  ramUsedMb: number;
  diskUsedMb: number;
  uptimeSec: number;
  onlinePlayers: string[];
}

export interface ServerProperties {
  motd: string;
  serverPort: number;
  serverIp: string;
  maxPlayers: number;
  gamemode: string;
  difficulty: string;
  hardcore: boolean;
  forceGamemode: boolean;
  onlineMode: boolean;
  whiteList: boolean;
  enforceWhitelist: boolean;
  pvp: boolean;
  allowNether: boolean;
  allowFlight: boolean;
  spawnProtection: number;
  spawnMonsters: boolean;
  spawnAnimals: boolean;
  spawnNpcs: boolean;
  viewDistance: number;
  simulationDistance: number;
  entityBroadcastRangePercentage: number;
  levelName: string;
  levelSeed: string;
  levelType: string;
  generatorSettings: string;
  generateStructures: boolean;
  maxWorldSize: number;
  enableCommandBlock: boolean;
  opPermissionLevel: number;
  functionPermissionLevel: number;
  playerIdleTimeout: number;
  networkCompressionThreshold: number;
  maxTickTime: number;
  rateLimit: number;
  preventProxyConnections: boolean;
  enforceSecureProfile: boolean;
  hideOnlinePlayers: boolean;
  enableStatus: boolean;
  acceptsTransfers: boolean;
  enableRcon: boolean;
  rconPort: number;
  rconPassword: string;
  enableQuery: boolean;
  queryPort: number;
  resourcePack: string;
  resourcePackPrompt: string;
  resourcePackSha1: string;
  requireResourcePack: boolean;
  broadcastConsoleToOps: boolean;
  broadcastRconToOps: boolean;
  logIps: boolean;
  syncChunkWrites: boolean;
}

export interface ServerFileEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  sizeBytes: number;
}

export interface FirewallPortRule {
  id: string;
  listenPort: number;
  targetPort: number;
  protocol: string;
  open: boolean;
  note: string;
}

export interface FirewallIpRule {
  id: string;
  ip: string;
  action: "allow" | "block";
  note: string;
}

export interface FirewallConfig {
  enabled: boolean;
  defaultPolicy: "allow" | "deny";
  ports: FirewallPortRule[];
  ipRules: FirewallIpRule[];
}

export interface NetworkInfo {
  localIp: string;
  config: FirewallConfig;
  activeForwards: number[];
  allowedCount: number;
  blockedCount: number;
  recentEvents: string[];
}

export const DEFAULT_GAME_OPTIONS: GameOptions = {
  lang: "ru_ru",
  renderDistance: 12,
  simulationDistance: 10,
  maxFps: 120,
  fov: 0,
  guiScale: 0,
  fullscreen: false,
  enableVsync: true,
  graphicsMode: 1,
  renderClouds: "true",
  particles: 0,
  entityShadows: true,
  bobView: true,
  autoJump: false,
  gamma: 0.5,
  mipmapLevels: 4,
  biomeBlendRadius: 2,
  ao: true,
  entityDistanceScaling: 1,
  mouseSensitivity: 0.5,
  rawMouseInput: true,
  showSubtitles: false,
  darknessEffectScale: 1,
  soundMaster: 1,
  soundMusic: 0.5,
  soundHostile: 1,
  soundPlayers: 1,
  soundWeather: 1,
  soundBlock: 1,
  soundAmbient: 1,
};

export interface CreateFromServerResult {
  instance: Instance;
  copiedMods: number;
}

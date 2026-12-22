import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  Archive,
  Camera,
  Clock,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  MoreVertical,
  Package,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  DEFAULT_GAME_OPTIONS,
  type CustomCover,
  type DownloadLogEvent,
  type GameOptions,
  type Instance,
  type InstanceBackupEntry,
  type LaunchProgressEvent,
  type LauncherConfig,
  type LoaderVersionEntry,
  type McVersionEntry,
  type ModLoader,
  type ScreenshotEntry,
} from "../types";
import { CoverPicker } from "./CoverPicker";
import { ModrinthModal } from "./ModrinthModal";
import { OptionsEditor } from "./OptionsEditor";
import { resolveCoverUrl } from "../utils/covers";
import { analyzeCrashLog } from "../utils/crashAnalyzer";
import { useFileDrop } from "../utils/useDragDrop";
import { useLang } from "../i18n";

interface Props {
  config: LauncherConfig;
  totalRamMb: number;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LOADERS: { id: ModLoader; label: string }[] = [
  { id: "vanilla", label: "Vanilla" },
  { id: "fabric", label: "Fabric" },
  { id: "quilt", label: "Quilt" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
];

export function InstancesView({ config, totalRamMb, onNotify }: Props) {
  const { lang, tr } = useLang();
  const [instances, setInstances] = useState<Instance[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [launchingIds, setLaunchingIds] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    maxHeight: number;
    width: number;
  } | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [downloadLogs, setDownloadLogs] = useState<string[]>([]);
  const [progress, setProgress] = useState<LaunchProgressEvent | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const downloadCancelledRef = useRef(false);

  const [logModalInstanceId, setLogModalInstanceId] = useState<string | null>(null);
  const [logModalTitle, setLogModalTitle] = useState<string | null>(null);
  const [logModalContent, setLogModalContent] = useState<string>("");
  const liveLogEndRef = useRef<HTMLDivElement | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Instance | null>(null);
  const [contentInstance, setContentInstance] = useState<Instance | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Instance | null>(null);
  const [backupInstance, setBackupInstance] = useState<Instance | null>(null);
  const [instWorlds, setInstWorlds] = useState<string[]>([]);
  const [instBackups, setInstBackups] = useState<InstanceBackupEntry[]>([]);
  const [instBackupBusy, setInstBackupBusy] = useState(false);

  const [screenshotInstance, setScreenshotInstance] = useState<Instance | null>(null);
  const [screenshots, setScreenshots] = useState<ScreenshotEntry[]>([]);
  const [previewShot, setPreviewShot] = useState<ScreenshotEntry | null>(null);

  const [mcVersions, setMcVersions] = useState<McVersionEntry[]>([]);
  const [supportedMcSet, setSupportedMcSet] = useState<Set<string> | null>(null);
  const [onlyReleases, setOnlyReleases] = useState(true);
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionEntry[]>([]);
  const [loadingLoaders, setLoadingLoaders] = useState(false);

  const [name, setName] = useState("");
  const [mcVersion, setMcVersion] = useState("1.21.4");
  const [loader, setLoader] = useState<ModLoader>("vanilla");
  const [loaderVersion, setLoaderVersion] = useState<string>("");
  const [customDir, setCustomDir] = useState<string>("");
  const [customSettings, setCustomSettings] = useState(false);
  const [memoryMb, setMemoryMb] = useState(config.memoryMb);
  const [jvmArgs, setJvmArgs] = useState(config.jvmArgs);
  const [javaPath, setJavaPath] = useState(config.javaPath ?? "");
  const [windowWidth, setWindowWidth] = useState(config.windowWidth);
  const [windowHeight, setWindowHeight] = useState(config.windowHeight);
  const [gameOptions, setGameOptions] = useState<GameOptions>({ ...config.gameOptions });
  const [cover, setCover] = useState<string | null>(null);
  const [customCovers, setCustomCovers] = useState<CustomCover[]>([]);

  const loadInstances = async () => {
    try {
      const list = await api.getInstances();
      setInstances(list);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setLoading(false);
    }
  };

  const openLogViewer = async (instId: string, title: string) => {
    try {
      const text = await api.getInstanceLog(instId);
      setLogModalInstanceId(instId);
      setLogModalTitle(title);
      setLogModalContent(text);
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  useEffect(() => {
    loadInstances();
    api.getCustomCovers().then(setCustomCovers).catch(() => {});
    api.getRunningInstances().then(setRunningIds).catch(() => {});

    const u1 = listen<LaunchProgressEvent>("launch-progress", (ev) => {
      setProgress(ev.payload);
    });
    const u2 = listen<DownloadLogEvent>("download-log", (ev) => {
      setDownloadLogs((prev) => [...prev, ev.payload.message]);
    });
    const u3 = listen<{ instanceId: string }>("instance-started", (ev) => {
      setRunningIds((prev) =>
        prev.includes(ev.payload.instanceId) ? prev : [...prev, ev.payload.instanceId]
      );
    });
    const u4 = listen<{ instanceId: string; exitCode: number }>("instance-exited", (ev) => {
      setRunningIds((prev) => prev.filter((id) => id !== ev.payload.instanceId));
      loadInstances();
      if (ev.payload.exitCode !== 0) {
        onNotify(tr(`Игра завершилась с ошибкой (код ${ev.payload.exitCode})`, `Game exited with error (code ${ev.payload.exitCode})`), true);
        openLogViewer(ev.payload.instanceId, tr("Лог ошибки запуска", "Launch error log"));
      }
    });
    const u5 = listen<{ instanceId: string; line: string }>("instance-log", (ev) => {
      setLogModalContent((prev) => {
        if (logModalInstanceIdRef.current !== ev.payload.instanceId) return prev;
        return prev ? `${prev}\n${ev.payload.line}` : ev.payload.line;
      });
    });

    return () => {
      u1.then((fn) => fn());
      u2.then((fn) => fn());
      u3.then((fn) => fn());
      u4.then((fn) => fn());
      u5.then((fn) => fn());
    };
  }, []);

  const logModalInstanceIdRef = useRef<string | null>(null);
  useEffect(() => {
    logModalInstanceIdRef.current = logModalInstanceId;
  }, [logModalInstanceId]);

  useEffect(() => {
    if (logModalTitle !== null) {
      liveLogEndRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [logModalContent, logModalTitle]);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    const handleScroll = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target && target.closest?.(".card-menu")) return;
      setOpenMenuId(null);
    };
    document.addEventListener("click", closeMenu);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("click", closeMenu);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, []);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [downloadLogs]);

  useEffect(() => {
    if ((!showCreate && !editing) || mcVersions.length > 0) return;
    api
      .listMcVersions()
      .then((list) => {
        setMcVersions(list);
        if (!editing) {
          const firstRel = list.find((v) => v.type === "release");
          if (firstRel) setMcVersion(firstRel.id);
        }
      })
      .catch((e) => onNotify(String(e), true));
  }, [showCreate, editing]);

  useEffect(() => {
    if (!showCreate && !editing) return;
    if (loader === "vanilla") {
      setLoaderVersions([]);
      setLoaderVersion("");
      setLoadingLoaders(false);
      return;
    }
    let active = true;
    setLoadingLoaders(true);
    setLoaderVersions([]);

    api
      .listLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (!active) return;
        setLoaderVersions(list);
        if (editing && editing.loader === loader && editing.loaderVersion && list.some((v) => v.version === editing.loaderVersion)) {
          setLoaderVersion(editing.loaderVersion);
        } else {
          const recommended = list.find((v) => v.stable) ?? list[0];
          setLoaderVersion(recommended?.version ?? "");
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoaderVersions([]);
        setLoaderVersion("");
        onNotify(tr(`Не удалось получить версии ${loader}: ${String(err)}`, `Failed to load ${loader} versions: ${String(err)}`), true);
      })
      .finally(() => {
        if (active) setLoadingLoaders(false);
      });

    return () => {
      active = false;
    };
  }, [showCreate, editing, loader, mcVersion]);

  const isDraggingMrpack = useFileDrop(
    !showCreate && !editing && !contentInstance && !backupInstance && !screenshotInstance && !downloadModalOpen,
    async (paths) => {
      const pack = paths.find((p) => {
        const low = p.toLowerCase();
        return low.endsWith(".mrpack") || low.endsWith(".zip");
      });
      if (!pack) return;
      try {
        const isCf = pack.toLowerCase().endsWith(".zip");
        onNotify(tr(isCf ? "Импорт модпака CurseForge (.zip)..." : "Импорт сборки .mrpack...", isCf ? "Importing CurseForge modpack (.zip)..." : "Importing .mrpack modpack..."));
        const created = isCf
          ? await api.importCurseforgeZip(pack, null)
          : await api.importMrpack(pack, null);
        await loadInstances();
        onNotify(tr(`Сборка «${created.name}» импортирована`, `Instance "${created.name}" imported`));
      } catch (err) {
        onNotify(String(err), true);
      }
    }
  );

  const openCreateModal = () => {
    setName("");
    setLoader("vanilla");
    setLoaderVersion("");
    setCustomDir("");
    setCustomSettings(false);
    setMemoryMb(config.memoryMb);
    setJvmArgs(config.jvmArgs);
    setJavaPath(config.javaPath ?? "");
    setWindowWidth(config.windowWidth);
    setWindowHeight(config.windowHeight);
    setGameOptions({ ...config.gameOptions });
    setCover(null);
    setShowCreate(true);
  };

  const openEditModal = (inst: Instance) => {
    setEditing(inst);
    setName(inst.name);
    setMcVersion(inst.mcVersion);
    setLoader(inst.loader);
    setLoaderVersion(inst.loaderVersion ?? "");
    setCover(inst.cover ?? null);
    setCustomSettings(inst.customSettings);
    setMemoryMb(inst.memoryMb ?? config.memoryMb);
    setJvmArgs(inst.jvmArgs ?? config.jvmArgs);
    setJavaPath(inst.javaPath ?? config.javaPath ?? "");
    setWindowWidth(inst.windowWidth ?? config.windowWidth);
    setWindowHeight(inst.windowHeight ?? config.windowHeight);
    setGameOptions(inst.gameOptions ?? { ...config.gameOptions });
  };

  const pickCustomFolder = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      setCustomDir(selected);
    }
  };

  const startDownload = async (inst: Instance, launchAfter = false) => {
    downloadCancelledRef.current = false;
    setDownloadingId(inst.id);
    setDownloadLogs([tr(`Запуск загрузки «${inst.name}»...`, `Starting download for "${inst.name}"...`)]);
    setProgress({ stage: tr("Подготовка...", "Preparing..."), current: 0, total: 1 });
    setDownloadModalOpen(true);

    try {
      await api.downloadInstance(inst.id);
      await loadInstances();
      if (!downloadCancelledRef.current) {
        onNotify(tr(`Сборка «${inst.name}» готова к игре`, `Instance "${inst.name}" is ready to play`));
        if (launchAfter) {
          setDownloadModalOpen(false);
          await api.playInstance(inst.id);
          onNotify(tr(`Запускаем «${inst.name}»...`, `Launching "${inst.name}"...`));
          await loadInstances();
        }
      }
    } catch (err) {
      if (!downloadCancelledRef.current) {
        setDownloadLogs((prev) => [...prev, `${tr("Ошибка", "Error")}: ${String(err)}`]);
        onNotify(String(err), true);
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCancelDownload = async () => {
    if (!downloadingId) {
      setDownloadModalOpen(false);
      return;
    }
    const targetId = downloadingId;
    downloadCancelledRef.current = true;
    try {
      await api.cancelDownload(targetId);
      await api.removeInstance(targetId);
      await loadInstances();
      onNotify(tr("Установка отменена", "Installation cancelled"));
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setDownloadingId(null);
      setDownloadModalOpen(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify(tr("Укажите название сборки", "Enter an instance name"), true);
      return;
    }
    try {
      const created = await api.createInstance({
        name,
        mcVersion,
        loader,
        loaderVersion: loader === "vanilla" ? null : loaderVersion || null,
        customSettings,
        customDir: customDir.trim() ? customDir.trim() : null,
        memoryMb: customSettings ? memoryMb : null,
        jvmArgs: customSettings ? jvmArgs : null,
        javaPath: customSettings && javaPath.trim() ? javaPath.trim() : null,
        windowWidth: customSettings ? windowWidth : null,
        windowHeight: customSettings ? windowHeight : null,
        gameOptions: customSettings ? gameOptions : null,
        cover,
      });
      setShowCreate(false);
      await loadInstances();
      await startDownload(created, false);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!name.trim()) {
      onNotify(tr("Название сборки не может быть пустым", "Instance name cannot be empty"), true);
      return;
    }
    try {
      await api.updateInstance({
        id: editing.id,
        name,
        customSettings,
        memoryMb: customSettings ? memoryMb : null,
        jvmArgs: customSettings ? jvmArgs : null,
        javaPath: customSettings && javaPath.trim() ? javaPath.trim() : null,
        windowWidth: customSettings ? windowWidth : null,
        windowHeight: customSettings ? windowHeight : null,
        gameOptions: customSettings ? gameOptions : null,
        cover,
        mcVersion,
        loader,
        loaderVersion: loader === "vanilla" ? null : loaderVersion || null,
      });
      setEditing(null);
      await loadInstances();
      onNotify(tr("Настройки сборки сохранены", "Instance settings saved"));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleDelete = async (inst: Instance) => {
    if (downloadingId === inst.id || runningIds.includes(inst.id)) return;
    try {
      await api.removeInstance(inst.id);
      setConfirmDelete(null);
      await loadInstances();
      onNotify(tr(`Сборка «${inst.name}» удалена`, `Instance "${inst.name}" deleted`));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleClone = async (inst: Instance) => {
    try {
      await api.cloneInstance(inst.id);
      await loadInstances();
      onNotify(tr(`Создана копия «${inst.name}»`, `Cloned "${inst.name}"`));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handlePlay = async (inst: Instance) => {
    if (runningIds.includes(inst.id) || launchingIds.includes(inst.id)) return;
    if (!inst.ready) {
      await startDownload(inst, true);
      return;
    }
    setLaunchingIds((prev) => (prev.includes(inst.id) ? prev : [...prev, inst.id]));
    onNotify(tr(`Запуск ${inst.name}...`, `Launching ${inst.name}...`));
    try {
      await api.playInstance(inst.id);
      await loadInstances();
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setLaunchingIds((prev) => prev.filter((id) => id !== inst.id));
    }
  };

  const openBackupModal = async (inst: Instance) => {
    setBackupInstance(inst);
    try {
      const [w, b] = await Promise.all([
        api.listInstWorlds(inst.id),
        api.listInstBackups(inst.id),
      ]);
      setInstWorlds(w);
      setInstBackups(b);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleCreateWorldBackup = async (worldName: string) => {
    if (!backupInstance) return;
    setInstBackupBusy(true);
    try {
      const created = await api.createInstBackup(backupInstance.id, worldName);
      const list = await api.listInstBackups(backupInstance.id);
      setInstBackups(list);
      onNotify(tr(`Бэкап мира «${worldName}» создан (${created.filename})`, `World backup "${worldName}" created (${created.filename})`));
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setInstBackupBusy(false);
    }
  };

  const handleRestoreWorldBackup = async (filename: string) => {
    if (!backupInstance) return;
    setInstBackupBusy(true);
    try {
      await api.restoreInstBackup(backupInstance.id, filename);
      onNotify(tr(`Бэкап ${filename} восстановлен`, `Backup ${filename} restored`));
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setInstBackupBusy(false);
    }
  };

  const handleDeleteWorldBackup = async (filename: string) => {
    if (!backupInstance) return;
    try {
      await api.deleteInstBackup(backupInstance.id, filename);
      const list = await api.listInstBackups(backupInstance.id);
      setInstBackups(list);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const openScreenshotsModal = async (inst: Instance) => {
    setScreenshotInstance(inst);
    setPreviewShot(null);
    try {
      const list = await api.listInstScreenshots(inst.id);
      setScreenshots(list);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleVerifyInstance = async (inst: Instance) => {
    downloadCancelledRef.current = false;
    setDownloadingId(inst.id);
    setDownloadLogs([tr(`Проверка файлов «${inst.name}»...`, `Verifying files for "${inst.name}"...`)]);
    setProgress({ stage: tr("Проверка...", "Verifying..."), current: 0, total: 1 });
    setDownloadModalOpen(true);

    try {
      await api.verifyInstance(inst.id);
      await loadInstances();
      if (!downloadCancelledRef.current) {
        onNotify(tr(`Файлы «${inst.name}» проверены`, `Files for "${inst.name}" verified`));
      }
    } catch (err) {
      if (!downloadCancelledRef.current) {
        setDownloadLogs((prev) => [...prev, `${tr("Ошибка", "Error")}: ${String(err)}`]);
        onNotify(String(err), true);
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handleStopInstance = async (inst: Instance) => {
    try {
      await api.stopInstance(inst.id);
      onNotify(tr(`Остановка «${inst.name}»...`, `Stopping "${inst.name}"...`));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleImportMrpack = async () => {
    const file = await open({
      multiple: false,
      filters: [{ name: "Modpacks (.mrpack, .zip)", extensions: ["mrpack", "zip"] }],
    });
    if (typeof file !== "string") return;
    try {
      const isCf = file.toLowerCase().endsWith(".zip");
      onNotify(tr(isCf ? "Импорт модпака CurseForge (.zip)..." : "Импорт сборки .mrpack...", isCf ? "Importing CurseForge modpack (.zip)..." : "Importing .mrpack modpack..."));
      const created = isCf
        ? await api.importCurseforgeZip(file, null)
        : await api.importMrpack(file, null);
      await loadInstances();
      onNotify(tr(`Сборка «${created.name}» импортирована`, `Instance "${created.name}" imported`));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleExportMrpack = async (inst: Instance) => {
    const dest = await save({
      defaultPath: `${inst.name}.mrpack`,
      filters: [{ name: "Modrinth Pack", extensions: ["mrpack"] }],
    });
    if (typeof dest !== "string") return;
    try {
      await api.exportMrpack(inst.id, dest);
      onNotify(tr(`Сборка экспортирована: ${dest}`, `Instance exported: ${dest}`));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  useEffect(() => {
    if (!showCreate && !editing) return;
    if (loader === "vanilla") {
      setSupportedMcSet(null);
      return;
    }
    let cancelled = false;
    api
      .listSupportedMcForLoader(loader)
      .then((list) => {
        if (cancelled) return;
        const nextSet = list.length > 0 ? new Set(list) : null;
        setSupportedMcSet(nextSet);
        if (nextSet && !nextSet.has(mcVersion)) {
          const valid = mcVersions.find(
            (v) => (onlyReleases ? v.type === "release" : true) && nextSet.has(v.id)
          );
          if (valid) setMcVersion(valid.id);
        }
      })
      .catch(() => {
        if (!cancelled) setSupportedMcSet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showCreate, loader, mcVersions.length]);

  const filteredVersions = mcVersions.filter(
    (v) =>
      (onlyReleases ? v.type === "release" : true) &&
      (supportedMcSet ? supportedMcSet.has(v.id) : true)
  );

  const totalRamGb = Math.max(2, Math.floor((totalRamMb / 1024) * 2) / 2);
  const clampedMemMb = Math.min(memoryMb, totalRamGb * 1024);
  const memGb = Math.max(1, Math.round((clampedMemMb / 1024) * 2) / 2);
  const ramPct = ((memGb - 1) / Math.max(0.5, totalRamGb - 1)) * 100;

  return (
    <div className="view-container">
      {isDraggingMrpack && (
        <div className="drop-overlay">{tr("Отпустите файл .mrpack или .zip, чтобы импортировать сборку", "Drop .mrpack or .zip file to import modpack")}</div>
      )}
      <div className="view-header">
        <div>
          <h1>{tr("Сборки", "Instances")}</h1>
        </div>
        <div className="server-panel-actions">
          <button className="btn" onClick={handleImportMrpack}>
            <Upload size={15} />
            {tr("Импорт сборки", "Import pack")}
          </button>
          <button className="btn primary" onClick={openCreateModal}>
            <Plus size={16} />
            {tr("Создать сборку", "Create instance")}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">{tr("Загрузка сборок...", "Loading instances...")}</div>
      ) : instances.length === 0 ? (
        <div className="empty-state">
          <Layers size={42} className="empty-icon" />
          <h2>{tr("Сборок пока нет", "No instances yet")}</h2>
          <p className="muted">
            {tr(
              "Создайте первую сборку, выберите версию игры, загрузчик модов и папку хранения.",
              "Create your first instance, pick a Minecraft version, mod loader, and storage folder."
            )}
          </p>
          <button className="btn primary" onClick={openCreateModal}>
            <Plus size={16} />
            {tr("Создать первую сборку", "Create first instance")}
          </button>
        </div>
      ) : (
        <div className="instances-grid square-grid">
          {instances.map((inst) => {
            const isRunning = runningIds.includes(inst.id);
            const isDownloading = downloadingId === inst.id;
            const coverUrl = resolveCoverUrl(inst.cover, customCovers);
            return (
              <div
                key={inst.id}
                className={`instance-square ${coverUrl ? "has-cover" : ""} ${openMenuId === inst.id ? "menu-open" : ""}`}
              >
                {coverUrl && (
                  <div
                    className="square-cover-bg"
                    style={{ backgroundImage: `url(${coverUrl})` }}
                  />
                )}
                <div className="square-head">
                  <span className="square-ver" title={inst.name}>
                    {inst.name}
                  </span>
                </div>

                <div className="square-spacer" />

                <div className="square-actions">
                  {isRunning ? (
                    <button
                      className="btn danger icon-btn"
                      title={tr("Остановить игру", "Stop game")}
                      onClick={() => handleStopInstance(inst)}
                    >
                      <Square size={16} />
                    </button>
                  ) : (
                    <button
                      className="btn primary icon-btn"
                      title={
                        launchingIds.includes(inst.id)
                          ? tr("Запуск...", "Launching...")
                          : inst.ready
                            ? tr("Играть", "Play")
                            : tr("Докачать и играть", "Finish download and play")
                      }
                      disabled={isDownloading || downloadingId !== null || launchingIds.includes(inst.id)}
                      onClick={() => handlePlay(inst)}
                    >
                      {launchingIds.includes(inst.id) ? (
                        <Loader2 size={16} className="spin" />
                      ) : (
                        <Play size={16} />
                      )}
                    </button>
                  )}
                  <button
                    className="btn icon-btn"
                    title={tr("Моды и ресурспаки", "Mods and resource packs")}
                    disabled={isDownloading}
                    onClick={() => setContentInstance(inst)}
                  >
                    <Package size={16} />
                  </button>
                  <button
                    className="btn icon-btn"
                    title={tr("Настроить", "Configure")}
                    disabled={isDownloading}
                    onClick={() => openEditModal(inst)}
                  >
                    <Settings2 size={16} />
                  </button>
                  <button
                    className="btn icon-btn"
                    title={tr("Открыть папку", "Open folder")}
                    onClick={() => api.openFolder(inst.id)}
                  >
                    <FolderOpen size={16} />
                  </button>

                  <div className="more-wrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn icon-btn"
                      title={tr("Дополнительно", "More")}
                      onClick={(e) => {
                        if (openMenuId === inst.id) {
                          setOpenMenuId(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        const width = Math.min(230, Math.max(180, window.innerWidth - 24));
                        const left = Math.max(
                          12,
                          Math.min(rect.right - width, window.innerWidth - width - 12)
                        );
                        const spaceBelow = window.innerHeight - rect.bottom - 12;
                        const spaceAbove = rect.top - 12;
                        if (spaceBelow >= 240 || spaceBelow >= spaceAbove) {
                          setMenuPos({
                            top: rect.bottom + 6,
                            left,
                            maxHeight: Math.max(140, spaceBelow),
                            width,
                          });
                        } else {
                          setMenuPos({
                            bottom: window.innerHeight - rect.top + 6,
                            left,
                            maxHeight: Math.max(140, spaceAbove),
                            width,
                          });
                        }
                        setOpenMenuId(inst.id);
                      }}
                    >
                      <MoreVertical size={16} />
                    </button>

                    {openMenuId === inst.id &&
                      menuPos &&
                      createPortal(
                        <div
                          className="card-menu card-menu-portal"
                          style={{
                            left: menuPos.left,
                            top: menuPos.top,
                            bottom: menuPos.bottom,
                            maxHeight: menuPos.maxHeight,
                            width: menuPos.width,
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                        <div className="card-menu-item muted num" style={{ cursor: "default", opacity: 0.85 }}>
                          <Clock size={14} />
                          {(() => {
                            const sec = inst.playTimeSeconds ?? 0;
                            if (sec < 60) return tr("Наиграно: 0 мин", "Played: 0 min");
                            const h = Math.floor(sec / 3600);
                            const m = Math.floor((sec % 3600) / 60);
                            return h > 0
                              ? tr(`Наиграно: ${h} ч ${m} мин`, `Played: ${h}h ${m}m`)
                              : tr(`Наиграно: ${m} мин`, `Played: ${m} min`);
                          })()}
                        </div>
                        <div className="dropdown-sep" />
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openBackupModal(inst);
                          }}
                        >
                          <Archive size={14} />
                          {tr("Бэкапы миров", "World backups")}
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openScreenshotsModal(inst);
                          }}
                        >
                          <Camera size={14} />
                          {tr("Скриншоты", "Screenshots")}
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            handleExportMrpack(inst);
                          }}
                        >
                          <Download size={14} />
                          {tr("Экспорт .mrpack", "Export .mrpack")}
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            handleClone(inst);
                          }}
                        >
                          <Copy size={14} />
                          {tr("Клонировать", "Clone")}
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            handleVerifyInstance(inst);
                          }}
                        >
                          <ShieldCheck size={14} />
                          {tr("Проверить файлы", "Verify files")}
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openLogViewer(inst.id, tr(`Лог: ${inst.name}`, `Log: ${inst.name}`));
                          }}
                        >
                          <FileText size={14} />
                          {tr("Просмотреть лог", "View log")}
                        </button>
                        <div className="dropdown-sep" />
                        <button
                          type="button"
                          className="card-menu-item danger"
                          disabled={isDownloading || isRunning}
                          onClick={() => {
                            setOpenMenuId(null);
                            setConfirmDelete(inst);
                          }}
                        >
                          <Trash2 size={14} />
                          {tr("Удалить", "Delete")}
                        </button>
                      </div>,
                      document.body
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(showCreate || editing) &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card">
              <div className="modal-header">
                <h2>{editing ? tr(`Настройка: ${editing.name}`, `Configure: ${editing.name}`) : tr("Новая сборка", "New instance")}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => {
                    setShowCreate(false);
                    setEditing(null);
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <form
                className="modal-body"
                noValidate
                onSubmit={editing ? handleSaveEdit : handleCreate}
              >
                <div className="field">
                  <label>{tr("Название сборки", "Instance name")}</label>
                  <input
                    type="text"
                    required
                    placeholder={tr("Например: Выживание 1.21", "For example: Survival 1.21")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <CoverPicker
                  value={cover}
                  customCovers={customCovers}
                  onChange={setCover}
                  onCustomUploaded={(c) =>
                    setCustomCovers((prev) => [...prev, c])
                  }
                  onCustomDeleted={(id) =>
                    setCustomCovers((prev) => prev.filter((c) => c.id !== id))
                  }
                  onError={(m) => onNotify(m, true)}
                />

                <div className="field">
                  <div className="label-row">
                    <label>{tr("Версия Minecraft", "Minecraft version")}</label>
                    <label className="inline-check">
                      <input
                        type="checkbox"
                        checked={!onlyReleases}
                        onChange={(e) => setOnlyReleases(!e.target.checked)}
                      />
                      <span>{tr("Показывать снапшоты", "Show snapshots")}</span>
                    </label>
                  </div>
                  <select
                    className="styled-select"
                    value={mcVersion}
                    onChange={(e) => setMcVersion(e.target.value)}
                  >
                    {filteredVersions.length === 0 ? (
                      <option value={mcVersion}>{mcVersion}</option>
                    ) : (
                      filteredVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.id} {v.type !== "release" ? `(${v.type})` : ""}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {!editing && (
                  <div className="field">
                    <label>{tr("Папка сборки (необязательно)", "Instance folder (optional)")}</label>
                    <div className="input-with-btn">
                      <input
                        type="text"
                        readOnly
                        className="mono"
                        placeholder={tr(`По умолчанию: ${config.instancesDir}`, `Default: ${config.instancesDir}`)}
                        value={customDir}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={pickCustomFolder}
                      >
                        {tr("Выбрать", "Browse")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="field">
                  <label>{tr("Загрузчик модов", "Mod loader")}</label>
                  <div className="loader-chips">
                    {LOADERS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        className={`loader-chip ${loader === l.id ? "active" : ""}`}
                        onClick={() => setLoader(l.id)}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>

                {loader !== "vanilla" && (
                  <div className="field">
                    <label>{tr(`Версия ${loader}`, `${loader} version`)}</label>
                    <select
                      className="styled-select"
                      disabled={loadingLoaders}
                      value={loaderVersion}
                      onChange={(e) => setLoaderVersion(e.target.value)}
                    >
                      {loadingLoaders ? (
                        <option value="">{tr("Загрузка версий...", "Loading versions...")}</option>
                      ) : loaderVersions.length === 0 ? (
                        <option value="">{tr(`Нет доступных версий для ${mcVersion}`, `No versions available for ${mcVersion}`)}</option>
                      ) : (
                        loaderVersions.map((lv) => (
                          <option key={lv.version} value={lv.version}>
                            {lv.version}
                            {lv.stable ? tr(" (рекомендуемая)", " (recommended)") : ""}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}

                <div className="switch-card">
                  <div>
                    <div className="switch-title">{tr("Настроить сборку индивидуально", "Customize instance settings")}</div>
                    <div className="muted small">
                      {tr(
                        "Если выключено - используются общие ОЗУ, Java и options.txt из раздела «Настройки»",
                        "When disabled, global RAM, Java, and options.txt from Settings are used"
                      )}
                    </div>
                  </div>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={customSettings}
                      onChange={(e) => setCustomSettings(e.target.checked)}
                    />
                    <span className="slider" />
                  </label>
                </div>

                {customSettings && (
                  <div className="custom-box">
                    <div className="setting-row">
                      <div className="setting-meta">
                        <div className="setting-label">{tr("Выделение памяти (ОЗУ)", "Memory allocation (RAM)")}</div>
                        <div className="setting-hint num">
                          {tr(`Доступно на компьютере: ${totalRamGb} ГБ`, `Available on system: ${totalRamGb} GB`)}
                        </div>
                      </div>
                      <div className="setting-control range-control">
                        <input
                          type="range"
                          className="styled-range"
                          min={1}
                          max={totalRamGb}
                          step={0.5}
                          value={memGb}
                          style={{ "--range-pct": `${ramPct}%` } as React.CSSProperties}
                          onChange={(e) =>
                            setMemoryMb(Math.round(Number(e.target.value) * 1024))
                          }
                        />
                        <span className="value-badge num">{memGb} {tr("ГБ", "GB")}</span>
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="setting-meta">
                        <div className="setting-label">{tr("Размер окна", "Window size")}</div>
                        <div className="setting-hint">{tr("Ширина и высота в пикселях", "Width and height in pixels")}</div>
                      </div>
                      <div className="setting-control">
                        <div className="size-pair">
                          <div className="input-unit">
                            <input
                              type="number"
                              className="num"
                              value={windowWidth}
                              onChange={(e) => setWindowWidth(Number(e.target.value))}
                            />
                            <span>px</span>
                          </div>
                          <span className="muted">×</span>
                          <div className="input-unit">
                            <input
                              type="number"
                              className="num"
                              value={windowHeight}
                              onChange={(e) => setWindowHeight(Number(e.target.value))}
                            />
                            <span>px</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="field">
                      <label>{tr("JVM аргументы", "JVM arguments")}</label>
                      <input
                        type="text"
                        className="mono"
                        value={jvmArgs}
                        onChange={(e) => setJvmArgs(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>{tr("Путь к Java (оставьте пустым для авто)", "Java path (leave empty for auto)")}</label>
                      <input
                        type="text"
                        className="mono"
                        value={javaPath}
                        onChange={(e) => setJavaPath(e.target.value)}
                      />
                    </div>

                    <OptionsEditor
                      value={gameOptions ?? DEFAULT_GAME_OPTIONS}
                      onChange={setGameOptions}
                    />
                  </div>
                )}

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setShowCreate(false);
                      setEditing(null);
                    }}
                  >
                    {tr("Отмена", "Cancel")}
                  </button>
                  <button type="submit" className="btn primary">
                    {editing ? tr("Сохранить", "Save") : tr("Создать", "Create")}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {downloadModalOpen &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Загрузка сборки", "Downloading instance")}</h2>
              </div>

              <div className="modal-body">
                {progress && (
                  <div className="download-progress">
                    <div className="progress-top">
                      <span>{progress.stage}</span>
                      <span className="num">
                        {progress.current} / {progress.total}
                      </span>
                    </div>
                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${
                            progress.total > 0
                              ? Math.min(
                                  100,
                                  Math.round((progress.current / progress.total) * 100)
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="download-log-box mono">
                  {downloadLogs.map((line, i) => (
                    <div key={i} className="log-line">
                      {line}
                    </div>
                  ))}
                  <div ref={logEndRef} />
                </div>

                <div className="modal-footer">
                  {downloadingId ? (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={handleCancelDownload}
                    >
                      {tr("Отменить загрузку", "Cancel download")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => setDownloadModalOpen(false)}
                    >
                      {tr("Готово", "Done")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {contentInstance && (
        <ModrinthModal
          instance={contentInstance}
          onClose={() => setContentInstance(null)}
          onNotify={onNotify}
        />
      )}

      {confirmDelete &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Удалить сборку?", "Delete instance?")}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setConfirmDelete(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <p>
                  {tr("Вы действительно хотите удалить сборку", "Are you sure you want to delete instance")}{" "}
                  <strong>{tr(`«${confirmDelete.name}»`, `"${confirmDelete.name}"`)}</strong>?{" "}
                  {tr(
                    "Все миры, моды и файлы в папке сборки будут удалены безвозвратно.",
                    "All worlds, mods, and files in this instance folder will be permanently deleted."
                  )}
                </p>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setConfirmDelete(null)}
                  >
                    {tr("Отмена", "Cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => handleDelete(confirmDelete)}
                  >
                    {tr("Удалить", "Delete")}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {logModalTitle !== null &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card">
              <div className="modal-header">
                <h2>{logModalTitle}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => {
                    setLogModalTitle(null);
                    setLogModalInstanceId(null);
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                {(() => {
                  const diag = analyzeCrashLog(logModalContent, lang);
                  return diag ? (
                    <div className="modrinth-notice" style={{ borderColor: "#f87171", color: "#fecaca" }}>
                      <strong>{tr("Причина сбоя:", "Crash reason:")}</strong> {diag}
                    </div>
                  ) : null;
                })()}
                <pre className="download-log-box log-viewer mono">
                  {logModalContent}
                  <div ref={liveLogEndRef} />
                </pre>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setLogModalTitle(null);
                      setLogModalInstanceId(null);
                    }}
                  >
                    {tr("Закрыть", "Close")}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      {backupInstance &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card modrinth-modal">
              <div className="modal-header">
                <h2>{tr("Бэкапы миров", "World backups")}: {backupInstance.name}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setBackupInstance(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <div className="group-title">{tr("Миры в сборке", "Worlds in instance")} ({instWorlds.length})</div>
                {instWorlds.length === 0 ? (
                  <p className="muted small">{tr("Миров пока нет. Создайте мир в игре, чтобы делать его резервные копии.", "No worlds yet. Create a world in-game to make backups.")}</p>
                ) : (
                  <div className="installed-items">
                    {instWorlds.map((w) => (
                      <div key={w} className="installed-row">
                        <span className="mono small">{w}</span>
                        <div className="installed-right">
                          <button
                            type="button"
                            className="btn small-btn primary"
                            disabled={instBackupBusy}
                            onClick={() => handleCreateWorldBackup(w)}
                          >
                            <Archive size={13} />
                            {tr("Создать бэкап", "Create backup")}
                          </button>
                          <button
                            type="button"
                            className="btn icon-btn"
                            title={tr("Открыть папку мира", "Open world folder")}
                            onClick={() => api.openInstWorldFolder(backupInstance.id, w)}
                          >
                            <FolderOpen size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn icon-btn danger"
                            title={tr("Удалить мир", "Delete world")}
                            disabled={runningIds.includes(backupInstance.id)}
                            onClick={async () => {
                              try {
                                await api.deleteInstWorld(backupInstance.id, w);
                                setInstWorlds((prev) => prev.filter((x) => x !== w));
                                onNotify(tr(`Мир «${w}» удалён`, `World "${w}" deleted`));
                              } catch (err) {
                                onNotify(String(err), true);
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="group-title" style={{ marginTop: 12 }}>
                  {tr("Сохранённые бэкапы", "Saved backups")} ({instBackups.length})
                </div>
                {instBackups.length === 0 ? (
                  <p className="muted small">{tr("Бэкапов пока нет", "No backups yet")}</p>
                ) : (
                  <div className="installed-items">
                    {instBackups.map((b) => (
                      <div key={b.filename} className="installed-row">
                        <div>
                          <div className="mono small">{b.worldName}</div>
                          <div className="muted small num">
                            {(b.sizeBytes / (1024 * 1024)).toFixed(1)} {tr("МБ", "MB")} {b.createdAt}
                          </div>
                        </div>
                        <div className="installed-right">
                          <button
                            type="button"
                            className="btn small-btn"
                            disabled={instBackupBusy || runningIds.includes(backupInstance.id)}
                            onClick={() => handleRestoreWorldBackup(b.filename)}
                          >
                            <RotateCcw size={13} />
                            {tr("Восстановить", "Restore")}
                          </button>
                          <button
                            type="button"
                            className="btn icon-btn danger"
                            onClick={() => handleDeleteWorldBackup(b.filename)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
      {screenshotInstance &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card modrinth-modal">
              <div className="modal-header">
                <h2>{tr("Скриншоты", "Screenshots")}: {screenshotInstance.name}</h2>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => api.openInstScreenshotsFolder(screenshotInstance.id)}
                  >
                    <FolderOpen size={14} />
                    {tr("Папка", "Folder")}
                  </button>
                  <button
                    className="btn icon-btn"
                    onClick={() => {
                      setScreenshotInstance(null);
                      setPreviewShot(null);
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              <div className="modal-body">
                {previewShot ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <img
                      src={previewShot.dataUrl}
                      alt={previewShot.filename}
                      style={{ width: "100%", borderRadius: 10, maxHeight: "60vh", objectFit: "contain", background: "#000" }}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mono small muted">{previewShot.filename} {previewShot.createdAt}</span>
                      <button type="button" className="btn small-btn" onClick={() => setPreviewShot(null)}>
                        {tr("Назад к списку", "Back to gallery")}
                      </button>
                    </div>
                  </div>
                ) : screenshots.length === 0 ? (
                  <p className="muted small">
                    {tr("Скриншотов пока нет. Нажмите F2 в игре, чтобы сделать снимок.", "No screenshots yet. Press F2 in-game to take a screenshot.")}
                  </p>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
                    {screenshots.map((s) => (
                      <div
                        key={s.filename}
                        style={{
                          background: "rgba(255,255,255,0.03)",
                          border: "1px solid var(--border)",
                          borderRadius: 10,
                          overflow: "hidden",
                          display: "flex",
                          flexDirection: "column",
                        }}
                      >
                        <img
                          src={s.dataUrl}
                          alt={s.filename}
                          style={{ width: "100%", height: 104, objectFit: "cover", cursor: "pointer" }}
                          onClick={() => setPreviewShot(s)}
                        />
                        <div style={{ padding: "6px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span className="mono small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {s.filename}
                          </span>
                          <button
                            type="button"
                            className="btn icon-btn danger"
                            style={{ width: 26, height: 26, padding: 0 }}
                            onClick={async () => {
                              await api.deleteInstScreenshot(screenshotInstance.id, s.filename);
                              setScreenshots((prev) => prev.filter((x) => x.filename !== s.filename));
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

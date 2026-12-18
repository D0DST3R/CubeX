import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  Archive,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Layers,
  MoreVertical,
  Package,
  Play,
  Plus,
  RotateCcw,
  Settings2,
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
} from "../types";
import { CoverPicker } from "./CoverPicker";
import { ModrinthModal } from "./ModrinthModal";
import { OptionsEditor } from "./OptionsEditor";
import { resolveCoverUrl } from "../utils/covers";
import { analyzeCrashLog } from "../utils/crashAnalyzer";
import { useFileDrop } from "../utils/useDragDrop";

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
  const [instances, setInstances] = useState<Instance[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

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

  const [mcVersions, setMcVersions] = useState<McVersionEntry[]>([]);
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
      if (ev.payload.exitCode !== 0) {
        onNotify(`Игра завершилась с ошибкой (код ${ev.payload.exitCode})`, true);
        openLogViewer(ev.payload.instanceId, "Лог ошибки запуска");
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
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [downloadLogs]);

  useEffect(() => {
    if (!showCreate || mcVersions.length > 0) return;
    api
      .listMcVersions()
      .then((list) => {
        setMcVersions(list);
        const firstRel = list.find((v) => v.type === "release");
        if (firstRel) setMcVersion(firstRel.id);
      })
      .catch((e) => onNotify(String(e), true));
  }, [showCreate]);

  useEffect(() => {
    if (!showCreate) return;
    if (loader === "vanilla") {
      setLoaderVersions([]);
      setLoaderVersion("");
      setLoadingLoaders(false);
      return;
    }
    let active = true;
    setLoadingLoaders(true);
    setLoaderVersions([]);
    setLoaderVersion("");

    api
      .listLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (!active) return;
        setLoaderVersions(list);
        const recommended = list.find((v) => v.stable) ?? list[0];
        setLoaderVersion(recommended?.version ?? "");
      })
      .catch((err) => {
        if (!active) return;
        setLoaderVersions([]);
        setLoaderVersion("");
        onNotify(`Не удалось получить версии ${loader}: ${String(err)}`, true);
      })
      .finally(() => {
        if (active) setLoadingLoaders(false);
      });

    return () => {
      active = false;
    };
  }, [showCreate, loader, mcVersion]);

  const isDraggingMrpack = useFileDrop(
    !showCreate && !editing && !contentInstance && !backupInstance && !downloadModalOpen,
    async (paths) => {
      const mrpack = paths.find((p) => p.toLowerCase().endsWith(".mrpack"));
      if (!mrpack) return;
      try {
        onNotify("Импорт сборки .mrpack...");
        const created = await api.importMrpack(mrpack, null);
        await loadInstances();
        onNotify(`Сборка «${created.name}» импортирована`);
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
    setDownloadLogs([`Запуск загрузки «${inst.name}»...`]);
    setProgress({ stage: "Подготовка...", current: 0, total: 1 });
    setDownloadModalOpen(true);

    try {
      await api.downloadInstance(inst.id);
      await loadInstances();
      if (!downloadCancelledRef.current) {
        onNotify(`Сборка «${inst.name}» готова к игре`);
        if (launchAfter) {
          setDownloadModalOpen(false);
          await api.playInstance(inst.id);
          onNotify(`Запускаем «${inst.name}»...`);
          await loadInstances();
        }
      }
    } catch (err) {
      if (!downloadCancelledRef.current) {
        setDownloadLogs((prev) => [...prev, `Ошибка: ${String(err)}`]);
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
      onNotify("Установка отменена");
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setDownloadingId(null);
      setDownloadModalOpen(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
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
      });
      setEditing(null);
      await loadInstances();
      onNotify("Настройки сборки сохранены");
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
      onNotify(`Сборка «${inst.name}» удалена`);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleClone = async (inst: Instance) => {
    try {
      await api.cloneInstance(inst.id);
      await loadInstances();
      onNotify(`Создана копия «${inst.name}»`);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handlePlay = async (inst: Instance) => {
    if (runningIds.includes(inst.id)) return;
    if (!inst.ready) {
      await startDownload(inst, true);
      return;
    }
    try {
      await api.playInstance(inst.id);
      onNotify(`Запуск ${inst.name}...`);
      await loadInstances();
    } catch (err) {
      onNotify(String(err), true);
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
      onNotify(`Бэкап мира «${worldName}» создан (${created.filename})`);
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
      onNotify(`Бэкап ${filename} восстановлен`);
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

  const handleImportMrpack = async () => {
    const file = await open({
      multiple: false,
      filters: [{ name: "Modrinth Pack", extensions: ["mrpack"] }],
    });
    if (typeof file !== "string") return;
    try {
      onNotify("Импорт сборки .mrpack...");
      const created = await api.importMrpack(file, null);
      await loadInstances();
      onNotify(`Сборка «${created.name}» импортирована`);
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
      onNotify(`Сборка экспортирована: ${dest}`);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const filteredVersions = mcVersions.filter((v) =>
    onlyReleases ? v.type === "release" : true
  );

  const totalRamGb = Math.max(2, Math.floor((totalRamMb / 1024) * 2) / 2);
  const clampedMemMb = Math.min(memoryMb, totalRamGb * 1024);
  const memGb = Math.max(1, Math.round((clampedMemMb / 1024) * 2) / 2);
  const ramPct = ((memGb - 1) / Math.max(0.5, totalRamGb - 1)) * 100;

  return (
    <div className="view-container">
      {isDraggingMrpack && (
        <div className="drop-overlay">Отпустите файл .mrpack, чтобы импортировать сборку</div>
      )}
      <div className="view-header">
        <div>
          <h1>Сборки</h1>
        </div>
        <div className="server-panel-actions">
          <button className="btn" onClick={handleImportMrpack}>
            <Upload size={15} />
            Импорт .mrpack
          </button>
          <button className="btn primary" onClick={openCreateModal}>
            <Plus size={16} />
            Создать сборку
          </button>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">Загрузка сборок...</div>
      ) : instances.length === 0 ? (
        <div className="empty-state">
          <Layers size={42} className="empty-icon" />
          <h2>Сборок пока нет</h2>
          <p className="muted">
            Создайте первую сборку, выберите версию игры, загрузчик модов и папку хранения.
          </p>
          <button className="btn primary" onClick={openCreateModal}>
            <Plus size={16} />
            Создать первую сборку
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
                  <button
                    className="btn primary icon-btn"
                    title={
                      isRunning
                        ? "Сборка уже запущена"
                        : inst.ready
                          ? "Играть"
                          : "Докачать и играть"
                    }
                    disabled={isRunning || isDownloading || downloadingId !== null}
                    onClick={() => handlePlay(inst)}
                  >
                    <Play size={16} />
                  </button>
                  <button
                    className="btn icon-btn"
                    title="Моды и ресурспаки"
                    disabled={isDownloading}
                    onClick={() => setContentInstance(inst)}
                  >
                    <Package size={16} />
                  </button>
                  <button
                    className="btn icon-btn"
                    title="Настроить"
                    disabled={isDownloading}
                    onClick={() => openEditModal(inst)}
                  >
                    <Settings2 size={16} />
                  </button>
                  <button
                    className="btn icon-btn"
                    title="Открыть папку"
                    onClick={() => api.openFolder(inst.id)}
                  >
                    <FolderOpen size={16} />
                  </button>

                  <div className="more-wrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn icon-btn"
                      title="Дополнительно"
                      onClick={() =>
                        setOpenMenuId((prev) => (prev === inst.id ? null : inst.id))
                      }
                    >
                      <MoreVertical size={16} />
                    </button>

                    {openMenuId === inst.id && (
                      <div className="card-menu">
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openBackupModal(inst);
                          }}
                        >
                          <Archive size={14} />
                          Бэкапы миров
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
                          Экспорт .mrpack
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
                          Клонировать
                        </button>
                        <button
                          type="button"
                          className="card-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openLogViewer(inst.id, `Лог: ${inst.name}`);
                          }}
                        >
                          <FileText size={14} />
                          Просмотреть лог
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
                          Удалить
                        </button>
                      </div>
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
                <h2>{editing ? `Настройка: ${editing.name}` : "Новая сборка"}</h2>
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
                onSubmit={editing ? handleSaveEdit : handleCreate}
              >
                <div className="field">
                  <label>Название сборки</label>
                  <input
                    type="text"
                    required
                    placeholder="Например: Выживание 1.21"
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
                  onError={(m) => onNotify(m, true)}
                />

                {!editing && (
                  <>
                    <div className="field">
                      <div className="label-row">
                        <label>Версия Minecraft</label>
                        <label className="inline-check">
                          <input
                            type="checkbox"
                            checked={!onlyReleases}
                            onChange={(e) => setOnlyReleases(!e.target.checked)}
                          />
                          <span>Показывать снапшоты</span>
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

                    <div className="field">
                      <label>Загрузчик модов</label>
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
                        <label>Версия {loader}</label>
                        <select
                          className="styled-select"
                          disabled={loadingLoaders}
                          value={loaderVersion}
                          onChange={(e) => setLoaderVersion(e.target.value)}
                        >
                          {loadingLoaders ? (
                            <option value="">Загрузка версий...</option>
                          ) : loaderVersions.length === 0 ? (
                            <option value="">Нет доступных версий для {mcVersion}</option>
                          ) : (
                            loaderVersions.map((lv) => (
                              <option key={lv.version} value={lv.version}>
                                {lv.version}
                                {lv.stable ? " (рекомендуемая)" : ""}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}

                    <div className="field">
                      <label>Папка сборки (необязательно)</label>
                      <div className="input-with-btn">
                        <input
                          type="text"
                          readOnly
                          className="mono"
                          placeholder={`По умолчанию: ${config.instancesDir}`}
                          value={customDir}
                        />
                        <button
                          type="button"
                          className="btn"
                          onClick={pickCustomFolder}
                        >
                          Выбрать
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div className="switch-card">
                  <div>
                    <div className="switch-title">Настроить сборку индивидуально</div>
                    <div className="muted small">
                      Если выключено - используются общие ОЗУ, Java и options.txt из раздела «Настройки»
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
                        <div className="setting-label">Выделение памяти (ОЗУ)</div>
                        <div className="setting-hint num">
                          Доступно на компьютере: {totalRamGb} ГБ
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
                        <span className="value-badge num">{memGb} ГБ</span>
                      </div>
                    </div>

                    <div className="setting-row">
                      <div className="setting-meta">
                        <div className="setting-label">Размер окна</div>
                        <div className="setting-hint">Ширина и высота в пикселях</div>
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
                      <label>JVM аргументы</label>
                      <input
                        type="text"
                        className="mono"
                        value={jvmArgs}
                        onChange={(e) => setJvmArgs(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>Путь к Java (оставьте пустым для авто)</label>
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
                    Отмена
                  </button>
                  <button type="submit" className="btn primary">
                    {editing ? "Сохранить" : "Создать"}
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
                <h2>Загрузка сборки</h2>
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
                      Отменить загрузку
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => setDownloadModalOpen(false)}
                    >
                      Готово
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
                <h2>Удалить сборку?</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setConfirmDelete(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <p>
                  Вы действительно хотите удалить сборку{" "}
                  <strong>«{confirmDelete.name}»</strong>? Все миры, моды и файлы
                  в папке сборки будут удалены безвозвратно.
                </p>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setConfirmDelete(null)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => handleDelete(confirmDelete)}
                  >
                    Удалить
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
                  const diag = analyzeCrashLog(logModalContent);
                  return diag ? (
                    <div className="modrinth-notice" style={{ borderColor: "#f87171", color: "#fecaca" }}>
                      <strong>Причина сбоя:</strong> {diag}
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
                    Закрыть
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
                <h2>Бэкапы миров: {backupInstance.name}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setBackupInstance(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <div className="group-title">Миры в сборке ({instWorlds.length})</div>
                {instWorlds.length === 0 ? (
                  <p className="muted small">Миров пока нет. Создайте мир в игре, чтобы делать его резервные копии.</p>
                ) : (
                  <div className="installed-items">
                    {instWorlds.map((w) => (
                      <div key={w} className="installed-row">
                        <span className="mono small">{w}</span>
                        <button
                          type="button"
                          className="btn small-btn primary"
                          disabled={instBackupBusy}
                          onClick={() => handleCreateWorldBackup(w)}
                        >
                          <Archive size={13} />
                          Создать бэкап
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="group-title" style={{ marginTop: 12 }}>
                  Сохранённые бэкапы ({instBackups.length})
                </div>
                {instBackups.length === 0 ? (
                  <p className="muted small">Бэкапов пока нет</p>
                ) : (
                  <div className="installed-items">
                    {instBackups.map((b) => (
                      <div key={b.filename} className="installed-row">
                        <div>
                          <div className="mono small">{b.worldName}</div>
                          <div className="muted small num">
                            {(b.sizeBytes / (1024 * 1024)).toFixed(1)} МБ · {b.createdAt}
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
                            Восстановить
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
    </div>
  );
}

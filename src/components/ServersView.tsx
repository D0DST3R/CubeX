import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { Plus, Server, Settings2, Trash2, X } from "lucide-react";
import { api } from "../api";
import type {
  CustomCover,
  LoaderVersionEntry,
  McVersionEntry,
  ServerConfig,
  ServerCore,
  SystemSpecs,
} from "../types";
import { CoverPicker } from "./CoverPicker";
import { ServerPanel } from "./ServerPanel";
import { resolveCoverUrl } from "../utils/covers";
import { useLang } from "../i18n";

interface Props {
  onNotify: (msg: string, isError?: boolean) => void;
}

const CORES: { id: ServerCore; label: string }[] = [
  { id: "paper", label: "Paper" },
  { id: "purpur", label: "Purpur" },
  { id: "folia", label: "Folia" },
  { id: "leaf", label: "Leaf" },
  { id: "vanilla", label: "Vanilla" },
  { id: "fabric", label: "Fabric" },
  { id: "quilt", label: "Quilt" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
  { id: "arclight", label: "Arclight" },
  { id: "catserver", label: "CatServer" },
];

export function ServersView({ onNotify }: Props) {
  const { tr } = useLang();
  const [servers, setServers] = useState<ServerConfig[]>([]);
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [specs, setSpecs] = useState<SystemSpecs>({
    totalRamMb: 16384,
    cpuThreads: 8,
    gpuName: tr("Встроенная графика", "Integrated graphics"),
    freeDiskGb: 100,
  });
  const [mcVersions, setMcVersions] = useState<McVersionEntry[]>([]);
  const [supportedMcSet, setSupportedMcSet] = useState<Set<string> | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ServerConfig | null>(null);

  const [name, setName] = useState("");
  const [mcVersion, setMcVersion] = useState("1.21.4");
  const [core, setCore] = useState<ServerCore>("paper");
  const [coreVersion, setCoreVersion] = useState<string>("");
  const [coreVersions, setCoreVersions] = useState<LoaderVersionEntry[]>([]);
  const [loadingCoreVersions, setLoadingCoreVersions] = useState(false);
  const [port, setPort] = useState(25565);
  const [memoryMb, setMemoryMb] = useState(4096);
  const [cpuThreads, setCpuThreads] = useState(4);
  const [gpuMode, setGpuMode] = useState<"none" | "dedicated">("none");
  const [diskLimitGb, setDiskLimitGb] = useState(20);
  const [eulaAccepted, setEulaAccepted] = useState(false);
  const [customDir, setCustomDir] = useState("");
  const [cover, setCover] = useState<string | null>(null);
  const [customCovers, setCustomCovers] = useState<CustomCover[]>([]);

  const [setupServerId, setSetupServerId] = useState<string | null>(null);
  const [setupLogs, setSetupLogs] = useState<string[]>([]);
  const [setupCancelling, setSetupCancelling] = useState(false);
  const setupCancelledRef = useRef(false);
  const setupEndRef = useRef<HTMLDivElement | null>(null);

  const loadServers = async () => {
    try {
      const list = await api.getServers();
      setServers(list);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServers();
    api.getCustomCovers().then(setCustomCovers).catch(() => {});
    api.getRunningServers().then(setRunningIds).catch(() => {});
    api.getPcSpecs().then((s) => {
      setSpecs(s);
      setCpuThreads(Math.max(1, Math.floor(s.cpuThreads / 2)));
      const maxD = Math.max(1, Math.min(2000, s.freeDiskGb));
      setDiskLimitGb((prev) => Math.min(prev, maxD));
    });
    api.listMcVersions().then((list) => {
      setMcVersions(list);
      const rel = list.find((v) => v.type === "release");
      if (rel) setMcVersion(rel.id);
    });

    const u1 = listen<{ serverId: string; running: boolean }>(
      "server-status",
      (ev) => {
        setRunningIds((prev) =>
          ev.payload.running
            ? prev.includes(ev.payload.serverId)
              ? prev
              : [...prev, ev.payload.serverId]
            : prev.filter((id) => id !== ev.payload.serverId)
        );
      }
    );
    const u2 = listen<{ serverId: string; line: string }>("server-log", (ev) => {
      setSetupLogs((prev) => [...prev, ev.payload.line]);
    });

    return () => {
      u1.then((fn) => fn());
      u2.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    setupEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [setupLogs]);

  useEffect(() => {
    if (!showCreate) return;
    if (core === "vanilla") {
      setSupportedMcSet(null);
      return;
    }
    let cancelled = false;
    api
      .listSupportedMcForCore(core)
      .then((list) => {
        if (cancelled) return;
        const nextSet = list.length > 0 ? new Set(list) : null;
        setSupportedMcSet(nextSet);
        if (nextSet && !nextSet.has(mcVersion)) {
          const valid = mcVersions.find((v) => v.type === "release" && nextSet.has(v.id));
          if (valid) {
            setMcVersion(valid.id);
          } else {
            const first = list.slice().sort().reverse()[0];
            if (first) setMcVersion(first);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSupportedMcSet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showCreate, core, mcVersions.length]);

  useEffect(() => {
    if (!showCreate) return;
    if (core === "vanilla") {
      setCoreVersions([]);
      setCoreVersion("");
      return;
    }
    let cancelled = false;
    setLoadingCoreVersions(true);
    api
      .listServerCoreVersions(core, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setCoreVersions(list);
        const rec = list.find((v) => v.stable) ?? list[0];
        setCoreVersion(rec ? rec.version : "");
      })
      .catch(() => {
        if (!cancelled) {
          setCoreVersions([]);
          setCoreVersion("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCoreVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showCreate, core, mcVersion]);

  const updateDiskForPath = async (dirPath: string) => {
    setCustomDir(dirPath);
    try {
      const freeGb = await api.getDiskFreeGb(dirPath.trim() ? dirPath.trim() : null);
      setSpecs((prev) => ({ ...prev, freeDiskGb: freeGb }));
      const newMax = Math.max(1, Math.min(2000, freeGb));
      setDiskLimitGb((prev) => Math.max(1, Math.min(prev, newMax)));
    } catch {
      // ignore
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify(tr("Укажите название сервера", "Enter a server name"), true);
      return;
    }
    try {
      const safeDiskGb = Math.max(1, Math.min(diskLimitGb, Math.max(1, Math.min(2000, specs.freeDiskGb))));
      const created = await api.createServer({
        name,
        mcVersion,
        core,
        coreVersion: core === "vanilla" ? null : coreVersion || null,
        memoryMb,
        cpuThreads,
        gpuMode,
        diskLimitGb: safeDiskGb,
        eulaAccepted,
        port,
        customDir: customDir.trim() ? customDir.trim() : null,
        cover,
      });
      setShowCreate(false);
      setCover(null);
      setEulaAccepted(false);
      await loadServers();

      setSetupCancelling(false);
      setupCancelledRef.current = false;
      setSetupServerId(created.id);
      setSetupLogs([tr(`Создание сервера «${created.name}»...`, `Creating server "${created.name}"...`)]);
      try {
        await api.setupServerCore(created.id);
        if (setupCancelledRef.current) return;
        await loadServers();
        onNotify(tr(`Сервер «${created.name}» готов`, `Server "${created.name}" is ready`));
        setSetupServerId(null);
        setActiveServerId(created.id);
      } catch (err) {
        const msg = String(err);
        if (setupCancelledRef.current || msg.includes("отменена") || msg.toLowerCase().includes("cancelled")) {
          await loadServers();
          onNotify(tr("Установка сервера отменена", "Server installation cancelled"));
        } else {
          onNotify(msg, true);
        }
        setSetupServerId(null);
      }
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleDelete = async (srv: ServerConfig) => {
    try {
      await api.removeServer(srv.id);
      setConfirmDelete(null);
      await loadServers();
      onNotify(tr(`Сервер «${srv.name}» удалён`, `Server "${srv.name}" deleted`));
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const activeServer = servers.find((s) => s.id === activeServerId) ?? null;

  if (activeServer) {
    return (
      <ServerPanel
        server={activeServer}
        specs={specs}
        mcVersions={mcVersions}
        onBack={() => {
          setActiveServerId(null);
          loadServers();
        }}
        onServerUpdated={(updated) =>
          setServers((prev) =>
            prev.map((s) => (s.id === updated.id ? updated : s))
          )
        }
        onNotify={onNotify}
      />
    );
  }

  const totalRamGb = Math.max(2, Math.floor((specs.totalRamMb / 1024) * 2) / 2);
  const memGb = Math.max(1, Math.min(totalRamGb, Math.round((memoryMb / 1024) * 2) / 2));
  const maxDiskGb = Math.max(1, Math.min(2000, specs.freeDiskGb));
  const releaseVersions = mcVersions.filter(
    (v) => v.type === "release" && (supportedMcSet ? supportedMcSet.has(v.id) : true)
  );

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1>{tr("Сервера", "Servers")}</h1>
        </div>
        <button className="btn primary" onClick={() => setShowCreate(true)}>
          <Plus size={16} />
          {tr("Создать сервер", "Create server")}
        </button>
      </div>

      {loading ? (
        <div className="empty-state">{tr("Загрузка серверов...", "Loading servers...")}</div>
      ) : servers.length === 0 ? (
        <div className="empty-state">
          <Server size={42} className="empty-icon" />
          <h2>{tr("Серверов пока нет", "No servers yet")}</h2>
          <p className="muted">
            {tr(
              "Создайте свой локальный сервер: выберите ядро, версию, выделите ресурсы и управляйте им как на хостинге.",
              "Create your own local server: choose a core, version, allocate resources, and manage it like a hosting panel."
            )}
          </p>
          <button className="btn primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} />
            {tr("Создать первый сервер", "Create first server")}
          </button>
        </div>
      ) : (
        <div className="square-grid">
          {servers.map((srv) => {
            const isRunning = runningIds.includes(srv.id);
            const coverUrl = resolveCoverUrl(srv.cover, customCovers);
            return (
              <div
                key={srv.id}
                className={`instance-square ${coverUrl ? "has-cover" : ""}`}
              >
                {coverUrl && (
                  <div
                    className="square-cover-bg"
                    style={{ backgroundImage: `url(${coverUrl})` }}
                  />
                )}
                <div className="square-head">
                  <span className="square-ver" title={srv.name}>
                    {srv.name}
                  </span>
                  {isRunning && <span className="running-tag">{tr("Работает", "Running")}</span>}
                </div>

                <div className="square-spacer" />

                <div className="server-card-actions">
                  <button
                    className="btn primary"
                    onClick={() => setActiveServerId(srv.id)}
                  >
                    <Settings2 size={15} />
                    {tr("Панель", "Panel")}
                  </button>
                  <button
                    className="btn icon-btn danger"
                    disabled={isRunning}
                    title={tr("Удалить сервер", "Delete server")}
                    onClick={() => setConfirmDelete(srv)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card">
              <div className="modal-header">
                <h2>{tr("Новый локальный сервер", "New local server")}</h2>
                <button className="btn icon-btn" onClick={() => setShowCreate(false)}>
                  <X size={16} />
                </button>
              </div>

              <form className="modal-body" noValidate onSubmit={handleCreate}>
                <div className="row-2">
                  <div className="field">
                    <label>{tr("Название сервера", "Server name")}</label>
                    <input
                      type="text"
                      required
                      placeholder={tr("Мой сервер", "My Server")}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>{tr("Порт", "Port")}</label>
                    <input
                      type="number"
                      className="num"
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>{tr("Ядро / загрузчик", "Core / loader")}</label>
                  <div className="loader-chips">
                    {CORES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`loader-chip ${core === c.id ? "active" : ""}`}
                        onClick={() => setCore(c.id)}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="row-2">
                  <div className="field">
                    <label>{tr("Версия Minecraft", "Minecraft version")}</label>
                    <select
                      className="styled-select"
                      value={mcVersion}
                      onChange={(e) => setMcVersion(e.target.value)}
                    >
                      {releaseVersions.length === 0 ? (
                        <option value={mcVersion}>{mcVersion}</option>
                      ) : (
                        releaseVersions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.id}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {core !== "vanilla" && (
                    <div className="field">
                      <label>{tr(`Версия ядра (${core})`, `Core version (${core})`)}</label>
                      <select
                        className="styled-select"
                        disabled={loadingCoreVersions || coreVersions.length === 0}
                        value={coreVersion}
                        onChange={(e) => setCoreVersion(e.target.value)}
                      >
                        {loadingCoreVersions ? (
                          <option value="">{tr("Загрузка сборок...", "Loading builds...")}</option>
                        ) : coreVersions.length === 0 ? (
                          <option value="">{tr(`Нет сборок для ${mcVersion}`, `No builds for ${mcVersion}`)}</option>
                        ) : (
                          coreVersions.map((cv) => (
                            <option key={cv.version} value={cv.version}>
                              {cv.version}
                              {cv.stable ? tr(" (рекомендуемая)", " (recommended)") : ""}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                </div>

                <div className="custom-box">
                  <div className="group-title">{tr("Выделение ресурсов", "Resource allocation")}</div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("ОЗУ (RAM)", "RAM")}</div>
                      <div className="setting-hint num">{tr(`На ПК: ${totalRamGb} ГБ`, `System: ${totalRamGb} GB`)}</div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={1}
                        max={totalRamGb}
                        step={0.5}
                        value={memGb}
                        onChange={(e) =>
                          setMemoryMb(Math.round(Number(e.target.value) * 1024))
                        }
                      />
                      <span className="value-badge num">{memGb} {tr("ГБ", "GB")}</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("Процессор (CPU)", "Processor (CPU)")}</div>
                      <div className="setting-hint num">
                        {tr(`Потоков на ПК: ${specs.cpuThreads}`, `System threads: ${specs.cpuThreads}`)}
                      </div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={1}
                        max={specs.cpuThreads}
                        step={1}
                        value={cpuThreads}
                        onChange={(e) => setCpuThreads(Number(e.target.value))}
                      />
                      <span className="value-badge num">{cpuThreads} {tr("пот.", "thr.")}</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("Видеокарта (GPU)", "Graphics (GPU)")}</div>
                      <div className="setting-hint">{specs.gpuName}</div>
                    </div>
                    <div className="setting-control">
                      <div className="segmented">
                        <button
                          type="button"
                          className={`seg-btn ${gpuMode === "none" ? "active" : ""}`}
                          onClick={() => setGpuMode("none")}
                        >
                          {tr("Только консоль", "Console only")}
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${gpuMode === "dedicated" ? "active" : ""}`}
                          onClick={() => setGpuMode("dedicated")}
                        >
                          {tr("Разрешить", "Allow")}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("Место на диске", "Disk space")}</div>
                      <div className="setting-hint num">
                        {tr(`Свободно: ${specs.freeDiskGb} ГБ`, `Free: ${specs.freeDiskGb} GB`)}
                      </div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={1}
                        max={maxDiskGb}
                        step={1}
                        value={Math.min(diskLimitGb, maxDiskGb)}
                        onChange={(e) => setDiskLimitGb(Math.min(Number(e.target.value), maxDiskGb))}
                      />
                      <span className="value-badge num">{Math.min(diskLimitGb, maxDiskGb)} {tr("ГБ", "GB")}</span>
                    </div>
                  </div>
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
                  <label>{tr("Папка сервера (необязательно)", "Server folder (optional)")}</label>
                  <div className="input-with-btn">
                    <input
                      type="text"
                      readOnly
                      className="mono"
                      placeholder={tr("По умолчанию в папке CubeX", "Default inside CubeX folder")}
                      value={customDir}
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        const sel = await open({ directory: true, multiple: false });
                        if (typeof sel === "string") {
                          await updateDiskForPath(sel);
                        }
                      }}
                    >
                      {tr("Выбрать", "Browse")}
                    </button>
                    {customDir && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => updateDiskForPath("")}
                      >
                        {tr("Сбросить", "Reset")}
                      </button>
                    )}
                  </div>
                </div>

                <label className="switch-card" style={{ cursor: "pointer" }}>
                  <div>
                    <div className="switch-title">{tr("Принять правила Minecraft (EULA)", "Accept Minecraft EULA")}</div>
                    <div className="muted small">
                      {tr("Обязательно для запуска сервера", "Required to start the server")}
                    </div>
                  </div>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={eulaAccepted}
                      onChange={(e) => setEulaAccepted(e.target.checked)}
                    />
                    <span className="slider" />
                  </label>
                </label>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowCreate(false)}
                  >
                    {tr("Отмена", "Cancel")}
                  </button>
                  <button type="submit" className="btn primary" disabled={!eulaAccepted}>
                    {tr("Создать сервер", "Create server")}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {setupServerId !== null &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Установка ядра сервера", "Installing server core")}</h2>
              </div>
              <div className="modal-body">
                <div className="download-log-box mono">
                  {setupLogs.map((l, i) => (
                    <div key={i} className="log-line">
                      {l}
                    </div>
                  ))}
                  <div ref={setupEndRef} />
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn danger"
                    disabled={setupCancelling}
                    onClick={async () => {
                      if (!setupServerId || setupCancelling) return;
                      setupCancelledRef.current = true;
                      setSetupCancelling(true);
                      setSetupLogs((prev) => [
                        ...prev,
                        tr(
                          "Отмена установки и удаление файлов сервера...",
                          "Cancelling installation and removing server files..."
                        ),
                      ]);
                      try {
                        await api.cancelDownload(`server:${setupServerId}`);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    {setupCancelling
                      ? tr("Отмена...", "Cancelling...")
                      : tr("Отменить загрузку", "Cancel download")}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {confirmDelete &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Удалить сервер?", "Delete server?")}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setConfirmDelete(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <p>
                  {tr("Вы действительно хотите удалить сервер", "Are you sure you want to delete server")}{" "}
                  <strong>{tr(`«${confirmDelete.name}»`, `"${confirmDelete.name}"`)}</strong>{" "}
                  {tr("и все его миры?", "and all of its worlds?")}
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
    </div>
  );
}

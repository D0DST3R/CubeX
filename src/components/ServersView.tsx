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

interface Props {
  onNotify: (msg: string, isError?: boolean) => void;
}

const CORES: { id: ServerCore; label: string }[] = [
  { id: "paper", label: "Paper" },
  { id: "purpur", label: "Purpur" },
  { id: "vanilla", label: "Vanilla" },
  { id: "fabric", label: "Fabric" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
];

export function ServersView({ onNotify }: Props) {
  const [servers, setServers] = useState<ServerConfig[]>([]);
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [specs, setSpecs] = useState<SystemSpecs>({
    totalRamMb: 16384,
    cpuThreads: 8,
    gpuName: "Встроенная графика",
    freeDiskGb: 100,
  });
  const [mcVersions, setMcVersions] = useState<McVersionEntry[]>([]);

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
      const newMax = Math.max(5, Math.min(2000, freeGb));
      setDiskLimitGb((prev) => Math.max(5, Math.min(prev, newMax)));
    } catch {
      // ignore
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createServer({
        name,
        mcVersion,
        core,
        coreVersion: core === "vanilla" ? null : coreVersion || null,
        memoryMb,
        cpuThreads,
        gpuMode,
        diskLimitGb,
        eulaAccepted,
        port,
        customDir: customDir.trim() ? customDir.trim() : null,
        cover,
      });
      setShowCreate(false);
      setCover(null);
      setEulaAccepted(false);
      await loadServers();

      setSetupServerId(created.id);
      setSetupLogs([`Создание сервера «${created.name}»...`]);
      try {
        await api.setupServerCore(created.id);
        await loadServers();
        onNotify(`Сервер «${created.name}» готов`);
        setSetupServerId(null);
        setActiveServerId(created.id);
      } catch (err) {
        onNotify(String(err), true);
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
      onNotify(`Сервер «${srv.name}» удалён`);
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
  const maxDiskGb = Math.max(5, Math.min(2000, specs.freeDiskGb));
  const releaseVersions = mcVersions.filter((v) => v.type === "release");

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1>Сервера</h1>
        </div>
        <button className="btn primary" onClick={() => setShowCreate(true)}>
          <Plus size={16} />
          Создать сервер
        </button>
      </div>

      {loading ? (
        <div className="empty-state">Загрузка серверов...</div>
      ) : servers.length === 0 ? (
        <div className="empty-state">
          <Server size={42} className="empty-icon" />
          <h2>Серверов пока нет</h2>
          <p className="muted">
            Создайте свой локальный сервер: выберите ядро, версию, выделите ресурсы и управляйте им как на хостинге.
          </p>
          <button className="btn primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} />
            Создать первый сервер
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
                  {isRunning && <span className="running-tag">Работает</span>}
                </div>

                <div className="square-spacer" />

                <div className="server-card-actions">
                  <button
                    className="btn primary"
                    onClick={() => setActiveServerId(srv.id)}
                  >
                    <Settings2 size={15} />
                    Панель
                  </button>
                  <button
                    className="btn icon-btn danger"
                    disabled={isRunning}
                    title="Удалить сервер"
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
                <h2>Новый локальный сервер</h2>
                <button className="btn icon-btn" onClick={() => setShowCreate(false)}>
                  <X size={16} />
                </button>
              </div>

              <form className="modal-body" onSubmit={handleCreate}>
                <div className="row-2">
                  <div className="field">
                    <label>Название сервера</label>
                    <input
                      type="text"
                      required
                      placeholder="Мой сервер"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Порт</label>
                    <input
                      type="number"
                      className="num"
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Ядро / загрузчик</label>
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
                    <label>Версия Minecraft</label>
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
                      <label>Версия ядра ({core})</label>
                      <select
                        className="styled-select"
                        disabled={loadingCoreVersions || coreVersions.length === 0}
                        value={coreVersion}
                        onChange={(e) => setCoreVersion(e.target.value)}
                      >
                        {loadingCoreVersions ? (
                          <option value="">Загрузка сборок...</option>
                        ) : coreVersions.length === 0 ? (
                          <option value="">Нет сборок для {mcVersion}</option>
                        ) : (
                          coreVersions.map((cv) => (
                            <option key={cv.version} value={cv.version}>
                              {cv.version}
                              {cv.stable ? " (рекомендуемая)" : ""}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                </div>

                <div className="custom-box">
                  <div className="group-title">Выделение ресурсов</div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">ОЗУ (RAM)</div>
                      <div className="setting-hint num">На ПК: {totalRamGb} ГБ</div>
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
                      <span className="value-badge num">{memGb} ГБ</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">Процессор (CPU)</div>
                      <div className="setting-hint num">
                        Потоков на ПК: {specs.cpuThreads}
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
                      <span className="value-badge num">{cpuThreads} пот.</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">Видеокарта (GPU)</div>
                      <div className="setting-hint">{specs.gpuName}</div>
                    </div>
                    <div className="setting-control">
                      <div className="segmented">
                        <button
                          type="button"
                          className={`seg-btn ${gpuMode === "none" ? "active" : ""}`}
                          onClick={() => setGpuMode("none")}
                        >
                          Только консоль
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${gpuMode === "dedicated" ? "active" : ""}`}
                          onClick={() => setGpuMode("dedicated")}
                        >
                          Разрешить
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">Место на диске</div>
                      <div className="setting-hint num">
                        Свободно: {specs.freeDiskGb} ГБ
                      </div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={5}
                        max={maxDiskGb}
                        step={5}
                        value={Math.min(diskLimitGb, maxDiskGb)}
                        onChange={(e) => setDiskLimitGb(Number(e.target.value))}
                      />
                      <span className="value-badge num">{diskLimitGb} ГБ</span>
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
                  onError={(m) => onNotify(m, true)}
                />

                <div className="field">
                  <label>Папка сервера (необязательно)</label>
                  <div className="input-with-btn">
                    <input
                      type="text"
                      readOnly
                      className="mono"
                      placeholder="По умолчанию в папке CubeX"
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
                      Выбрать
                    </button>
                    {customDir && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => updateDiskForPath("")}
                      >
                        Сбросить
                      </button>
                    )}
                  </div>
                </div>

                <label className="switch-card" style={{ cursor: "pointer" }}>
                  <div>
                    <div className="switch-title">Принять правила Minecraft (EULA)</div>
                    <div className="muted small">
                      Обязательно для запуска сервера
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
                    Отмена
                  </button>
                  <button type="submit" className="btn primary" disabled={!eulaAccepted}>
                    Создать сервер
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
                <h2>Установка ядра сервера</h2>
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
                <h2>Удалить сервер?</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setConfirmDelete(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <p>
                  Вы действительно хотите удалить сервер{" "}
                  <strong>«{confirmDelete.name}»</strong> и все его миры?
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
    </div>
  );
}

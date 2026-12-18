import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Package,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Shield,
  Terminal,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import { getCommandSuggestions } from "../data/serverCommands";
import { analyzeCrashLog } from "../utils/crashAnalyzer";
import type {
  CustomCover,
  FirewallConfig,
  InstalledFile,
  LoaderVersionEntry,
  McVersionEntry,
  ModrinthHit,
  NetworkInfo,
  ServerBackupEntry,
  ServerConfig,
  ServerCore,
  ServerFileEntry,
  ServerMetrics,
  ServerProperties,
  SystemSpecs,
} from "../types";
import { CoverPicker } from "./CoverPicker";
import { useFileDrop } from "../utils/useDragDrop";

interface Props {
  server: ServerConfig;
  specs: SystemSpecs;
  mcVersions: McVersionEntry[];
  onBack: () => void;
  onServerUpdated: (srv: ServerConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type PanelTab =
  | "console"
  | "monitoring"
  | "content"
  | "properties"
  | "files"
  | "network"
  | "backups";

function Sparkline({
  values,
  max,
  unit,
}: {
  values: number[];
  max: number;
  unit: string;
}) {
  const data = values.length > 1 ? values : [0, values[0] ?? 0];
  const w = 260;
  const h = 72;
  const safeMax = Math.max(1, max);
  const peak = Math.max(...data);
  const coords = data.map((v, i) => {
    const x = (i / Math.max(1, data.length - 1)) * w;
    const y = h - 6 - Math.min(1, Math.max(0, v / safeMax)) * (h - 14);
    return { x, y };
  });
  const linePts = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPts = `0,${h} ${linePts} ${w},${h}`;
  return (
    <div className="area-chart-wrap">
      <div className="area-chart-meta muted small num">
        <span>0{unit}</span>
        <span>Пик: {Math.round(peak)}{unit}</span>
        <span>{Math.round(safeMax)}{unit}</span>
      </div>
      <svg className="area-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <line x1="0" y1={h * 0.25} x2={w} y2={h * 0.25} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
        <line x1="0" y1={h * 0.5} x2={w} y2={h * 0.5} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
        <line x1="0" y1={h * 0.75} x2={w} y2={h * 0.75} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
        <polygon fill="rgba(255, 255, 255, 0.12)" points={areaPts} />
        <polyline fill="none" stroke="#ffffff" strokeWidth="2" points={linePts} />
      </svg>
    </div>
  );
}

function stripAnsi(line: string): string {
  return line
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/\[(?:[0-9]{1,3};)*[0-9]{1,3}m/g, "");
}

function classifyLogLine(rawLine: string): string {
  const upper = rawLine.toUpperCase();
  if (
    rawLine.includes("38;2;255;85;85") ||
    upper.includes("[ERR]") ||
    upper.includes("/ERROR]") ||
    upper.includes("/FATAL]") ||
    upper.includes("EXCEPTION") ||
    upper.includes("UNKNOWN OR INCOMPLETE COMMAND") ||
    rawLine.includes("<--[HERE]")
  ) {
    return "log-err";
  }
  if (upper.includes("/WARN]") || upper.includes("WARNING")) {
    return "log-warn";
  }
  const clean = stripAnsi(rawLine);
  if (/\]:\s*(?:\[Not Secure\]\s*)?<[^>]+>\s/.test(clean)) {
    return "log-chat";
  }
  return "log-info";
}

const CORES: { id: ServerCore; label: string }[] = [
  { id: "paper", label: "Paper" },
  { id: "purpur", label: "Purpur" },
  { id: "vanilla", label: "Vanilla" },
  { id: "fabric", label: "Fabric" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
];

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function formatBytes(b: number): string {
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.max(1, Math.round(b / 1024))} КБ`;
}

export function ServerPanel({
  server,
  specs,
  mcVersions,
  onBack,
  onServerUpdated,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<PanelTab>("console");
  const [running, setRunning] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);

  const [logs, setLogs] = useState<string[]>([]);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [cmdInput, setCmdInput] = useState("");
  const [suggestIdx, setSuggestIdx] = useState(0);
  const consoleBoxRef = useRef<HTMLDivElement | null>(null);

  const [metrics, setMetrics] = useState<ServerMetrics>({
    running: false,
    pid: null,
    cpuPercent: 0,
    ramUsedMb: 0,
    diskUsedMb: 0,
    uptimeSec: 0,
    onlinePlayers: [],
  });
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);

  const [nextCore, setNextCore] = useState<ServerCore>(server.core);
  const [nextVersion, setNextVersion] = useState<string>(server.mcVersion);
  const [nextCoreVersion, setNextCoreVersion] = useState<string>(server.coreVersion ?? "");
  const [coreVersions, setCoreVersions] = useState<LoaderVersionEntry[]>([]);
  const [loadingCoreVersions, setLoadingCoreVersions] = useState(false);
  const [switchingCore, setSwitchingCore] = useState(false);

  const [contentKind, setContentKind] = useState<"core" | "datapack">("core");
  const [contentQuery, setContentQuery] = useState("");
  const [contentHits, setContentHits] = useState<ModrinthHit[]>([]);
  const [installedContent, setInstalledContent] = useState<InstalledFile[]>([]);
  const [searchingContent, setSearchingContent] = useState(false);
  const [installingProjId, setInstallingProjId] = useState<string | null>(null);

  const [backups, setBackups] = useState<ServerBackupEntry[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [updatingSrvContent, setUpdatingSrvContent] = useState(false);

  const isDraggingServerFile = useFileDrop(
    tab === "files" || tab === "content",
    async (paths) => {
      let added = 0;
      for (const p of paths) {
        try {
          if (tab === "files") {
            await api.serverUploadFile(server.id, cwd, p);
            added++;
          } else if (tab === "content") {
            const low = p.toLowerCase();
            if (!low.endsWith(".jar") && !low.endsWith(".zip")) continue;
            await api.importLocalServerContent(
              server.id,
              contentKind === "datapack" ? "datapack" : null,
              p
            );
            added++;
          }
        } catch (err) {
          onNotify(String(err), true);
        }
      }
      if (added > 0) {
        if (tab === "files") {
          await loadFiles(cwd);
        } else {
          await loadServerContent();
        }
        onNotify(`Загружено файлов: ${added}`);
      }
    }
  );

  const [propsDraft, setPropsDraft] = useState<ServerProperties | null>(null);
  const [propsSearch, setPropsSearch] = useState("");
  const [propsCategory, setPropsCategory] = useState<string>("all");
  const propsFormRef = useRef<HTMLFormElement | null>(null);
  const [customCovers, setCustomCovers] = useState<CustomCover[]>([]);

  const [cwd, setCwd] = useState("");
  const [files, setFiles] = useState<ServerFileEntry[]>([]);
  const [editingFilePath, setEditingFilePath] = useState<string | null>(null);
  const [editingFileText, setEditingFileText] = useState("");
  const [newFolderModal, setNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");

  const [netInfo, setNetInfo] = useState<NetworkInfo | null>(null);
  const [netBusy, setNetBusy] = useState(false);
  const [fwPort, setFwPort] = useState<number>(server.port);
  const [fwProto, setFwProto] = useState<string>("TCP/UDP");
  const [fwPortNote, setFwPortNote] = useState<string>("");
  const [fwIp, setFwIp] = useState<string>("");
  const [fwIpAction, setFwIpAction] = useState<"allow" | "block">("block");
  const [fwIpNote, setFwIpNote] = useState<string>("");

  useEffect(() => {
    api.getCustomCovers().then(setCustomCovers).catch(() => {});
    api.fetchServerLogs(server.id).then(setLogs).catch(() => {});
    api
      .fetchServerMetrics(server.id)
      .then((m) => {
        setMetrics(m);
        setRunning(m.running);
      })
      .catch(() => {});

    const u1 = listen<{ serverId: string; line: string }>("server-log", (ev) => {
      if (ev.payload.serverId !== server.id) return;
      setLogs((prev) => [...prev.slice(-500), ev.payload.line]);
    });
    const u2 = listen<{ serverId: string; running: boolean }>(
      "server-status",
      (ev) => {
        if (ev.payload.serverId !== server.id) return;
        setRunning(ev.payload.running);
      }
    );

    return () => {
      u1.then((fn) => fn());
      u2.then((fn) => fn());
    };
  }, [server.id]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (consoleBoxRef.current) {
      consoleBoxRef.current.scrollTop = consoleBoxRef.current.scrollHeight;
    }
  }, [logs, tab]);

  useEffect(() => {
    if (tab !== "monitoring" && !running) return;
    const poll = () => {
      api
        .fetchServerMetrics(server.id)
        .then((m) => {
          setMetrics(m);
          setRunning(m.running);
          if (m.running) {
            setCpuHistory((prev) => [...prev.slice(-29), m.cpuPercent]);
            setRamHistory((prev) => [...prev.slice(-29), m.ramUsedMb]);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => clearInterval(timer);
  }, [tab, running, server.id]);

  useEffect(() => {
    if (tab === "properties") {
      api
        .readServerProps(server.id)
        .then(setPropsDraft)
        .catch((e) => onNotify(String(e), true));
    } else if (tab === "files") {
      loadFiles(cwd);
    } else if (tab === "network") {
      api.serverNetworkInfo(server.id).then(setNetInfo).catch(() => {});
    } else if (tab === "backups") {
      loadBackups();
    } else if (tab === "content") {
      loadServerContent();
      runContentSearch(contentQuery);
    }
  }, [tab, server.id, server.core, server.mcVersion, contentKind]);

  useEffect(() => {
    if (tab !== "content") return;
    if (nextCore === "vanilla") {
      setCoreVersions([]);
      setNextCoreVersion("");
      return;
    }
    let cancelled = false;
    setLoadingCoreVersions(true);
    api
      .listServerCoreVersions(nextCore, nextVersion)
      .then((list) => {
        if (cancelled) return;
        setCoreVersions(list);
        if (
          nextCore === server.core &&
          nextVersion === server.mcVersion &&
          server.coreVersion &&
          list.some((x) => x.version === server.coreVersion)
        ) {
          setNextCoreVersion(server.coreVersion);
        } else {
          const rec = list.find((v) => v.stable) ?? list[0];
          setNextCoreVersion(rec ? rec.version : "");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCoreVersions([]);
          setNextCoreVersion("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCoreVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, nextCore, nextVersion, server.core, server.mcVersion, server.coreVersion]);

  useEffect(() => {
    if (tab !== "properties" || !propsFormRef.current) return;
    const q = propsSearch.trim().toLowerCase();
    const sections = propsFormRef.current.querySelectorAll<HTMLElement>("[data-prop-cat]");
    sections.forEach((sec) => {
      const cat = sec.dataset.propCat ?? "";
      const catOk = propsCategory === "all" || propsCategory === cat;
      let anyVisible = false;
      sec.querySelectorAll<HTMLElement>(".setting-row").forEach((row) => {
        const text = (row.textContent ?? "").toLowerCase();
        const match = catOk && (!q || text.includes(q));
        row.style.display = match ? "" : "none";
        if (match) anyVisible = true;
      });
      sec.style.display = anyVisible ? "" : "none";
    });
  }, [tab, propsSearch, propsCategory, propsDraft]);

  const loadFiles = async (rel: string) => {
    try {
      const list = await api.serverListFiles(server.id, rel);
      setFiles(list);
      setCwd(rel);
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const loadBackups = async () => {
    try {
      const list = await api.serverListBackups(server.id);
      setBackups(list);
    } catch {}
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    try {
      const created = await api.serverCreateBackup(server.id, null);
      await loadBackups();
      onNotify(`Бэкап создан: ${created.filename}`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    setBackupBusy(true);
    try {
      await api.serverRestoreBackup(server.id, filename);
      onNotify(`Бэкап ${filename} восстановлен`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    try {
      await api.serverDeleteBackup(server.id, filename);
      await loadBackups();
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleAutomationUpdate = async (autoCrash: boolean, schedMin: number) => {
    try {
      const updated = await api.serverUpdateAutomation(server.id, autoCrash, schedMin);
      onServerUpdated(updated);
      onNotify("Настройки автоматизации сохранены");
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const contentKindArg = contentKind === "datapack" ? "datapack" : null;

  const loadServerContent = async () => {
    try {
      const list = await api.serverListContent(server.id, contentKindArg);
      setInstalledContent(list);
    } catch {}
  };

  const runContentSearch = async (q: string) => {
    if (contentKind === "core" && server.core === "vanilla") {
      setContentHits([]);
      return;
    }
    setSearchingContent(true);
    try {
      const res = await api.serverSearchContent(server.id, q.trim(), 0, contentKindArg);
      setContentHits(res.hits);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setSearchingContent(false);
    }
  };

  const handleStart = async () => {
    setBusyAction(true);
    try {
      await api.runServer(server.id);
      setRunning(true);
      onNotify(`Сервер «${server.name}» запускается`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleStop = async (force: boolean) => {
    try {
      await api.haltServer(server.id, force);
      if (force) setRunning(false);
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleRestart = async () => {
    setStatusMenuOpen(false);
    setBusyAction(true);
    try {
      await api.haltServer(server.id, false);
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const m = await api.fetchServerMetrics(server.id);
        if (!m.running) break;
      }
      await api.runServer(server.id);
      setRunning(true);
      onNotify(`Сервер «${server.name}» перезапущен`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendCmd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    try {
      await api.serverConsoleCmd(server.id, cmdInput);
      setCmdInput("");
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleSignEula = async () => {
    try {
      const updated = await api.acceptServerEula(server.id);
      onServerUpdated(updated);
      onNotify("EULA подписано");
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleSwitchCore = async () => {
    setSwitchingCore(true);
    setTab("console");
    try {
      const updated = await api.switchServerCore(
        server.id,
        nextCore,
        nextVersion,
        nextCore === "vanilla" ? null : nextCoreVersion || null
      );
      onServerUpdated(updated);
      onNotify("Ядро сервера обновлено");
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setSwitchingCore(false);
    }
  };

  const handleInstallContent = async (hit: ModrinthHit) => {
    setInstallingProjId(hit.projectId);
    try {
      const filename = await api.serverInstallContent(
        server.id,
        hit.projectId,
        contentKindArg
      );
      await loadServerContent();
      onNotify(`Установлено: ${filename}`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setInstallingProjId(null);
    }
  };

  const handleSaveProps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propsDraft) return;
    try {
      const updated = await api.writeServerProps(server.id, propsDraft);
      onServerUpdated(updated);
      onNotify("Настройки server.properties сохранены");
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const openTextEditor = async (entry: ServerFileEntry) => {
    try {
      const content = await api.serverReadFile(server.id, entry.relPath);
      setEditingFilePath(entry.relPath);
      setEditingFileText(content);
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const saveTextFile = async () => {
    if (!editingFilePath) return;
    try {
      await api.serverWriteFile(server.id, editingFilePath, editingFileText);
      setEditingFilePath(null);
      await loadFiles(cwd);
      onNotify("Файл сохранён");
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleUploadFile = async () => {
    const file = await open({ multiple: false });
    if (typeof file !== "string") return;
    try {
      await api.serverUploadFile(server.id, cwd, file);
      await loadFiles(cwd);
      onNotify("Файл добавлен");
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    const target = cwd ? `${cwd}/${clean}` : clean;
    try {
      await api.serverCreateFolder(server.id, target);
      setNewFolderModal(false);
      setNewFolderName("");
      await loadFiles(cwd);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleSaveFirewallConfig = async (nextCfg: FirewallConfig) => {
    setNetBusy(true);
    try {
      const updated = await api.serverUpdateFirewall(server.id, nextCfg);
      setNetInfo(updated);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setNetBusy(false);
    }
  };

  const handleAddPortRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setNetBusy(true);
    try {
      const updated = await api.serverAddFwPort(
        server.id,
        fwPort,
        fwPort,
        fwProto,
        fwPortNote
      );
      setNetInfo(updated);
      setFwPortNote("");
      onNotify("Правило порта добавлено");
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setNetBusy(false);
    }
  };

  const handleAddIpRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setNetBusy(true);
    try {
      const updated = await api.serverAddFwIp(server.id, fwIp, fwIpAction, fwIpNote);
      setNetInfo(updated);
      setFwIp("");
      setFwIpNote("");
      onNotify("IP-правило добавлено");
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setNetBusy(false);
    }
  };

  const releaseVersions = mcVersions.filter((v) => v.type === "release");
  const isPluginCore = server.core === "paper" || server.core === "purpur";
  const ramPct = Math.min(100, Math.round((metrics.ramUsedMb / Math.max(1, server.memoryMb)) * 100));
  const diskLimitMb = server.diskLimitGb * 1024;
  const diskPct = Math.min(100, Math.round((metrics.diskUsedMb / Math.max(1, diskLimitMb)) * 100));

  return (
    <div className="view-container">
      {isDraggingServerFile && (
        <div className="drop-overlay">
          {tab === "files"
            ? `Отпустите файлы, чтобы загрузить в /${cwd}`
            : "Отпустите .jar / .zip файлы, чтобы установить на сервер"}
        </div>
      )}
      <div className="server-panel-header">
        <div className="server-panel-left">
          <button className="btn icon-btn" onClick={onBack} title="К списку серверов">
            <ArrowLeft size={16} />
          </button>
          <div>
            <div className="server-title-row">
              <h1>{server.name}</h1>
            </div>
            <div className="muted small num">
              {server.core} · {server.mcVersion} · localhost:{server.port}
            </div>
          </div>
        </div>

        <div className="server-panel-actions" ref={statusMenuRef} style={{ position: "relative" }}>
          <button
            type="button"
            className="account-pill"
            disabled={busyAction || switchingCore}
            onClick={() => setStatusMenuOpen((o) => !o)}
          >
            <span className="account-pill-name">
              {busyAction ? "Выполняется..." : running ? "Работает" : "Выключен"}
            </span>
            <ChevronDown size={14} className={`chev ${statusMenuOpen ? "open" : ""}`} />
          </button>

          {statusMenuOpen && (
            <div className="account-dropdown" style={{ minWidth: 180 }}>
              {running ? (
                <>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={handleRestart}
                  >
                    Перезапустить
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setStatusMenuOpen(false);
                      handleStop(false);
                    }}
                  >
                    Остановить
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    style={{ color: "#f87171" }}
                    onClick={() => {
                      setStatusMenuOpen(false);
                      handleStop(true);
                    }}
                  >
                    Убить
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setStatusMenuOpen(false);
                    handleStart();
                  }}
                >
                  Запустить
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {!server.eulaAccepted && (
        <div className="eula-banner">
          <div>
            <strong>Требуется принятие правил сервера</strong>
            <div className="muted small">
              Для запуска локального сервера Minecraft необходимо принять лицензионное соглашение Mojang (eula.txt).
            </div>
          </div>
          <button className="btn primary" onClick={handleSignEula}>
            <CheckCircle2 size={15} />
            Подписать EULA
          </button>
        </div>
      )}

      <div className="segmented">
        <button
          type="button"
          className={`seg-btn ${tab === "console" ? "active" : ""}`}
          onClick={() => setTab("console")}
        >
          <Terminal size={14} /> Консоль
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "monitoring" ? "active" : ""}`}
          onClick={() => setTab("monitoring")}
        >
          <Activity size={14} /> Мониторинг
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "content" ? "active" : ""}`}
          onClick={() => setTab("content")}
        >
          <Package size={14} />{" "}
          {server.core === "vanilla"
            ? "Ядро"
            : isPluginCore
              ? "Ядро и плагины"
              : "Ядро и моды"}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "properties" ? "active" : ""}`}
          onClick={() => setTab("properties")}
        >
          <Settings size={14} /> server.properties
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "files" ? "active" : ""}`}
          onClick={() => setTab("files")}
        >
          <Folder size={14} /> Файлы
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "network" ? "active" : ""}`}
          onClick={() => setTab("network")}
        >
          <Shield size={14} /> Фаервол и порты
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "backups" ? "active" : ""}`}
          onClick={() => setTab("backups")}
        >
          <Archive size={14} /> Бэкапы и авто
        </button>
      </div>

      {tab === "console" && (() => {
        const suggestions = running
          ? getCommandSuggestions(cmdInput, metrics.onlinePlayers)
          : [];
        const visibleLogs = onlyErrors
          ? logs.filter((l) => classifyLogLine(l) === "log-err" || classifyLogLine(l) === "log-warn")
          : logs;
        const crashHint = !running ? analyzeCrashLog(logs.join("\n")) : null;
        return (
          <div className="settings-groups">
            {crashHint && (
              <div className="modrinth-notice" style={{ borderColor: "#f87171", color: "#fecaca" }}>
                <strong>Причина сбоя:</strong> {crashHint}
              </div>
            )}
            <div className="settings-section">
              <div className="console-toolbar">
                <div className="muted small num">
                  Строк: {visibleLogs.length}
                </div>
                <div className="console-tools-right">
                  <button
                    type="button"
                    className={`btn small-btn ${onlyErrors ? "primary" : ""}`}
                    onClick={() => setOnlyErrors((v) => !v)}
                  >
                    Только ошибки
                  </button>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(logs.join("\n"));
                      onNotify("Лог скопирован");
                    }}
                  >
                    <Copy size={13} /> Копировать
                  </button>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => setLogs([])}
                  >
                    Очистить
                  </button>
                </div>
              </div>

              <div className="server-console-box mono" ref={consoleBoxRef}>
                {visibleLogs.length === 0 ? (
                  <div className="muted">
                    {onlyErrors
                      ? "Ошибок и предупреждений нет."
                      : "Консоль пуста. Нажмите «Выключен -> Запустить», чтобы стартовать сервер."}
                  </div>
                ) : (
                  visibleLogs.map((line, idx) => (
                    <div key={idx} className={`log-line ${classifyLogLine(line)}`}>
                      {stripAnsi(line)}
                    </div>
                  ))
                )}
              </div>

              <div className="console-input-wrap">
                {suggestions.length > 0 && (
                  <div className="cmd-suggestions">
                    {suggestions.map((s, idx) => (
                      <button
                        key={`${s.label}-${idx}`}
                        type="button"
                        className={`cmd-suggest-item ${idx === suggestIdx % suggestions.length ? "active" : ""}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setCmdInput(s.insertText);
                          setSuggestIdx(0);
                        }}
                      >
                        <span className="mono">{s.label}</span>
                        <span className="muted small">{s.desc}</span>
                      </button>
                    ))}
                  </div>
                )}

                <form className="offline-form" onSubmit={handleSendCmd}>
                  <input
                    type="text"
                    className="mono"
                    disabled={!running}
                    placeholder={
                      running
                        ? "Введите команду сервера (Tab — автодополнение)..."
                        : "Запустите сервер, чтобы отправлять команды"
                    }
                    value={cmdInput}
                    onChange={(e) => {
                      setCmdInput(e.target.value);
                      setSuggestIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (suggestions.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSuggestIdx((i) => (i + 1) % suggestions.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setSuggestIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
                      } else if (e.key === "Tab") {
                        e.preventDefault();
                        const pick = suggestions[suggestIdx % suggestions.length];
                        if (pick) {
                          setCmdInput(pick.insertText);
                          setSuggestIdx(0);
                        }
                      }
                    }}
                  />
                  <button type="submit" className="btn primary" disabled={!running}>
                    <Send size={15} />
                    Отправить
                  </button>
                </form>
              </div>

              {running && (
                <div className="quick-cmds">
                  {["list", "save-all", "time set day", "weather clear"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="loader-chip mono"
                      onClick={() => api.serverConsoleCmd(server.id, c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="settings-section">
              <div className="group-title">
                <Users size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                Игроки онлайн ({metrics.onlinePlayers.length})
              </div>
              {!running ? (
                <div className="muted small">Запустите сервер, чтобы видеть подключённых игроков.</div>
              ) : metrics.onlinePlayers.length === 0 ? (
                <div className="muted small">Сейчас на сервере никого нет.</div>
              ) : (
                <div className="installed-items">
                  {metrics.onlinePlayers.map((p) => (
                    <div key={p} className="installed-row">
                      <span className="mono small">{p}</span>
                      <div className="installed-right">
                        <button
                          type="button"
                          className="btn small-btn"
                          onClick={() => api.serverConsoleCmd(server.id, `op ${p}`)}
                        >
                          OP
                        </button>
                        <button
                          type="button"
                          className="btn small-btn"
                          onClick={() => api.serverConsoleCmd(server.id, `whitelist add ${p}`)}
                        >
                          Whitelist +
                        </button>
                        <button
                          type="button"
                          className="btn small-btn"
                          onClick={() => api.serverConsoleCmd(server.id, `kick ${p}`)}
                        >
                          Кик
                        </button>
                        <button
                          type="button"
                          className="btn small-btn danger"
                          onClick={() => api.serverConsoleCmd(server.id, `ban ${p}`)}
                        >
                          Бан
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {tab === "monitoring" && (
        <div className="metrics-grid">
          <div className="settings-section metric-card">
            <div className="metric-head">
              <Cpu size={16} />
              <span>Процессор (CPU)</span>
            </div>
            <div className="metric-val num">{metrics.cpuPercent.toFixed(1)}%</div>
            <div className="muted small num">
              Лимит: {server.cpuThreads} из {specs.cpuThreads} потоков
            </div>
            <Sparkline values={cpuHistory} max={100} unit="%" />
            <div className="progress-bar">
              <div
                className="progress-fill"
                style={{ width: `${Math.min(100, Math.round(metrics.cpuPercent))}%` }}
              />
            </div>
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <Activity size={16} />
              <span>Память (ОЗУ)</span>
            </div>
            <div className="metric-val num">
              {metrics.ramUsedMb} / {server.memoryMb} МБ
            </div>
            <div className="muted small num">Занято {ramPct}% от выделенной ОЗУ</div>
            <Sparkline values={ramHistory} max={server.memoryMb} unit=" МБ" />
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${ramPct}%` }} />
            </div>
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <HardDrive size={16} />
              <span>Диск сервера</span>
            </div>
            <div className="metric-val num">
              {metrics.diskUsedMb} МБ / {server.diskLimitGb} ГБ
            </div>
            <div className="muted small num">Использовано {diskPct}% квоты</div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${diskPct}%` }} />
            </div>
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <Terminal size={16} />
              <span>GPU и аптайм</span>
            </div>
            <div className="metric-val num">
              {running ? formatUptime(metrics.uptimeSec) : "00:00:00"}
            </div>
            <div className="muted small">
              GPU: {server.gpuMode === "dedicated" ? specs.gpuName : "Консольный режим (nogui)"}
            </div>
            <div className="muted small num">
              {metrics.pid ? `PID: ${metrics.pid}` : "Процесс не запущен"} · EULA:{" "}
              {server.eulaAccepted ? "подписано" : "нет"}
            </div>
          </div>
        </div>
      )}

      {tab === "content" && (
        <div className="settings-groups">
          <div className="settings-section">
            <div className="group-title">Ядро и версия сервера</div>
            <div className="field">
              <label>Ядро</label>
              <div className="loader-chips">
                {CORES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`loader-chip ${nextCore === c.id ? "active" : ""}`}
                    onClick={() => setNextCore(c.id)}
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
                  value={nextVersion}
                  onChange={(e) => setNextVersion(e.target.value)}
                >
                  {releaseVersions.length === 0 ? (
                    <option value={nextVersion}>{nextVersion}</option>
                  ) : (
                    releaseVersions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id}
                      </option>
                    ))
                  )}
                </select>
              </div>
              {nextCore !== "vanilla" && (
                <div className="field">
                  <label>Версия ядра ({nextCore})</label>
                  <select
                    className="styled-select"
                    disabled={loadingCoreVersions || coreVersions.length === 0}
                    value={nextCoreVersion}
                    onChange={(e) => setNextCoreVersion(e.target.value)}
                  >
                    {loadingCoreVersions ? (
                      <option value="">Загрузка сборок...</option>
                    ) : coreVersions.length === 0 ? (
                      <option value="">Нет сборок для {nextVersion}</option>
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
            <div>
              <button
                type="button"
                className="btn primary"
                disabled={running || switchingCore}
                onClick={handleSwitchCore}
              >
                <Download size={15} />
                {switchingCore ? "Установка ядра..." : "Установить / сменить ядро"}
              </button>
            </div>
          </div>

          <div className="settings-section">
            <CoverPicker
              value={server.cover ?? null}
              customCovers={customCovers}
              onChange={async (nextCover) => {
                try {
                  const updated = await api.setServerCover(server.id, nextCover);
                  onServerUpdated(updated);
                } catch (e) {
                  onNotify(String(e), true);
                }
              }}
              onCustomUploaded={(c) => setCustomCovers((prev) => [...prev, c])}
              onError={(m) => onNotify(m, true)}
            />
          </div>

          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">
                {contentKind === "datapack"
                  ? `Датапаки (${installedContent.length})`
                  : isPluginCore
                    ? `Плагины (${installedContent.length})`
                    : server.core === "vanilla"
                      ? "Дополнения"
                      : `Моды (${installedContent.length})`}
              </div>
              <div className="segmented">
                {contentKind === "core" && server.core !== "vanilla" && installedContent.length > 0 && (
                  <button
                    type="button"
                    className="seg-btn"
                    disabled={updatingSrvContent}
                    onClick={async () => {
                      setUpdatingSrvContent(true);
                      try {
                        const cnt = await api.updateSrvContent(server.id);
                        await loadServerContent();
                        onNotify(
                          cnt > 0
                            ? `Обновлено файлов: ${cnt}`
                            : "Все файлы уже актуальны"
                        );
                      } catch (e) {
                        onNotify(String(e), true);
                      } finally {
                        setUpdatingSrvContent(false);
                      }
                    }}
                  >
                    {updatingSrvContent ? "Проверка..." : "Обновить"}
                  </button>
                )}
                <button
                  type="button"
                  className={`seg-btn ${contentKind === "core" ? "active" : ""}`}
                  onClick={() => setContentKind("core")}
                >
                  {isPluginCore ? "Плагины" : "Моды"}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${contentKind === "datapack" ? "active" : ""}`}
                  onClick={() => setContentKind("datapack")}
                >
                  Датапаки
                </button>
              </div>
            </div>

            {contentKind === "core" && server.core === "vanilla" ? (
              <p className="muted small">
                На чистом Vanilla-сервере плагины и моды не работают. Переключите ядро выше на Paper, Purpur, Fabric, Forge или NeoForge, либо перейдите на вкладку «Датапаки».
              </p>
            ) : (
              <>
                {installedContent.length > 0 && (
                  <div className="installed-items">
                    {installedContent.map((f) => (
                      <div key={f.filename} className="installed-row">
                        <span className="mono small">{f.filename}</span>
                        <div className="installed-right">
                          <span className="muted small num">{formatBytes(f.sizeBytes)}</span>
                          <button
                            className="btn icon-btn danger"
                            onClick={async () => {
                              await api.serverDeleteContent(
                                server.id,
                                f.filename,
                                contentKindArg
                              );
                              loadServerContent();
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  className="modrinth-search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    runContentSearch(contentQuery);
                  }}
                >
                  <input
                    type="text"
                    placeholder={
                      contentKind === "datapack"
                        ? "Поиск датапаков..."
                        : isPluginCore
                          ? "Поиск плагинов..."
                          : "Поиск серверных модов..."
                    }
                    value={contentQuery}
                    onChange={(e) => setContentQuery(e.target.value)}
                  />
                  <button type="submit" className="btn icon-btn">
                    <Search size={16} />
                  </button>
                </form>

                {searchingContent ? (
                  <div className="muted small">Поиск...</div>
                ) : (
                  <div className="modrinth-list">
                    {contentHits.map((hit) => (
                      <div key={hit.projectId} className="modrinth-item">
                        <div className="modrinth-icon">
                          {hit.iconUrl ? (
                            <img src={hit.iconUrl} alt="" />
                          ) : (
                            <Package size={18} className="muted" />
                          )}
                        </div>
                        <div className="modrinth-info">
                          <div className="modrinth-title">
                            <span>{hit.title}</span>
                            <span className="muted small">от {hit.author}</span>
                          </div>
                          <div className="modrinth-desc">{hit.description}</div>
                        </div>
                        <button
                          type="button"
                          className="btn primary"
                          disabled={installingProjId === hit.projectId}
                          onClick={() => handleInstallContent(hit)}
                        >
                          <Download size={14} />
                          {installingProjId === hit.projectId ? "..." : "Установить"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === "properties" && propsDraft && (
        <form ref={propsFormRef} className="settings-groups" onSubmit={handleSaveProps}>
          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">Настройки server.properties</div>
              <button type="submit" className="btn primary">
                <Save size={15} />
                Сохранить
              </button>
            </div>
            <div className="props-toolbar">
              <div className="segmented">
                {[
                  { id: "all", label: "Все" },
                  { id: "general", label: "Основные" },
                  { id: "world", label: "Мир" },
                  { id: "players", label: "Игроки и мобы" },
                  { id: "network", label: "Сеть" },
                  { id: "rcon", label: "RCON и пакеты" },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`seg-btn ${propsCategory === c.id ? "active" : ""}`}
                    onClick={() => setPropsCategory(c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="props-search-input"
                placeholder="Поиск параметра (например: pvp, rcon, seed, port)..."
                value={propsSearch}
                onChange={(e) => setPropsSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="settings-section" data-prop-cat="general">
            <div className="group-title">Основные</div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Описание сервера (MOTD)</div>
              <div className="setting-hint">Отображается в списке серверов Minecraft</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                value={propsDraft.motd}
                onChange={(e) => setPropsDraft({ ...propsDraft, motd: e.target.value })}
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Порт сервера</div>
              <div className="setting-hint">По умолчанию 25565</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.serverPort}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, serverPort: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Макс. игроков</div>
              <div className="setting-hint">Сколько игроков может зайти одновременно</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.maxPlayers}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, maxPlayers: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Режим игры</div>
            </div>
            <div className="setting-control">
              <div className="segmented">
                {[
                  { v: "survival", l: "Выживание" },
                  { v: "creative", l: "Творческий" },
                  { v: "adventure", l: "Приключение" },
                ].map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    className={`seg-btn ${propsDraft.gamemode === o.v ? "active" : ""}`}
                    onClick={() => setPropsDraft({ ...propsDraft, gamemode: o.v })}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Сложность</div>
            </div>
            <div className="setting-control">
              <div className="segmented">
                {[
                  { v: "peaceful", l: "Мирная" },
                  { v: "easy", l: "Лёгкая" },
                  { v: "normal", l: "Нормальная" },
                  { v: "hard", l: "Сложная" },
                ].map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    className={`seg-btn ${propsDraft.difficulty === o.v ? "active" : ""}`}
                    onClick={() => setPropsDraft({ ...propsDraft, difficulty: o.v })}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Проверка лицензии (online-mode)</div>
              <div className="setting-hint">
                Отключите, чтобы на сервер могли заходить офлайн-аккаунты
              </div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.onlineMode}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, onlineMode: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Белый список (whitelist)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.whiteList}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, whiteList: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">PvP между игроками</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.pvp}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, pvp: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Командные блоки</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enableCommandBlock}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      enableCommandBlock: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          </div>

          <div className="settings-section" data-prop-cat="world">
            <div className="group-title">Мир и генерация</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Сид мира (level-seed)</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                placeholder="Случайный"
                value={propsDraft.levelSeed}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, levelSeed: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Название мира (level-name)</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                value={propsDraft.levelName}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, levelName: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Тип мира (level-type)</div>
            </div>
            <div className="setting-control wide">
              <select
                className="styled-select"
                value={propsDraft.levelType}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, levelType: e.target.value })
                }
              >
                <option value="minecraft:normal">Обычный (normal)</option>
                <option value="minecraft:flat">Суперплоский (flat)</option>
                <option value="minecraft:large_biomes">Большие биомы (large_biomes)</option>
                <option value="minecraft:amplified">Расширенный (amplified)</option>
                <option value="minecraft:single_biome_surface">Один биом</option>
              </select>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Настройки генератора (generator-settings)</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                className="mono"
                value={propsDraft.generatorSettings}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, generatorSettings: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Хардкор (hardcore)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.hardcore}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, hardcore: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Принудительный режим игры (force-gamemode)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.forceGamemode}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, forceGamemode: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Разрешить Нижний мир (allow-nether)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.allowNether}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, allowNether: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Разрешить полёт (allow-flight)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.allowFlight}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, allowFlight: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Генерация структур (generate-structures)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.generateStructures}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      generateStructures: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          </div>

          <div className="settings-section" data-prop-cat="players">
            <div className="group-title">Игроки и мобы</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Спавн монстров (spawn-monsters)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.spawnMonsters}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, spawnMonsters: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Спавн животных (spawn-animals)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.spawnAnimals}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, spawnAnimals: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Спавн жителей (spawn-npcs)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.spawnNpcs}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, spawnNpcs: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Защита спавна (spawn-protection)</div>
              <div className="setting-hint">Радиус в блоках (0 — отключено)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.spawnProtection}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    spawnProtection: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Дальность прорисовки (view-distance)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                min={2}
                max={32}
                value={propsDraft.viewDistance}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, viewDistance: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Дальность симуляции (simulation-distance)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                min={3}
                max={32}
                value={propsDraft.simulationDistance}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    simulationDistance: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Дальность видимости сущностей (%)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                min={10}
                max={500}
                value={propsDraft.entityBroadcastRangePercentage}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    entityBroadcastRangePercentage: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Макс. размер мира (max-world-size)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.maxWorldSize}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, maxWorldSize: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Уровень прав OP (op-permission-level)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                min={1}
                max={4}
                value={propsDraft.opPermissionLevel}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    opPermissionLevel: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Таймаут бездействия (мин, 0 — выкл.)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                min={0}
                value={propsDraft.playerIdleTimeout}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    playerIdleTimeout: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          </div>

          <div className="settings-section" data-prop-cat="network">
            <div className="group-title">Сеть и производительность</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">IP-адрес привязки (server-ip)</div>
              <div className="setting-hint">Оставьте пустым для всех интерфейсов</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                className="mono"
                placeholder="0.0.0.0"
                value={propsDraft.serverIp}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, serverIp: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Порог сжатия сети (network-compression-threshold)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.networkCompressionThreshold}
                onChange={(e) =>
                  setPropsDraft({
                    ...propsDraft,
                    networkCompressionThreshold: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Макс. время тика мс (max-tick-time)</div>
            </div>
            <div className="setting-control">
              <input
                type="number"
                className="num"
                value={propsDraft.maxTickTime}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, maxTickTime: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Строгий белый список (enforce-whitelist)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enforceWhitelist}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, enforceWhitelist: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Проверять подпись чата (enforce-secure-profile)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enforceSecureProfile}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      enforceSecureProfile: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Скрыть список игроков (hide-online-players)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.hideOnlinePlayers}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      hideOnlinePlayers: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Отвечать на пинг (enable-status)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enableStatus}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, enableStatus: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Блокировать VPN/прокси (prevent-proxy-connections)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.preventProxyConnections}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      preventProxyConnections: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          </div>

          <div className="settings-section" data-prop-cat="rcon">
            <div className="group-title">RCON, Query и ресурс-пак</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Включить RCON (enable-rcon)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enableRcon}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, enableRcon: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          {propsDraft.enableRcon && (
            <>
              <div className="setting-row">
                <div className="setting-meta">
                  <div className="setting-label">Порт RCON (rcon.port)</div>
                </div>
                <div className="setting-control">
                  <input
                    type="number"
                    className="num"
                    value={propsDraft.rconPort}
                    onChange={(e) =>
                      setPropsDraft({ ...propsDraft, rconPort: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-meta">
                  <div className="setting-label">Пароль RCON (rcon.password)</div>
                </div>
                <div className="setting-control wide">
                  <input
                    type="password"
                    value={propsDraft.rconPassword}
                    onChange={(e) =>
                      setPropsDraft({ ...propsDraft, rconPassword: e.target.value })
                    }
                  />
                </div>
              </div>
            </>
          )}

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Включить Query (enable-query)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.enableQuery}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, enableQuery: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">URL ресурс-пака (resource-pack)</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                placeholder="https://..."
                value={propsDraft.resourcePack}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, resourcePack: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Обязательный ресурс-пак (require-resource-pack)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.requireResourcePack}
                  onChange={(e) =>
                    setPropsDraft({
                      ...propsDraft,
                      requireResourcePack: e.target.checked,
                    })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Записывать IP в логи (log-ips)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.logIps}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, logIps: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">Синхронная запись чанков (sync-chunk-writes)</div>
            </div>
            <div className="setting-control">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={propsDraft.syncChunkWrites}
                  onChange={(e) =>
                    setPropsDraft({ ...propsDraft, syncChunkWrites: e.target.checked })
                  }
                />
                <span className="slider" />
              </label>
            </div>
          </div>
          </div>
        </form>
      )}

      {tab === "files" && (
        <div className="settings-section">
          <div className="files-toolbar">
            <div className="files-path mono small">
              /{cwd}
            </div>
            <div className="files-actions">
              {cwd && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const parts = cwd.split("/");
                    parts.pop();
                    loadFiles(parts.join("/"));
                  }}
                >
                  Наверх
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => setNewFolderModal(true)}
              >
                <FolderPlus size={15} /> Папка
              </button>
              <button type="button" className="btn" onClick={handleUploadFile}>
                <Upload size={15} /> Загрузить
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => api.openServerFolder(server.id)}
              >
                <FolderOpen size={15} /> Проводник
              </button>
            </div>
          </div>

          <div className="files-list">
            {files.length === 0 ? (
              <div className="muted small">Папка пуста</div>
            ) : (
              files.map((f) => (
                <div key={f.relPath} className="file-row">
                  <button
                    type="button"
                    className="file-name-btn"
                    onClick={() =>
                      f.isDir ? loadFiles(f.relPath) : openTextEditor(f)
                    }
                  >
                    {f.isDir ? <Folder size={16} /> : <FileText size={16} />}
                    <span className="mono small">{f.name}</span>
                  </button>
                  <div className="installed-right">
                    {!f.isDir && (
                      <span className="muted small num">{formatBytes(f.sizeBytes)}</span>
                    )}
                    <button
                      type="button"
                      className="btn icon-btn danger"
                      onClick={async () => {
                        await api.serverDeleteFile(server.id, f.relPath);
                        loadFiles(cwd);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "network" && netInfo && (
        <div className="settings-groups">
          <div className="settings-section">
            <div className="group-title">Адреса подключения</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Локальный адрес</div>
                <div className="setting-hint">Для подключения с этого ПК</div>
              </div>
              <span className="value-badge mono">127.0.0.1:{server.port}</span>
            </div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Адрес в локальной сети (LAN)</div>
                <div className="setting-hint">Для друзей в одной сети</div>
              </div>
              <span className="value-badge mono">
                {netInfo.localIp}:{server.port}
              </span>
            </div>
          </div>

          <div className="settings-section">
            <div className="group-title">Встроенный фаервол CubeX</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Защита и фильтрация трафика</div>
                <div className="setting-hint num">
                  Пропущено: {netInfo.allowedCount} · Заблокировано: {netInfo.blockedCount}
                </div>
              </div>
              <div className="setting-control">
                <label className="switch">
                  <input
                    type="checkbox"
                    disabled={netBusy}
                    checked={netInfo.config.enabled}
                    onChange={(e) =>
                      handleSaveFirewallConfig({
                        ...netInfo.config,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  <span className="slider" />
                </label>
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Политика по умолчанию</div>
                <div className="setting-hint">Как обрабатывать неизвестные IP-адреса</div>
              </div>
              <div className="setting-control">
                <div className="segmented">
                  <button
                    type="button"
                    disabled={netBusy}
                    className={`seg-btn ${netInfo.config.defaultPolicy === "allow" ? "active" : ""}`}
                    onClick={() =>
                      handleSaveFirewallConfig({
                        ...netInfo.config,
                        defaultPolicy: "allow",
                      })
                    }
                  >
                    Разрешать
                  </button>
                  <button
                    type="button"
                    disabled={netBusy}
                    className={`seg-btn ${netInfo.config.defaultPolicy === "deny" ? "active" : ""}`}
                    onClick={() =>
                      handleSaveFirewallConfig({
                        ...netInfo.config,
                        defaultPolicy: "deny",
                      })
                    }
                  >
                    Блокировать
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="settings-section">
            <div className="group-title">Порты лаунчера</div>
            <div className="installed-items">
              {netInfo.config.ports.map((pr) => (
                  <div key={pr.id} className="installed-row">
                    <div>
                      <div className="mono small">
                        Порт {pr.listenPort} ({pr.protocol})
                      </div>
                      <div className="muted small">{pr.note}</div>
                    </div>
                    <div className="installed-right">
                      <button
                        type="button"
                        disabled={netBusy}
                        className={`btn ${pr.open ? "primary" : ""}`}
                        onClick={() =>
                          handleSaveFirewallConfig({
                            ...netInfo.config,
                            ports: netInfo.config.ports.map((p) =>
                              p.id === pr.id ? { ...p, open: !p.open } : p
                            ),
                          })
                        }
                      >
                        <Shield size={14} />
                        {pr.open ? "Открыт" : "Закрыт"}
                      </button>
                      {pr.id !== "main" && (
                        <button
                          type="button"
                          disabled={netBusy}
                          className="btn icon-btn danger"
                          onClick={() =>
                            handleSaveFirewallConfig({
                              ...netInfo.config,
                              ports: netInfo.config.ports.filter((p) => p.id !== pr.id),
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
              ))}
            </div>

            <form className="row-2" onSubmit={handleAddPortRule}>
              <div className="field">
                <label>Порт</label>
                <input
                  type="number"
                  className="num"
                  value={fwPort}
                  onChange={(e) => setFwPort(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Тип (протокол)</label>
                <select
                  className="styled-select"
                  value={fwProto}
                  onChange={(e) => setFwProto(e.target.value)}
                >
                  <option value="TCP/UDP">TCP/UDP</option>
                  <option value="TCP">TCP</option>
                  <option value="UDP">UDP</option>
                </select>
              </div>
              <div className="field" style={{ gridColumn: "1 / -1" }}>
                <label>Описание</label>
                <div className="input-with-btn">
                  <input
                    type="text"
                    placeholder="Например: Игровой порт или голосовой чат"
                    value={fwPortNote}
                    onChange={(e) => setFwPortNote(e.target.value)}
                  />
                  <button type="submit" className="btn primary" disabled={netBusy}>
                    <Plus size={14} /> Добавить
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="settings-section">
            <div className="group-title">IP-фильтр фаервола</div>
            {netInfo.config.ipRules.length > 0 && (
              <div className="installed-items">
                {netInfo.config.ipRules.map((ir) => (
                  <div key={ir.id} className="installed-row">
                    <div>
                      <span className="mono small">{ir.ip}</span>{" "}
                      <span className="muted small">
                        ({ir.action === "block" ? "Заблокирован" : "Разрешён"})
                        {ir.note ? ` · ${ir.note}` : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={netBusy}
                      className="btn icon-btn danger"
                      onClick={() =>
                        handleSaveFirewallConfig({
                          ...netInfo.config,
                          ipRules: netInfo.config.ipRules.filter((r) => r.id !== ir.id),
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form className="row-2" onSubmit={handleAddIpRule}>
              <div className="field">
                <label>IP или префикс</label>
                <input
                  type="text"
                  className="mono"
                  placeholder="192.168.1.50 или 192.168.1."
                  value={fwIp}
                  onChange={(e) => setFwIp(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Действие</label>
                <div className="input-with-btn">
                  <select
                    className="styled-select"
                    value={fwIpAction}
                    onChange={(e) =>
                      setFwIpAction(e.target.value as "allow" | "block")
                    }
                  >
                    <option value="block">Заблокировать</option>
                    <option value="allow">Разрешить</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Комментарий"
                    value={fwIpNote}
                    onChange={(e) => setFwIpNote(e.target.value)}
                  />
                  <button type="submit" className="btn primary" disabled={netBusy}>
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </form>

            {netInfo.recentEvents.length > 0 && (
              <div className="download-log-box mono" style={{ maxHeight: 140 }}>
                {netInfo.recentEvents.map((ev, idx) => (
                  <div key={idx} className="log-line">
                    {ev}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "backups" && (
        <div className="settings-groups">
          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">Резервные копии (бэкапы)</div>
              <button
                type="button"
                className="btn primary"
                disabled={backupBusy}
                onClick={handleCreateBackup}
              >
                <Archive size={15} />
                {backupBusy ? "Создание..." : "Создать бэкап"}
              </button>
            </div>
            <p className="muted small">
              Архив сохраняет миры, плагины, моды и конфиги. Перед сменой ядра бэкап создаётся автоматически.
            </p>
            {backups.length === 0 ? (
              <div className="muted small">Бэкапов пока нет</div>
            ) : (
              <div className="installed-items">
                {backups.map((b) => (
                  <div key={b.filename} className="installed-row">
                    <div>
                      <div className="mono small">{b.filename}</div>
                      <div className="muted small num">
                        {formatBytes(b.sizeBytes)} · {b.createdAt}
                      </div>
                    </div>
                    <div className="installed-right">
                      <button
                        type="button"
                        className="btn small-btn"
                        disabled={running || backupBusy}
                        title={running ? "Остановите сервер перед восстановлением" : "Восстановить"}
                        onClick={() => handleRestoreBackup(b.filename)}
                      >
                        <RotateCcw size={13} />
                        Восстановить
                      </button>
                      <button
                        type="button"
                        className="btn icon-btn danger"
                        disabled={backupBusy}
                        onClick={() => handleDeleteBackup(b.filename)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="settings-section">
            <div className="group-title">Авто-рестарт и планировщик</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Авто-перезапуск при падении</div>
                <div className="setting-hint">
                  Если сервер завершится с ошибкой, CubeX перезапустит его через 5 секунд
                </div>
              </div>
              <div className="setting-control">
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={Boolean(server.autoRestartOnCrash)}
                    onChange={(e) =>
                      handleAutomationUpdate(
                        e.target.checked,
                        server.scheduledRestartMinutes ?? 0
                      )
                    }
                  />
                  <span className="slider" />
                </label>
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">Плановый перезапуск</div>
                <div className="setting-hint">
                  Предупреждает игроков в чате за 10 секунд до рестарта
                </div>
              </div>
              <div className="setting-control">
                <select
                  className="styled-select"
                  value={server.scheduledRestartMinutes ?? 0}
                  onChange={(e) =>
                    handleAutomationUpdate(
                      Boolean(server.autoRestartOnCrash),
                      Number(e.target.value)
                    )
                  }
                >
                  <option value={0}>Выключен</option>
                  <option value={60}>Каждый час</option>
                  <option value={180}>Каждые 3 часа</option>
                  <option value={360}>Каждые 6 часов</option>
                  <option value={720}>Каждые 12 часов</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingFilePath !== null &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card">
              <div className="modal-header">
                <h2 className="mono">{editingFilePath}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setEditingFilePath(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <textarea
                  className="file-editor-area mono"
                  value={editingFileText}
                  onChange={(e) => setEditingFileText(e.target.value)}
                />
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setEditingFilePath(null)}
                  >
                    Отмена
                  </button>
                  <button type="button" className="btn primary" onClick={saveTextFile}>
                    <Save size={15} />
                    Сохранить
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {newFolderModal &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>Новая папка</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setNewFolderModal(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <form className="modal-body" onSubmit={handleCreateFolder}>
                <div className="field">
                  <label>Имя папки</label>
                  <input
                    type="text"
                    required
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                  />
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setNewFolderModal(false)}
                  >
                    Отмена
                  </button>
                  <button type="submit" className="btn primary">
                    Создать
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

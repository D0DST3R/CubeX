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
  Layers,
  Package,
  Play,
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
  Instance,
  LoaderVersionEntry,
  McVersionEntry,
  ModrinthHit,
  NetworkInfo,
  ServerBackupEntry,
  ServerConfig,
  ServerCore,
  ServerFileEntry,
  ServerLagReport,
  ServerMetrics,
  ServerProperties,
  SystemSpecs,
} from "../types";
import { CoverPicker } from "./CoverPicker";
import { useFileDrop } from "../utils/useDragDrop";
import { useLang } from "../i18n";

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
  peakLabel = "Пик",
}: {
  values: number[];
  max: number;
  unit: string;
  peakLabel?: string;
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
        <span>{peakLabel}: {Math.round(peak)}{unit}</span>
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

const DEFAULT_JVM = "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200";
const AIKAR_JVM =
  "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1";
const MINIMAL_JVM = "-XX:+UseG1GC";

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

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function formatBytes(b: number, mbUnit = "МБ", kbUnit = "КБ"): string {
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} ${mbUnit}`;
  return `${Math.max(1, Math.round(b / 1024))} ${kbUnit}`;
}

export function ServerPanel({
  server,
  specs,
  mcVersions,
  onBack,
  onServerUpdated,
  onNotify,
}: Props) {
  const { lang, tr } = useLang();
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
  const [joinInstances, setJoinInstances] = useState<Instance[]>([]);
  const [joinInstId, setJoinInstId] = useState<string>("");
  const [resMemoryMb, setResMemoryMb] = useState<number>(server.memoryMb);
  const [resCpuThreads, setResCpuThreads] = useState<number>(server.cpuThreads);
  const [resDiskLimitGb, setResDiskLimitGb] = useState<number>(server.diskLimitGb);
  const [resJvmArgs, setResJvmArgs] = useState<string>(server.jvmArgs ?? DEFAULT_JVM);
  const [savingResources, setSavingResources] = useState(false);

  useEffect(() => {
    setResMemoryMb(server.memoryMb);
    setResCpuThreads(server.cpuThreads);
    setResDiskLimitGb(server.diskLimitGb);
    setResJvmArgs(server.jvmArgs ?? DEFAULT_JVM);
  }, [server.id, server.memoryMb, server.cpuThreads, server.diskLimitGb, server.jvmArgs]);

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
        onNotify(tr(`Загружено файлов: ${added}`, `Uploaded files: ${added}`));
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

  const [creatingClient, setCreatingClient] = useState(false);
  const [lagReport, setLagReport] = useState<ServerLagReport | null>(null);
  const [analyzingLag, setAnalyzingLag] = useState(false);

  const handleAnalyzeLag = async () => {
    setAnalyzingLag(true);
    try {
      const report = await api.serverInspectLag(server.id);
      setLagReport(report);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setAnalyzingLag(false);
    }
  };

  const handleCreateClientInstance = async () => {
    setCreatingClient(true);
    try {
      const res = await api.createClientFromServer(server.id);
      const modsInfo =
        res.copiedMods > 0
          ? tr(` (скопировано модов: ${res.copiedMods})`, ` (mods copied: ${res.copiedMods})`)
          : "";
      onNotify(
        tr(
          `Создана сборка «${res.instance.name}» во вкладке «Сборки»${modsInfo}`,
          `Created instance "${res.instance.name}" in Instances${modsInfo}`
        )
      );
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setCreatingClient(false);
    }
  };

  useEffect(() => {
    api.getCustomCovers().then(setCustomCovers).catch(() => {});
    api.getInstances().then((list) => {
      const ready = list.filter((i) => i.ready);
      setJoinInstances(ready);
      if (ready.length > 0) setJoinInstId(ready[0].id);
    }).catch(() => {});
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
        if (!ev.payload.running) {
          setMetrics((prev) => ({
            ...prev,
            running: false,
            pid: null,
            cpuPercent: 0,
            ramUsedMb: 0,
            uptimeSec: 0,
            onlinePlayers: [],
          }));
          setCpuHistory((prev) => [...prev.slice(-29), 0]);
          setRamHistory((prev) => [...prev.slice(-29), 0]);
        }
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
          } else {
            setCpuHistory((prev) => (prev[prev.length - 1] === 0 ? prev : [...prev.slice(-29), 0]));
            setRamHistory((prev) => (prev[prev.length - 1] === 0 ? prev : [...prev.slice(-29), 0]));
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
      onNotify(tr(`Бэкап создан: ${created.filename}`, `Backup created: ${created.filename}`));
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
      onNotify(tr(`Бэкап ${filename} восстановлен`, `Backup ${filename} restored`));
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
      onNotify(tr("Настройки автоматизации сохранены", "Automation settings saved"));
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
      onNotify(tr(`Сервер «${server.name}» запускается`, `Server "${server.name}" is starting`));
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
      onNotify(tr(`Сервер «${server.name}» перезапущен`, `Server "${server.name}" restarted`));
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
      onNotify(tr("EULA подписано", "EULA accepted"));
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
      onNotify(tr("Ядро сервера обновлено", "Server core updated"));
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
      onNotify(tr(`Установлено: ${filename}`, `Installed: ${filename}`));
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
      onNotify(tr("Настройки server.properties сохранены", "server.properties saved"));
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
      onNotify(tr("Файл сохранён", "File saved"));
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
      onNotify(tr("Файл добавлен", "File uploaded"));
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
      onNotify(tr("Правило порта добавлено", "Port rule added"));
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
      onNotify(tr("IP-правило добавлено", "IP rule added"));
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setNetBusy(false);
    }
  };

  const [supportedMcSet, setSupportedMcSet] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (nextCore === "vanilla") {
      setSupportedMcSet(null);
      return;
    }
    let cancelled = false;
    api
      .listSupportedMcForCore(nextCore)
      .then((list) => {
        if (cancelled) return;
        const nextSet = list.length > 0 ? new Set(list) : null;
        setSupportedMcSet(nextSet);
        if (nextSet && !nextSet.has(nextVersion)) {
          const valid = mcVersions.find((v) => v.type === "release" && nextSet.has(v.id));
          if (valid) {
            setNextVersion(valid.id);
          } else {
            const first = list.slice().sort().reverse()[0];
            if (first) setNextVersion(first);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSupportedMcSet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [nextCore, mcVersions.length]);

  const releaseVersions = mcVersions.filter(
    (v) => v.type === "release" && (supportedMcSet ? supportedMcSet.has(v.id) : true)
  );
  const isPluginCore =
    server.core === "paper" ||
    server.core === "purpur" ||
    server.core === "folia" ||
    server.core === "leaf";
  const ramPct = Math.min(100, Math.round((metrics.ramUsedMb / Math.max(1, server.memoryMb)) * 100));
  const diskLimitMb = server.diskLimitGb * 1024;
  const diskPct = Math.min(100, Math.round((metrics.diskUsedMb / Math.max(1, diskLimitMb)) * 100));

  return (
    <div className="view-container">
      {isDraggingServerFile && (
        <div className="drop-overlay">
          {tab === "files"
            ? tr(`Отпустите файлы, чтобы загрузить в /${cwd}`, `Drop files to upload to /${cwd}`)
            : tr("Отпустите .jar / .zip файлы, чтобы установить на сервер", "Drop .jar / .zip files to install on the server")}
        </div>
      )}
      <div className="server-panel-header">
        <div className="server-panel-left">
          <button className="btn icon-btn" onClick={onBack} title={tr("К списку серверов", "Back to servers")}>
            <ArrowLeft size={16} />
          </button>
          <div>
            <div className="server-title-row">
              <h1>{server.name}</h1>
            </div>
            <div className="muted small num">
              {server.core} {server.mcVersion} localhost:{server.port}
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
              {busyAction ? tr("Выполняется...", "Working...") : running ? tr("Работает", "Running") : tr("Выключен", "Offline")}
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
                    {tr("Перезапустить", "Restart")}
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setStatusMenuOpen(false);
                      handleStop(false);
                    }}
                  >
                    {tr("Остановить", "Stop")}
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
                    {tr("Убить", "Kill")}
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
                  {tr("Запустить", "Start")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {!server.eulaAccepted && (
        <div className="eula-banner">
          <div>
            <strong>{tr("Требуется принятие правил сервера", "Server EULA acceptance required")}</strong>
            <div className="muted small">
              {tr(
                "Для запуска локального сервера Minecraft необходимо принять лицензионное соглашение Mojang (eula.txt).",
                "To start a local Minecraft server, you must accept the Mojang license agreement (eula.txt)."
              )}
            </div>
          </div>
          <button className="btn primary" onClick={handleSignEula}>
            <CheckCircle2 size={15} />
            {tr("Подписать EULA", "Accept EULA")}
          </button>
        </div>
      )}

      <div className="segmented">
        <button
          type="button"
          className={`seg-btn ${tab === "console" ? "active" : ""}`}
          onClick={() => setTab("console")}
        >
          <Terminal size={14} /> {tr("Консоль", "Console")}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "monitoring" ? "active" : ""}`}
          onClick={() => setTab("monitoring")}
        >
          <Activity size={14} /> {tr("Мониторинг", "Monitoring")}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "content" ? "active" : ""}`}
          onClick={() => setTab("content")}
        >
          <Package size={14} />{" "}
          {server.core === "vanilla"
            ? tr("Ядро", "Core")
            : isPluginCore
              ? tr("Ядро и плагины", "Core & plugins")
              : tr("Ядро и моды", "Core & mods")}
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
          <Folder size={14} /> {tr("Файлы", "Files")}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "network" ? "active" : ""}`}
          onClick={() => setTab("network")}
        >
          <Shield size={14} /> {tr("Фаервол и порты", "Firewall & ports")}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === "backups" ? "active" : ""}`}
          onClick={() => setTab("backups")}
        >
          <Archive size={14} /> {tr("Бэкапы и авто", "Backups & auto")}
        </button>
      </div>

      {tab === "console" && (() => {
        const suggestions = running
          ? getCommandSuggestions(cmdInput, metrics.onlinePlayers, lang)
          : [];
        const visibleLogs = onlyErrors
          ? logs.filter((l) => classifyLogLine(l) === "log-err" || classifyLogLine(l) === "log-warn")
          : logs;
        const crashHint = !running ? analyzeCrashLog(logs.join("\n"), lang) : null;
        return (
          <div className="settings-groups">
            {crashHint && (
              <div className="modrinth-notice" style={{ borderColor: "#f87171", color: "#fecaca" }}>
                <strong>{tr("Причина сбоя:", "Crash reason:")}</strong> {crashHint}
              </div>
            )}
            <div className="settings-section">
              <div className="console-toolbar">
                <div className="muted small num">
                  {tr("Строк:", "Lines:")} {visibleLogs.length}
                </div>
                <div className="console-tools-right">
                  <button
                    type="button"
                    className={`btn small-btn ${onlyErrors ? "primary" : ""}`}
                    onClick={() => setOnlyErrors((v) => !v)}
                  >
                    {tr("Только ошибки", "Errors only")}
                  </button>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(logs.join("\n"));
                      onNotify(tr("Лог скопирован", "Log copied"));
                    }}
                  >
                    <Copy size={13} /> {tr("Копировать", "Copy")}
                  </button>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => setLogs([])}
                  >
                    {tr("Очистить", "Clear")}
                  </button>
                </div>
              </div>

              <div className="server-console-box mono" ref={consoleBoxRef}>
                {visibleLogs.length === 0 ? (
                  <div className="muted">
                    {onlyErrors
                      ? tr("Ошибок и предупреждений нет.", "No errors or warnings.")
                      : tr(
                          "Консоль пуста. Нажмите «Выключен -> Запустить», чтобы стартовать сервер.",
                          "Console is empty. Click \"Offline -> Start\" to launch the server."
                        )}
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
                        ? tr("Введите команду сервера (Tab - автодополнение)...", "Enter server command (Tab to autocomplete)...")
                        : tr("Запустите сервер, чтобы отправлять команды", "Start the server to send commands")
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
                    {tr("Отправить", "Send")}
                  </button>
                </form>
              </div>

              {running && joinInstances.length > 0 && (
                <div className="input-with-btn" style={{ marginTop: 10 }}>
                  <select
                    className="styled-select"
                    value={joinInstId}
                    onChange={(e) => setJoinInstId(e.target.value)}
                  >
                    {joinInstances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.mcVersion})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!joinInstId}
                    onClick={async () => {
                      try {
                        await api.playInstance(joinInstId, `127.0.0.1:${server.port}`);
                        onNotify(tr(`Подключение к 127.0.0.1:${server.port}...`, `Joining 127.0.0.1:${server.port}...`));
                      } catch (e) {
                        onNotify(String(e), true);
                      }
                    }}
                  >
                    <Play size={14} />
                    {tr("Играть на сервере", "Join server")}
                  </button>
                </div>
              )}
            </div>

            <div className="settings-section">
              <div className="group-title">
                <Users size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                {tr("Игроки онлайн", "Online players")} ({metrics.onlinePlayers.length})
              </div>
              {!running ? (
                <div className="muted small">{tr("Запустите сервер, чтобы видеть подключённых игроков.", "Start the server to see connected players.")}</div>
              ) : metrics.onlinePlayers.length === 0 ? (
                <div className="muted small">{tr("Сейчас на сервере никого нет.", "No players online right now.")}</div>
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
                          style={{
                            borderColor: "rgba(250, 204, 21, 0.45)",
                            background: "rgba(250, 204, 21, 0.12)",
                            color: "#facc15",
                          }}
                          onClick={() => api.serverConsoleCmd(server.id, `kick ${p}`)}
                        >
                          {tr("Кик", "Kick")}
                        </button>
                        <button
                          type="button"
                          className="btn small-btn danger"
                          style={{
                            borderColor: "rgba(248, 113, 113, 0.55)",
                            background: "rgba(239, 68, 68, 0.16)",
                            color: "#f87171",
                          }}
                          onClick={() => api.serverConsoleCmd(server.id, `ban ${p}`)}
                        >
                          {tr("Бан", "Ban")}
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
              <span>{tr("Процессор (CPU)", "Processor (CPU)")}</span>
            </div>
            <div className="metric-val num">{metrics.cpuPercent.toFixed(1)}%</div>
            <div className="muted small num">
              {tr(`Лимит: ${server.cpuThreads} из ${specs.cpuThreads} потоков`, `Limit: ${server.cpuThreads} of ${specs.cpuThreads} threads`)}
            </div>
            <Sparkline values={cpuHistory} max={100} unit="%" peakLabel={tr("Пик", "Peak")} />
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <Activity size={16} />
              <span>{tr("Память (ОЗУ)", "Memory (RAM)")}</span>
            </div>
            <div className="metric-val num">
              {metrics.ramUsedMb} / {server.memoryMb} {tr("МБ", "MB")}
            </div>
            <div className="muted small num">{tr(`Занято ${ramPct}% от выделенной ОЗУ`, `Using ${ramPct}% of allocated RAM`)}</div>
            <Sparkline values={ramHistory} max={server.memoryMb} unit={tr(" МБ", " MB")} peakLabel={tr("Пик", "Peak")} />
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <HardDrive size={16} />
              <span>{tr("Диск сервера", "Server disk")}</span>
            </div>
            <div className="metric-val num">
              {metrics.diskUsedMb} {tr("МБ", "MB")} / {server.diskLimitGb} {tr("ГБ", "GB")}
            </div>
            <div className="muted small num">{tr(`Использовано ${diskPct}% квоты`, `Used ${diskPct}% of quota`)}</div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${diskPct}%` }} />
            </div>
          </div>

          <div className="settings-section metric-card">
            <div className="metric-head">
              <Terminal size={16} />
              <span>{tr("Аптайм", "Uptime")}</span>
            </div>
            <div className="metric-val num">
              {running ? formatUptime(metrics.uptimeSec) : "00:00:00"}
            </div>
            <div className="muted small num">
              {tr(`Игроков онлайн: ${metrics.onlinePlayers.length}`, `Online players: ${metrics.onlinePlayers.length}`)}
            </div>
          </div>

          <div className="settings-section" style={{ gridColumn: "1 / -1", marginTop: 8 }}>
            <div className="setting-row" style={{ marginBottom: 8 }}>
              <div className="setting-meta">
                <div className="setting-label">{tr("Инспектор лагов мира", "World lag inspector")}</div>
                <div className="setting-hint">
                  {tr(
                    "Анализирует размеры регионов (.mca), координаты тяжёлых зон, предупреждения TPS и перегрузки в логах",
                    "Analyzes world region files (.mca), heavy coordinates, TPS and overload warnings in logs"
                  )}
                </div>
              </div>
              <button
                type="button"
                className="btn primary"
                disabled={analyzingLag}
                onClick={handleAnalyzeLag}
              >
                <Activity size={14} />
                {analyzingLag
                  ? tr("Анализ...", "Analyzing...")
                  : tr("Найти источник лагов", "Inspect lag")}
              </button>
            </div>

            {lagReport && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="muted small num">
                  {tr(`Размер мира: ${lagReport.totalWorldMb} МБ`, `World size: ${lagReport.totalWorldMb} MB`)}
                  {" | "}
                  {tr(`Предупреждений перегрузки: ${lagReport.overloadWarnings.length}`, `Overload warnings: ${lagReport.overloadWarnings.length}`)}
                  {" | "}
                  {tr(
                    `Spark: ${lagReport.sparkPresent ? "установлен" : "не установлен"}`,
                    `Spark: ${lagReport.sparkPresent ? "installed" : "not installed"}`
                  )}
                </div>

                {lagReport.lastTps && (
                  <div className="setting-hint mono">{lagReport.lastTps}</div>
                )}

                {lagReport.recommendations.map((rec, i) => (
                  <div key={i} className="modrinth-notice">{rec}</div>
                ))}

                {lagReport.regionFiles.length > 0 && (
                  <div className="installed-items">
                    {lagReport.regionFiles.slice(0, 6).map((rf) => (
                      <div key={`${rf.dimension}-${rf.filename}`} className="installed-row">
                        <div className="mono small">
                          {rf.dimension}: {rf.filename} (X:{rf.centerX} Z:{rf.centerZ})
                        </div>
                        <div className="installed-right">
                          <span className="value-badge num">{rf.sizeMb} {tr("МБ", "MB")}</span>
                          <button
                            type="button"
                            className="btn small-btn"
                            onClick={() => {
                              navigator.clipboard
                                .writeText(`/tp @s ${rf.centerX} 100 ${rf.centerZ}`)
                                .catch(() => {});
                              onNotify(tr("Команда телепорта скопирована", "Teleport command copied"));
                            }}
                          >
                            <Copy size={12} />
                            /tp
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "content" && (
        <div className="settings-groups">
          <div className="settings-section">
            <div className="group-title">{tr("Ядро и версия сервера", "Server core and version")}</div>
            <div className="field">
              <label>{tr("Ядро", "Core")}</label>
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
                <label>{tr("Версия Minecraft", "Minecraft version")}</label>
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
                  <label>{tr(`Версия ядра (${nextCore})`, `Core version (${nextCore})`)}</label>
                  <select
                    className="styled-select"
                    disabled={loadingCoreVersions || coreVersions.length === 0}
                    value={nextCoreVersion}
                    onChange={(e) => setNextCoreVersion(e.target.value)}
                  >
                    {loadingCoreVersions ? (
                      <option value="">{tr("Загрузка сборок...", "Loading builds...")}</option>
                    ) : coreVersions.length === 0 ? (
                      <option value="">{tr(`Нет сборок для ${nextVersion}`, `No builds for ${nextVersion}`)}</option>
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
            <div>
              <button
                type="button"
                className="btn primary"
                disabled={running || switchingCore}
                onClick={handleSwitchCore}
              >
                <Download size={15} />
                {switchingCore ? tr("Установка ядра...", "Installing core...") : tr("Установить / сменить ядро", "Install / switch core")}
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">{tr("Ресурсы, JVM и контейнер", "Resources, JVM & container")}</div>
              <button
                type="button"
                className="btn primary"
                disabled={savingResources}
                onClick={async () => {
                  setSavingResources(true);
                  try {
                    const updated = await api.serverUpdateResources(
                      server.id,
                      resMemoryMb,
                      resCpuThreads,
                      resDiskLimitGb,
                      resJvmArgs
                    );
                    onServerUpdated(updated);
                    onNotify(tr("Ресурсы сервера сохранены", "Server resources saved"));
                  } catch (e) {
                    onNotify(String(e), true);
                  } finally {
                    setSavingResources(false);
                  }
                }}
              >
                <Save size={15} />
                {savingResources ? tr("Сохранение...", "Saving...") : tr("Сохранить ресурсы", "Save resources")}
              </button>
            </div>

            {(() => {
              const totalRamGb = Math.max(2, Math.floor((specs.totalRamMb / 1024) * 2) / 2);
              const memGb = Math.max(1, Math.min(totalRamGb, Math.round((resMemoryMb / 1024) * 2) / 2));
              const maxDiskGb = Math.max(1, Math.min(2000, specs.freeDiskGb));
              return (
                <>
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
                        onChange={(e) => setResMemoryMb(Math.round(Number(e.target.value) * 1024))}
                      />
                      <span className="value-badge num">{memGb} {tr("ГБ", "GB")}</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("Процессор (CPU в контейнере)", "Processor (Container CPU)")}</div>
                      <div className="setting-hint num">{tr(`Потоков на ПК: ${specs.cpuThreads}`, `System threads: ${specs.cpuThreads}`)}</div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={1}
                        max={specs.cpuThreads}
                        step={1}
                        value={Math.min(resCpuThreads, specs.cpuThreads)}
                        onChange={(e) => setResCpuThreads(Number(e.target.value))}
                      />
                      <span className="value-badge num">{Math.min(resCpuThreads, specs.cpuThreads)} {tr("пот.", "thr.")}</span>
                    </div>
                  </div>

                  <div className="setting-row">
                    <div className="setting-meta">
                      <div className="setting-label">{tr("Место на диске", "Disk quota")}</div>
                      <div className="setting-hint num">{tr(`Свободно: ${specs.freeDiskGb} ГБ`, `Free: ${specs.freeDiskGb} GB`)}</div>
                    </div>
                    <div className="setting-control range-control">
                      <input
                        type="range"
                        className="styled-range"
                        min={1}
                        max={maxDiskGb}
                        step={1}
                        value={Math.min(resDiskLimitGb, maxDiskGb)}
                        onChange={(e) => setResDiskLimitGb(Math.min(Number(e.target.value), maxDiskGb))}
                      />
                      <span className="value-badge num">{Math.min(resDiskLimitGb, maxDiskGb)} {tr("ГБ", "GB")}</span>
                    </div>
                  </div>
                </>
              );
            })()}

            <div className="field" style={{ marginTop: 10 }}>
              <label>{tr("Шаблон JVM-аргументов", "JVM arguments preset")}</label>
              <div className="loader-chips">
                <button
                  type="button"
                  className={`loader-chip ${resJvmArgs.trim() === DEFAULT_JVM ? "active" : ""}`}
                  onClick={() => setResJvmArgs(DEFAULT_JVM)}
                >
                  {tr("Стандартные (G1GC)", "Standard (G1GC)")}
                </button>
                <button
                  type="button"
                  className={`loader-chip ${resJvmArgs.trim() === AIKAR_JVM ? "active" : ""}`}
                  onClick={() => setResJvmArgs(AIKAR_JVM)}
                >
                  {tr("Aikar's Flags (Paper/Purpur)", "Aikar's Flags (Paper/Purpur)")}
                </button>
                <button
                  type="button"
                  className={`loader-chip ${resJvmArgs.trim() === MINIMAL_JVM ? "active" : ""}`}
                  onClick={() => setResJvmArgs(MINIMAL_JVM)}
                >
                  {tr("Минимальные", "Minimal")}
                </button>
              </div>
            </div>

            <div className="field" style={{ marginTop: 8 }}>
              <label>{tr("JVM-аргументы сервера (можно изменить вручную)", "Server JVM arguments (editable)")}</label>
              <input
                type="text"
                className="mono"
                value={resJvmArgs}
                onChange={(e) => setResJvmArgs(e.target.value)}
              />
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
              onCustomDeleted={(id) =>
                setCustomCovers((prev) => prev.filter((c) => c.id !== id))
              }
              onError={(m) => onNotify(m, true)}
            />
          </div>

          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">
                {contentKind === "datapack"
                  ? `${tr("Датапаки", "Data packs")} (${installedContent.length})`
                  : isPluginCore
                    ? `${tr("Плагины", "Plugins")} (${installedContent.length})`
                    : server.core === "vanilla"
                      ? tr("Дополнения", "Addons")
                      : `${tr("Моды", "Mods")} (${installedContent.length})`}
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
                            ? tr(`Обновлено файлов: ${cnt}`, `Updated files: ${cnt}`)
                            : tr("Все файлы уже актуальны", "All files are up to date")
                        );
                      } catch (e) {
                        onNotify(String(e), true);
                      } finally {
                        setUpdatingSrvContent(false);
                      }
                    }}
                  >
                    {updatingSrvContent ? tr("Проверка...", "Checking...") : tr("Обновить", "Update")}
                  </button>
                )}
                <button
                  type="button"
                  className={`seg-btn ${contentKind === "core" ? "active" : ""}`}
                  onClick={() => setContentKind("core")}
                >
                  {isPluginCore ? tr("Плагины", "Plugins") : tr("Моды", "Mods")}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${contentKind === "datapack" ? "active" : ""}`}
                  onClick={() => setContentKind("datapack")}
                >
                  {tr("Датапаки", "Data packs")}
                </button>
              </div>
            </div>

            {contentKind === "core" && server.core === "vanilla" ? (
              <p className="muted small">
                {tr(
                  "На чистом Vanilla-сервере плагины и моды не работают. Переключите ядро выше на Paper, Purpur, Fabric, Forge или NeoForge, либо перейдите на вкладку «Датапаки».",
                  "Plugins and mods do not work on a plain Vanilla server. Switch the core above to Paper, Purpur, Fabric, Forge, or NeoForge, or open the Data packs tab."
                )}
              </p>
            ) : (
              <>
                {installedContent.length > 0 && (
                  <div className="installed-items">
                    {installedContent.map((f) => (
                      <div key={f.filename} className="installed-row">
                        <span className="mono small">{f.filename}</span>
                        <div className="installed-right">
                          <span className="muted small num">{formatBytes(f.sizeBytes, tr("МБ", "MB"), tr("КБ", "KB"))}</span>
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
                        ? tr("Поиск датапаков...", "Search data packs...")
                        : isPluginCore
                          ? tr("Поиск плагинов...", "Search plugins...")
                          : tr("Поиск серверных модов...", "Search server mods...")
                    }
                    value={contentQuery}
                    onChange={(e) => setContentQuery(e.target.value)}
                  />
                  <button type="submit" className="btn icon-btn">
                    <Search size={16} />
                  </button>
                </form>

                {searchingContent ? (
                  <div className="muted small">{tr("Поиск...", "Searching...")}</div>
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
                            <span className="muted small">{tr("от", "by")} {hit.author}</span>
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
                          {installingProjId === hit.projectId ? "..." : tr("Установить", "Install")}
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
        <form ref={propsFormRef} className="settings-groups" noValidate onSubmit={handleSaveProps}>
          <div className="settings-section">
            <div className="view-header">
              <div className="group-title">{tr("Настройки server.properties", "server.properties settings")}</div>
              <button type="submit" className="btn primary">
                <Save size={15} />
                {tr("Сохранить", "Save")}
              </button>
            </div>
            <div className="props-toolbar">
              <div className="segmented">
                {[
                  { id: "all", label: tr("Все", "All") },
                  { id: "general", label: tr("Основные", "General") },
                  { id: "world", label: tr("Мир", "World") },
                  { id: "players", label: tr("Игроки и мобы", "Players & mobs") },
                  { id: "network", label: tr("Сеть", "Network") },
                  { id: "rcon", label: tr("RCON и пакеты", "RCON & packs") },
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
                placeholder={tr("Поиск параметра (например: pvp, rcon, seed, port)...", "Search setting (e.g. pvp, rcon, seed, port)...")}
                value={propsSearch}
                onChange={(e) => setPropsSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="settings-section" data-prop-cat="general">
            <div className="group-title">{tr("Основные", "General")}</div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Описание сервера (MOTD)", "Server MOTD")}</div>
              <div className="setting-hint">{tr("Отображается в списке серверов Minecraft", "Shown in the Minecraft multiplayer server list")}</div>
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
              <div className="setting-label">{tr("Порт сервера", "Server port")}</div>
              <div className="setting-hint">{tr("По умолчанию 25565", "Default 25565")}</div>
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
              <div className="setting-label">{tr("Макс. игроков", "Max players")}</div>
              <div className="setting-hint">{tr("Сколько игроков может зайти одновременно", "Maximum simultaneous players")}</div>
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
              <div className="setting-label">{tr("Режим игры", "Game mode")}</div>
            </div>
            <div className="setting-control">
              <div className="segmented">
                {[
                  { v: "survival", l: tr("Выживание", "Survival") },
                  { v: "creative", l: tr("Творческий", "Creative") },
                  { v: "adventure", l: tr("Приключение", "Adventure") },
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
              <div className="setting-label">{tr("Сложность", "Difficulty")}</div>
            </div>
            <div className="setting-control">
              <div className="segmented">
                {[
                  { v: "peaceful", l: tr("Мирная", "Peaceful") },
                  { v: "easy", l: tr("Лёгкая", "Easy") },
                  { v: "normal", l: tr("Нормальная", "Normal") },
                  { v: "hard", l: tr("Сложная", "Hard") },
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
              <div className="setting-label">{tr("Проверка лицензии (online-mode)", "Online mode (online-mode)")}</div>
              <div className="setting-hint">
                {tr(
                  "Отключите, чтобы на сервер могли заходить офлайн-аккаунты",
                  "Disable to allow offline accounts to join"
                )}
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
              <div className="setting-label">{tr("Белый список (whitelist)", "Whitelist (white-list)")}</div>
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
              <div className="setting-label">{tr("PvP между игроками", "Player vs Player (pvp)")}</div>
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
              <div className="setting-label">{tr("Командные блоки", "Command blocks")}</div>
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
            <div className="group-title">{tr("Мир и генерация", "World & generation")}</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Сид мира (level-seed)", "World seed (level-seed)")}</div>
            </div>
            <div className="setting-control wide">
              <input
                type="text"
                placeholder={tr("Случайный", "Random")}
                value={propsDraft.levelSeed}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, levelSeed: e.target.value })
                }
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Название мира (level-name)", "World name (level-name)")}</div>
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
              <div className="setting-label">{tr("Тип мира (level-type)", "World type (level-type)")}</div>
            </div>
            <div className="setting-control wide">
              <select
                className="styled-select"
                value={propsDraft.levelType}
                onChange={(e) =>
                  setPropsDraft({ ...propsDraft, levelType: e.target.value })
                }
              >
                <option value="minecraft:normal">{tr("Обычный (normal)", "Default (normal)")}</option>
                <option value="minecraft:flat">{tr("Суперплоский (flat)", "Superflat (flat)")}</option>
                <option value="minecraft:large_biomes">{tr("Большие биомы (large_biomes)", "Large biomes (large_biomes)")}</option>
                <option value="minecraft:amplified">{tr("Расширенный (amplified)", "Amplified (amplified)")}</option>
                <option value="minecraft:single_biome_surface">{tr("Один биом", "Single biome")}</option>
              </select>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Настройки генератора (generator-settings)", "Generator settings")}</div>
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
              <div className="setting-label">{tr("Хардкор (hardcore)", "Hardcore (hardcore)")}</div>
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
              <div className="setting-label">{tr("Принудительный режим игры (force-gamemode)", "Force gamemode (force-gamemode)")}</div>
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
              <div className="setting-label">{tr("Разрешить Нижний мир (allow-nether)", "Allow Nether (allow-nether)")}</div>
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
              <div className="setting-label">{tr("Разрешить полёт (allow-flight)", "Allow flight (allow-flight)")}</div>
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
              <div className="setting-label">{tr("Генерация структур (generate-structures)", "Generate structures")}</div>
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
            <div className="group-title">{tr("Игроки и мобы", "Players & mobs")}</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Спавн монстров (spawn-monsters)", "Spawn monsters")}</div>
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
              <div className="setting-label">{tr("Спавн животных (spawn-animals)", "Spawn animals")}</div>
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
              <div className="setting-label">{tr("Спавн жителей (spawn-npcs)", "Spawn NPCs (villagers)")}</div>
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
              <div className="setting-label">{tr("Защита спавна (spawn-protection)", "Spawn protection")}</div>
              <div className="setting-hint">{tr("Радиус в блоках (0 - отключено)", "Radius in blocks (0 = disabled)")}</div>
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
              <div className="setting-label">{tr("Дальность прорисовки (view-distance)", "View distance")}</div>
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
              <div className="setting-label">{tr("Дальность симуляции (simulation-distance)", "Simulation distance")}</div>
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
              <div className="setting-label">{tr("Дальность видимости сущностей (%)", "Entity broadcast range (%)")}</div>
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
              <div className="setting-label">{tr("Макс. размер мира (max-world-size)", "Max world size")}</div>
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
              <div className="setting-label">{tr("Уровень прав OP (op-permission-level)", "OP permission level")}</div>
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
              <div className="setting-label">{tr("Таймаут бездействия (мин, 0 - выкл.)", "Player idle timeout (min, 0 = off)")}</div>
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
            <div className="group-title">{tr("Сеть и производительность", "Network & performance")}</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("IP-адрес привязки (server-ip)", "Bind IP address (server-ip)")}</div>
              <div className="setting-hint">{tr("Оставьте пустым для всех интерфейсов", "Leave empty to bind all interfaces")}</div>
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
              <div className="setting-label">{tr("Порог сжатия сети (network-compression-threshold)", "Network compression threshold")}</div>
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
              <div className="setting-label">{tr("Макс. время тика мс (max-tick-time)", "Max tick time ms (max-tick-time)")}</div>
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
              <div className="setting-label">{tr("Строгий белый список (enforce-whitelist)", "Enforce whitelist")}</div>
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
              <div className="setting-label">{tr("Проверять подпись чата (enforce-secure-profile)", "Enforce secure profile")}</div>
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
              <div className="setting-label">{tr("Скрыть список игроков (hide-online-players)", "Hide online players")}</div>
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
              <div className="setting-label">{tr("Отвечать на пинг (enable-status)", "Enable status ping (enable-status)")}</div>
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
              <div className="setting-label">{tr("Блокировать VPN/прокси (prevent-proxy-connections)", "Prevent proxy connections")}</div>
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
            <div className="group-title">{tr("RCON, Query и ресурс-пак", "RCON, Query & resource pack")}</div>
          <div className="setting-row">
            <div className="setting-meta">
              <div className="setting-label">{tr("Включить RCON (enable-rcon)", "Enable RCON")}</div>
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
                  <div className="setting-label">{tr("Порт RCON (rcon.port)", "RCON port (rcon.port)")}</div>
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
                  <div className="setting-label">{tr("Пароль RCON (rcon.password)", "RCON password (rcon.password)")}</div>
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
              <div className="setting-label">{tr("Включить Query (enable-query)", "Enable Query")}</div>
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
              <div className="setting-label">{tr("URL ресурс-пака (resource-pack)", "Resource pack URL")}</div>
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
              <div className="setting-label">{tr("Обязательный ресурс-пак (require-resource-pack)", "Require resource pack")}</div>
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
              <div className="setting-label">{tr("Записывать IP в логи (log-ips)", "Log player IPs (log-ips)")}</div>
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
              <div className="setting-label">{tr("Синхронная запись чанков (sync-chunk-writes)", "Sync chunk writes")}</div>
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
                  {tr("Наверх", "Up")}
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => setNewFolderModal(true)}
              >
                <FolderPlus size={15} /> {tr("Папка", "New folder")}
              </button>
              <button type="button" className="btn" onClick={handleUploadFile}>
                <Upload size={15} /> {tr("Загрузить", "Upload")}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => api.openServerFolder(server.id)}
              >
                <FolderOpen size={15} /> {tr("Проводник", "Explorer")}
              </button>
            </div>
          </div>

          <div className="files-list">
            {files.length === 0 ? (
              <div className="muted small">{tr("Папка пуста", "Folder is empty")}</div>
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
                      <span className="muted small num">{formatBytes(f.sizeBytes, tr("МБ", "MB"), tr("КБ", "KB"))}</span>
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
            <div className="group-title">{tr("Адреса подключения", "Connection addresses")}</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">{tr("Локальный адрес", "Local address")}</div>
                <div className="setting-hint">{tr("Для подключения с этого ПК", "To connect from this PC")}</div>
              </div>
              <span className="value-badge mono">127.0.0.1:{server.port}</span>
            </div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">{tr("Адрес в локальной сети (LAN)", "Local network address (LAN)")}</div>
                <div className="setting-hint">{tr("Для друзей в одной сети", "For friends on the same network")}</div>
              </div>
              <span className="value-badge mono">
                {netInfo.localIp}:{server.port}
              </span>
            </div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">{tr("Сборка для входа на сервер", "Client instance to join")}</div>
                <div className="setting-hint">
                  {tr(
                    "Создаёт клиентскую сборку той же версии и копирует моды сервера",
                    "Creates a matching client instance and copies server mods"
                  )}
                </div>
              </div>
              <button
                type="button"
                className="btn"
                disabled={creatingClient}
                onClick={handleCreateClientInstance}
              >
                <Layers size={14} />
                {creatingClient
                  ? tr("Создание...", "Creating...")
                  : tr("Создать сборку для входа", "Create client instance")}
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="group-title">{tr("Встроенный фаервол CubeX", "CubeX built-in firewall")}</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">{tr("Защита и фильтрация трафика", "Traffic protection & filtering")}</div>
                <div className="setting-hint num">
                  {tr(`Пропущено: ${netInfo.allowedCount} Заблокировано: ${netInfo.blockedCount}`, `Allowed: ${netInfo.allowedCount} Blocked: ${netInfo.blockedCount}`)}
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
                <div className="setting-label">{tr("Политика по умолчанию", "Default policy")}</div>
                <div className="setting-hint">{tr("Как обрабатывать неизвестные IP-адреса", "How to handle unknown IP addresses")}</div>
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
                    {tr("Разрешать", "Allow")}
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
                    {tr("Блокировать", "Block")}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="settings-section">
            <div className="group-title">{tr("Порты лаунчера", "Launcher ports")}</div>
            <div className="installed-items">
              {netInfo.config.ports.map((pr) => (
                  <div key={pr.id} className="installed-row">
                    <div>
                      <div className="mono small">
                        {tr("Порт", "Port")} {pr.listenPort} ({pr.protocol})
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
                        {pr.open ? tr("Открыт", "Open") : tr("Закрыт", "Closed")}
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
                <label>{tr("Порт", "Port")}</label>
                <input
                  type="number"
                  className="num"
                  value={fwPort}
                  onChange={(e) => setFwPort(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>{tr("Тип (протокол)", "Type (protocol)")}</label>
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
                <label>{tr("Описание", "Description")}</label>
                <div className="input-with-btn">
                  <input
                    type="text"
                    placeholder={tr("Например: Игровой порт или голосовой чат", "For example: Game port or voice chat")}
                    value={fwPortNote}
                    onChange={(e) => setFwPortNote(e.target.value)}
                  />
                  <button type="submit" className="btn primary" disabled={netBusy}>
                    <Plus size={14} /> {tr("Добавить", "Add")}
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="settings-section">
            <div className="group-title">{tr("IP-фильтр фаервола", "Firewall IP filter")}</div>
            {netInfo.config.ipRules.length > 0 && (
              <div className="installed-items">
                {netInfo.config.ipRules.map((ir) => (
                  <div key={ir.id} className="installed-row">
                    <div>
                      <span className="mono small">{ir.ip}</span>{" "}
                      <span className="muted small">
                        ({ir.action === "block" ? tr("Заблокирован", "Blocked") : tr("Разрешён", "Allowed")})
                        {ir.note ? ` ${ir.note}` : ""}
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
                <label>{tr("IP или префикс", "IP or prefix")}</label>
                <input
                  type="text"
                  className="mono"
                  placeholder={tr("192.168.1.50 или 192.168.1.", "192.168.1.50 or 192.168.1.")}
                  value={fwIp}
                  onChange={(e) => setFwIp(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{tr("Действие", "Action")}</label>
                <div className="input-with-btn">
                  <select
                    className="styled-select"
                    value={fwIpAction}
                    onChange={(e) =>
                      setFwIpAction(e.target.value as "allow" | "block")
                    }
                  >
                    <option value="block">{tr("Заблокировать", "Block")}</option>
                    <option value="allow">{tr("Разрешить", "Allow")}</option>
                  </select>
                  <input
                    type="text"
                    placeholder={tr("Комментарий", "Note")}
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
              <div className="group-title">{tr("Резервные копии (бэкапы)", "Backups")}</div>
              <button
                type="button"
                className="btn primary"
                disabled={backupBusy}
                onClick={handleCreateBackup}
              >
                <Archive size={15} />
                {backupBusy ? tr("Создание...", "Creating...") : tr("Создать бэкап", "Create backup")}
              </button>
            </div>
            <p className="muted small">
              {tr(
                "Архив сохраняет миры, плагины, моды и конфиги. Перед сменой ядра бэкап создаётся автоматически.",
                "Archive saves worlds, plugins, mods, and configs. A backup is created automatically before switching cores."
              )}
            </p>
            {backups.length === 0 ? (
              <div className="muted small">{tr("Бэкапов пока нет", "No backups yet")}</div>
            ) : (
              <div className="installed-items">
                {backups.map((b) => (
                  <div key={b.filename} className="installed-row">
                    <div>
                      <div className="mono small">{b.filename}</div>
                      <div className="muted small num">
                        {formatBytes(b.sizeBytes, tr("МБ", "MB"), tr("КБ", "KB"))} {b.createdAt}
                      </div>
                    </div>
                    <div className="installed-right">
                      <button
                        type="button"
                        className="btn small-btn"
                        disabled={running || backupBusy}
                        title={running ? tr("Остановите сервер перед восстановлением", "Stop the server before restoring") : tr("Восстановить", "Restore")}
                        onClick={() => handleRestoreBackup(b.filename)}
                      >
                        <RotateCcw size={13} />
                        {tr("Восстановить", "Restore")}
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
            <div className="group-title">{tr("Авто-рестарт и планировщик", "Auto-restart & scheduler")}</div>
            <div className="setting-row">
              <div className="setting-meta">
                <div className="setting-label">{tr("Авто-перезапуск при падении", "Auto-restart on crash")}</div>
                <div className="setting-hint">
                  {tr(
                    "Если сервер завершится с ошибкой, CubeX перезапустит его через 5 секунд",
                    "If the server exits with an error, CubeX will restart it after 5 seconds"
                  )}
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
                <div className="setting-label">{tr("Плановый перезапуск", "Scheduled restart")}</div>
                <div className="setting-hint">
                  {tr(
                    "Предупреждает игроков в чате за 10 секунд до рестарта",
                    "Warns players in chat 10 seconds before restarting"
                  )}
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
                  <option value={0}>{tr("Выключен", "Disabled")}</option>
                  <option value={60}>{tr("Каждый час", "Every hour")}</option>
                  <option value={180}>{tr("Каждые 3 часа", "Every 3 hours")}</option>
                  <option value={360}>{tr("Каждые 6 часов", "Every 6 hours")}</option>
                  <option value={720}>{tr("Каждые 12 часов", "Every 12 hours")}</option>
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
                    {tr("Отмена", "Cancel")}
                  </button>
                  <button type="button" className="btn primary" onClick={saveTextFile}>
                    <Save size={15} />
                    {tr("Сохранить", "Save")}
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
                <h2>{tr("Новая папка", "New folder")}</h2>
                <button
                  className="btn icon-btn"
                  onClick={() => setNewFolderModal(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <form className="modal-body" noValidate onSubmit={handleCreateFolder}>
                <div className="field">
                  <label>{tr("Имя папки", "Folder name")}</label>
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
                    {tr("Отмена", "Cancel")}
                  </button>
                  <button type="submit" className="btn primary">
                    {tr("Создать", "Create")}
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

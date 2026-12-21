import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { Download, Package, Search, Trash2 } from "lucide-react";
import { api } from "../api";
import { useLang } from "../i18n";
import type { InstalledFile, Instance, ModrinthHit } from "../types";

interface Props {
  onNotify: (msg: string, isError?: boolean) => void;
}

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function ContentCatalogView({ onNotify }: Props) {
  const { tr } = useLang();
  const [mode, setMode] = useState<"mod" | "resourcepack" | "shader" | "modpack">("mod");
  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [loadingInstances, setLoadingInstances] = useState(true);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedKeys, setInstalledKeys] = useState<string[]>([]);
  const [subTab, setSubTab] = useState<"browse" | "installed">("browse");
  const [installedFiles, setInstalledFiles] = useState<InstalledFile[]>([]);
  const [loadingInstalled, setLoadingInstalled] = useState(false);
  const [modpackModalTitle, setModpackModalTitle] = useState<string | null>(null);
  const [modpackSteps, setModpackSteps] = useState<string[]>([]);
  const [modpackDone, setModpackDone] = useState(false);
  const [modpackCancelling, setModpackCancelling] = useState(false);
  const [modpackError, setModpackError] = useState<string | null>(null);
  const modpackProjectIdRef = useRef<string | null>(null);
  const modpackCancelledRef = useRef(false);
  const modpackLogRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const u = listen<string>("modpack-install-log", (ev) => {
      setModpackSteps((prev) => [...prev, ev.payload]);
    });
    return () => {
      u.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (modpackLogRef.current) {
      modpackLogRef.current.scrollTop = modpackLogRef.current.scrollHeight;
    }
  }, [modpackSteps]);

  useEffect(() => {
    api
      .getInstances()
      .then((list) => {
        setInstances(list);
        if (list.length > 0) {
          const preferred =
            mode === "mod"
              ? list.find((i) => i.loader !== "vanilla") ?? list[0]
              : list[0];
          setSelectedId(preferred.id);
        }
      })
      .catch((e) => onNotify(String(e), true))
      .finally(() => setLoadingInstances(false));
  }, [mode]);

  const selectedInstance = instances.find((i) => i.id === selectedId) ?? null;

  const loadInstalled = async (inst: Instance | null, contentType: "mod" | "resourcepack" | "shader" | "modpack") => {
    if (!inst || contentType === "modpack") {
      setInstalledFiles([]);
      return;
    }
    setLoadingInstalled(true);
    try {
      const list = await api.listInstanceContent(inst.id, contentType);
      setInstalledFiles(list);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setLoadingInstalled(false);
    }
  };

  useEffect(() => {
    if (mode !== "modpack" && selectedInstance) {
      loadInstalled(selectedInstance, mode);
    } else {
      setInstalledFiles([]);
    }
  }, [selectedId, mode, instances.length]);

  const fetchPage = async (
    inst: Instance | null,
    q: string,
    offset: number,
    append: boolean
  ) => {
    if (mode !== "modpack" && !inst) return;
    if (append) {
      setLoadingMore(true);
    } else {
      setSearching(true);
    }
    try {
      const useCf = source === "curseforge";
      const res = useCf
        ? await api.curseforgeSearch(q.trim(), mode, offset)
        : await api.modrinthSearch(
            q.trim(),
            mode,
            mode === "modpack" ? "" : inst?.mcVersion ?? "",
            mode === "modpack" ? "vanilla" : inst?.loader ?? "vanilla",
            offset
          );
      setTotalHits(res.totalHits);
      setHits((prev) => {
        if (!append) return res.hits;
        const seen = new Set(prev.map((h) => h.projectId));
        return [...prev, ...res.hits.filter((h) => !seen.has(h.projectId))];
      });
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setSearching(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (mode === "modpack" || selectedInstance) {
      fetchPage(selectedInstance, query, 0, false);
    } else {
      setHits([]);
      setTotalHits(0);
    }
  }, [selectedId, mode, source, instances.length]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (
          entries[0]?.isIntersecting &&
          !searching &&
          !loadingMore &&
          hits.length < totalHits
        ) {
          fetchPage(selectedInstance, query, hits.length, true);
        }
      },
      { rootMargin: "160px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hits.length, totalHits, searching, loadingMore, selectedId, mode, source, query]);

  const handleInstall = async (hit: ModrinthHit) => {
    setInstallingId(hit.projectId);
    try {
      if (mode === "modpack") {
        modpackProjectIdRef.current = hit.projectId;
        modpackCancelledRef.current = false;
        setModpackCancelling(false);
        setModpackError(null);
        setModpackModalTitle(hit.title);
        setModpackDone(false);
        setModpackSteps([tr(`Подготовка к установке «${hit.title}»...`, `Preparing "${hit.title}"...`)]);
        const created = hit.projectId.startsWith("cf:")
          ? await api.curseforgeInstallModpack(hit.projectId, hit.iconUrl)
          : await api.modrinthInstallModpack(hit.projectId, hit.iconUrl);
        if (modpackCancelledRef.current) return;
        setInstances((prev) => [created, ...prev]);
        setInstalledKeys((prev) => [...prev, `modpack:${hit.projectId}`]);
        setModpackDone(true);
        onNotify(tr(`Сборка «${created.name}» скачана и добавлена во вкладку «Сборки»`, `Modpack "${created.name}" installed into Instances`));
      } else {
        if (!selectedInstance) return;
        const filename = hit.projectId.startsWith("cf:")
          ? await api.curseforgeInstall(selectedInstance.id, hit.projectId, mode)
          : await api.modrinthInstall(selectedInstance.id, hit.projectId, mode);
        setInstalledKeys((prev) => [
          ...prev,
          `${selectedInstance.id}:${hit.projectId}`,
        ]);
        loadInstalled(selectedInstance, mode);
        onNotify(tr(`Установлено в «${selectedInstance.name}»: ${filename}`, `Installed to "${selectedInstance.name}": ${filename}`));
      }
    } catch (e) {
      const msg = String(e);
      if (modpackCancelledRef.current || msg.includes("отменена") || msg.toLowerCase().includes("cancelled")) {
        setModpackModalTitle(null);
        onNotify(tr("Установка сборки отменена", "Modpack installation cancelled"));
      } else if (mode === "modpack") {
        setModpackError(msg);
        setModpackSteps((prev) => [...prev, `${tr("Ошибка", "Error")}: ${msg}`]);
        onNotify(msg, true);
      } else {
        onNotify(msg, true);
      }
    } finally {
      setInstallingId(null);
      modpackProjectIdRef.current = null;
    }
  };

  const handleCancelModpack = async () => {
    const pid = modpackProjectIdRef.current;
    if (!pid || modpackCancelling) return;
    modpackCancelledRef.current = true;
    setModpackCancelling(true);
    setModpackSteps((prev) => [
      ...prev,
      tr("Отмена установки и удаление скачанных файлов...", "Cancelling installation and removing downloaded files..."),
    ]);
    try {
      await api.cancelDownload(`modpack:${pid}`);
    } catch {
      // ignore
    }
  };

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1>{tr("Дополнения", "Discover")}</h1>
          <p className="muted">
            {tr("Выберите сборку и установите нужный файл в один клик", "Select an instance and install content in one click")}
          </p>
        </div>
        <div className="server-panel-actions">
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${mode === "mod" ? "active" : ""}`}
              onClick={() => setMode("mod")}
            >
              {tr("Моды", "Mods")}
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "resourcepack" ? "active" : ""}`}
              onClick={() => setMode("resourcepack")}
            >
              {tr("Ресурспаки", "Resource Packs")}
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "shader" ? "active" : ""}`}
              onClick={() => setMode("shader")}
            >
              {tr("Шейдеры", "Shaders")}
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "modpack" ? "active" : ""}`}
              onClick={() => setMode("modpack")}
            >
              {tr("Сборки", "Modpacks")}
            </button>
          </div>
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${source === "modrinth" ? "active" : ""}`}
              onClick={() => setSource("modrinth")}
            >
              Modrinth
            </button>
            <button
              type="button"
              className={`seg-btn ${source === "curseforge" ? "active" : ""}`}
              onClick={() => setSource("curseforge")}
            >
              CurseForge
            </button>
          </div>
        </div>
      </div>

      {loadingInstances && mode !== "modpack" ? (
        <div className="empty-state">{tr("Загрузка сборок...", "Loading instances...")}</div>
      ) : instances.length === 0 && mode !== "modpack" ? (
        <div className="empty-state">
          <Package size={40} className="empty-icon" />
          <h2>{tr("Сборок пока нет", "No instances yet")}</h2>
          <p className="muted">
            {tr("Создайте сборку во вкладке «Сборки» или скачайте готовую на вкладке «Сборки» здесь.", "Create an instance in the Instances tab or download a modpack in Modpacks here.")}
          </p>
        </div>
      ) : (
        <>
          <div className="catalog-controls">
            {mode !== "modpack" && (
              <div className="catalog-target">
                <label htmlFor="target-instance">{tr("Устанавливать в сборку", "Install to instance")}</label>
                <select
                  id="target-instance"
                  className="styled-select"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                >
                  {instances.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} ({inst.mcVersion} {inst.loader})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode !== "modpack" && (
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${subTab === "browse" ? "active" : ""}`}
                  onClick={() => setSubTab("browse")}
                >
                  {tr("Каталог", "Browse")}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${subTab === "installed" ? "active" : ""}`}
                  onClick={() => {
                    setSubTab("installed");
                    loadInstalled(selectedInstance, mode);
                  }}
                >
                  {tr("Установленные", "Installed")} ({installedFiles.length})
                </button>
              </div>
            )}

            {(mode === "modpack" || subTab === "browse") && (
              <form
              className="catalog-search"
              onSubmit={(e) => {
                e.preventDefault();
                fetchPage(selectedInstance, query, 0, false);
              }}
            >
              <input
                type="text"
                placeholder={
                  mode === "modpack"
                    ? tr("Поиск готовых сборок...", "Search modpacks...")
                    : source === "curseforge"
                      ? tr("Поиск или ссылка на CurseForge...", "Search or CurseForge URL...")
                      : mode === "mod"
                        ? tr("Поиск модов...", "Search mods...")
                        : mode === "shader"
                          ? tr("Поиск шейдеров...", "Search shaders...")
                          : tr("Поиск ресурспаков...", "Search resource packs...")
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="submit" className="btn icon-btn" title={tr("Искать", "Search")}>
                <Search size={16} />
              </button>
            </form>
            )}
          </div>

          {mode !== "modpack" && subTab === "installed" ? (
            loadingInstalled ? (
              <div className="modrinth-empty muted">{tr("Загрузка...", "Loading...")}</div>
            ) : installedFiles.length === 0 ? (
              <div className="modrinth-empty muted">
                {tr("Для этой сборки пока ничего не установлено", "Nothing installed for this instance yet")}
              </div>
            ) : (
              <div className="catalog-list">
                {installedFiles.map((f) => (
                  <div key={f.filename} className={`modrinth-item ${f.disabled ? "disabled-item" : ""}`}>
                    <div className="modrinth-icon">
                      <Package size={20} className="muted" />
                    </div>
                    <div className="modrinth-info">
                      <div className="modrinth-title">
                        <span>{f.filename}</span>
                        <span className="muted small num">{(f.sizeBytes / 1024).toFixed(0)} KB</span>
                      </div>
                      <div className="modrinth-desc">
                        {f.disabled ? tr("Выключен", "Disabled") : tr("Включён", "Enabled")}
                      </div>
                    </div>
                    <div className="modrinth-action">
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          if (!selectedInstance) return;
                          try {
                            await api.toggleInstContent(selectedInstance.id, mode, f.filename);
                            await loadInstalled(selectedInstance, mode);
                          } catch (e) {
                            onNotify(String(e), true);
                          }
                        }}
                      >
                        {f.disabled ? tr("Вкл", "Enable") : tr("Выкл", "Disable")}
                      </button>
                      <button
                        type="button"
                        className="btn icon-btn danger"
                        title={tr("Удалить", "Delete")}
                        onClick={async () => {
                          if (!selectedInstance) return;
                          try {
                            await api.deleteInstanceContent(selectedInstance.id, mode, f.filename);
                            await loadInstalled(selectedInstance, mode);
                            onNotify(tr(`Удалено: ${f.filename}`, `Deleted: ${f.filename}`));
                          } catch (e) {
                            onNotify(String(e), true);
                          }
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>

          {mode === "mod" && selectedInstance?.loader === "vanilla" && (
            <div className="modrinth-notice">
              {tr("Выбрана сборка на Vanilla без загрузчика модов. Выберите сборку с Fabric, Forge, NeoForge или Quilt, чтобы устанавливать моды.", "Selected instance uses Vanilla without a mod loader. Pick a Fabric, Forge, NeoForge, or Quilt instance to install mods.")}
            </div>
          )}

          {searching ? (
            <div className="modrinth-empty muted">{tr("Поиск...", "Searching...")}</div>
          ) : hits.length === 0 ? (
            <div className="modrinth-empty muted">{tr("Ничего не найдено", "Nothing found")}</div>
          ) : (
            <div className="catalog-list">
              {hits.map((hit) => {
                const isInstalling = installingId === hit.projectId;
                const isDone =
                  mode === "modpack"
                    ? installedKeys.includes(`modpack:${hit.projectId}`)
                    : selectedInstance &&
                      installedKeys.includes(
                        `${selectedInstance.id}:${hit.projectId}`
                      );
                return (
                  <div key={hit.projectId} className="modrinth-item">
                    <div className="modrinth-icon">
                      {hit.iconUrl ? (
                        <img src={hit.iconUrl} alt="" />
                      ) : (
                        <Package size={20} className="muted" />
                      )}
                    </div>
                    <div className="modrinth-info">
                      <div className="modrinth-title">
                        <span>{hit.title}</span>
                        <span className="muted small">{tr("от", "by")} {hit.author}</span>
                      </div>
                      <div className="modrinth-desc">{hit.description}</div>
                    </div>
                    <div className="modrinth-action">
                      <span className="muted small num">
                        {formatDownloads(hit.downloads)}
                      </span>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={
                          isInstalling ||
                          (mode !== "modpack" &&
                            (!selectedInstance ||
                              (mode === "mod" &&
                                selectedInstance.loader === "vanilla")))
                        }
                        onClick={() => handleInstall(hit)}
                      >
                        <Download size={14} />
                        {isInstalling
                          ? tr("Загрузка...", "Downloading...")
                          : isDone
                            ? tr("Установлено", "Installed")
                            : tr("Установить", "Install")}
                      </button>
                    </div>
                  </div>
                );
              })}
              <div ref={sentinelRef} style={{ height: 1 }} />
              {loadingMore && (
                <div className="modrinth-empty muted">{tr("Загрузка...", "Loading...")}</div>
              )}
            </div>
          )}
          </>
          )}
        </>
      )}

      {modpackModalTitle !== null &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Установка сборки", "Installing modpack")}: {modpackModalTitle}</h2>
              </div>
              <div className="modal-body">
                <div className="download-log-box mono" ref={modpackLogRef}>
                  {modpackSteps.map((s, i) => (
                    <div key={i} className="log-line">
                      {s}
                    </div>
                  ))}
                </div>
                <div className="modal-footer">
                  {!modpackDone && !modpackError ? (
                    <button
                      type="button"
                      className="btn danger"
                      disabled={modpackCancelling}
                      onClick={handleCancelModpack}
                    >
                      {modpackCancelling
                        ? tr("Отмена...", "Cancelling...")
                        : tr("Отменить загрузку", "Cancel download")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => {
                        setModpackModalTitle(null);
                        setModpackError(null);
                      }}
                    >
                      {modpackError ? tr("Закрыть", "Close") : tr("Готово", "Done")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

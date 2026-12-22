import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Package, Search, Trash2, X } from "lucide-react";
import { api } from "../api";
import { useLang } from "../i18n";
import type { Instance, InstanceSnapshot, InstalledFile, ModrinthHit } from "../types";
import { useFileDrop } from "../utils/useDragDrop";

interface Props {
  instance: Instance;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type ModalTab = "mod" | "resourcepack" | "shader" | "installed";

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatBytes(b: number, tr: (ru: string, en: string) => string): string {
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} ${tr("МБ", "MB")}`;
  return `${Math.max(1, Math.round(b / 1024))} ${tr("КБ", "KB")}`;
}

export function ModrinthModal({ instance, onClose, onNotify }: Props) {
  const { tr } = useLang();
  const [tab, setTab] = useState<ModalTab>(
    instance.loader === "vanilla" ? "resourcepack" : "mod"
  );
  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<string[]>([]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [installedMods, setInstalledMods] = useState<InstalledFile[]>([]);
  const [installedPacks, setInstalledPacks] = useState<InstalledFile[]>([]);
  const [installedShaders, setInstalledShaders] = useState<InstalledFile[]>([]);
  const [updatingMods, setUpdatingMods] = useState(false);
  const [snapshots, setSnapshots] = useState<InstanceSnapshot[]>([]);
  const [restoringSnap, setRestoringSnap] = useState<string | null>(null);

  const loadSnapshots = async () => {
    try {
      const list = await api.listInstSnapshots(instance.id);
      setSnapshots(list);
    } catch {
      // ignore
    }
  };

  const targetDropType: "mod" | "resourcepack" | "shader" =
    tab === "resourcepack" ? "resourcepack" : tab === "shader" ? "shader" : "mod";

  const isDraggingFiles = useFileDrop(true, async (paths) => {
    let added = 0;
    for (const p of paths) {
      const low = p.toLowerCase();
      if (!low.endsWith(".jar") && !low.endsWith(".zip")) continue;
      try {
        await api.importLocalInstanceFile(instance.id, targetDropType, p);
        added++;
      } catch (err) {
        onNotify(String(err), true);
      }
    }
    if (added > 0) {
      await loadInstalled();
      onNotify(tr(`Добавлено файлов: ${added}`, `Files added: ${added}`));
    }
  });

  const runSearch = async (
    searchTab: "mod" | "resourcepack" | "shader",
    q: string,
    offset = 0,
    append = false
  ) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setSearching(true);
    }
    try {
      const res =
        source === "curseforge"
          ? await api.curseforgeSearch(q.trim(), searchTab, offset)
          : await api.modrinthSearch(
              q.trim(),
              searchTab,
              instance.mcVersion,
              instance.loader,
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

  const loadInstalled = async () => {
    try {
      const [mods, packs, shaders] = await Promise.all([
        api.listInstanceContent(instance.id, "mod"),
        api.listInstanceContent(instance.id, "resourcepack"),
        api.listInstanceContent(instance.id, "shader"),
      ]);
      setInstalledMods(mods);
      setInstalledPacks(packs);
      setInstalledShaders(shaders);
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  useEffect(() => {
    if (tab === "installed") {
      loadInstalled();
      loadSnapshots();
    } else {
      runSearch(tab, query, 0, false);
    }
  }, [tab, source]);

  useEffect(() => {
    if (tab === "installed") return;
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
          runSearch(tab, query, hits.length, true);
        }
      },
      { rootMargin: "120px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [tab, source, query, hits.length, totalHits, searching, loadingMore]);

  const handleInstall = async (hit: ModrinthHit) => {
    const pt =
      tab === "resourcepack"
        ? "resourcepack"
        : tab === "shader"
          ? "shader"
          : "mod";
    setInstallingId(hit.projectId);
    try {
      const filename = hit.projectId.startsWith("cf:")
        ? await api.curseforgeInstall(instance.id, hit.projectId, pt)
        : await api.modrinthInstall(instance.id, hit.projectId, pt);
      setInstalledIds((prev) => [...prev, hit.projectId]);
      onNotify(tr(`Установлено: ${filename}`, `Installed: ${filename}`));
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setInstallingId(null);
    }
  };

  const handleDeleteFile = async (
    type: "mod" | "resourcepack" | "shader",
    filename: string
  ) => {
    try {
      await api.deleteInstanceContent(instance.id, type, filename);
      await loadInstalled();
      onNotify(tr(`Удалено: ${filename}`, `Deleted: ${filename}`));
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  const handleToggleFile = async (
    type: "mod" | "resourcepack" | "shader",
    filename: string
  ) => {
    try {
      await api.toggleInstContent(instance.id, type, filename);
      await loadInstalled();
    } catch (e) {
      onNotify(String(e), true);
    }
  };

  return createPortal(
    <div className="modal-backdrop">
      <div className="modal-card modrinth-modal">
        {isDraggingFiles && (
          <div className="drop-overlay">
            {tr(
              `Отпустите файлы (.jar / .zip), чтобы добавить в «${targetDropType === "mod" ? "Моды" : targetDropType === "shader" ? "Шейдеры" : "Ресурспаки"}»`,
              `Drop files (.jar / .zip) to add to "${targetDropType === "mod" ? "Mods" : targetDropType === "shader" ? "Shaders" : "Resource Packs"}"`
            )}
          </div>
        )}
        <div className="modal-header">
          <div>
            <h2>{tr("Контент", "Content")}: {instance.name}</h2>
            <span className="muted small num">
              {instance.mcVersion} {instance.loader}
            </span>
          </div>
          <button className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="modrinth-toolbar">
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${tab === "mod" ? "active" : ""}`}
                onClick={() => setTab("mod")}
              >
                {tr("Моды", "Mods")}
              </button>
              <button
                type="button"
                className={`seg-btn ${tab === "resourcepack" ? "active" : ""}`}
                onClick={() => setTab("resourcepack")}
              >
                {tr("Ресурспаки", "Resource Packs")}
              </button>
              <button
                type="button"
                className={`seg-btn ${tab === "shader" ? "active" : ""}`}
                onClick={() => setTab("shader")}
              >
                {tr("Шейдеры", "Shaders")}
              </button>
              <button
                type="button"
                className={`seg-btn ${tab === "installed" ? "active" : ""}`}
                onClick={() => setTab("installed")}
              >
                {tr("Установлено", "Installed")}
              </button>
            </div>

            {tab !== "installed" && (
              <>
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
                <form
                className="modrinth-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(tab, query);
                }}
              >
                <input
                  type="text"
                  placeholder={
                    tab === "mod"
                      ? tr("Поиск модов...", "Search mods...")
                      : tab === "shader"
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
              </>
            )}
          </div>

          {tab === "mod" && instance.loader === "vanilla" && (
            <div className="modrinth-notice">
              {tr("Для установки модов создайте сборку с загрузчиком (Fabric, Forge, NeoForge или Quilt). На Vanilla работают только ресурспаки.", "Create an instance with a mod loader (Fabric, Forge, NeoForge, or Quilt) to install mods. Vanilla supports resource packs and shaders only.")}
            </div>
          )}

          {tab === "installed" ? (
            <div className="installed-lists">
              <div className="view-header" style={{ marginTop: 18 }}>
                <div className="group-title">
                  {tr("Снапшоты сборки (откат модов и config)", "Instance snapshots (mods & config rollback)")} ({snapshots.length})
                </div>
                <button
                  type="button"
                  className="btn small-btn"
                  onClick={async () => {
                    try {
                      await api.createInstSnapshot(
                        instance.id,
                        tr("Ручной снапшот", "Manual snapshot")
                      );
                      await loadSnapshots();
                      onNotify(tr("Снапшот создан", "Snapshot created"));
                    } catch (e) {
                      onNotify(String(e), true);
                    }
                  }}
                >
                  {tr("Создать снапшот", "Create snapshot")}
                </button>
              </div>
              {snapshots.length === 0 ? (
                <p className="muted small">
                  {tr(
                    "Снапшоты создаются автоматически перед нажатием «Обновить моды».",
                    "Snapshots are created automatically before clicking \"Update mods\"."
                  )}
                </p>
              ) : (
                <div className="installed-items">
                  {snapshots.map((sn) => (
                    <div key={sn.id} className="installed-row">
                      <div>
                        <div className="small">{sn.label}</div>
                        <div className="muted small num">
                          {new Date(sn.createdAt).toLocaleString()} | {sn.modCount} {tr("модов", "mods")} | {sn.sizeMb} {tr("МБ", "MB")}
                        </div>
                      </div>
                      <div className="installed-right">
                        <button
                          type="button"
                          className="btn small-btn"
                          disabled={restoringSnap === sn.id}
                          onClick={async () => {
                            setRestoringSnap(sn.id);
                            try {
                              await api.restoreInstSnapshot(instance.id, sn.id);
                              await loadInstalled();
                              onNotify(tr("Сборка откачена к снапшоту", "Instance rolled back to snapshot"));
                            } catch (e) {
                              onNotify(String(e), true);
                            } finally {
                              setRestoringSnap(null);
                            }
                          }}
                        >
                          {restoringSnap === sn.id ? tr("Откат...", "Restoring...") : tr("Откатить", "Rollback")}
                        </button>
                        <button
                          type="button"
                          className="btn icon-btn danger"
                          title={tr("Удалить снапшот", "Delete snapshot")}
                          onClick={async () => {
                            try {
                              await api.deleteInstSnapshot(instance.id, sn.id);
                              await loadSnapshots();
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
              )}
              <div className="view-header" style={{ marginTop: 18 }}>
                <div className="group-title">{tr("Моды", "Mods")} ({installedMods.length})</div>
                {instance.loader !== "vanilla" && installedMods.length > 0 && (
                  <button
                    type="button"
                    className="btn small-btn"
                    disabled={updatingMods}
                    onClick={async () => {
                      setUpdatingMods(true);
                      try {
                        const count = await api.updateInstMods(instance.id);
                        await loadInstalled();
                        await loadSnapshots();
                        onNotify(
                          count > 0
                            ? tr(`Обновлено модов: ${count} (снапшот создан)`, `Updated mods: ${count} (snapshot saved)`)
                            : tr("Все моды уже актуальной версии (снапшот создан)", "All mods are up to date (snapshot saved)")
                        );
                      } catch (e) {
                        onNotify(String(e), true);
                      } finally {
                        setUpdatingMods(false);
                      }
                    }}
                  >
                    {updatingMods ? tr("Проверка...", "Checking...") : tr("Обновить моды", "Update mods")}
                  </button>
                )}
              </div>
              {installedMods.length === 0 ? (
                <p className="muted small">{tr("Нет установленных модов", "No mods installed")}</p>
              ) : (
                <div className="installed-items">
                  {installedMods.map((f) => (
                    <div key={f.filename} className="installed-row" style={f.disabled ? { opacity: 0.55 } : undefined}>
                      <span className="mono small">{f.filename.replace(/\.disabled$/, "")}</span>
                      <div className="installed-right">
                        <span className="muted small num">
                          {formatBytes(f.sizeBytes, tr)}
                        </span>
                        <label className="switch" title={f.disabled ? tr("Включить", "Enable") : tr("Отключить", "Disable")}>
                          <input
                            type="checkbox"
                            checked={!f.disabled}
                            onChange={() => handleToggleFile("mod", f.filename)}
                          />
                          <span className="slider" />
                        </label>
                        <button
                          className="btn icon-btn danger"
                          title={tr("Удалить файл", "Delete file")}
                          onClick={() => handleDeleteFile("mod", f.filename)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="group-title" style={{ marginTop: 12 }}>
                {tr("Ресурспаки", "Resource Packs")} ({installedPacks.length})
              </div>
              {installedPacks.length === 0 ? (
                <p className="muted small">{tr("Нет установленных ресурспаков", "No resource packs installed")}</p>
              ) : (
                <div className="installed-items">
                  {installedPacks.map((f) => (
                    <div key={f.filename} className="installed-row" style={f.disabled ? { opacity: 0.55 } : undefined}>
                      <span className="mono small">{f.filename.replace(/\.disabled$/, "")}</span>
                      <div className="installed-right">
                        <span className="muted small num">
                          {formatBytes(f.sizeBytes, tr)}
                        </span>
                        <label className="switch" title={f.disabled ? tr("Включить", "Enable") : tr("Отключить", "Disable")}>
                          <input
                            type="checkbox"
                            checked={!f.disabled}
                            onChange={() => handleToggleFile("resourcepack", f.filename)}
                          />
                          <span className="slider" />
                        </label>
                        <button
                          className="btn icon-btn danger"
                          title={tr("Удалить файл", "Delete file")}
                          onClick={() =>
                            handleDeleteFile("resourcepack", f.filename)
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="group-title" style={{ marginTop: 12 }}>
                {tr("Шейдеры", "Shaders")} ({installedShaders.length})
              </div>
              {installedShaders.length === 0 ? (
                <p className="muted small">{tr("Нет установленных шейдеров", "No shaders installed")}</p>
              ) : (
                <div className="installed-items">
                  {installedShaders.map((f) => (
                    <div key={f.filename} className="installed-row" style={f.disabled ? { opacity: 0.55 } : undefined}>
                      <span className="mono small">{f.filename.replace(/\.disabled$/, "")}</span>
                      <div className="installed-right">
                        <span className="muted small num">
                          {formatBytes(f.sizeBytes, tr)}
                        </span>
                        <label className="switch" title={f.disabled ? tr("Включить", "Enable") : tr("Отключить", "Disable")}>
                          <input
                            type="checkbox"
                            checked={!f.disabled}
                            onChange={() => handleToggleFile("shader", f.filename)}
                          />
                          <span className="slider" />
                        </label>
                        <button
                          className="btn icon-btn danger"
                          title={tr("Удалить файл", "Delete file")}
                          onClick={() =>
                            handleDeleteFile("shader", f.filename)
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : searching ? (
            <div className="modrinth-empty muted">{tr("Поиск...", "Searching...")}</div>
          ) : hits.length === 0 ? (
            <div className="modrinth-empty muted">{tr("Ничего не найдено", "Nothing found")}</div>
          ) : (
            <div className="modrinth-list">
              {hits.map((hit) => {
                const isInstalling = installingId === hit.projectId;
                const isDone = installedIds.includes(hit.projectId);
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
                          (tab === "mod" && instance.loader === "vanilla")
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
        </div>
      </div>
    </div>,
    document.body
  );
}

import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, RefreshCw, Save } from "lucide-react";
import { api } from "../api";
import { getDict } from "../i18n";
import type { JavaInstallation, LauncherConfig, UpdateCheckResult } from "../types";
import { OptionsEditor } from "./OptionsEditor";

interface Props {
  config: LauncherConfig;
  totalRamMb: number;
  onConfigChange: (next: LauncherConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsView({ config, totalRamMb, onConfigChange, onNotify }: Props) {
  const [draft, setDraft] = useState<LauncherConfig>(config);
  const [javas, setJavas] = useState<JavaInstallation[]>([]);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const t = getDict(draft.language);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    api.detectJava().then(setJavas).catch(() => {});
  }, []);

  const pickInstancesDir = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string") {
      setDraft({ ...draft, instancesDir: dir });
    }
  };

  const pickJavaExe = async () => {
    const file = await open({
      multiple: false,
      filters: [{ name: "Java", extensions: ["exe"] }],
    });
    if (typeof file === "string") {
      setDraft({ ...draft, javaPath: file });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await api.updateConfig(draft);
      onConfigChange(saved);
      onNotify(t.savedOk);
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const totalRamGb = Math.max(2, Math.floor((totalRamMb / 1024) * 2) / 2);
  const clampedMemMb = Math.min(draft.memoryMb, totalRamGb * 1024);
  const memGb = Math.max(1, Math.round((clampedMemMb / 1024) * 2) / 2);
  const ramPct = ((memGb - 1) / Math.max(0.5, totalRamGb - 1)) * 100;

  return (
    <form className="view-container" onSubmit={handleSave}>
      <div className="view-header">
        <div>
          <h1>{t.settingsTitle}</h1>
          <p className="muted">{t.settingsSub}</p>
        </div>
        <button type="submit" className="btn primary">
          <Save size={16} />
          {t.save}
        </button>
      </div>

      <section className="settings-section">
        <div className="group-title">{t.updatesSection}</div>
        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">
              {t.currentVersion}: <span className="num">v{updateInfo?.currentVersion ?? "0.1.0"}</span>
            </div>
            <div className="setting-hint">
              {updateInfo
                ? updateInfo.hasUpdate
                  ? `${t.updateAvailable}: v${updateInfo.latestVersion}`
                  : t.upToDate
                : "GitHub: D0DST3R/CubeX"}
            </div>
          </div>
          <div className="setting-control">
            <button
              type="button"
              className="btn"
              disabled={checkingUpdate}
              onClick={async () => {
                setCheckingUpdate(true);
                try {
                  const res = await api.checkAppUpdate();
                  setUpdateInfo(res);
                  if (!res.hasUpdate) onNotify(t.upToDate);
                } catch (err) {
                  onNotify(String(err), true);
                } finally {
                  setCheckingUpdate(false);
                }
              }}
            >
              <RefreshCw size={15} />
              {checkingUpdate ? t.checkingUpdates : t.checkUpdates}
            </button>
            {updateInfo?.hasUpdate && updateInfo.downloadUrl && updateInfo.assetName && (
              <button
                type="button"
                className="btn primary"
                disabled={installingUpdate}
                onClick={async () => {
                  setInstallingUpdate(true);
                  try {
                    await api.installAppUpdate(
                      updateInfo.downloadUrl!,
                      updateInfo.assetName!
                    );
                  } catch (err) {
                    onNotify(String(err), true);
                  } finally {
                    setInstallingUpdate(false);
                  }
                }}
              >
                {installingUpdate ? t.downloadingUpdate : t.installUpdate}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="group-title">{t.systemSection}</div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{t.langLabel}</div>
            <div className="setting-hint">{t.langHint}</div>
          </div>
          <div className="setting-control">
            <div className="segmented">
              {[
                { v: null, l: t.langAuto },
                { v: "ru", l: t.langRu },
                { v: "en", l: t.langEn },
              ].map((opt) => (
                <button
                  key={String(opt.v)}
                  type="button"
                  className={`seg-btn ${(draft.language ?? null) === opt.v ? "active" : ""}`}
                  onClick={() => setDraft({ ...draft, language: opt.v })}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">Папка сборок по умолчанию</div>
            <div className="setting-hint">Куда сохраняются новые сборки</div>
          </div>
          <div className="setting-control wide">
            <div className="input-with-btn">
              <input
                type="text"
                className="mono"
                value={draft.instancesDir}
                onChange={(e) => setDraft({ ...draft, instancesDir: e.target.value })}
              />
              <button
                type="button"
                className="btn icon-btn"
                onClick={pickInstancesDir}
                title="Выбрать папку"
              >
                <FolderOpen size={16} />
              </button>
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">Выделение памяти (ОЗУ)</div>
            <div className="setting-hint num">
              Доступно на компьютере: {totalRamGb} ГБ (рекомендуется 4 ГБ)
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
                setDraft({ ...draft, memoryMb: Math.round(Number(e.target.value) * 1024) })
              }
            />
            <span className="value-badge num">{memGb} ГБ</span>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">Версия Java</div>
            <div className="setting-hint">Выберите установленную Java или путь к javaw.exe</div>
          </div>
          <div className="setting-control wide stack-sm">
            <select
              className="styled-select"
              value={draft.javaPath ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, javaPath: e.target.value || null })
              }
            >
              <option value="">Автоматический выбор</option>
              {javas.map((j) => (
                <option key={j.path} value={j.path}>
                  Java {j.major} ({j.version})
                </option>
              ))}
            </select>
            <div className="input-with-btn">
              <input
                type="text"
                className="mono"
                placeholder="Путь к javaw.exe (Авто)"
                value={draft.javaPath ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, javaPath: e.target.value || null })
                }
              />
              <button type="button" className="btn" onClick={pickJavaExe}>
                Обзор
              </button>
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">Размер окна игры</div>
            <div className="setting-hint">Разрешение окна при запуске (ширина × высота)</div>
          </div>
          <div className="setting-control">
            <div className="size-pair">
              <div className="input-unit">
                <input
                  type="number"
                  className="num"
                  value={draft.windowWidth}
                  onChange={(e) =>
                    setDraft({ ...draft, windowWidth: Number(e.target.value) })
                  }
                />
                <span>px</span>
              </div>
              <span className="muted">×</span>
              <div className="input-unit">
                <input
                  type="number"
                  className="num"
                  value={draft.windowHeight}
                  onChange={(e) =>
                    setDraft({ ...draft, windowHeight: Number(e.target.value) })
                  }
                />
                <span>px</span>
              </div>
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">JVM-аргументы</div>
            <div className="setting-hint">Дополнительные флаги запуска Java</div>
          </div>
          <div className="setting-control wide">
            <input
              type="text"
              className="mono"
              value={draft.jvmArgs}
              onChange={(e) => setDraft({ ...draft, jvmArgs: e.target.value })}
            />
          </div>
        </div>
      </section>

      <section className="settings-section">
        <OptionsEditor
          value={draft.gameOptions}
          onChange={(gameOptions) => setDraft({ ...draft, gameOptions })}
        />
      </section>
    </form>
  );
}

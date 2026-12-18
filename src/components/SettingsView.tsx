import { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Download, FolderOpen, Save, Upload } from "lucide-react";
import { api } from "../api";
import { getDict, useLang } from "../i18n";
import type { JavaInstallation, LauncherConfig } from "../types";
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
  const { tr } = useLang();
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
                  onClick={async () => {
                    const next = { ...draft, language: opt.v };
                    setDraft(next);
                    try {
                      const saved = await api.updateConfig(next);
                      onConfigChange(saved);
                    } catch (err) {
                      onNotify(String(err), true);
                    }
                  }}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Папка сборок по умолчанию", "Default instances folder")}</div>
            <div className="setting-hint">{tr("Куда сохраняются новые сборки", "Where new instances are stored")}</div>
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
                title={tr("Выбрать папку", "Choose folder")}
              >
                <FolderOpen size={16} />
              </button>
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Выделение памяти (ОЗУ)", "Memory allocation (RAM)")}</div>
            <div className="setting-hint num">
              {tr(`Доступно на компьютере: ${totalRamGb} ГБ (рекомендуется 4 ГБ)`, `System RAM: ${totalRamGb} GB (4 GB recommended)`)}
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
            <span className="value-badge num">{memGb} {tr("ГБ", "GB")}</span>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Версия Java", "Java version")}</div>
            <div className="setting-hint">{tr("Выберите установленную Java или путь к javaw.exe", "Select installed Java or path to javaw.exe")}</div>
          </div>
          <div className="setting-control wide stack-sm">
            <select
              className="styled-select"
              value={draft.javaPath ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, javaPath: e.target.value || null })
              }
            >
              <option value="">{tr("Автоматический выбор", "Automatic")}</option>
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
                placeholder={tr("Путь к javaw.exe (Авто)", "Path to javaw.exe (Auto)")}
                value={draft.javaPath ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, javaPath: e.target.value || null })
                }
              />
              <button type="button" className="btn" onClick={pickJavaExe}>
                {tr("Обзор", "Browse")}
              </button>
            </div>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Размер окна игры", "Game window size")}</div>
            <div className="setting-hint">{tr("Разрешение окна при запуске (ширина × высота)", "Window resolution on launch (width × height)")}</div>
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
            <div className="setting-label">{tr("JVM-аргументы", "JVM arguments")}</div>
            <div className="setting-hint">{tr("Дополнительные флаги запуска Java", "Additional Java launch flags")}</div>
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

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Сворачивать лаунчер при запуске игры", "Minimize launcher on game launch")}</div>
            <div className="setting-hint">{tr("Автоматически сворачивает окно CubeX и возвращает после выхода из игры", "Automatically minimizes CubeX when launching and restores it on exit")}</div>
          </div>
          <div className="setting-control">
            <label className="switch">
              <input
                type="checkbox"
                checked={draft.closeOnLaunch}
                onChange={(e) => setDraft({ ...draft, closeOnLaunch: e.target.checked })}
              />
              <span className="slider" />
            </label>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Статус в Discord (Rich Presence)", "Discord Rich Presence")}</div>
            <div className="setting-hint">{tr("Показывать в профиле Discord запущенную сборку и время игры", "Display active instance and session timer on your Discord profile")}</div>
          </div>
          <div className="setting-control">
            <label className="switch">
              <input
                type="checkbox"
                checked={draft.discordRpc ?? true}
                onChange={(e) => setDraft({ ...draft, discordRpc: e.target.checked })}
              />
              <span className="slider" />
            </label>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Профиль лаунчера", "Launcher profile")}</div>
            <div className="setting-hint">{tr("Экспорт и импорт настроек, options.txt и обложек в один архив", "Export and import settings, options.txt, and covers as a single archive")}</div>
          </div>
          <div className="setting-control" style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                const dest = await save({
                  defaultPath: "cubex-profile.zip",
                  filters: [{ name: "CubeX Profile", extensions: ["zip"] }],
                });
                if (typeof dest !== "string") return;
                try {
                  await api.exportProfile(dest);
                  onNotify(tr("Профиль экспортирован", "Profile exported"));
                } catch (err) {
                  onNotify(String(err), true);
                }
              }}
            >
              <Download size={15} />
              {tr("Экспорт", "Export")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                const src = await open({
                  multiple: false,
                  filters: [{ name: "CubeX Profile", extensions: ["zip"] }],
                });
                if (typeof src !== "string") return;
                try {
                  const imported = await api.importProfile(src);
                  setDraft(imported);
                  onConfigChange(imported);
                  onNotify(tr("Профиль импортирован", "Profile imported"));
                } catch (err) {
                  onNotify(String(err), true);
                }
              }}
            >
              <Upload size={15} />
              {tr("Импорт", "Import")}
            </button>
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

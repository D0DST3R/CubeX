import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  Heart,
  Layers,
  Package,
  Server,
  Settings,
  User,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "./api";
import { AccountsView } from "./components/AccountsView";
import { BrandLogo } from "./components/BrandLogo";
import { ContentCatalogView } from "./components/ContentCatalogView";
import { InstancesView } from "./components/InstancesView";
import { ServersView } from "./components/ServersView";
import { SettingsView } from "./components/SettingsView";
import { SnowOverlay } from "./components/SnowOverlay";
import { LangContext, getDict, resolveAppLang } from "./i18n";
import type { AccountStore, LauncherConfig, UpdateCheckResult } from "./types";

type Tab = "instances" | "catalog" | "servers" | "settings" | "accounts";

interface Toast {
  text: string;
  isError: boolean;
}

export function App() {
  const [tab, setTab] = useState<Tab>("instances");
  const [config, setConfig] = useState<LauncherConfig | null>(null);
  const [totalRamMb, setTotalRamMb] = useState<number>(16384);
  const [accounts, setAccounts] = useState<AccountStore>({
    activeId: null,
    accounts: [],
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [startupUpdate, setStartupUpdate] = useState<UpdateCheckResult | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [splashPhase, setSplashPhase] = useState<"enter" | "exit" | "done">("enter");
  const [winterSnow, setWinterSnow] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t1 = setTimeout(() => setSplashPhase("exit"), 2650);
    const t2 = setTimeout(() => setSplashPhase("done"), 3100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  const notify = (text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  const switchTab = (next: Tab) => {
    setMenuOpen(false);
    if (next === tab) return;
    setTab(next);
  };

  useEffect(() => {
    api.isWinterSeason().then(setWinterSnow).catch(() => {});
    api.getSystemMemory().then(setTotalRamMb).catch(() => {});
    api.getConfig().then(setConfig).catch((e) => notify(String(e), true));
    api.getAccounts().then(setAccounts).catch(() => {});
    api
      .checkAppUpdate()
      .then((u) => {
        if (u.hasUpdate) {
          setStartupUpdate(u);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const activeAccount = accounts.accounts.find((a) => a.id === accounts.activeId);
  const lang = resolveAppLang(config?.language);
  const tr = (ru: string, en: string) => (lang === "en" ? en : ru);
  const t = getDict(config?.language);

  useEffect(() => {
    api.setUiLang(lang).catch(() => {});
  }, [lang]);

  const handleQuickSelect = async (id: string) => {
    try {
      const next = await api.selectAccount(id);
      setAccounts(next);
      setMenuOpen(false);
    } catch (e) {
      notify(String(e), true);
    }
  };

  return (
    <LangContext.Provider value={{ lang, tr }}>
    <div className="app-shell">
      {winterSnow && <SnowOverlay />}
      <header className="topbar">
        <div className="brand">
          <img src="/logo.png" alt="CubeX" className="brand-logo-img" />
          <BrandLogo />
        </div>

        <nav className="topnav" aria-label={tr("Основная навигация", "Main navigation")}>
          <button
            className={`nav-btn ${tab === "instances" ? "active" : ""}`}
            onClick={() => switchTab("instances")}
          >
            <Layers size={15} />
            {t.navInstances}
          </button>
          <button
            className={`nav-btn ${tab === "catalog" ? "active" : ""}`}
            onClick={() => switchTab("catalog")}
          >
            <Package size={15} />
            {t.navCatalog}
          </button>
          <button
            className={`nav-btn ${tab === "servers" ? "active" : ""}`}
            onClick={() => switchTab("servers")}
          >
            <Server size={15} />
            {t.navServers}
          </button>
          <button
            className={`nav-btn ${tab === "settings" ? "active" : ""}`}
            onClick={() => switchTab("settings")}
          >
            <Settings size={15} />
            {t.navSettings}
          </button>
          <button
            className={`nav-btn ${tab === "accounts" ? "active" : ""}`}
            onClick={() => switchTab("accounts")}
          >
            <User size={15} />
            {t.navAccounts}
          </button>
        </nav>

        <div className="account-slot" ref={menuRef} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="btn icon-btn"
            title={tr("Поддержать проект", "Support CubeX")}
            style={{
              color: "#ef4444",
              width: 34,
              height: 34,
              padding: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
            onClick={() => openUrl("https://www.donationalerts.com/r/d0dst3r")}
          >
            <Heart size={16} />
          </button>
          <button
            className="account-pill"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
          >
            <span className="account-pill-name">
              {activeAccount ? activeAccount.username : t.selectAccount}
            </span>
            <ChevronDown size={14} className={`chevron ${menuOpen ? "open" : ""}`} />
          </button>

          {menuOpen && (
            <div className="account-dropdown">
              {accounts.accounts.length === 0 ? (
                <div className="dropdown-empty">{t.noAccounts}</div>
              ) : (
                <div className="dropdown-list">
                  {accounts.accounts.map((acc) => {
                    const isCurrent = acc.id === accounts.activeId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        className={`dropdown-item ${isCurrent ? "active" : ""}`}
                        onClick={() => handleQuickSelect(acc.id)}
                      >
                        <span className="dropdown-name">{acc.username}</span>
                        {isCurrent && <Check size={14} />}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="dropdown-sep" />
              <button
                type="button"
                className="dropdown-manage"
                onClick={() => switchTab("accounts")}
              >
                {t.manageAccounts}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="content">
        {!config ? (
          <div className="empty-state">{t.loadingConfig}</div>
        ) : (
          <>
            {tab === "instances" && (
              <InstancesView
                config={config}
                totalRamMb={totalRamMb}
                onNotify={notify}
              />
            )}
            {tab === "catalog" && <ContentCatalogView onNotify={notify} />}
            {tab === "servers" && <ServersView onNotify={notify} />}
            {tab === "settings" && (
              <SettingsView
                config={config}
                totalRamMb={totalRamMb}
                onConfigChange={setConfig}
                onNotify={notify}
              />
            )}
            {tab === "accounts" && (
              <AccountsView
                store={accounts}
                onStoreChange={setAccounts}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {toast && (
        <div className={`toast ${toast.isError ? "error" : ""}`} role="status">
          {toast.text}
        </div>
      )}

      {startupUpdate &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>
                  {t.updateAvailable}: v{startupUpdate.latestVersion}
                </h2>
              </div>
              <div className="modal-body">
                {startupUpdate.notes && (
                  <pre className="download-log-box mono" style={{ maxHeight: 180 }}>
                    {startupUpdate.notes}
                  </pre>
                )}
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    disabled={installingUpdate}
                    onClick={() => setStartupUpdate(null)}
                  >
                    {t.later}
                  </button>
                  {startupUpdate.downloadUrl && startupUpdate.assetName && (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={installingUpdate}
                      onClick={async () => {
                        setInstallingUpdate(true);
                        try {
                          await api.installAppUpdate(
                            startupUpdate.downloadUrl!,
                            startupUpdate.assetName!
                          );
                          setStartupUpdate(null);
                        } catch (err) {
                          notify(String(err), true);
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
            </div>
          </div>,
          document.body
        )}
      {splashPhase !== "done" && (
        <div
          className={`splash-overlay ${splashPhase === "exit" ? "is-exiting" : ""}`}
          aria-hidden="true"
        >
          <div className="splash-bg-grid" />
          <div className="splash-bg-glow" />
          <div className="splash-card">
            <div className="splash-logo-wrap">
              <div className="splash-ring" />
              <img src="/logo.png" alt="CubeX" className="splash-logo" />
            </div>
            <div className="splash-brand">
              <BrandLogo />
            </div>
            <div className="splash-tagline">{tr("От игроков, для игроков", "By players, for players")}</div>
            <div className="splash-track">
              <div className="splash-fill" />
            </div>
          </div>
        </div>
      )}
    </div>
    </LangContext.Provider>
  );
}

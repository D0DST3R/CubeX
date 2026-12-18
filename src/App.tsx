import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Layers,
  Package,
  Server,
  Settings,
  User,
} from "lucide-react";
import { api } from "./api";
import { AccountsView } from "./components/AccountsView";
import { BrandLogo } from "./components/BrandLogo";
import { ContentCatalogView } from "./components/ContentCatalogView";
import { InstancesView } from "./components/InstancesView";
import { ServersView } from "./components/ServersView";
import { SettingsView } from "./components/SettingsView";
import { getDict } from "./i18n";
import type { AccountStore, LauncherConfig } from "./types";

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
  const menuRef = useRef<HTMLDivElement | null>(null);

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
    api.getSystemMemory().then(setTotalRamMb).catch(() => {});
    api.getConfig().then(setConfig).catch((e) => notify(String(e), true));
    api.getAccounts().then(setAccounts).catch(() => {});
    api
      .checkAppUpdate()
      .then((u) => {
        if (u.hasUpdate) {
          notify(`CubeX v${u.latestVersion} available`);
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
  const t = getDict(config?.language);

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
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img src="/logo.png" alt="CubeX" className="brand-logo-img" />
          <BrandLogo />
        </div>

        <nav className="topnav" aria-label="Основная навигация">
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

        <div className="account-slot" ref={menuRef}>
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
    </div>
  );
}

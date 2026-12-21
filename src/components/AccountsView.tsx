import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { Check, Lock, ShieldCheck, Trash2, Upload, UserPlus } from "lucide-react";
import { api } from "../api";
import { useLang } from "../i18n";
import type { Account, AccountStore, MinecraftCape } from "../types";
import { SkinViewer3D } from "./SkinViewer3D";
import { useFileDrop } from "../utils/useDragDrop";

interface Props {
  store: AccountStore;
  onStoreChange: (next: AccountStore) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AccountsView({ store, onStoreChange, onNotify }: Props) {
  const { tr } = useLang();
  const [offlineName, setOfflineName] = useState("");
  const [msPending, setMsPending] = useState(false);
  const [msStage, setMsStage] = useState<string | null>(null);
  const [skinVariant, setSkinVariant] = useState<"classic" | "slim">("classic");
  const [capes, setCapes] = useState<MinecraftCape[]>([]);
  const [capeBusy, setCapeBusy] = useState(false);

  const activeAccount: Account | undefined = store.accounts.find(
    (a) => a.id === store.activeId
  );

  const isDraggingSkin = useFileDrop(
    activeAccount?.accountType === "microsoft",
    async (paths) => {
      if (!activeAccount) return;
      const png = paths.find((p) => p.toLowerCase().endsWith(".png"));
      if (!png) return;
      try {
        const next = await api.changeSkin(activeAccount.id, png, skinVariant);
        onStoreChange(next);
        onNotify(tr("Скин обновлён", "Skin updated"));
      } catch (err) {
        onNotify(String(err), true);
      }
    }
  );

  useEffect(() => {
    if (activeAccount?.accountType === "microsoft") {
      api.getCapes(activeAccount.id).then(setCapes).catch(() => setCapes([]));
    } else {
      setCapes([]);
    }
  }, [activeAccount?.id, activeAccount?.accountType]);

  useEffect(() => {
    const u1 = listen<string>("ms-auth-stage", (ev) => {
      setMsStage(ev.payload);
    });
    const u2 = listen<{
      ok: boolean;
      store?: AccountStore;
      error?: string;
    }>("ms-auth-finished", (ev) => {
      setMsPending(false);
      setMsStage(null);
      if (ev.payload.ok && ev.payload.store) {
        onStoreChange(ev.payload.store);
        onNotify(tr("Аккаунт Microsoft подключён", "Microsoft account connected"));
      } else if (ev.payload.error) {
        onNotify(ev.payload.error, true);
      }
    });
    return () => {
      u1.then((fn) => fn());
      u2.then((fn) => fn());
    };
  }, []);

  const handleAddOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const next = await api.createOfflineAccount(offlineName);
      onStoreChange(next);
      setOfflineName("");
      onNotify(tr("Профиль добавлен", "Account added"));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const handleStartMs = async () => {
    setMsPending(true);
    setMsStage(null);
    try {
      await api.msLiveLogin();
    } catch (err) {
      setMsPending(false);
      setMsStage(null);
      onNotify(String(err), true);
    }
  };

  const handleUploadSkin = async () => {
    if (!activeAccount) return;
    const file = await open({
      multiple: false,
      filters: [{ name: "PNG Skin", extensions: ["png"] }],
    });
    if (typeof file !== "string") return;

    try {
      const next = await api.changeSkin(activeAccount.id, file, skinVariant);
      onStoreChange(next);
      onNotify(tr("Скин успешно обновлён", "Skin updated"));
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  return (
    <div className="view-container">
      {isDraggingSkin && (
        <div className="drop-overlay">{tr("Отпустите .png файл, чтобы установить скин", "Drop a .png file to set skin")}</div>
      )}
      <div className="view-header">
        <div>
          <h1>{tr("Аккаунты", "Accounts")}</h1>
          <p className="muted">
            {tr("Вход через Microsoft со сменой скина и быстрые офлайн-профили", "Microsoft sign-in with skin customization and offline profiles")}
          </p>
        </div>
      </div>

      <div className="accounts-layout">
        <div className="accounts-col">
          <div className="settings-section">
            <div className="group-title">{tr("Подключить профиль", "Add profile")}</div>

            <form className="offline-form" onSubmit={handleAddOffline}>
              <input
                type="text"
                placeholder={tr("Никнейм для офлайн-игры", "Offline username")}
                value={offlineName}
                onChange={(e) => setOfflineName(e.target.value)}
              />
              <button type="submit" className="btn">
                <UserPlus size={16} />
                {tr("Офлайн", "Offline")}
              </button>
            </form>

            <div className="divider" />

            <button
              className="btn primary full"
              disabled={msPending}
              onClick={handleStartMs}
            >
              <ShieldCheck size={18} />
              {msPending ? tr("Ожидание входа в окне Microsoft...", "Waiting for Microsoft sign-in...") : tr("Войти через Microsoft", "Sign in with Microsoft")}
            </button>
          </div>

          <div className="settings-section">
            <div className="group-title">{tr("Сохранённые аккаунты", "Saved accounts")}</div>
            {store.accounts.length === 0 ? (
              <p className="muted">{tr("Добавьте офлайн-никнейм или войдите через Microsoft", "Add an offline username or sign in with Microsoft")}</p>
            ) : (
              <div className="account-list">
                {store.accounts.map((acc) => {
                  const isActive = acc.id === store.activeId;
                  return (
                    <div
                      key={acc.id}
                      className={`account-item ${isActive ? "active" : ""}`}
                      onClick={() => api.selectAccount(acc.id).then(onStoreChange)}
                    >
                      <div className="account-info">
                        <div className="account-avatar">
                          {acc.username.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="account-name">{acc.username}</div>
                          <div className="muted small">
                            {acc.accountType === "microsoft"
                              ? "Microsoft"
                              : tr("Офлайн-профиль", "Offline profile")}
                          </div>
                        </div>
                      </div>

                      <div className="account-actions">
                        {isActive && <Check size={16} />}
                        <button
                          className="btn icon-btn danger"
                          title={tr("Удалить аккаунт", "Delete account")}
                          onClick={(e) => {
                            e.stopPropagation();
                            api.deleteAccount(acc.id).then(onStoreChange);
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="settings-section skin-panel">
          <div className="group-title">{tr("3D-просмотр скина", "3D Skin Preview")}</div>
          {!activeAccount ? (
            <p className="muted">{tr("Выберите аккаунт слева, чтобы увидеть персонажа", "Select an account on the left to preview")}</p>
          ) : (
            <div className="skin-editor">
              <div className="skin-preview">
                <SkinViewer3D
                  skinUrl={activeAccount.skinUrl}
                  slim={
                    activeAccount.accountType === "microsoft"
                      ? activeAccount.skinVariant?.toLowerCase() === "slim" ||
                        skinVariant === "slim"
                      : false
                  }
                  capeUrl={capes.find((c) => c.state === "ACTIVE")?.url ?? null}
                />
                <span className="skin-hint">{tr("Потяните мышкой, чтобы повернуть", "Drag to rotate")}</span>
              </div>

              {activeAccount.accountType === "offline" ? (
                <div className="skin-locked">
                  <div className="locked-title">
                    <Lock size={15} />
                    <span>{tr("Смена скина недоступна", "Skin change unavailable")}</span>
                  </div>
                  <p className="muted small">
                    {tr("На офлайн-аккаунтах используется стандартный скин Стива. Войдите через Microsoft, чтобы загружать свой скин.", "Offline accounts use the default Steve skin. Sign in with Microsoft to upload a custom skin.")}
                  </p>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label>{tr("Модель рук", "Arm model")}</label>
                    <div className="segmented full">
                      <button
                        type="button"
                        className={`seg-btn ${skinVariant === "classic" ? "active" : ""}`}
                        onClick={() => setSkinVariant("classic")}
                      >
                        Classic (Steve)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${skinVariant === "slim" ? "active" : ""}`}
                        onClick={() => setSkinVariant("slim")}
                      >
                        Slim (Alex)
                      </button>
                    </div>
                  </div>

                  <button className="btn primary" onClick={handleUploadSkin}>
                    <Upload size={16} />
                    {tr("Загрузить скин (.png)", "Upload skin (.png)")}
                  </button>

                  {capes.length > 0 && (
                    <div className="field" style={{ marginTop: 10 }}>
                      <label>{tr("Плащ", "Cape")}</label>
                      <div className="loader-chips">
                        <button
                          type="button"
                          disabled={capeBusy}
                          className={`loader-chip ${capes.every((c) => c.state !== "ACTIVE") ? "active" : ""}`}
                          onClick={async () => {
                            setCapeBusy(true);
                            try {
                              setCapes(await api.equipCape(activeAccount.id, null));
                              onNotify(tr("Плащ скрыт", "Cape hidden"));
                            } catch (e) {
                              onNotify(String(e), true);
                            } finally {
                              setCapeBusy(false);
                            }
                          }}
                        >
                          {tr("Без плаща", "No cape")}
                        </button>
                        {capes.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            disabled={capeBusy}
                            className={`loader-chip ${c.state === "ACTIVE" ? "active" : ""}`}
                            onClick={async () => {
                              setCapeBusy(true);
                              try {
                                setCapes(await api.equipCape(activeAccount.id, c.id));
                                onNotify(tr(`Плащ «${c.alias}» выбран`, `Cape "${c.alias}" equipped`));
                              } catch (e) {
                                onNotify(String(e), true);
                              } finally {
                                setCapeBusy(false);
                              }
                            }}
                          >
                            {c.alias}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {msPending &&
        createPortal(
          <div className="modal-backdrop">
            <div className="modal-card download-modal">
              <div className="modal-header">
                <h2>{tr("Вход в Microsoft", "Microsoft Sign-In")}</h2>
              </div>
              <div className="modal-body">
                <p>
                  {msStage
                    ? msStage
                    : tr("Открыто окно Microsoft. Дождитесь загрузки формы, войдите в аккаунт и подтвердите доступ - после этого профиль подключится автоматически.", "Microsoft window is open. Sign in and confirm access to connect your profile automatically.")}
                </p>
                {msStage !== "Получаем профиль Minecraft..." && msStage !== "Fetching Minecraft profile..." && (
                  <div className="modal-footer">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        api.msLiveCancel();
                        setMsPending(false);
                        setMsStage(null);
                      }}
                    >
                      {tr("Отмена", "Cancel")}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

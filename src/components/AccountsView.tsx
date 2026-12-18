import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { Check, Lock, ShieldCheck, Trash2, Upload, UserPlus } from "lucide-react";
import { api } from "../api";
import type { Account, AccountStore, MinecraftCape } from "../types";
import { SkinViewer3D } from "./SkinViewer3D";
import { useFileDrop } from "../utils/useDragDrop";

interface Props {
  store: AccountStore;
  onStoreChange: (next: AccountStore) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AccountsView({ store, onStoreChange, onNotify }: Props) {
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
        onNotify("Скин обновлён");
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
        onNotify("Аккаунт Microsoft подключён");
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
      onNotify("Профиль добавлен");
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
      onNotify("Скин успешно обновлён");
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  return (
    <div className="view-container">
      {isDraggingSkin && (
        <div className="drop-overlay">Отпустите .png файл, чтобы установить скин</div>
      )}
      <div className="view-header">
        <div>
          <h1>Аккаунты</h1>
          <p className="muted">
            Вход через Microsoft со сменой скина и быстрые офлайн-профили
          </p>
        </div>
      </div>

      <div className="accounts-layout">
        <div className="accounts-col">
          <div className="settings-section">
            <div className="group-title">Подключить профиль</div>

            <form className="offline-form" onSubmit={handleAddOffline}>
              <input
                type="text"
                placeholder="Никнейм для офлайн-игры"
                value={offlineName}
                onChange={(e) => setOfflineName(e.target.value)}
              />
              <button type="submit" className="btn">
                <UserPlus size={16} />
                Офлайн
              </button>
            </form>

            <div className="divider" />

            <button
              className="btn primary full"
              disabled={msPending}
              onClick={handleStartMs}
            >
              <ShieldCheck size={18} />
              {msPending ? "Ожидание входа в окне Microsoft..." : "Войти через Microsoft"}
            </button>
          </div>

          <div className="settings-section">
            <div className="group-title">Сохранённые аккаунты</div>
            {store.accounts.length === 0 ? (
              <p className="muted">Добавьте офлайн-никнейм или войдите через Microsoft</p>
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
                              : "Офлайн-профиль"}
                          </div>
                        </div>
                      </div>

                      <div className="account-actions">
                        {isActive && <Check size={16} />}
                        <button
                          className="btn icon-btn danger"
                          title="Удалить аккаунт"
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
          <div className="group-title">3D-просмотр скина</div>
          {!activeAccount ? (
            <p className="muted">Выберите аккаунт слева, чтобы увидеть персонажа</p>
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
                <span className="skin-hint">Потяните мышкой, чтобы повернуть</span>
              </div>

              {activeAccount.accountType === "offline" ? (
                <div className="skin-locked">
                  <div className="locked-title">
                    <Lock size={15} />
                    <span>Смена скина недоступна</span>
                  </div>
                  <p className="muted small">
                    На офлайн-аккаунтах используется стандартный скин Стива. Войдите через Microsoft, чтобы загружать свой скин.
                  </p>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label>Модель рук</label>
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
                    Загрузить скин (.png)
                  </button>

                  {capes.length > 0 && (
                    <div className="field" style={{ marginTop: 10 }}>
                      <label>Плащ</label>
                      <div className="loader-chips">
                        <button
                          type="button"
                          disabled={capeBusy}
                          className={`loader-chip ${capes.every((c) => c.state !== "ACTIVE") ? "active" : ""}`}
                          onClick={async () => {
                            setCapeBusy(true);
                            try {
                              setCapes(await api.equipCape(activeAccount.id, null));
                              onNotify("Плащ скрыт");
                            } catch (e) {
                              onNotify(String(e), true);
                            } finally {
                              setCapeBusy(false);
                            }
                          }}
                        >
                          Без плаща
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
                                onNotify(`Плащ «${c.alias}» выбран`);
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
                <h2>Вход в Microsoft</h2>
              </div>
              <div className="modal-body">
                <p>
                  {msStage
                    ? msStage
                    : "Открыто окно Microsoft. Дождитесь загрузки формы, войдите в аккаунт и подтвердите доступ - после этого профиль подключится автоматически."}
                </p>
                {msStage !== "Получаем профиль Minecraft..." && (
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
                      Отмена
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

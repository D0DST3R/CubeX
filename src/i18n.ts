import { createContext, useContext } from "react";

export type AppLang = "ru" | "en";

export function resolveAppLang(pref?: string | null): AppLang {
  if (pref === "ru" || pref === "en") return pref;
  const sys = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase();
  return sys.startsWith("ru") ? "ru" : "en";
}

export interface LangContextValue {
  lang: AppLang;
  tr: (ru: string, en: string) => string;
}

export const LangContext = createContext<LangContextValue>({
  lang: "en",
  tr: (_ru, en) => en,
});

export function useLang(): LangContextValue {
  return useContext(LangContext);
}

const DICT = {
  ru: {
    navInstances: "Сборки",
    navCatalog: "Дополнения",
    navServers: "Сервера",
    navSettings: "Настройки",
    navAccounts: "Аккаунты",
    selectAccount: "Выбрать аккаунт",
    noAccounts: "Аккаунтов пока нет",
    manageAccounts: "Управление аккаунтами",
    loadingConfig: "Загрузка конфигурации...",
    settingsTitle: "Настройки",
    settingsSub: "Глобальный профиль Java, язык лаунчера и options.txt по умолчанию",
    save: "Сохранить",
    savedOk: "Настройки сохранены",
    systemSection: "Система, память и Java",
    langLabel: "Язык лаунчера",
    langHint: "По умолчанию определяется по языку системы",
    langAuto: "Авто",
    langRu: "Русский",
    langEn: "English",
    updateAvailable: "Доступна новая версия CubeX",
    installUpdate: "Скачать и установить",
    downloadingUpdate: "Загрузка обновления...",
    later: "Позже",
  },
  en: {
    navInstances: "Instances",
    navCatalog: "Discover",
    navServers: "Servers",
    navSettings: "Settings",
    navAccounts: "Accounts",
    selectAccount: "Select account",
    noAccounts: "No accounts yet",
    manageAccounts: "Manage accounts",
    loadingConfig: "Loading configuration...",
    settingsTitle: "Settings",
    settingsSub: "Global Java profile, launcher language, and default options.txt",
    save: "Save",
    savedOk: "Settings saved",
    systemSection: "System, memory, and Java",
    langLabel: "Launcher language",
    langHint: "Uses system language by default",
    langAuto: "Auto",
    langRu: "Русский",
    langEn: "English",
    updateAvailable: "New CubeX version available",
    installUpdate: "Download and install",
    downloadingUpdate: "Downloading update...",
    later: "Later",
  },
} as const;

export type I18nDict = (typeof DICT)[AppLang];

export function getDict(pref?: string | null): I18nDict {
  return DICT[resolveAppLang(pref)];
}

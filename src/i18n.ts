export type AppLang = "ru" | "en";

export function resolveAppLang(pref?: string | null): AppLang {
  if (pref === "ru" || pref === "en") return pref;
  const sys = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase();
  return sys.startsWith("ru") ? "ru" : "en";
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
    updatesSection: "Обновления CubeX",
    currentVersion: "Текущая версия",
    checkUpdates: "Проверить обновления",
    checkingUpdates: "Проверка...",
    upToDate: "Установлена актуальная версия",
    updateAvailable: "Доступна новая версия",
    installUpdate: "Скачать и установить",
    downloadingUpdate: "Загрузка обновления...",
    openRelease: "Открыть на GitHub",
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
    updatesSection: "CubeX Updates",
    currentVersion: "Current version",
    checkUpdates: "Check for updates",
    checkingUpdates: "Checking...",
    upToDate: "You are on the latest version",
    updateAvailable: "New version available",
    installUpdate: "Download and install",
    downloadingUpdate: "Downloading update...",
    openRelease: "Open on GitHub",
  },
} as const;

export type I18nDict = (typeof DICT)[AppLang];

export function getDict(pref?: string | null): I18nDict {
  return DICT[resolveAppLang(pref)];
}

export function analyzeCrashLog(logText: string, lang: "ru" | "en" = "ru"): string | null {
  if (!logText) return null;
  const en = lang === "en";
  if (
    logText.includes("Unsupported class file major version") ||
    logText.includes("AppClassLoader cannot be cast to class java.net.URLClassLoader")
  ) {
    return en
      ? "Incompatible Java version. Older Minecraft versions (1.16.5 and below) require Java 8, 1.18-1.20.4 require Java 17, and 1.20.5+ require Java 21."
      : "Несовместимая версия Java. Для старых версий Minecraft (1.16.5 и ниже) нужна Java 8, для 1.18-1.20.4 нужна Java 17, для 1.20.5+ нужна Java 21.";
  }
  if (logText.includes("java.lang.OutOfMemoryError")) {
    return en
      ? "Out of memory (RAM). Increase the memory limit in the instance or server settings."
      : "Недостаточно оперативной памяти (ОЗУ). Увеличьте лимит памяти в настройках сборки или сервера.";
  }
  if (
    logText.includes("Missing or unsupported mandatory dependencies") ||
    logText.includes("ModResolutionException") ||
    logText.includes("Could not find required mod")
  ) {
    return en
      ? "A required library mod is missing. Check the dependency list or reinstall the mod from the catalog."
      : "Не хватает обязательной библиотеки для одного из модов. Проверьте список зависимостей или переустановите мод через каталог.";
  }
  if (
    logText.includes("MixinTransformerError") ||
    logText.includes("MixinApplyError")
  ) {
    return en
      ? "Mod conflict (Mixin error). One of the installed mods is incompatible with another mod or the current loader version."
      : "Конфликт модов (ошибка Mixin). Один из установленных модов несовместим с другим или с текущей версией загрузчика.";
  }
  if (
    logText.includes("Address already in use") ||
    logText.includes("FAILED TO BIND TO PORT")
  ) {
    return en
      ? "The port is already in use by another program or running server. Change the port in server.properties."
      : "Порт уже занят другой программой или запущенным сервером. Измените порт в server.properties.";
  }
  return null;
}

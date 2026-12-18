export function analyzeCrashLog(logText: string): string | null {
  if (!logText) return null;
  if (
    logText.includes("Unsupported class file major version") ||
    logText.includes("AppClassLoader cannot be cast to class java.net.URLClassLoader")
  ) {
    return "Несовместимая версия Java. Для старых версий Minecraft (1.16.5 и ниже) нужна Java 8, для 1.18–1.20.4 нужна Java 17, для 1.20.5+ нужна Java 21.";
  }
  if (logText.includes("java.lang.OutOfMemoryError")) {
    return "Недостаточно оперативной памяти (ОЗУ). Увеличьте лимит памяти в настройках сборки или сервера.";
  }
  if (
    logText.includes("Missing or unsupported mandatory dependencies") ||
    logText.includes("ModResolutionException") ||
    logText.includes("Could not find required mod")
  ) {
    return "Не хватает обязательной библиотеки для одного из модов. Проверьте список зависимостей или переустановите мод через каталог.";
  }
  if (
    logText.includes("MixinTransformerError") ||
    logText.includes("MixinApplyError")
  ) {
    return "Конфликт модов (ошибка Mixin). Один из установленных модов несовместим с другим или с текущей версией загрузчика.";
  }
  if (
    logText.includes("Address already in use") ||
    logText.includes("FAILED TO BIND TO PORT")
  ) {
    return "Порт уже занят другой программой или запущенным сервером. Измените порт в server.properties.";
  }
  return null;
}

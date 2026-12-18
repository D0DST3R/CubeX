export interface ServerCommandHint {
  cmd: string;
  syntax: string;
  desc: string;
  subArgs?: string[];
  suggestPlayers?: boolean;
}

export const SERVER_COMMANDS: ServerCommandHint[] = [
  { cmd: "op", syntax: "op <игрок>", desc: "Выдать права оператора", suggestPlayers: true },
  { cmd: "deop", syntax: "deop <игрок>", desc: "Забрать права оператора", suggestPlayers: true },
  { cmd: "kick", syntax: "kick <игрок> [причина]", desc: "Отключить игрока от сервера", suggestPlayers: true },
  { cmd: "ban", syntax: "ban <игрок> [причина]", desc: "Заблокировать игрока по нику", suggestPlayers: true },
  { cmd: "ban-ip", syntax: "ban-ip <адрес|игрок>", desc: "Заблокировать IP-адрес", suggestPlayers: true },
  { cmd: "pardon", syntax: "pardon <игрок>", desc: "Разблокировать игрока" },
  { cmd: "pardon-ip", syntax: "pardon-ip <адрес>", desc: "Разблокировать IP-адрес" },
  { cmd: "whitelist", syntax: "whitelist <add|remove|list|on|off|reload>", desc: "Управление белым списком", subArgs: ["add", "remove", "list", "on", "off", "reload"], suggestPlayers: true },
  { cmd: "gamemode", syntax: "gamemode <режим> [игрок]", desc: "Сменить игровой режим", subArgs: ["survival", "creative", "adventure", "spectator"], suggestPlayers: true },
  { cmd: "tp", syntax: "tp <цель> <куда|x y z>", desc: "Телепортировать игрока", suggestPlayers: true },
  { cmd: "give", syntax: "give <игрок> <предмет> [кол-во]", desc: "Выдать предмет игроку", suggestPlayers: true },
  { cmd: "clear", syntax: "clear [игрок] [предмет]", desc: "Очистить инвентарь", suggestPlayers: true },
  { cmd: "effect", syntax: "effect <give|clear> <игрок> ...", desc: "Выдать или снять эффект", subArgs: ["give", "clear"], suggestPlayers: true },
  { cmd: "xp", syntax: "xp <add|set|query> <игрок> <кол-во>", desc: "Управление опытом игрока", subArgs: ["add", "set", "query"], suggestPlayers: true },
  { cmd: "kill", syntax: "kill [цель]", desc: "Убить сущность или игрока", suggestPlayers: true },
  { cmd: "time", syntax: "time <set|add|query> <day|night|noon|0>", desc: "Управление временем суток", subArgs: ["set day", "set night", "set noon", "set midnight", "query daytime"] },
  { cmd: "weather", syntax: "weather <clear|rain|thunder>", desc: "Изменить погоду", subArgs: ["clear", "rain", "thunder"] },
  { cmd: "difficulty", syntax: "difficulty <peaceful|easy|normal|hard>", desc: "Изменить сложность мира", subArgs: ["peaceful", "easy", "normal", "hard"] },
  { cmd: "gamerule", syntax: "gamerule <правило> [значение]", desc: "Настроить правило мира", subArgs: ["keepInventory", "doDaylightCycle", "doWeatherCycle", "mobGriefing", "pvp", "showCoordinates"] },
  { cmd: "say", syntax: "say <сообщение>", desc: "Отправить сообщение всем игрокам" },
  { cmd: "tell", syntax: "tell <игрок> <сообщение>", desc: "Личное сообщение игроку", suggestPlayers: true },
  { cmd: "list", syntax: "list", desc: "Показать список игроков онлайн" },
  { cmd: "save-all", syntax: "save-all", desc: "Принудительно сохранить мир на диск" },
  { cmd: "save-off", syntax: "save-off", desc: "Отключить автосохранение мира" },
  { cmd: "save-on", syntax: "save-on", desc: "Включить автосохранение мира" },
  { cmd: "stop", syntax: "stop", desc: "Корректно остановить сервер" },
  { cmd: "seed", syntax: "seed", desc: "Показать сид текущего мира" },
  { cmd: "setworldspawn", syntax: "setworldspawn [x y z]", desc: "Установить точку спавна мира" },
  { cmd: "spawnpoint", syntax: "spawnpoint [игрок] [x y z]", desc: "Установить точку возрождения игрока", suggestPlayers: true },
  { cmd: "worldborder", syntax: "worldborder <set|add|center|get> ...", desc: "Управление границей мира", subArgs: ["set", "add", "center", "get"] },
  { cmd: "datapack", syntax: "datapack <list|enable|disable>", desc: "Управление датапаками", subArgs: ["list", "enable", "disable"] },
  { cmd: "locate", syntax: "locate <structure|biome|poi> <id>", desc: "Найти ближайшую структуру или биом", subArgs: ["structure", "biome", "poi"] },
  { cmd: "summon", syntax: "summon <сущность> [x y z]", desc: "Призвать сущность" },
  { cmd: "title", syntax: "title <игрок> <title|subtitle|actionbar> <json>", desc: "Показать заголовок на экране", suggestPlayers: true },
  { cmd: "tps", syntax: "tps", desc: "Показать TPS сервера (Paper/Purpur)" },
  { cmd: "plugins", syntax: "plugins", desc: "Список установленных плагинов" },
  { cmd: "reload", syntax: "reload confirm", desc: "Перезагрузить датапаки/конфиг" },
];

export function getCommandSuggestions(
  input: string,
  onlinePlayers: string[]
): { insertText: string; label: string; desc: string }[] {
  const raw = input.replace(/^\//, "");
  if (!raw.trim()) return [];
  const parts = raw.split(/\s+/);
  const first = parts[0].toLowerCase();

  if (parts.length === 1 && !raw.endsWith(" ")) {
    return SERVER_COMMANDS.filter((c) => c.cmd.startsWith(first))
      .slice(0, 7)
      .map((c) => ({
        insertText: `${c.cmd} `,
        label: c.syntax,
        desc: c.desc,
      }));
  }

  const matched = SERVER_COMMANDS.find((c) => c.cmd === first);
  if (!matched) return [];

  const lastToken = raw.endsWith(" ") ? "" : (parts[parts.length - 1] ?? "").toLowerCase();
  const prefixBeforeLast = raw.endsWith(" ")
    ? raw
    : raw.slice(0, raw.length - lastToken.length);

  const out: { insertText: string; label: string; desc: string }[] = [];

  if (matched.subArgs && parts.length <= 2) {
    for (const sub of matched.subArgs) {
      if (sub.toLowerCase().startsWith(lastToken)) {
        out.push({
          insertText: `${prefixBeforeLast}${sub} `,
          label: `${matched.cmd} ${sub}`,
          desc: matched.desc,
        });
      }
    }
  }

  if (matched.suggestPlayers) {
    for (const p of onlinePlayers) {
      if (p.toLowerCase().startsWith(lastToken)) {
        out.push({
          insertText: `${prefixBeforeLast}${p} `,
          label: p,
          desc: "Игрок онлайн",
        });
      }
    }
  }

  return out.slice(0, 7);
}

export interface ServerCommandHint {
  cmd: string;
  syntax: string;
  syntaxEn?: string;
  desc: string;
  descEn: string;
  subArgs?: string[];
  suggestPlayers?: boolean;
}

export const SERVER_COMMANDS: ServerCommandHint[] = [
  { cmd: "op", syntax: "op <игрок>", syntaxEn: "op <player>", desc: "Выдать права оператора", descEn: "Grant operator privileges", suggestPlayers: true },
  { cmd: "deop", syntax: "deop <игрок>", syntaxEn: "deop <player>", desc: "Забрать права оператора", descEn: "Revoke operator privileges", suggestPlayers: true },
  { cmd: "kick", syntax: "kick <игрок> [причина]", syntaxEn: "kick <player> [reason]", desc: "Отключить игрока от сервера", descEn: "Disconnect player from server", suggestPlayers: true },
  { cmd: "ban", syntax: "ban <игрок> [причина]", syntaxEn: "ban <player> [reason]", desc: "Заблокировать игрока по нику", descEn: "Ban player by username", suggestPlayers: true },
  { cmd: "ban-ip", syntax: "ban-ip <адрес|игрок>", syntaxEn: "ban-ip <address|player>", desc: "Заблокировать IP-адрес", descEn: "Ban an IP address", suggestPlayers: true },
  { cmd: "pardon", syntax: "pardon <игрок>", syntaxEn: "pardon <player>", desc: "Разблокировать игрока", descEn: "Unban a player" },
  { cmd: "pardon-ip", syntax: "pardon-ip <адрес>", syntaxEn: "pardon-ip <address>", desc: "Разблокировать IP-адрес", descEn: "Unban an IP address" },
  { cmd: "whitelist", syntax: "whitelist <add|remove|list|on|off|reload>", desc: "Управление белым списком", descEn: "Manage server whitelist", subArgs: ["add", "remove", "list", "on", "off", "reload"], suggestPlayers: true },
  { cmd: "gamemode", syntax: "gamemode <режим> [игрок]", syntaxEn: "gamemode <mode> [player]", desc: "Сменить игровой режим", descEn: "Change game mode", subArgs: ["survival", "creative", "adventure", "spectator"], suggestPlayers: true },
  { cmd: "tp", syntax: "tp <цель> <куда|x y z>", syntaxEn: "tp <target> <dest|x y z>", desc: "Телепортировать игрока", descEn: "Teleport a player", suggestPlayers: true },
  { cmd: "give", syntax: "give <игрок> <предмет> [кол-во]", syntaxEn: "give <player> <item> [count]", desc: "Выдать предмет игроку", descEn: "Give an item to a player", suggestPlayers: true },
  { cmd: "clear", syntax: "clear [игрок] [предмет]", syntaxEn: "clear [player] [item]", desc: "Очистить инвентарь", descEn: "Clear player inventory", suggestPlayers: true },
  { cmd: "effect", syntax: "effect <give|clear> <игрок> ...", syntaxEn: "effect <give|clear> <player> ...", desc: "Выдать или снять эффект", descEn: "Add or clear status effects", subArgs: ["give", "clear"], suggestPlayers: true },
  { cmd: "xp", syntax: "xp <add|set|query> <игрок> <кол-во>", syntaxEn: "xp <add|set|query> <player> <amount>", desc: "Управление опытом игрока", descEn: "Manage player experience", subArgs: ["add", "set", "query"], suggestPlayers: true },
  { cmd: "kill", syntax: "kill [цель]", syntaxEn: "kill [target]", desc: "Убить сущность или игрока", descEn: "Kill an entity or player", suggestPlayers: true },
  { cmd: "time", syntax: "time <set|add|query> <day|night|noon|0>", desc: "Управление временем суток", descEn: "Control world time", subArgs: ["set day", "set night", "set noon", "set midnight", "query daytime"] },
  { cmd: "weather", syntax: "weather <clear|rain|thunder>", desc: "Изменить погоду", descEn: "Change weather", subArgs: ["clear", "rain", "thunder"] },
  { cmd: "difficulty", syntax: "difficulty <peaceful|easy|normal|hard>", desc: "Изменить сложность мира", descEn: "Set world difficulty", subArgs: ["peaceful", "easy", "normal", "hard"] },
  { cmd: "gamerule", syntax: "gamerule <правило> [значение]", syntaxEn: "gamerule <rule> [value]", desc: "Настроить правило мира", descEn: "Configure a game rule", subArgs: ["keepInventory", "doDaylightCycle", "doWeatherCycle", "mobGriefing", "pvp", "showCoordinates"] },
  { cmd: "say", syntax: "say <сообщение>", syntaxEn: "say <message>", desc: "Отправить сообщение всем игрокам", descEn: "Broadcast a message to all players" },
  { cmd: "tell", syntax: "tell <игрок> <сообщение>", syntaxEn: "tell <player> <message>", desc: "Личное сообщение игроку", descEn: "Send a private message", suggestPlayers: true },
  { cmd: "list", syntax: "list", desc: "Показать список игроков онлайн", descEn: "List online players" },
  { cmd: "save-all", syntax: "save-all", desc: "Принудительно сохранить мир на диск", descEn: "Force save the world to disk" },
  { cmd: "save-off", syntax: "save-off", desc: "Отключить автосохранение мира", descEn: "Disable automatic world saving" },
  { cmd: "save-on", syntax: "save-on", desc: "Включить автосохранение мира", descEn: "Enable automatic world saving" },
  { cmd: "stop", syntax: "stop", desc: "Корректно остановить сервер", descEn: "Gracefully stop the server" },
  { cmd: "seed", syntax: "seed", desc: "Показать сид текущего мира", descEn: "Show the current world seed" },
  { cmd: "setworldspawn", syntax: "setworldspawn [x y z]", desc: "Установить точку спавна мира", descEn: "Set the world spawn point" },
  { cmd: "spawnpoint", syntax: "spawnpoint [игрок] [x y z]", syntaxEn: "spawnpoint [player] [x y z]", desc: "Установить точку возрождения игрока", descEn: "Set a player's spawn point", suggestPlayers: true },
  { cmd: "worldborder", syntax: "worldborder <set|add|center|get> ...", desc: "Управление границей мира", descEn: "Manage the world border", subArgs: ["set", "add", "center", "get"] },
  { cmd: "datapack", syntax: "datapack <list|enable|disable>", desc: "Управление датапаками", descEn: "Manage data packs", subArgs: ["list", "enable", "disable"] },
  { cmd: "locate", syntax: "locate <structure|biome|poi> <id>", desc: "Найти ближайшую структуру или биом", descEn: "Locate nearest structure or biome", subArgs: ["structure", "biome", "poi"] },
  { cmd: "summon", syntax: "summon <сущность> [x y z]", syntaxEn: "summon <entity> [x y z]", desc: "Призвать сущность", descEn: "Summon an entity" },
  { cmd: "title", syntax: "title <игрок> <title|subtitle|actionbar> <json>", syntaxEn: "title <player> <title|subtitle|actionbar> <json>", desc: "Показать заголовок на экране", descEn: "Display a screen title", suggestPlayers: true },
  { cmd: "tps", syntax: "tps", desc: "Показать TPS сервера (Paper/Purpur)", descEn: "Show server TPS (Paper/Purpur)" },
  { cmd: "plugins", syntax: "plugins", desc: "Список установленных плагинов", descEn: "List installed plugins" },
  { cmd: "reload", syntax: "reload confirm", desc: "Перезагрузить датапаки/конфиг", descEn: "Reload data packs and config" },
];

export function getCommandSuggestions(
  input: string,
  onlinePlayers: string[],
  lang: "ru" | "en" = "ru"
): { insertText: string; label: string; desc: string }[] {
  const raw = input.replace(/^\//, "");
  if (!raw.trim()) return [];
  const parts = raw.split(/\s+/);
  const first = parts[0].toLowerCase();
  const en = lang === "en";

  if (parts.length === 1 && !raw.endsWith(" ")) {
    return SERVER_COMMANDS.filter((c) => c.cmd.startsWith(first))
      .slice(0, 7)
      .map((c) => ({
        insertText: `${c.cmd} `,
        label: en && c.syntaxEn ? c.syntaxEn : c.syntax,
        desc: en ? c.descEn : c.desc,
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
          desc: en ? matched.descEn : matched.desc,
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
          desc: en ? "Online player" : "Игрок онлайн",
        });
      }
    }
  }

  return out.slice(0, 7);
}

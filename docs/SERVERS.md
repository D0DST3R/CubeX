# Local Servers Guide

CubeX includes a built-in local server manager with a hosting-style control panel. You can run Minecraft servers locally without Docker or external hosting panels.

## 1. Creating a Server

1. Open the **Servers** tab in the top navigation bar and click **Create Server**.
2. Choose a **Name**, **Minecraft version**, and **Server Core**:
   - **Vanilla**: Official Mojang server (including legacy versions via BetaCraft fallback).
   - **Paper** / **Purpur**: High-performance plugin servers (Bukkit/Spigot/Paper plugins).
   - **Fabric** / **Forge** / **NeoForge**: Modded servers.
3. Choose a **Card background** (random preset, selected preset, or your own uploaded image) and optionally a custom folder on any disk.
4. Configure **Resource Allocation**:
   - **RAM (GB)**: Maximum memory limit for the server. When the server starts, CubeX reserves the configured RAM on the host so other apps do not cause an out-of-memory crash, while Minecraft itself uses only the memory it actually needs (`-Xms1K` up to `-Xmx`). If your PC does not have enough free RAM, the server will refuse to start.
   - **CPU Threads**: Limits how many processor threads/cores the server process can use.
   - **Disk Quota (GB)**: Checks available space on the selected drive and reserves the allocated disk space for the server.
5. **Accept Minecraft EULA**: Toggle the EULA switch on. The **Create Server** button remains disabled until you accept the EULA.

## 2. Server Control Panel

Click **Panel** on any server card to open its management view.

### Status & Power Controls
At the top of the panel (and on the server card), click the status dropdown to:
- **Start**: Launches the server inside a native Windows Job Object container (when stopped).
- **Restart**: Gracefully stops and starts the server.
- **Stop**: Sends `stop` to the server console for a clean world save.
- **Kill**: Forcefully terminates the process if it hangs.

### Console Tab
- **Live colored output**: ANSI colors are rendered properly, with player chat in white, warnings in yellow, errors in red, and console info in green.
- **Command input with autocomplete**: Start typing a command (e.g. `/gamemode`, `/tp`, `/give`, `/whitelist`) to see command suggestions and press Tab or click to insert.
- **Online Players**: Lists currently connected players with quick **Kick** (yellow) and **Ban** (red) buttons.

### Monitoring Tab
- Real-time graphs for **CPU usage**, **RAM usage**, and **Disk usage**, plus server uptime.
- Under **Resources & JVM**, you can update allocated RAM, CPU threads, disk quota, or switch between JVM argument presets:
  - **Standard (G1GC)**: Balanced defaults (`-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200`).
  - **Aikar's Flags (Paper/Purpur)**: Recommended tuning for Paper/Purpur servers.
  - **Minimal**: `-XX:+UseG1GC` only.
  - Or enter custom JVM flags.
- You can also switch the **Server Core** (e.g. upgrade Paper build or change core) without recreating the server from scratch.

### Plugins / Mods Tab
Depending on the selected core:
- **Paper / Purpur** shows **Plugins** (`.jar` files in `plugins/`).
- **Fabric / Forge / NeoForge** shows **Mods** (`.jar` files in `mods/`).
- You can search and install directly from **Modrinth** or **CurseForge**, upload local `.jar` files, or delete installed ones.

### Properties Tab (`server.properties`)
Visual editor for `server.properties` settings (MOTD, max players, gamemode, difficulty, PvP, online-mode, view distance, simulation distance, RCON, whitelist, level seed, and more) with a **Save** button.

### Files Tab
Built-in file manager for the server directory:
- Browse folders, view/edit text configs (`.yml`, `.toml`, `.json`, `.properties`, `.txt`), create folders, upload files, or delete files.

### Backups & Automation Tab
- Create manual compressed backups of the server world/files and restore them at any time.
- Configure **Auto-restart** on crash or scheduled restarts.

### Network & Firewall Tab
See the dedicated [Firewall & Network Guide](FIREWALL.md).

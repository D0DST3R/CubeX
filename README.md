# CubeX Minecraft Launcher

> By players, for players.

[![Latest Release](https://img.shields.io/github/v/release/D0DST3R/CubeX?label=release&color=ef4444)](https://github.com/D0DST3R/CubeX/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/D0DST3R/CubeX/total?color=22c55e)](https://github.com/D0DST3R/CubeX/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-0078d4.svg)](https://github.com/D0DST3R/CubeX/releases/latest)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Rust%20%2B%20Tauri%20%2B%20React-orange.svg)](https://tauri.app/)

**CubeX** is a fast, lightweight, open-source **Minecraft launcher** and **local Minecraft server manager** for Windows, Linux, and macOS, built with Rust, Tauri, and React. It combines isolated modpack instances, one-click Modrinth and CurseForge downloads, automatic Java management, Microsoft and offline accounts, and a hosting-style local server control panel with a built-in firewall. No ads, no Docker required.

## Download

Grab the latest release for your OS from the [GitHub Releases](https://github.com/D0DST3R/CubeX/releases/latest) page:

- **Windows (NSIS, recommended)**: `CubeX_0.4.2_x64-setup.exe`
- **Windows (MSI)**: `CubeX_0.4.2_x64_en-US.msi`
- **Windows (Winget)**:
  ```powershell
  winget install D0DST3R.CubeX
  ```
- **Linux**: `.AppImage` / `.deb`
- **Linux one-line install**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/D0DST3R/CubeX/main/install.sh | bash
  ```
- **macOS**: `.dmg` (universal)

CubeX automatically checks GitHub Releases for new versions on startup.

## Why CubeX?

- **Built with Rust & Tauri**: Fast startup, low memory overhead, and a tiny ~6 MB installer.
- **Cross-Platform**: Runs natively on Windows, Linux, and macOS.
- **No Ads or Bloat**: Clean dark interface focused on playing and managing your worlds.
- **Hosting-Style Local Servers**: Spin up Vanilla, Paper, Purpur, Folia, Leaf, Fabric, Quilt, Forge, NeoForge, Arclight, or CatServer servers directly inside the launcher without renting a host or installing Docker.
- **Automatic Everything**: Automatically detects installed Java runtimes, downloads the right Eclipse Temurin JRE when needed, filters compatible Minecraft versions for every loader and server core, resolves mod dependencies, and recovers missing legacy Forge server libraries over HTTPS.
- **Open Source (MIT)**: Transparent source code with no hidden telemetry or private keys.

## Screenshots

| Instances | Discover (Modrinth & CurseForge) |
| --- | --- |
| ![CubeX Minecraft Launcher Instances](docs/screenshots/instances.png) | ![CubeX Discover Modrinth and CurseForge](docs/screenshots/discover.png) |

| Local Servers | Server Console & Autocomplete |
| --- | --- |
| ![CubeX Local Minecraft Servers](docs/screenshots/servers.jpg) | ![CubeX Server Console with Autocomplete](docs/screenshots/server-console.jpg) |

| Server Monitoring | Visual `options.txt` Settings |
| --- | --- |
| ![CubeX Server Resource Monitoring](docs/screenshots/server-monitoring.png) | ![CubeX Minecraft options.txt Settings](docs/screenshots/settings.jpg) |

| Accounts & 3D Skin Preview |
| --- |
| ![CubeX Microsoft and Offline Accounts with 3D Skin Viewer](docs/screenshots/accounts.png) |

## Features

### Instances & Modpacks
- Create completely isolated Minecraft profiles with separate folders (`mods/`, `resourcepacks/`, `shaderpacks/`, `saves/`, `config/`, `options.txt`).
- Support for **Vanilla**, **Fabric**, **Quilt**, **Forge**, and **NeoForge** with automatic Minecraft version filtering and recommended loader version selection.
- Choose a global **`options.txt`** preset once (language, graphics, render distance, FOV, audio, controls) and apply it automatically, or override settings per instance.
- Parallel 8-thread downloads with live logs and instant **Cancel Download** cleanup.
- Custom card backgrounds (built-in presets, user-uploaded PNG/JPG/WebP converted to WebP, and delete support for custom covers). Modpacks installed from the catalog keep their cover image automatically.
- **World Backups** (`.zip`), **Instance Snapshots & 1-Click Rollback** (auto-saved before updating mods), **Screenshots** gallery, **Playtime Tracking**, **Clone**, **Verify & Repair Files**, and **`.mrpack` / CurseForge `.zip` Import & Export**.
- **Live Game Logs & Crash Log Analyzer**: Inspect real-time stdout/stderr logs and get automatic crash cause hints when Minecraft exits with an error.

### Discover Catalog (Modrinth & CurseForge)
- Browse and install **Mods**, **Resource Packs**, **Shaders**, and **Modpacks** from both **Modrinth** and **CurseForge** with infinite scroll, fast search, and cancellable downloads.
- Automatic dependency resolution and drag-and-drop local `.jar` / `.zip` installation.

### Local Minecraft Servers
- Create and manage local servers with **Vanilla** (including legacy versions via BetaCraft fallback), **Paper**, **Purpur**, **Folia**, **Leaf**, **Fabric** (official Fabric Installer), **Quilt**, **Forge** (with HTTPS library recovery for legacy versions like 1.16.5), **NeoForge**, **Arclight**, and **CatServer**.
- Automatic Minecraft version filtering based on the selected server core and one-click **Create client instance** from any server.
- Mandatory EULA toggle before creating a server and automatic port conflict detection.
- **Native Process Container**: Limits CPU threads and reserves allocated RAM on the host (Windows Job Object, Unix `taskset` and signals on Linux/macOS) while letting Minecraft use only what it needs.
- **Live Console**: ANSI color support (chat in white, info in green, warnings in yellow, errors in red), command autocomplete, and quick **Kick** / **Ban** buttons for online players.
- **Monitoring & Lag Inspector**: Real-time CPU, RAM, and disk usage graphs, uptime counter, and a world lag inspector scanning heavy `.mca` regions and TPS/overload warnings with `/tp` coordinates.
- **Resources & JVM Presets**: Edit RAM, CPU threads, disk quota, and switch between Standard (G1GC), Aikar's Flags (Paper/Purpur), Minimal, or custom JVM arguments.
- **Plugins & Mods Manager**: Automatically switches between Plugins (Paper/Purpur) and Mods (Fabric/Forge/NeoForge) with Modrinth and CurseForge search.
- **Visual `server.properties` Editor & Built-in File Manager**: Edit configs, browse folders, create/delete files, and hide internal reserve files automatically.
- **Backups & Auto-Restart**: Manual compressed backups, crash auto-restart, and scheduled restarts.
- **Built-in Launcher Firewall**: Per-server TCP/UDP port rules, IP allow/block rules, default policy toggle, live connection counters, and real LAN IPv4 detection.

### Accounts & Skins
- **Microsoft Accounts** (OAuth via Xbox Live and Minecraft Services) and **Offline Accounts**.
- Interactive **3D Skin & Cape Viewer** with skin upload and cape switching for licensed accounts.
- Quick account switcher directly in the top bar.

### Desktop Integration & Languages
- **Discord Rich Presence** showing current launcher state and active Minecraft instances.
- **System Tray** controls (minimize to tray, restore, exit).
- **Russian and English** UI with automatic system language detection.
- Built-in **GitHub Releases** update check on startup.

## Quick Start

1. Download and run the installer for your OS (`CubeX_0.4.2_x64-setup.exe`, `.AppImage`/`.deb`, or `.dmg`) from [Releases](https://github.com/D0DST3R/CubeX/releases/latest).
2. Sign in with your **Microsoft account** or add an **Offline account** in the **Accounts** tab.
3. Configure your default RAM and `options.txt` settings once in **Settings**.
4. Open **Instances -> Create Instance** (or grab a ready modpack from **Discover -> Modpacks**) and press **Play**.
5. Want to host a server for friends? Open **Servers -> Create Server** and read the [Local Servers Guide](docs/SERVERS.md).

## Documentation

- [Instances & Modpacks Guide](docs/INSTANCES.md) - Creating profiles, loaders, `options.txt`, world backups, crash analyzer, and `.mrpack` / CurseForge `.zip` import.
- [Local Servers Guide](docs/SERVERS.md) - Creating servers, RAM/CPU/disk limits, JVM presets, live console, monitoring, plugins/mods, `server.properties`, and file manager.
- [Built-in Firewall & Network Guide](docs/FIREWALL.md) - Launcher-level firewall, port rules, IP allow/block rules, LAN address, and playing with friends.
- [Accounts & Skins Guide](docs/ACCOUNTS.md) - Microsoft and offline accounts, 3D skin/cape viewer, and quick switching.

## System Requirements

- **OS**: Windows 10/11 (64-bit), Linux (64-bit), or macOS
- **RAM**: 4 GB minimum (8 GB+ recommended for modded Minecraft or local servers)
- **Java**: Not required beforehand. CubeX detects installed Java runtimes and downloads Eclipse Temurin JRE automatically.

## Development

### Prerequisites
- [Node.js](https://nodejs.org/) (18+)
- [Rust](https://www.rust-lang.org/) toolchain (MSVC)
- [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) (WebView2 on Windows)

### Run locally

```bash
git clone https://github.com/D0DST3R/CubeX.git
cd CubeX
npm install
npm run tauri dev
```

### Build release installer

```bash
npm run tauri build
```

## FAQ

**Is CubeX free and safe?**
Yes. CubeX is free, open source under the MIT License, has no ads, and stores your tokens only locally on your PC.

**Do I need to install Java manually?**
No. CubeX detects existing Java installations and automatically downloads the exact Java version required by each Minecraft release (Java 8, 17, or 21).

**Does the built-in server firewall replace router port forwarding?**
No. The CubeX firewall filters connections inside the launcher on the configured ports. To let friends connect over the public internet, use router port forwarding or a virtual LAN tool such as Radmin VPN, ZeroTier, or Tailscale. See the [Firewall & Network Guide](docs/FIREWALL.md).

## Майнкрафт лаунчер CubeX (Русский)

**CubeX** - это бесплатный open-source **майнкрафт лаунчер** и менеджер локальных серверов Minecraft для Windows, Linux и macOS, написанный на Rust, Tauri и React.

- **Сборки и модпаки**: поддержка Vanilla, Fabric, Quilt, Forge и NeoForge, автоматический фильтр версий Minecraft под загрузчик, глобальные настройки `options.txt`, свои обложки карточек, бэкапы миров, учёт времени игры, проверка файлов, анализатор крашей и импорт/экспорт `.mrpack` и CurseForge `.zip`.
- **Каталог Modrinth и CurseForge**: установка модов, ресурспаков, шейдеров и готовых сборок (включая модпаки CurseForge) с автоматической загрузкой зависимостей и отменой скачивания.
- **Локальные сервера без Docker**: создание и управление серверами Vanilla, Paper, Purpur, Folia, Leaf, Fabric, Quilt, Forge, NeoForge, Arclight и CatServer с живой цветной консолью, подсказками команд, графиками CPU/RAM/диска, редактором `server.properties`, файловым менеджером, бэкапами, автоперезапуском, кнопкой создания клиентской сборки из сервера и встроенным файерволом.
- **Аккаунты и скины**: вход через Microsoft и офлайн-профили, 3D-просмотр скина и плащей.
- **Автоустановка Java, Discord Rich Presence, трей и автообновления**: всё работает из коробки на русском и английском языках.

Скачать последнюю версию можно в разделе [GitHub Releases](https://github.com/D0DST3R/CubeX/releases/latest).

## Support

If you enjoy CubeX, you can support development on [DonationAlerts](https://www.donationalerts.com/r/d0dst3r).

## License

MIT License. See [LICENSE](LICENSE).

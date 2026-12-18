# CubeX

> By players, for players.

A fast, lightweight Minecraft launcher and local server manager built with Rust, Tauri, and React.

## Screenshots

| Instances | Discover (Modrinth & CurseForge) |
| --- | --- |
| ![Instances](docs/screenshots/instances.png) | ![Discover](docs/screenshots/discover.png) |

| Local Servers | Server Console & Autocomplete |
| --- | --- |
| ![Servers](docs/screenshots/servers.jpg) | ![Server Console](docs/screenshots/server-console.jpg) |

| Server Monitoring | Settings (`options.txt`) |
| --- | --- |
| ![Server Monitoring](docs/screenshots/server-monitoring.png) | ![Settings](docs/screenshots/settings.jpg) |

| Accounts & 3D Skin Preview |
| --- |
| ![Accounts](docs/screenshots/accounts.png) |

## Features

- **Instances**: Create isolated modpacks with Vanilla, Fabric, Quilt, Forge, or NeoForge, custom covers, world backups, playtime tracking, file integrity verification, crash log analyzer, and `.mrpack` / CurseForge `.zip` import and export.
- **Discover Catalog**: Search and install mods, resource packs, shaders, and modpacks from Modrinth and CurseForge with parallel downloads and automatic dependency resolution.
- **Local Servers**: Hosting-style control panel for Vanilla, Paper, Purpur, Fabric, Forge, and NeoForge servers with live console, command autocomplete, resource monitoring, `server.properties` editor, file manager, backups, auto-restart, and built-in launcher firewall.
- **Accounts & Skins**: Microsoft and offline accounts, 3D skin and cape viewer, skin upload, and cape switching.
- **Automatic Java Management**: Detects installed Java runtimes and downloads the required Eclipse Temurin JRE automatically when needed.
- **Desktop Integration & Languages**: Discord Rich Presence, system tray controls, Russian and English UI with system language auto-detection, plus built-in GitHub Releases update checking.

## Documentation

- [Instances & Modpacks Guide](docs/INSTANCES.md) - Creating profiles, loaders, `options.txt`, world backups, crash analyzer, and `.mrpack` / CurseForge `.zip` import.
- [Local Servers Guide](docs/SERVERS.md) - Creating servers, RAM/CPU/disk limits, JVM presets, live console, monitoring, plugins/mods, `server.properties`, and file manager.
- [Built-in Firewall & Network Guide](docs/FIREWALL.md) - Launcher-level firewall, port rules, IP allow/block rules, LAN address, and playing with friends.
- [Accounts & Skins Guide](docs/ACCOUNTS.md) - Microsoft and offline accounts, 3D skin/cape viewer, and quick switching.

## Development

```bash
npm install
npm run tauri dev
```

To build a release:

```bash
npm run tauri build
```

## Support

If you enjoy CubeX, you can support development on [DonationAlerts](https://www.donationalerts.com/r/d0dst3r).

## License

MIT License. See [LICENSE](LICENSE).

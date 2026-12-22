# Changelog

## v0.4.2
- Added **Instance Snapshots** (automatic snapshot before updating mods plus manual snapshots and 1-click rollback for `mods/` and `config/`).
- Added **World Lag Inspector** in Server Monitoring (scans `.mca` region sizes across Overworld/Nether/End, detects overload/TPS warnings in logs, checks for Spark, and provides `/tp` copy buttons).
- Added **instant Play button lock** with spinning indicator (`Launching...`) so duplicate clicks are prevented while verifying the account and starting Minecraft.
- Added **Minecraft version editing** on existing instances (alongside loader and loader version changes).
- Fixed network errors/timeouts during Microsoft token checks blocking game launch.
- Completed a full localization audit (Microsoft sign-in window title, dynamic system tray menu, Discord status, native form validation tooltips, empty instance log message, and remaining backend/UI strings).

## v0.4.1
- Fixed **Invalid session** on Hypixel, 2b2t, and other licensed servers by automatically validating and refreshing Microsoft/Minecraft tokens before launch.
- Fixed severe **Linux/macOS server launch freeze** caused by synchronous multi-GB buffer allocation inside the launcher.
- Fixed **resource download progress** getting stuck at `0 / N` during parallel asset downloads.
- Fixed **server disk quota** slider allowing values above available free disk space (now clamped with 1 GB steps).
- Added **Installed** tab inside the global **Discover** section per selected instance.
- Added backend localization (`i18n.rs`) for English/Russian logs, progress stages, and error messages.

## v0.4.0
- Added cross-platform support and GitHub Actions release builds for **Windows**, **Linux** (`.AppImage`, `.deb`), and **macOS** (`.dmg`).
- Overhauled **CurseForge** integration to use `api.curse.tools` with fast search, pagination, and modpack support.
- Added 5 new server cores: **Folia**, **Leaf**, **Quilt**, **Arclight**, and **CatServer**.
- Added automatic **Minecraft version filtering** based on the selected mod loader or server core.
- Added one-click **Create client instance** from any server and cancellable CurseForge modpack downloads.
- Removed the experimental `playit.gg` tunnel integration.

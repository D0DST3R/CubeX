# Instances & Modpacks Guide

Each instance in CubeX is an isolated Minecraft profile with its own folder (`mods/`, `resourcepacks/`, `shaderpacks/`, `saves/`, `config/`, `options.txt`).

## Creating an Instance

1. Open the **Instances** tab and click **Create Instance**.
2. Enter a name and choose:
   - **Minecraft Version** (releases or snapshots).
   - **Mod Loader**: `Vanilla`, `Fabric`, `Quilt`, `Forge`, or `NeoForge` (recommended loader version is selected automatically).
   - **Card Background**: Use a random preset, pick a preset, or upload your own image (PNG/JPG/WebP, automatically cropped and converted to WebP). You can also delete user-uploaded covers with the `X` button on hover (base presets cannot be deleted).
3. **Individual Settings** (optional toggle):
   - When **OFF**, the instance uses your global launcher RAM, window size, and `options.txt` settings.
   - When **ON**, you can override RAM (GB), JVM arguments, Java path, window resolution, and game `options.txt` just for this instance.
4. Click **Create**. CubeX downloads all required libraries, assets, and the correct Eclipse Temurin JRE automatically. You can cancel an in-progress download at any time, which cleans up the incomplete instance.

## Instance Card Controls

Each instance square has quick actions:
- **Play / Stop**: Launch Minecraft or stop a running instance. Multiple different instances can run at the same time, while launching the same instance twice is prevented.
- **Content (Mods / Packs)**: Open the content manager to search Modrinth or CurseForge, drag-and-drop `.jar`/`.zip` files, or manage installed mods, resource packs, and shaders.
- **Settings**: Edit name, cover, RAM, Java, or `options.txt`.
- **Open Folder**: Opens the instance directory in Explorer.
- **More (`...`) Menu**:
  - **Playtime**: Total time played in this instance.
  - **World Backups**: Create, restore, or delete `.zip` backups of your `saves/` worlds.
  - **Screenshots**: View and manage screenshots taken in this instance.
  - **Export `.mrpack`**: Package your instance into a Modrinth `.mrpack` archive.
  - **Clone**: Duplicate the entire instance.
  - **Verify Files**: Re-check and repair missing or corrupted game files.
  - **View Log**: Live game console log (updates in real time while Minecraft is running). On a crash, CubeX also shows an automatic crash summary with likely causes.
  - **Delete**: Removes the instance after confirmation.

## Discover Catalog & Importing Modpacks

- Open the **Discover** tab to browse **Mods**, **Resource Packs**, **Shaders**, and **Modpacks** from **Modrinth** and **CurseForge** with infinite scroll.
- When you install a **Modpack** from Discover, CubeX downloads its cover image for the instance card and shows a live installation log with an option to cancel and clean up files.
- You can also import local **`.mrpack`** or **CurseForge `.zip`** modpacks directly from the **Instances** tab.

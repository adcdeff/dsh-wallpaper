# dsh-wallpaper

English | [简体中文](README.md)

Use wallpapers you have **subscribed to and downloaded** in your local Wallpaper Engine installation as backgrounds for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). This is a local-first, read-only DSH plugin: your wallpaper files stay where they are, nothing is downloaded as wallpaper content, and Steam, Wallpaper Engine and Windows desktop wallpaper settings are never modified.

**Version**: 0.13.3 · **Platform**: Windows · **Compatibility**: DSH 0.4.x (verified with `0.4.0-alpha.1`) · **Dependencies**: none at runtime, no build step

> The package name, repository name and runtime identifier are all **`dsh-wallpaper`**. Simplified Chinese is the default project language; the plugin UI follows the DSH language setting and ships Chinese and English dictionaries.

## Preview

These previews show the installed `dsh-wallpaper` plugin. The wallpaper artwork is shown for demonstration only and remains the property of its respective creators.

**Sakura wallpaper behind the DSH workspace**

![Sakura wallpaper behind the DSH workspace with a Wallpaper entry in the sidebar](docs/previews/01-sakura-background.png)

**Wallpaper library: search, sorting and card previews**

![The wallpaper library overlay in dark theme with search, sorting and wallpaper cards](docs/previews/02-wallpaper-library.png)

**Wallpaper settings: veil, appearance, rotation and transparency**

![Wallpaper settings dialog showing the background switch, appearance presets, rotation and interface transparency sliders](docs/previews/03-wallpaper-settings.png)

**Sky wallpaper behind the DSH workspace**

![Blue sky wallpaper behind the DSH workspace](docs/previews/04-sky-background.png)

**Starfall wallpaper behind the DSH workspace**

![Starry sky and comet wallpaper behind the DSH workspace](docs/previews/05-starfall-background.png)

## Features

- **Local library**: discovers Steam, Wallpaper Engine Workshop and local projects, with optional manual Steam and extra wallpaper folders. Scanning is read-only and never uploads artwork.
- **Four wallpaper types**: Scene, Web, Video and Image. Scene and Web wallpapers use the bundled WebWallGL renderer; Video and Image use native media. Live rendering falls back to a static preview on failure.
- **Per-wallpaper controls**: pause, wallpaper color, alignment, zoom, free position, blur, veil source and veil strength.
- **Global appearance and transparency**: `Wallpaper only` and `Full theme` presets, default veil controls, transparency for four interface regions (top bar, sidebar, composer, remaining background) and scheduled rotation.
- **Theme colors from pixels**: Full theme extracts the dominant color from the rendered wallpaper and maps it to contrast-checked DSH accent tokens, falling back to the default accent when no safe color exists.
- **Readable floating UI**: DSH's own and detectable foreground surfaces—menus, dialogs, popups, tooltips and toasts—keep the original DSH theme surfaces regardless of main-page transparency.
- **Scripts off by default**: Scene scripts, Web scripts and Web network access are separate grants tied to each wallpaper's content revision. They expire when that content changes.

## Installation

### Requirements

- Windows (the only supported platform).
- DeepSeek Harness 0.4.x; this release is verified with `0.4.0-alpha.1` and declares `engines.dsh: ^0.4.0-alpha.1`.
- Node.js is supplied by the DSH runtime; the installed DSH `0.4.0-alpha.1` itself requires `^24.22.3 || >=26.13.1` (verified runtime: v24.22.3).
- Wallpaper Engine installed and signed in, with subscribed and downloaded wallpapers; you can also add existing local projects as extra wallpaper folders.

### Install from GitHub

In DSH, open **Plugins**, choose to add a plugin, and enter:

```text
github:adcdeff/dsh-wallpaper
```

Or use the DSH CLI, replacing `desktop` with the profile you want:

```powershell
dsh plugin --profile desktop add github:adcdeff/dsh-wallpaper
```

Restart DSH completely if the **Wallpaper** entry does not appear in the sidebar. A restart is also recommended after updating so that the new Host and Client halves take effect.

### Install the release package

1. Open [Releases](https://github.com/adcdeff/dsh-wallpaper/releases/latest) and download `dsh-wallpaper-0.13.3.tgz`.
2. Install it with the DSH CLI:

   ```powershell
   dsh plugin --profile desktop add .\dsh-wallpaper-0.13.3.tgz
   ```

3. Restart DSH. The package contains all runtime files and has no install-time build scripts.

### Install from a source checkout

```powershell
git clone https://github.com/adcdeff/dsh-wallpaper.git
cd dsh-wallpaper
dsh plugin --profile desktop add .
```

You can also select the checkout as a local directory in the DSH Plugins page. Both the repository and release package include ready-to-run Host, Client, locale and renderer files; no build step is required.

## Usage

1. Click **壁纸** (Wallpaper) above Workspace in the DSH sidebar; when the sidebar is collapsed it appears as an icon. The overlay does not switch your current session. Drag its header to move it, double-click the header to reset its position, or drag the bottom-right grip and use the arrow keys to resize it.
2. A fresh installation shows no wallpaper until you choose one. Open a card, review its details and click **设为背景** (Use as background). Per-wallpaper controls cover pause, color, alignment, zoom, blur, veil overrides and script grants.
3. Open **设置** (Settings) in the library footer to control the background master switch, appearance preset, default veil, interface transparency, scheduled rotation and wallpaper locations.
4. Click **选择** (Select) to enter multi-select mode. Choose wallpapers and click **轮询** (Rotation) to replace the rotation list, or **删除** (Delete) to hide selected wallpapers from the plugin's list without deleting files. **重新扫描** (Rescan) discovers local wallpapers again and clears locally removed entries.

See [Development and verification](docs/DEVELOPMENT.md) for the detailed architecture, security boundaries and state format (in Simplified Chinese).

## Security and privacy

- **Read-only access**: the plugin does not write to Steam, Wallpaper Engine or wallpaper folders, and never changes desktop wallpaper settings. Manage subscriptions and downloaded projects in Steam or Wallpaper Engine.
- **Scripts denied by default**: Scene and Web wallpapers start as still frames or static previews. Each grant is confirmed per wallpaper and bound to the exact content revision being executed; it becomes stale when that content changes, is rescanned or is removed.
- **Separate Web network grant**: even after Web scripts are allowed, access stays local by default and restricted Web documents receive a local-only CSP. External APIs or CDNs require a separate network grant for a trusted wallpaper.
- **Local state only**: interface settings, appearance preferences, rotation progress, hidden entries and explicit grants are stored at `%USERPROFILE%\.dsh\dsh-wallpaper\state-<profile>.json` by default. No wallpaper media or credentials are stored there.
- **No requests from the plugin itself**: no telemetry, downloads, remote fonts or cloud sync. An explicitly authorized third-party Web wallpaper script can make its own network requests; that behavior belongs to the wallpaper.
- **Not a strong sandbox**: Scene scripts run in the DSH page context with a variable-shadowing layer rather than strong isolation. Grant scripts only to wallpaper sources you trust. The CSP is defense in depth, not a proof of absolute isolation.

Turning off the background or disabling the plugin stops wallpaper rendering. Appearance presets and visual settings never carry script grants.

## Compatibility and limitations

- Windows only. Auto-discovery depends on local Steam and Wallpaper Engine layouts; you can supply paths or extra wallpaper folders manually when discovery is incomplete.
- The plugin targets current DSH slots, DOM anchors and theme tokens. A future DSH release may require an update.
- Web wallpapers with linked directories, excessive files or code size, or very deep nesting remain usable as static previews but cannot receive script grants.
- WebWallGL has no public mount-cancel API. In the rare case where an old mount never settles, the newest target shows a static preview until the bounded timeout; no second live rendering context is started.
- Overlay protection relies on DSH theme tokens and standard dialog/menu semantics. Third-party overlays with hard-coded transparency, custom gradients or non-standard structure may not be detected automatically.
- Local color, blur, veil and alignment effects are not guaranteed to be pixel-identical to the Wallpaper Engine desktop, and theme colors only affect DSH accent tokens used by the plugin.
- This is a community project with no affiliation or endorsement from DeepSeek or Wallpaper Engine. Wallpaper artwork shown in previews belongs to its respective creators; respect their licenses when using wallpapers.

## Development and verification

The manifest declares `engines.node: >=22`, and standalone checks and tests can run on Node.js 22 or newer. The full DSH 0.4.0-alpha.1 host itself requires `^24.22.3 || >=26.13.1`; do not confuse the plugin's test floor with the host requirement. There are no third-party runtime dependencies, so tests run without installing packages.

```powershell
npm run verify
npm pack --dry-run
```

- `npm run check` validates JavaScript syntax, JSON, the package manifest, DSH bundle entries and local metadata assets.
- `npm run check:secrets` scans text files for accidentally committed tokens or private keys.
- `npm test` runs the full automated suite, including release manifest checks, preview dimensions and hashes, and local README link checks.
- [Development and verification](docs/DEVELOPMENT.md) and [CHANGELOG.md](CHANGELOG.md) contain the detailed technical notes (in Simplified Chinese).

The [CI workflow](.github/workflows/ci.yml) runs these checks on Windows with Node.js 22 and 24. Node 22 only exercises the plugin's declared floor; it is not a supported runtime for the full DSH host.

## License

[MIT](LICENSE) © 2026 dsh-wallpaper contributors

The bundled WebWallGL 3.3.0 is also distributed under the MIT License; see [vendor/WebWallGL-LICENSE-MIT.txt](vendor/WebWallGL-LICENSE-MIT.txt).

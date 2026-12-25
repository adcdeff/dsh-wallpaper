# dsh-wallpaper

English | [简体中文](README.md)

> **Disclaimer**: This plugin was created by **DeepSeek V4.1 Flash 1214** (AI-generated). The code and documentation are provided for reference only, on an “as is” basis, without warranties or guarantees of any kind, express or implied. AI-generated content may contain errors; review the code and configuration before installing or using it. You are responsible for any loss arising from use of this plugin. This project is not affiliated with, sponsored by, or endorsed by DeepSeek or Wallpaper Engine.

Use wallpapers you have **subscribed to and downloaded** in your local Wallpaper Engine installation as the main background of [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). Local-first and read-only, with no runtime npm dependencies and no build step.

**Version** 0.13.5 · **Platform** Windows · **Compatibility** DSH 0.4.x (verified with `0.4.0-alpha.1`)

The package name, repository name and runtime identifier are all `dsh-wallpaper`. Simplified Chinese is the default project language; the plugin UI follows the DSH language setting and ships Chinese and English dictionaries.

## Effect, purpose and boundaries

| Aspect | Summary |
| --- | --- |
| **Effect** | Places a local wallpaper behind the main DSH interface with adjustable veil, transparency, blur, alignment and theme colors. DSH's own and detectable foreground surfaces keep their original styling. |
| **Purpose** | Browse, choose and schedule rotation of wallpapers you already subscribed to and downloaded in Wallpaper Engine without leaving DSH. It uses existing artwork read-only and is not a wallpaper downloader or editor. |
| **Boundaries** | Windows and DSH 0.4.x only; requires a local Wallpaper Engine installation or manually added wallpaper folders. Scene/Web scripts are off by default and require explicit per-wallpaper grants; Web network access is a separate grant. Results are not guaranteed to be pixel-identical to the Wallpaper Engine desktop. |

## Usage tips

- **Prefer dark wallpapers**: dark, visually simple backgrounds cause less interference and make text more readable.
- **Use a veil with bright wallpapers**: in the library's **设置** (Settings), turn on **默认自动可读性遮罩** (automatic readability veil) and increase **默认额外遮罩强度** (extra veil strength) as needed. For a single wallpaper, set its veil source to **仅此壁纸单独设置** (custom for this wallpaper) in its details.
- **Avoid excessive transparency**: adjust the four transparency regions gradually to suit your reading habits; keep some surface color behind the sidebar and composer when the background is bright or busy.
- **Pause animated wallpapers when needed**: animated, video and Web wallpapers use more GPU/CPU. Pause a single wallpaper from its details when you need to focus.
- **Grant only what you need**: enable Scene/Web scripts only for trusted sources, and do not allow Web network access unless the wallpaper actually needs external resources.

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

## Installation

Requires Windows, DeepSeek Harness 0.4.x (verified with `0.4.0-alpha.1`; Node.js is supplied by DSH), and a local Wallpaper Engine installation signed in with subscribed and downloaded wallpapers. Existing local projects can also be added as extra folders.

### Install from GitHub

In DSH, open **Plugins**, choose **Add plugin**, and enter:

```text
github:adcdeff/dsh-wallpaper
```

If the `dsh` command works in your terminal (DSH CLI must be installed separately and on PATH), you can also run (replacing `desktop` with the profile you want):

```powershell
dsh plugin --profile desktop add github:adcdeff/dsh-wallpaper
```

> Using DSH Desktop but see `dsh` is not recognized? Use Add plugin above; no command line is needed.

### Install the release package

Download `dsh-wallpaper-0.13.5.tgz` from [Releases](https://github.com/adcdeff/dsh-wallpaper/releases/latest). On a machine where `dsh` works in the terminal, run:

```powershell
dsh plugin --profile desktop add .\dsh-wallpaper-0.13.5.tgz
```

If `dsh` is unavailable, use the GitHub installation above.

### Install from a source checkout

```powershell
git clone https://github.com/adcdeff/dsh-wallpaper.git
cd dsh-wallpaper
dsh plugin --profile desktop add .
```

The last command also requires `dsh` in the terminal. If it is unavailable, select the cloned directory from the DSH Plugins page instead. Both the checkout and release package include ready-to-run Host, Client, locale and renderer files; no build step is required. After installing or updating, restart DSH completely if the **Wallpaper** entry does not appear in the sidebar.

## Usage

1. Click **壁纸** (Wallpaper) above Workspace in the DSH sidebar; when collapsed it appears as an icon. The overlay does not switch your current session. Drag its header to move it, double-click to reset its position, or drag the bottom-right grip and use the arrow keys to resize it.
2. A fresh installation shows no wallpaper until you choose one. Open a card, review its details and click **设为背景** (Use as background). In the details you can pause an animated wallpaper and adjust color, alignment, zoom, blur, veil and script grants.
3. Open **设置** (Settings) in the library footer to control the background switch, appearance presets, default veil, four-region transparency, scheduled rotation (30 seconds to 24 hours) and wallpaper locations.
4. Click **选择** (Select) for multi-select mode, then **轮询** (Rotation) to save a rotation list or **删除** (Delete) to hide entries from the plugin's list only. **重新扫描** (Rescan) discovers local wallpapers again.

## Security and privacy

- **Read-only access and local state**: the plugin never writes to Steam, Wallpaper Engine, wallpaper folders or desktop wallpaper settings. It stores settings, appearance preferences, rotation progress, hidden entries and grants locally at `%USERPROFILE%\.dsh\dsh-wallpaper\state-<profile>.json`, with no wallpaper media or credentials.
- **Scripts and network denied by default**: Scene/Web scripts require explicit per-wallpaper confirmation and are bound to the content revision; grants expire when content changes, is rescanned or removed. Web scripts stay restricted to local resources by a local-only CSP unless network access is granted separately.
- **Not a strong sandbox**: Scene scripts run in the DSH page context with a variable-shadowing layer. Grant scripts only to trusted sources; the CSP is defense in depth, not a proof of absolute isolation.

## Compatibility and limitations

- Windows only. The plugin relies on current DSH slots, DOM anchors and theme tokens; a future DSH release may require an update.
- Some Web wallpapers with linked directories, excessive file or code size, or very deep nesting remain static previews only and cannot receive script grants. Third-party overlays with hard-coded transparency, custom gradients or non-standard structure may not be detected automatically.
- Color, blur, veil and alignment are local DSH effects and are not guaranteed to be pixel-identical to the Wallpaper Engine desktop; theme colors only affect DSH accent tokens used by the plugin. The plugin itself makes no external requests and has no telemetry or downloads; authorized third-party Web wallpaper scripts may make their own network requests, and you are responsible for their behavior and artwork licenses.

## Development and verification

The manifest declares `engines.node: >=22`, and standalone checks and tests can run on Node.js 22 or newer. The full DSH 0.4.0-alpha.1 host itself requires `^24.22.3 || >=26.13.1` (verified runtime: v24.22.3); do not confuse the two. There are no third-party runtime dependencies, so you can run:

```powershell
npm run verify
npm pack --dry-run
```

`npm run verify` runs syntax, JSON and manifest checks, the secret scan and the full automated suite (including the AI disclaimer, preview hashes and error-code localization). The [CI workflow](.github/workflows/ci.yml) repeats these checks on Windows with Node.js 22 and 24; Node 22 only exercises the plugin's declared floor and is not a supported runtime for the full DSH host. See [Development and verification](docs/DEVELOPMENT.md) and [CHANGELOG.md](CHANGELOG.md) for details (in Simplified Chinese).

## License

[MIT](LICENSE) © 2026 dsh-wallpaper contributors. The bundled WebWallGL 3.3.0 is also distributed under the MIT License; see [vendor/WebWallGL-LICENSE-MIT.txt](vendor/WebWallGL-LICENSE-MIT.txt).

<p align="center">
  <img src="assets/icon-1024.png" width="112" alt="macterm icon" />
</p>

<h1 align="center">macterm</h1>

<p align="center">
  A native macOS terminal built with Electron, xterm.js and node-pty.
</p>

<p align="center">
  <img alt="macOS" src="https://img.shields.io/badge/platform-macOS-black?logo=apple&amp;logoColor=white" />
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&amp;logoColor=white" />
  <img alt="Node 20+" src="https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&amp;logoColor=white" />
  <img alt="License ISC" src="https://img.shields.io/badge/license-ISC-blue" />
</p>

## Why macterm?

macterm is for people who want a macOS terminal with tabs, split panes, search
and themes without giving up the things that make a terminal useful: clickable
links, clipboard support, `⌥` as Meta, flow control for large output and a WebGL
renderer when available.

## Features

### Terminal

- xterm.js with a WebGL renderer (automatic fallback when unavailable).
- Flow control between the PTY and the renderer so `yes`, huge `cat` output or
  noisy logs do not lock up the UI.
- 10,000 lines of scrollback, selection, copy-on-select and clickable links
  (`⌘` + click opens them in your default browser).
- Context menu with copy, paste, select all, open link, clear and tab/pane
  actions.

### Windows, tabs and panes

- Multiple windows (`⌘N`) sharing the same settings.
- Tabs (`⌘T`, `⌘1`–`⌘9`) that can be **dragged to reorder**, **renamed** and
  wheel-scrolled when there are many.
- Split panes: `⌘D` to the right and `⌘⇧D` below.
- Pane navigation with `⌘⌥←/→/↑/↓` and **zoom** of the active pane with
  `⌘⇧Enter`.
- A pane closes when its shell exits; closing the last tab can close the window
  or quit the app (configurable in Settings).

### Appearance

- 8 built-in themes: macterm dark/light, Dracula, Nord, Tokyo Night, Gruvbox and
  Solarized dark/light.
- Font family and size, background opacity, and an optional window blur behind
  a translucent background (off by default), plus an option to use `⌥` as Meta
  so you can type composed characters such as `|`, `@` or `#`.
- The tab bar shares the terminal background; the settings panel and find bar
  stay opaque so they are always readable.

### Search and settings

- In-terminal search with `⌘F`, next/previous with `⌘G` / `⌘⇧G`.
- Settings are stored in `settings.json` under `app.getPath('userData')` and
  synced live across windows.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New window | `⌘N` |
| New tab | `⌘T` |
| Close tab or pane | `⌘W` |
| Close window | `⌘⇧W` |
| Go to tab 1–9 | `⌘1` … `⌘9` |
| Rename tab | `⌘⇧R` |
| Split right | `⌘D` |
| Split down | `⌘⇧D` |
| Focus pane left/right/up/down | `⌘⌥←/→/↑/↓` |
| Zoom active pane | `⌘⇧Enter` |
| Find | `⌘F` |
| Next / previous match | `⌘G` / `⌘⇧G` |
| Clear terminal | `⌘K` |
| Increase / decrease / reset font size | `⌘=` (`⌘+`) / `⌘−` / `⌘0` |
| Settings | `⌘,` |

## Installation

### Requirements

- macOS
- Node.js 20 or newer
- npm

### Run in development

From the project root:

```bash
npm install
npm run rebuild   # rebuilds node-pty against Electron's ABI
npm start
```

> **Note:** with npm 11+ the `node-pty` install scripts are blocked by default.
> If `npm install` says so, run `npm install-scripts approve node-pty` and then
> `npm rebuild node-pty`.

### Package as an app

```bash
npm run package
```

This produces `dist/mac-arm64/macterm.app` with `electron-builder` (asar
enabled and `node-pty` unpacked) and applies an ad-hoc signature.

Open it by double-clicking it, or with:

```bash
open dist/mac-arm64/macterm.app
```

> The app is not signed or notarized, so Gatekeeper may ask for confirmation the
> first time (right-click → Open, or Privacy & Security settings).

## Tests

```bash
npm test   # node --test test/
```

Pure logic (the pane tree and settings validation) lives in `renderer/core.js`
and is tested without Electron.

## Architecture

```text
main.js                 Main process: windows, menus, PTYs and settings
preload.js              Secure bridge (contextBridge) to the renderer
renderer/
  app.js                Renderer entry point
  state.js              Shared state and DOM references
  theme.js              Themes, fonts and window appearance
  terminal.js           xterm pane creation, fit and PTY data flow
  workspace.js          Tabs, pane tree, splits, zoom and navigation
  settings.js           Settings persistence and settings panel
  find.js               In-terminal search
  menu.js               Native menu and context-menu actions
  core.js               Pure logic (layout and settings sanitization)
test/
  core.test.js          Tests for the pure logic
```

The renderer uses ES modules; `main.js` and `preload.js` use CommonJS.

## Settings

Stored at:

```text
~/Library/Application Support/macterm/settings.json
```

The main process owns the file and shares changes with every open window.

## Troubleshooting

- **The app won't start and another instance is already running:** macterm uses
  a single instance per user data directory. Opening another copy focuses the
  existing window; quit the previous instance if you want to run the new build.
- **`node-pty` fails to load:** run `npm run rebuild` again after changing the
  Electron version.
- **Gatekeeper blocks the packaged app:** open it with right-click → Open, or
  check Privacy & Security settings.

## Known limitations

- Designed and packaged for macOS (arm64).
- No developer signing or notarization.
- Tabs and working directories are not restored after a restart.
- No automatic updates.

## License

ISC.

// Theme, font and window-appearance helpers.
import { DEFAULTS, clampNumber, state } from './state.js';

const api = window.terminalAPI;
const BLUR_MATERIAL = 'hud';

export function getTheme(name) {
  return THEMES[name] || THEMES[DEFAULTS.theme];
}

export function hexToRgba(hex, alpha) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  const a = clampNumber(alpha, 0, 1, 1);
  if (!match) return `rgba(0, 0, 0, ${a})`;
  const value = match[1];
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function xtermTheme(name) {
  const t = getTheme(name);
  const p = t.palette;
  return {
    // La transparencia vive en el fondo del body; xterm no debe sumar otra capa.
    background: 'rgba(0, 0, 0, 0)',
    foreground: t.foreground,
    cursor: t.cursor,
    cursorAccent: t.background,
    selectionBackground: t.selectionBackground,
    black: p[0], red: p[1], green: p[2], yellow: p[3],
    blue: p[4], magenta: p[5], cyan: p[6], white: p[7],
    brightBlack: p[8], brightRed: p[9], brightGreen: p[10], brightYellow: p[11],
    brightBlue: p[12], brightMagenta: p[13], brightCyan: p[14], brightWhite: p[15],
  };
}

export function cssFontFamily() {
  const family = String(state.settings.fontFamily || DEFAULTS.fontFamily)
    .trim()
    .replace(/["\\]/g, '');
  const quoted = family.includes(' ') ? `"${family}"` : family;
  return `${quoted}, Menlo, monospace`;
}

export function applyChromeTheme() {
  const t = getTheme(state.settings.theme);
  const style = document.documentElement.style;
  style.setProperty('--bg', hexToRgba(t.background, state.settings.opacity));
  // Opaque theme color for chrome that must not inherit terminal transparency.
  style.setProperty('--bg-solid', t.background);
  style.setProperty('--fg', t.foreground);
  style.setProperty('--accent', t.palette[4]);
  style.setProperty('--cursor', t.cursor);
  // Native controls (checkbox, select popup, scrollbars) follow the theme.
  style.colorScheme = t.dark ? 'dark' : 'light';
}

export function applyFontToAll() {
  for (const tab of state.tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (pane.closed) continue;
      pane.term.options.fontFamily = cssFontFamily();
      pane.term.options.fontSize = state.settings.fontSize;
    }
  }
}

export function applyThemeToAllPanes() {
  for (const tab of state.tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (!pane.closed) pane.term.options.theme = xtermTheme(state.settings.theme);
    }
  }
}

export function applyCursorStyle() {
  for (const tab of state.tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (!pane.closed) pane.term.options.cursorStyle = state.settings.cursorStyle;
    }
  }
}

export function applyOptionAsMeta() {
  for (const tab of state.tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (!pane.closed) pane.term.options.macOptionIsMeta = state.settings.macOptionIsMeta;
    }
  }
}

export function applyPanePadding() {
  document.documentElement.style.setProperty('--pane-padding', `${state.settings.padding}px`);
}

export function applyBlur() {
  // Blur only applies to a translucent window, and only when explicitly enabled:
  // forcing vibrancy on every opacity change made the window look grey.
  const blur = state.settings.blurBackground && state.settings.opacity < 1;
  api.setVibrancy(blur ? BLUR_MATERIAL : null);
}

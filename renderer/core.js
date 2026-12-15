/*
 * Pure renderer logic shared by the app and the unit tests.
 * Loaded as a plain script in Electron and required as a CommonJS module in Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TerminalCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  // Merge persisted settings over defaults, discarding values that could
  // break xterm or produce invalid CSS (corrupted localStorage, old versions).
  function sanitizeSettings(raw, defaults, themeNames) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const themes = themeNames instanceof Set ? themeNames : new Set(themeNames || []);
    const out = { ...defaults };

    if (typeof source.theme === 'string' && themes.has(source.theme)) out.theme = source.theme;
    if (typeof source.fontFamily === 'string' && source.fontFamily.trim()) {
      out.fontFamily = source.fontFamily.trim();
    }
    out.fontSize = Math.round(clampNumber(source.fontSize, 9, 28, defaults.fontSize));
    out.opacity = clampNumber(source.opacity, 0.1, 1, defaults.opacity);
    out.padding = Math.round(clampNumber(source.padding, 0, 32, defaults.padding));
    if (['block', 'bar', 'underline'].includes(source.cursorStyle)) {
      out.cursorStyle = source.cursorStyle;
    }
    for (const key of ['copyOnSelect', 'quitOnLastTab', 'macOptionIsMeta', 'verticalTabs', 'blurBackground']) {
      if (typeof source[key] === 'boolean') out[key] = source[key];
    }
    return out;
  }

  function replaceLeaf(node, paneId, replacement) {
    if (node.type === 'leaf') return node.paneId === paneId ? replacement : node;
    return { ...node, children: node.children.map((child) => replaceLeaf(child, paneId, replacement)) };
  }

  function removeLeaf(node, paneId) {
    if (node.type === 'leaf') return node.paneId === paneId ? null : node;
    const a = removeLeaf(node.children[0], paneId);
    const b = removeLeaf(node.children[1], paneId);
    if (!a) return b;
    if (!b) return a;
    return { ...node, children: [a, b] };
  }

  function firstLeaf(node) {
    return node.type === 'leaf' ? node.paneId : firstLeaf(node.children[0]);
  }

  return { clampNumber, sanitizeSettings, replaceLeaf, removeLeaf, firstLeaf };
});

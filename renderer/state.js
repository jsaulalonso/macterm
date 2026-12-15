// Shared renderer state and DOM references.
const core = window.TerminalCore;

export const { clampNumber, sanitizeSettings, replaceLeaf, removeLeaf, firstLeaf } = core;

export const DEFAULTS = {
  theme: 'macterm-dark',
  fontFamily: 'Menlo',
  fontSize: 13,
  copyOnSelect: true,
  quitOnLastTab: true,
  opacity: 1,
  blurBackground: false,
  padding: 8,
  cursorStyle: 'block',
  macOptionIsMeta: false,
  verticalTabs: false,
};

export const state = {
  settings: { ...DEFAULTS },
  tabs: new Map(),     // tabId  -> tab
  ptyToPane: new Map(), // ptyId -> pane
  activeTabId: null,
  nextTabId: 1,
  nextPaneId: 1,
  nextPtyId: 1,
  fitFrame: 0,
};

export const dom = {
  terminals: document.getElementById('terminals'),
  tabs: document.getElementById('tabs'),
  settingsBtn: document.getElementById('settings-btn'),
  settingsPanel: document.getElementById('settings-panel'),
  findBar: document.getElementById('find-bar'),
  findInput: document.getElementById('find-input'),
  findStatus: document.getElementById('find-status'),
};

export function getActiveTab() {
  return state.tabs.get(state.activeTabId);
}

export function getActivePane() {
  const tab = getActiveTab();
  return tab ? tab.panes.get(tab.activePaneId) : null;
}

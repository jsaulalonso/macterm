const api = window.terminalAPI;

const DEFAULTS = {
  theme: 'macterm-dark',
  fontFamily: 'Menlo',
  fontSize: 13,
  copyOnSelect: true,
  quitOnLastTab: true,
  opacity: 1,
  macOptionIsMeta: false,
  verticalTabs: false,
};

// El blur no es configurable: con la ventana translúcida se usa el estilo HUD.
const BLUR_MATERIAL = 'hud';

const settings = { ...DEFAULTS, ...loadSettings() };

function loadSettings() {
  try { return JSON.parse(localStorage.getItem('macterm.settings')) || {}; } catch { return {}; }
}

function saveSettings() {
  localStorage.setItem('macterm.settings', JSON.stringify(settings));
}

const terminalsRoot = document.getElementById('terminals');
const tabsRoot = document.getElementById('tabs');
const settingsBtn = document.getElementById('settings-btn');
const settingsPanel = document.getElementById('settings-panel');

const tabs = new Map();     // tabId  -> tab
const ptyToPane = new Map(); // ptyId -> pane
let activeTabId = null;
let nextTabId = 1;
let nextPaneId = 1;

/*
 * Modelo:
 *   tab = { id, container, layout, panes (Map paneId->pane), activePaneId, title }
 *   pane = { id, tabId, ptyId, term, fitAddon, element, observer, title, exited }
 *   layout = { type: 'leaf', paneId }
 *          | { type: 'split', direction: 'row' | 'column', children: [layout, layout] }
 */

/* ---------- Temas ---------- */

function getTheme(name) {
  return THEMES[name] || THEMES[DEFAULTS.theme];
}

function hexToRgba(hex, alpha) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function xtermTheme(name) {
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

function applyChromeTheme(name) {
  const t = getTheme(name);
  const style = document.documentElement.style;
  style.setProperty('--bg', hexToRgba(t.background, settings.opacity));
  style.setProperty('--fg', t.foreground);
  style.setProperty('--accent', t.palette[4]);
  style.setProperty('--cursor', t.cursor);
  document.body.classList.toggle('light', !t.dark);
}

/* ---------- Fuente ---------- */

function cssFontFamily() {
  const family = (settings.fontFamily || DEFAULTS.fontFamily).trim();
  const quoted = family.includes(' ') ? `"${family}"` : family;
  return `${quoted}, Menlo, monospace`;
}

function applyFontToAll() {
  for (const tab of tabs.values()) {
    for (const pane of tab.panes.values()) {
      pane.term.options.fontFamily = cssFontFamily();
      pane.term.options.fontSize = settings.fontSize;
    }
  }
  fitAllVisible();
}

/* ---------- Layout (árbol de paneles) ---------- */

function buildLayoutNode(tab, node) {
  if (node.type === 'leaf') {
    const pane = tab.panes.get(node.paneId);
    return pane ? pane.element : document.createElement('div');
  }
  const el = document.createElement('div');
  el.className = 'split ' + (node.direction === 'row' ? 'split-row' : 'split-column');
  el.append(buildLayoutNode(tab, node.children[0]), buildLayoutNode(tab, node.children[1]));
  return el;
}

function relayout(tab) {
  tab.container.textContent = '';
  tab.container.appendChild(buildLayoutNode(tab, tab.layout));
  tab.container.classList.toggle('multiple-panes', tab.panes.size > 1);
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
  return { type: 'split', direction: node.direction, children: [a, b] };
}

function firstLeaf(node) {
  return node.type === 'leaf' ? node.paneId : firstLeaf(node.children[0]);
}

/* ---------- Pestañas ---------- */

function getActiveTab() {
  return tabs.get(activeTabId);
}

function renderTabs() {
  tabsRoot.textContent = '';
  for (const tab of tabs.values()) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === activeTabId ? ' active' : '');

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title;

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.textContent = '×';
    close.title = 'Close tab';
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      closeTab(tab.id);
    });

    el.append(title, close);
    el.addEventListener('click', () => activateTab(tab.id));
    tabsRoot.appendChild(el);
  }
}

function activateTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  activeTabId = id;
  for (const t of tabs.values()) t.container.classList.toggle('active', t.id === id);
  renderTabs();
  requestAnimationFrame(() => {
    fitTabPanes(tab);
    const pane = tab.panes.get(tab.activePaneId);
    if (pane) pane.term.focus();
  });
}

async function createTab() {
  const tab = {
    id: String(nextTabId++),
    container: document.createElement('div'),
    layout: null,
    panes: new Map(),
    activePaneId: null,
    title: 'Terminal',
  };
  tab.container.className = 'tab-page active';
  for (const t of tabs.values()) t.container.classList.remove('active');
  terminalsRoot.appendChild(tab.container);
  tabs.set(tab.id, tab);
  activeTabId = tab.id;

  const pane = createPane(tab);
  tab.layout = { type: 'leaf', paneId: pane.id };
  relayout(tab);
  activatePane(tab, pane.id);
  renderTabs();
  await startPtyForPane(pane);
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;

  for (const pane of tab.panes.values()) {
    if (pane.ptyId) {
      api.killPty(pane.ptyId);
      ptyToPane.delete(pane.ptyId);
    }
    pane.observer.disconnect();
    pane.term.dispose();
  }
  tab.panes.clear();
  tab.container.remove();
  tabs.delete(id);

  if (activeTabId === id) {
    activeTabId = null;
    const remaining = [...tabs.keys()];
    if (remaining.length) activateTab(remaining[remaining.length - 1]);
    else handleLastTabClosed();
  }
  renderTabs();
}

function handleLastTabClosed() {
  if (settings.quitOnLastTab) {
    api.quitApp();
  } else {
    window.close();
  }
}

/* ---------- Paneles ---------- */

function createPane(tab) {
  const element = document.createElement('div');
  element.className = 'pane';
  // Se conecta al DOM antes de abrir xterm para que calcule dimensiones.
  tab.container.appendChild(element);

  const term = new Terminal({
    fontFamily: cssFontFamily(),
    fontSize: settings.fontSize,
    lineHeight: 1.15,
    cursorBlink: true,
    macOptionIsMeta: settings.macOptionIsMeta,
    allowTransparency: true,
    scrollback: 10000,
    theme: xtermTheme(settings.theme),
  });

  const fitAddon = new FitAddon.FitAddon();
  term.loadAddon(fitAddon);
  // ⌘+click sobre un enlace lo abre en el navegador por defecto.
  term.loadAddon(new WebLinksAddon.WebLinksAddon((event, uri) => {
    if (event.metaKey) api.openExternal(uri);
  }));
  term.open(element);

  const pane = {
    id: String(nextPaneId++),
    tabId: tab.id,
    ptyId: null,
    term,
    fitAddon,
    element,
    observer: null,
    title: 'Terminal',
    exited: false,
  };
  tab.panes.set(pane.id, pane);

  term.onData((data) => {
    if (pane.ptyId) api.writePty(pane.ptyId, data);
  });

  term.onTitleChange((title) => {
    pane.title = (title || '').trim() || 'Terminal';
    if (tab.activePaneId === pane.id) {
      tab.title = pane.title;
      renderTabs();
    }
  });

  term.onSelectionChange(() => {
    if (!settings.copyOnSelect) return;
    const selection = term.getSelection();
    if (selection) api.writeClipboard(selection);
  });

  // Option+flechas = navegar por palabras (ESC b / ESC f, como Terminal.app e iTerm2)
  // Option+⌫ = borrar palabra (ESC DEL)
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown' || !event.altKey || event.metaKey || event.ctrlKey) return true;
    const sequence =
      event.key === 'ArrowLeft' ? '\x1bb' :
      event.key === 'ArrowRight' ? '\x1bf' :
      event.key === 'Backspace' ? '\x1b\x7f' : null;
    if (!sequence) return true;
    if (pane.ptyId) api.writePty(pane.ptyId, sequence);
    event.preventDefault();
    return false;
  });

  element.addEventListener('mousedown', () => {
    if (tab.activePaneId !== pane.id) activatePane(tab, pane.id);
  });

  pane.observer = new ResizeObserver(() => {
    if (tab.id === activeTabId) requestAnimationFrame(() => fitPane(pane));
  });
  pane.observer.observe(element);

  return pane;
}

async function startPtyForPane(pane) {
  fitPane(pane);
  const ptyId = await api.createPty({ cols: pane.term.cols, rows: pane.term.rows });
  pane.ptyId = ptyId;
  ptyToPane.set(ptyId, pane);
  pane.term.onResize(({ cols, rows }) => {
    if (pane.ptyId) api.resizePty(pane.ptyId, cols, rows);
  });
}

function fitPane(pane) {
  if (!pane.element.isConnected) return;
  try { pane.fitAddon.fit(); } catch { /* sin dimensiones */ }
}

function fitTabPanes(tab) {
  if (!tab) return;
  for (const pane of tab.panes.values()) fitPane(pane);
}

function fitAllVisible() {
  fitTabPanes(getActiveTab());
}

function activatePane(tab, paneId) {
  const pane = tab.panes.get(paneId);
  if (!pane) return;
  tab.activePaneId = paneId;
  tab.title = pane.title;
  for (const p of tab.panes.values()) p.element.classList.toggle('active', p.id === paneId);
  renderTabs();
  pane.term.focus();
}

// direction: 'column' = división horizontal (arriba/abajo)
//            'row'    = división vertical (lado a lado)
async function splitActivePane(direction) {
  const tab = getActiveTab();
  if (!tab) return;
  const active = tab.panes.get(tab.activePaneId);
  if (!active) return;

  const pane = createPane(tab);
  tab.layout = replaceLeaf(tab.layout, active.id, {
    type: 'split',
    direction,
    children: [
      { type: 'leaf', paneId: active.id },
      { type: 'leaf', paneId: pane.id },
    ],
  });
  relayout(tab);
  activatePane(tab, pane.id);
  await startPtyForPane(pane);
}

function closePane(pane) {
  if (!pane) return;
  const tab = tabs.get(pane.tabId);
  if (!tab) return;

  if (pane.ptyId) {
    api.killPty(pane.ptyId);
    ptyToPane.delete(pane.ptyId);
  }
  pane.observer.disconnect();
  pane.term.dispose();
  tab.panes.delete(pane.id);

  if (!tab.panes.size) {
    closeTab(tab.id);
    return;
  }

  tab.layout = removeLeaf(tab.layout, pane.id);
  if (tab.activePaneId === pane.id) tab.activePaneId = firstLeaf(tab.layout);
  relayout(tab);
  activatePane(tab, tab.activePaneId);
}

/* ---------- Datos del PTY ---------- */

api.onPtyData((ptyId, data) => {
  const pane = ptyToPane.get(ptyId);
  if (pane) pane.term.write(data);
});

api.onPtyExit((ptyId) => {
  const pane = ptyToPane.get(ptyId);
  if (!pane) return;
  ptyToPane.delete(ptyId);
  closePane(pane);
});

/* ---------- Ajustes ---------- */

const themeSelect = document.getElementById('theme-select');
const fontFamilyInput = document.getElementById('font-family');
const fontSizeInput = document.getElementById('font-size');
const fontSizeValue = document.getElementById('font-size-value');
const opacityInput = document.getElementById('opacity');
const opacityValue = document.getElementById('opacity-value');
const copyOnSelectInput = document.getElementById('copy-on-select');
const quitOnLastTabInput = document.getElementById('quit-on-last-tab');
const optionAsMetaInput = document.getElementById('option-as-meta');
const verticalTabsInput = document.getElementById('vertical-tabs');

for (const [key, theme] of Object.entries(THEMES)) {
  const option = document.createElement('option');
  option.value = key;
  option.textContent = theme.label;
  themeSelect.appendChild(option);
}

function syncSettingsControls() {
  themeSelect.value = settings.theme;
  fontFamilyInput.value = settings.fontFamily;
  fontSizeInput.value = String(settings.fontSize);
  fontSizeValue.textContent = String(settings.fontSize);
  opacityInput.value = String(Math.round(settings.opacity * 100));
  opacityValue.textContent = String(Math.round(settings.opacity * 100));
  copyOnSelectInput.checked = settings.copyOnSelect;
  quitOnLastTabInput.checked = settings.quitOnLastTab;
  optionAsMetaInput.checked = settings.macOptionIsMeta;
  verticalTabsInput.checked = settings.verticalTabs;
}

themeSelect.addEventListener('change', () => {
  settings.theme = themeSelect.value;
  applyChromeTheme(settings.theme);
  for (const tab of tabs.values()) {
    for (const pane of tab.panes.values()) pane.term.options.theme = xtermTheme(settings.theme);
  }
  saveSettings();
});

fontFamilyInput.addEventListener('change', () => {
  settings.fontFamily = fontFamilyInput.value.trim() || DEFAULTS.fontFamily;
  applyFontToAll();
  saveSettings();
});

fontSizeInput.addEventListener('input', () => {
  settings.fontSize = Number(fontSizeInput.value);
  fontSizeValue.textContent = String(settings.fontSize);
  applyFontToAll();
  saveSettings();
});

function applyBlur() {
  // Blur fijo en estilo HUD cuando la ventana es translúcida; el único ajuste es la opacidad.
  api.setVibrancy(settings.opacity < 1 ? BLUR_MATERIAL : null);
}

opacityInput.addEventListener('input', () => {
  settings.opacity = Number(opacityInput.value) / 100;
  opacityValue.textContent = String(opacityInput.value);
  applyChromeTheme(settings.theme);
  for (const tab of tabs.values()) {
    for (const pane of tab.panes.values()) pane.term.options.theme = xtermTheme(settings.theme);
  }
  applyBlur();
  saveSettings();
});

copyOnSelectInput.addEventListener('change', () => {
  settings.copyOnSelect = copyOnSelectInput.checked;
  saveSettings();
});

quitOnLastTabInput.addEventListener('change', () => {
  settings.quitOnLastTab = quitOnLastTabInput.checked;
  saveSettings();
});

optionAsMetaInput.addEventListener('change', () => {
  settings.macOptionIsMeta = optionAsMetaInput.checked;
  for (const tab of tabs.values()) {
    for (const pane of tab.panes.values()) pane.term.options.macOptionIsMeta = settings.macOptionIsMeta;
  }
  saveSettings();
});

function applyTabLayout() {
  document.body.classList.toggle('tabs-vertical', settings.verticalTabs);
  requestAnimationFrame(() => fitAllVisible());
}

verticalTabsInput.addEventListener('change', () => {
  settings.verticalTabs = verticalTabsInput.checked;
  applyTabLayout();
  saveSettings();
});

function toggleSettings(force) {
  const open = typeof force === 'boolean' ? force : settingsPanel.hidden;
  settingsPanel.hidden = !open;
  if (open) syncSettingsControls();
}

document.getElementById('new-tab').addEventListener('click', () => createTab());

settingsBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleSettings();
});

document.getElementById('settings-close').addEventListener('click', () => toggleSettings(false));

document.addEventListener('click', (event) => {
  if (settingsPanel.hidden) return;
  if (settingsPanel.contains(event.target) || settingsBtn.contains(event.target)) return;
  toggleSettings(false);
});

/* ---------- Atajos de teclado ---------- */

function setFontSize(size) {
  settings.fontSize = Math.min(28, Math.max(9, Math.round(size)));
  syncSettingsControls();
  applyFontToAll();
  saveSettings();
}

window.addEventListener('keydown', (event) => {
  if (!event.metaKey || event.ctrlKey) return;
  const key = event.key.toLowerCase();
  const handled = () => { event.preventDefault(); event.stopPropagation(); };

  // ⌘D: split vertical (lado a lado) · ⌘⇧D: split horizontal (arriba/abajo)
  if (key === 'd') {
    handled();
    splitActivePane(event.shiftKey ? 'column' : 'row');
    return;
  }
  if (key === 't') { handled(); createTab(); return; }
  if (key === 'w') {
    handled();
    const tab = getActiveTab();
    if (tab) closePane(tab.panes.get(tab.activePaneId));
    return;
  }
  if (key === ',') { handled(); toggleSettings(); return; }
  if (key === '=' || key === '+') { handled(); setFontSize(settings.fontSize + 1); return; }
  if (key === '-') { handled(); setFontSize(settings.fontSize - 1); return; }
  if (key === '0') { handled(); setFontSize(DEFAULTS.fontSize); return; }
  if (key === 'k') {
    handled();
    const tab = getActiveTab();
    const pane = tab && tab.panes.get(tab.activePaneId);
    if (pane) pane.term.clear();
    return;
  }
  if (/^[1-9]$/.test(key)) {
    handled();
    const ids = [...tabs.keys()];
    const target = ids[Number(key) - 1];
    if (target) activateTab(target);
  }
});

/* Cerrar el panel de ajustes con Escape */
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !settingsPanel.hidden) toggleSettings(false);
});

/* ---------- Arranque ---------- */

window.addEventListener('beforeunload', () => {
  for (const tab of tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (pane.ptyId) api.killPty(pane.ptyId);
    }
  }
});

applyChromeTheme(settings.theme);
syncSettingsControls();
applyBlur();
applyTabLayout();
createTab();

// xterm pane creation, rendering and PTY data flow.
import { state, getActiveTab } from './state.js';
import { cssFontFamily, xtermTheme } from './theme.js';

const api = window.terminalAPI;

// Pause the pty when xterm is far behind, resume once it has caught up.
const FLOW_HIGH_WATER = 1_000_000;
const FLOW_LOW_WATER = 250_000;

const dirtyPanes = new Set();
let writeFrame = 0;

// Each window has its own id counter, but the main process shares one pty map
// across windows, so ids must be globally unique.
const PTY_PREFIX = globalThis.crypto && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function createPane(tab, onFocus) {
  const element = document.createElement('div');
  element.className = 'pane';
  // xterm is opened into an unpadded host: the fit addon measures the
  // terminal's parent and ignores that parent's padding, so padding must
  // live one level above it.
  const host = document.createElement('div');
  host.className = 'terminal-host';
  element.appendChild(host);
  // Se conecta al DOM antes de abrir xterm para que calcule dimensiones.
  tab.container.appendChild(element);

  const term = new Terminal({
    fontFamily: cssFontFamily(),
    fontSize: state.settings.fontSize,
    lineHeight: 1.15,
    letterSpacing: 0,
    cursorBlink: true,
    cursorStyle: state.settings.cursorStyle,
    // Con el cursor de tipo barra, 1px se ve casi invisible en pantallas
    // de alta densidad; 2px CSS lo mantiene fino pero legible.
    cursorWidth: 2,
    macOptionIsMeta: state.settings.macOptionIsMeta,
    allowTransparency: true,
    // Separadores de palabras al hacer doble clic. Es el conjunto por
    // defecto de xterm más ':', para que en «uno:dos» se seleccione solo
    // «uno» o «dos».
    wordSeparator: " ()[]{}',\"`:",
    scrollback: 10000,
    theme: xtermTheme(state.settings.theme),
  });

  const fitAddon = new FitAddon.FitAddon();
  term.loadAddon(fitAddon);

  const searchAddon = new SearchAddon.SearchAddon();
  term.loadAddon(searchAddon);

  // ⌘+click sobre un enlace lo abre en el navegador por defecto.
  term.loadAddon(new WebLinksAddon.WebLinksAddon((event, uri) => {
    if (event.metaKey) api.openExternal(uri);
  }));

  term.open(host);

  const pane = {
    id: String(state.nextPaneId++),
    tabId: tab.id,
    ptyId: null,
    term,
    fitAddon,
    searchAddon,
    webglAddon: null,
    element,
    host,
    observer: null,
    resizeDisposable: null,
    title: 'Terminal',
    closed: false,
    writeBuffer: [],
    writeState: { bytes: 0, paused: false },
    // ¿La aplicación pidió modifyOtherKeys? (CSI > 4 ; 2 m)
    modifyOtherKeys: false,
    modeScanTail: '',
  };
  tab.panes.set(pane.id, pane);

  // WebGL is faster for heavy output; fall back silently if unavailable.
  try {
    const webgl = new WebglAddon.WebglAddon();
    webgl.onContextLoss(() => {
      webgl.dispose();
      if (pane.webglAddon === webgl) pane.webglAddon = null;
    });
    term.loadAddon(webgl);
    pane.webglAddon = webgl;
  } catch (error) {
    console.warn('WebGL renderer unavailable, using the default renderer:', error);
  }

  term.onData((data) => {
    if (!pane.closed && pane.ptyId) api.writePty(pane.ptyId, data);
  });

  term.onTitleChange((title) => {
    pane.title = (title || '').trim() || 'Terminal';
    if (tab.activePaneId === pane.id) {
      if (!tab.customTitle) {
        tab.title = pane.title;
        if (tab.titleEl) tab.titleEl.textContent = tab.title;
      }
    }
  });

  term.onSelectionChange(() => {
    if (!state.settings.copyOnSelect) return;
    const selection = term.getSelection();
    if (selection) api.writeClipboard(selection);
  });

  // Option+flechas = navegar por palabras (ESC b / ESC f, como Terminal.app e iTerm2)
  // Option+⌫ = borrar palabra (ESC DEL)
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;

    // Shift+Enter = salto de línea. Solo se envía cuando la aplicación pidió
    // modifyOtherKeys (pi, por ejemplo, lo activa al no encontrar el protocolo
    // Kitty); así en un shell normal Shift+Enter sigue siendo Enter.
    if (event.key === 'Enter' && event.shiftKey
      && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (pane.modifyOtherKeys) {
        if (pane.ptyId) api.writePty(pane.ptyId, '\x1b[27;2;13~');
        event.preventDefault();
        return false;
      }
      return true;
    }

    // ⌘← / ⌘→ = beginning / end of the command line (Home / End), honoring
    // the application cursor keys mode used by shells and full-screen apps.
    if (event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey
      && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const appMode = term.modes.applicationCursorKeysMode;
      const sequence = event.key === 'ArrowLeft'
        ? (appMode ? '\x1bOH' : '\x1b[H')
        : (appMode ? '\x1bOF' : '\x1b[F');
      if (pane.ptyId) api.writePty(pane.ptyId, sequence);
      event.preventDefault();
      return false;
    }

    if (!event.altKey || event.metaKey || event.ctrlKey) return true;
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
    if (tab.activePaneId !== pane.id) onFocus(pane);
  });

  pane.observer = new ResizeObserver(() => {
    if (!pane.closed && tab.id === state.activeTabId) {
      requestAnimationFrame(() => fitPane(pane));
    }
  });
  pane.observer.observe(host);

  return pane;
}

export async function startPtyForPane(pane) {
  if (pane.closed) return;
  fitPane(pane);

  // Register the pty before creating it: data/exit events can arrive before
  // invoke() resolves, and would otherwise be dropped.
  const ptyId = `pty-${PTY_PREFIX}-${state.nextPtyId++}`;
  pane.ptyId = ptyId;
  state.ptyToPane.set(ptyId, pane);

  try {
    await api.createPty({ id: ptyId, cols: pane.term.cols, rows: pane.term.rows });
  } catch (error) {
    if (state.ptyToPane.get(ptyId) === pane) state.ptyToPane.delete(ptyId);
    pane.ptyId = null;
    if (!pane.closed) showPaneError(pane, error);
    return;
  }

  // The shell may have exited (and closed the pane) while spawning.
  if (pane.closed) return;

  pane.resizeDisposable = pane.term.onResize(({ cols, rows }) => {
    if (!pane.closed && pane.ptyId) api.resizePty(pane.ptyId, cols, rows);
  });

  // Forward a resize that happened while the pty was being created.
  api.resizePty(ptyId, pane.term.cols, pane.term.rows);
}

export function showPaneError(pane, error) {
  if (!pane || pane.closed) return;
  const raw = error && error.message ? error.message : String(error);
  const message = raw.replace(/[\x00-\x1f\x7f]+/g, ' ').trim() || 'Unknown error';
  pane.title = 'Shell error';
  const tab = state.tabs.get(pane.tabId);
  if (tab && tab.activePaneId === pane.id && !tab.customTitle) {
    tab.title = pane.title;
    if (tab.titleEl) tab.titleEl.textContent = tab.title;
  }
  try {
    pane.term.write(`\r\n\x1b[31m[${message}]\x1b[0m\r\n`);
  } catch { /* terminal already disposed */ }
}

// Single teardown path: kill the pty, drop the mapping, release listeners and
// dispose the terminal exactly once.
export function destroyPane(pane) {
  if (!pane || pane.closed) return;
  pane.closed = true;

  if (pane.ptyId) {
    api.killPty(pane.ptyId);
    state.ptyToPane.delete(pane.ptyId);
    pane.ptyId = null;
  }
  if (pane.resizeDisposable) {
    pane.resizeDisposable.dispose();
    pane.resizeDisposable = null;
  }
  if (pane.observer) pane.observer.disconnect();
  if (pane.webglAddon) {
    try { pane.webglAddon.dispose(); } catch { /* already gone */ }
    pane.webglAddon = null;
  }

  pane.writeBuffer.length = 0;
  dirtyPanes.delete(pane);
  pane.term.dispose();
}

export function fitPane(pane) {
  if (!pane || pane.closed || !pane.host.isConnected) return;
  try { pane.fitAddon.fit(); } catch { /* sin dimensiones */ }
}

export function fitTabPanes(tab) {
  if (!tab) return;
  for (const pane of tab.panes.values()) fitPane(pane);
}

export function fitAllVisible() {
  fitTabPanes(getActiveTab());
}

// Coalesce expensive refits triggered by sliders and layout changes.
export function scheduleFitAll() {
  if (state.fitFrame) return;
  state.fitFrame = requestAnimationFrame(() => {
    state.fitFrame = 0;
    fitAllVisible();
  });
}

// Sigue los cambios de modo de teclado que pide la aplicación, p. ej. pi
// activa modifyOtherKeys con CSI > 4 ; 2 m cuando no hay protocolo Kitty.
// La secuencia puede llegar partida entre dos chunks de la pty, así que se
// guarda una pequeña cola del chunk anterior.
const MODIFY_OTHER_KEYS_ON = '\x1b[>4;2m';
const MODIFY_OTHER_KEYS_OFF = '\x1b[>4;0m';
function trackKeyboardModes(pane, data) {
  const scan = pane.modeScanTail + data;
  const on = scan.lastIndexOf(MODIFY_OTHER_KEYS_ON);
  const off = scan.lastIndexOf(MODIFY_OTHER_KEYS_OFF);
  if (on !== -1 || off !== -1) pane.modifyOtherKeys = on > off;
  pane.modeScanTail = scan.slice(-(MODIFY_OTHER_KEYS_ON.length - 1));
}

export function queuePaneData(pane, data) {
  if (pane.closed) return;
  trackKeyboardModes(pane, data);
  const ws = pane.writeState;
  ws.bytes += data.length;
  pane.writeBuffer.push(data);
  dirtyPanes.add(pane);

  if (!ws.paused && ws.bytes > FLOW_HIGH_WATER && pane.ptyId) {
    ws.paused = true;
    api.pausePty(pane.ptyId);
  }

  if (writeFrame) return;
  writeFrame = requestAnimationFrame(() => {
    writeFrame = 0;
    for (const dirty of dirtyPanes) {
      dirtyPanes.delete(dirty);
      flushPaneWrites(dirty);
    }
  });
}

export function flushPaneWrites(pane) {
  if (!pane.writeBuffer.length) return;
  const data = pane.writeBuffer.join('');
  pane.writeBuffer.length = 0;
  if (pane.closed) return;

  pane.term.write(data, () => {
    pane.writeState.bytes = Math.max(0, pane.writeState.bytes - data.length);
    const ws = pane.writeState;
    if (ws.paused && ws.bytes < FLOW_LOW_WATER && !pane.closed && pane.ptyId) {
      ws.paused = false;
      api.resumePty(pane.ptyId);
    }
  });
}

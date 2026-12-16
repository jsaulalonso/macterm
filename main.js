const { app, BrowserWindow, Menu, clipboard, ipcMain, shell } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const pty = require('node-pty');

// ptyId -> { proc, owner (webContents id) }
const ptys = new Map();
let nextPtyId = 1;

/* ---------- Settings store (shared by every window) ---------- */

const SETTINGS_KEYS = new Set([
  'theme', 'fontFamily', 'fontSize', 'copyOnSelect',
  'quitOnLastTab', 'opacity', 'blurBackground', 'padding', 'cursorStyle', 'macOptionIsMeta', 'verticalTabs',
]);
let cachedSettings = null;

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function sanitizeStoredSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const clean = {};
  for (const key of SETTINGS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) clean[key] = value[key];
  }
  return clean;
}

function readSettings() {
  if (cachedSettings) return cachedSettings;
  try {
    cachedSettings = sanitizeStoredSettings(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')));
  } catch {
    cachedSettings = {};
  }
  return cachedSettings;
}

function writeSettings(value) {
  const clean = sanitizeStoredSettings(value);
  cachedSettings = clean;
  try {
    const file = settingsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
    fs.renameSync(tmp, file);
  } catch (error) {
    console.error('Failed to save settings:', error);
  }
}

ipcMain.handle('settings:get', () => readSettings());

ipcMain.on('settings:set', (event, value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  let json;
  try { json = JSON.stringify(value); } catch { return; }
  if (json.length > 64 * 1024) return;

  writeSettings(value);
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.webContents.id !== event.sender.id) {
      win.webContents.send('settings:changed', readSettings());
    }
  }
});

/* ---------- Helpers ---------- */

function openExternal(url) {
  shell.openExternal(url).catch(() => {
    // The OS may refuse to open the URL; there is nothing else to do here.
  });
}

function killAllPtys() {
  for (const [id, entry] of ptys) {
    try { entry.proc.kill(); } catch { /* ya terminó */ }
    ptys.delete(id);
  }
}

// Only the window that created a pty may write to, resize or kill it.
function ownedPty(event, id) {
  const entry = ptys.get(String(id));
  return entry && entry.owner === event.sender.id ? entry : null;
}

function sendToWindow(win, action, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('menu:action', action, payload);
}

function menuAction(label, accelerator, action, payload) {
  return {
    label,
    accelerator,
    click: (_item, win) => sendToWindow(win, action, payload),
  };
}

/* ---------- Window ---------- */

function createWindow() {
  const win = new BrowserWindow({
    width: 1020,
    height: 680,
    minWidth: 480,
    minHeight: 320,
    titleBarStyle: 'hiddenInset',
    // En macOS, el primer clic sobre una ventana inactiva solo la activa y no
    // llega al contenido. Esto entrega ese clic al renderer, para que el panel
    // (o el input) bajo el cursor reciba el foco de una sola vez.
    acceptFirstMouse: true,
    trafficLightPosition: { x: 16, y: 15 },
    transparent: true,
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const wcId = win.webContents.id;

  win.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch((error) => {
    console.error('Failed to load the renderer:', error);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) openExternal(url);
    return { action: 'deny' };
  });

  // Never let the renderer navigate away from the app shell.
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^https?:/i.test(url)) openExternal(url);
  });

  win.webContents.on('context-menu', (_event, params) => {
    const template = [];

    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      template.push(
        { label: 'Open Link', click: () => openExternal(params.linkURL) },
        { type: 'separator' },
      );
    }

    template.push(
      { role: 'copy', enabled: Boolean(params.selectionText) },
      { role: 'paste' },
      { role: 'selectAll' },
      { type: 'separator' },
      { label: 'New Tab', click: () => sendToWindow(win, 'new-tab') },
      { label: 'Split Right', click: () => sendToWindow(win, 'split-right') },
      { label: 'Split Down', click: () => sendToWindow(win, 'split-down') },
      { type: 'separator' },
      { label: 'Clear', click: () => sendToWindow(win, 'clear') },
      { label: 'Close Pane', click: () => sendToWindow(win, 'close-pane') },
    );

    Menu.buildFromTemplate(template).popup({ window: win });
  });

  win.on('closed', () => {
    for (const [id, entry] of ptys) {
      if (entry.owner === wcId) {
        try { entry.proc.kill(); } catch { /* ya terminó */ }
        ptys.delete(id);
      }
    }
  });

  return win;
}

// Focus an existing window or create exactly one. Used by startup, the dock
// icon and second-instance, which can otherwise race and open two windows.
function focusOrCreateWindow() {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
    return;
  }
  if (app.isReady()) {
    createWindow();
  } else {
    app.whenReady().then(() => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  }
}

/* ---------- PTY IPC ---------- */

ipcMain.handle('pty:create', (event, opts = {}) => {
  const sender = event.sender;
  if (sender.isDestroyed()) throw new Error('The window is already closed');

  const options = opts && typeof opts === 'object' ? opts : {};
  const cols = Math.max(2, Math.floor(Number(options.cols)) || 80);
  const rows = Math.max(2, Math.floor(Number(options.rows)) || 24);
  const cwd = typeof options.cwd === 'string' && options.cwd ? options.cwd : os.homedir();

  // The renderer generates the id so it can register the pane before any
  // data/exit event for this pty can arrive.
  const id = typeof options.id === 'string' && options.id ? options.id : String(nextPtyId++);
  if (ptys.has(id)) throw new Error(`Duplicate terminal id: ${id}`);

  let proc;
  try {
    proc = pty.spawn(process.env.SHELL || '/bin/zsh', ['-l'], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        TERM_PROGRAM: 'macterm',
      },
    });
  } catch (error) {
    throw new Error(`Could not start shell: ${error.message}`);
  }

  // The window may have been closed while spawning: do not leak the child.
  if (sender.isDestroyed()) {
    try { proc.kill(); } catch { /* nothing to clean up */ }
    throw new Error('The window is already closed');
  }

  ptys.set(id, { proc, owner: sender.id });

  proc.onData((data) => {
    if (!sender.isDestroyed()) sender.send('pty:data', id, data);
  });

  proc.onExit(({ exitCode }) => {
    ptys.delete(id);
    if (!sender.isDestroyed()) sender.send('pty:exit', id, exitCode);
  });

  return id;
});

ipcMain.on('pty:write', (event, id, data) => {
  const entry = ownedPty(event, id);
  if (!entry || typeof data !== 'string') return;
  try { entry.proc.write(data); } catch { /* pty terminado */ }
});

// Flow control: the renderer pauses the pty when xterm cannot keep up.
ipcMain.on('pty:pause', (event, id) => {
  const entry = ownedPty(event, id);
  if (entry) { try { entry.proc.pause(); } catch { /* pty terminado */ } }
});

ipcMain.on('pty:resume', (event, id) => {
  const entry = ownedPty(event, id);
  if (entry) { try { entry.proc.resume(); } catch { /* pty terminado */ } }
});

ipcMain.on('pty:resize', (event, id, cols, rows) => {
  const entry = ownedPty(event, id);
  const c = Math.floor(Number(cols));
  const r = Math.floor(Number(rows));
  if (!entry || !Number.isFinite(c) || !Number.isFinite(r) || c < 2 || r < 2) return;
  try { entry.proc.resize(c, r); } catch { /* pty terminado */ }
});

ipcMain.on('shell:open-external', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) openExternal(url);
});

ipcMain.on('app:quit', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  // With multiple windows open, closing the last tab only closes that window.
  if (win && !win.isDestroyed() && BrowserWindow.getAllWindows().length > 1) win.close();
  else app.quit();
});

const VIBRANCY_MATERIALS = new Set([
  'appearance-based', 'titlebar', 'selection', 'menu', 'popover', 'sidebar', 'header',
  'sheet', 'window', 'hud', 'fullscreen-ui', 'tooltip', 'content', 'under-window', 'under-page',
]);

ipcMain.on('window:set-vibrancy', (event, material) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  win.setVibrancy(typeof material === 'string' && VIBRANCY_MATERIALS.has(material) ? material : null);
});

ipcMain.on('clipboard:write', (_event, text) => {
  if (typeof text === 'string' && text) clipboard.writeText(text);
});

ipcMain.on('pty:kill', (event, id) => {
  const entry = ownedPty(event, id);
  if (!entry) return;
  try { entry.proc.kill(); } catch { /* ya terminó */ }
  ptys.delete(String(id));
});

/* ---------- Menu ---------- */

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            menuAction('Settings…', 'CmdOrCtrl+,', 'settings'),
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: () => createWindow() },
        menuAction('New Tab', 'CmdOrCtrl+T', 'new-tab'),
        ...(isMac ? [] : [
          { type: 'separator' },
          menuAction('Settings…', 'CmdOrCtrl+,', 'settings'),
        ]),
        { type: 'separator' },
        menuAction('Close Tab or Pane', 'CmdOrCtrl+W', 'close-pane'),
        { role: 'close', label: 'Close Window', accelerator: 'Shift+CmdOrCtrl+W' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        menuAction('Find…', 'CmdOrCtrl+F', 'find'),
        menuAction('Find Next', 'CmdOrCtrl+G', 'find-next'),
        menuAction('Find Previous', 'Shift+CmdOrCtrl+G', 'find-prev'),
        { type: 'separator' },
        menuAction('Clear Terminal', 'CmdOrCtrl+K', 'clear'),
        menuAction('Zoom Pane', 'Shift+CmdOrCtrl+Enter', 'toggle-zoom'),
        { type: 'separator' },
        menuAction('Increase Font Size', 'CmdOrCtrl+=', 'font-increase'),
        menuAction('Decrease Font Size', 'CmdOrCtrl+-', 'font-decrease'),
        menuAction('Reset Font Size', 'CmdOrCtrl+0', 'font-reset'),
        { type: 'separator' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }]
          : [{ type: 'separator' }, { role: 'close' }]),
      ],
    },
    {
      label: 'Tabs',
      submenu: [
        ...Array.from({ length: 9 }, (_, i) => (
          menuAction(`Tab ${i + 1}`, `CmdOrCtrl+${i + 1}`, 'select-tab', i)
        )),
        { type: 'separator' },
        menuAction('Rename Tab…', 'Shift+CmdOrCtrl+R', 'rename-tab'),
        { type: 'separator' },
        menuAction('Split Right', 'CmdOrCtrl+D', 'split-right'),
        menuAction('Split Down', 'Shift+CmdOrCtrl+D', 'split-down'),
        { type: 'separator' },
        menuAction('Focus Pane Left', 'CmdOrCtrl+Alt+Left', 'navigate-pane', 'left'),
        menuAction('Focus Pane Right', 'CmdOrCtrl+Alt+Right', 'navigate-pane', 'right'),
        menuAction('Focus Pane Up', 'CmdOrCtrl+Alt+Up', 'navigate-pane', 'up'),
        menuAction('Focus Pane Down', 'CmdOrCtrl+Alt+Down', 'navigate-pane', 'down'),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : []),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- Lifecycle ---------- */

// Una sola instancia por userData: evita que dos procesos escriban a la vez.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', focusOrCreateWindow);

  app.whenReady()
    .then(() => {
      buildMenu();
      focusOrCreateWindow();
      app.on('activate', focusOrCreateWindow);
    })
    .catch((error) => {
      console.error('Failed to start macterm:', error);
      app.quit();
    });

  // Covers quit paths where a window's 'closed' event may not run first.
  app.on('before-quit', killAllPtys);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

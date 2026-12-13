const { app, BrowserWindow, Menu, clipboard, ipcMain, shell } = require('electron');
const path = require('node:path');
const os = require('node:os');
const pty = require('node-pty');

// ptyId -> { proc, owner (webContents id) }
const ptys = new Map();
let nextPtyId = 1;

function createWindow() {
  const win = new BrowserWindow({
    width: 1020,
    height: 680,
    minWidth: 480,
    minHeight: 320,
    titleBarStyle: 'hiddenInset',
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

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => {
    for (const [id, entry] of ptys) {
      if (entry.owner === wcId) {
        try { entry.proc.kill(); } catch { /* ya terminó */ }
        ptys.delete(id);
      }
    }
  });
}

ipcMain.handle('pty:create', (event, opts = {}) => {
  const proc = pty.spawn(process.env.SHELL || '/bin/zsh', ['-l'], {
    name: 'xterm-256color',
    cols: Math.max(2, Math.floor(opts.cols) || 80),
    rows: Math.max(2, Math.floor(opts.rows) || 24),
    cwd: opts.cwd || os.homedir(),
    env: {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'macterm',
    },
  });

  const id = String(nextPtyId++);
  const sender = event.sender;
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

ipcMain.on('pty:write', (_event, id, data) => {
  const entry = ptys.get(String(id));
  if (entry) entry.proc.write(data);
});

ipcMain.on('pty:resize', (_event, id, cols, rows) => {
  const entry = ptys.get(String(id));
  const c = Math.floor(cols);
  const r = Math.floor(rows);
  if (entry && c > 1 && r > 1) {
    try { entry.proc.resize(c, r); } catch { /* pty terminado */ }
  }
});

ipcMain.on('shell:open-external', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.on('app:quit', () => app.quit());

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

ipcMain.on('pty:kill', (_event, id) => {
  const entry = ptys.get(String(id));
  if (entry) {
    try { entry.proc.kill(); } catch { /* ya terminó */ }
    ptys.delete(String(id));
  }
});

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }]
          : [{ type: 'separator' }, { role: 'close' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Una sola instancia: evita que dos procesos compartan userData a la vez.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    } else {
      createWindow();
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

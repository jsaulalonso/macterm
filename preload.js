const { contextBridge, ipcRenderer } = require('electron');

// Subscribe to a main-process channel and return an unsubscribe function.
function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('terminalAPI', {
  createPty: (opts) => ipcRenderer.invoke('pty:create', opts),
  writePty: (id, data) => ipcRenderer.send('pty:write', id, data),
  resizePty: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
  pausePty: (id) => ipcRenderer.send('pty:pause', id),
  resumePty: (id) => ipcRenderer.send('pty:resume', id),
  killPty: (id) => ipcRenderer.send('pty:kill', id),
  writeClipboard: (text) => ipcRenderer.send('clipboard:write', text),
  quitApp: () => ipcRenderer.send('app:quit'),
  openExternal: (url) => ipcRenderer.send('shell:open-external', url),
  setVibrancy: (material) => ipcRenderer.send('window:set-vibrancy', material),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.send('settings:set', settings),
  onPtyData: (cb) => subscribe('pty:data', cb),
  onPtyExit: (cb) => subscribe('pty:exit', cb),
  onMenuAction: (cb) => subscribe('menu:action', cb),
  onSettingsChanged: (cb) => subscribe('settings:changed', cb),
});

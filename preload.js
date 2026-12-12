const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('terminalAPI', {
  createPty: (opts) => ipcRenderer.invoke('pty:create', opts),
  writePty: (id, data) => ipcRenderer.send('pty:write', id, data),
  resizePty: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
  killPty: (id) => ipcRenderer.send('pty:kill', id),
  writeClipboard: (text) => ipcRenderer.send('clipboard:write', text),
  quitApp: () => ipcRenderer.send('app:quit'),
  setVibrancy: (enabled) => ipcRenderer.send('window:set-vibrancy', enabled),
  onPtyData: (cb) => ipcRenderer.on('pty:data', (_event, id, data) => cb(id, data)),
  onPtyExit: (cb) => ipcRenderer.on('pty:exit', (_event, id, code) => cb(id, code)),
});

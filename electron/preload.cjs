const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xoder', {
  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('window-state', handler);
    return () => ipcRenderer.removeListener('window-state', handler);
  },

  // File system
  listDir: (dirPath) => ipcRenderer.invoke('fs:listDir', dirPath),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
  createFile: (filePath) => ipcRenderer.invoke('fs:createFile', filePath),
  createFolder: (dirPath) => ipcRenderer.invoke('fs:createFolder', dirPath),
  deletePath: (targetPath) => ipcRenderer.invoke('fs:delete', targetPath),
  rename: (oldPath, newPath) => ipcRenderer.invoke('fs:rename', oldPath, newPath),
  exists: (targetPath) => ipcRenderer.invoke('fs:exists', targetPath),
  selectFolder: () => ipcRenderer.invoke('fs:selectFolder'),
  selectFile: () => ipcRenderer.invoke('fs:selectFile'),
  selectFiles: () => ipcRenderer.invoke('fs:selectFiles'),

  // Shell
  exec: (command, cwd, shellType, requestId) => ipcRenderer.invoke('shell:exec', command, cwd, shellType, requestId),
  killExec: (requestId) => ipcRenderer.invoke('shell:kill', requestId),
  onExecOutput: (cb) => {
    const handler = (_e, event) => cb(event);
    ipcRenderer.on('shell:output', handler);
    return () => ipcRenderer.removeListener('shell:output', handler);
  },
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  startTerminal: (terminalId, shellType, cwd) => ipcRenderer.invoke('terminal:start', terminalId, shellType, cwd),
  writeTerminal: (terminalId, data) => ipcRenderer.invoke('terminal:write', terminalId, data),
  closeTerminal: (terminalId) => ipcRenderer.invoke('terminal:close', terminalId),
  onTerminalOutput: (cb) => { const handler = (_e, event) => cb(event); ipcRenderer.on('terminal:output', handler); return () => ipcRenderer.removeListener('terminal:output', handler); },
  openBrowserWindow: () => ipcRenderer.invoke('browser:open-window'),
  onBrowserNewTab: (cb) => {
    const handler = (_e, url) => cb(url);
    ipcRenderer.on('browser:new-tab', handler);
    return () => ipcRenderer.removeListener('browser:new-tab', handler);
  },

  // Local SQLite-backed application storage
  storageGet: (key) => ipcRenderer.invoke('storage:get', key),
  storageSet: (key, value) => ipcRenderer.invoke('storage:set', key, value),

  // App helpers
  getPath: (name) => ipcRenderer.invoke('app:getPath', name),
  resetApp: () => ipcRenderer.invoke('app:reset'),

  // Platform info
  platform: process.platform,
  isElectron: true,
});

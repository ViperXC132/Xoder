const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');
const { spawn } = require('child_process');
const runningCommands = new Map();

let mainWindow = null;

// Keep one application instance and let Chromium's built-in background throttling
// reduce idle CPU use. Renderer/GPU processes are managed by Electron itself.
const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) app.quit();
app.setAppUserModelId('com.xoder.app');
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

function iconPath() {
  const candidates = [
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, '../build/icon.png'),
    path.join(__dirname, '../build/icon.svg'),
  ];
  for (const p of candidates) {
    if (fsSync.existsSync(p)) return p;
  }
  return undefined;
}

function createWindow() {
  const winOpts = {
    width: 1440,
    height: 920,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0d0d14',
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  };
  const icon = iconPath();
  if (icon) winOpts.icon = icon;

  mainWindow = new BrowserWindow(winOpts);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Route links opened by embedded pages into Xoder's own tab strip.
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    // Background tabs should yield CPU while another tab is active.
    guest.setBackgroundThrottling(true);
    guest.setWindowOpenHandler(({ url }) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('browser:new-tab', url);
      }
      return { action: 'deny' };
    });
  });

  mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state', { maximized: false });
  });
}

ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.handle('window:close', () => mainWindow?.close());
ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

ipcMain.handle('fs:listDir', async (_e, dirPath) => {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const items = await Promise.all(
      entries.map(async (ent) => {
        const full = path.join(dirPath, ent.name);
        let size = 0;
        let mtime = null;
        try {
          const st = await fs.stat(full);
          size = st.size;
          mtime = st.mtimeMs;
        } catch {}
        return {
          name: ent.name,
          path: full,
          isDirectory: ent.isDirectory(),
          isFile: ent.isFile(),
          size,
          mtime,
        };
      })
    );
    items.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return { ok: true, items };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  try {
    return { ok: true, content: await fs.readFile(filePath, 'utf8') };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:writeFile', async (_e, filePath, content) => {
  try {
    await fs.writeFile(filePath, content, 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:createFile', async (_e, filePath) => {
  try {
    await fs.writeFile(filePath, '', { flag: 'wx' });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:createFolder', async (_e, dirPath) => {
  try {
    await fs.mkdir(dirPath, { recursive: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:delete', async (_e, targetPath) => {
  try {
    const st = await fs.stat(targetPath);
    if (st.isDirectory()) await fs.rm(targetPath, { recursive: true, force: true });
    else await fs.unlink(targetPath);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:rename', async (_e, oldPath, newPath) => {
  try {
    await fs.rename(oldPath, newPath);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fs:exists', async (_e, targetPath) => {
  try {
    await fs.access(targetPath);
    return { ok: true, exists: true };
  } catch {
    return { ok: true, exists: false };
  }
});

ipcMain.handle('fs:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (result.canceled || !result.filePaths.length) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

ipcMain.handle('fs:selectFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'] });
  if (result.canceled || !result.filePaths.length) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

ipcMain.handle('shell:exec', (_e, command, cwd, shellType = 'cmd', requestId) => {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const options = { cwd: cwd || process.cwd(), windowsHide: true, detached: !isWin };
    const launch = (useWindowsPowerShell = false) => {
      if (isWin && (shellType === 'pwsh' || shellType === 'powershell')) {
        return spawn(useWindowsPowerShell ? 'powershell.exe' : 'pwsh.exe',
          ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', String(command)], options);
      }
      if (isWin) return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', String(command)], options);
      return spawn('/bin/bash', ['-lc', String(command)], options);
    };

    let child = launch(false);
    let activeChild = child;
    if (requestId) runningCommands.set(requestId, child);
    let stdout = '';
    let stderr = '';
    const maxOutput = 1024 * 1024;
    const append = (current, chunk) => (current + chunk.toString()).slice(-maxOutput);
    const sendOutput = (stream, chunk) => {
      const text = chunk.toString();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('shell:output', { requestId, stream, text });
      }
      if (stream === 'stdout') stdout = append(stdout, chunk);
      else stderr = append(stderr, chunk);
    };
    child.stdout?.on('data', (chunk) => sendOutput('stdout', chunk));
    child.stderr?.on('data', (chunk) => sendOutput('stderr', chunk));
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (requestId) runningCommands.delete(requestId);
      resolve({ ...result, stdout, stderr });
    };
    child.once('error', (err) => {
      if (!settled && isWin && (shellType === 'pwsh' || shellType === 'powershell') && err.code === 'ENOENT') {
        child = launch(true);
        activeChild = child;
        if (requestId) runningCommands.set(requestId, child);
        child.stdout?.on('data', (chunk) => sendOutput('stdout', chunk));
        child.stderr?.on('data', (chunk) => sendOutput('stderr', chunk));
        child.once('error', (fallbackError) => finish({ ok: false, code: 1, stderr: stderr || fallbackError.message }));
        child.once('close', (code) => { if (activeChild === child) finish({ ok: code === 0, code: code ?? 1 }); });
        return;
      }
      finish({ ok: false, code: 1, stderr: stderr || err.message });
    });
    const initialChild = child;
    child.once('close', (code) => { if (activeChild === initialChild) finish({ ok: code === 0, code: code ?? 1 }); });
  });
});

ipcMain.handle('shell:kill', (_e, requestId) => {
  const child = runningCommands.get(requestId);
  if (!child) return { ok: false };
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else if (child.pid) {
      process.kill(-child.pid, 'SIGTERM');
    }
    child.kill();
    return { ok: true };
  } catch {
    try { child.kill('SIGKILL'); } catch {}
    return { ok: false };
  }
});

ipcMain.handle('shell:openExternal', async (_e, url) => {
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('app:getPath', async (_e, name) => {
  try {
    return { ok: true, path: app.getPath(name) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

if (hasSingleInstance) app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

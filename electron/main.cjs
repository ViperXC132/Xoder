const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0d0d14',
    frame: false,                 // custom titlebar
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    show: false,                  // show after ready-to-show for clean start
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,             // needed for some FS ops in preload path
    },
  });

  // Smooth show
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Load the built app
  const isDev = !app.isPackaged;
  if (isDev) {
    // During development you can also point to Vite if needed
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Window state events for titlebar buttons
  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state', { maximized: false });
  });
}

// ─── Window controls ───────────────────────────────────────────────────────
ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.handle('window:close', () => mainWindow?.close());
ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

// ─── File system ───────────────────────────────────────────────────────────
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
    // folders first, then alpha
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
    const content = await fs.readFile(filePath, 'utf8');
    return { ok: true, content };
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
    await fs.writeFile(filePath, '', { flag: 'wx' }); // fail if exists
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
    if (st.isDirectory()) {
      await fs.rm(targetPath, { recursive: true, force: true });
    } else {
      await fs.unlink(targetPath);
    }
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
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

ipcMain.handle('fs:selectFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
  });
  if (result.canceled || !result.filePaths.length) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

// ─── Shell / Terminal ──────────────────────────────────────────────────────
ipcMain.handle('shell:exec', async (_e, command, cwd, shellType = 'cmd') => {
  try {
    const isWin = process.platform === 'win32';
    let finalCmd = command;
    let options = {
      cwd: cwd || process.cwd(),
      maxBuffer: 10 * 1024 * 1024, // 10 MB
      windowsHide: true,
    };

    if (isWin) {
      if (shellType === 'pwsh' || shellType === 'powershell') {
        options.shell = 'powershell.exe';
        // PowerShell prefers -Command
        finalCmd = command;
      } else {
        options.shell = 'cmd.exe';
      }
    } else {
      options.shell = '/bin/bash';
    }

    const { stdout, stderr } = await execAsync(finalCmd, options);
    return {
      ok: true,
      stdout: stdout?.toString() || '',
      stderr: stderr?.toString() || '',
      code: 0,
    };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout?.toString() || '',
      stderr: err.stderr?.toString() || err.message,
      code: err.code ?? 1,
    };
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

// ─── App lifecycle ─────────────────────────────────────────────────────────
app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const runningCommands = new Map();
const terminalProcesses = new Map();

function terminateProcess(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else if (child.pid) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
    } else {
      child.kill();
    }
  } catch {
    try { child.kill('SIGKILL'); } catch {}
  }
}

function stopWorkspaceProcesses() {
  for (const [id, child] of runningCommands) {
    runningCommands.delete(id);
    terminateProcess(child);
  }
  for (const [id, record] of terminalProcesses) {
    terminalProcesses.delete(id);
    terminateProcess(record.child);
  }
}

let mainWindow = null;
let browserWindow = null;

let database = null;

function initializeDatabase() {
  const dbPath = path.join(app.getPath('userData'), 'xoder.sqlite');
  fsSync.mkdirSync(path.dirname(dbPath), { recursive: true });
  database = new Database(dbPath);
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.exec(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      workspace_path TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      payload TEXT NOT NULL,
      FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_session_order ON messages(session_id, ordinal);
  `);
}

function persistStoredValue(key, value) {
  if (!database) throw new Error('Local database is not available');
  const now = Date.now();
  const write = database.transaction(() => {
    database.prepare(`
      INSERT INTO app_state(key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, value, now);

    if (key === 'xoder.sessions.v3') {
      const sessions = JSON.parse(value);
      if (!Array.isArray(sessions)) throw new Error('Session data must be an array');
      const upsert = database.prepare(`
        INSERT INTO sessions(id, title, workspace_path, created_at, updated_at, pinned, archived, payload)
        VALUES (@id, @title, @workspace_path, @created_at, @updated_at, @pinned, @archived, @payload)
        ON CONFLICT(id) DO UPDATE SET
          title=excluded.title, workspace_path=excluded.workspace_path,
          updated_at=excluded.updated_at, pinned=excluded.pinned,
          archived=excluded.archived, payload=excluded.payload
      `);
      const insertMessage = database.prepare(
        'INSERT INTO messages(session_id, ordinal, payload) VALUES (?, ?, ?)'
      );
      const keep = new Set();
      for (const session of sessions) {
        if (!session || typeof session.id !== 'string') continue;
        keep.add(session.id);
        const createdAt = Number(session.createdAt) || now;
        upsert.run({
          id: session.id,
          title: String(session.title || 'New session').slice(0, 80),
          workspace_path: typeof session.workspacePath === 'string' ? session.workspacePath : null,
          created_at: createdAt,
          updated_at: Number(session.updatedAt) || now,
          pinned: session.pinned ? 1 : 0,
          archived: session.archived ? 1 : 0,
          payload: JSON.stringify(session)
        });
        database.prepare('DELETE FROM messages WHERE session_id = ?').run(session.id);
        (Array.isArray(session.messages) ? session.messages : []).forEach((message, index) => {
          insertMessage.run(session.id, index, JSON.stringify(message));
        });
      }
      const existing = database.prepare('SELECT id FROM sessions').all();
      const remove = database.prepare('DELETE FROM sessions WHERE id = ?');
      for (const row of existing) if (!keep.has(row.id)) remove.run(row.id);
    }
  });
  write();
}

ipcMain.handle('storage:get', (_event, key) => {
  try {
    if (!database) return { ok: false, error: 'Local database is unavailable' };
    const row = database.prepare('SELECT value FROM app_state WHERE key = ?').get(String(key));
    return { ok: true, value: row ? row.value : null };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('storage:set', (_event, key, value) => {
  try {
    persistStoredValue(String(key), String(value));
    return { ok: true };
  } catch (error) {
    console.error('[Xoder storage]', error);
    return { ok: false, error: error.message };
  }
});

// Reset means a real clean restart, not just a renderer state update.
ipcMain.handle('app:reset', () => {
  try {
    stopWorkspaceProcesses();
    if (database) {
      const reset = database.transaction(() => {
        database.prepare('DELETE FROM messages').run();
        database.prepare('DELETE FROM sessions').run();
        database.prepare('DELETE FROM app_state').run();
      });
      reset();
    }
    app.relaunch();
    setImmediate(() => app.exit(0));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});


// Keep one application instance and let Chromium's built-in background throttling
// reduce idle CPU use. Renderer/GPU processes are managed by Electron itself.
const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) app.quit();
app.setAppUserModelId('com.xoder.app');
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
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

function createBrowserWindow() {
  if (browserWindow && !browserWindow.isDestroyed()) {
    if (browserWindow.isMinimized()) browserWindow.restore();
    browserWindow.show();
    browserWindow.focus();
    return browserWindow;
  }

  const options = {
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#0d0d14',
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    show: false,
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  };
  if (!options.icon) delete options.icon;
  browserWindow = new BrowserWindow(options);
  browserWindow.setFullScreenable(false);
  browserWindow.setMenuBarVisibility(false);

  browserWindow.once('ready-to-show', () => {
    if (browserWindow && !browserWindow.isDestroyed()) {
      browserWindow.show();
      browserWindow.focus();
    }
  });
  browserWindow.on('closed', () => { browserWindow = null; });
  browserWindow.on('maximize', () => {
    if (browserWindow && !browserWindow.isDestroyed()) browserWindow.webContents.send('window-state', { maximized: true });
  });
  browserWindow.on('unmaximize', () => {
    if (browserWindow && !browserWindow.isDestroyed()) browserWindow.webContents.send('window-state', { maximized: false });
  });
  browserWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  browserWindow.webContents.on('did-attach-webview', (_event, guest) => {
    guest.setBackgroundThrottling(true);
    guest.setWindowOpenHandler(({ url }) => {
      if (browserWindow && !browserWindow.isDestroyed()) browserWindow.webContents.send('browser:new-tab', url);
      return { action: 'deny' };
    });
  });
  browserWindow.loadFile(path.join(__dirname, '../dist/index.html'), { query: { window: 'browser' } });
  return browserWindow;
}

ipcMain.handle('browser:open-window', () => {
  try {
    createBrowserWindow();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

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
  // Keep the maximized window inside the Windows work area so the taskbar remains visible.
  mainWindow.setFullScreenable(false);
  mainWindow.setMenuBarVisibility(false);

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

  mainWindow.on('closed', () => {
    mainWindow = null;
    stopWorkspaceProcesses();
  });

  mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state', { maximized: false });
  });
}

function windowFromEvent(event) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow;
}

ipcMain.handle('window:minimize', (event) => windowFromEvent(event)?.minimize());
ipcMain.handle('window:maximize', (event) => {
  const win = windowFromEvent(event);
  if (win?.isMaximized()) win.unmaximize();
  else win?.maximize();
});
ipcMain.handle('window:close', (event) => windowFromEvent(event)?.close());
ipcMain.handle('window:isMaximized', (event) => windowFromEvent(event)?.isMaximized() ?? false);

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

ipcMain.handle('fs:selectFiles', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', 'multiSelections'] });
    if (result.canceled || !result.filePaths.length) return { ok: true, files: [] };
    const files = [];
    for (const filePath of result.filePaths.slice(0, 10)) {
      const stat = await fs.stat(filePath);
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) continue;
      const name = path.basename(filePath);
      const ext = path.extname(name).toLowerCase();
      const mimeTypes = { '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp', '.txt':'text/plain', '.md':'text/markdown', '.json':'application/json', '.js':'text/javascript', '.jsx':'text/javascript', '.ts':'text/plain', '.tsx':'text/plain', '.css':'text/css', '.html':'text/html', '.xml':'application/xml', '.yml':'text/yaml', '.yaml':'text/yaml', '.py':'text/x-python', '.cs':'text/plain', '.java':'text/plain', '.c':'text/plain', '.cpp':'text/plain', '.h':'text/plain', '.sql':'text/plain', '.sh':'text/plain', '.bat':'text/plain', '.ps1':'text/plain', '.log':'text/plain', '.csv':'text/csv' };
      const mimeType = mimeTypes[ext] || 'application/octet-stream';
      const data = await fs.readFile(filePath);
      files.push({ name, path: filePath, mimeType, size: stat.size, data: data.toString('base64'), text: mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/xml' || mimeType === 'text/yaml' ? data.toString('utf8') : undefined });
    }
    return { ok: true, files };
  } catch (error) { return { ok: false, error: error.message }; }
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

ipcMain.handle('terminal:start', (_event, terminalId, shellType = 'pwsh', cwd) => {
  try {
    if (typeof terminalId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(terminalId)) throw new Error('Invalid terminal id');
    if (terminalProcesses.has(terminalId)) throw new Error('Terminal already exists');
    const isWin = process.platform === 'win32';
    const workingDirectory = cwd && fsSync.existsSync(cwd) ? cwd : app.getPath('documents');
    let executable, args;
    if (isWin && shellType === 'cmd') { executable = process.env.ComSpec || 'cmd.exe'; args = ['/d', '/q', '/k']; }
    else if (isWin) { executable = 'powershell.exe'; args = ['-NoLogo', '-NoProfile', '-NoExit', '-Command', '-']; }
    else { executable = process.env.SHELL || '/bin/bash'; args = ['--noprofile', '--norc', '-i']; }
    const child = spawn(executable, args, { cwd: workingDirectory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    terminalProcesses.set(terminalId, { child, terminalId });
    const send = (stream, chunk) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('terminal:output', { terminalId, stream, text: chunk.toString() }); };
    child.stdout.on('data', (chunk) => send('stdout', chunk));
    child.stderr.on('data', (chunk) => send('stderr', chunk));
    child.once('error', (error) => { terminalProcesses.delete(terminalId); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('terminal:output', { terminalId, stream: 'stderr', text: error.message, closed: true }); });
    child.once('close', (code) => { terminalProcesses.delete(terminalId); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('terminal:output', { terminalId, stream: 'system', text: '\r\n[Process exited with code ' + (code ?? 0) + ']\r\n', closed: true }); });
    return { ok: true, pid: child.pid };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('terminal:write', (_event, terminalId, data) => {
  const record = terminalProcesses.get(terminalId);
  if (!record || record.child.killed || !record.child.stdin.writable) return { ok: false, error: 'Terminal is not running' };
  try { record.child.stdin.write(String(data)); return { ok: true }; }
  catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('terminal:close', (_event, terminalId) => {
  const record = terminalProcesses.get(terminalId);
  if (!record) return { ok: true };
  terminalProcesses.delete(terminalId);
  try { if (process.platform === 'win32' && record.child.pid) spawn('taskkill', ['/pid', String(record.child.pid), '/T', '/F'], { windowsHide: true }); else record.child.kill('SIGTERM'); }
  catch { try { record.child.kill('SIGKILL'); } catch {} }
  return { ok: true };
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

if (hasSingleInstance) app.whenReady().then(() => {
  try { initializeDatabase(); }
  catch (error) { console.error('[Xoder database initialization failed]', error); }
  createWindow();
});
app.on('before-quit', stopWorkspaceProcesses);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
});

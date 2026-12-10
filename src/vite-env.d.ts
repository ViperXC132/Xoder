/// <reference types="vite/client" />

interface XoderAPI {
  minimize: () => Promise<void>;
  maximize: () => Promise<void>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  onWindowState: (cb: (state: { maximized: boolean }) => void) => () => void;

  listDir: (dirPath: string) => Promise<{ ok: boolean; items?: any[]; error?: string }>;
  readFile: (filePath: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
  writeFile: (filePath: string, content: string) => Promise<{ ok: boolean; error?: string }>;
  createFile: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  createFolder: (dirPath: string) => Promise<{ ok: boolean; error?: string }>;
  deletePath: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
  rename: (oldPath: string, newPath: string) => Promise<{ ok: boolean; error?: string }>;
  exists: (targetPath: string) => Promise<{ ok: boolean; exists?: boolean }>;
  selectFolder: () => Promise<{ ok: boolean; path?: string }>;
  selectFile: () => Promise<{ ok: boolean; path?: string }>;
  selectFiles: () => Promise<{ ok: boolean; files?: { name: string; path: string; mimeType: string; size: number; data: string; text?: string }[]; error?: string }>;

  exec: (command: string, cwd?: string, shellType?: 'cmd' | 'pwsh' | 'powershell', requestId?: string) => Promise<{
    ok: boolean;
    stdout: string;
    stderr: string;
    code: number;
  }>;
  killExec: (requestId: string) => Promise<{ ok: boolean }>;
  onExecOutput: (cb: (event: { requestId: string; stream: 'stdout' | 'stderr'; text: string }) => void) => () => void;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  startTerminal: (terminalId: string, shellType: 'cmd' | 'pwsh', cwd: string) => Promise<{ ok: boolean; pid?: number; error?: string }>;
  writeTerminal: (terminalId: string, data: string) => Promise<{ ok: boolean; error?: string }>;
  closeTerminal: (terminalId: string) => Promise<{ ok: boolean }>;
  onTerminalOutput: (cb: (event: { terminalId: string; stream: 'stdout' | 'stderr' | 'system'; text: string; closed?: boolean }) => void) => () => void;
  openBrowserWindow: () => Promise<{ ok: boolean; error?: string }>;
  onBrowserNewTab: (cb: (url: string) => void) => () => void;
  getPath: (name: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  resetApp: () => Promise<{ ok: boolean; error?: string }>;

  storageGet: (key: string) => Promise<{ ok: boolean; value?: string | null; error?: string }>;
  storageSet: (key: string, value: string) => Promise<{ ok: boolean; error?: string }>;

  platform: string;
  isElectron: boolean;
}

declare global {
  interface Window {
    xoder?: XoderAPI;
  }
}

export {};

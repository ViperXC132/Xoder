/** Tool definitions + executor for the Xoder agent */

// Track live shell commands independently of AbortSignal so Stop can issue
// an immediate process-tree kill even while the agent is awaiting tool output.
const activeCommandIds = new Set<string>();

export async function stopActiveCommands(): Promise<void> {
  const api = window.xoder;
  if (!api?.isElectron) return;
  const ids = [...activeCommandIds];
  await Promise.all(ids.map(async (id) => {
    try { await api.killExec(id); } catch { /* The process may have exited already. */ }
  }));
}

export type ToolName =
  | 'list_dir'
  | 'read_file'
  | 'write_file'
  | 'create_folder'
  | 'delete_path'
  | 'rename_path'
  | 'run_command'
  | 'get_cwd'
  | 'set_cwd';

export interface ToolCall {
  id: string;
  name: ToolName;
  args: Record<string, string>;
}

export interface ToolResult {
  id: string;
  name: ToolName;
  ok: boolean;
  output: string;
  exitCode?: number;
  durationMs?: number;
  filePath?: string;
  fileContent?: string;
  additions?: number;
  deletions?: number;
}

export const TOOL_DEFINITIONS = [
  {
    type: 'function' as const,
    function: {
      name: 'list_dir',
      description: 'List files and folders in a directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path (default: workspace)' },
        },
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'read_file',
      description: 'Read the full contents of a text file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file. Creates parent folders if needed.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path' },
          content: { type: 'string', description: 'Full file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'create_folder',
      description: 'Create a directory (and parents).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Folder path' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'delete_path',
      description: 'Delete a file or folder.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path to delete' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'rename_path',
      description: 'Rename or move a file or folder.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Current path' },
          to: { type: 'string', description: 'New path' },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'run_command',
      description: 'Run one carefully verified shell command (cmd or PowerShell). Inspect paths and environment first; avoid destructive/system commands and never guess flags or paths.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Command to execute' },
          shell: { type: 'string', enum: ['cmd', 'pwsh'], description: 'Shell' },
          cwd: { type: 'string', description: 'Optional working directory' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_cwd',
      description: 'Get current workspace path.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'set_cwd',
      description: 'Change workspace directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'New workspace path' },
        },
        required: ['path'],
      },
    },
  },
];

function resolvePath(p: string | undefined, cwd: string): string {
  if (!p || p === '.' || p === './') return cwd;
  if (/^([a-zA-Z]:[\\/]|\/)/.test(p)) return p;
  const sep = cwd.includes('\\') ? '\\' : '/';
  return cwd.replace(/[\\/]$/, '') + sep + p.replace(/^[\\/]/, '');
}

function shortName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || p;
}

function countLineChanges(previous: string, next: string): { additions: number; deletions: number } {
  const lines = (value: string) => {
    const result = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (result[result.length - 1] === '') result.pop();
    return result;
  };
  const oldLines = lines(previous);
  const newLines = lines(next);
  if (!oldLines.length) return { additions: newLines.length, deletions: 0 };
  if (!newLines.length) return { additions: 0, deletions: oldLines.length };

  // Exact LCS-based counts for typical source files, with bounded memory/time.
  if (oldLines.length * newLines.length <= 1_000_000) {
    let previousRow = new Uint32Array(newLines.length + 1);
    let currentRow = new Uint32Array(newLines.length + 1);
    for (let i = 1; i <= oldLines.length; i++) {
      for (let j = 1; j <= newLines.length; j++) {
        currentRow[j] = oldLines[i - 1] === newLines[j - 1]
          ? previousRow[j - 1] + 1
          : Math.max(previousRow[j], currentRow[j - 1]);
      }
      const swap = previousRow;
      previousRow = currentRow;
      currentRow = swap;
      currentRow.fill(0);
    }
    const unchanged = previousRow[newLines.length];
    return { additions: newLines.length - unchanged, deletions: oldLines.length - unchanged };
  }

  // Large-file fallback avoids allocating an unbounded diff matrix.
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
  return { additions: newLines.length - prefix - suffix, deletions: oldLines.length - prefix - suffix };
}

export async function executeTool(
  call: ToolCall,
  cwd: string,
  setCwd: (p: string) => void,
  signal?: AbortSignal,
  defaultShell: 'cmd' | 'pwsh' = 'cmd',
  onOutput?: (text: string) => void
): Promise<ToolResult> {
  const api = window.xoder;
  if (!api?.isElectron) {
    return { id: call.id, name: call.name, ok: false, output: 'Desktop app required' };
  }

  try {
    switch (call.name) {
      case 'get_cwd':
        return { id: call.id, name: call.name, ok: true, output: cwd };

      case 'set_cwd': {
        const p = resolvePath(call.args.path, cwd);
        const test = await api.listDir(p);
        if (!test.ok) return { id: call.id, name: call.name, ok: false, output: test.error || 'Invalid path' };
        setCwd(p);
        return { id: call.id, name: call.name, ok: true, output: `Workspace → ${shortName(p)}` };
      }

      case 'list_dir': {
        const p = resolvePath(call.args.path, cwd);
        const res = await api.listDir(p);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        const lines = (res.items || []).map((it: any) => `${it.isDirectory ? '📁' : '📄'} ${it.name}`);
        return { id: call.id, name: call.name, ok: true, output: lines.length ? lines.join('\n') : '(empty)' };
      }

      case 'read_file': {
        const p = resolvePath(call.args.path, cwd);
        const res = await api.readFile(p);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        return { id: call.id, name: call.name, ok: true, output: res.content ?? '' };
      }

      case 'write_file': {
        const p = resolvePath(call.args.path, cwd);
        const parent = p.replace(/[\\/][^\\/]+$/, '');
        if (parent && parent !== p) await api.createFolder(parent);
        const previous = await api.readFile(p);
        const existed = previous.ok;
        const nextContent = call.args.content ?? '';
        const changes = countLineChanges(existed ? previous.content ?? '' : '', nextContent);
        const res = await api.writeFile(p, nextContent);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        return {
          id: call.id,
          name: call.name,
          ok: true,
          output: `${shortName(p)} +${changes.additions} -${changes.deletions}`,
          filePath: p,
          fileContent: nextContent,
          ...changes,
        };
      }

      case 'create_folder': {
        const p = resolvePath(call.args.path, cwd);
        const res = await api.createFolder(p);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        return { id: call.id, name: call.name, ok: true, output: `Created ${shortName(p)}/` };
      }

      case 'delete_path': {
        const p = resolvePath(call.args.path, cwd);
        const res = await api.deletePath(p);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        return { id: call.id, name: call.name, ok: true, output: `Deleted ${shortName(p)}` };
      }

      case 'rename_path': {
        const from = resolvePath(call.args.from, cwd);
        const to = resolvePath(call.args.to, cwd);
        const res = await api.rename(from, to);
        if (!res.ok) return { id: call.id, name: call.name, ok: false, output: res.error || 'Failed' };
        return { id: call.id, name: call.name, ok: true, output: `${shortName(from)} → ${shortName(to)}` };
      }

      case 'run_command': {
        const command = String(call.args.command || '').trim();
        if (!command) return { id: call.id, name: call.name, ok: false, output: 'Blocked: command is empty.' };
        const dangerous = [
          /\b(format|diskpart|shutdown|restart-computer|stop-computer|reg\s+(delete|add)|bcdedit|cipher\s+\/w)\b/i,
          /\b(remove-item|rm|del|erase|rmdir|rd)\b[^\r\n]*(?:-recurse|-force|\/s|\/q|\-rf|\-r\s+\-f)/i,
          /\b(git\s+clean\s+[^\r\n]*-f|git\s+reset\s+--hard|taskkill\s+[^\r\n]*\/f)\b/i,
        ];
        if (dangerous.some((pattern) => pattern.test(command))) {
          return { id: call.id, name: call.name, ok: false, output: 'Blocked for safety: this command can cause irreversible data loss or change system state. Ask the user to confirm the exact action and scope, then use a safer, narrowly scoped alternative where possible.' };
        }
        const shell = (call.args.shell === 'pwsh' || (!call.args.shell && defaultShell === 'pwsh') ? 'pwsh' : 'cmd') as 'cmd' | 'pwsh';
        const cmdCwd = call.args.cwd ? resolvePath(call.args.cwd, cwd) : cwd;
        if (signal?.aborted) {
          return { id: call.id, name: call.name, ok: false, output: 'Command stopped.' };
        }
        const stopCommand = () => { void api.killExec(call.id); };
        signal?.addEventListener('abort', stopCommand, { once: true });
        let res: { ok: boolean; stdout: string; stderr: string; code: number };
        const startedAt = Date.now();
        const unsubscribe = api.onExecOutput?.((event) => {
          if (event.requestId === call.id) onOutput?.(event.stream === 'stderr' ? `\n[stderr]\n${event.text}` : event.text);
        });
        activeCommandIds.add(call.id);
        try {
          res = await api.exec(command, cmdCwd, shell, call.id);
        } finally {
          activeCommandIds.delete(call.id);
          unsubscribe?.();
          signal?.removeEventListener('abort', stopCommand);
        }
        const parts = [];
        if (res.stdout) parts.push(res.stdout);
        if (res.stderr) parts.push(res.stderr);
        const out = parts.join('\n').trim() || '(no output)';
        return { id: call.id, name: call.name, ok: res.ok, output: out.slice(0, 30000), exitCode: res.code, durationMs: Date.now() - startedAt };
      }

      default:
        return { id: call.id, name: call.name, ok: false, output: `Unknown tool` };
    }
  } catch (e) {
    return { id: call.id, name: call.name, ok: false, output: (e as Error).message };
  }
}

export function parseToolCallsFromMessage(msg: any): ToolCall[] {
  const calls: ToolCall[] = [];
  const tcs = msg?.tool_calls || msg?.function_call;
  if (Array.isArray(tcs)) {
    for (const tc of tcs) {
      const name = (tc.function?.name || tc.name) as ToolName;
      let args: Record<string, string> = {};
      try {
        const raw = tc.function?.arguments || tc.arguments || '{}';
        args = typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch {
        args = {};
      }
      calls.push({ id: tc.id || crypto.randomUUID(), name, args });
    }
  } else if (tcs && typeof tcs === 'object') {
    const name = tcs.name as ToolName;
    let args: Record<string, string> = {};
    try {
      args = typeof tcs.arguments === 'string' ? JSON.parse(tcs.arguments) : tcs.arguments || {};
    } catch {
      args = {};
    }
    calls.push({ id: crypto.randomUUID(), name, args });
  }
  return calls;
}

export function parseXmlToolCalls(content: string): ToolCall[] {
  const calls: ToolCall[] = [];
  const re = /<tool_call>\s*<name>([\w_]+)<\/name>\s*<arguments>([\s\S]*?)<\/arguments>\s*<\/tool_call>/gi;
  let m;
  while ((m = re.exec(content)) !== null) {
    let args: Record<string, string> = {};
    try {
      args = JSON.parse(m[2].trim());
    } catch {
      args = { raw: m[2].trim() };
    }
    calls.push({ id: crypto.randomUUID(), name: m[1] as ToolName, args });
  }
  return calls;
}

/** Human label for tool chips in the UI */
export function toolLabel(call: ToolCall, result?: ToolResult): string {
  const a = call.args;
  switch (call.name) {
    case 'write_file': return result?.ok ? result.output : `Write ${shortName(a.path || '')}`;
    case 'read_file': return `Read ${shortName(a.path || '')}`;
    case 'delete_path': return result?.ok ? `Deleted ${shortName(a.path || '')}` : `Delete ${shortName(a.path || '')}`;
    case 'create_folder': return result?.ok ? `Created ${shortName(a.path || '')}/` : `Create folder`;
    case 'list_dir': return `List ${shortName(a.path || '.') || 'workspace'}`;
    case 'run_command': return `$ ${(a.command || '').slice(0, 40)}`;
    case 'rename_path': return `${shortName(a.from || '')} → ${shortName(a.to || '')}`;
    case 'set_cwd': return `cd ${shortName(a.path || '')}`;
    case 'get_cwd': return 'cwd';
    default: return call.name;
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

type Entry = {
  name: string;
  path: string;
  isDirectory: boolean;
  isFile: boolean;
  size: number;
  mtime: number | null;
};

interface Props {
  rootPath: string;
  onOpenFile?: (path: string, content: string) => void;
  onPathChange?: (path: string) => void;
}

export default function FileExplorer({ rootPath, onOpenFile, onPathChange }: Props) {
  const [cwd, setCwd] = useState(rootPath);
  const [items, setItems] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState<'file' | 'folder' | null>(null);
  const [newName, setNewName] = useState('');
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [saving, setSaving] = useState(false);
  const refreshSequence = useRef(0);

  const isElectron = !!window.xoder?.isElectron;

  const refresh = useCallback(async (path = cwd) => {
    if (!isElectron || !window.xoder) return;
    const requestId = ++refreshSequence.current;
    setLoading(true);
    setError('');
    try {
      const res = await window.xoder.listDir(path);
      if (requestId !== refreshSequence.current) return;
      if (res.ok && res.items) {
        setItems(res.items);
        setCwd(path);
        onPathChange?.(path);
      } else {
        setError(res.error || 'Failed to list directory');
      }
    } catch (err) {
      if (requestId === refreshSequence.current) setError(err instanceof Error ? err.message : 'Failed to list directory');
    } finally {
      if (requestId === refreshSequence.current) setLoading(false);
    }
  }, [cwd, isElectron, onPathChange]);

  useEffect(() => {
    if (rootPath) refresh(rootPath);
  }, [rootPath]);

  const goUp = () => {
    const separator = cwd.includes('\\') ? '\\' : '/';
    const normalized = cwd.replace(/[\\/]+$/, '');
    if (!normalized) return;
    const index = normalized.lastIndexOf(separator);
    let parent = index < 0 ? normalized : index === 0 ? separator : normalized.slice(0, index);
    if (/^[a-zA-Z]:$/.test(parent)) parent += '\\';
    if (parent && parent !== cwd) refresh(parent);
  };

  const openEntry = async (entry: Entry) => {
    setSelected(entry.path);
    if (entry.isDirectory) {
      setEditingPath(null);
      refresh(entry.path);
    } else if (entry.isFile && window.xoder) {
      try {
        const res = await window.xoder.readFile(entry.path);
        if (!res.ok || res.content === undefined) {
          setError(res.error || 'Could not open file');
          return;
        }
        setEditingPath(entry.path);
        setEditingContent(res.content);
        setSavedContent(res.content);
        onOpenFile?.(entry.path, res.content);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open file');
      }
    }
  };

  const saveFile = async () => {
    if (!editingPath || !window.xoder || saving) return;
    setSaving(true);
    try {
      const result = await window.xoder.writeFile(editingPath, editingContent);
      if (!result.ok) setError(result.error || 'Could not save file');
      else setSavedContent(editingContent);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save file');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!window.xoder) return;
    const cleanName = newName.trim();
    if (!cleanName || cleanName === '.' || cleanName === '..' || cleanName.includes('/') || cleanName.includes('\\') || /[<>:"|?*\0]/.test(cleanName)) {
      setError('Enter a valid file or folder name without path separators.');
      return;
    }
    try {
      const full = cwd.replace(/[/\\]$/, '') + (cwd.includes('\\') ? '\\' : '/') + cleanName;
      const res = creating === 'folder'
        ? await window.xoder.createFolder(full)
        : await window.xoder.createFile(full);
      if (res.ok) {
        setCreating(null);
        setNewName('');
        refresh();
      } else {
        setError(res.error || 'Create failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    }
  };

  const handleDelete = async () => {
    if (!selected || !window.xoder) return;
    if (!confirm(`Delete ${selected}?`)) return;
    const res = await window.xoder.deletePath(selected);
    if (res.ok) {
      setSelected(null);
      refresh();
    } else {
      setError(res.error || 'Delete failed');
    }
  };

  const pickRoot = async () => {
    if (!window.xoder) return;
    const res = await window.xoder.selectFolder();
    if (res.ok && res.path) refresh(res.path);
  };

  if (!isElectron) {
    return (
      <div className="p-4 text-sm text-dim">
        File explorer is available in the desktop app.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full text-sm">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-edge/50">
        <button onClick={goUp} className="p-1.5 rounded hover:bg-edge text-dim hover:text-fog" title="Up">
          ↑
        </button>
        <button onClick={() => refresh()} className="p-1.5 rounded hover:bg-edge text-dim hover:text-fog" title="Refresh">
          ↻
        </button>
        <button onClick={pickRoot} className="p-1.5 rounded hover:bg-edge text-dim hover:text-fog" title="Open folder">
          📁
        </button>
        <div className="flex-1" />
        <button onClick={() => { setCreating('file'); setNewName(''); }} className="p-1.5 rounded hover:bg-edge text-dim hover:text-forge" title="New file">
          +
        </button>
        <button onClick={() => { setCreating('folder'); setNewName(''); }} className="p-1.5 rounded hover:bg-edge text-dim hover:text-forge" title="New folder">
          📂
        </button>
        <button onClick={handleDelete} disabled={!selected} className="p-1.5 rounded hover:bg-edge text-dim hover:text-red-400 disabled:opacity-30" title="Delete">
          ×
        </button>
      </div>

      {/* Path breadcrumb */}
      <div className="px-2 py-1 text-[11px] text-dim truncate border-b border-edge/30 font-mono" title={cwd}>
        {cwd}
      </div>

      {/* Create input */}
      <AnimatePresence>
        {creating && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-2 py-1.5 border-b border-edge/50 flex gap-1"
          >
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') setCreating(null);
              }}
              placeholder={creating === 'folder' ? 'Folder name' : 'File name'}
              className="flex-1 bg-ink border border-edge rounded px-2 py-1 text-xs"
            />
            <button onClick={handleCreate} className="px-2 py-1 bg-forge text-ink rounded text-xs font-semibold">OK</button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* List */}
      {editingPath ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {error && <div role="alert" className="px-3 py-1.5 text-xs text-red-400 border-b border-edge/40">{error}</div>}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-edge/40">
            <span className="flex-1 min-w-0 truncate text-xs font-mono text-dim" title={editingPath}>{editingPath}</span>
            <button onClick={() => void saveFile()} disabled={saving || editingContent === savedContent} className="px-3 py-1.5 rounded-md bg-forge text-ink text-xs font-semibold disabled:opacity-40">{saving ? 'Saving…' : 'Save'}</button>
            <button onClick={() => {
              if (editingContent !== savedContent && !confirm('Discard unsaved changes?')) return;
              setEditingPath(null);
            }} className="px-2 py-1.5 rounded-md text-xs text-dim hover:text-fog">Close</button>
          </div>
          <textarea value={editingContent} onChange={(event) => setEditingContent(event.target.value)} spellCheck={false} className="flex-1 min-h-0 w-full resize-none bg-[#090a0e] p-3 font-mono text-xs leading-relaxed text-fog outline-none" aria-label="File contents" />
          {editingContent !== savedContent && <div className="px-3 py-1.5 text-[10px] text-forge border-t border-edge/40">Unsaved changes</div>}
        </div>
      ) : <div className="flex-1 overflow-y-auto">
        {loading && <div className="p-3 text-dim text-xs">Loading…</div>}
        {error && <div className="p-2 text-xs text-red-400">{error}</div>}
        <AnimatePresence mode="popLayout">
          {items.map((item) => (
            <motion.button
              key={item.path}
              layout
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              onClick={() => openEntry(item)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-edge/70 transition-colors ${
                selected === item.path ? 'bg-edge text-forge' : ''
              }`}
            >
              <span className="text-base leading-none">{item.isDirectory ? '📁' : '📄'}</span>
              <span className="truncate flex-1">{item.name}</span>
            </motion.button>
          ))}
        </AnimatePresence>
        {!loading && items.length === 0 && (
          <div className="p-4 text-center text-dim text-xs">Empty folder</div>
        )}
      </div>}
    </div>
  );
}

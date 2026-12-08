import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

interface Line {
  type: 'in' | 'out' | 'err' | 'info';
  text: string;
}

interface Props {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
}

export default function Terminal({ cwd, onCwdChange }: Props) {
  const [lines, setLines] = useState<Line[]>([
    { type: 'info', text: 'Xoder Terminal — CMD & PowerShell ready' },
    { type: 'info', text: `cwd: ${cwd}` },
  ]);
  const [input, setInput] = useState('');
  const [shell, setShell] = useState<'cmd' | 'pwsh'>('cmd');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isElectron = !!window.xoder?.isElectron;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  const run = async (cmd: string) => {
    const q = cmd.trim();
    if (!q || busy || !window.xoder) return;

    setLines((l) => [...l, { type: 'in', text: `${shell}> ${q}` }]);
    setInput('');
    setHistory((h) => [q, ...h.filter((x) => x !== q)].slice(0, 50));
    setHistIdx(-1);
    setBusy(true);

    // Special local commands
    if (q === 'cls' || q === 'clear') {
      setLines([]);
      setBusy(false);
      return;
    }
    if (q.startsWith('cd ') || q === 'cd') {
      const target = q.slice(3).trim() || (await window.xoder.getPath('home')).path || cwd;
      // Try to change
      const test = await window.xoder.listDir(target);
      if (test.ok) {
        onCwdChange?.(target);
        setLines((l) => [...l, { type: 'info', text: `cwd → ${target}` }]);
      } else {
        setLines((l) => [...l, { type: 'err', text: test.error || 'Cannot change directory' }]);
      }
      setBusy(false);
      return;
    }

    const res = await window.xoder.exec(q, cwd, shell);
    if (res.stdout) setLines((l) => [...l, { type: 'out', text: res.stdout }]);
    if (res.stderr) setLines((l) => [...l, { type: 'err', text: res.stderr }]);
    if (!res.ok && !res.stdout && !res.stderr) {
      setLines((l) => [...l, { type: 'err', text: `Command failed (code ${res.code})` }]);
    }
    setBusy(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run(input);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(histIdx + 1, history.length - 1);
      setHistIdx(next);
      setInput(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setInput('');
      } else {
        const next = histIdx - 1;
        setHistIdx(next);
        setInput(history[next]);
      }
    }
  };

  if (!isElectron) {
    return (
      <div className="p-4 text-sm text-dim h-full flex items-center justify-center">
        Terminal requires the desktop app.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#0a0a10] font-mono text-sm" onClick={() => inputRef.current?.focus()}>
      {/* Shell switcher */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-edge/40 text-xs">
        <span className="text-dim">Shell:</span>
        <button
          onClick={() => setShell('cmd')}
          className={`px-2 py-0.5 rounded ${shell === 'cmd' ? 'bg-forge/20 text-forge' : 'text-dim hover:text-fog'}`}
        >
          CMD
        </button>
        <button
          onClick={() => setShell('pwsh')}
          className={`px-2 py-0.5 rounded ${shell === 'pwsh' ? 'bg-forge/20 text-forge' : 'text-dim hover:text-fog'}`}
        >
          PowerShell
        </button>
        <span className="ml-auto text-dim truncate max-w-[40%]" title={cwd}>{cwd}</span>
      </div>

      {/* Output */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {lines.map((line, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className={
              line.type === 'in' ? 'text-forge' :
              line.type === 'err' ? 'text-red-400' :
              line.type === 'info' ? 'text-dim' :
              'text-fog/90 whitespace-pre-wrap'
            }
          >
            {line.text}
          </motion.div>
        ))}
        {busy && (
          <div className="flex gap-1 items-center text-dim">
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-forge"
                animate={{ opacity: [0.3, 1, 0.3] }}
                transition={{ repeat: Infinity, duration: 0.8, delay: i * 0.15 }}
              />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div className="flex items-center gap-2 px-3 py-2 border-t border-edge/40">
        <span className="text-forge shrink-0">{shell}{'>'}</span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={busy}
          className="flex-1 bg-transparent outline-none text-fog placeholder:text-dim/50"
          placeholder="Type a command…"
          autoFocus
        />
      </div>
    </div>
  );
}

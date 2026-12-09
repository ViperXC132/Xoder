import { useCallback, useEffect, useRef, useState } from 'react';

type Shell = 'cmd' | 'pwsh';
type TerminalLine = { stream: 'stdin' | 'stdout' | 'stderr' | 'system'; text: string };
type TerminalTab = { id: string; shell: Shell; title: string; lines: TerminalLine[]; history: string[]; alive: boolean };
interface Props { cwd: string; onCwdChange?: (cwd: string) => void; active?: boolean; }
const makeId = () => 'terminal-' + crypto.randomUUID();

export default function Terminal({ cwd, active = false }: Props) {
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [activeId, setActiveId] = useState('');
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [starting, setStarting] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef<TerminalTab[]>([]);
  const startingRef = useRef(false);
  tabsRef.current = tabs;

  const patchTab = useCallback((id: string, patch: Partial<TerminalTab>) => {
    setTabs((current) => current.map((tab) => tab.id === id ? { ...tab, ...patch } : tab));
  }, []);
  const appendLine = useCallback((id: string, line: TerminalLine) => {
    setTabs((current) => current.map((tab) => tab.id === id ? { ...tab, lines: [...tab.lines, line].slice(-5000) } : tab));
  }, []);

  const createTab = useCallback(async (shell: Shell = 'pwsh') => {
    const api = window.xoder;
    if (!api?.startTerminal || startingRef.current) return;
    startingRef.current = true;
    const id = makeId();
    setStarting(true);
    let result: { ok: boolean; error?: string };
    try {
      result = await api.startTerminal(id, shell, cwd);
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : 'Could not start shell.' };
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
    const title = shell === 'cmd' ? 'Command Prompt' : 'PowerShell';
    const line: TerminalLine = result.ok
      ? { stream: 'system', text: 'Xoder terminal · ' + cwd }
      : { stream: 'stderr', text: result.error || 'Could not start shell.' };
    setTabs((current) => [...current, { id, shell, title, lines: [line], history: [], alive: result.ok }]);
    setActiveId(id);
    setInput('');
    setHistoryIndex(-1);
  }, [cwd]);

  useEffect(() => {
    const api = window.xoder;
    if (!api?.onTerminalOutput) return;
    const unsubscribe = api.onTerminalOutput((event) => {
      appendLine(event.terminalId, { stream: event.stream, text: event.text });
      if (event.closed) patchTab(event.terminalId, { alive: false });
    });
    if (active && !tabsRef.current.length) void createTab('pwsh');
    return () => unsubscribe();
  }, [active, appendLine, createTab, patchTab]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'auto' }); }, [tabs, activeId]);
  const active = tabs.find((tab) => tab.id === activeId) || tabs[0];

  const closeTab = async (id: string) => {
    await window.xoder?.closeTerminal(id);
    setTabs((current) => {
      const next = current.filter((tab) => tab.id !== id);
      if (activeId === id) setActiveId(next[next.length - 1]?.id || '');
      return next;
    });
  };

  const run = async () => {
    const command = input;
    if (!command.trim() || !active?.alive || !window.xoder?.writeTerminal) return;
    appendLine(active.id, { stream: 'stdin', text: command });
    patchTab(active.id, { history: [command, ...active.history.filter((item) => item !== command)].slice(0, 100) });
    setInput('');
    setHistoryIndex(-1);
    const result = await window.xoder.writeTerminal(active.id, command + '\n');
    if (!result.ok) appendLine(active.id, { stream: 'stderr', text: result.error || 'Unable to write to terminal.' });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); void run(); }
    if (event.key === 'ArrowUp' && active) {
      event.preventDefault();
      const next = Math.min(historyIndex + 1, active.history.length - 1);
      if (next >= 0) { setHistoryIndex(next); setInput(active.history[next]); }
    }
    if (event.key === 'ArrowDown' && active) {
      event.preventDefault();
      const next = historyIndex - 1;
      setHistoryIndex(next);
      setInput(next < 0 ? '' : active.history[next]);
    }
    if (event.ctrlKey && event.key.toLowerCase() === 'l' && active) {
      event.preventDefault();
      patchTab(active.id, { lines: [] });
    }
  };

  if (!window.xoder?.isElectron) return <div className="p-4 text-sm text-dim h-full flex items-center justify-center">Terminal requires the desktop app.</div>;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#090a0e] font-mono text-xs" onClick={() => inputRef.current?.focus()}>
      <div className="h-10 shrink-0 flex items-center gap-1 px-2 border-b border-edge/50 bg-[#101116]">
        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <div key={tab.id} className={'flex items-center gap-2 max-w-52 min-w-28 px-3 h-8 rounded-t-lg border border-b-0 cursor-pointer ' + (tab.id === active?.id ? 'bg-[#090a0e] border-edge text-fog' : 'border-transparent text-dim hover:bg-edge/40')} onClick={() => { setActiveId(tab.id); setHistoryIndex(-1); }} title={tab.title}>
              <span className={'w-1.5 h-1.5 rounded-full ' + (tab.alive ? 'bg-emerald-400' : 'bg-red-400')} />
              <span className="truncate">{tab.title}</span>
              <button className="text-dim hover:text-red-400" onClick={(event) => { event.stopPropagation(); void closeTab(tab.id); }} title="Close terminal">×</button>
            </div>
          ))}
        </div>
        <button onClick={() => void createTab('pwsh')} disabled={starting} className="h-7 px-2 rounded-md text-dim hover:text-forge hover:bg-edge/50" title="New PowerShell tab">＋</button>
        <button onClick={() => void createTab('cmd')} disabled={starting} className="h-7 px-2 rounded-md text-dim hover:text-forge hover:bg-edge/50" title="New CMD tab">CMD</button>
      </div>
      <div className="h-9 shrink-0 flex items-center gap-3 px-3 border-b border-edge/40 text-[11px] text-dim">
        <span className="text-forge">{active?.shell === 'cmd' ? 'CMD' : 'PowerShell'}</span>
        <span className="truncate flex-1" title={cwd}>{cwd}</span>
        <button onClick={() => active && patchTab(active.id, { lines: [] })} className="hover:text-fog">Clear</button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1 select-text">
        {!active && <div className="text-dim">Starting terminal…</div>}
        {active?.lines.map((line, index) => <pre key={index} className={'m-0 whitespace-pre-wrap break-words ' + (line.stream === 'stdin' ? 'text-forge' : line.stream === 'stderr' ? 'text-red-400' : line.stream === 'system' ? 'text-dim' : 'text-fog/90')}>{line.text}</pre>)}
        <div ref={endRef} />
      </div>
      <div className="h-11 shrink-0 flex items-center gap-2 px-3 border-t border-edge/50 bg-[#101116]">
        <span className="text-forge">{active?.shell === 'cmd' ? '>' : '❯'}</span>
        <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={onKeyDown} disabled={!active?.alive} className="flex-1 min-w-0 bg-transparent outline-none text-fog placeholder:text-dim/50" placeholder={active?.alive ? 'Enter command…' : 'Start a terminal tab to begin'} autoComplete="off" spellCheck={false} />
        <span className="text-[10px] text-dim">Enter · ↑↓ history · Ctrl+L clear</span>
      </div>
    </div>
  );
}

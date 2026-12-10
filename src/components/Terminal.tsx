import { useCallback, useEffect, useRef, useState } from 'react';

type Shell = 'cmd' | 'pwsh';
type TerminalLine = { stream: 'stdin' | 'stdout' | 'stderr' | 'system'; text: string };
type TerminalTab = { id: string; shell: Shell; title: string; lines: TerminalLine[]; history: string[]; alive: boolean };
interface Props { cwd: string; onCwdChange?: (cwd: string) => void; isOpen?: boolean; }
const makeId = () => 'terminal-' + crypto.randomUUID();

export default function Terminal({ cwd, isOpen = true }: Props) {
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
    setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)));
  }, []);
  const appendLine = useCallback((id: string, line: TerminalLine) => {
    setTabs((current) =>
      current.map((tab) => (tab.id === id ? { ...tab, lines: [...tab.lines, line].slice(-5000) } : tab))
    );
  }, []);

  const createTab = useCallback(
    async (shell: Shell = 'pwsh') => {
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
      const title = shell === 'cmd' ? 'cmd' : 'pwsh';
      const line: TerminalLine = result.ok
        ? { stream: 'system', text: `Microsoft Windows [Version Xoder]\r\n(c) Xoder terminal. Type commands below.\r\n\r\n${cwd}>` }
        : { stream: 'stderr', text: result.error || 'Could not start shell.' };
      setTabs((current) => [...current, { id, shell, title, lines: [line], history: [], alive: result.ok }]);
      setActiveId(id);
      setInput('');
      setHistoryIndex(-1);
    },
    [cwd]
  );

  useEffect(() => {
    const api = window.xoder;
    if (!api?.onTerminalOutput) return;
    const unsubscribe = api.onTerminalOutput((event) => {
      appendLine(event.terminalId, { stream: event.stream, text: event.text });
      if (event.closed) patchTab(event.terminalId, { alive: false });
    });
    if (isOpen && !tabsRef.current.length) void createTab('pwsh');
    return () => unsubscribe();
  }, [isOpen, appendLine, createTab, patchTab]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [tabs, activeId]);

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
    appendLine(active.id, { stream: 'stdin', text: (active.shell === 'cmd' ? '>' : 'PS> ') + command });
    patchTab(active.id, {
      history: [command, ...active.history.filter((item) => item !== command)].slice(0, 100),
    });
    setInput('');
    setHistoryIndex(-1);
    const result = await window.xoder.writeTerminal(active.id, command + '\n');
    if (!result.ok) appendLine(active.id, { stream: 'stderr', text: result.error || 'Unable to write to terminal.' });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void run();
    }
    if (event.key === 'ArrowUp' && active) {
      event.preventDefault();
      const next = Math.min(historyIndex + 1, active.history.length - 1);
      if (next >= 0) {
        setHistoryIndex(next);
        setInput(active.history[next]);
      }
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

  if (!window.xoder?.isElectron) {
    return (
      <div className="h-full flex items-center justify-center bg-black text-[#33ff66] font-mono text-sm">
        Terminal requires the desktop app.
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full min-h-0 bg-black text-[#c8c8c8] font-mono text-[13px] leading-relaxed"
      onClick={() => inputRef.current?.focus()}
    >
      {/* Title bar like a real terminal window */}
      <div className="h-9 shrink-0 flex items-center gap-2 px-3 border-b border-[#222] bg-[#0c0c0c]">
        <div className="flex items-center gap-1.5 mr-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
        </div>
        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveId(tab.id);
                setHistoryIndex(-1);
              }}
              className={
                'flex items-center gap-2 max-w-40 min-w-[5rem] px-2.5 h-7 rounded text-[11px] ' +
                (tab.id === active?.id ? 'bg-[#1a1a1a] text-[#e0e0e0]' : 'text-[#777] hover:text-[#ccc]')
              }
            >
              <span className={'w-1.5 h-1.5 rounded-full ' + (tab.alive ? 'bg-[#27c93f]' : 'bg-[#ff5f56]')} />
              <span className="truncate">{tab.title}</span>
              <span
                className="text-[#666] hover:text-[#ff5f56] ml-1"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.id);
                }}
              >
                ×
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void createTab('pwsh')}
          disabled={starting}
          className="h-7 px-2 text-[11px] text-[#888] hover:text-[#ccc]"
          title="New PowerShell"
        >
          + pwsh
        </button>
        <button
          type="button"
          onClick={() => void createTab('cmd')}
          disabled={starting}
          className="h-7 px-2 text-[11px] text-[#888] hover:text-[#ccc]"
          title="New CMD"
        >
          + cmd
        </button>
      </div>

      {/* Scrollback */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 select-text">
        {!active && <div className="text-[#666]">Starting terminal…</div>}
        {active?.lines.map((line, index) => (
          <pre
            key={index}
            className={
              'm-0 whitespace-pre-wrap break-words font-mono ' +
              (line.stream === 'stdin'
                ? 'text-[#33ff66]'
                : line.stream === 'stderr'
                  ? 'text-[#ff6b6b]'
                  : line.stream === 'system'
                    ? 'text-[#888]'
                    : 'text-[#d0d0d0]')
            }
          >
            {line.text}
          </pre>
        ))}
        <div ref={endRef} />
      </div>

      {/* Prompt line */}
      <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-t border-[#222] bg-[#0a0a0a]">
        <span className="text-[#33ff66] shrink-0 select-none">
          {active?.shell === 'cmd' ? `${cwd}>` : 'PS>'}{' '}
        </span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={!active?.alive}
          className="flex-1 min-w-0 bg-transparent outline-none text-[#e8e8e8] caret-[#33ff66] placeholder:text-[#444]"
          placeholder={active?.alive ? '' : 'Start a tab to begin'}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    </div>
  );
}

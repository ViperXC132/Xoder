import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import TitleBar from './components/TitleBar';
import FileExplorer from './components/FileExplorer';
import { runAgent, type AgentMessage, type AgentEvent } from './lib/agent';
import type { ToolCall, ToolResult } from './lib/tools';

type Settings = {
  key: string;
  base: string;
  models: string;
  autoApprove: boolean;
  maxToolRounds: number;
  shell: 'cmd' | 'pwsh';
};

type Session = {
  id: string;
  title: string;
  messages: AgentMessage[];
  activity: ActivityItem[];
};

type ActivityItem =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall; result?: ToolResult; status: 'running' | 'done' | 'denied' }
  | { kind: 'error'; text: string }
  | { kind: 'status'; text: string };

const DEFAULTS: Settings = {
  key: '',
  base: 'https://openrouter.ai/api/v1',
  models: 'anthropic/claude-sonnet-4\nopenai/gpt-4o\ngoogle/gemini-2.5-pro',
  autoApprove: true,
  maxToolRounds: 20,
  shell: 'cmd',
};

const STARTERS = [
  'Create a Vite + React + Tailwind todo app with localStorage',
  'Scaffold a simple Express API with one /health route and package.json',
  'Make a Phaser 3 snake game in a single index.html',
  'Initialize a Node CLI that prints hello and add a README',
];

function useStored<T>(name: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(name);
      return s ? (JSON.parse(s) as T) : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(name, JSON.stringify(v));
    } catch { /* */ }
  }, [name, v]);
  return [v, setV] as const;
}

export default function App() {
  const [sessions, setSessions] = useStored<Session[]>('xoder.sessions.v2', []);
  const [settings, setSettings] = useStored<Settings>('xoder.settings.v2', DEFAULTS);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [workspace, setWorkspace] = useState('');
  const [rightTab, setRightTab] = useState<'files' | 'activity'>('files');
  const [openFile, setOpenFile] = useState<{ path: string; content: string } | null>(null);
  const [fileRefresh, setFileRefresh] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const isElectron = !!window.xoder?.isElectron;

  const models = settings.models.split('\n').map((m) => m.trim()).filter(Boolean);
  const currentModel = models.includes(model) ? model : models[0] ?? '';
  const session = sessions.find((s) => s.id === activeId) ?? null;
  const activity = session?.activity ?? [];

  useEffect(() => {
    if (isElectron && window.xoder && !workspace) {
      window.xoder.getPath('documents').then((res) => {
        if (res.ok && res.path) setWorkspace(res.path);
      });
    }
  }, [isElectron, workspace]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activity.length, busy]);

  const patchSession = useCallback((id: string, fn: (s: Session) => Session) => {
    setSessions((all) => all.map((s) => (s.id === id ? fn(s) : s)));
  }, [setSessions]);

  const newSession = () => {
    setActiveId(null);
    setOpenFile(null);
  };

  const removeSession = (id: string) => {
    setSessions((s) => s.filter((x) => x.id !== id));
    if (id === activeId) newSession();
  };

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    if (!settings.key || !models.length) {
      setShowSettings(true);
      return;
    }
    if (!isElectron) {
      alert('Xoder agent needs the desktop app to create files and run commands.\n\nRun: npm run desktop');
      return;
    }

    setInput('');
    setBusy(true);

    let id = activeId;
    let history: AgentMessage[] = [];

    if (!id) {
      id = crypto.randomUUID();
      const sess: Session = {
        id,
        title: q.slice(0, 56),
        messages: [],
        activity: [{ kind: 'text', text: q }],
      };
      // user bubble stored as activity text with marker — we'll style first as user
      setSessions((s) => [{ ...sess, activity: [{ kind: 'status', text: `You: ${q}` }] }, ...s]);
      setActiveId(id);
    } else {
      history = session?.messages ?? [];
      patchSession(id, (s) => ({
        ...s,
        activity: [...s.activity, { kind: 'status', text: `You: ${q}` }],
      }));
    }

    const sid = id!;
    const ac = new AbortController();
    abortRef.current = ac;

    const onEvent = (e: AgentEvent) => {
      if (e.type === 'text' && e.text) {
        patchSession(sid, (s) => {
          const act = [...s.activity];
          const last = act[act.length - 1];
          if (last?.kind === 'text') {
            act[act.length - 1] = { kind: 'text', text: last.text + e.text };
          } else {
            act.push({ kind: 'text', text: e.text! });
          }
          return { ...s, activity: act };
        });
      } else if (e.type === 'status' && e.text) {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'status', text: e.text! }],
        }));
      } else if (e.type === 'tool_start' && e.tool) {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'tool', call: e.tool!, status: 'running' }],
        }));
        setRightTab('activity');
      } else if (e.type === 'tool_end' && e.tool && e.result) {
        patchSession(sid, (s) => {
          const act = s.activity.map((a) => {
            if (a.kind === 'tool' && a.call.id === e.tool!.id && a.status === 'running') {
              return {
                kind: 'tool' as const,
                call: e.tool!,
                result: e.result,
                status: e.result!.ok ? ('done' as const) : ('done' as const),
              };
            }
            return a;
          });
          return { ...s, activity: act };
        });
        setFileRefresh((n) => n + 1);
      } else if (e.type === 'error') {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'error', text: e.error || 'Error' }],
        }));
      }
    };

    try {
      const finalMessages = await runAgent({
        settings: {
          key: settings.key,
          base: settings.base,
          model: currentModel,
          autoApprove: settings.autoApprove,
          maxToolRounds: settings.maxToolRounds,
        },
        userMessage: q,
        history,
        cwd: workspace || '.',
        setCwd: setWorkspace,
        signal: ac.signal,
        onEvent,
      });
      patchSession(sid, (s) => ({ ...s, messages: finalMessages }));
    } catch (err) {
      onEvent({ type: 'error', error: (err as Error).message });
    }

    setBusy(false);
    setFileRefresh((n) => n + 1);
  };

  return (
    <div className="h-full flex flex-col bg-ink text-fog overflow-hidden">
      <TitleBar />

      <div className="flex-1 flex min-h-0">
        {/* ════ LEFT: Sessions ════ */}
        <aside className="w-[220px] shrink-0 border-r border-edge/50 flex flex-col bg-[#0a0a0f]">
          <div className="p-3 border-b border-edge/40">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-6 h-6 rounded bg-forge flex items-center justify-center text-ink text-xs font-black">X</div>
              <span className="font-bold tracking-tight">Xoder</span>
            </div>
            <button
              onClick={newSession}
              className="w-full py-2 rounded-md bg-forge text-ink text-sm font-semibold hover:brightness-110 active:scale-[0.98] transition"
            >
              + New session
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {sessions.map((s) => (
              <div
                key={s.id}
                className={`group flex items-center rounded-md text-sm ${
                  s.id === activeId ? 'bg-edge text-fog' : 'text-dim hover:bg-edge/40 hover:text-fog'
                }`}
              >
                <button
                  onClick={() => { setActiveId(s.id); setOpenFile(null); }}
                  className="flex-1 text-left truncate px-2.5 py-2"
                >
                  {s.title}
                </button>
                <button
                  onClick={() => removeSession(s.id)}
                  className="px-2 opacity-0 group-hover:opacity-100 text-dim hover:text-red-400"
                >
                  ×
                </button>
              </div>
            ))}
            {!sessions.length && (
              <p className="text-[11px] text-dim px-2 py-6 text-center leading-relaxed">
                Sessions appear here. Describe an app — Xoder builds it on disk.
              </p>
            )}
          </nav>

          <div className="p-2 border-t border-edge/40 space-y-1">
            <button
              onClick={() => setShowSettings(true)}
              className="w-full text-left text-xs text-dim hover:text-fog px-2 py-1.5 rounded hover:bg-edge/40"
            >
              ⚙ Settings
            </button>
            <div className="px-2 py-1 text-[10px] text-dim/70 font-mono truncate" title={workspace}>
              {workspace || 'No workspace'}
            </div>
          </div>
        </aside>

        {/* ════ CENTER: Agent feed ════ */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Top bar */}
          <div className="h-10 shrink-0 border-b border-edge/40 flex items-center gap-3 px-4 bg-[#0c0c12]">
            <span className="text-xs text-dim font-mono truncate flex-1">
              {workspace ? workspace : 'Select workspace in Files →'}
            </span>
            {models.length > 0 && (
              <select
                value={currentModel}
                onChange={(e) => setModel(e.target.value)}
                className="bg-ink border border-edge rounded px-2 py-1 text-xs text-fog max-w-[220px]"
              >
                {models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}
            <span className={`text-[10px] px-2 py-0.5 rounded-full border ${
              settings.autoApprove
                ? 'border-emerald-500/40 text-emerald-400'
                : 'border-amber-500/40 text-amber-400'
            }`}>
              {settings.autoApprove ? 'auto' : 'approve'}
            </span>
          </div>

          {/* Feed */}
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto px-4 py-6 space-y-3">
              {!session && (
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="pt-16">
                  <h1 className="text-3xl font-bold tracking-tight mb-2">
                    What should we <span className="text-forge">build</span>?
                  </h1>
                  <p className="text-dim text-sm mb-8 max-w-md">
                    Xoder is an autonomous agent. It creates files, runs CMD/PowerShell, and scaffolds real projects on your machine.
                  </p>
                  <div className="space-y-2">
                    {STARTERS.map((t, i) => (
                      <motion.button
                        key={t}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.05 * i }}
                        onClick={() => send(t)}
                        className="block w-full text-left text-sm border border-edge/70 rounded-lg px-3 py-2.5 hover:border-forge/60 hover:bg-forge/5 transition"
                      >
                        {t}
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}

              {activity.map((item, i) => (
                <ActivityRow key={i} item={item} />
              ))}

              {busy && (
                <div className="flex items-center gap-2 text-dim text-xs py-2">
                  {[0, 1, 2].map((i) => (
                    <motion.span
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-forge"
                      animate={{ opacity: [0.3, 1, 0.3] }}
                      transition={{ repeat: Infinity, duration: 0.7, delay: i * 0.12 }}
                    />
                  ))}
                  <span>Agent running</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Composer */}
          <div className="shrink-0 border-t border-edge/40 p-3 bg-[#0c0c12]">
            <form
              onSubmit={(e) => { e.preventDefault(); send(input); }}
              className="max-w-3xl mx-auto flex gap-2"
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={2}
                placeholder="Describe what to build — Xoder will create files and run commands…"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                className="flex-1 bg-ink border border-edge rounded-lg px-3 py-2 text-sm resize-none focus:border-forge outline-none"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="px-4 rounded-lg border border-red-500/50 text-red-400 text-sm hover:bg-red-500/10"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="px-5 rounded-lg bg-forge text-ink font-semibold text-sm disabled:opacity-40 hover:brightness-110"
                >
                  Run
                </button>
              )}
            </form>
          </div>
        </main>

        {/* ════ RIGHT: Files / Activity ════ */}
        <aside className="w-[300px] shrink-0 border-l border-edge/50 flex flex-col bg-[#0a0a0f]">
          <div className="flex border-b border-edge/40 text-xs">
            {(['files', 'activity'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setRightTab(t)}
                className={`flex-1 py-2.5 capitalize ${
                  rightTab === t ? 'text-forge border-b-2 border-forge' : 'text-dim hover:text-fog'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {rightTab === 'files' ? (
              openFile ? (
                <div className="h-full flex flex-col">
                  <div className="flex items-center gap-2 px-2 py-1.5 border-b border-edge/40 text-[11px]">
                    <span className="truncate flex-1 font-mono text-dim">{openFile.path.split(/[\\/]/).pop()}</span>
                    <button
                      className="text-forge hover:underline"
                      onClick={async () => {
                        if (!window.xoder) return;
                        await window.xoder.writeFile(openFile.path, openFile.content);
                        setFileRefresh((n) => n + 1);
                      }}
                    >
                      Save
                    </button>
                    <button className="text-dim hover:text-fog" onClick={() => setOpenFile(null)}>✕</button>
                  </div>
                  <textarea
                    className="flex-1 bg-[#08080c] p-2 font-mono text-xs resize-none outline-none"
                    value={openFile.content}
                    onChange={(e) => setOpenFile({ ...openFile, content: e.target.value })}
                  />
                </div>
              ) : (
                <FileExplorer
                  key={fileRefresh}
                  rootPath={workspace}
                  onPathChange={setWorkspace}
                  onOpenFile={(path, content) => setOpenFile({ path, content })}
                />
              )
            ) : (
              <div className="h-full overflow-y-auto p-2 space-y-1.5 text-xs font-mono">
                {activity
                  .filter((a) => a.kind === 'tool')
                  .map((a, i) => {
                    if (a.kind !== 'tool') return null;
                    return (
                      <div
                        key={i}
                        className={`rounded border px-2 py-1.5 ${
                          a.status === 'running'
                            ? 'border-forge/40 bg-forge/5'
                            : a.result?.ok
                            ? 'border-emerald-500/30 bg-emerald-500/5'
                            : 'border-red-500/30 bg-red-500/5'
                        }`}
                      >
                        <div className="text-forge">{a.call.name}</div>
                        <div className="text-dim truncate">
                          {JSON.stringify(a.call.args).slice(0, 80)}
                        </div>
                        {a.result && (
                          <div className="text-dim/80 mt-1 max-h-16 overflow-hidden whitespace-pre-wrap">
                            {a.result.output.slice(0, 200)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                {!activity.some((a) => a.kind === 'tool') && (
                  <p className="text-dim text-center py-8">Tool calls appear here as the agent works.</p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Settings modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={() => setShowSettings(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-panel border border-edge rounded-xl p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">Settings</h2>
                <button onClick={() => setShowSettings(false)} className="text-dim hover:text-fog">✕</button>
              </div>

              <label className="block text-sm space-y-1">
                <span className="text-dim">API key</span>
                <input
                  type="password"
                  value={settings.key}
                  onChange={(e) => setSettings({ ...settings, key: e.target.value })}
                  className="w-full bg-ink border border-edge rounded-lg px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-sm space-y-1">
                <span className="text-dim">API base URL</span>
                <input
                  value={settings.base}
                  onChange={(e) => setSettings({ ...settings, base: e.target.value })}
                  className="w-full bg-ink border border-edge rounded-lg px-3 py-2 text-sm font-mono"
                />
              </label>

              <label className="block text-sm space-y-1">
                <span className="text-dim">Models (one per line, first = default)</span>
                <textarea
                  rows={4}
                  value={settings.models}
                  onChange={(e) => setSettings({ ...settings, models: e.target.value })}
                  className="w-full bg-ink border border-edge rounded-lg px-3 py-2 text-sm font-mono"
                />
              </label>

              <div className="flex items-center justify-between text-sm">
                <span className="text-dim">Auto-approve tool calls</span>
                <button
                  onClick={() => setSettings({ ...settings, autoApprove: !settings.autoApprove })}
                  className={`w-10 h-5 rounded-full transition ${
                    settings.autoApprove ? 'bg-forge' : 'bg-edge'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 m-0.5 rounded-full bg-white transition ${
                      settings.autoApprove ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>

              <label className="block text-sm space-y-1">
                <span className="text-dim">Max tool rounds per run</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={settings.maxToolRounds}
                  onChange={(e) => setSettings({ ...settings, maxToolRounds: Number(e.target.value) || 15 })}
                  className="w-full bg-ink border border-edge rounded-lg px-3 py-2 text-sm"
                />
              </label>

              <div className="text-xs text-dim border-t border-edge/40 pt-3">
                Desktop app required for file + shell tools. Keys stay on this device.
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  if (item.kind === 'status' && item.text.startsWith('You: ')) {
    return (
      <div className="ml-auto max-w-[85%] bg-edge/80 rounded-xl px-3.5 py-2 text-sm">
        {item.text.slice(5)}
      </div>
    );
  }
  if (item.kind === 'status') {
    return <div className="text-[11px] text-dim font-mono">{item.text}</div>;
  }
  if (item.kind === 'error') {
    return (
      <div className="text-sm border border-red-500/40 bg-red-500/10 text-red-300 rounded-lg px-3 py-2">
        {item.text}
      </div>
    );
  }
  if (item.kind === 'tool') {
    const argsPreview = JSON.stringify(item.call.args);
    return (
      <div
        className={`text-xs font-mono rounded-lg border px-3 py-2 ${
          item.status === 'running'
            ? 'border-forge/40 bg-forge/5'
            : item.result?.ok
            ? 'border-emerald-500/25 bg-emerald-500/5'
            : 'border-red-500/25 bg-red-500/5'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="text-forge font-semibold">{item.call.name}</span>
          <span className="text-dim">
            {item.status === 'running' ? 'running…' : item.result?.ok ? 'ok' : 'failed'}
          </span>
        </div>
        <div className="text-dim truncate mt-0.5">{argsPreview.slice(0, 120)}</div>
        {item.result && (
          <pre className="mt-1 text-dim/80 whitespace-pre-wrap max-h-24 overflow-y-auto">
            {item.result.output.slice(0, 500)}
          </pre>
        )}
      </div>
    );
  }
  // text
  return (
    <div className="prose-x text-sm leading-relaxed">
      <ReactMarkdown>{item.text}</ReactMarkdown>
    </div>
  );
}

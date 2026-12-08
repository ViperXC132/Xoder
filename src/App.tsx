import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import { xoderSystemPrompt } from './config/systemPrompt';
import TitleBar from './components/TitleBar';
import FileExplorer from './components/FileExplorer';
import Terminal from './components/Terminal';

type Msg = { role: 'user' | 'assistant'; content: string };
type Chat = { id: string; title: string; msgs: Msg[] };
type Settings = { key: string; base: string; models: string };

const DEFAULTS: Settings = { key: '', base: 'https://openrouter.ai/api/v1', models: '' };
const STARTERS = [
  'A habit tracker with streaks and a weekly chart',
  'A Snake game in Phaser with a high score table',
  'A Discord bot that posts daily standup reminders',
  'A beautiful todo app with local storage and animations',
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
    } catch { /* ignore */ }
  }, [name, v]);
  return [v, setV] as const;
}

async function streamChat(
  s: Settings,
  model: string,
  messages: { role: string; content: string }[],
  onToken: (t: string) => void,
  signal: AbortSignal
) {
  const res = await fetch(`${s.base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${s.key}`,
    },
    body: JSON.stringify({ model, messages, stream: true }),
  });
  if (!res.ok || !res.body) throw new Error(`${model}: provider returned ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const d = t.slice(5).trim();
      if (d === '[DONE]') return;
      try {
        const tok = JSON.parse(d).choices?.[0]?.delta?.content;
        if (tok) onToken(tok);
      } catch { /* keep-alive */ }
    }
  }
}

export default function App() {
  const [chats, setChats] = useStored<Chat[]>('xoder.chats', []);
  const [s, setS] = useStored<Settings>('xoder.settings', DEFAULTS);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showSet, setShowSet] = useState(false);
  const [leftTab, setLeftTab] = useState<'chats' | 'files'>('chats');
  const [showTerminal, setShowTerminal] = useState(false);
  const [workspace, setWorkspace] = useState('');
  const [openFile, setOpenFile] = useState<{ path: string; content: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const isElectron = !!window.xoder?.isElectron;

  // Default workspace on desktop
  useEffect(() => {
    if (isElectron && window.xoder && !workspace) {
      window.xoder.getPath('documents').then((res) => {
        if (res.ok && res.path) setWorkspace(res.path);
      });
    }
  }, [isElectron, workspace]);

  const models = s.models.split('\n').map((m) => m.trim()).filter(Boolean);
  const current = models.includes(model) ? model : models[0] ?? '';
  const msgs = chats.find((c) => c.id === activeId)?.msgs ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs.length, busy]);

  const fresh = () => {
    setActiveId(null);
    setError('');
    setOpenFile(null);
  };

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    if (!s.key || !models.length) {
      setShowSet(true);
      setError('Add your API key and at least one model ID to start.');
      return;
    }
    setInput('');
    setError('');
    setBusy(true);

    const existing = chats.find((c) => c.id === activeId);
    const history: Msg[] = [...(existing?.msgs ?? []), { role: 'user', content: q }];
    const id = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      setChats((c) => [{ id, title: q.slice(0, 48), msgs: [] }, ...c]);
      setActiveId(id);
    }
    const patch = (fn: (m: Msg[]) => Msg[]) =>
      setChats((cs) => cs.map((c) => (c.id === id ? { ...c, msgs: fn(c.msgs) } : c)));
    patch(() => [...history, { role: 'assistant', content: '' }]);

    const ac = new AbortController();
    abortRef.current = ac;
    const errs: string[] = [];
    let ok = false;
    for (const m of [current, ...models.filter((x) => x !== current)]) {
      let got = false;
      try {
        await streamChat(
          s,
          m,
          [{ role: 'system', content: xoderSystemPrompt }, ...history],
          (t) => {
            got = true;
            patch((ms) => {
              const c = [...ms];
              const last = c[c.length - 1];
              c[c.length - 1] = { ...last, content: last.content + t };
              return c;
            });
          },
          ac.signal
        );
        ok = true;
        break;
      } catch (e) {
        if (ac.signal.aborted) break;
        errs.push((e as Error).message);
        if (got) break;
      }
    }
    if (!ok && errs.length) setError(errs.join(' | '));
    patch((ms) => (ms[ms.length - 1]?.content ? ms : ms.slice(0, -1)));
    setBusy(false);
  };

  const remove = (id: string) => {
    setChats((c) => c.filter((x) => x.id !== id));
    if (id === activeId) fresh();
  };

  return (
    <div className="h-full flex flex-col bg-ink overflow-hidden">
      <TitleBar />

      <div className="flex-1 grid grid-cols-1 md:grid-cols-[280px_1fr] min-h-0">
        {/* ─── Left Sidebar ─── */}
        <aside className="hidden md:flex flex-col bg-panel/80 border-r border-edge/60 min-h-0 backdrop-blur-sm">
          {/* Brand */}
          <div className="px-4 pt-4 pb-2">
            <motion.h1
              className="text-2xl font-extrabold tracking-tight"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              Xoder<span className="text-forge">.</span>
            </motion.h1>
            <p className="text-[11px] text-dim mt-0.5">Build anything. Feel alive.</p>
          </div>

          {/* Tab switcher */}
          <div className="flex mx-3 mb-2 p-0.5 bg-ink/60 rounded-lg">
            {(['chats', 'files'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setLeftTab(tab)}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${
                  leftTab === tab
                    ? 'bg-forge text-ink shadow-md shadow-forge/20'
                    : 'text-dim hover:text-fog'
                }`}
              >
                {tab === 'chats' ? 'Projects' : 'Files'}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            {leftTab === 'chats' ? (
              <motion.div
                key="chats"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                className="flex-1 flex flex-col min-h-0"
              >
                <button
                  onClick={fresh}
                  className="mx-3 mb-3 rounded-lg bg-gradient-to-r from-forge to-orange-500 text-ink font-semibold py-2.5 hover:brightness-110 transition-all shadow-lg shadow-forge/25 active:scale-[0.98]"
                >
                  + New project
                </button>
                <nav className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5" aria-label="Projects">
                  <AnimatePresence>
                    {chats.map((c) => (
                      <motion.div
                        key={c.id}
                        layout
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className={`group flex items-center rounded-lg overflow-hidden ${
                          c.id === activeId ? 'bg-edge' : 'hover:bg-edge/50'
                        }`}
                      >
                        <button
                          onClick={() => {
                            setActiveId(c.id);
                            setError('');
                            setOpenFile(null);
                          }}
                          className="flex-1 text-left truncate px-3 py-2.5 text-sm"
                        >
                          {c.title}
                        </button>
                        <button
                          onClick={() => remove(c.id)}
                          aria-label={`Delete ${c.title}`}
                          className="px-2.5 text-dim opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-400 transition-opacity"
                        >
                          ×
                        </button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {chats.length === 0 && (
                    <p className="text-center text-dim text-xs py-8 px-4">
                      No projects yet. Start building something legendary.
                    </p>
                  )}
                </nav>
              </motion.div>
            ) : (
              <motion.div
                key="files"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                className="flex-1 min-h-0"
              >
                <FileExplorer
                  rootPath={workspace}
                  onPathChange={setWorkspace}
                  onOpenFile={(path, content) => setOpenFile({ path, content })}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom actions */}
          <div className="p-3 border-t border-edge/50 flex gap-2">
            <button
              onClick={() => setShowTerminal((v) => !v)}
              className={`flex-1 text-xs py-2 rounded-lg border transition-all ${
                showTerminal
                  ? 'border-forge text-forge bg-forge/10'
                  : 'border-edge text-dim hover:text-fog hover:border-fog/40'
              }`}
            >
              {showTerminal ? 'Hide Terminal' : 'Terminal'}
            </button>
            <button
              onClick={() => setShowSet((v) => !v)}
              className="px-3 py-2 rounded-lg border border-edge text-dim hover:text-fog hover:border-fog/40 text-xs transition-all"
            >
              ⚙
            </button>
          </div>
        </aside>

        {/* ─── Main Area ─── */}
        <main className="flex flex-col min-h-0 relative">
          {/* Top bar */}
          <header className="border-b border-edge/60 bg-panel/40 backdrop-blur-sm">
            <div className="flex items-center gap-3 px-4 py-2.5">
              <span className="md:hidden font-extrabold text-lg">
                Xoder<span className="text-forge">.</span>
              </span>
              <button onClick={fresh} className="md:hidden text-sm text-forge font-medium">
                New
              </button>

              <div className="ml-auto flex items-center gap-3 text-sm text-dim">
                {models.length > 0 && (
                  <label className="flex items-center gap-2">
                    <span className="hidden sm:inline">Model</span>
                    <select
                      value={current}
                      onChange={(e) => setModel(e.target.value)}
                      className="bg-ink/80 border border-edge rounded-lg px-2.5 py-1.5 text-fog max-w-[40vw] text-xs focus:border-forge outline-none"
                    >
                      {models.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  onClick={() => setShowSet(!showSet)}
                  className="hover:text-forge transition-colors text-xs font-medium"
                >
                  Settings
                </button>
              </div>
            </div>

            <AnimatePresence>
              {showSet && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 grid gap-3 max-w-3xl text-sm">
                    <label className="grid gap-1">
                      API key
                      <input
                        type="password"
                        value={s.key}
                        onChange={(e) => setS({ ...s, key: e.target.value })}
                        className="bg-ink border border-edge rounded-lg px-3 py-2 focus:border-forge outline-none"
                        autoComplete="off"
                      />
                    </label>
                    <label className="grid gap-1">
                      API base URL
                      <input
                        value={s.base}
                        onChange={(e) => setS({ ...s, base: e.target.value })}
                        className="bg-ink border border-edge rounded-lg px-3 py-2 font-mono text-xs focus:border-forge outline-none"
                      />
                    </label>
                    <label className="grid gap-1">
                      Model IDs (one per line — first is default)
                      <textarea
                        rows={3}
                        value={s.models}
                        onChange={(e) => setS({ ...s, models: e.target.value })}
                        className="bg-ink border border-edge rounded-lg px-3 py-2 font-mono text-xs focus:border-forge outline-none"
                      />
                    </label>
                    <p className="text-dim text-xs">
                      Key & chats stay local. Desktop app unlocks Files + Terminal.
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </header>

          {/* Content area: chat or file */}
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {openFile ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center gap-2 px-4 py-2 border-b border-edge/40 bg-panel/30">
                  <span className="text-xs text-dim font-mono truncate flex-1">{openFile.path}</span>
                  <button
                    onClick={() => setOpenFile(null)}
                    className="text-xs text-dim hover:text-forge"
                  >
                    Close
                  </button>
                </div>
                <textarea
                  className="flex-1 bg-[#0a0a12] p-4 font-mono text-sm resize-none outline-none"
                  value={openFile.content}
                  onChange={(e) => setOpenFile({ ...openFile, content: e.target.value })}
                />
                <div className="p-2 border-t border-edge/40 flex justify-end">
                  <button
                    onClick={async () => {
                      if (!window.xoder) return;
                      const res = await window.xoder.writeFile(openFile.path, openFile.content);
                      if (!res.ok) setError(res.error || 'Save failed');
                    }}
                    className="px-4 py-1.5 bg-forge text-ink text-sm font-semibold rounded-lg hover:brightness-110"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto px-4 py-6">
                <div className="mx-auto max-w-3xl space-y-5">
                  {msgs.length === 0 && (
                    <motion.div
                      className="pt-[10vh]"
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.5 }}
                    >
                      <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight">
                        What are we{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-forge to-orange-400">
                          building
                        </span>
                        ?
                      </h1>
                      <p className="mt-3 text-dim max-w-prose text-lg">
                        Describe an app, game, or tool. Xoder plans the architecture, then writes the code.
                      </p>
                      <div className="mt-8 flex flex-col gap-2.5 items-start">
                        {STARTERS.map((t, i) => (
                          <motion.button
                            key={t}
                            initial={{ opacity: 0, x: -16 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: 0.15 + i * 0.07 }}
                            onClick={() => send(t)}
                            className="text-left border border-edge/80 rounded-xl px-4 py-2.5 hover:border-forge hover:text-forge hover:bg-forge/5 transition-all text-sm"
                          >
                            {t}
                          </motion.button>
                        ))}
                      </div>
                    </motion.div>
                  )}

                  {msgs.map((m, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22 }}
                      className={
                        m.role === 'user'
                          ? 'ml-auto max-w-[85%] bg-edge/80 rounded-2xl px-4 py-2.5 w-fit shadow-lg'
                          : 'prose-x'
                      }
                    >
                      {m.role === 'user' ? (
                        <p className="whitespace-pre-wrap">{m.content}</p>
                      ) : (
                        <ReactMarkdown>{m.content}</ReactMarkdown>
                      )}
                    </motion.div>
                  ))}

                  {busy && msgs[msgs.length - 1]?.content === '' && (
                    <div className="flex gap-1.5 items-center text-dim text-sm" role="status">
                      {[0, 1, 2].map((i) => (
                        <motion.span
                          key={i}
                          className="h-2.5 w-2.5 rounded-full bg-forge"
                          animate={{ opacity: [0.25, 1, 0.25], scale: [0.9, 1.1, 0.9] }}
                          transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }}
                        />
                      ))}
                      <span className="ml-2 font-medium">Building…</span>
                    </div>
                  )}

                  {error && (
                    <motion.p
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      role="alert"
                      className="text-sm border border-red-500/50 text-red-300 bg-red-500/10 rounded-xl px-4 py-2.5"
                    >
                      {error}
                    </motion.p>
                  )}
                  <div ref={endRef} />
                </div>
              </div>
            )}

            {/* Input */}
            {!openFile && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send(input);
                }}
                className="border-t border-edge/60 p-4 bg-panel/30 backdrop-blur-sm"
              >
                <div className="mx-auto max-w-3xl flex gap-2 items-end">
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    rows={2}
                    placeholder="Describe what you want to build…"
                    aria-label="Message"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        send(input);
                      }
                    }}
                    className="flex-1 resize-none bg-ink/80 border border-edge rounded-xl px-4 py-3 placeholder:text-dim focus:border-forge outline-none transition-colors"
                  />
                  {busy ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="rounded-xl border border-forge text-forge px-5 py-3 hover:bg-forge/10 transition-colors font-medium"
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      disabled={!input.trim()}
                      className="rounded-xl bg-gradient-to-r from-forge to-orange-500 text-ink font-semibold px-5 py-3 disabled:opacity-40 hover:brightness-110 transition-all shadow-lg shadow-forge/20 active:scale-95"
                    >
                      Send
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          {/* Terminal drawer */}
          <AnimatePresence>
            {showTerminal && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 280, opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ type: 'spring', damping: 28, stiffness: 300 }}
                className="border-t border-edge/60 overflow-hidden"
              >
                <Terminal cwd={workspace || '.'} onCwdChange={setWorkspace} />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

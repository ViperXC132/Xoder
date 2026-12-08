import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import { xoderSystemPrompt } from './config/systemPrompt';

type Msg = { role: 'user' | 'assistant'; content: string };
type Chat = { id: string; title: string; msgs: Msg[] };
type Settings = { key: string; base: string; models: string };

const DEFAULTS: Settings = { key: '', base: 'https://openrouter.ai/api/v1', models: '' };
const STARTERS = [
  'A habit tracker with streaks and a weekly chart',
  'A Snake game in Phaser with a high score table',
  'A Discord bot that posts daily standup reminders',
];

function useStored<T>(name: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(name); return s ? (JSON.parse(s) as T) : init; } catch { return init; }
  });
  useEffect(() => { try { localStorage.setItem(name, JSON.stringify(v)); } catch { /* storage full or blocked */ } }, [name, v]);
  return [v, setV] as const;
}

// One OpenAI-compatible streaming call; works with any provider that speaks /chat/completions.
async function streamChat(s: Settings, model: string, messages: { role: string; content: string }[], onToken: (t: string) => void, signal: AbortSignal) {
  const res = await fetch(`${s.base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` },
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
      try { const tok = JSON.parse(d).choices?.[0]?.delta?.content; if (tok) onToken(tok); } catch { /* keep-alive or partial line */ }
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
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const models = s.models.split('\n').map((m) => m.trim()).filter(Boolean);
  const current = models.includes(model) ? model : models[0] ?? '';
  const msgs = chats.find((c) => c.id === activeId)?.msgs ?? [];
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length, busy]);

  const fresh = () => { setActiveId(null); setError(''); };

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    if (!s.key || !models.length) { setShowSet(true); setError('Add your API key and at least one model ID to start.'); return; }
    setInput(''); setError(''); setBusy(true);

    const existing = chats.find((c) => c.id === activeId);
    const history: Msg[] = [...(existing?.msgs ?? []), { role: 'user', content: q }];
    const id = existing?.id ?? crypto.randomUUID();
    if (!existing) { setChats((c) => [{ id, title: q.slice(0, 48), msgs: [] }, ...c]); setActiveId(id); }
    const patch = (fn: (m: Msg[]) => Msg[]) => setChats((cs) => cs.map((c) => (c.id === id ? { ...c, msgs: fn(c.msgs) } : c)));
    patch(() => [...history, { role: 'assistant', content: '' }]);

    const ac = new AbortController();
    abortRef.current = ac;
    const errs: string[] = [];
    let ok = false;
    for (const m of [current, ...models.filter((x) => x !== current)]) {
      let got = false;
      try {
        await streamChat(s, m, [{ role: 'system', content: xoderSystemPrompt }, ...history], (t) => {
          got = true;
          patch((ms) => { const c = [...ms]; const last = c[c.length - 1]; c[c.length - 1] = { ...last, content: last.content + t }; return c; });
        }, ac.signal);
        ok = true; break;
      } catch (e) {
        if (ac.signal.aborted) break;
        errs.push((e as Error).message);
        if (got) break; // partial answer already on screen; don't restart on another model
      }
    }
    if (!ok && errs.length) setError(errs.join(' | '));
    patch((ms) => (ms[ms.length - 1]?.content ? ms : ms.slice(0, -1)));
    setBusy(false);
  };

  const remove = (id: string) => { setChats((c) => c.filter((x) => x.id !== id)); if (id === activeId) fresh(); };

  return (
    <div className="h-full grid md:grid-cols-[260px_1fr]">
      <aside className="hidden md:flex flex-col bg-panel border-r border-edge min-h-0">
        <div className="p-4 text-2xl font-extrabold tracking-tight">Xoder<span className="text-forge">.</span></div>
        <button onClick={fresh} className="mx-3 mb-3 rounded-md bg-forge text-ink font-semibold py-2 hover:brightness-110">New project</button>
        <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Projects">
          {chats.map((c) => (
            <div key={c.id} className={`group flex items-center rounded-md ${c.id === activeId ? 'bg-edge' : 'hover:bg-edge/60'}`}>
              <button onClick={() => { setActiveId(c.id); setError(''); }} className="flex-1 text-left truncate px-3 py-2 text-sm">{c.title}</button>
              <button onClick={() => remove(c.id)} aria-label={`Delete ${c.title}`} className="px-2 text-dim opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-forge">×</button>
            </div>
          ))}
        </nav>
      </aside>

      <main className="flex flex-col min-h-0">
        <header className="border-b border-edge">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="md:hidden font-extrabold text-xl">Xoder<span className="text-forge">.</span></span>
            <button onClick={fresh} className="md:hidden text-sm text-forge">New project</button>
            <div className="ml-auto flex items-center gap-3 text-sm text-dim">
              {models.length > 0 && (
                <label className="flex items-center gap-2">Model
                  <select value={current} onChange={(e) => setModel(e.target.value)} className="bg-panel border border-edge rounded-md px-2 py-1 text-fog max-w-[40vw]">
                    {models.map((m) => <option key={m}>{m}</option>)}
                  </select>
                </label>
              )}
              <button onClick={() => setShowSet(!showSet)} aria-expanded={showSet} className="hover:text-forge">Settings</button>
            </div>
          </div>
          {showSet && (
            <div className="px-4 pb-4 grid gap-3 max-w-3xl text-sm">
              <label className="grid gap-1">API key
                <input type="password" value={s.key} onChange={(e) => setS({ ...s, key: e.target.value })} className="bg-panel border border-edge rounded-md px-3 py-2" autoComplete="off" />
              </label>
              <label className="grid gap-1">API base URL
                <input value={s.base} onChange={(e) => setS({ ...s, base: e.target.value })} className="bg-panel border border-edge rounded-md px-3 py-2 font-mono" />
              </label>
              <label className="grid gap-1">Model IDs, one per line (first is the default, the rest are fallbacks)
                <textarea rows={3} value={s.models} onChange={(e) => setS({ ...s, models: e.target.value })} className="bg-panel border border-edge rounded-md px-3 py-2 font-mono" />
              </label>
              <p className="text-dim">Your key and chats stay in this browser. Requests go straight to your provider.</p>
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {msgs.length === 0 && (
              <div className="pt-[12vh]">
                <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight">What are we building?</h1>
                <p className="mt-3 text-dim max-w-prose">Describe an app, game, or tool. Xoder plans the architecture, then writes the code.</p>
                <div className="mt-6 flex flex-col gap-2 items-start">
                  {STARTERS.map((t) => (
                    <button key={t} onClick={() => send(t)} className="text-left border border-edge rounded-md px-3 py-2 hover:border-forge hover:text-forge transition-colors">{t}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
                className={m.role === 'user' ? 'ml-auto max-w-[85%] bg-edge rounded-xl px-4 py-2 w-fit' : 'prose-x'}>
                {m.role === 'user' ? <p className="whitespace-pre-wrap">{m.content}</p> : <ReactMarkdown>{m.content}</ReactMarkdown>}
              </motion.div>
            ))}
            {busy && msgs[msgs.length - 1]?.content === '' && (
              <div className="flex gap-1.5 items-center text-dim text-sm" role="status">
                {[0, 1, 2].map((i) => (
                  <motion.span key={i} className="h-2 w-2 rounded-full bg-forge" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }} />
                ))}
                <span className="ml-2">Building</span>
              </div>
            )}
            {error && <p role="alert" className="text-sm border border-forge/60 text-forge rounded-md px-3 py-2">{error}</p>}
            <div ref={endRef} />
          </div>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="border-t border-edge p-4">
          <div className="mx-auto max-w-3xl flex gap-2 items-end">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder="Describe what you want to build" aria-label="Message"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
              className="flex-1 resize-none bg-panel border border-edge rounded-md px-3 py-2 placeholder:text-dim" />
            {busy
              ? <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-md border border-forge text-forge px-4 py-2">Stop</button>
              : <button disabled={!input.trim()} className="rounded-md bg-forge text-ink font-semibold px-4 py-2 disabled:opacity-40">Send</button>}
          </div>
        </form>
      </main>
    </div>
  );
}

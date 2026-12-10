import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import TitleBar from './components/TitleBar';
import Browser from './components/Browser';
import Skills from './components/Skills';
import SettingsPage from './components/SettingsPage';
import Terminal from './components/Terminal';
import {
  IconChat, IconBrowser, IconSkills, IconSettings, IconHome,
  IconCheck, IconSpinner, IconAlert, IconTerminal,
} from './components/Icons';
import { runAgent, type AgentMessage, type AgentEvent } from './lib/agent';
import { stopActiveCommands, toolLabel, type ToolCall, type ToolResult } from './lib/tools';

type ReasoningLevel = 'Ultimate' | 'High' | 'Medium' | 'Balanced' | 'Low';
type Settings = {
  key: string; base: string; models: string; autoApprove: boolean;
  maxToolRounds: number; shell: 'cmd' | 'pwsh'; reasoning?: ReasoningLevel;
};
type Account = { name: string; setupDone: boolean };
type Skill = { id: string; name: string; description: string; instruction: string; enabled?: boolean };
type Session = {
  id: string; title: string; messages: AgentMessage[]; activity: ActivityItem[];
  pinned?: boolean; archived?: boolean; createdAt?: number; updatedAt?: number; workspacePath?: string;
};
type AttachedFile = { name: string; path: string; mimeType: string; size: number; data: string; text?: string };
type ActivityItem =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall; result?: ToolResult; output?: string; status: 'running' | 'done' }
  | { kind: 'error'; text: string }
  | { kind: 'user'; text: string }
  | { kind: 'options'; question: string; options: { label: string; description?: string; value: string }[]; selected?: string };
type View = 'chat' | 'browser' | 'skills' | 'settings' | 'terminal';

const DEFAULT_SKILLS: Skill[] = [
  { id: 'skill-creator', name: 'Skill Creator', description: 'Create reusable skills from a goal or workflow.', instruction: 'When asked to create a skill, design a reusable playbook.' },
  { id: 'simple-work', name: 'Simple Work', description: 'Handle everyday coding tasks clearly.', instruction: 'Prefer simple reliable solutions.' },
];

const DEFAULTS: Settings = {
  key: '', base: 'https://openrouter.ai/api/v1',
  models: 'anthropic/claude-sonnet-4\nopenai/gpt-4o\ngoogle/gemini-2.5-pro',
  autoApprove: true, maxToolRounds: 20, shell: 'cmd', reasoning: 'Balanced',
};

const SPLASH = [
  'Ready when you are.',
  'What should we build today?',
  'Describe it. Xoder will ship it.',
  'Files, folders, shell — handled.',
  'From idea to running app.',
  'Your autonomous software engineer.',
  'Type / to load a skill.',
  'Build · plan · debug · ship.',
];

const NAV: { id: View; label: string; icon: ReactNode }[] = [
  { id: 'chat', label: 'Chat', icon: <IconChat /> },
  { id: 'browser', label: 'Browser', icon: <IconBrowser /> },
  { id: 'skills', label: 'Skills', icon: <IconSkills /> },
  { id: 'settings', label: 'Settings', icon: <IconSettings /> },
  { id: 'terminal', label: 'Terminal', icon: <IconTerminal /> },
];

function useStored<T>(name: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(name);
      return s ? (JSON.parse(s) as T) : init;
    } catch { return init; }
  });
  useEffect(() => {
    try { localStorage.setItem(name, JSON.stringify(v)); } catch { /* */ }
  }, [name, v]);
  return [v, setV] as const;
}

export default function App() {
  const [account, setAccount] = useStored<Account>('xoder.account', { name: '', setupDone: false });
  const [sessions, setSessions] = useStored<Session[]>('xoder.sessions.v3', []);
  const [settings, setSettings] = useStored<Settings>('xoder.settings.v3', DEFAULTS);
  const [skills, setSkills] = useStored<Skill[]>('xoder.skills.v2', DEFAULT_SKILLS);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [mode, setMode] = useState<'build' | 'plan' | 'ask' | 'debug' | 'review' | 'explain'>('build');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [reasoningMenuOpen, setReasoningMenuOpen] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<Exclude<View, 'chat'> | null>(null);
  const [workspace, setWorkspace] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [setupError, setSetupError] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [quickMessages, setQuickMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [splashIndex, setSplashIndex] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const isElectron = !!window.xoder?.isElectron;

  const models = settings.models.split('\n').map((m) => m.trim()).filter(Boolean);
  const currentModel = models.includes(model) ? model : models[0] ?? '';
  const reasoning = settings.reasoning ?? 'Balanced';
  const session = sessions.find((s) => s.id === activeId) ?? null;
  const activity = session?.activity ?? [];
  const empty = !session;

  const slashMatch = input.match(/^\/([^\s]*)$/);
  const slashQuery = slashMatch?.[1]?.toLowerCase() ?? null;
  const slashSuggestions =
    slashQuery === null
      ? []
      : skills
          .filter((s) => s.enabled !== false)
          .filter(
            (s) =>
              !slashQuery ||
              s.name.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(slashQuery.replace(/[^a-z0-9]/g, ''))
          );
  const skillCommand = (name: string) =>
    name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  useEffect(() => {
    if (!empty) return;
    const t = window.setInterval(() => setSplashIndex((i) => (i + 1) % SPLASH.length), 3200);
    return () => window.clearInterval(t);
  }, [empty]);

  useEffect(() => {
    if (isElectron && window.xoder && !workspace) {
      window.xoder.getPath('documents').then(async (res) => {
        if (res.ok && res.path) {
          const sep = window.xoder!.platform === 'win32' ? '\\' : '/';
          const root = res.path.replace(/[\\/]$/, '') + sep + 'Xoder';
          const created = await window.xoder!.createFolder(root);
          if (created.ok) setWorkspace(root);
        }
      });
    }
  }, [isElectron, workspace]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activity.length, busy]);

  const patchSession = useCallback(
    (id: string, fn: (s: Session) => Session) => {
      setSessions((all) => all.map((s) => (s.id === id ? { ...fn(s), updatedAt: Date.now() } : s)));
    },
    [setSessions]
  );

  const newSession = () => {
    setActiveId(null);
    setActivePanel(null);
    setSessionsOpen(false);
  };

  const removeSession = (id: string) => {
    setSessions((all) => all.filter((s) => s.id !== id));
    if (id === activeId) newSession();
  };

  const finishSetup = () => {
    const cleanName = setupName.trim();
    if (!/^[a-zA-Z0-9]{3,20}$/.test(cleanName)) {
      setSetupError('Use 3–20 letters or numbers only.');
      return;
    }
    setSetupError('');
    const next = { ...settings };
    if (setupKey.trim()) next.key = setupKey.trim();
    setSettings(next);
    setAccount({ name: cleanName, setupDone: true });
  };

  const resetAll = async () => {
    try {
      // Clear all Xoder renderer state before Electron clears SQLite and relaunches.
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('xoder.')) localStorage.removeItem(key);
      }
      sessionStorage.clear();
      if (window.xoder?.isElectron && window.xoder.resetApp) {
        const result = await window.xoder.resetApp();
        if (!result.ok) throw new Error(result.error || 'Reset failed.');
        return; // Electron restarts the process after the database transaction.
      }
      window.location.reload();
    } catch (error) {
      alert('Xoder could not reset: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const stopCurrentRun = () => {
    abortRef.current?.abort();
    void stopActiveCommands();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) {
        if (event.key === 'Escape') {
          setSessionsOpen(false);
          setActivePanel(null);
          setQuickOpen(false);
          setModeMenuOpen(false);
          setModelMenuOpen(false);
          setReasoningMenuOpen(false);
        }
        return;
      }
      const key = event.key.toLowerCase();
      const go = (panel: Exclude<View, 'chat'> | null) => {
        event.preventDefault();
        setActivePanel(panel);
      };
      if (event.shiftKey && key === 'n') { event.preventDefault(); newSession(); }
      else if (key === 'p') { event.preventDefault(); setSessionsOpen((o) => !o); }
      else if (event.shiftKey && key === 't') go('terminal');
      else if (key === ',') go('settings');
      else if (event.shiftKey && key === 'a') { event.preventDefault(); setQuickOpen((v) => !v); }
      else if (event.shiftKey && key === 'b') go('browser');
      else if (event.shiftKey && key === 'k') go('skills');
      else if (key === '1') { event.preventDefault(); setActivePanel(null); }
      else if (key === '2') go('browser');
      else if (key === '3') go('skills');
      else if (key === '4') go('settings');
      else if (key === '5') go('terminal');
      else if (event.shiftKey && key === 'l') { event.preventDefault(); setInput(''); }
      else if (event.shiftKey && key === '.') { event.preventDefault(); if (busy) stopCurrentRun(); }
      else if (event.shiftKey && key === 'h') {
        event.preventDefault();
        setActivePanel(null);
        setSessionsOpen(false);
        setQuickOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  const send = async (text: string) => {
    let q = text.trim();
    const filesToSend = attachments;
    if ((!q && !filesToSend.length) || busy) return;
    if (!settings.key || !models.length) {
      setActivePanel('settings');
      return;
    }
    if (!isElectron) {
      alert('Desktop app required.\n\nnpm run desktop');
      return;
    }

    let selectedSkill: Skill | undefined;
    const slash = q.match(/^\/([a-zA-Z0-9_-]+)(?:\s+|$)/);
    if (slash) {
      const wanted = slash[1].toLowerCase().replace(/[^a-z0-9]/g, '');
      selectedSkill = skills.find(
        (s) => s.enabled !== false && s.name.toLowerCase().replace(/[^a-z0-9]/g, '') === wanted
      );
      if (!selectedSkill) {
        alert('Skill /' + slash[1] + ' not found.');
        return;
      }
      q = q.slice(slash[0].length).trim() || 'Use the ' + selectedSkill.name + ' skill.';
    }

    const attachmentHint = filesToSend.length ? '\n\nAttached files: ' + filesToSend.map((f) => f.name).join(', ') : '';
    const displayText = (q || 'Please inspect the attached file(s).') + attachmentHint;
    setInput('');
    setAttachments([]);
    setBusy(true);

    let id = activeId;
    let history: AgentMessage[] = [];
    if (!id) {
      const newId = crypto.randomUUID();
      id = newId;
      const now = Date.now();
      setSessions((s) => [
        { id: newId, title: (q || filesToSend[0]?.name || 'Attached files').slice(0, 48), messages: [], activity: [{ kind: 'user', text: displayText }], createdAt: now, updatedAt: now, workspacePath: workspace },
        ...s,
      ]);
      setActiveId(newId);
    } else {
      history = session?.messages ?? [];
      patchSession(id, (s) => ({ ...s, activity: [...s.activity, { kind: 'user', text: displayText }] }));
    }

    const sid = id;
    setBusySessionId(sid);
    const ac = new AbortController();
    abortRef.current = ac;

    const skillHint = selectedSkill
      ? '\n\n[Skill: ' + selectedSkill.name + ']\n' + selectedSkill.instruction
      : skills.filter((s) => s.enabled !== false).length
        ? '\nPreferred skills: ' + skills.filter((s) => s.enabled !== false).map((s) => s.name).join(', ')
        : '';

    // Keep incomplete protocol markup out of the transcript until the closing tag arrives.
    let pendingAssistantText = '';
    const appendVisibleText = (value: string) => {
      if (!value) return;
      patchSession(sid, (s) => {
        const act = [...s.activity];
        const last = act[act.length - 1];
        if (last?.kind === 'text') act[act.length - 1] = { kind: 'text', text: last.text + value };
        else act.push({ kind: 'text', text: value });
        return { ...s, activity: act };
      });
    };
    const appendOptions = (question: string, options: { label: string; description?: string; value: string }[]) => {
      patchSession(sid, (s) => ({ ...s, activity: [...s.activity, { kind: 'options', question, options }] }));
    };
    const consumeAssistantText = (chunk: string, final = false) => {
      pendingAssistantText += chunk;
      const openTag = '<xoder-options>';
      const closeTag = '</xoder-options>';
      for (;;) {
        const marker = pendingAssistantText.indexOf(openTag);
        if (marker < 0) {
          if (final) {
            // A trailing partial tag is protocol data, not user-facing text.
            let keep = pendingAssistantText;
            for (let n = Math.min(openTag.length - 1, keep.length); n > 0; n--) {
              if (openTag.startsWith(keep.slice(-n))) { keep = keep.slice(0, -n); break; }
            }
            appendVisibleText(keep);
            pendingAssistantText = '';
          } else {
            let hold = 0;
            for (let n = Math.min(openTag.length - 1, pendingAssistantText.length); n > 0; n--) {
              if (openTag.startsWith(pendingAssistantText.slice(-n))) { hold = n; break; }
            }
            const safe = pendingAssistantText.slice(0, pendingAssistantText.length - hold);
            pendingAssistantText = pendingAssistantText.slice(safe.length);
            appendVisibleText(safe);
          }
          return;
        }
        if (marker > 0) {
          appendVisibleText(pendingAssistantText.slice(0, marker));
          pendingAssistantText = pendingAssistantText.slice(marker);
        }
        const close = pendingAssistantText.indexOf(closeTag, openTag.length);
        if (close < 0) {
          if (final) pendingAssistantText = '';
          return;
        }
        const payload = pendingAssistantText.slice(openTag.length, close);
        try {
          const parsed = JSON.parse(payload);
          if (typeof parsed.question === 'string' && Array.isArray(parsed.options)) {
            const options = parsed.options
              .filter((o: any) => typeof o?.label === 'string' && typeof o?.value === 'string')
              .slice(0, 5)
              .map((o: any) => ({ label: o.label, description: typeof o.description === 'string' ? o.description : undefined, value: o.value }));
            if (options.length) appendOptions(parsed.question, options);
          }
        } catch {
          appendVisibleText('I couldn’t render that choice prompt. Please ask me to repeat the question.');
        }
        pendingAssistantText = pendingAssistantText.slice(close + closeTag.length);
      }
    };

    const onEvent = (e: AgentEvent) => {
      if (e.type === 'text' && e.text) {
        consumeAssistantText(e.text);
      } else if (e.type === 'tool_start' && e.tool) {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'tool', call: e.tool!, status: 'running' }],
        }));
      } else if (e.type === 'tool_output' && e.tool && e.output) {
        patchSession(sid, (s) => ({
          ...s,
          activity: s.activity.map((a) =>
            a.kind === 'tool' && a.call.id === e.tool!.id && a.status === 'running'
              ? { ...a, output: (a.output || '') + e.output }
              : a
          ),
        }));
      } else if (e.type === 'tool_end' && e.tool && e.result) {
        patchSession(sid, (s) => ({
          ...s,
          activity: s.activity.map((a) =>
            a.kind === 'tool' && a.call.id === e.tool!.id && a.status === 'running'
              ? { ...a, call: e.tool!, result: e.result, status: 'done' as const }
              : a
          ),
        }));
      } else if (e.type === 'error') {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'error', text: e.error || 'Error' }],
        }));
      } else if (e.type === 'done') {
        consumeAssistantText('', true);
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
          shell: settings.shell,
          mode,
          reasoning: reasoning === 'Ultimate' ? 'xhigh' : reasoning === 'High' ? 'high' : reasoning === 'Low' ? 'low' : 'medium',
        },
        userMessage: filesToSend.length ? [
          { type: 'text', text: (q || 'Please inspect the attached file(s).') + skillHint + '\nMode: ' + mode + attachmentHint },
          ...filesToSend.filter((f) => f.mimeType.startsWith('image/')).map((f) => ({ type: 'image_url' as const, image_url: { url: 'data:' + f.mimeType + ';base64,' + f.data } })),
          ...filesToSend.filter((f) => !!f.text).map((f) => ({ type: 'text' as const, text: '\n\n--- Attached file: ' + f.name + ' ---\n' + f.text })),
        ] : q + skillHint + '\nMode: ' + mode,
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
    setBusySessionId(null);
  };

  if (!account.setupDone) {
    return (
      <div className="h-full flex flex-col bg-ink text-fog">
        <TitleBar />
        <div className="flex-1 flex items-center justify-center p-6">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md space-y-6">
            <div className="text-center space-y-2">
              <h1 className="text-3xl font-semibold tracking-tight">Xoder</h1>
              <p className="text-dim text-sm">Set up once, then build.</p>
            </div>
            <div className="space-y-4 border border-edge rounded-2xl p-5 bg-panel">
              <label className="block space-y-1.5">
                <span className="text-sm text-dim">Your name</span>
                <input autoFocus value={setupName} onChange={(e) => setSetupName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && finishSetup()}
                  className="w-full bg-ink border border-edge rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#555]"
                  placeholder="e.g. Davis" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-dim">API key (optional)</span>
                <input type="password" value={setupKey} onChange={(e) => setSetupKey(e.target.value)}
                  className="w-full bg-ink border border-edge rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#555]"
                  placeholder="sk-…" />
              </label>
              {setupError && <p className="text-xs text-red-400">{setupError}</p>}
              <button onClick={finishSetup} disabled={!setupName.trim()}
                className="w-full py-3 rounded-full bg-fog text-ink font-medium disabled:opacity-40">
                Continue
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const composer = (
    <form
      onSubmit={(e) => { e.preventDefault(); send(input); }}
      className="xoder-composer w-full max-w-2xl mx-auto relative"
    >
      {slashSuggestions.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-edge bg-[#111] shadow-2xl">
          <div className="px-3 py-2 border-b border-edge text-[10px] uppercase tracking-wider text-dim">Skills</div>
          <div className="max-h-56 overflow-y-auto">
            {slashSuggestions.map((skill) => (
              <button key={skill.id} type="button"
                onClick={() => setInput('/' + skillCommand(skill.name) + ' ')}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-[#1a1a1a]">
                <span className="min-w-0">
                  <span className="block text-sm text-fog">/{skillCommand(skill.name)}</span>
                  <span className="block text-xs text-dim truncate">{skill.description}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
        <div className="relative">
          <button type="button" onClick={() => { setModeMenuOpen((o) => !o); setModelMenuOpen(false); setReasoningMenuOpen(false); }}
            className="rounded-full border border-edge bg-[#141414] px-3 py-1.5 text-xs text-dim hover:text-fog">
            {mode[0].toUpperCase() + mode.slice(1)} ⌄
          </button>
          {modeMenuOpen && (
            <div className="absolute bottom-full left-0 z-40 mb-2 w-36 rounded-xl border border-edge bg-[#111] p-1">
              {(['build', 'plan', 'ask', 'debug', 'review', 'explain'] as const).map((m) => (
                <button key={m} type="button" onClick={() => { setMode(m); setModeMenuOpen(false); }}
                  className={'block w-full rounded-lg px-3 py-2 text-left text-xs capitalize ' + (mode === m ? 'bg-[#222] text-fog' : 'text-dim hover:bg-[#1a1a1a]')}>
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
        {models.length > 0 && (
          <div className="relative">
            <button type="button" onClick={() => { setModelMenuOpen((o) => !o); setModeMenuOpen(false); setReasoningMenuOpen(false); }}
              className="max-w-[180px] truncate rounded-full border border-edge bg-[#141414] px-3 py-1.5 text-xs text-dim hover:text-fog">
              {currentModel || 'Model'} ⌄
            </button>
            {modelMenuOpen && (
              <div className="absolute bottom-full left-0 z-40 mb-2 max-h-48 w-64 overflow-y-auto rounded-xl border border-edge bg-[#111] p-1">
                {models.map((m) => (
                  <button key={m} type="button" onClick={() => { setModel(m); setModelMenuOpen(false); }}
                    className={'block w-full rounded-lg px-3 py-2 text-left text-xs truncate ' + (currentModel === m ? 'bg-[#222] text-fog' : 'text-dim hover:bg-[#1a1a1a]')}>
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="relative">
          <button type="button" onClick={() => { setReasoningMenuOpen((o) => !o); setModeMenuOpen(false); setModelMenuOpen(false); }}
            className="rounded-full border border-edge bg-[#141414] px-3 py-1.5 text-xs text-dim hover:text-fog">
            {reasoning} ⌄
          </button>
          {reasoningMenuOpen && (
            <div className="absolute bottom-full left-0 z-40 mb-2 w-36 rounded-xl border border-edge bg-[#111] p-1">
              {(['Ultimate', 'High', 'Medium', 'Balanced', 'Low'] as ReasoningLevel[]).map((r) => (
                <button key={r} type="button" onClick={() => { setSettings({ ...settings, reasoning: r }); setReasoningMenuOpen(false); }}
                  className={'block w-full rounded-lg px-3 py-2 text-left text-xs ' + (reasoning === r ? 'bg-[#222] text-fog' : 'text-dim hover:bg-[#1a1a1a]')}>
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {attachments.length > 0 && <div className="flex flex-wrap gap-2 px-2 pb-2">{attachments.map((file) => <span key={file.path} title={file.path} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-edge bg-[#151515] px-2.5 py-1.5 text-xs text-dim"><span className="max-w-48 truncate">{file.name}</span><button type="button" aria-label={'Remove ' + file.name} onClick={() => setAttachments((all) => all.filter((f) => f.path !== file.path))} className="text-dim hover:text-fog">×</button></span>)}</div>}
      <div className="composer-shell flex items-end gap-2 rounded-[28px] border border-edge bg-[#111] px-3 py-2.5">
        <button type="button" disabled={attaching || busy} title="Attach files" aria-label="Attach files" onClick={async () => { if (!window.xoder) return; setAttaching(true); try { const result = await window.xoder.selectFiles(); if (result.ok && result.files?.length) setAttachments((all) => [...all, ...result.files!].filter((file, index, list) => list.findIndex((item) => item.path === file.path) === index).slice(0, 10)); else if (result.error) alert(result.error); } finally { setAttaching(false); } }} className="mb-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-edge text-dim hover:text-fog disabled:opacity-40"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg></button>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={1}
          placeholder="Ask Xoder to build, change, or explain something…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          className="flex-1 min-w-0 resize-none bg-transparent outline-none text-sm text-fog placeholder:text-dim leading-relaxed px-2 py-2 max-h-36"
        />
        {busy ? (
          <button type="button" onClick={stopCurrentRun}
            className="shrink-0 rounded-full border border-edge px-4 py-2 text-sm text-dim hover:text-fog">
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim() && attachments.length === 0}
            className="shrink-0 rounded-full bg-fog text-ink px-5 py-2 text-sm font-medium disabled:opacity-35">
            Run
          </button>
        )}
      </div>
      <p className="text-[11px] text-dim px-2 pt-2">Type / for skills · Ctrl+P sessions · Ctrl+Shift+A quick assistant</p>
    </form>
  );

  return (
    <div className={`xoder-shell h-full flex flex-col bg-ink text-fog overflow-hidden ${isElectron ? 'electron-window' : ''}`}>
      <div className="xoder-topbar shrink-0 border-b border-edge flex items-center gap-3 px-4 bg-ink"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
        <button type="button" onClick={() => setSessionsOpen((o) => !o)} title="Toggle sessions (Ctrl+P)"
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-dim hover:text-fog hover:bg-[#1a1a1a]"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h16M4 17h10"/></svg>
        </button>
        <button onClick={() => setQuickOpen((v) => !v)} title="Quick assistant"
          className="inline-flex items-center gap-2 rounded-full border border-edge px-3 py-1.5 text-xs text-dim hover:text-fog hover:bg-[#1a1a1a]"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          Quick assistant
        </button>
        {busy && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-edge bg-[#141414] px-2.5 py-1 text-[11px] text-dim">
            <IconSpinner className="animate-spin" /> Working
          </span>
        )}
        <div className="flex-1" />
        <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}><TitleBar /></div>
      </div>

      <div className="flex-1 flex min-h-0">
        <nav className="xoder-rail w-14 shrink-0 border-r border-edge flex flex-col items-center py-3 gap-1 bg-ink">
          <div className="w-8 h-8 rounded-lg bg-[#1a1a1a] border border-edge flex items-center justify-center text-fog text-xs font-bold mb-3">X</div>
          {NAV.map((n) => (
            <button key={n.id} title={n.label}
              onClick={() => { if (n.id === 'chat') setActivePanel(null); else setActivePanel(n.id as Exclude<View, 'chat'>); }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
                (n.id === 'chat' && !activePanel) || activePanel === n.id
                  ? 'bg-[#1a1a1a] text-fog'
                  : 'text-dim hover:text-fog hover:bg-[#141414]'
              }`}>
              {n.icon}
            </button>
          ))}
          <div className="flex-1" />
          <button title="New session" onClick={newSession}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-dim hover:text-fog hover:bg-[#141414]">
            <IconHome />
          </button>
          <div className="w-8 h-8 rounded-full bg-[#1a1a1a] border border-edge flex items-center justify-center text-xs font-bold text-fog mt-1" title={account.name}>
            {account.name.slice(0, 1).toUpperCase()}
          </div>
        </nav>

        {sessionsOpen && (
          <aside className="xoder-conversations w-56 shrink-0 border-r border-edge flex flex-col bg-[#0e0e0e]">
            <div className="p-3 border-b border-edge">
              <button onClick={newSession} className="xoder-new-session w-full py-2.5 rounded-full text-sm font-medium">
                New session
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {sessions.filter((s) => !s.archived).map((s) => (
                <div key={s.id} className={`group flex items-center rounded-lg text-sm ${s.id === activeId ? 'bg-[#1a1a1a]' : 'hover:bg-[#141414]'}`}>
                  <button onClick={() => { setActiveId(s.id); setActivePanel(null); setSessionsOpen(false); }}
                    className="flex-1 text-left truncate px-2.5 py-2">{s.title}</button>
                  <button onClick={() => removeSession(s.id)} className="px-2 opacity-0 group-hover:opacity-100 text-dim hover:text-fog">×</button>
                </div>
              ))}
            </div>
          </aside>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          {!activePanel && (
            empty ? (
              <div className="flex-1 flex flex-col items-center justify-center px-4 pb-[12vh]">
                <div className="text-center mb-10 space-y-3">
                  <h1 className="text-5xl md:text-6xl font-semibold tracking-[-0.04em] text-fog">Xoder</h1>
                  <div className="h-6 relative overflow-hidden">
                    <AnimatePresence mode="wait">
                      <motion.p
                        key={splashIndex}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.35 }}
                        className="text-dim text-sm absolute inset-x-0"
                      >
                        {SPLASH[splashIndex]}
                      </motion.p>
                    </AnimatePresence>
                  </div>
                </div>
                <div className="w-full max-w-2xl">{composer}</div>
              </div>
            ) : (
              <>
                <div className="xoder-chat-scroll flex-1 overflow-y-auto">
                  <div className="xoder-chat-content max-w-2xl mx-auto px-4 py-6 space-y-4">
                    {activity.map((item, i) => (
                      <Row key={i} item={item} onSelectOption={(value) => setInput(value)} />
                    ))}
                    {busy && activeId === busySessionId && (
                      <div className="flex items-center gap-2 text-dim text-xs">
                        <IconSpinner className="animate-spin" /> Working…
                      </div>
                    )}
                    <div ref={endRef} />
                  </div>
                </div>
                <div className="xoder-composer-wrap shrink-0 border-t border-edge p-4 bg-ink">
                  {composer}
                </div>
              </>
            )
          )}

          {activePanel && (
            <div className="absolute inset-0 z-20 bg-ink flex flex-col min-h-0">
              <div className="flex-1 min-h-0">
                {activePanel === 'settings' && (
                  <SettingsPage settings={settings} onChange={setSettings} onResetAll={resetAll} />
                )}
                {activePanel === 'skills' && <Skills enabled={skills} onChange={setSkills} />}
                {activePanel === 'browser' && <Browser />}
                {activePanel === 'terminal' && <Terminal cwd={workspace || '.'} onCwdChange={setWorkspace} />}
              </div>
            </div>
          )}
        </div>

        {quickOpen && (
          <aside className="xoder-quick-panel w-80 shrink-0 border-l border-edge flex flex-col bg-[#0e0e0e]">
            <div className="h-12 border-b border-edge flex items-center justify-between px-3">
              <span className="text-sm font-medium">Quick assistant</span>
              <button onClick={() => setQuickOpen(false)} className="text-dim hover:text-fog">×</button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2 text-sm">
              {quickMessages.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'text-right text-fog' : 'text-dim'}>{m.content}</div>
              ))}
            </div>
            <form className="p-3 border-t border-edge" onSubmit={(e) => {
              e.preventDefault();
              const q = quickInput.trim();
              if (!q) return;
              setQuickMessages((ms) => [...ms, { role: 'user', content: q }, { role: 'assistant', content: 'Use the main composer for full agent work.' }]);
              setQuickInput('');
            }}>
              <input value={quickInput} onChange={(e) => setQuickInput(e.target.value)}
                placeholder="Ask anything…"
                className="w-full bg-ink border border-edge rounded-full px-3 py-2 text-sm outline-none focus:border-[#555]" />
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}

function Row({ item, onSelectOption }: { item: ActivityItem; onSelectOption: (value: string) => void }) {
  if (item.kind === 'user') {
    return <div className="ml-auto max-w-[85%] bg-[#1a1a1a] rounded-2xl px-3.5 py-2 text-sm">{item.text}</div>;
  }
  if (item.kind === 'error') {
    return (
      <div className="flex items-start gap-2 text-sm border border-red-500/40 bg-red-500/10 text-red-300 rounded-xl px-3 py-2">
        <IconAlert className="shrink-0 mt-0.5" />
        <span>{item.text}</span>
      </div>
    );
  }
  if (item.kind === 'tool') {
    const label = toolLabel(item.call, item.result);
    const details = item.result?.fileContent ?? item.result?.output ?? item.output ?? '';
    const args = Object.entries(item.call.args || {});
    const command = item.call.name === 'run_command' ? String(item.call.args.command || '') : '';
    return (
      <details open={item.status === 'running' && item.call.name === 'run_command'} className="group/action w-full text-sm">
        <summary className="flex list-none cursor-pointer items-center gap-3 py-2 text-[#aaa] hover:text-[#eee] [&::-webkit-details-marker]:hidden">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[#888]">
            {item.call.name === 'run_command' ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/></svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.6 1.21 3.23.92.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.53 0-1.22.44-2.21 1.15-2.99-.12-.28-.5-1.42.11-2.95 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.11-1.44 3.05-1.14 3.05-1.14.61 1.53.23 2.67.11 2.95.72.78 1.15 1.77 1.15 2.99 0 4.3-2.61 5.25-5.1 5.52.4.35.75 1.03.75 2.08V22c0 .29.2.63.76.53A11.1 11.1 0 0 0 12 .9Z"/></svg>
            )}
          </span>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {item.status === 'running' ? <IconSpinner className="animate-spin shrink-0" /> : item.result?.ok ? <IconCheck className="shrink-0" /> : <IconAlert className="shrink-0 text-red-400" />}
          <span className="text-[10px] text-[#666] transition-transform group-open/action:rotate-180">⌄</span>
        </summary>
        <div className="ml-8 mb-3 space-y-3 border-l border-[#292929] pl-4 text-xs text-[#aaa]">
          {command && <div className="space-y-1"><div className="uppercase tracking-wider text-[10px] text-[#666]">Command</div><pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-[#101010] p-3 font-mono text-[#ddd]">{command}</pre></div>}
          {args.length > 0 && !command && <div className="space-y-1"><div className="uppercase tracking-wider text-[10px] text-[#666]">Action details</div><pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-[#101010] p-3 font-mono text-[#ccc]">{JSON.stringify(item.call.args, null, 2)}</pre></div>}
          {item.result?.filePath && <div className="text-[#888]">File: <span className="text-[#bbb]">{item.result.filePath}</span></div>}
          {details && <div className="space-y-1"><div className="uppercase tracking-wider text-[10px] text-[#666]">{item.result?.fileContent !== undefined ? 'File content' : item.call.name === 'run_command' ? 'Output' : 'Result'}</div><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#101010] p-3 font-mono text-[#ccc]">{details}</pre></div>}
          {item.status === 'running' && !details && <div className="text-[#777]">Command is running — waiting for output…</div>}
          {item.status === 'running' && details && item.call.name === 'run_command' && <div className="text-[#777]">Live output · command is still running</div>}
          {item.result?.exitCode !== undefined && <div className="text-[#777]">Exit code: {item.result.exitCode}{item.result.durationMs !== undefined ? ' · ' + item.result.durationMs + ' ms' : ''}</div>}
        </div>
      </details>
    );
  }
  if (item.kind === 'options') {
    return (
      <div className="my-3 w-full max-w-xl space-y-3 rounded-2xl border border-[#303030] bg-[#141414] p-4 shadow-sm">
        <div className="space-y-1">
          <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#777]">A quick question</div>
          <p className="text-[15px] font-medium leading-relaxed text-[#eee]">{item.question}</p>
        </div>
        <div className="space-y-2">
          {item.options.map((o, index) => (
            <button key={o.value} type="button" onClick={() => onSelectOption(o.value)}
              className="group flex w-full items-start gap-3 rounded-xl border border-[#303030] bg-[#191919] px-3.5 py-3 text-left transition hover:border-[#666] hover:bg-[#202020] focus:outline-none focus:ring-2 focus:ring-[#777]">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#666] text-[10px] text-[#999] group-hover:border-[#aaa] group-hover:text-[#eee]">{String.fromCharCode(65 + index)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-[#e5e5e5]">{o.label}</span>
                {o.description && <span className="mt-1 block text-xs leading-relaxed text-[#888]">{o.description}</span>}
              </span>
              <span className="pt-0.5 text-xs text-[#666] opacity-0 transition group-hover:opacity-100">Use this</span>
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[#777]">Choose an option to place it in your message box. You can edit it before sending.</p>
      </div>
    );
  }
  return (
    <div className="prose-x text-sm">
      <ReactMarkdown>{item.text.replace(/<xoder-options>[\s\S]*?(?:<\/xoder-options>|$)/gi, '').replace(/<\/?xoder-options>/gi, '')}</ReactMarkdown>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import TitleBar from './components/TitleBar';
import Browser from './components/Browser';
import Skills from './components/Skills';
import SettingsPage from './components/SettingsPage';
import Terminal from './components/Terminal';
import {
  IconChat,
  IconBrowser,
  IconSkills,
  IconSettings,
  IconPlus,
  IconHome,
  IconCheck,
  IconSpinner,
  IconAlert,
  IconTerminal,
} from './components/Icons';
import { runAgent, type AgentMessage, type AgentEvent } from './lib/agent';
import { stopActiveCommands, toolLabel, type ToolCall, type ToolResult } from './lib/tools';

type ReasoningLevel = 'Ultimate' | 'High' | 'Medium' | 'Balanced' | 'Low';

type Settings = {
  key: string;
  base: string;
  models: string;
  autoApprove: boolean;
  maxToolRounds: number;
  shell: 'cmd' | 'pwsh';
  reasoning?: ReasoningLevel;
};

type Account = { name: string; setupDone: boolean };
type Skill = { id: string; name: string; description: string; instruction: string; enabled?: boolean };
const DEFAULT_SKILLS: Skill[] = [
  { id: 'skill-creator', name: 'Skill Creator', description: 'Create reusable skills from a goal or workflow.', instruction: 'When asked to create a skill, design a reusable playbook with a concise name, description and detailed instruction. At the end of your final response, emit exactly one machine-readable block in this format: <xoder-skill>{\"name\":\"Skill Name\",\"description\":\"Short description\",\"instruction\":\"Full reusable instructions\"}</xoder-skill>. The app automatically saves valid blocks as custom skills. Do not emit this block unless you have actually created a useful skill.' },
  { id: 'simple-work', name: 'Simple Work', description: 'Handle everyday coding and computer tasks clearly.', instruction: 'Prefer simple, reliable solutions. Explain briefly, inspect before editing, and verify changes.' },
];

type Session = {
  id: string;
  title: string;
  messages: AgentMessage[];
  activity: ActivityItem[];
  pinned?: boolean;
  archived?: boolean;
  createdAt?: number;
  updatedAt?: number;
  workspacePath?: string;
};

type ActivityItem =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall; result?: ToolResult; status: 'running' | 'done' }
  | { kind: 'error'; text: string }
  | { kind: 'user'; text: string }
  | { kind: 'options'; question: string; options: { label: string; description?: string; value: string }[]; selected?: string };

type View = 'chat' | 'browser' | 'skills' | 'settings' | 'terminal';

const DEFAULTS: Settings = {
  key: '',
  base: 'https://openrouter.ai/api/v1',
  models: 'anthropic/claude-sonnet-4\nopenai/gpt-4o\ngoogle/gemini-2.5-pro',
  autoApprove: true,
  maxToolRounds: 20,
  shell: 'cmd',
  reasoning: 'Balanced',
};

function formatAssistantMarkup(content: string): string {
  return content
    .replace(/<xoder-options>\s*(\{[\s\S]*?\})\s*<\/xoder-options>/gi, (_block, raw) => {
      try {
        const parsed = JSON.parse(raw) as { question?: string; options?: (string | { label?: string; description?: string; value?: string })[] };
        if (!Array.isArray(parsed.options)) return '';
        const choices = parsed.options.slice(0, 8).map((option) => {
          if (typeof option === 'string') return option;
          const label = String(option.label || option.value || '').trim();
          const description = String(option.description || '').trim();
          return label ? '- **' + label + '**' + (description ? ' — ' + description : '') : '';
        }).filter(Boolean);
        return choices.length ? '**' + String(parsed.question || 'Choose an option') + '**\n\n' + choices.join('\n') : '';
      } catch { return ''; }
    })
    .replace(/<xoder-skill>[\s\S]*?<\/xoder-skill>/gi, '')
    .replace(/<\/?xoder-(?:options|skill)>/gi, '')
    .trim();
}

const STARTERS = [
  'Create a Vite + React + Tailwind todo app',
  'Scaffold an Express API with /health',
  'Make a Phaser snake game in one HTML file',
  'Build a simple Node CLI that prints hello',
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
      const legacyKeys: Record<string, string[]> = {
        'xoder.sessions.v3': ['xoder.sessions.v2', 'xoder.sessions', 'xoder.chats'],
        'xoder.settings.v3': ['xoder.settings.v2', 'xoder.settings'],
        'xoder.skills.v2': ['xoder.skills'],
      };
      for (const key of [name, ...(legacyKeys[name] || [])]) {
        const stored = localStorage.getItem(key);
        if (!stored) continue;
        const parsed = JSON.parse(stored);
        if ((name.includes('sessions') || name.includes('skills')) && !Array.isArray(parsed)) continue;
        return parsed as T;
      }
      return init;
    } catch {
      return init;
    }
  });
  const [hydrated, setHydrated] = useState(() => !window.xoder?.isElectron);

  // SQLite is authoritative in Electron. Existing localStorage values are kept as
  // the migration source and are imported automatically when a database key is absent.
  useEffect(() => {
    const api = window.xoder;
    if (!api?.isElectron || !api.storageGet) {
      setHydrated(true);
      return;
    }
    let active = true;
    api.storageGet(name).then((result) => {
      if (!active) return;
      if (result.ok && typeof result.value === 'string') {
        try { setV(JSON.parse(result.value) as T); }
        catch { /* Keep the recoverable localStorage copy if a row is malformed. */ }
      }
      setHydrated(true);
    }).catch(() => {
      if (active) setHydrated(true);
    });
    return () => { active = false; };
  }, [name]);

  useEffect(() => {
    if (!hydrated) return;
    const serialized = JSON.stringify(v);
    try { localStorage.setItem(name, serialized); } catch { /* Browser storage can be unavailable. */ }
    if (window.xoder?.isElectron && window.xoder.storageSet) {
      void window.xoder.storageSet(name, serialized).then((result) => {
        if (!result.ok) console.error('[Xoder storage]', result.error);
      }).catch((error) => console.error('[Xoder storage]', error));
    }
  }, [name, v, hydrated]);

  return [v, setV, hydrated] as const;
}

export default function App() {
  const [account, setAccount, accountHydrated] = useStored<Account>('xoder.account', { name: '', setupDone: false });
  const [sessions, setSessions, sessionsHydrated] = useStored<Session[]>('xoder.sessions.v3', []);
  const [settings, setSettings, settingsHydrated] = useStored<Settings>('xoder.settings.v3', DEFAULTS);
  const [skills, setSkills, skillsHydrated] = useStored<Skill[]>('xoder.skills.v2', DEFAULT_SKILLS);
  const [quickInput, setQuickInput] = useState('');
  const [quickMessages, setQuickMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [quickBusy, setQuickBusy] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<{ name: string; type: string; content: string; image?: string }[]>([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [activePanel, setActivePanel] = useState<Exclude<View, 'chat'> | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [conversationWidth, setConversationWidth] = useState(264);
  const [resizingConversations, setResizingConversations] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [mode, setMode] = useState<'build' | 'plan' | 'ask' | 'debug' | 'review' | 'explain'>('build');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [reasoningMenuOpen, setReasoningMenuOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [view, setView] = useState<View>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [workspace, setWorkspace] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const stopCurrentRun = () => {
    const controller = abortRef.current;
    if (!controller) return;
    setStopping(true);
    controller.abort();
    // Cancel the network request and terminate any active shell process tree.
    void stopActiveCommands();
  };
  const endRef = useRef<HTMLDivElement>(null);
  const quickEndRef = useRef<HTMLDivElement>(null);
  const isElectron = !!window.xoder?.isElectron;
  const isBrowserWindow = new URLSearchParams(window.location.search).get('window') === 'browser';

  const models = settings.models.split('\n').map((m) => m.trim()).filter(Boolean);
  const currentModel = models.includes(model) ? model : models[0] ?? '';
  const reasoning = settings.reasoning ?? 'Balanced';
  const session = sessions.find((s) => s.id === activeId) ?? null;
  const activity = session?.activity ?? [];
  const slashMatch = input.match(/^\/([^\s]*)$/);
  const slashQuery = slashMatch?.[1]?.toLowerCase() ?? null;
  const slashSuggestions = slashQuery === null ? [] : skills
    .filter((skill) => skill.enabled !== false)
    .filter((skill) => !slashQuery || skill.name.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(slashQuery.replace(/[^a-z0-9]/g, '')));
  const skillCommand = (name: string) => name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  useEffect(() => {
    const api = window.xoder;
    if (isElectron && !isBrowserWindow && api && !workspace) {
      api.getPath('documents').then(async (res) => {
        if (res.ok && res.path) {
          const separator = api.platform === 'win32' ? '\\' : '/';
          const root = res.path.replace(/[\\/]$/, '') + separator + 'Xoder';
          const created = await api.createFolder(root);
          if (created.ok) setWorkspace(root);
        }
      });
    }
  }, [isElectron, workspace]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activity.length, busy]);

  useEffect(() => {
    if (!resizingConversations) return;
    const move = (event: MouseEvent) => setConversationWidth(Math.min(460, Math.max(200, event.clientX - 56)));
    const stop = () => setResizingConversations(false);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', stop); };
  }, [resizingConversations]);

  useEffect(() => { quickEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [quickMessages, quickOpen]);

  const patchSession = useCallback(
    (id: string, fn: (s: Session) => Session) => {
      setSessions((all) => all.map((s) => (s.id === id ? { ...fn(s), updatedAt: Date.now() } : s)));
    },
    [setSessions]
  );

  const newSession = () => {
    if (quickMessages.length) {
      const transcript = quickMessages.map((m) => (m.role === 'user' ? 'You: ' : 'Quick assistant: ') + m.content).join('\n\n');
      if (activeId) patchSession(activeId, (s) => ({ ...s, activity: [...s.activity, { kind: 'text', text: '**Quick assistant chat**\n\n' + transcript }] }));
      else {
        const quickSessionId = crypto.randomUUID();
        setSessions((all) => [{ id: quickSessionId, title: 'Quick assistant chat', messages: [], activity: [{ kind: 'text', text: transcript }], createdAt: Date.now(), updatedAt: Date.now(), workspacePath: workspace }, ...all]);
      }
    }
    setQuickMessages([]);
    setQuickInput('');
    setActiveId(null);
    setSessionsOpen(false);
    setActivePanel(null);
    setView('chat');
  };

  const shortcutNewSession = useRef(newSession);
  shortcutNewSession.current = newSession;

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) {
        if (event.key === 'Escape') {
          setSessionsOpen(false);
          setActivePanel(null);
          setQuickOpen(false);
          setPlusOpen(false);
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === 'n') {
        event.preventDefault();
        shortcutNewSession.current();
      } else if (key === 'p' && !event.shiftKey) {
        event.preventDefault();
        setSessionsOpen((open) => !open);
      } else if (event.shiftKey && key === 't') {
        event.preventDefault();
        setView('chat');
        setActivePanel('terminal');
      } else if (key === ',') {
        event.preventDefault();
        setView('chat');
        setActivePanel('settings');
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const renameSession = (id: string, currentTitle: string) => { setRenamingSessionId(id); setRenameDraft(currentTitle); };
  const commitSessionRename = (id: string) => {
    const title = renameDraft.trim();
    if (title) patchSession(id, (s) => ({ ...s, title: title.slice(0, 80) }));
    setRenamingSessionId(null); setRenameDraft('');
  };

  const togglePinSession = (id: string) => {
    patchSession(id, (s) => ({ ...s, pinned: !s.pinned }));
  };

  const archiveSession = (id: string) => {
    patchSession(id, (s) => ({ ...s, archived: true }));
    if (id === activeId) {
      setActiveId(null);
      setView('chat');
    }
  };

  const restoreSession = (id: string) => {
    patchSession(id, (s) => ({ ...s, archived: false }));
  };

  const duplicateSession = (id: string) => {
    const source = sessions.find((s) => s.id === id);
    if (!source) return;
    const now = Date.now();
    const copy: Session = {
      ...JSON.parse(JSON.stringify(source)),
      id: crypto.randomUUID(),
      title: (source.title || 'Untitled session').slice(0, 72) + ' copy',
      pinned: false,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    setSessions((all) => [copy, ...all]);
    setActiveId(copy.id);
    setSessionsOpen(false);
    setActivePanel(null);
    setView('chat');
  };

  const removeSession = (id: string) => {
    const target = sessions.find((s) => s.id === id);
    if (!window.confirm(`Delete "${target?.title || 'this session'}"? This cannot be undone.`)) return;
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

  const resetAll = () => {
    const keys = [
      'xoder.account',
      'xoder.sessions.v3',
      'xoder.sessions.v2',
      'xoder.sessions',
      'xoder.settings.v3',
      'xoder.settings.v2',
      'xoder.settings',
      'xoder.skills',
      'xoder.chats',
    ];
    try { for (const k of keys) localStorage.removeItem(k); } catch { /* Continue clearing in-memory and SQLite-backed state. */ }
    setAccount({ name: '', setupDone: false });
    setSessions([]);
    setSettings(DEFAULTS);
    setSkills(DEFAULT_SKILLS);
    setActiveId(null);
    setActivePanel(null);
    setView('chat');
    setSetupName('');
    setSetupKey('');
    setSetupError('');
    setQuickMessages([]);
    setQuickInput('');
    setQuickOpen(false);
  };

  const askWhileWorking = async () => {
    const question = quickInput.trim();
    if (!question || quickBusy) return;
    if (!settings.key || !currentModel) {
      setQuickMessages((items) => [...items, { role: 'assistant', content: 'Add an API key and model in Settings to use Quick Assistant.' }]);
      return;
    }
    setQuickInput('');
    const next = [...quickMessages, { role: 'user' as const, content: question }];
    setQuickMessages(next);
    setQuickBusy(true);
    try {
      const liveActivity = busy && busySessionId ? (sessions.find((s) => s.id === busySessionId)?.activity ?? []).slice(-8).map((item) => item.kind === 'tool' ? toolLabel(item.call, item.result) : item.kind === 'text' ? item.text : item.kind === 'user' ? item.text : item.kind === 'error' ? item.text : '').join('\n') : '';
      const response = await fetch(settings.base.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.key },
        body: JSON.stringify({
          model: currentModel, stream: false,
          reasoning: { effort: ({ Ultimate: 'xhigh', High: 'high', Medium: 'medium', Balanced: 'low', Low: 'minimal' } as const)[reasoning] },
          messages: [
            { role: 'system', content: 'You are Xoder Quick Assistant, a separate general-purpose chat companion. You have NO tools, filesystem access, browser access, terminal access, or ability to control the main agent. Answer everyday questions normally. If asked what the main agent is doing, use only this optional live activity context and be transparent if it is empty: ' + (liveActivity || 'No main task is currently running.') },
            ...next.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || 'API ' + response.status);
      setQuickMessages((items) => [...items, { role: 'assistant', content: data.choices?.[0]?.message?.content || 'No response.' }]);
    } catch (error) {
      setQuickMessages((items) => [...items, { role: 'assistant', content: 'Quick assistant failed: ' + (error as Error).message }]);
    } finally { setQuickBusy(false); }
  };

  const send = async (text: string, attachments = pendingAttachments) => {
    let q = text.trim();
    if (!q && attachments.length) q = 'Please inspect these attached files: ' + attachments.map((file) => file.name).join(', ');
    if (!q || busy) return;
    let selectedSkill: Skill | undefined;
    const slash = q.match(/^\/([a-zA-Z0-9_-]+)(?:\s+|$)/);
    if (slash) {
      const wanted = slash[1].toLowerCase().replace(/[^a-z0-9]/g, '');
      selectedSkill = skills.find((skill) => skill.enabled !== false && skill.name.toLowerCase().replace(/[^a-z0-9]/g, '') === wanted);
      if (!selectedSkill) {
        alert('Skill /' + slash[1] + ' was not found. Check the Skills page.');
        return;
      }
      q = q.slice(slash[0].length).trim() || ('Use the ' + selectedSkill.name + ' skill and explain what it can do.');
    }
    if (!settings.key || !models.length) {
      setView('chat');
      setActivePanel('settings');
      return;
    }
    if (!isElectron) {
      alert('Desktop app required for the agent.\n\nnpm run desktop');
      return;
    }

    setInput('');
    setPendingAttachments([]);
    setBusy(true);
    setStopping(false);
    setView('chat');

    let id = activeId;
    let history: AgentMessage[] = [];

    if (!id) {
      const newId = crypto.randomUUID();
      id = newId;
      const now = Date.now();
      setSessions((s) => [
        { id: newId, title: q.slice(0, 48), messages: [], activity: [{ kind: 'user', text: q }], createdAt: now, updatedAt: now, workspacePath: workspace },
        ...s,
      ]);
      setActiveId(newId);
    } else {
      history = session?.messages ?? [];
      patchSession(id, (s) => ({
        ...s,
        activity: [...s.activity, { kind: 'user', text: q }],
      }));
    }

    const sid = id!;
    setBusySessionId(sid);
    const ac = new AbortController();
    abortRef.current = ac;

    const skillsToApply = selectedSkill ? [selectedSkill] : [];
    const skillHint = skillsToApply.length ? '\n\nApply these skills where relevant:\n' + skillsToApply.map((s) => '## ' + s.name + '\n' + s.description + '\n' + s.instruction).join('\n\n') : '';

    // The model can split control tags across SSE token boundaries. Buffer the
    // incomplete suffix so control blocks are parsed only after their full JSON arrives.
    let pendingAgentText = '';
    const appendAgentText = (raw: string, flush = false) => {
      pendingAgentText += raw;
      const act: ActivityItem[] = [];
      const markers = [
        { open: '<xoder-options>', close: '</xoder-options>', kind: 'options' as const },
        { open: '<xoder-skill>', close: '</xoder-skill>', kind: 'skill' as const },
      ];
      let visible = '';
      const flushVisible = () => {
        if (visible.trim()) act.push({ kind: 'text', text: visible });
        visible = '';
      };
      while (pendingAgentText) {
        const lower = pendingAgentText.toLowerCase();
        const found = markers
          .map((marker) => ({ marker, index: lower.indexOf(marker.open) }))
          .filter((entry) => entry.index >= 0)
          .sort((a, b) => a.index - b.index)[0];
        if (!found) {
          if (flush) {
            visible += pendingAgentText.replace(/<\/?xoder-(?:options|skill)>/gi, '');
            pendingAgentText = '';
          } else {
            const keep = markers.reduce((max, marker) => {
              const maxLength = Math.min(marker.open.length - 1, pendingAgentText.length);
              for (let length = maxLength; length > max; length--) {
                if (pendingAgentText.toLowerCase().endsWith(marker.open.slice(0, length))) return length;
              }
              return max;
            }, 0);
            visible += keep ? pendingAgentText.slice(0, -keep) : pendingAgentText;
            pendingAgentText = keep ? pendingAgentText.slice(-keep) : '';
          }
          flushVisible();
          break;
        }
        if (found.index > 0) visible += pendingAgentText.slice(0, found.index);
        flushVisible();
        const bodyStart = found.index + found.marker.open.length;
        const closeIndex = lower.indexOf(found.marker.close, bodyStart);
        if (closeIndex < 0) {
          if (flush) {
            pendingAgentText = pendingAgentText.slice(bodyStart);
            continue;
          }
          pendingAgentText = pendingAgentText.slice(found.index);
          break;
        }
        const body = pendingAgentText.slice(bodyStart, closeIndex).trim();
        if (found.marker.kind === 'options') {
          try {
            const parsed = JSON.parse(body) as { question?: string; options?: (string | { label?: string; description?: string; value?: string })[] };
            if (Array.isArray(parsed.options)) {
              const options = parsed.options.slice(0, 8).map((option) => {
                if (typeof option === 'string') return { label: option, value: option };
                const label = String(option.label || option.value || '').trim();
                return { label, description: option.description, value: String(option.value || label) };
              }).filter((option) => option.label && option.value);
              if (options.length) act.push({ kind: 'options', question: String(parsed.question || 'Choose an option'), options });
            }
          } catch {
            // Ignore malformed control blocks rather than exposing raw markup in chat.
          }
        }
        pendingAgentText = pendingAgentText.slice(closeIndex + found.marker.close.length);
      }
      flushVisible();
      if (act.length) {
        patchSession(sid, (sessionState) => {
          const next = [...sessionState.activity];
          for (const item of act) {
            if (item.kind === 'text') {
              const last = next[next.length - 1];
              if (last?.kind === 'text') next[next.length - 1] = { kind: 'text', text: last.text + item.text };
              else next.push(item);
            } else next.push(item);
          }
          return { ...sessionState, activity: next };
        });
      }
    };

    const onEvent = (e: AgentEvent) => {
      if (e.type === 'text' && e.text) {
        appendAgentText(e.text);
      } else if (e.type === 'tool_start' && e.tool) {
        patchSession(sid, (s) => ({
          ...s,
          activity: [...s.activity, { kind: 'tool', call: e.tool!, status: 'running' }],
        }));
      } else if (e.type === 'tool_output' && e.tool && e.output) {
        patchSession(sid, (s) => ({
          ...s,
          activity: s.activity.map((item) =>
            item.kind === 'tool' && item.call.id === e.tool!.id && item.status === 'running'
              ? { ...item, result: { id: e.tool!.id, name: e.tool!.name, ok: true, output: (item.result?.output || '') + e.output } }
              : item
          ),
        }));
      } else if (e.type === 'tool_end' && e.tool && e.result) {
        patchSession(sid, (s) => ({
          ...s,
          activity: s.activity.map((a) =>
            a.kind === 'tool' && a.call.id === e.tool!.id && a.status === 'running'
              ? { kind: 'tool' as const, call: e.tool!, result: e.result, status: 'done' as const }
              : a
          ),
        }));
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
          shell: settings.shell,
          mode,
          reasoning: ({ Ultimate: 'xhigh', High: 'high', Medium: 'medium', Balanced: 'low', Low: 'minimal' } as const)[reasoning],
        },
        userMessage: attachments.length ? [
          { type: 'text', text: q + skillHint + '\n\nAttached files are included below. Use their contents as context.' },
          ...attachments.flatMap((file) => file.image ? [{ type: 'text' as const, text: 'Attached image: ' + file.name }, { type: 'image_url' as const, image_url: { url: file.image } }] : [{ type: 'text' as const, text: `\n\n--- Attached file: ${file.name} (${file.type || 'text'}) ---\n${file.content}\n--- End attached file ---` }]),
        ] : q + skillHint,
        history,
        cwd: workspace || '.',
        setCwd: setWorkspace,
        signal: ac.signal,
        onEvent,
        approveTool: async (call) => window.confirm(
          `Allow Xoder to perform this action?\n\n${call.name}\n${JSON.stringify(call.args, null, 2)}`
        ),
      });
      appendAgentText('', true);
      const cleanMessages = finalMessages.map((message) => message.role === 'assistant' ? { ...message, content: message.content.replace(/<xoder-options>\s*(\{[\s\S]*?\})\s*<\/xoder-options>/gi, (_block, raw) => { try { const choice = JSON.parse(raw); return '\n\n[Clarification question: ' + String(choice.question || 'Choose an option') + ']'; } catch { return ''; } }).replace(/<xoder-skill>[\s\S]*?<\/xoder-skill>/gi, '').trim() } : message);
      const skillBlock = skillsToApply.some((skill) => skill.id === 'skill-creator')
        ? finalMessages.filter((m) => m.role === 'assistant').map((m) => m.content).join('\n').match(/<xoder-skill>\s*(\{[\s\S]*?\})\s*<\/xoder-skill>/i)
        : null;
      if (skillBlock) {
        try {
          const created = JSON.parse(skillBlock[1]) as { name?: string; description?: string; instruction?: string };
          if (created.name && created.instruction && !skills.some((s) => s.name.toLowerCase() === created.name!.toLowerCase())) {
            setSkills((all) => [...all, { id: 'custom-' + crypto.randomUUID(), name: created.name!, description: created.description || 'Created by Skill Creator', instruction: created.instruction!, enabled: true }]);
          }
        } catch { /* Invalid skill definitions are ignored. */ }
        patchSession(sid, (s) => ({ ...s, messages: cleanMessages, activity: s.activity.map((item) => item.kind === 'text' ? { ...item, text: item.text.replace(/<xoder-skill>[\s\S]*?<\/xoder-skill>/gi, '').trim() } : item).filter((item) => item.kind !== 'text' || item.text) }));
      } else {
        patchSession(sid, (s) => ({ ...s, messages: cleanMessages }));
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        onEvent({ type: 'error', error: (err as Error).message });
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusy(false);
      setBusySessionId(null);
      setStopping(false);
    }
  };

  if (isBrowserWindow) {
    return (
      <div className="h-full w-full flex flex-col overflow-hidden bg-ink text-fog">
        <div className="h-12 shrink-0 flex items-center border-b border-edge/60 bg-[#0c0c12]" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
          <div className="flex-1 px-4 text-xs font-medium text-dim">Xoder Browser</div>
          <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}><TitleBar /></div>
        </div>
        <div className="flex-1 min-h-0 min-w-0 overflow-hidden"><Browser /></div>
      </div>
    );
  }

  const storageReady = accountHydrated && sessionsHydrated && settingsHydrated && skillsHydrated;
  if (!storageReady) {
    return (
      <div className="xoder-loading-screen h-full w-full flex flex-col items-center justify-center bg-ink text-fog">
        <div className="xoder-loading-mark w-14 h-14 rounded-2xl flex items-center justify-center mb-5">
          <svg width="27" height="27" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4l6 8-6 8h3.2L12 14.5 14.8 20H18l-6-8 6-8h-3.2L12 9.5 9.2 4H6z" /></svg>
        </div>
        <p className="text-sm font-semibold tracking-wide">Xoder</p>
        <div className="mt-5 h-1 w-28 overflow-hidden rounded-full bg-edge"><div className="xoder-loading-progress h-full w-1/2 rounded-full" /></div>
        <p className="mt-3 text-[11px] text-dim">Loading workspace…</p>
      </div>
    );
  }

  if (!account.setupDone) {
    return (
      <div className="xoder-login-shell h-full flex flex-col text-fog">
        <TitleBar />
        <div className="xoder-login-stage flex-1 flex items-center justify-center p-6">
          <motion.div
            initial={{ opacity: 0, y: 18, scale: .985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: .28, ease: 'easeOut' }}
            className="xoder-login-card w-full max-w-md space-y-6"
          >
            <div className="text-center space-y-3">
              <div className="xoder-login-mark mx-auto">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M6 4l6 8-6 8h3.2L12 14.5 14.8 20H18l-6-8 6-8h-3.2L12 9.5 9.2 4H6z" />
                </svg>
              </div>
              <p className="xoder-login-eyebrow">YOUR DEVELOPMENT WORKSPACE</p>
              <h1 className="text-3xl font-bold tracking-tight">Welcome to Xoder</h1>
              <p className="text-dim text-sm">A focused workspace for building, debugging and shipping.</p>
            </div>

            <div className="xoder-login-form space-y-4">
              <label className="block space-y-1.5">
                <span className="text-sm text-dim">Account name</span>
                <span className="block text-xs text-dim">3–20 letters or numbers. No spaces or symbols.</span>
                <input
                  autoFocus
                  value={setupName}
                  onChange={(e) => { setSetupName(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)); setSetupError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && finishSetup()}
                  className="xoder-login-input w-full rounded-lg px-3 py-2.5 text-sm outline-none"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm text-dim">API key (optional now)</span>
                <input
                  type="password"
                  value={setupKey}
                  onChange={(e) => setSetupKey(e.target.value)}
                  className="xoder-login-input w-full rounded-lg px-3 py-2.5 text-sm outline-none"

                />
              </label>
              {setupError && <p role="alert" className="text-xs text-red-400">{setupError}</p>}
              <button
                onClick={finishSetup}
                disabled={!/^[a-zA-Z0-9]{3,20}$/.test(setupName)}
                className="xoder-login-submit w-full py-3 rounded-xl font-semibold disabled:opacity-40 transition"
              >
                Continue
              </button>
            </div>
            <p className="xoder-login-footnote text-center text-xs text-dim">You can change models and keys anytime in Settings.</p>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className={`xoder-shell h-full flex flex-col bg-ink text-fog overflow-hidden ${isElectron ? 'electron-window' : ''}`}>
              <div className="xoder-topbar h-14 shrink-0 border-b border-edge/40 flex items-center gap-3 px-5 bg-[#0c0c12]" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
        <div className="flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <button type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'} aria-expanded={sidebarOpen} title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'} className="w-9 h-9 rounded-lg border border-edge/70 text-dim hover:text-fog hover:bg-edge/50 flex items-center justify-center">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" />{sidebarOpen ? <path d="M9 4v16M15 9l-3 3 3 3" /> : <path d="M9 9l3 3-3 3M15 4v16" />}</svg>
          </button>
          <button onClick={() => setQuickOpen((v) => !v)} className="xoder-quick-toggle inline-flex items-center gap-2 rounded-xl border border-edge px-3 py-2 text-xs text-dim hover:text-fog transition" title="Open Quick Assistant" aria-expanded={quickOpen}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3a7 7 0 00-4 12.7V19h8v-3.3A7 7 0 0012 3z"/><path d="M9 22h6m-3-19v2m-7 5H3m18 0h-2"/></svg>
            Quick assistant
          </button>
        </div>
        {busy && <span className="inline-flex items-center gap-1.5 rounded-full border border-forge/30 bg-forge/10 px-2.5 py-1 text-[11px] text-forge"><IconSpinner className="animate-spin" />{'Working'}</span>}
        <div className="flex-1" />
        <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}><TitleBar /></div>
      </div>
      <div className="flex-1 flex min-h-0">
        {sidebarOpen && <nav className="xoder-rail w-[68px] shrink-0 border-r border-edge/40 flex flex-col items-center py-3 gap-1 bg-[#09090e]">
          <div className="xoder-brand-mark w-9 h-9 rounded-xl bg-forge flex items-center justify-center text-ink mb-4">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4l6 8-6 8h3.2L12 14.5 14.8 20H18l-6-8 6-8h-3.2L12 9.5 9.2 4H6z" />
            </svg>
          </div>

          {NAV.map((n) => (
            <button
              key={n.id}
              title={n.label}
              onClick={() => {
                setSessionsOpen(false);
                setQuickOpen(false);
                if (n.id === 'browser' && isElectron && window.xoder?.openBrowserWindow) {
                  void window.xoder.openBrowserWindow();
                  setView('chat');
                  setActivePanel(null);
                } else if (n.id === 'chat') {
                  setView('chat');
                  setActivePanel(null);
                } else {
                  setView('chat');
                  setActivePanel((current) => current === n.id ? null : n.id as Exclude<View, 'chat'>);
                  setQuickOpen(false);
                }
              }}
              className={`xoder-rail-button w-11 h-11 rounded-xl flex items-center justify-center transition ${
                (n.id === 'chat' ? view === 'chat' && activePanel === null : activePanel === n.id)
                  ? 'bg-forge/20 text-forge'
                  : 'text-dim hover:text-fog hover:bg-edge/50'
              }`}
            >
              {n.icon}
            </button>
          ))}

          <div className="flex-1" />

          {busy && (
            <button
              title="Stop current run"
              onClick={stopCurrentRun}
              disabled={stopping}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-red-400 hover:bg-red-500/10 disabled:opacity-50"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <rect x="3" y="3" width="10" height="10" rx="2" />
              </svg>
            </button>
          )}

          <div className="relative">
            <button
              title="Create something"
              onClick={() => setPlusOpen((v) => !v)}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${plusOpen ? 'bg-forge text-ink rotate-45' : 'text-dim hover:text-forge hover:bg-edge/50'}`}
            ><IconPlus /></button>
            {plusOpen && (
              <div className="absolute left-12 bottom-0 z-50 w-56 rounded-xl border border-edge bg-[#15151f] p-1.5 shadow-2xl animate-pop">
                {[
                  ['New session', () => newSession()],
                  ['New file', async () => {
                    if (!workspace || !window.xoder) return;
                    const name = prompt('File name (relative to Xoder workspace)');
                    if (!name?.trim()) return;
                    const root = workspace.replace(/[\\/]$/, '');
                    const full = root + (root.includes('\\\\') ? '\\\\' : '/') + name.trim();
                    const result = await window.xoder.createFile(full);
                    if (!result.ok) alert(result.error || 'Could not create file.');
                    else { setView('chat'); setActivePanel(null); }
                  }],
                  ['Choose workspace', async () => {
                    const picked = await window.xoder?.selectFolder();
                    if (picked?.ok && picked.path) setWorkspace(picked.path);
                  }],
                ].map(([label, action]) => (
                  <button key={label as string} onClick={() => { setPlusOpen(false); void (action as () => void)(); }}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-fog hover:bg-forge/10 hover:text-forge transition">{label as string}</button>
                ))}
              </div>
            )}
          </div>
          <button
            title="New session"
            onClick={newSession}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-dim hover:text-fog hover:bg-edge/50"
          >
            <IconHome />
          </button>

          <div
            className="w-8 h-8 rounded-full bg-edge flex items-center justify-center text-xs font-bold text-fog mt-2"
            title={account.name}
          >
            {account.name.slice(0, 1).toUpperCase()}
          </div>
        </nav>}

        {view === 'chat' && sessionsOpen && (
          <>
          <aside style={{ width: 320, position: 'absolute', top: 78, bottom: 0, left: sidebarOpen ? 68 : 0, zIndex: 40 }} className="xoder-conversations shrink-0 border-r border-edge/50 flex flex-col bg-[#0b0b12] shadow-2xl">
            <div className="xoder-conversations-head p-4 border-b border-edge/40 space-y-3">
              <div className="flex items-center justify-between"><div><p className="text-[10px] uppercase tracking-[.2em] text-forge font-semibold">Workspace</p><h2 className="text-sm font-semibold mt-1">Sessions</h2></div><span className="text-[10px] rounded-full bg-edge px-2 py-1 text-dim">{sessions.filter((s) => !!s.archived === showArchived).length}</span></div>
              <button type="button" onClick={() => setShowArchived((value) => !value)} className="text-left text-[11px] text-dim hover:text-forge">{showArchived ? '← Back to recent sessions' : 'View archived sessions →'}</button>
              <button onClick={newSession} className="xoder-new-session w-full py-3 rounded-xl bg-forge text-ink text-sm font-semibold hover:brightness-110 shadow-lg shadow-forge/10"><span className="text-lg leading-none mr-2">＋</span>New session</button>
              <div className="flex items-center gap-2 rounded-lg border border-edge/70 bg-ink/70 px-2.5 py-2">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
                <input value={sessionSearch} onChange={(e)=>setSessionSearch(e.target.value)} placeholder="Search sessions" className="w-full min-w-0 bg-transparent text-xs outline-none placeholder:text-dim"/>
              </div>
            </div>
            <div className="px-3 pt-4 pb-2 text-[10px] uppercase tracking-[.18em] text-dim font-semibold">{showArchived ? "Archived" : "Main session · Recent chats"}</div>
            <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
              {sessions.filter((s) => !!s.archived === showArchived && s.title.toLowerCase().includes(sessionSearch.toLowerCase())).sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId) || Number(!!b.pinned) - Number(!!a.pinned)).map((s) => (
                <div
                  key={s.id}
                  className={`xoder-session group flex items-center rounded-xl text-sm border transition-colors ${
                    s.id === activeId ? 'bg-forge/[.08] border-forge/25 text-fog' : 'border-transparent hover:bg-edge/40 text-dim hover:text-fog'
                  }`}
                >
                  {renamingSessionId === s.id ? (
                    <input autoFocus value={renameDraft} onChange={(event) => setRenameDraft(event.target.value)} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Enter') commitSessionRename(s.id); if (event.key === 'Escape') setRenamingSessionId(null); }} onBlur={() => commitSessionRename(s.id)} className="min-w-0 flex-1 bg-[#090a0e] border border-edge rounded-md px-2 py-2 text-xs text-fog outline-none" aria-label="Session name" />
                  ) : <button onClick={() => { setActiveId(s.id); setSessionsOpen(false); }} className="flex-1 min-w-0 flex items-center gap-2 text-left truncate px-3 py-3">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${busy && busySessionId === s.id ? 'bg-forge animate-pulse' : s.id === activeId ? 'bg-forge' : 'bg-edge'}`}></span><span className="truncate">{s.title}</span>
                    {s.pinned && <span className="text-forge text-[10px]">★</span>}
                    {busy && busySessionId === s.id && <IconSpinner className="shrink-0 animate-spin text-forge" />}
                  </button>}
                  <button
                    type="button"
                    onClick={() => renameSession(s.id, s.title)}
                    aria-label={`Rename ${s.title}`}
                    title="Rename session"
                    className="px-2 opacity-0 group-hover:opacity-100 focus:opacity-100 text-dim hover:text-forge transition"
                  >
                    ✎
                  </button>
                  <button type="button" onClick={() => togglePinSession(s.id)} aria-label={s.pinned ? 'Unpin session' : 'Pin session'} title={s.pinned ? 'Unpin session' : 'Pin session'} className="px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 text-dim hover:text-forge transition">{s.pinned ? '★' : '☆'}</button>
                  <button type="button" onClick={() => duplicateSession(s.id)} aria-label="Duplicate session" title="Duplicate session" className="px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 text-dim hover:text-forge transition">⧉</button>
                  <button type="button" onClick={() => showArchived ? restoreSession(s.id) : archiveSession(s.id)} aria-label={showArchived ? 'Restore session' : 'Archive session'} title={showArchived ? 'Restore session' : 'Archive session'} className="px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 text-dim hover:text-forge transition">{showArchived ? '↥' : '↧'}</button>
                  <button
                    type="button"
                    onClick={() => removeSession(s.id)}
                    aria-label={`Delete ${s.title}`}
                    title="Delete session"
                    className="px-2 opacity-0 group-hover:opacity-100 focus:opacity-100 text-dim hover:text-red-400 transition"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </aside>
          <div className="hidden" aria-hidden="true" />
          </>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          {view === 'chat' && (
            <>
              <div className="xoder-chat-scroll flex-1 overflow-y-auto">
                <div className="xoder-chat-content max-w-3xl mx-auto px-6 py-8 space-y-5">
                  {!session && (
                    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .35 }} className="xoder-center-brand flex min-h-[52vh] items-center justify-center">
                      <h1 className="text-5xl md:text-6xl font-semibold tracking-[-.06em] text-[#f4f4f5]">Xoder</h1>
                    </motion.div>
                  )}

                  {activity.map((item, i) => (
                    <Row key={i} item={item} onSelect={(value) => {
                      if (activeId) patchSession(activeId, (s) => ({ ...s, activity: s.activity.map((entry, index) => index === i && entry.kind === 'options' ? { ...entry, selected: value } : entry) }));
                      send(value);
                    }} />
                  ))}

                  {busy && activeId === busySessionId && (
                    <div className="flex items-center gap-2 text-dim text-xs">
                      <IconSpinner className="animate-spin text-forge" />
                      Working…
                    </div>
                  )}
                  <div ref={endRef} />
                </div>
              </div>

              <div className="xoder-composer-wrap shrink-0 border-t border-edge/40 p-5 bg-[#0c0c12]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(input);
                  }}
                  className="xoder-composer max-w-3xl mx-auto flex flex-col gap-2 items-stretch"
                >
                  {models.length > 0 && (
                    <div className="flex items-center gap-2 px-2 pb-1 flex-wrap">
                      <span className="text-[10px] text-dim uppercase tracking-wider">Mode</span>
                      <div className="relative">
                        <button type="button" aria-expanded={modeMenuOpen} onClick={() => { setModeMenuOpen((open) => !open); setModelMenuOpen(false); }} className="rounded-lg border border-edge bg-[#17191e] px-3 py-1.5 text-xs text-fog hover:bg-[#22252c]">{mode[0].toUpperCase() + mode.slice(1)} <span className="ml-2 text-dim">⌄</span></button>
                        {modeMenuOpen && <div className="absolute bottom-full left-0 z-40 mb-2 w-44 rounded-xl border border-edge bg-[#15171c] p-1 shadow-2xl">{(['build','plan','ask','debug','review','explain'] as const).map((item) => <button key={item} type="button" onClick={() => { setMode(item); setModeMenuOpen(false); }} className={'block w-full rounded-lg px-3 py-2 text-left text-xs capitalize ' + (mode === item ? 'bg-[#292c34] text-white' : 'text-dim hover:bg-[#22252c] hover:text-white')}>{item}</button>)}</div>}
                      </div>
                      {models.length > 0 && <>
                        <span className="text-[10px] text-dim uppercase tracking-wider ml-2">Model</span>
                        <div className="relative">
                          <button type="button" aria-expanded={modelMenuOpen} onClick={() => { setModelMenuOpen((open) => !open); setModeMenuOpen(false); }} className="max-w-[260px] truncate rounded-lg border border-edge bg-[#17191e] px-3 py-1.5 text-xs text-fog hover:bg-[#22252c]">{currentModel || 'Select model'} <span className="ml-2 text-dim">⌄</span></button>
                          {modelMenuOpen && <div className="absolute bottom-full left-0 z-40 mb-2 max-h-64 w-72 overflow-y-auto rounded-xl border border-edge bg-[#15171c] p-1 shadow-2xl">{models.map((item) => <button key={item} type="button" onClick={() => { setModel(item); setModelMenuOpen(false); }} className={'block w-full rounded-lg px-3 py-2 text-left text-xs ' + (currentModel === item ? 'bg-[#292c34] text-white' : 'text-dim hover:bg-[#22252c] hover:text-white')}>{item}</button>)}</div>}
                        </div>
                      </>}
                      <span className="text-[10px] text-dim uppercase tracking-wider ml-2">Reasoning</span>
                      <div className="relative">
                        <button type="button" aria-expanded={reasoningMenuOpen} onClick={() => { setReasoningMenuOpen((open) => !open); setModeMenuOpen(false); setModelMenuOpen(false); }} className="rounded-lg border border-edge bg-[#17191e] px-3 py-1.5 text-xs text-fog hover:bg-[#22252c]">{reasoning} <span className="ml-2 text-dim">⌄</span></button>
                        {reasoningMenuOpen && <div className="absolute bottom-full left-0 z-40 mb-2 w-48 rounded-xl border border-edge bg-[#15171c] p-1 shadow-2xl">{(['Ultimate','High','Medium','Balanced','Low'] as const).map((level) => <button key={level} type="button" onClick={() => { setSettings((current) => ({ ...current, reasoning: level })); setReasoningMenuOpen(false); }} className={'block w-full rounded-lg px-3 py-2 text-left text-xs ' + (reasoning === level ? 'bg-[#292c34] text-white' : 'text-dim hover:bg-[#22252c] hover:text-white')}><span className="block">{level}</span><span className="block text-[10px] text-dim">{level === 'Ultimate' ? 'Maximum reasoning effort' : level === 'High' ? 'Deep reasoning' : level === 'Medium' ? 'More deliberate' : level === 'Balanced' ? 'Everyday balance' : 'Fastest responses'}</span></button>)}</div>}
                      </div>
                    </div>
                  )}
                  <div className="relative">
                    {slashQuery !== null && slashSuggestions.length > 0 && (
                      <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-xl border border-edge bg-[#171720] shadow-2xl">
                        <div className="px-3 py-2 border-b border-edge/70 text-[10px] uppercase tracking-wider text-dim">All skills · choose one</div>
                        <div className="max-h-64 overflow-y-auto">{slashSuggestions.map((skill) => (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => setInput('/' + skillCommand(skill.name) + ' ')}
                            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-forge/10 transition"
                          >
                            <span className="min-w-0"><span className="block text-sm font-medium text-fog">{skill.name}</span><span className="block text-[11px] text-dim truncate">{skill.description}</span></span>
                            <code className="shrink-0 text-[11px] text-forge">/{skillCommand(skill.name)}</code>
                          </button>
                        ))}</div>
                      </div>
                    )}
                    <div className="flex flex-col gap-2">
                    {pendingAttachments.length > 0 && <div className="flex flex-wrap gap-2 px-1">{pendingAttachments.map((file, index) => <span key={file.name + index} className="inline-flex items-center gap-2 rounded-md border border-edge bg-[#17191f] px-2 py-1 text-[11px] text-dim">{file.name}<button type="button" onClick={() => setPendingAttachments((items) => items.filter((_, i) => i !== index))} aria-label={'Remove ' + file.name}>×</button></span>)}</div>}
                    <div className="flex gap-3 items-end">
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    rows={2}
                    placeholder="Ask Xoder to build, change, or explain something…"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        send(input);
                      }
                    }}
                    className="xoder-main-input flex-1 bg-ink border border-edge rounded-2xl px-4 py-3.5 text-sm resize-none outline-none focus:border-forge"
                  />
                  <label className="h-12 w-12 shrink-0 rounded-xl border border-edge flex items-center justify-center text-dim hover:text-fog hover:bg-edge/50 cursor-pointer" title="Attach files"><input type="file" multiple className="hidden" accept="image/*,.txt,.md,.markdown,.json,.jsonc,.js,.jsx,.mjs,.cjs,.ts,.tsx,.css,.scss,.less,.html,.htm,.xml,.yml,.yaml,.py,.pyw,.cs,.java,.c,.cpp,.h,.hpp,.go,.rs,.sql,.sh,.bat,.cmd,.ps1,.log,.csv,.toml,.ini,.cfg,.env,.gitignore,.properties,.gradle,.kt,.swift,.rb,.php,.lua,.r,.ipynb,.pdf" onChange={async (event) => { const files = Array.from(event.target.files || []); const loaded = await Promise.all(files.map(async (file) => { if (file.type.startsWith('image/')) return { name: file.name, type: file.type, content: '', image: await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); }) }; if (file.size > 8 * 1024 * 1024) return { name: file.name, type: file.type || 'application/octet-stream', content: '[File exceeds the 8 MB inline attachment limit.]' }; if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return { name: file.name, type: 'application/pdf', content: '[PDF attached by name. Text extraction is not available in this build; attach a text export for its contents.]' }; if (file.type.startsWith('text/') || /\\.(txt|md|markdown|jsonc?|js|jsx|mjs|cjs|ts|tsx|css|scss|less|html?|xml|ya?ml|pyw?|cs|java|c|cpp|h|hpp|go|rs|sql|sh|bat|cmd|ps1|log|csv|toml|ini|cfg|env|gitignore|properties|gradle|kt|swift|rb|php|lua|r|ipynb)$/i.test(file.name)) return { name: file.name, type: file.type || 'text/plain', content: await file.text() }; return { name: file.name, type: file.type || 'application/octet-stream', content: '[Binary file attached: ' + file.name + ' (' + file.size + ' bytes). This format is not text-readable by the agent.]' }; })); setPendingAttachments((items) => [...items, ...loaded]); event.target.value = ''; }} /><span className="text-xl leading-none">＋</span></label>
                  {busy ? (
                    <button
                      type="button"
                      onClick={stopCurrentRun}
                      disabled={stopping}
                      className="px-5 min-h-[48px] rounded-xl border border-red-500/40 text-red-400 text-sm disabled:opacity-50"
                    >
                      {stopping ? 'Stopping…' : 'Stop'}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim() && pendingAttachments.length === 0}
                      className="xoder-run-button px-6 min-h-[48px] rounded-xl bg-forge text-ink font-semibold text-sm disabled:opacity-40"
                    >
                      Run
                    </button>
                  )}
                    </div>
                    </div>
                  </div>
                  <p className="px-1 text-[10px] text-dim">Tip: type <span className="text-forge font-mono">/</span> to apply a skill to this message only.</p>
                </form>

              </div>
            </>
          )}
          <aside
            aria-label="Workspace panel"
            className="xoder-adaptive-panel flex-col min-w-0"
            style={{
              display: activePanel ? 'flex' : 'none',
              width: activePanel === 'browser' ? 'min(720px, 64vw)' : activePanel === 'terminal' ? 'min(760px, 66vw)' : 'min(620px, 56vw)',
              maxWidth: '100%',
            }}
          >
            <div className="h-12 shrink-0 flex items-center justify-between px-4 border-b border-edge/60 bg-[#111217]">
              <span className="text-sm font-semibold">{activePanel === 'browser' ? 'Browser' : activePanel === 'terminal' ? 'Terminal' : activePanel === 'skills' ? 'Skills' : 'Settings'}</span>
              <button type="button" onClick={() => setActivePanel(null)} aria-label="Close panel" title="Close panel" className="w-8 h-8 rounded-lg text-dim hover:text-fog hover:bg-edge/60">×</button>
            </div>
            <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
              <div className="h-full" style={{ display: activePanel === 'settings' ? 'block' : 'none' }}>
                <SettingsPage settings={settings} onChange={setSettings} onResetAll={resetAll} />
              </div>
              <div className="h-full" style={{ display: activePanel === 'skills' ? 'block' : 'none' }}>
                <Skills enabled={skills} onChange={setSkills} />
              </div>
              {activePanel === 'browser' && <div className="h-full min-h-0 flex">
                <Browser />
              </div>}
              <div className="h-full min-h-0" style={{ display: activePanel === 'terminal' ? 'block' : 'none' }}>
                <Terminal cwd={workspace} onCwdChange={setWorkspace} isOpen={activePanel === 'terminal'} />
              </div>
            </div>
          </aside>
        </div>
        {quickOpen && (
          <aside className="xoder-quick-panel w-[360px] max-w-[42vw] shrink-0 border-l border-edge/50 bg-[#0b0b12] flex flex-col min-h-0 animate-pop">
            <div className="h-12 px-4 flex items-center gap-2 border-b border-edge/50">
              <div className="w-7 h-7 rounded-lg bg-forge/15 text-forge flex items-center justify-center"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3a7 7 0 00-4 12.7V19h8v-3.3A7 7 0 0012 3z"/><path d="M9 22h6m-3-19v2"/></svg></div>
              <div className="flex-1 min-w-0"><p className="text-sm font-semibold">Quick Assistant</p><p className="text-[10px] text-dim">Independent chat · no tools or file access</p></div>
              <button onClick={() => setQuickOpen(false)} title="Close panel" className="w-8 h-8 rounded-lg text-dim hover:text-fog hover:bg-edge/60">×</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
              {quickMessages.length === 0 && <div className="pt-10 px-3 text-center"><div className="w-12 h-12 mx-auto rounded-2xl bg-forge/10 text-forge flex items-center justify-center"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3a7 7 0 00-4 12.7V19h8v-3.3A7 7 0 0012 3z"/><path d="M9 22h6"/></svg></div><h3 className="font-semibold mt-4">Ask me anything</h3><p className="text-xs text-dim mt-2 leading-relaxed">A lightweight assistant for questions, ideas and explanations. It works whether the main agent is busy or idle.</p></div>}
              {quickMessages.map((m, index) => <div key={index} className={m.role === 'user' ? 'ml-5 rounded-2xl rounded-br-sm bg-forge/15 border border-forge/15 px-3 py-2.5 text-sm' : 'mr-3 rounded-2xl rounded-bl-sm bg-panel border border-edge px-3 py-2.5 text-sm prose-x'}>{m.role === 'assistant' ? <ReactMarkdown>{formatAssistantMarkup(m.content)}</ReactMarkdown> : m.content}</div>)}
              {quickBusy && <div className="text-xs text-forge flex items-center gap-2"><IconSpinner className="animate-spin"/>Thinking…</div>}
              <div ref={quickEndRef}/>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void askWhileWorking(); }} className="p-3 border-t border-edge/50">
              <div className="rounded-xl border border-edge bg-ink p-2 focus-within:border-forge/60">
                <textarea value={quickInput} onChange={(e) => setQuickInput(e.target.value)} rows={3} placeholder="Ask a quick question…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void askWhileWorking(); } }} className="w-full bg-transparent resize-none outline-none text-sm px-1 py-1"/>
                <div className="flex items-center justify-between"><span className="text-[10px] text-dim">Enter to send · Shift+Enter for newline</span><button type="submit" disabled={!quickInput.trim() || quickBusy} className="rounded-lg bg-forge px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-40">Send</button></div>
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}

function Row({ item, onSelect }: { item: ActivityItem; onSelect: (value: string) => void }) {
  if (item.kind === 'user') {
    return (
      <div className="ml-auto max-w-[85%] bg-edge rounded-2xl px-3.5 py-2 text-sm">{item.text}</div>
    );
  }
  if (item.kind === 'options') {
    return (
      <div className="max-w-[92%] rounded-xl border border-edge bg-[#111319] p-3 space-y-3">
        <p className="text-sm font-medium text-fog">{item.question}</p>
        <div className="grid gap-2">
          {item.options.map((option, index) => (
            <button key={index} type="button" disabled={!!item.selected} onClick={() => onSelect(option.value)} className={'w-full text-left rounded-lg border px-3 py-2.5 transition ' + (item.selected === option.value ? 'border-forge/70 bg-forge/10' : item.selected ? 'border-edge/50 opacity-45 cursor-default' : 'border-edge/80 bg-ink/70 hover:border-forge/60 hover:bg-forge/5')}>
              <span className="block text-sm text-fog">{option.label}{item.selected === option.value ? ' · Selected' : ''}</span>
              {option.description && <span className="block text-xs text-dim mt-1">{option.description}</span>}
            </button>
          ))}
        </div>
      </div>
    );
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
    const isCommand = item.call.name === 'run_command';
    return (
      <div className={`xoder-tool-result max-w-[92%] rounded-lg border text-xs ${item.status === 'running' ? 'border-forge/30' : item.result?.ok ? 'border-edge' : 'border-red-500/30'}`}>
        <details open={isCommand}>
          <summary className="flex items-center gap-2 px-3 py-2 cursor-pointer list-none">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.status === 'running' ? 'bg-forge animate-pulse' : item.result?.ok ? 'bg-emerald-400' : 'bg-red-400'}`}/>
            <span className="font-mono flex-1 min-w-0 truncate">{label}</span>
            <span className={item.status === 'running' ? 'text-forge' : item.result?.ok ? 'text-emerald-400' : 'text-red-400'}>
              {item.status === 'running' ? 'Running' : item.result?.exitCode !== undefined ? `Exit ${item.result.exitCode}` : item.result?.ok ? 'Done' : 'Failed'}
            </span>
            <span className="text-dim">⌄</span>
          </summary>
          <div className="border-t border-edge/70 px-3 py-2 space-y-2">
            {isCommand && <div className="font-mono text-dim break-all"><span className="text-forge">{item.call.args.shell || 'default shell'}&gt;</span> {item.call.args.command}</div>}
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#08090d] p-3 font-mono text-[11px] leading-relaxed text-fog/90">{item.result?.output || (item.status === 'running' ? 'Waiting for command output…' : '(no output)')}</pre>
            {item.result?.filePath && item.result.fileContent !== undefined && (
              <div className="overflow-hidden rounded-lg border border-forge/20 bg-[#08090d]">
                <div className="flex items-center gap-2 border-b border-edge/70 px-3 py-2 text-[11px] font-mono text-forge">
                  <span>▣</span><span className="truncate">{item.result.filePath}</span>
                  <span className="ml-auto text-dim">FILE CONTENT</span>
                </div>
                <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed text-fog/90"><code>{item.result.fileContent}</code></pre>
              </div>
            )}
            {item.result?.durationMs !== undefined && <div className="text-[10px] text-dim">{item.result.durationMs < 1000 ? `${item.result.durationMs} ms` : `${(item.result.durationMs / 1000).toFixed(2)} s`}</div>}
          </div>
        </details>
      </div>
    );
  }
  return (
    <div className="prose-x text-sm">
      <ReactMarkdown>{item.text}</ReactMarkdown>
    </div>
  );
}

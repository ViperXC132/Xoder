import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type Skill = {
  id: string;
  name: string;
  description: string;
  instruction: string;
  enabled?: boolean;
};

const DEFAULT_SKILLS: Skill[] = [
  {
    id: 'skill-creator',
    name: 'Skill Creator',
    description: 'Create reusable skills from a goal or workflow.',
    instruction:
      'When asked to create a skill, design a reusable playbook with a concise name, description and detailed instruction. At the end of your final response, emit exactly one machine-readable block in this format: <xoder-skill>{"name":"Skill Name","description":"Short description","instruction":"Full reusable instructions"}</xoder-skill>.',
  },
  {
    id: 'simple-work',
    name: 'Simple Work',
    description: 'Handle everyday coding and computer tasks clearly.',
    instruction: 'Prefer simple, reliable solutions. Explain briefly, inspect before editing, and verify changes.',
  },
];

interface Props {
  enabled: Skill[];
  onChange: (skills: Skill[]) => void;
}

function normalizeSkills(input: Skill[]): Skill[] {
  if (!Array.isArray(input)) return DEFAULT_SKILLS.map((s) => ({ ...s, enabled: true }));
  const out: Skill[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    if (typeof (item as Skill).id !== 'string' || typeof (item as Skill).name !== 'string') continue;
    out.push({
      id: (item as Skill).id,
      name: (item as Skill).name,
      description: String((item as Skill).description || ''),
      instruction: String((item as Skill).instruction || ''),
      enabled: (item as Skill).enabled !== false,
    });
  }
  return out.length ? out : DEFAULT_SKILLS.map((s) => ({ ...s, enabled: true }));
}

export default function Skills({ enabled, onChange }: Props) {
  const skills = normalizeSkills(enabled);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instruction, setInstruction] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!adding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdding(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [adding]);

  const openAdd = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setError('');
    setName('');
    setDescription('');
    setInstruction('');
    setAdding(true);
  };

  const closeAdd = () => {
    setAdding(false);
    setError('');
  };

  const addSkill = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const clean = name.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _-]{1,35}$/.test(clean)) {
      setError('Use 2–36 letters, numbers, spaces, _ or -.');
      return;
    }
    if (skills.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      setError('A skill with that name already exists.');
      return;
    }
    onChange([
      ...skills,
      {
        id: `custom-${crypto.randomUUID()}`,
        name: clean,
        description: description.trim() || 'Custom workflow skill',
        instruction: instruction.trim() || `Apply the ${clean} workflow carefully and verify the result.`,
        enabled: true,
      },
    ]);
    closeAdd();
  };

  const toggle = (skill: Skill) => {
    const existing = skills.find((item) => item.id === skill.id);
    if (existing) {
      onChange(skills.map((item) => (item.id === skill.id ? { ...item, enabled: item.enabled === false } : item)));
    } else {
      onChange([...skills, { ...skill, enabled: true }]);
    }
  };

  const removeCustom = (id: string) => {
    if (!id.startsWith('custom-')) return;
    onChange(skills.filter((s) => s.id !== id));
  };

  const defaults = DEFAULT_SKILLS;
  const custom = skills.filter((s) => !defaults.some((d) => d.id === s.id));
  const all = [...defaults.map((d) => skills.find((s) => s.id === d.id) || { ...d, enabled: true }), ...custom].filter((s) =>
    `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="h-full w-full overflow-y-auto bg-black">
      <div className="max-w-3xl mx-auto p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Skills</h1>
            <p className="text-sm text-[#888] mt-1">
              Workflows Xoder can apply. Type <span className="font-mono text-white">/</span> in chat to use one.
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="shrink-0 inline-flex items-center gap-2 rounded-full border border-[#2a2a2a] bg-[#141414] px-4 py-2 text-sm text-white hover:bg-[#1c1c1c] transition"
          >
            <span className="text-base leading-none">+</span> Add skill
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-full border border-[#2a2a2a] bg-[#111] px-4 py-2.5">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-[#666]">
            <circle cx="11" cy="11" r="7" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a skill…"
            className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-[#666]"
          />
          <span className="text-xs text-[#666]">{skills.filter((s) => s.enabled !== false).length} active</span>
        </div>

        <div className="grid gap-2">
          {all.map((s) => {
            const on = s.enabled !== false;
            return (
              <div
                key={s.id}
                className={
                  'flex items-start gap-3 rounded-2xl border px-4 py-3 transition ' +
                  (on ? 'border-[#333] bg-[#141414]' : 'border-[#222] bg-[#0d0d0d] hover:border-[#333]')
                }
              >
                <button type="button" onClick={() => toggle(s)} className="flex-1 text-left min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-white">{s.name}</span>
                    {s.id.startsWith('custom-') && (
                      <span className="text-[10px] uppercase tracking-wider text-[#666]">Custom</span>
                    )}
                  </div>
                  <p className="text-xs text-[#888] mt-1 leading-relaxed">{s.description}</p>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {s.id.startsWith('custom-') && (
                    <button type="button" onClick={() => removeCustom(s.id)} className="text-xs text-[#666] hover:text-white px-2 py-1">
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggle(s)}
                    className={
                      'w-5 h-5 rounded-full border flex items-center justify-center text-[10px] ' +
                      (on ? 'bg-white border-white text-black' : 'border-[#333] text-transparent')
                    }
                  >
                    ✓
                  </button>
                </div>
              </div>
            );
          })}
          {!all.length && <p className="text-sm text-[#666] text-center py-10">No skills match.</p>}
        </div>
      </div>

      {adding &&
        createPortal(
          <div
            className="fixed inset-0 z-[100000] flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.8)' }}
            onClick={closeAdd}
            role="dialog"
            aria-modal="true"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-[#2a2a2a] bg-[#111] p-6 space-y-4 shadow-2xl"
            >
              <div>
                <h2 className="text-lg font-semibold text-white">Add skill</h2>
                <p className="text-xs text-[#888] mt-1">Reusable playbook for a specific kind of work.</p>
              </div>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#888]">Name</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addSkill()}
                  placeholder="e.g. React Native Builder"
                  className="w-full rounded-xl border border-[#2a2a2a] bg-black px-3 py-2.5 text-sm outline-none focus:border-[#555] text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#888]">Description</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What this skill helps with"
                  className="w-full rounded-xl border border-[#2a2a2a] bg-black px-3 py-2.5 text-sm outline-none focus:border-[#555] text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#888]">Instructions</span>
                <textarea
                  rows={5}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Rules, preferred tools, what good output looks like…"
                  className="w-full resize-y rounded-xl border border-[#2a2a2a] bg-black px-3 py-2.5 text-sm outline-none focus:border-[#555] text-white"
                />
              </label>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={closeAdd} className="px-4 py-2 rounded-full text-sm text-[#888] hover:text-white">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={addSkill}
                  disabled={!name.trim()}
                  className="px-4 py-2 rounded-full bg-white text-black text-sm font-medium disabled:opacity-40"
                >
                  Create
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';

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
      'When asked to create a skill, design a reusable playbook with a concise name, description and detailed instruction. At the end of your final response, emit exactly one machine-readable block in this format: <xoder-skill>{"name":"Skill Name","description":"Short description","instruction":"Full reusable instructions"}</xoder-skill>. The app automatically saves valid blocks as custom skills.',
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

export default function Skills({ enabled, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instruction, setInstruction] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  const openAdd = () => {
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

  const addSkill = () => {
    const clean = name.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _-]{1,35}$/.test(clean)) {
      setError('Use 2–36 letters, numbers, spaces, _ or -.');
      return;
    }
    if (enabled.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      setError('A skill with that name already exists.');
      return;
    }
    onChange([
      ...enabled,
      {
        id: `custom-${crypto.randomUUID()}`,
        name: clean,
        description: description.trim() || 'Custom workflow skill',
        instruction:
          instruction.trim() ||
          `Apply the ${clean} workflow carefully and verify the result.`,
        enabled: true,
      },
    ]);
    closeAdd();
  };

  const toggle = (skill: Skill) => {
    const existing = enabled.find((item) => item.id === skill.id);
    if (existing) {
      onChange(
        enabled.map((item) =>
          item.id === skill.id ? { ...item, enabled: item.enabled === false } : item
        )
      );
    } else {
      onChange([...enabled, { ...skill, enabled: true }]);
    }
  };

  const removeCustom = (id: string) => {
    if (!id.startsWith('custom-')) return;
    onChange(enabled.filter((s) => s.id !== id));
  };

  const defaults = DEFAULT_SKILLS;
  const custom = enabled.filter((s) => !defaults.some((d) => d.id === s.id));
  const all = [...defaults, ...custom].filter((s) =>
    `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="h-full w-full overflow-y-auto bg-ink">
      <div className="max-w-3xl mx-auto p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fog">Skills</h1>
            <p className="text-sm text-dim mt-1">
              Workflows Xoder can apply. Type <span className="font-mono text-fog">/</span> in chat to use one.
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="shrink-0 inline-flex items-center gap-2 rounded-full border border-edge bg-panel px-4 py-2 text-sm text-fog hover:bg-[#1a1a1a] transition"
          >
            <span className="text-lg leading-none">+</span> Add skill
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-full border border-edge bg-panel px-4 py-2.5">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-dim">
            <circle cx="11" cy="11" r="7" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a skill…"
            className="flex-1 bg-transparent outline-none text-sm text-fog placeholder:text-dim"
          />
          <span className="text-xs text-dim">
            {enabled.filter((s) => s.enabled !== false).length} active
          </span>
        </div>

        <div className="grid gap-2">
          {all.map((s) => {
            const on = enabled.some((x) => x.id === s.id && x.enabled !== false);
            return (
              <div
                key={s.id}
                className={`flex items-start gap-3 rounded-2xl border px-4 py-3 transition ${
                  on ? 'border-[#3a3a3a] bg-[#141414]' : 'border-edge bg-panel hover:border-[#333]'
                }`}
              >
                <button type="button" onClick={() => toggle(s)} className="flex-1 text-left min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-fog">{s.name}</span>
                    {s.id.startsWith('custom-') && (
                      <span className="text-[10px] uppercase tracking-wider text-dim">Custom</span>
                    )}
                  </div>
                  <p className="text-xs text-dim mt-1 leading-relaxed">{s.description}</p>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {s.id.startsWith('custom-') && (
                    <button type="button" onClick={() => removeCustom(s.id)} className="text-xs text-dim hover:text-fog px-2 py-1">
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggle(s)}
                    className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] ${
                      on ? 'bg-fog border-fog text-ink' : 'border-edge text-transparent'
                    }`}
                  >
                    ✓
                  </button>
                </div>
              </div>
            );
          })}
          {!all.length && <p className="text-sm text-dim text-center py-10">No skills match.</p>}
        </div>
      </div>

      {adding &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/75 flex items-center justify-center p-4"
            onClick={closeAdd}
            role="dialog"
            aria-modal="true"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-edge bg-[#111] p-6 space-y-4 shadow-2xl"
            >
              <div>
                <h2 className="text-lg font-semibold text-fog">Add skill</h2>
                <p className="text-xs text-dim mt-1">Reusable playbook for a specific kind of work.</p>
              </div>
              <label className="block space-y-1.5">
                <span className="text-xs text-dim">Name</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. React Native Builder"
                  className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-[#555] text-fog"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-dim">Description</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What this skill helps with"
                  className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-[#555] text-fog"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-dim">Instructions</span>
                <textarea
                  rows={5}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Rules, preferred tools, what good output looks like…"
                  className="w-full resize-y rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-[#555] text-fog"
                />
              </label>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={closeAdd} className="px-4 py-2 rounded-full text-sm text-dim hover:text-fog">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={addSkill}
                  disabled={!name.trim()}
                  className="px-4 py-2 rounded-full bg-fog text-ink text-sm font-medium disabled:opacity-40"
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

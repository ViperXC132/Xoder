import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { IconPlus, IconCheck } from './Icons';

export type Skill = { id: string; name: string; description: string; instruction: string; enabled?: boolean };
const DEFAULT_SKILLS: Skill[] = [
  { id: 'skill-creator', name: 'Skill Creator', description: 'Create reusable skills from a goal or workflow.', instruction: 'When asked to create a skill, design a reusable playbook with a concise name, description and detailed instruction. At the end of your final response, emit exactly one machine-readable block in this format: <xoder-skill>{"name":"Skill Name","description":"Short description","instruction":"Full reusable instructions"}</xoder-skill>. The app automatically saves valid blocks as custom skills. Do not emit this block unless you have actually created a useful skill.' },
  { id: 'simple-work', name: 'Simple Work', description: 'Handle everyday coding and computer tasks clearly.', instruction: 'Prefer simple, reliable solutions. Explain briefly, inspect before editing, and verify changes.' },
];

interface Props { enabled: Skill[]; onChange: (skills: Skill[]) => void; }

export default function Skills({ enabled, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instruction, setInstruction] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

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
    onChange([...enabled, { id: `custom-${crypto.randomUUID()}`, name: clean, description: description.trim() || 'Custom workflow skill', instruction: instruction.trim() || `Apply the ${clean} workflow carefully and verify the result.`, enabled: true }]);
    setName(''); setDescription(''); setInstruction(''); setError(''); setAdding(false);
  };

  const toggle = (skill: Skill) => {
    const existing = enabled.find((item) => item.id === skill.id);
    if (existing) onChange(enabled.map((item) => item.id === skill.id ? { ...item, enabled: item.enabled === false } : item));
    else onChange([...enabled, { ...skill, enabled: true }]);
  };
  const defaults = DEFAULT_SKILLS;
  const custom = enabled.filter((s) => !defaults.some((d) => d.id === s.id));
  const all = [...defaults, ...custom].filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="xoder-skills h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto p-6 md:p-8 space-y-6">
        <div className="flex items-end justify-between gap-4">
          <div><p className="text-[11px] uppercase tracking-[.22em] text-forge font-semibold">Xoder capabilities</p>
            <h1 className="text-3xl font-bold tracking-tight mt-1">Skills</h1>
            <p className="text-sm text-dim mt-1">Choose the workflows Xoder should use. Create your own when you need more power.</p></div>
          <button onClick={() => setAdding(true)} className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-forge px-4 py-2.5 text-sm font-semibold text-ink hover:brightness-110"><IconPlus /> Add skill</button>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-edge bg-panel/60 px-3 py-2.5">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a skill…" className="flex-1 bg-transparent outline-none text-sm"/>
          <span className="text-xs text-dim">{enabled.filter((s) => s.enabled !== false).length} active</span>
        </div>
        <div className="xoder-skill-grid grid md:grid-cols-2 gap-3">
          {all.map((s, index) => {
            const on = enabled.some((x) => x.id === s.id && x.enabled !== false);
            return <motion.button key={s.id} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:index*.035}}
              onClick={() => toggle(s)} className={`xoder-skill-card group text-left rounded-2xl border p-4 transition-all duration-200 hover:-translate-y-0.5 ${on ? 'border-forge/50 bg-forge/[.07] shadow-[0_8px_30px_-20px_rgba(255,180,80,.25)]' : 'border-edge bg-panel/50 hover:border-edge/90'}`}>
              <div className="flex items-start gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${on ? 'bg-forge/15 text-forge' : 'bg-edge/70 text-dim'}`}>
                  {s.id === 'skill-creator' ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/><circle cx="12" cy="12" r="4"/></svg>
                    : <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M4 12h10M4 17h13"/><path d="m17 11 3 1-3 1"/></svg>}
                </div>
                <div className="min-w-0 flex-1"><div className="font-semibold text-sm">{s.name}</div><p className="text-xs text-dim mt-1 leading-relaxed">{s.description}</p></div>
                <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${on ? 'bg-forge border-forge text-ink' : 'border-edge text-transparent'}`}><IconCheck /></span>
              </div>
              {s.id.startsWith('custom-') && <span className="inline-block mt-3 text-[10px] uppercase tracking-wider text-dim">Custom skill</span>}
            </motion.button>;
          })}
        </div>
        <p className="text-xs text-dim">Two built-in skills are included by default. Your custom skills are stored locally on this device.</p>
      </div>
      <AnimatePresence>
        {adding && createPortal(<motion.div className="fixed inset-0 z-[1000] bg-black/65 backdrop-blur-sm flex items-start sm:items-center justify-center overflow-y-auto p-4" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
          <motion.div initial={{opacity:0,y:18,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:12}} className="w-full max-w-[min(640px,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-edge bg-[#14141d] shadow-2xl p-5 sm:p-6 space-y-4">
            <div><p className="text-[11px] uppercase tracking-widest text-forge font-semibold">Skill studio</p><h2 className="text-xl font-bold mt-1">Add a skill</h2><p className="text-xs text-dim mt-1">Give Xoder a reusable playbook for a specific kind of work.</p></div>
            <label className="block space-y-1"><span className="text-xs text-dim">Skill name</span><input autoFocus value={name} onChange={(e)=>setName(e.target.value)} placeholder="e.g. React Native Builder" className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-forge"/></label>
            <label className="block space-y-1"><span className="text-xs text-dim">Short description</span><input value={description} onChange={(e)=>setDescription(e.target.value)} placeholder="What should this skill help with?" className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-forge"/></label>
            <label className="block space-y-1"><span className="text-xs text-dim">Instructions / playbook</span><textarea rows={5} value={instruction} onChange={(e)=>setInstruction(e.target.value)} placeholder="Describe the workflow, rules, preferred tools, and what a good result looks like…" className="w-full resize-y rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-forge"/></label>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex justify-end gap-2 pt-1"><button onClick={()=>{setAdding(false);setError('');}} className="px-4 py-2 rounded-lg text-sm text-dim hover:bg-edge">Cancel</button><button onClick={addSkill} disabled={!name.trim()} className="px-4 py-2 rounded-lg bg-forge text-ink text-sm font-semibold disabled:opacity-40">Create skill</button></div>
          </motion.div>
        </motion.div>, document.body)}
      </AnimatePresence>
    </div>
  );
}

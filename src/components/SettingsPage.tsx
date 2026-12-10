import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

interface Settings { key: string; base: string; models: string; autoApprove: boolean; maxToolRounds: number; shell: 'cmd' | 'pwsh'; }
interface Props { settings: Settings; onChange: (s: Settings) => void; onResetAll: () => void; }
const PROVIDERS = [
  { id:'openrouter', name:'OpenRouter', base:'https://openrouter.ai/api/v1', hint:'One key for many model families' },
  { id:'openai', name:'OpenAI', base:'https://api.openai.com/v1', hint:'GPT models' },
  { id:'groq', name:'Groq', base:'https://api.groq.com/openai/v1', hint:'Fast hosted inference' },
  { id:'together', name:'Together AI', base:'https://api.together.xyz/v1', hint:'Open models and hosted inference' },
  { id:'fireworks', name:'Fireworks AI', base:'https://api.fireworks.ai/inference/v1', hint:'Fast open-model inference' },
  { id:'deepseek', name:'DeepSeek', base:'https://api.deepseek.com/v1', hint:'DeepSeek chat and reasoning models' },
  { id:'mistral', name:'Mistral', base:'https://api.mistral.ai/v1', hint:'Mistral models' },
  { id:'cerebras', name:'Cerebras', base:'https://api.cerebras.ai/v1', hint:'High-speed inference' },
  { id:'xai', name:'xAI', base:'https://api.x.ai/v1', hint:'Grok models' },
  { id:'google', name:'Google Gemini', base:'https://generativelanguage.googleapis.com/v1beta/openai', hint:'Gemini OpenAI-compatible endpoint' },
  { id:'ollama', name:'Ollama (local)', base:'http://localhost:11434/v1', hint:'Run models on your own machine' },
  { id:'lmstudio', name:'LM Studio (local)', base:'http://localhost:1234/v1', hint:'Local model server' },
  { id:'custom', name:'Custom OpenAI-compatible', base:'', hint:'Set your own compatible endpoint' },
];
export default function SettingsPage({ settings, onChange, onResetAll }: Props) {
  const [provider, setProvider] = useState(() => PROVIDERS.find((p) => p.base && p.base === settings.base)?.id || 'custom');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  useEffect(() => {
    setProvider(PROVIDERS.find((p) => p.base && p.base === settings.base)?.id || 'custom');
  }, [settings.base]);
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const chooseProvider = (id: string) => {
    setProvider(id);
    const selected = PROVIDERS.find((p) => p.id === id);
    if (selected?.base) set({ base: selected.base });
  };
  const handleReset = () => setResetConfirmOpen(true);
  return <div className="xoder-settings h-full overflow-y-auto">
    <div className="max-w-3xl mx-auto p-6 md:p-8 space-y-8">
      <motion.header initial={{opacity:0,y:10}} animate={{opacity:1,y:0}}>
        <p className="text-[11px] uppercase tracking-[.22em] text-forge font-semibold">Personalize your workspace</p>
        <h1 className="text-3xl font-bold tracking-tight mt-1">Settings</h1><p className="text-sm text-dim mt-1">Providers, models, agent behaviour and local data.</p>
      </motion.header>
      <section className="xoder-settings-card rounded-2xl border border-edge bg-panel/50 p-5 space-y-4">
        <div><h2 className="font-semibold">AI provider</h2><p className="text-xs text-dim mt-1">Choose a provider to automatically fill its API base URL.</p></div>
        <label className="block space-y-1.5"><span className="text-xs text-dim">Provider</span>
          <select value={provider} onChange={(e)=>chooseProvider(e.target.value)} className="w-full rounded-xl border border-edge bg-ink px-3 py-3 text-sm outline-none focus:border-forge">
            {PROVIDERS.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <p className="text-xs text-dim">{PROVIDERS.find(p=>p.id===provider)?.hint}</p>
        <label className="block space-y-1.5"><span className="text-xs text-dim">API key</span><input type="password" value={settings.key} onChange={(e)=>set({key:e.target.value})} placeholder="Paste provider API key" className="w-full rounded-xl border border-edge bg-ink px-3 py-3 text-sm outline-none focus:border-forge"/></label>
        <label className="block space-y-1.5"><span className="text-xs text-dim">Base URL</span><input value={settings.base} onChange={(e)=>{setProvider(PROVIDERS.find(p=>p.base===e.target.value)?.id||'custom');set({base:e.target.value});}} className="w-full rounded-xl border border-edge bg-ink px-3 py-3 text-sm font-mono outline-none focus:border-forge"/><span className="text-[11px] text-dim">Editable for compatible gateways and self-hosted endpoints.</span></label>
        <label className="block space-y-1.5"><span className="text-xs text-dim">Model IDs (one per line)</span><textarea rows={5} value={settings.models} onChange={(e)=>set({models:e.target.value})} className="w-full rounded-xl border border-edge bg-ink px-3 py-3 text-sm font-mono outline-none focus:border-forge"/><span className="text-[11px] text-dim">Use model IDs supported by the selected provider. The first line is the default.</span></label>
      </section>
      <section className="rounded-2xl border border-edge bg-panel/50 p-5 space-y-4">
        <h2 className="font-semibold">Agent behaviour</h2>
        <div className="flex items-center justify-between"><div><p className="text-sm">Auto-approve tools</p><p className="text-xs text-dim">Run file and shell tools without asking.</p></div><button role="switch" aria-checked={settings.autoApprove} onClick={()=>set({autoApprove:!settings.autoApprove})} className={`relative w-11 h-6 rounded-full transition ${settings.autoApprove?'bg-forge':'bg-edge'}`}><span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition ${settings.autoApprove?'translate-x-5':''}`}/></button></div>
        <label className="block space-y-1.5"><span className="text-xs text-dim">Maximum tool rounds</span><input type="number" min={1} max={40} value={settings.maxToolRounds} onChange={(e)=>set({maxToolRounds:Math.min(40,Math.max(1,Math.floor(Number(e.target.value)||15)))})} className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-forge"/></label>
        <label className="block space-y-1.5"><span className="text-xs text-dim">Default shell</span><select value={settings.shell} onChange={(e)=>set({shell:e.target.value as 'cmd'|'pwsh'})} className="w-full rounded-xl border border-edge bg-ink px-3 py-2.5 text-sm outline-none focus:border-forge"><option value="cmd">Command Prompt</option><option value="pwsh">PowerShell</option></select></label>
      </section>
      <section className="xoder-settings-card xoder-danger-card rounded-2xl border border-red-500/20 bg-red-500/[.03] p-5 space-y-3"><h2 className="font-semibold">Reset local data</h2><p className="text-sm text-dim">Permanently clear account, sessions, settings and custom skills from this device.</p><button onClick={handleReset} className="rounded-xl border border-red-500/40 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10">Reset all data</button></section>
      {resetConfirmOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" role="presentation" onMouseDown={(e)=>{if(e.target===e.currentTarget)setResetConfirmOpen(false);}}>
        <section role="dialog" aria-modal="true" aria-labelledby="reset-title" className="w-full max-w-md rounded-2xl border border-edge bg-[#151515] p-5 shadow-2xl space-y-3">
          <h2 id="reset-title" className="text-base font-semibold">Reset Xoder?</h2>
          <p className="text-sm text-dim leading-relaxed">This permanently deletes your account, sessions, settings and skills stored by Xoder on this device. This cannot be undone.</p>
          <div className="flex justify-end gap-2 pt-2"><button type="button" autoFocus onClick={()=>setResetConfirmOpen(false)} className="rounded-xl border border-edge px-4 py-2 text-sm text-dim hover:text-fog">Cancel</button><button type="button" onClick={()=>{setResetConfirmOpen(false);onResetAll();}} className="rounded-xl bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-400">Reset Xoder</button></div>
        </section>
      </div>}
      <p className="text-xs text-dim">Xoder 4.0 · API keys and workspace data are stored locally on this device.</p>
    </div>
  </div>;
}

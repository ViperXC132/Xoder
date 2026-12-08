interface Settings {
  key: string;
  base: string;
  models: string;
  autoApprove: boolean;
  maxToolRounds: number;
  shell: 'cmd' | 'pwsh';
}

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onResetAll: () => void;
}

export default function SettingsPage({ settings, onChange, onResetAll }: Props) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  const handleReset = () => {
    const ok = confirm(
      'Reset Xoder?\n\nThis permanently deletes:\n• Account\n• Sessions\n• Settings\n• Skills\n\nThis cannot be undone.'
    );
    if (!ok) return;
    const again = confirm('Are you sure? All local data will be wiped.');
    if (!again) return;
    onResetAll();
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-xl mx-auto p-6 space-y-8">
        <div>
          <h1 className="text-2xl font-bold">Settings</h1>
          <p className="text-dim text-sm mt-1">API, models, agent behavior, and data.</p>
        </div>

        <section className="space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-dim">Provider</h2>
          <label className="block space-y-1.5">
            <span className="text-sm">API key</span>
            <input
              type="password"
              value={settings.key}
              onChange={(e) => set({ key: e.target.value })}
              className="w-full bg-panel border border-edge rounded-lg px-3 py-2.5 text-sm outline-none focus:border-forge"
              placeholder="sk-…"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm">Base URL</span>
            <input
              value={settings.base}
              onChange={(e) => set({ base: e.target.value })}
              className="w-full bg-panel border border-edge rounded-lg px-3 py-2.5 text-sm font-mono outline-none focus:border-forge"
            />
            <span className="text-xs text-dim">OpenRouter, OpenAI, Groq, LM Studio, etc.</span>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm">Models</span>
            <textarea
              rows={4}
              value={settings.models}
              onChange={(e) => set({ models: e.target.value })}
              className="w-full bg-panel border border-edge rounded-lg px-3 py-2.5 text-sm font-mono outline-none focus:border-forge"
            />
            <span className="text-xs text-dim">One model ID per line. First is default.</span>
          </label>
        </section>

        <section className="space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-dim">Agent</h2>
          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-sm font-medium">Auto-approve tools</div>
              <div className="text-xs text-dim">Run file + shell tools without asking</div>
            </div>
            <button
              onClick={() => set({ autoApprove: !settings.autoApprove })}
              className={`relative w-11 h-6 rounded-full transition ${settings.autoApprove ? 'bg-forge' : 'bg-edge'}`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition ${settings.autoApprove ? 'translate-x-5' : ''}`}
              />
            </button>
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm">Max tool rounds</span>
            <input
              type="number"
              min={1}
              max={40}
              value={settings.maxToolRounds}
              onChange={(e) => set({ maxToolRounds: Number(e.target.value) || 15 })}
              className="w-full bg-panel border border-edge rounded-lg px-3 py-2.5 text-sm outline-none focus:border-forge"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm">Default shell</span>
            <select
              value={settings.shell}
              onChange={(e) => set({ shell: e.target.value as 'cmd' | 'pwsh' })}
              className="w-full bg-panel border border-edge rounded-lg px-3 py-2.5 text-sm outline-none focus:border-forge"
            >
              <option value="cmd">CMD</option>
              <option value="pwsh">PowerShell</option>
            </select>
          </label>
        </section>

        <section className="space-y-3 pt-2 border-t border-edge/40">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-dim">Data</h2>
          <p className="text-sm text-dim">
            Wipe account, sessions, settings, and skills stored in this app.
          </p>
          <button
            onClick={handleReset}
            className="px-4 py-2.5 rounded-lg border border-red-500/50 text-red-400 text-sm font-medium hover:bg-red-500/10 transition"
          >
            Reset all data
          </button>
        </section>

        <section className="space-y-2 pt-2 border-t border-edge/40">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-dim">About</h2>
          <p className="text-sm text-dim">Xoder v3 — autonomous AI software engineer. Keys stay on this device.</p>
        </section>
      </div>
    </div>
  );
}

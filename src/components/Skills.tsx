const SKILLS = [
  { id: 'web', name: 'Web Apps', desc: 'React, Vite, Tailwind, Next.js', icon: '🌐' },
  { id: 'api', name: 'APIs', desc: 'Express, FastAPI, REST, auth', icon: '🔌' },
  { id: 'games', name: 'Games', desc: 'Phaser, Canvas, simple 2D', icon: '🎮' },
  { id: 'cli', name: 'CLI Tools', desc: 'Node scripts, automation', icon: '⌨️' },
  { id: 'python', name: 'Python', desc: 'Scripts, data, bots', icon: '🐍' },
  { id: 'desktop', name: 'Desktop', desc: 'Electron apps', icon: '💻' },
];

interface Props {
  enabled: string[];
  onChange: (ids: string[]) => void;
}

export default function Skills({ enabled, onChange }: Props) {
  const toggle = (id: string) => {
    onChange(
      enabled.includes(id) ? enabled.filter((x) => x !== id) : [...enabled, id]
    );
  };

  return (
    <div className="p-4 space-y-3 overflow-y-auto h-full">
      <div>
        <h2 className="font-bold text-lg">Skills</h2>
        <p className="text-dim text-sm mt-1">Toggle what Xoder should prioritize when building.</p>
      </div>
      <div className="grid gap-2">
        {SKILLS.map((s) => {
          const on = enabled.includes(s.id);
          return (
            <button
              key={s.id}
              onClick={() => toggle(s.id)}
              className={`flex items-start gap-3 text-left rounded-xl border px-3 py-3 transition ${
                on ? 'border-forge/50 bg-forge/10' : 'border-edge hover:border-edge/80 bg-panel/40'
              }`}
            >
              <span className="text-xl">{s.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm">{s.name}</div>
                <div className="text-xs text-dim">{s.desc}</div>
              </div>
              <span className={`text-xs font-mono ${on ? 'text-forge' : 'text-dim'}`}>{on ? 'ON' : 'OFF'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

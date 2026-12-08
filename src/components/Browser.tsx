import { useRef, useState } from 'react';

const isElectron = typeof window !== 'undefined' && !!window.xoder?.isElectron;

export default function Browser() {
  const [url, setUrl] = useState('https://google.com');
  const [current, setCurrent] = useState('https://google.com');
  const inputRef = useRef<HTMLInputElement>(null);

  const go = (u?: string) => {
    let next = (u ?? url).trim();
    if (!next) return;
    if (!/^https?:\/\//i.test(next)) next = 'https://' + next;
    setUrl(next);
    setCurrent(next);
  };

  if (!isElectron) {
    return (
      <div className="h-full flex items-center justify-center text-dim text-sm p-6 text-center">
        Local browser works in the desktop app.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-ink">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className="flex items-center gap-2 px-3 py-2 border-b border-edge/50 bg-[#0c0c12]"
      >
        <button
          onClick={() => go(current)}
          className="text-dim hover:text-fog text-sm px-1"
          title="Reload"
        >
          ↻
        </button>
        <input
          ref={inputRef}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-label="Website address"
          className="flex-1 bg-panel border border-edge rounded-lg px-3 py-2 text-sm font-mono outline-none focus:border-forge focus:ring-1 focus:ring-forge/30 transition"
          placeholder="https://…"
        />
        <button
          type="submit"
          className="px-4 py-2 bg-forge text-ink text-sm font-semibold rounded-lg hover:brightness-110 shadow-sm shadow-forge/10"
        >
          Go
        </button>
      </form>
      {/* Electron webview */}
      <webview
        src={current}
        className="flex-1 w-full"
        style={{ border: 'none' }}
        allowpopups={true}
      />
    </div>
  );
}

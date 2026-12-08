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
      <div className="flex items-center gap-2 px-3 py-2 border-b border-edge/50">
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
          onKeyDown={(e) => e.key === 'Enter' && go()}
          className="flex-1 bg-panel border border-edge rounded-md px-3 py-1.5 text-sm font-mono outline-none focus:border-forge"
          placeholder="https://…"
        />
        <button
          onClick={() => go()}
          className="px-3 py-1.5 bg-forge text-ink text-sm font-semibold rounded-md hover:brightness-110"
        >
          Go
        </button>
      </div>
      {/* Electron webview */}
      {/* @ts-expect-error webview is Electron-only */}
      <webview
        src={current}
        className="flex-1 w-full"
        style={{ border: 'none' }}
        allowpopups="true"
      />
    </div>
  );
}

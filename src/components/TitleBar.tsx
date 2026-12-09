import { useEffect, useState } from 'react';
import { IconX } from './Icons';

const isElectron = typeof window !== 'undefined' && !!window.xoder?.isElectron;

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isElectron || !window.xoder) return;
    window.xoder.isMaximized().then(setMaximized);
    return window.xoder.onWindowState((s) => setMaximized(s.maximized));
  }, []);

  if (!isElectron) return null;

  return (
    <div className="flex h-10 items-center justify-end gap-1 px-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
      <button onClick={() => window.xoder?.minimize()} className="flex h-9 w-10 items-center justify-center rounded-md text-[#a1a1aa] hover:bg-white/10 hover:text-white" aria-label="Minimize">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M1 5h8" stroke="currentColor" strokeWidth="1.2"/></svg>
      </button>
      <button onClick={() => window.xoder?.maximize()} className="flex h-9 w-10 items-center justify-center rounded-md text-[#a1a1aa] hover:bg-white/10 hover:text-white" aria-label={maximized ? 'Restore' : 'Maximize'}>
        {maximized ? <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor"><path d="M3 1h8v8M1 3h8v8H1z"/></svg> : <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x=".5" y=".5" width="9" height="9"/></svg>}
      </button>
      <button onClick={() => window.xoder?.close()} className="flex h-9 w-10 items-center justify-center rounded-md text-[#a1a1aa] hover:bg-red-500 hover:text-white" aria-label="Close">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.2" aria-hidden><path d="M1 1l8 8M9 1L1 9"/></svg>
      </button>
    </div>
  );}

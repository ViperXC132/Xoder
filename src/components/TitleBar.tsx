import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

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
    <div
      className="h-9 flex items-center select-none bg-[#0d0d14]/95 border-b border-edge/60 backdrop-blur-md"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Logo + title */}
      <div className="flex items-center gap-2 pl-3 pr-4">
        <motion.div
          className="w-5 h-5 rounded-md bg-gradient-to-br from-forge to-orange-600 flex items-center justify-center text-[10px] font-black text-ink shadow-lg shadow-forge/30"
          animate={{ rotate: [0, 5, -5, 0] }}
          transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
        >
          X
        </motion.div>
        <span className="text-sm font-bold tracking-tight text-fog/90">
          Xoder<span className="text-forge">.</span>
        </span>
      </div>

      <div className="flex-1" />

      {/* Window controls */}
      <div className="flex h-full" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <button
          onClick={() => window.xoder?.minimize()}
          className="w-11 h-full flex items-center justify-center text-dim hover:bg-white/5 hover:text-fog transition-colors"
          aria-label="Minimize"
        >
          <svg width="10" height="1" viewBox="0 0 10 1"><rect width="10" height="1" fill="currentColor" /></svg>
        </button>
        <button
          onClick={() => window.xoder?.maximize()}
          className="w-11 h-full flex items-center justify-center text-dim hover:bg-white/5 hover:text-fog transition-colors"
          aria-label={maximized ? 'Restore' : 'Maximize'}
        >
          {maximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
              <rect x="2" y="0" width="8" height="8" />
              <rect x="0" y="2" width="8" height="8" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
              <rect x="0.5" y="0.5" width="9" height="9" />
            </svg>
          )}
        </button>
        <button
          onClick={() => window.xoder?.close()}
          className="w-11 h-full flex items-center justify-center text-dim hover:bg-red-500/90 hover:text-white transition-colors"
          aria-label="Close"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.2">
            <path d="M1 1l8 8M9 1L1 9" />
          </svg>
        </button>
      </div>
    </div>
  );
}

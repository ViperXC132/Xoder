import { useCallback, useEffect, useRef, useState } from 'react';

type BrowserTab = { id: string; url: string; title: string };
type WebviewElement = HTMLElement & {
  loadURL?: (url: string) => void;
  getURL?: () => string;
  getTitle?: () => string;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
};

const STORAGE_KEY = 'xoder.browser.tabs.v1';
const ACTIVE_KEY = 'xoder.browser.active.v1';
const START_URL = 'https://www.google.com';

function normalizeUrl(raw: string) {
  const value = raw.trim();
  if (!value) return START_URL;
  if (/^(https?:\/\/|about:blank)/i.test(value)) return value;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?([/?#]|$)/i.test(value) || /^\[::1\](:\d+)?([/?#]|$)/i.test(value)) return 'http://' + value;
  if (/^[\w-]+\.local(:\d+)?([/?#]|$)/i.test(value)) return 'http://' + value;
  if (!value.includes('.') || /\s/.test(value)) return 'https://www.google.com/search?q=' + encodeURIComponent(value);
  return 'https://' + value;
}

function readTabs(): BrowserTab[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(parsed) && parsed.length) return parsed.filter((t) => t && typeof t.id === 'string' && typeof t.url === 'string').slice(0, 8).map((tab) => tab.url === 'about:blank' && (!tab.title || tab.title === 'New tab') ? { ...tab, url: START_URL, title: 'New tab' } : tab);
  } catch { /* ignore invalid browser state */ }
  return [{ id: crypto.randomUUID(), url: START_URL, title: 'New tab' }];
}

export default function Browser() {
  const [tabs, setTabs] = useState<BrowserTab[]>(readTabs);
  const [activeId, setActiveId] = useState(() => localStorage.getItem(ACTIVE_KEY) || '');
  const [address, setAddress] = useState(() => readTabs()[0]?.url || START_URL);
  const [loadedTabIds, setLoadedTabIds] = useState<string[]>(() => { const initial = readTabs(); const saved = localStorage.getItem(ACTIVE_KEY); return [initial.find((tab) => tab.id === saved)?.id || initial[0].id]; });
  const [navState, setNavState] = useState<Record<string, { back: boolean; forward: boolean; loading: boolean }>>({});
  const refs = useRef(new Map<string, WebviewElement>());
  const cleanups = useRef(new Map<string, () => void>());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const active = tabs.find((tab) => tab.id === activeId) || tabs[0];
  const activeNav = navState[active?.id || ''] || { back: false, forward: false, loading: false };

  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeId) && tabs[0]) setActiveId(tabs[0].id);
  }, [tabs, activeId]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
    tabsRef.current = tabs;
  }, [tabs]);
  useEffect(() => { if (active) { localStorage.setItem(ACTIVE_KEY, active.id); setAddress(active.url); } }, [active?.id]);
  useEffect(() => {
    if (!active) return;
    const webview = refs.current.get(active.id);
    if (webview?.getURL) {
      try { setAddress(webview.getURL() || active.url); } catch { setAddress(active.url); }
    } else setAddress(active.url);
  }, [activeId]);

  const patchTab = useCallback((id: string, patch: Partial<BrowserTab>) => {
    setTabs((all) => all.map((tab) => tab.id === id ? { ...tab, ...patch } : tab));
  }, []);

  const selectTab = (id: string) => { setActiveId(id); setLoadedTabIds((ids) => ids.includes(id) ? ids : [...ids, id]); };

  const addTab = useCallback((url = START_URL) => {
    const tab = { id: crypto.randomUUID(), url, title: url === START_URL || url === 'about:blank' ? 'New tab' : 'Loading…' };
    setTabs((all) => {
      if (all.length < 8) return [...all, tab];
      const activeTabId = localStorage.getItem(ACTIVE_KEY);
      const evict = all.find((item) => item.id !== activeTabId) || all[0];
      cleanups.current.get(evict.id)?.();
      cleanups.current.delete(evict.id);
      refs.current.delete(evict.id);
      setLoadedTabIds((ids) => ids.filter((id) => id !== evict.id));
      return [...all.filter((item) => item.id !== evict.id), tab];
    });
    setActiveId(tab.id);
    setLoadedTabIds((ids) => [...ids, tab.id]);
    setAddress(url);
  }, []);
  useEffect(() => window.xoder?.onBrowserNewTab((url) => addTab(url)), [addTab]);

  const closeTab = (id: string) => {
    const current = tabsRef.current;
    if (current.length === 1) {
      const replacement = { id: crypto.randomUUID(), url: START_URL, title: 'New tab' };
      setTabs([replacement]);
      setActiveId(replacement.id);
      setLoadedTabIds((ids) => [...ids.filter((tabId) => tabId !== id), replacement.id]);
      return;
    }
    const index = current.findIndex((tab) => tab.id === id);
    const next = current.filter((tab) => tab.id !== id);
    setTabs(next);
    if (activeId === id) selectTab(next[Math.max(0, index - 1)].id);
    setLoadedTabIds((ids) => ids.filter((tabId) => tabId !== id));
    refs.current.delete(id);
  };

  const navigate = (raw: string) => {
    if (!active) return;
    const next = normalizeUrl(raw);
    setAddress(next);
    patchTab(active.id, { title: 'Loading…' });
    const webview = refs.current.get(active.id);
    if (webview?.loadURL) webview.loadURL(next);
    else {
      const frame = document.querySelector<HTMLElement>(`webview[data-tab-id="${active.id}"]`) as unknown as WebviewElement | null;
      frame?.loadURL?.(next);
    }
  };

  const attachWebview = (id: string, element: HTMLElement | null): void => {
    if (!element) {
      cleanups.current.get(id)?.();
      cleanups.current.delete(id);
      refs.current.delete(id);
      return;
    }
    if (refs.current.get(id) === element) return;
    cleanups.current.get(id)?.();
    const webview = element as WebviewElement;
    refs.current.set(id, webview);
    const updateNav = () => {
      const current = refs.current.get(id);
      setNavState((state) => ({ ...state, [id]: { back: !!current?.canGoBack?.(), forward: !!current?.canGoForward?.(), loading: false } }));
    };
    const onNavigate = ((event: Event) => {
      const detail = event as Event & { url?: string };
      const url = detail.url || webview.getURL?.() || '';
      if (url) patchTab(id, { url });
      if (id === activeId && url) setAddress(url);
      updateNav();
    }) as EventListener;
    const onStart = (() => setNavState((state) => ({ ...state, [id]: { ...(state[id] || { back: false, forward: false }), loading: true } }))) as EventListener;
    const onTitle = (() => {
      const title = webview.getTitle?.();
      if (title) patchTab(id, { title });
    }) as EventListener;
    const onPopup = ((event: Event) => {
      const popup = event as Event & { url?: string };
      if (popup.url) { event.preventDefault(); addTab(popup.url); }
    }) as EventListener;
    const onDomReady = (() => updateNav()) as EventListener;
    webview.addEventListener('did-navigate', onNavigate);
    webview.addEventListener('did-navigate-in-page', onNavigate);
    webview.addEventListener('did-start-loading', onStart);
    webview.addEventListener('did-stop-loading', updateNav);
    webview.addEventListener('page-title-updated', onTitle);
    webview.addEventListener('new-window', onPopup);
    webview.addEventListener('dom-ready', onDomReady);
    cleanups.current.set(id, () => {
      webview.removeEventListener('did-navigate', onNavigate);
      webview.removeEventListener('did-navigate-in-page', onNavigate);
      webview.removeEventListener('did-start-loading', onStart);
      webview.removeEventListener('did-stop-loading', updateNav);
      webview.removeEventListener('page-title-updated', onTitle);
      webview.removeEventListener('new-window', onPopup);
      webview.removeEventListener('dom-ready', onDomReady);
    });
  };

  const isElectron = typeof window !== 'undefined' && !!window.xoder?.isElectron;
  if (!isElectron) return <div className="h-full flex items-center justify-center text-dim text-sm p-6 text-center">The built-in browser is available in the Xoder desktop app.</div>;

  return (
    <div className="xoder-browser h-full w-full min-w-0 min-h-0 flex flex-col flex-1 bg-ink">
      <div className="flex items-center gap-1 px-2 pt-2 border-b border-edge bg-[#101116]">
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
          {tabs.map((tab) => (
            <div key={tab.id} className={`xoder-browser-tab group flex items-center gap-2 max-w-56 min-w-28 px-3 py-2 rounded-t-lg border border-b-0 text-xs cursor-pointer ${tab.id === activeId ? 'bg-ink border-edge text-fog' : 'bg-transparent border-transparent text-dim hover:bg-panel'}`} onClick={() => selectTab(tab.id)} title={tab.title}>
              <span className="truncate flex-1">{tab.title || 'New tab'}</span>
              <button onClick={(event) => { event.stopPropagation(); closeTab(tab.id); }} className="opacity-60 group-hover:opacity-100 hover:text-red-400" title="Close tab">×</button>
            </div>
          ))}
          <button onClick={() => addTab()} className="w-8 h-8 shrink-0 rounded-md text-dim hover:text-fog hover:bg-panel" title="New tab">＋</button>
        </div>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); navigate(address); }} className="flex items-center gap-2 px-3 py-2 border-b border-edge bg-[#0c0c12]">
        <button type="button" onClick={() => refs.current.get(active?.id || '')?.goBack?.()} disabled={!activeNav.back} className="browser-nav" title="Back">←</button>
        <button type="button" onClick={() => refs.current.get(active?.id || '')?.goForward?.()} disabled={!activeNav.forward} className="browser-nav" title="Forward">→</button>
        <button type="button" onClick={() => refs.current.get(active?.id || '')?.reload?.()} className="browser-nav" title="Reload">{activeNav.loading ? '×' : '↻'}</button>
        <input value={address} onChange={(event) => setAddress(event.target.value)} aria-label="Website address" className="flex-1 min-w-0 bg-panel border border-edge rounded-lg px-3 py-2 text-sm outline-none focus:border-forge" placeholder="Search or enter a URL (localhost:5173 works)" />
        <button type="submit" className="px-4 py-2 bg-forge text-ink text-sm font-semibold rounded-lg hover:brightness-110">Go</button>
      </form>
      <div className="xoder-browser-viewport relative flex-1 min-w-0 min-h-0 w-full bg-white">
        {tabs.filter((tab) => loadedTabIds.includes(tab.id)).map((tab) => (
          <webview
            key={tab.id}
            ref={(node) => attachWebview(tab.id, node as unknown as HTMLElement | null)}
            data-tab-id={tab.id}
            src={tab.url}
            partition="persist:xoder-browser"
            className="absolute inset-0 w-full h-full min-w-0 min-h-0"
            style={{ display: tab.id === activeId ? 'flex' : 'none', border: 0 }}
            allowpopups={true}
          />
        ))}
      </div>
    </div>
  );
}

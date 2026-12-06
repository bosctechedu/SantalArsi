// New deploy => old JS file names disappear. If an old page asks for them,
// silently refresh to the new version instead of showing an error screen.
const KEY = 'sa_chunk_reload_at';

export const isChunkLoadError = (err: unknown): boolean => {
  const msg = String((err as any)?.message || err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading (CSS )?chunk .* failed|Unable to preload CSS|is not a valid JavaScript MIME type|Expected a JavaScript.*module script/i.test(msg);
};

let reloading = false;

export const recoverFromChunkError = (): boolean => {
  if (reloading) return true;
  let attempt = 1;
  try {
    const raw = sessionStorage.getItem(KEY) || '';
    const [at, n] = raw.split('|').map(Number);
    if (at && Date.now() - at < 60000) attempt = (n || 1) + 1;
    if (attempt > 2) return false; // two silent refreshes already failed
    sessionStorage.setItem(KEY, `${Date.now()}|${attempt}`);
  } catch {
    // storage blocked: still try one reload
  }
  reloading = true;
  const clear = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        // second try: drop the old service worker completely
        await Promise.all(regs.map((r) => (attempt > 1 ? r.unregister() : r.update()).catch(() => {})));
      }
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.filter((n) => /workbox|precache|runtime/i.test(n)).map((n) => caches.delete(n)));
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };
  void clear();
  return true;
};

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { isChunkLoadError, recoverFromChunkError } from './utils/chunkRecovery';
import { installAdminTokenFetch } from './utils/adminTokenFetch';
import { startSharedContentSync } from './utils/sharedContent';
import { SharedHistoryButton } from './components/SharedHistoryButton';
import { useEffect, useState } from 'react';

installAdminTokenFetch();
startSharedContentSync();

// Re-mounts the app once when the admin's shared content changed on the server
function SharedContentRoot() {
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const onUpdate = () => setRev((r) => r + 1);
    window.addEventListener('bosc-shared-content-updated', onUpdate);
    return () => window.removeEventListener('bosc-shared-content-updated', onUpdate);
  }, []);
  return (
    <>
      <App key={rev} />
      <SharedHistoryButton />
    </>
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (recoverFromChunkError()) event.preventDefault();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason) && recoverFromChunkError()) event.preventDefault();
  });
}

if (import.meta.env.PROD) {
  // Register Service Worker in production (Cloudflare Pages / PWA)
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateSW(true);
    },
    onOfflineReady() {
      try {
        localStorage.setItem('hor_katha_sw_offline_ready', 'true');
        window.dispatchEvent(new CustomEvent('hor-katha-sw-ready'));
      } catch {
        // ignore
      }
    }
  });
} else if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  // In Vite dev server, unregister any stale dev Service Worker so optimized React chunks never conflict
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
    .catch(() => {});
  if ('caches' in window) {
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.includes('workbox') || name.includes('hor-katha'))
            .map((name) => caches.delete(name))
        )
      )
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <SharedContentRoot />
  </ErrorBoundary>
);

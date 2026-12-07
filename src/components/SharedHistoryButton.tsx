import React, { useEffect, useState } from 'react';
import {
  fetchSharedHistory,
  fetchSharedIndex,
  isAdminActive,
  restoreSharedKey,
  sharedKeyLabel
} from '../utils/sharedContent';

// Admin-only: every saved change can be undone or put back to the app's original content
function fmt(ts: number): string {
  try {
    return new Date(ts).toLocaleString('hi-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return String(ts);
  }
}

export const SharedHistoryButton: React.FC = () => {
  const [admin, setAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [keys, setKeys] = useState<[string, number][]>([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [hist, setHist] = useState<{ at: number; size: number; original: boolean }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const check = () => setAdmin(isAdminActive());
    check();
    const id = window.setInterval(check, 2500);
    window.addEventListener('bosc-admin-token', check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('bosc-admin-token', check);
    };
  }, []);

  const load = async () => {
    setLoading(true);
    const idx = await fetchSharedIndex();
    setKeys(Object.entries(idx).sort((a, b) => b[1] - a[1]).slice(0, 40));
    setLoading(false);
  };

  const toggleHistory = async (key: string) => {
    if (expanded === key) {
      setExpanded(null);
      return;
    }
    setExpanded(key);
    setHist([]);
    setHist(await fetchSharedHistory(key));
  };

  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    if (ok) {
      setExpanded(null);
      void load();
    }
  };

  if (!admin) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
        className="fixed left-3 bottom-3 z-[2147482000] rounded-full bg-emerald-700 text-white shadow-lg px-3 py-2 text-xs font-bold hover:bg-emerald-800 print:hidden"
        title="बदलाव वापस लें / पहले जैसा करें"
      >
        ↶ बदलाव इतिहास
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[2147482500] bg-black/40 flex items-end sm:items-center justify-center p-2 print:hidden"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] overflow-auto rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-slate-900">बदलाव इतिहास (सबके लिए)</h3>
              <button type="button" className="text-slate-500 px-2 text-lg" onClick={() => setOpen(false)}>
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              “↶ पिछला” से आखिरी बदलाव हटता है। “मूल रूप” से app का असली content वापस आता है। हर वापसी भी इतिहास में रहती है, इसलिए उसे भी पलटा जा सकता है।
            </p>
            {loading && <p className="text-sm text-slate-500">लोड हो रहा है…</p>}
            {!loading && keys.length === 0 && <p className="text-sm text-slate-500">अभी कोई बदलाव सेव नहीं है।</p>}
            <ul className="space-y-2">
              {keys.map(([key, at]) => (
                <li key={key} className="rounded-xl border border-slate-200 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-800 truncate">{sharedKeyLabel(key)}</div>
                      <div className="text-[11px] text-slate-500">आखिरी बदलाव: {fmt(at)}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(() => restoreSharedKey(key))}
                        className="rounded-lg bg-emerald-600 text-white text-xs font-bold px-2.5 py-1.5 disabled:opacity-50"
                      >
                        ↶ पिछला
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleHistory(key)}
                        className="rounded-lg bg-slate-100 text-slate-700 text-xs font-bold px-2.5 py-1.5"
                      >
                        इतिहास
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`"${sharedKeyLabel(key)}" को app के मूल रूप में वापस करें? (यह भी बाद में पलटा जा सकता है)`)) {
                            void run(() => restoreSharedKey(key, { original: true }));
                          }
                        }}
                        className="rounded-lg bg-rose-50 text-rose-700 text-xs font-bold px-2.5 py-1.5 disabled:opacity-50"
                      >
                        मूल रूप
                      </button>
                    </div>
                  </div>
                  {expanded === key && (
                    <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                      {hist.length === 0 && <li className="text-xs text-slate-500">पुराना संस्करण नहीं मिला।</li>}
                      {hist.map((h) => (
                        <li key={h.at} className="flex items-center justify-between text-xs">
                          <span className="text-slate-600">
                            {fmt(h.at)} से पहले वाला {h.original ? '(मूल रूप)' : ''}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => run(() => restoreSharedKey(key, { at: h.at }))}
                            className="rounded-md bg-emerald-50 text-emerald-800 font-bold px-2 py-1 disabled:opacity-50"
                          >
                            यह वापस लाएँ
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
};

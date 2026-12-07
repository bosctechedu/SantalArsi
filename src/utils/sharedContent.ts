// Shared admin content: any edit an admin/operator makes to a content dataset is
// saved on the server and delivered to every visitor. Only changed keys are
// downloaded (versioned + cached), so the app stays fast.
import { ADMIN_TOKEN_KEY } from './adminTokenFetch';

const META_KEY = 'hor_katha_shared_meta_v1';
const PENDING_KEY = 'hor_katha_shared_pending_v1';
const PUSH_DELAY_MS = 800;

export function isSharedContentKey(key: string): boolean {
  if (!/^hor_katha_[a-z0-9_]{2,60}$/.test(key)) return false;
  if (key === 'hor_katha_custom_hero_slides') return false;
  if (/_db$/.test(key) || /^hor_katha_cms_/.test(key)) return true;
  return [
    'hor_katha_inline_overrides',
    'hor_katha_custom_blocks',
    'hor_katha_hidden_blocks',
    'hor_katha_image_overrides',
    'hor_katha_hero_config',
    'hor_katha_quiz_db',
    'hor_katha_word_patches_v1',
    'hor_katha_learn_chars_v1',
    'hor_katha_learn_quiz_v1',
    'hor_katha_grammar_subjects_v1',
    'hor_katha_grammar_objects_v1',
    'hor_katha_grammar_verbs_v1',
    'hor_katha_custom_clans_v1',
    'hor_katha_custom_festivals_v2'
  ].includes(key);
}

let applyingServerData = false;
const timers: Record<string, number> = {};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

function getMeta(): Record<string, number> {
  const m = readJson<Record<string, number>>(META_KEY, {});
  return m && typeof m === 'object' ? m : {};
}

function getPending(): string[] {
  const p = readJson<string[]>(PENDING_KEY, []);
  return Array.isArray(p) ? p : [];
}

function setPending(list: string[]): void {
  writeJson(PENDING_KEY, Array.from(new Set(list)));
}

function isAdminSession(): boolean {
  try {
    return (
      localStorage.getItem('hor_katha_admin_active') === 'true' &&
      Boolean(localStorage.getItem(ADMIN_TOKEN_KEY))
    );
  } catch {
    return false;
  }
}

let toastTimer = 0;
function showToast(text: string, ok: boolean, action?: { label: string; run: () => void }): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('bosc-shared-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'bosc-shared-toast';
    el.setAttribute('role', 'status');
    el.style.cssText =
      'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483000;' +
      'padding:8px 14px;border-radius:10px;font:600 13px system-ui,sans-serif;color:#fff;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.18);transition:opacity .25s;max-width:92vw;text-align:center;' +
      'display:flex;align-items:center;gap:10px';
    document.body.appendChild(el);
  }
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = text;
  el.appendChild(span);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.style.cssText =
      'background:#fff;color:#065f46;border:0;border-radius:8px;padding:4px 10px;font:700 12px system-ui,sans-serif;cursor:pointer';
    btn.onclick = () => {
      if (el) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
      action.run();
    };
    el.appendChild(btn);
  }
  el.style.pointerEvents = action ? 'auto' : 'none';
  el.style.background = ok ? '#047857' : '#b91c1c';
  el.style.opacity = '1';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (el) {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }
  }, action ? 8000 : ok ? 1800 : 5000);
}

/** Friendly Hindi name for a shared dataset key */
export function sharedKeyLabel(key: string): string {
  const named: Record<string, string> = {
    hor_katha_inline_overrides: 'पेज पर बदला गया लिखा text',
    hor_katha_custom_blocks: 'जोड़े गए content blocks',
    hor_katha_hidden_blocks: 'छिपाए गए blocks',
    hor_katha_image_overrides: 'बदली गई फ़ोटो',
    hor_katha_hero_config: 'Home banner',
    hor_katha_quiz_db: 'Quiz प्रश्न',
    hor_katha_word_patches_v1: 'शब्दकोश के शब्द'
  };
  if (named[key]) return named[key];
  return key.replace(/^hor_katha_/, '').replace(/_(db|v\d+)$/g, '').replace(/_/g, ' ');
}

function applyRestoredRaw(key: string, raw: string, updatedAt: number): void {
  applyingServerData = true;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.__boscReset === true) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
  } catch {
    // ignore
  } finally {
    applyingServerData = false;
  }
  const meta = getMeta();
  meta[key] = updatedAt;
  writeJson(META_KEY, meta);
  window.dispatchEvent(new CustomEvent('bosc-shared-content-updated'));
}

/** Undo: { at } = that version, nothing = the version before the last save; original = app's own content */
export async function restoreSharedKey(key: string, opts: { at?: number; original?: boolean } = {}): Promise<boolean> {
  try {
    window.clearTimeout(timers[key]);
    setPending(getPending().filter((k) => k !== key));
    const res = await fetch('/api/admin/shared-restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, ...opts })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      showToast(data?.error || 'वापस नहीं हो सका, दोबारा कोशिश करें।', false);
      return false;
    }
    applyRestoredRaw(key, String(data.raw), Number(data.updatedAt) || Date.now());
    showToast(opts.original ? '✓ मूल रूप में वापस, सबके लिए' : '✓ पिछला रूप वापस, सबके लिए', true);
    return true;
  } catch {
    showToast('इंटरनेट नहीं है, वापस नहीं हो सका।', false);
    return false;
  }
}

export async function fetchSharedHistory(key: string): Promise<{ at: number; size: number; original: boolean }[]> {
  try {
    const res = await fetch(`/api/admin/shared-history?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    return res.ok && Array.isArray(data?.history) ? data.history : [];
  } catch {
    return [];
  }
}

export async function fetchSharedIndex(): Promise<Record<string, number>> {
  try {
    const res = await fetch('/api/shared-content', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    return data?.keys || {};
  } catch {
    return {};
  }
}

export function isAdminActive(): boolean {
  return isAdminSession();
}

// Replace large inline data:image strings with uploaded server image URLs
async function uploadInlineImages(value: unknown, cache: Map<string, string>): Promise<unknown> {
  if (typeof value === 'string') {
    if (value.length > 1500 && /^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) {
      if (cache.has(value)) return cache.get(value);
      const res = await fetch('/api/admin/content-img', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) throw new Error(data?.error || 'image upload failed');
      cache.set(value, data.url);
      return data.url;
    }
    return value;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const v of value) out.push(await uploadInlineImages(v, cache));
    return out;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = await uploadInlineImages(v, cache);
    }
    return out;
  }
  return value;
}

async function pushKey(key: string, silent = false): Promise<boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    raw = null;
  }
  if (raw === null) return true;
  try {
    const value = await uploadInlineImages(JSON.parse(raw), new Map());
    const res = await fetch('/api/admin/shared-content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      if (!silent) showToast(
        res.status === 403
          ? 'सबके लिए सेव नहीं हुआ: कृपया Admin लॉगआउट करके दोबारा लॉगिन करें।'
          : 'सबके लिए सेव नहीं हुआ, इंटरनेट आने पर फिर से कोशिश होगी।',
        false
      );
      return false;
    }
    const meta = getMeta();
    meta[key] = Number(data.updatedAt) || Date.now();
    writeJson(META_KEY, meta);
    setPending(getPending().filter((k) => k !== key));
    if (!silent && !data.unchanged) {
      showToast('✓ सबके लिए सेव हो गया', true, {
        label: '↶ Undo',
        run: () => void restoreSharedKey(key)
      });
    }
    return true;
  } catch {
    if (!silent) showToast('सबके लिए सेव नहीं हुआ, इंटरनेट आने पर फिर से कोशिश होगी।', false);
    return false;
  }
}

const loudKeys = new Set<string>();
function schedulePush(key: string, silent = false): void {
  setPending([...getPending(), key]);
  if (!silent) loudKeys.add(key);
  window.clearTimeout(timers[key]);
  timers[key] = window.setTimeout(() => {
    const quiet = !loudKeys.has(key);
    loudKeys.delete(key);
    void pushKey(key, quiet);
  }, PUSH_DELAY_MS);
}

/** Called by safeSaveToStorage after every local save. */
export function noteLocalSave(key: string, oldRaw: string | null, newRaw: string): void {
  if (applyingServerData || typeof window === 'undefined') return;
  if (!isSharedContentKey(key)) return;
  if (oldRaw === newRaw) return; // no real change
  if (!isAdminSession()) return;
  // A first save (no earlier copy) is usually a module storing its default data: send it quietly
  schedulePush(key, oldRaw === null);
}

function retryPending(): void {
  if (!isAdminSession()) return;
  getPending().forEach((key) => schedulePush(key, true));
}

/** Downloads only changed shared keys; returns true when local data changed. */
export async function syncSharedContent(): Promise<boolean> {
  try {
    const res = await fetch('/api/shared-content', { cache: 'no-store' });
    if (!res.ok) return false;
    const index = await res.json();
    const serverKeys: Record<string, number> = index?.keys || {};
    const meta = getMeta();
    const pending = new Set(getPending());
    const changed = Object.keys(serverKeys).filter(
      (k) => isSharedContentKey(k) && !pending.has(k) && (meta[k] || 0) < serverKeys[k]
    );
    if (changed.length === 0) return false;
    const results = await Promise.all(
      changed.map(async (k) => {
        try {
          const r = await fetch(`/api/shared-content/${encodeURIComponent(k)}?v=${serverKeys[k]}`);
          if (!r.ok) return null;
          return { k, raw: await r.text() };
        } catch {
          return null;
        }
      })
    );
    let any = false;
    applyingServerData = true;
    try {
      for (const item of results) {
        if (!item) continue;
        try {
          const parsed = JSON.parse(item.raw);
          if (parsed && typeof parsed === 'object' && parsed.__boscReset === true) {
            localStorage.removeItem(item.k);
          } else {
            localStorage.setItem(item.k, item.raw);
          }
          meta[item.k] = serverKeys[item.k];
          any = true;
        } catch {
          // skip bad value
        }
      }
    } finally {
      applyingServerData = false;
    }
    writeJson(META_KEY, meta);
    return any;
  } catch {
    return false;
  }
}

// One time per device: send the admin's earlier local edits that the server does not have yet
const MIGRATED_KEY = 'hor_katha_shared_migrated_v1';
async function migrateLocalEdits(): Promise<void> {
  if (!isAdminSession()) return;
  try {
    if (localStorage.getItem(MIGRATED_KEY) === 'true') return;
    const res = await fetch('/api/shared-content', { cache: 'no-store' });
    if (!res.ok) return;
    const index = await res.json();
    const serverKeys: Record<string, number> = index?.keys || {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && isSharedContentKey(k) && !serverKeys[k]) schedulePush(k, true);
    }
    localStorage.setItem(MIGRATED_KEY, 'true');
  } catch {
    // retry next time
  }
}

export function startSharedContentSync(): void {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    syncSharedContent().then((changed) => {
      if (changed) window.dispatchEvent(new CustomEvent('bosc-shared-content-updated'));
      retryPending();
      void migrateLocalEdits();
    });
  }, 0);
  window.addEventListener('online', retryPending);
  window.addEventListener('bosc-admin-token', () => {
    retryPending();
    void migrateLocalEdits();
  });
}

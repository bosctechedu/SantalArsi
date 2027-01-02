import { useEffect, useRef, useState } from 'react';
import kb from '../data/hksKeyboard.json';

// HorKathaSuite keyboard (5 languages) for admin editing.
// Types into the last focused input / textarea / contenteditable.
type Lang = 'english' | 'roman' | 'hindi-dev' | 'santali-dev' | 'olchiki';
const LANGS: { id: Lang; label: string }[] = [
  { id: 'olchiki', label: 'ᱚᱞ ᱪᱤᱠᱤ' },
  { id: 'santali-dev', label: 'संताली (दे)' },
  { id: 'hindi-dev', label: 'हिन्दी' },
  { id: 'roman', label: 'Roman' },
  { id: 'english', label: 'English' },
];
const SKIP = new Set(['TAB', 'CAPS', 'CTRL', 'ALT', 'LANG_SWITCH', 'UP', 'DOWN', 'ESC']);
const LABEL: Record<string, string> = { BACKSPACE: '⌫', ENTER: '↵', SHIFT: '⇧', SPACE: 'Space', LEFT: '◀', RIGHT: '▶' };

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
const TEXT_TYPES = new Set(['text', 'search', 'url', 'email', '']);

function isTypable(el: Element | null): el is Field {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return TEXT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
  return (el as HTMLElement).isContentEditable;
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function edit(el: Field, key: string) {
  el.focus();
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    if (key === 'BACKSPACE') document.execCommand('delete');
    else document.execCommand('insertText', false, key === 'ENTER' ? '\n' : key);
    return;
  }
  const s = el.selectionStart ?? el.value.length;
  const e = el.selectionEnd ?? el.value.length;
  const v = el.value;
  if (key === 'LEFT' || key === 'RIGHT') {
    const p = Math.max(0, Math.min(v.length, (key === 'LEFT' ? s - 1 : e + 1)));
    el.setSelectionRange(p, p);
    return;
  }
  let nv: string, pos: number;
  if (key === 'BACKSPACE') {
    if (s !== e) { nv = v.slice(0, s) + v.slice(e); pos = s; }
    else if (s > 0) {
      // remove whole surrogate pair / combining mark sequence safely
      const back = Array.from(v.slice(0, s));
      back.pop();
      const head = back.join('');
      nv = head + v.slice(s); pos = head.length;
    } else return;
  } else {
    const ins = key === 'ENTER' ? (el instanceof HTMLTextAreaElement ? '\n' : '') : key;
    if (!ins) return;
    nv = v.slice(0, s) + ins + v.slice(e); pos = s + ins.length;
  }
  setNativeValue(el, nv);
  requestAnimationFrame(() => { try { el.setSelectionRange(pos, pos); } catch { /* ignore */ } });
}


// Physical key (e.code) -> US-QWERTY char, so mapping works on any OS keyboard layout.
const US: Record<string, [string, string]> = {
  Backquote: ['`', '~'], Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'],
  Backslash: ['\\', '|'], Semicolon: [';', ':'], Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'],
  Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3', '#'], Digit4: ['4', '$'], Digit5: ['5', '%'],
  Digit6: ['6', '^'], Digit7: ['7', '&'], Digit8: ['8', '*'], Digit9: ['9', '('], Digit0: ['0', ')'],
};
function usChar(e: KeyboardEvent): string | null {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) { const l = c.slice(3); return e.shiftKey !== e.getModifierState('CapsLock') ? l : l.toLowerCase(); }
  const u = US[c]; return u ? u[e.shiftKey ? 1 : 0] : null;
}
const MATRA_TO_VOWEL: Record<string, string> = { 'ा': 'आ', 'ि': 'इ', 'ी': 'ई', 'ु': 'उ', 'ू': 'ऊ', 'े': 'ए', 'ै': 'ऐ', 'ो': 'ओ', 'ौ': 'औ', 'ृ': 'ऋ' };
const isDevConsonant = (ch: string) => /[\u0915-\u0939\u0958-\u095F\u093C]/.test(ch);
function prevChar(el: Field): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const s = el.selectionStart ?? el.value.length; return el.value.slice(Math.max(0, s - 1), s);
  }
  // contenteditable: read the char just before the caret
  const sel = window.getSelection();
  if (sel && sel.rangeCount && sel.isCollapsed) {
    const n = sel.anchorNode; const o = sel.anchorOffset;
    if (n && n.nodeType === 3 && o > 0) return (n.textContent || '').slice(o - 1, o);
  }
  return '';
}
function mapHardware(lang: Lang, e: KeyboardEvent, el: Field): string | null {
  const ch = usChar(e); if (!ch) return null;
  const hw = (kb as any).hw;
  if (lang === 'roman' || lang === 'english') {
    if (e.altKey) return lang === 'roman' ? (hw.ro[ch] ?? null) : null;
    // Force Latin by physical key, even if the OS has a Hindi/other layout active
    return e.key !== ch ? ch : null;
  }
  if (e.altKey) return null;
  if (lang === 'olchiki') return hw.ol[ch] ?? null;
  let out: string | undefined = hw.dev[ch];
  if (!out) return null;
  if (MATRA_TO_VOWEL[out] && !isDevConsonant(prevChar(el))) out = MATRA_TO_VOWEL[out];
  return out;
}

// Field-aware language: Hindi/Devanagari fields get Devanagari, English/Roman/Phonetic fields stay plain.
function fieldHint(el: Field): string {
  const h = el as HTMLElement;
  const forced = h.getAttribute('data-kb'); if (forced) return 'kb:' + forced;
  let txt = (h.getAttribute('aria-label') || '') + ' ' + (h.getAttribute('name') || '');
  const id = h.id; if (id) { const l = document.querySelector(`label[for="${CSS.escape(id)}"]`); if (l) txt += ' ' + l.textContent; }
  const box = h.parentElement; const lab = box?.querySelector('label') || box?.parentElement?.querySelector(':scope > label');
  if (lab) txt += ' ' + lab.textContent;
  return txt;
}
function effectiveLang(sel: Lang, el: Field): Lang {
  const t = fieldHint(el);
  if (t.startsWith('kb:')) return t.slice(3) as Lang;
  // Roman/English chosen by the user: always respect it (never switch to Devanagari)
  if (sel === 'roman' || sel === 'english') return sel;
  if (/english|roman|phonetic|email|password|url|link|example/i.test(t)) return 'english';
  if (sel === 'olchiki') return sel;
  if (/हिन्दी|हिंदी|hindi/i.test(t)) return 'hindi-dev';
  if (/देवनागरी|devanagari/i.test(t)) return sel === 'hindi-dev' ? 'hindi-dev' : 'santali-dev';
  return sel;
}

export function AdminKeyboard() {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('sa_admin_kb_lang') as Lang) || 'olchiki');
  const [shift, setShift] = useState(false);
  const [view, setView] = useState<'keys' | 'chars' | 'mods' | 'guide'>('keys');
  const target = useRef<Field | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFocus = (ev: FocusEvent) => {
      const t = ev.target as Element;
      if (panel.current?.contains(t)) return;
      if (isTypable(t)) target.current = t;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  useEffect(() => { localStorage.setItem('sa_admin_kb_lang', lang); }, [lang]);

  // Reserve space for the open panel so modals/page content are not hidden under it
  const [panelH, setPanelH] = useState(0);
  useEffect(() => {
    const root = document.documentElement;
    if (!open || !panel.current) { setPanelH(0); root.classList.remove('sa-kb-open'); root.style.removeProperty('--sa-kb-h'); return; }
    const el = panel.current;
    const apply = () => { const h = el.offsetHeight; setPanelH(h); root.style.setProperty('--sa-kb-h', h + 'px'); };
    apply(); root.classList.add('sa-kb-open');
    const ro = new ResizeObserver(apply); ro.observe(el);
    let st = document.getElementById('sa-kb-style');
    if (!st) {
      st = document.createElement('style'); st.id = 'sa-kb-style';
      st.textContent = 'html.sa-kb-open body{padding-bottom:var(--sa-kb-h)!important}html.sa-kb-open .fixed.inset-0{bottom:var(--sa-kb-h)!important}html.sa-kb-open .fixed.inset-0 .max-h-\\[90vh\\]{max-height:calc(100vh - var(--sa-kb-h) - 2rem)!important}';
      document.head.appendChild(st);
    }
    return () => { ro.disconnect(); root.classList.remove('sa-kb-open'); root.style.removeProperty('--sa-kb-h'); };
  }, [open]);

  // Hardware keyboard -> selected language (while the panel is open)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.isComposing) return;
      const t = e.target as Element;
      if (!isTypable(t)) return;
      const L = effectiveLang(lang, t);
      if ((e.key === ' ' || e.key === 'Enter') && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) {
        const pos = t.selectionStart ?? 0;
        if (pos === (t.selectionEnd ?? 0)) {
          const m = t.value.slice(0, pos).match(/(^|\s)(\/[a-z]{2,4})$/);
          const rep = m && (kb as any).shortcodes?.[m[2]]?.[L === 'english' ? 'english' : L];
          if (m && rep) {
            e.preventDefault(); e.stopPropagation();
            const st = pos - m[2].length;
            const out = rep.endsWith(' ') ? rep : rep + (e.key === ' ' ? ' ' : '');
            setNativeValue(t, t.value.slice(0, st) + out + t.value.slice(pos));
            requestAnimationFrame(() => { try { t.setSelectionRange(st + out.length, st + out.length); } catch { /* */ } });
            if (e.key === 'Enter' && !rep.endsWith(' ')) return;
            return;
          }
        }
      }
      const out = mapHardware(L, e, t);
      if (!out) return;
      e.preventDefault();
      e.stopPropagation();
      target.current = t;
      edit(t, out);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, lang]);

  const press = (k: string) => {
    if (k === 'SHIFT') { setShift(s => !s); return; }
    const el = target.current;
    if (!el || !document.contains(el)) return;
    edit(el, k === 'SPACE' ? ' ' : k);
    if (shift && !['BACKSPACE', 'LEFT', 'RIGHT'].includes(k)) setShift(false);
  };
  const keep = (e: React.MouseEvent | React.PointerEvent) => e.preventDefault();

  const rows = (kb.layouts as any)[lang][shift ? 'shift' : 'normal'] as string[][];
  const chars = (kb.chars as any)[lang] as string[];
  const font = lang === 'olchiki' ? "'Noto Sans Ol Chiki', sans-serif" : undefined;

  return (
    <>
      <button
        type="button"
        onMouseDown={keep}
        onClick={() => setOpen(o => !o)}
        title="HorKathaSuite Keyboard (Admin)"
        aria-label="Admin keyboard"
        style={open && panelH ? { bottom: panelH + 8 } : undefined}
        className="fixed bottom-16 left-3 z-[2147483000] p-0 bg-transparent border-0 drop-shadow-lg transition-transform hover:scale-110 active:scale-95"
      >
        <svg width="56" height="38" viewBox="0 0 56 38" aria-hidden="true">
          <defs>
            <linearGradient id="sakbg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c3aed" /><stop offset="50%" stopColor="#ec4899" /><stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="54" height="36" rx="7" fill="url(#sakbg)" stroke="#fff" strokeWidth="2" />
          {[0, 1, 2, 3, 4, 5].map(i => <rect key={'a' + i} x={6 + i * 7.5} y="7" width="5.5" height="5.5" rx="1.3" fill={['#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8', '#ddd6fe', '#fed7aa'][i]} />)}
          {[0, 1, 2, 3, 4].map(i => <rect key={'b' + i} x={9.5 + i * 7.5} y="15" width="5.5" height="5.5" rx="1.3" fill={['#bfdbfe', '#fbcfe8', '#fde68a', '#a7f3d0', '#ddd6fe'][i]} />)}
          <rect x="13" y="24" width="30" height="6" rx="2" fill="#ffffff" />
        </svg>
      </button>
      {open && (
        <div
          ref={panel}
          onMouseDown={keep}
          className="fixed bottom-0 left-0 right-0 z-[2147482900] max-h-[55vh] overflow-auto border-t border-slate-300 bg-slate-100 p-2 shadow-2xl dark:bg-slate-900 dark:border-slate-700"
        >
          <div className="mb-2 flex flex-wrap items-center gap-1">
            {LANGS.map(l => (
              <button key={l.id} type="button" onMouseDown={keep} onClick={() => setLang(l.id)}
                className={`rounded px-2 py-1 text-sm ${lang === l.id ? 'bg-indigo-600 text-white' : 'bg-white text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>{l.label}</button>
            ))}
            <span className="mx-1 text-slate-400">|</span>
            {([['keys', 'कीबोर्ड'], ['chars', 'सभी अक्षर'], ['mods', 'चिह्न व मात्राएँ'], ['guide', 'Mapping Guide']] as const).map(([v, t]) => (
              <button key={v} type="button" onMouseDown={keep} onClick={() => setView(v)}
                className={`rounded px-2 py-1 text-sm ${view === v ? 'bg-amber-500 text-white' : 'bg-white text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>{t}</button>
            ))}
            <span className="ml-auto text-xs text-slate-500">{lang === 'english' ? 'HorKathaSuite Keyboard' : lang === 'roman' ? 'Laptop keyboard: Alt + key = ā ṛ ñ …' : 'Laptop keyboard से भी इसी भाषा में type होगा'}</span>
            <button type="button" onMouseDown={keep} onClick={() => setOpen(false)} className="rounded bg-rose-600 px-2 py-1 text-sm text-white">✕</button>
          </div>
          {view === 'keys' ? (
            <div className="space-y-1" style={{ fontFamily: font }}>
              {rows.map((row, i) => (
                <div key={i} className="flex justify-center gap-1">
                  {row.filter(k => !SKIP.has(k)).map((k, j) => (
                    <button key={j} type="button" onMouseDown={keep} onClick={() => press(k)}
                      className={`min-w-[2.2rem] rounded border border-slate-300 bg-white px-2 py-2 text-base text-slate-900 active:bg-indigo-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 ${k === 'SPACE' ? 'flex-1 max-w-[18rem]' : ''} ${k === 'SHIFT' && shift ? 'bg-indigo-200 dark:bg-indigo-700' : ''}`}>
                      {LABEL[k] ?? k}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : view === 'mods' ? (
            <div>
              <div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">{(kb as any).modTitles?.[lang]}</div>
              <div className="flex flex-wrap gap-1" style={{ fontFamily: font }}>
                {(((kb as any).modifiers?.[lang] || []) as { c: string; l: string; h: string }[]).map((m, i) => (
                  <button key={i} type="button" onMouseDown={keep} onClick={() => press(m.c)} title={m.h}
                    className="min-w-[2.6rem] rounded border border-slate-300 bg-white px-2 py-1 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                    <span className="block text-lg leading-tight">{m.l}</span>
                    {m.h && <span className="block text-[10px] leading-tight text-slate-500">{m.h}</span>}
                  </button>
                ))}
              </div>
            </div>
          ) : view === 'guide' ? (
            <div className="grid gap-2 md:grid-cols-2">
              <div>
                <div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">Mapping Guide:</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm" style={{ fontFamily: font }}>
                  {(((kb as any).guides?.[lang] || []) as { k: string; v: string }[]).map((g, i) => (
                    <div key={i} className="contents"><span className="font-mono text-indigo-700 dark:text-indigo-300">{g.k}</span><span className="text-slate-800 dark:text-slate-100">{g.v}</span></div>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">Shortcodes (लिखें, फिर Space):</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm" style={{ fontFamily: font }}>
                  {Object.entries((kb as any).shortcodes || {}).filter(([, v]: any) => v[lang]).map(([code, v]: any) => (
                    <div key={code} className="contents"><span className="font-mono text-indigo-700 dark:text-indigo-300">{code}</span>
                      <button type="button" onMouseDown={keep} onClick={() => press(v[lang])} className="text-left text-slate-800 hover:underline dark:text-slate-100">{v[lang]}</button></div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1" style={{ fontFamily: font }}>
              {[...chars, 'BACKSPACE', 'SPACE'].map((c, i) => (
                <button key={i} type="button" onMouseDown={keep} onClick={() => press(c)}
                  className="min-w-[2.2rem] rounded border border-slate-300 bg-white px-2 py-2 text-base text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">{LABEL[c] ?? c}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default AdminKeyboard;

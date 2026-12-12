import React from 'react';
import { createPortal } from 'react-dom';
import { useAdmin } from '../context/AdminContext';
import { APP_UPDATES, APP_VERSION } from '../data/appUpdates';

const RGB: React.CSSProperties = {
  background: 'linear-gradient(90deg,#e0262f,#f59e0b 25%,#10b981 50%,#2563eb 75%,#8b5cf6)',
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  color: 'transparent',
  WebkitTextFillColor: 'transparent'
};
const DEV = /[\u0900-\u097F]/;
const fmtDate = (d: string) => d.split('-').reverse().join('-');
const n = (x: number) => x.toLocaleString('en-IN');

export const UpdateInfoButton: React.FC = () => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="नया अपडेट: वर्ज़न, शब्द गिनती और बदलाव"
        className="inline-flex items-center gap-1.5 h-8 pl-1 pr-2.5 rounded-full bg-white border border-slate-200 shadow-2xs hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer whitespace-nowrap"
      >
        <span className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-bold" style={{ background: 'linear-gradient(135deg,#d6262f,#3d4fa0)' }}>✦</span>
        <span className="text-xs font-bold text-slate-900">नया अपडेट</span>
        <span className="hidden sm:inline text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200"><span style={RGB}>{APP_VERSION}</span></span>
      </button>
      {open && <UpdateInfoModal onClose={() => setOpen(false)} />}
    </>
  );
};

const UpdateInfoModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { words } = useAdmin();
  const c = React.useMemo(() => {
    let dv = 0, hi = 0, hiA = 0, en = 0, ex = 0;
    for (const w of words) {
      if (w.wordDevanagari && DEV.test(w.wordDevanagari)) dv++;
      if (w.meaningHindi && w.meaningHindi.trim()) { hi++; if (w.meaningHindiAuto) hiA++; }
      if (w.meaningEnglish && w.meaningEnglish.trim()) en++;
      if (w.exampleSantali && w.exampleSantali.trim()) ex++;
    }
    return { total: words.length, dv, hi, hiA, en, ex };
  }, [words]);

  React.useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const box = (v: number, t: string) => (
    <div className="border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50">
      <b className="block text-xl text-[#011f43] tabular-nums">{n(v)}</b>
      <span className="text-xs text-slate-600">{t}</span>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={{ background: 'rgba(1,31,67,.45)' }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="नया अपडेट" className="bg-white text-slate-900 rounded-2xl w-full max-w-[480px] max-h-[88vh] overflow-auto p-5 shadow-2xl">
        <div className="flex items-center gap-2.5 mb-1">
          <b className="text-[19px] text-[#011f43]">✦ नया अपडेट</b>
          <span className="px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-xs font-extrabold"><span style={RGB}>Santal आ़रसी {APP_VERSION}</span></span>
        </div>
        <p className="text-[13px] text-slate-500 mb-3.5">अंतिम अपडेट: {fmtDate(APP_UPDATES[0][0])}</p>
        <div className="grid grid-cols-2 gap-2 mb-3.5">
          <div className="col-span-2 rounded-xl px-3 py-2.5" style={{ background: 'linear-gradient(135deg,#011f43,#3d4fa0)' }}>
            <b className="block text-xl text-white tabular-nums">{n(c.total)}</b>
            <span className="text-xs text-white">कुल संताली शब्द (शब्दकोश में)</span>
          </div>
          {box(c.dv, 'देवनागरी में शब्द')}
          {box(c.hi, `हिन्दी अर्थ (${n(c.hiA)} English से अनुवाद)`)}
          {box(c.en, 'अंग्रेज़ी अर्थ')}
          {box(c.ex, 'उदाहरण वाक्य')}
        </div>
        {c.total < 10000 && <p className="text-xs text-amber-700 mb-3">पूरा शब्दकोश अभी लोड हो रहा है, गिनती थोड़ी देर में पूरी दिखेगी।</p>}
        <h5 className="font-bold text-[#011f43] mb-2">क्या बदला</h5>
        <ul className="space-y-2 mb-4">
          {APP_UPDATES.map(([d, t], i) => (
            <li key={i} className="flex gap-2.5 text-sm leading-snug">
              <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: 'linear-gradient(135deg,#d6262f,#3d4fa0)' }} />
              <span>{t}<br /><small className="text-slate-400">{fmtDate(d)}</small></span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onClose} className="w-full py-2.5 rounded-xl bg-[#011f43] text-white font-bold cursor-pointer hover:opacity-90">ठीक है</button>
      </div>
    </div>,
    document.body
  );
};

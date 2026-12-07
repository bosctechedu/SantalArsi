import React, { useEffect, useRef, useState } from 'react';

export type FeedbackCat = 'suggestion' | 'word_addition' | 'translation_fix';

const MAIL = 'mailto:bosctechedu@gmail.com?subject=' + encodeURIComponent('Santal आ़रसी: नया content / सुधार / हटाने का अनुरोध')
  + '&body=' + encodeURIComponent('Content / शब्द:\nअनुरोध (नया / सुधार / हटाएँ):\nसही जानकारी:\nआपका नाम (वैकल्पिक):\n');
const HIDE_KEY = 'sa_tk_hide_tk1';

/** SantalSabad जैसी सूचना पट्टी: बाएँ "सूचना NEW" बटन (popup), बीच में चलता संदेश, दाएँ रोकें और 7 दिन छिपाएँ */
export const NoticeTicker: React.FC<{ onOpenFeedback?: (cat?: FeedbackCat) => void }> = ({ onOpenFeedback }) => {
  const [hidden, setHidden] = useState(() => {
    try { return Date.now() - (+(localStorage.getItem(HIDE_KEY) || 0)) < 7 * 864e5; } catch { return false; }
  });
  const [stopped, setStopped] = useState(false);
  const [pop, setPop] = useState<{ top: number; left: number } | null>(null);
  const vpRef = useRef<HTMLSpanElement>(null);
  const ttRef = useRef<HTMLSpanElement>(null);
  const labRef = useRef<HTMLButtonElement>(null);
  const hold = useRef(false);
  const stopRef = useRef(false);
  stopRef.current = stopped;

  useEffect(() => {
    if (hidden) return;
    let x = 0, started = false, last = 0, raf = 0;
    const step = (t: number) => {
      const dt = last ? Math.min(t - last, 50) : 16; last = t;
      const vp = vpRef.current, tt = ttRef.current;
      if (vp && tt && !hold.current && !stopRef.current) {
        const W = vp.clientWidth, T = tt.offsetWidth;
        if (!started) { x = W; started = true; }
        x -= dt * 0.06; if (x < -T) x = W;
        tt.style.transform = `translateX(${x}px)`;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hidden]);

  useEffect(() => {
    if (!pop) return;
    const close = () => setPop(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('click', close); document.addEventListener('keydown', key);
    window.addEventListener('scroll', close, { passive: true });
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', key); window.removeEventListener('scroll', close); };
  }, [pop]);

  if (hidden) return null;

  const fb = (cat?: FeedbackCat) => { setPop(null); onOpenFeedback?.(cat); };
  const openPop = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pop) { setPop(null); return; }
    const r = labRef.current!.getBoundingClientRect();
    setPop({ top: r.bottom + 8, left: Math.max(12, Math.min(r.left, window.innerWidth - 352)) });
  };
  const hide = () => { try { localStorage.setItem(HIDE_KEY, String(Date.now())); } catch { /* ignore */ } setPop(null); setHidden(true); };

  return (
    <>
      <div
        className="sa-topticker"
        role="note"
        onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)}
        onFocus={() => (hold.current = true)} onBlur={() => (hold.current = false)}
      >
        <button ref={labRef} type="button" className="tklab" title="सूचना: अनुरोध कैसे भेजें" aria-haspopup="dialog" aria-expanded={!!pop} onClick={openPop}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="3.5" width="19" height="14" rx="3.2" fill="#1f5fae"/><path d="M7.5 17.5v3.3l4-3.3" fill="#1f5fae"/><path d="M7 8.2h10M7 12h6.5" stroke="#fff" strokeWidth="1.9" strokeLinecap="round"/><circle cx="19.6" cy="4.6" r="3" fill="#d6262f" stroke="#fff" strokeWidth="1.2"/></svg>
          <span>सूचना</span><i>NEW</i>
        </button>
        <span className="tkvp" ref={vpRef}>
          <span className="tt" ref={ttRef}>
            🌿 <b>Santal आ़रसी आपका अपना है।</b> 🆕 कोई नया शब्द, जानकारी या content जुड़वाना है? ✏️ Santal आ़रसी के किसी भी content में गलती दिखी? 🗑️ कुछ हटवाना है? हमें बताइए:{' '}
            <a href="#feedback" onClick={(e) => { e.preventDefault(); fb(); }}>✍ सुझाव / फ़ीडबैक भेजें</a> या <a href={MAIL}>✉ ईमेल करें</a> ॥ आपका एक सुझाव आने वाली पीढ़ियों के लिए संताली भाषा और संस्कृति सहेजता है। 🙏
          </span>
        </span>
        <button type="button" className="tkb" title={stopped ? 'चलाएँ' : 'रोकें'} aria-label={stopped ? 'ticker चलाएँ' : 'ticker रोकें'} onClick={() => setStopped((s) => !s)}>
          {stopped
            ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg>
            : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>}
        </button>
        <button type="button" className="tkb" title="7 दिन के लिए छिपाएँ" aria-label="सूचना छिपाएँ" onClick={hide}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      {pop && (
        <div className="sa-tkpop" role="dialog" aria-label="सूचना" style={{ top: pop.top, left: pop.left }} onClick={(e) => e.stopPropagation()}>
          <h4>📢 Santal आ़रसी में योगदान दीजिए</h4>
          <p>Santal आ़रसी को समुदाय मिलकर बेहतर बनाता है। अपना अनुरोध चुनिए, फ़ॉर्म अपने-आप उसी श्रेणी के साथ खुलेगा।</p>
          <button className="tko" onClick={() => fb('word_addition')}><em>🆕</em><span>नया शब्द / content जोड़ें<small>शब्द, जानकारी और हो सके तो एक उदाहरण</small></span></button>
          <button className="tko" onClick={() => fb('translation_fix')}><em>✏️</em><span>सुधार का अनुरोध<small>गलत अर्थ, स्पेलिंग, उच्चारण या जानकारी</small></span></button>
          <button className="tko" onClick={() => fb('suggestion')}><em>🗑️</em><span>हटाने का अनुरोध<small>दोहराया गया या गलत content, कारण के साथ</small></span></button>
          <div className="tkm">ईमेल से भेजना हो तो: <a href={MAIL}>bosctechedu@gmail.com</a><br />हर अनुरोध BOSC टीम जाँचने के बाद ही बदलाव करती है।</div>
        </div>
      )}
    </>
  );
};

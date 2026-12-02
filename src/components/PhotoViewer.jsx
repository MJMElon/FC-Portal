import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A photo pops out over the page instead of opening a whole new tab, with a
 * left and a right to step through the others on the same record. Arrow
 * keys and a swipe do the same; Esc, the cross or a tap outside closes it.
 */
export default function PhotoViewer({ urls, start = 0, onClose }) {
  const [i, setI] = useState(start);
  const n = urls.length;
  const go = (d) => setI((x) => (x + d + n) % n);
  const touchX = useRef(null);

  useEffect(() => {
    // Captured and stopped, so Esc closes the photo and not the History
    // window underneath it.
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'ArrowLeft') { e.stopPropagation(); go(-1); }
      else if (e.key === 'ArrowRight') { e.stopPropagation(); go(1); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const btn = 'absolute top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/90 text-slate-800 '
            + 'text-2xl font-black flex items-center justify-center shadow-lg';
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-slate-900/85 flex items-center justify-center"
         onClick={onClose}
         onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
         onTouchEnd={(e) => {
           if (touchX.current == null) return;
           const dx = e.changedTouches[0].clientX - touchX.current;
           touchX.current = null;
           if (Math.abs(dx) > 40) go(dx > 0 ? -1 : 1);
         }}>
      <img src={urls[i]} alt="" onClick={(e) => e.stopPropagation()}
           className="max-w-[92vw] max-h-[82vh] object-contain rounded-xl shadow-2xl" />
      {n > 1 && (
        <>
          <button type="button" aria-label="Previous" className={btn + ' left-3'}
                  onClick={(e) => { e.stopPropagation(); go(-1); }}>‹</button>
          <button type="button" aria-label="Next" className={btn + ' right-3'}
                  onClick={(e) => { e.stopPropagation(); go(1); }}>›</button>
        </>
      )}
      <button type="button" aria-label="Close"
              className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/90 text-slate-800 text-xl font-black flex items-center justify-center"
              onClick={(e) => { e.stopPropagation(); onClose(); }}>×</button>
      {n > 1 && (
        <span className="absolute bottom-5 left-1/2 -translate-x-1/2 text-white text-sm font-bold">
          {i + 1} / {n}
        </span>
      )}
    </div>,
    document.body,
  );
}

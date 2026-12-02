/* CfMultiSelect — CfSelect's look, ticking more than one. `value` is an
   array; empty means everything. The menu stays open while ticking, and the
   first row (allLabel) clears the ticks. */
import { useState, useRef, useEffect } from 'react';

export default function CfMultiSelect({ value = [], onChange, options = [], allLabel, nLabel }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const set = new Set(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const toggle = (v) => {
    const next = set.has(v) ? value.filter((x) => x !== v) : [...value, v];
    onChange(next);
  };
  const label = !value.length ? allLabel
    : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? value[0])
    : (nLabel ? nLabel(value.length) : `${value.length}`);

  return (
    <div className="cf-wrap" ref={wrapRef}>
      <button type="button" className={'cf-btn' + (open ? ' open' : '')} onClick={() => setOpen((o) => !o)}>
        <span className="cf-btn-label">{label}</span>
        <svg className="cf-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 7l5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div className="cf-menu">
          <button type="button" className={'cf-opt' + (!value.length ? ' active' : '')}
                  onClick={() => onChange([])}>{allLabel}</button>
          {options.map((o) => (
            <button type="button" key={o.value}
                    className={'cf-opt' + (set.has(o.value) ? ' active' : '')}
                    onClick={() => toggle(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

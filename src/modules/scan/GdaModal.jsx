import { useEffect, useRef, useState } from 'react';
import { useLang } from '../../context/LanguageContext.jsx';
import SignaturePad from '../do/SignaturePad.jsx';
import Icon from '../../components/Icon.jsx';
import { compressImage } from '../../lib/gemini.js';
import { numText } from '../../lib/numberText.js';
import { loadGdaDO, gdaLines, signGDA } from './gda.js';

/* Signing a Goods Delivery Acknowledgment off the scan screen. The seals
   are this phone own seals not yet on a DO, exactly as for a DO, and there
   have to be as many as the GDA quantity. Then a car plate photo and the
   customer signature, both compulsory, and gda_sign. Nothing else happens:
   no stock, no report, no loading gang, no payroll. */
export default function GdaModal({ gda, customer, sealCodes, sealRanges, staff, onDone, onClose }) {
  const { t } = useLang();
  const [doRec, setDoRec] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [signed, setSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const sigRef = useRef(null);
  const photoRef = useRef(null);

  useEffect(() => {
    let live = true;
    loadGdaDO(gda.do_number).then((d) => { if (live) setDoRec(d); }, () => {});
    return () => { live = false; };
  }, [gda.do_number]);

  const need = Number(gda.total_qty) || 0;
  const have = sealCodes.length;
  const lines = gdaLines(gda, doRec);
  const missing = [];
  if (have !== need) missing.push(t('gda.sealsShort', { q: numText(need), n: numText(have) }));
  if (!photo) missing.push(t('gda.missingPhoto'));
  if (!signed) missing.push(t('gda.missingSig'));

  function onPhoto(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = async (ev) => setPhoto(await compressImage(ev.target.result));
    r.readAsDataURL(f);
    e.target.value = '';
  }

  async function save() {
    if (busy || missing.length) return;
    if (!navigator.onLine) { setErr(t('gda.needLine')); return; }
    setBusy(true);
    setErr('');
    try {
      const sig = sigRef.current?.toDataURL();
      const row = await signGDA({ gda, sealRanges, photoBase64: photo, sigDataUrl: sig, staff });
      onDone(row || gda, sealCodes);
    } catch (e) {
      setErr((e && e.message) || String(e));
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay open" data-gda-modal>
      <div className="bg-white rounded-3xl p-6 w-full max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto text-slate-800">
        <div className="flex justify-between items-start gap-3 mb-3">
          <div>
            <div className="text-[10px] font-black text-teal-700 uppercase tracking-widest">{t('gda.title')}</div>
            <div className="font-black text-lg">{gda.gda_number}</div>
            <div className="text-xs font-bold text-slate-500">{customer} · {t('gda.fromDO', { do: gda.do_number })}</div>
          </div>
          <button onClick={onClose} disabled={busy} className="text-[10px] font-black text-slate-500 uppercase tracking-widest bg-slate-50 px-3 py-2 rounded-full border border-slate-200">{t('common.cancel')}</button>
        </div>

        <div className="rounded-2xl border border-slate-200 overflow-hidden mb-3">
          <table className="w-full text-xs">
            <tbody>
              {lines.map((l) => (
                <tr key={l.line} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2 font-bold">{l.plot || '—'}</td>
                  <td className="px-3 py-2 text-slate-500">{l.breed || ''}{l.batch ? ' · ' + l.batch : ''}</td>
                  <td className="px-3 py-2 text-right font-black">{numText(l.qty)}</td>
                </tr>
              ))}
              <tr className="bg-teal-50"><td className="px-3 py-2 font-black" colSpan={2}>TOTAL</td><td className="px-3 py-2 text-right font-black text-teal-800">{numText(need)}</td></tr>
            </tbody>
          </table>
        </div>
        {gda.remark && <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 mb-2">{gda.remark}</div>}
        <div className="text-[10px] font-bold text-slate-400 mb-3">{t('gda.recordOnly')}</div>

        <div className={`text-xs font-black rounded-xl px-3 py-2 mb-4 ${have === need ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`} data-gda-seals>
          {t('gda.seals', { n: numText(have), q: numText(need) })}
        </div>

        <div className="border-t border-slate-100 pt-3 mb-3">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5"><Icon name="camera" className="w-3.5 h-3.5" /> {t('gda.photo')}</div>
          <input ref={photoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
          {photo ? (
            <button onClick={() => photoRef.current?.click()} className="w-full rounded-2xl overflow-hidden border-2 border-emerald-200 bg-slate-50">
              <img src={photo} alt="car plate" className="w-full object-contain" style={{ maxHeight: 180 }} />
            </button>
          ) : (
            <button onClick={() => photoRef.current?.click()} className="w-full py-4 rounded-2xl border-2 border-dashed border-teal-300 bg-teal-50 text-teal-700 font-black text-xs uppercase tracking-widest">
              <Icon name="camera" className="w-3.5 h-3.5 inline-block align-[-3px]" /> {t('gda.photo')}
            </button>
          )}
        </div>

        <div className="border-t border-slate-100 pt-3 mb-3">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5"><Icon name="pen" className="w-3.5 h-3.5" /> {t('gda.sign')}</div>
          <SignaturePad ref={sigRef} height={150} onSigned={setSigned} />
        </div>

        {missing.length > 0 && (
          <ul data-gda-missing className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-6 py-2 mb-3 list-disc">
            {missing.map((m, i) => <li key={i}>{m}</li>)}
          </ul>
        )}
        {err && <div className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 mb-3">{err}</div>}
        <button
          onClick={save}
          disabled={busy || missing.length > 0}
          className="w-full bg-teal-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-widest rounded-xl py-3.5"
        >
          {busy ? t('gda.saving') : t('gda.save')}
        </button>
      </div>
    </div>
  );
}

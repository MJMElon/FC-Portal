import { useEffect, useMemo, useState } from 'react';
import CfSelect from '../../components/CfSelect.jsx';
import CfMultiSelect from '../../components/CfMultiSelect.jsx';
import { useLang } from '../../context/LanguageContext.jsx';
import { WORK_TYPES, workTypeLabel } from './data.js';
import { monthLabelOf, monthRank } from './schedule.js';
import RecordCard from './RecordCard.jsx';
import Icon from '../../components/Icon.jsx';
import { plotKey } from './plotBatches.js';

/**
 * Everything that has been recorded, with the two questions actually asked of
 * it: which month, and which job.
 *
 * The list used to sit at the bottom of the dashboard and grew without end —
 * five hundred records under a week that needed two decisions. It is a
 * reference, not part of the day's work, so it opens when it is wanted and
 * takes the whole screen when it does.
 */
export default function HistoryDialog({
  records, today, mayVerify, mayEdit, mayDelete, onVerify, onEdit, onDelete, onClose,
  workerNames = null,
  loadTrack,
}) {
  const { t, lang } = useLang();
  const [month, setMonth] = useState([]);       // [] = every month
  const [work, setWork] = useState([]);         // [] = every job
  const [order, setOrder] = useState('new');    // 'new' = newest date first, 'old' = oldest first
  const [plot, setPlot] = useState([]);         // [] = every plot, else plotKeys

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The months that actually have records, newest first. Offering a month
  // with nothing in it is offering a filter that empties the list.
  const months = useMemo(() => {
    const seen = new Set();
    (records || []).forEach((r) => {
      const m = monthLabelOf(r.work_date);
      if (m) seen.add(m);
    });
    return [...seen].sort((a, b) => monthRank(b) - monthRank(a));
  }, [records]);

  // The plots that actually have records, in plot order (B2 before B10).
  // Matched on plotKey, so "B 9" and "B9" are one plot.
  const plots = useMemo(() => {
    const seen = new Map();
    (records || []).forEach((r) => {
      const k = plotKey(r.plot_name);
      if (k && !seen.has(k)) seen.set(k, String(r.plot_name).trim());
    });
    return [...seen.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }))
      .map(([k, label]) => ({ k, label }));
  }, [records]);

  const shown = useMemo(
    () => (records || []).filter(
      (r) => (!month.length || month.includes(monthLabelOf(r.work_date)))
          && (!work.length || work.includes(r.work_type))
          && (!plot.length || plot.includes(plotKey(r.plot_name)))
    ).sort((a, b) => {
      const da = String(a.work_date || ''), db = String(b.work_date || '');
      const c = da < db ? -1 : da > db ? 1 : (Number(a.id) || 0) - (Number(b.id) || 0);
      return order === 'old' ? c : -c;
    }),
    [records, month, work, plot, order]
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-slate-100 w-full sm:max-w-[720px] rounded-t-3xl sm:rounded-3xl
                      shadow-2xl h-[92vh] sm:h-[85vh] flex flex-col overflow-hidden">
        <div className="shrink-0 bg-white border-b border-slate-200 px-5 pt-4 pb-3">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-black text-slate-800 text-[15px] uppercase tracking-wide flex items-center gap-1.5">
              <Icon name="folder" className="w-3.5 h-3.5" /> {t('mt.history')}
            </h3>
            <button onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-slate-100 text-slate-500 flex items-center justify-center"><Icon name="close" className="w-4 h-4" /></button>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="w-[150px]">
              <CfMultiSelect value={month} onChange={setMonth} allLabel={t('mt.allMonths')}
                             nLabel={(n) => t('mt.nSelected', { n })}
                             options={months.map((m) => ({ value: m, label: m }))} />
            </div>
            <div className="w-[170px]">
              <CfMultiSelect value={work} onChange={setWork} allLabel={t('mt.allWork')}
                             nLabel={(n) => t('mt.nSelected', { n })}
                             options={WORK_TYPES.map((w) => ({ value: w.key, label: workTypeLabel(w, lang) }))} />
            </div>
            <div className="w-[120px]">
              <CfMultiSelect value={plot} onChange={setPlot} allLabel={t('mt.allPlots')}
                             nLabel={(n) => t('mt.nSelected', { n })}
                             options={plots.map((p) => ({ value: p.k, label: p.label }))} />
            </div>
            <div className="w-[150px]">
              <CfSelect value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="new">{t('mt.newestFirst')}</option>
                <option value="old">{t('mt.oldestFirst')}</option>
              </CfSelect>
            </div>
            <span className="ml-auto self-center text-[11px] font-black text-slate-400 uppercase tracking-widest">
              {t('mt.nRecords', { n: shown.length })}
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-2.5">
          {shown.length ? (
            shown.map((r) => (
              <RecordCard key={r.id} record={r} today={today}
                          workerNames={workerNames}
                          mayVerify={mayVerify} mayEdit={mayEdit} mayDelete={mayDelete}
                          onVerify={onVerify} onEdit={onEdit} onDelete={onDelete}
                          loadTrack={loadTrack} />
            ))
          ) : (
            <div className="text-center text-slate-400 text-sm font-bold py-16">
              {t('mt.noRecords')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../../context/LanguageContext.jsx';
import GpsTrack from './GpsTrack.jsx';
import { workTypeLabel } from './helpers.js';
import PhotoSlots, { MAX_PHOTOS, MIN_PHOTOS, needsPhotos } from './PhotoSlots.jsx';
import WhoDidIt, { needsWhoDidIt } from './WhoDidIt.jsx';
import { batchesIn } from './plotBatches.js';
import WorkIcon from './WorkIcons.jsx';
import Icon from '../../components/Icon.jsx';
import { numText } from '../../lib/numberText.js';

/* A job is a plot AND what is being put on it: P & D is two sprays on the
   same plot on the same day, and each is recorded on its own. */
const taskKey = (x) => `${x ? x.plot : ''}|${(x && x.chemical) || ''}`;

/* "Antracol 50gm + Bond 15mL" → "Antracol". Just enough to tell one spray
   from the other on a chip the size of a thumb. */
const shortChemical = (c) => String(c || '').split(/\s*\+\s*/)[0].replace(/\s+[\d.].*$/, '');


/**
 * Recording one job from the schedule.
 *
 * The plots the office asked for are listed at the top — tap one and the form
 * below fills itself in. Date, work, chemical and plot all come from the
 * schedule and cannot be typed over: the Field Conductor is confirming the job
 * was done, not deciding what it was. The only two things they enter are which
 * batches were in the plot and a remark.
 */
export default function WorkSheet({
  workType, week, weekDates, month, tasks, batchMap, isDone, isAdmin,
  today, saving, onSave, onClose, allowPhotos = true, workers = null,
  /* Which parts of this form the office has left switched on for the person
     holding the phone. All on unless somebody said otherwise; GPS off unless
     somebody asked for it. See modules/maintenance/functions.js. */
  showBatches = true, showGps = false, showRemark = true,
  /* ── A ROW THE OFFICE DID NOT PLAN ───────────────────────────────────────
     The office: *"如果worker那边没有的schedule 我想要FC可以帮忙加 加了以后工
     人才开始做就有track record了"*. Handed in only where the conductor may
     schedule, and absent on the Worker Portal, which reads this plan rather
     than writing it.

     `addPlots` is the plots he may choose from — every plot of the nursery
     this sheet is about, less the ones already on it. `addChemicals` is the
     chemicals the OFFICE named on their schedule, as
     `{ chemical, week, own }` and in the order they are to be offered; see
     `chemicalsForAdd` in extraTasks.js for the walk over the rounds. */
  addPlots = null, addChemicals = null, onAddPlot = null, onRemovePlot = null,
}) {
  const { t, lang } = useLang();
  const [plot, setPlot] = useState(null);      // the task being recorded
  /* The add panel. Closed until somebody presses the button, and it is a
     PANEL rather than a prompt: a prompt is dismissed out of habit, and a
     cancel that looks like a save is the one shape this screen must not
     have. Same rule the keyed seal and the not-done job already follow. */
  const [adding, setAdding] = useState(false);
  const [addPlot, setAddPlot] = useState('');
  const [addChem, setAddChem] = useState('');
  /* The chemicals on offer, as objects. A plain string is still read, so a
     caller from before the rounds walk existed behaves exactly as it did. */
  const chemOpts = (addChemicals || [])
    .map((c) => (typeof c === 'string' ? { chemical: c, own: true } : c))
    .filter((c) => c && c.chemical);
  const chemLabel = (c) => (!c ? ''
    : (c.own ? c.chemical : `${c.chemical} · ${t('mt.addPlotChemRound', { n: c.week })}`));
  /* ONE ANSWER NEEDS NO PICKING, AND IT STILL HAS TO BE STORED. The panel
     showed a lone chemical as text and then sent null, so the commonest case
     of all — one chemical named for the round — wrote a row with the office's
     own spelling missing from it, which is the one field that tells two P & D
     sprays of a plot apart. A pick that is no longer on offer (the sheet
     moved under it) counts as no pick rather than as itself. */
  const chemPick = chemOpts.length === 1
    ? chemOpts[0].chemical
    : (chemOpts.some((c) => c.chemical === addChem) ? addChem : '');
  const [batches, setBatches] = useState([]);
  const [remark, setRemark] = useState('');
  // One entry per slot, null where the slot is still empty — so a photo keeps
  // the numbered place it was taken in rather than shuffling up when an
  // earlier one is cleared.
  const [photos, setPhotos] = useState(() => Array(MAX_PHOTOS).fill(null));
  // Whose work this was, when the conductor is keying it for somebody else.
  const [workedBy, setWorkedBy] = useState([]);
  // Where the phone was when the job was written down. Null until the stamp
  // is taken, and null is a perfectly good answer — it never blocks a save.
  const [gps, setGps] = useState(null);


  /* Work already recorded is not re-recordable: a second save would be a
     second record of the same job, and correcting one is the office's to do.
     An admin may still open a done plot, because somebody has to be able to
     put a mistake right. */
  const canOpen = (task) => isAdmin || !isDone(task);

  // Open on the first plot still to do; for an admin, the first one either way.
  useEffect(() => {
    const next = tasks.find((x) => !isDone(x)) || (isAdmin ? tasks[0] : null);
    setPlot(next);
    setBatches([]);
    setRemark('');
    setPhotos(Array(MAX_PHOTOS).fill(null));
    setWorkedBy([]);
    setGps(null);
    setAdding(false);
  }, [workType.key, week]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Opened on the office's own answer where there is exactly one, so the
     ordinary case is one press. A list of two — the pest spray and the
     disease spray — is a question only he can answer, so nothing is chosen
     for him. */
  useEffect(() => {
    const list = addChemicals || [];
    setAddChem(list.length === 1 ? list[0] : '');
    setAddPlot('');
  }, [adding, workType.key, week]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Plots the schedule asks for twice this week — the pest spray and the
  // disease spray. Only those chips need the chemical spelt out under them.
  const twiceOver = useMemo(() => {
    const seen = new Set(), twice = new Set();
    tasks.forEach((x) => { if (seen.has(x.plot)) twice.add(x.plot); else seen.add(x.plot); });
    return twice;
  }, [tasks]);

  const taken = photos.filter(Boolean);

  /* ONE number for the floor, handed to the control AND to the gate, so the
     screen and the button cannot disagree. Nought wherever photos are not
     being asked for: a conductor with the switch off has no slots, and a
     task already done opens with empty slots over a record that already
     carries its three, where a save APPENDS rather than replacing. */
  const photoMin = allowPhotos && plot && !isDone(plot) ? MIN_PHOTOS : 0;

  const plotBatches = useMemo(
    () => (plot ? batchesIn(batchMap, plot.plot) : []),
    [batchMap, plot]
  );

  function pick(task) {
    setPlot(task);
    setBatches([]);
    setRemark('');
    setPhotos(Array(MAX_PHOTOS).fill(null));
    setWorkedBy([]);
    setGps(null);
  }

  // The seedlings worked on ARE the batches ticked, so the quantity is their
  // sum rather than a second figure that could disagree with the first.
  const qty = useMemo(
    () => plotBatches.filter((b) => batches.includes(b.batch))
                     .reduce((sum, b) => sum + Number(b.qty || 0), 0),
    [plotBatches, batches]
  );

  const toggleBatch = (name) =>
    setBatches((b) => (b.includes(name) ? b.filter((x) => x !== name) : [...b, name]));

  const field = 'w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-[14px] font-bold text-slate-700';
  const label = 'block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
         onClick={onClose}>
      <div className="relative bg-white w-full sm:max-w-lg sm:rounded-3xl rounded-t-3xl max-h-[92vh] overflow-y-auto shadow-2xl"
           onClick={(e) => e.stopPropagation()}>

        {/* What and when */}
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-slate-100 flex items-center justify-center shrink-0">
            <WorkIcon workKey={workType.key} className="w-7 h-7 text-slate-700" />
          </span>
          <div className="flex-1 min-w-0">
            <h3 className="text-[15px] font-black text-slate-800 leading-tight">
              {workTypeLabel(workType, lang)}
            </h3>
            <div className="text-[11px] font-bold text-slate-400">
              {t('mt.weekN', { n: week })} · {weekDates} · {month}
            </div>
          </div>
          <button onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 font-black shrink-0 flex items-center justify-center"><Icon name="close" className="w-4 h-4" /></button>
        </div>

        {/* The plots the schedule asks for */}
        <div className="px-5 pt-4">
          <div className={label}>{t('mt.plotsToDo', { n: numText(tasks.length) })}</div>
          {tasks.length === 0 && !onAddPlot ? (
            <div className="text-[13px] font-bold text-slate-400 py-2">{t('mt.nothingDue')}</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tasks.length === 0 && (
                <span className="text-[13px] font-bold text-slate-400 py-2 w-full">{t('mt.nothingDue')}</span>
              )}
              {tasks.map((x, i) => {
                const done = isDone(x);
                const on = plot && taskKey(plot) === taskKey(x);
                const locked = done && !isAdmin;
                /* An added row's cross is a SIBLING of the chip and never a
                   child: a button inside a button is not a thing a browser
                   will draw, and inside the anchor every press would both
                   remove the row and open it. Same rule the rejected signup
                   and the audit board's × follow. */
                const mine = x.extraId != null;
                const chip = (
                  <button
                    disabled={locked}
                    title={locked ? t('mt.alreadyRecorded')
                           : mine ? (x.addedBy ? t('mt.addedBy', { who: x.addedBy }) : t('mt.addedByMe'))
                           : undefined}
                    onClick={() => canOpen(x) && pick(x)}
                    className={`px-3 py-2 rounded-xl text-[13px] font-black border-2 transition-colors text-left ${
                      mine ? 'pr-6' : ''} ${
                      on ? 'bg-emerald-600 text-white border-emerald-700'
                         : locked ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-default'
                         : done ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                         : mine ? 'bg-white text-slate-700 border-dashed border-slate-300'
                                : 'bg-white text-slate-700 border-slate-200'}`}>
                    {done ? <Icon name="check" className="w-3 h-3 inline-block mr-0.5" /> : ''}{x.plot}
                    {twiceOver.has(x.plot) && x.chemical && (
                      <span className={`block text-[9px] font-bold leading-tight ${
                        on ? 'text-emerald-100' : 'text-slate-400'}`}>
                        {shortChemical(x.chemical)}
                      </span>
                    )}
                  </button>
                );
                if (!mine || !onRemovePlot) return <span key={taskKey(x) + i}>{chip}</span>;
                return (
                  <span key={taskKey(x) + i} className="relative inline-flex">
                    {chip}
                    <button type="button"
                      title={t('mt.removePlot', { plot: x.plot })}
                      aria-label={t('mt.removePlot', { plot: x.plot })}
                      onClick={() => {
                        /* The row is a RECORD and not a delete, so this is
                           reversible and needs no second screen to undo —
                           but it is still work leaving somebody's list, so
                           it is asked for. */
                        if (window.confirm(t('mt.removePlot', { plot: x.plot }))) onRemovePlot(x);
                      }}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-200 text-slate-600
                                 text-[11px] font-black leading-none flex items-center justify-center">×</button>
                  </span>
                );
              })}
              {onAddPlot && !adding && (
                <button type="button" onClick={() => setAdding(true)}
                  className="px-3 py-2 rounded-xl text-[13px] font-black border-2 border-dashed
                             border-teal-300 text-teal-700 bg-teal-50">
                  {t('mt.addPlot')}
                </button>
              )}
            </div>
          )}

          {/* ── The add panel ──────────────────────────────────────────────
              For the whole nursery, like every other row of the plan: the
              office answered that themselves — *"整个 nursery(跟现在一样)"*
              — so it is a job, a plot and a week and nothing else. It is not
              assigned to a person. */}
          {onAddPlot && adding && (
            <div className="mt-3 rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-black text-teal-800">{t('mt.addPlotTitle')}</div>
                  <div className="text-[10px] font-bold text-teal-700/80 leading-snug">{t('mt.addPlotHint')}</div>
                </div>
                <button type="button" onClick={() => setAdding(false)}
                  className="w-7 h-7 rounded-lg bg-white/70 text-slate-500 font-black shrink-0
                             flex items-center justify-center"><Icon name="close" className="w-3.5 h-3.5" /></button>
              </div>

              {(addPlots || []).length === 0 ? (
                <div className="text-[12px] font-bold text-slate-500">{t('mt.addPlotNone')}</div>
              ) : (
                <>
                  <div>
                    <span className={label}>{t('mt.addPlotPick')}</span>
                    <select value={addPlot} onChange={(e) => setAddPlot(e.target.value)}
                      className="w-full rounded-xl border-2 border-slate-200 bg-white px-3 py-2.5 text-[14px] font-bold text-slate-800">
                      <option value="">—</option>
                      {(addPlots || []).map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>

                  {/* The office's own chemical, off their schedule. Never
                      typed: a chemical keyed by hand is a second spelling of
                      one the office already named, and the two would not
                      pair when the record reaches the office. Where they
                      named none, the row carries none — which is honest, and
                      is what a weeding row has always looked like.

                      AN OPTION FROM ANOTHER ROUND SAYS SO. They can now come
                      from more than one — this round first, then the ones
                      coming up, which is what the office asked for — so an
                      option that is not this week's wears its round. The
                      chemical STORED is the bare one either way: the round is
                      the row's own week_no, and a label inside the string
                      would be a spelling the office never wrote. */}
                  <div>
                    <span className={label}>{t('mt.addPlotChem')}</span>
                    {chemOpts.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[12px] font-bold text-slate-400">
                        {t('mt.addPlotChemNone')}
                      </div>
                    ) : chemOpts.length === 1 ? (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-bold text-slate-700">
                        {chemLabel(chemOpts[0])}
                      </div>
                    ) : (
                      <select value={addChem} onChange={(e) => setAddChem(e.target.value)}
                        className="w-full rounded-xl border-2 border-slate-200 bg-white px-3 py-2.5 text-[14px] font-bold text-slate-800">
                        <option value="">—</option>
                        {chemOpts.map((c) => (
                          <option key={c.chemical} value={c.chemical}>{chemLabel(c)}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  <button type="button"
                    disabled={saving || !addPlot || (chemOpts.length > 1 && !chemPick)}
                    onClick={() => onAddPlot({ plot: addPlot, chemical: chemPick || null })}
                    className="w-full rounded-2xl bg-teal-600 disabled:bg-slate-300 text-white font-black
                               uppercase tracking-widest text-[12px] py-3">
                    {saving ? t('common.saving') : t('mt.addPlotGo')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {!plot && tasks.length > 0 && (
          <div className="px-5 py-6 text-center">
            <div className="text-[14px] font-black text-emerald-700">{t('mt.allRecorded')}</div>
            <div className="text-[12px] font-bold text-slate-400 mt-1">{t('mt.allRecordedHint')}</div>
          </div>
        )}

        {plot && (
          <div className="px-5 py-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className={label}>{t('mt.date')}</span>
                {/* Today, as the form is filled in. Not editable: a record is
                    what happened today, not a date someone can move. */}
                <div className={field}>{today}</div>
              </div>
              <div>
                <span className={label}>{t('mt.plot')}</span>
                <div className={field}>{plot.plot}</div>
              </div>
            </div>
            <div>
              <span className={label}>{t('mt.work')}</span>
              <div className={field}>{workTypeLabel(workType, lang)}</div>
            </div>
            <div>
              <span className={label}>{t('mt.chemical')}</span>
              <div className={field}>{plot.chemical || t('mt.noChemical')}</div>
            </div>

            {/* The only real choice on this form */}
            {showBatches && (
            <div>
              <span className={label}>{t('mt.batchesInPlot')}</span>
              {plotBatches.length === 0 ? (
                <div className="text-[12px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                  {t('mt.noBatches', { plot: plot.plot })}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {plotBatches.map((b) => (
                    <label key={b.batch}
                      className={`flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 cursor-pointer ${
                        batches.includes(b.batch) ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
                      <input type="checkbox" className="w-5 h-5 accent-emerald-600 shrink-0"
                        checked={batches.includes(b.batch)}
                        onChange={() => toggleBatch(b.batch)} />
                      <span className="font-black text-slate-800 text-[14px] flex-1 min-w-0">{b.batch}</span>
                      {/* A negative balance is the office's own figure — the
                          movement report shows it too. Marked so it reads as
                          a number to query, not as stock standing there. */}
                      <span className={`text-[12px] font-bold shrink-0 tabular-nums ${
                        b.qty < 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                        {numText(b.qty)}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* Proof the work was done. Same numbered slots as the plot audit,
                and every picture is shrunk before it leaves the phone. */}
            <div>
              {/* Only where they can actually be uploaded. A worker signed
                  in with a PIN is `anon`, and the documents bucket takes
                  uploads from `authenticated` only — a camera here would
                  fail every time it was pressed. */}
              {/* Only a Field Conductor is handed a roster: a worker
                  recording their own morning is the answer already. */}
              {workers && (
                <WhoDidIt workers={workers} value={workedBy} onChange={setWorkedBy} t={t} />
              )}

              {showGps && <GpsTrack value={gps} onChange={setGps} />}

              {allowPhotos && <>
                <span className={label}>{t('mt.photos', { n: MAX_PHOTOS })}</span>
                <PhotoSlots value={photos} onChange={setPhotos}
                            max={MAX_PHOTOS} min={photoMin} />
              </>}
            </div>

            {showRemark && (
            <div>
              <span className={label}>{t('mt.remark')}</span>
              <textarea rows={2} value={remark} onChange={(e) => setRemark(e.target.value)}
                placeholder={t('mt.remarkHint')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-[14px] font-semibold text-slate-800 outline-none focus:border-emerald-500" />
            </div>
            )}

            <button
              disabled={saving || needsWhoDidIt(workers, workedBy)
                        || needsPhotos(photoMin, photos)}
              onClick={() => { if (needsWhoDidIt(workers, workedBy)) return;
                if (needsPhotos(photoMin, photos)) return;
                onSave({ task: plot, batches, remark, photos: taken, qty, workedBy, gps }); }}
              className="w-full rounded-2xl bg-emerald-600 disabled:bg-slate-300 text-white font-black uppercase tracking-widest text-[13px] py-3.5">
              {saving ? t('common.saving') : isDone(plot) ? t('mt.saveCorrection') : t('mt.save')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

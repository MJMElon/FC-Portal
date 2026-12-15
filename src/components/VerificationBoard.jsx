import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LanguageContext.jsx';
import Icon from './Icon.jsx';
import { canDo, canMaintain } from '../lib/access.js';
import { customerOfDO, plotsOfDO } from '../modules/do/data.js';
import { useWorkerTick } from '../modules/do/useWorkerTick.js';
import WorkerTickModal from '../modules/do/WorkerTickModal.jsx';
import { canMaintCorrect } from '../modules/maintenance/functions.js';
import { todayStr } from '../modules/maintenance/data.js';
import { monthLabelOf } from '../modules/maintenance/schedule.js';
import { approveMaint, loadPendingDOs, loadPendingMaint, loadPendingNights, loadPendingTransplants, NIGHT_REJECT_SETUP, rejectMaint, verifyNight } from '../lib/verifyCount.js';
import { workTypeByKey, workTypeLabel } from '../modules/maintenance/helpers.js';
import { clock } from './verify/watchman.js';
import { clampIndex } from './verify/pending.js';

/* The sheet is most of its own screen and nearly nobody opens it on a given
   morning, so it is not in the bundle until somebody taps a plot -- the same
   lazy import the track map uses. */
const TransplantSheet = lazy(() => import('../modules/maintenance/TransplantSheet.jsx'));

/** One stepper arrow. Copied in shape from the maintenance week stepper so
    the two controls on this page behave identically: greyed at the ends
    rather than disappearing, because a control that changes shape as you
    move it is one people stop trusting. */
/* Tailwind scans the SOURCE for class names, so `border-${tone}-200` is a
   class that is never generated and a border that never appears. Written
   out instead -- the one place in this file where repetition is the
   correct answer. */
const TONE = {
  sky: {
    box:  'border-sky-200 bg-sky-50/40',
    head: 'bg-sky-50 border-sky-200',
    name: 'text-sky-800',
    n:    'text-sky-700',
    foot: 'border-sky-100',
    arrowOff: 'border-sky-100 text-sky-200 cursor-default',
    arrowOn:  'border-sky-300 text-sky-700 hover:bg-sky-100 cursor-pointer',
  },
  emerald: {
    box:  'border-emerald-200 bg-emerald-50/40',
    head: 'bg-emerald-50 border-emerald-200',
    name: 'text-emerald-800',
    n:    'text-emerald-700',
    foot: 'border-emerald-100',
    arrowOff: 'border-emerald-100 text-emerald-200 cursor-default',
    arrowOn:  'border-emerald-300 text-emerald-700 hover:bg-emerald-100 cursor-pointer',
  },
  amber: {
    box:  'border-amber-200 bg-amber-50/40',
    head: 'bg-amber-50 border-amber-200',
    name: 'text-amber-800',
    n:    'text-amber-700',
    foot: 'border-amber-100',
    arrowOff: 'border-amber-100 text-amber-200 cursor-default',
    arrowOn:  'border-amber-300 text-amber-700 hover:bg-amber-100 cursor-pointer',
  },
  indigo: {
    box:  'border-indigo-200 bg-indigo-50/40',
    head: 'bg-indigo-50 border-indigo-200',
    name: 'text-indigo-800',
    n:    'text-indigo-700',
    foot: 'border-indigo-100',
    arrowOff: 'border-indigo-100 text-indigo-200 cursor-default',
    arrowOn:  'border-indigo-300 text-indigo-700 hover:bg-indigo-100 cursor-pointer',
  },
};

/* One check-in time on a night card, the way the office report draws it:
   a tick, a cross, or the rain mark for a time the guard could not patrol.
   Written out per state for the same Tailwind reason as TONE. */
const CHIP = {
  ok:   'bg-emerald-50 text-emerald-700 border-emerald-200',
  no:   'bg-rose-50 text-rose-700 border-rose-200',
  rain: 'bg-amber-50 text-amber-700 border-amber-200',
  wait: 'bg-slate-50 text-slate-500 border-slate-200',
};

/* APPROVE OR REJECT. The tick approves at once and asks nothing. The cross
   opens a remark box, and the reject is sent only from there, with a remark
   written: a refusal with no reason is one nobody can act on. The box is not
   shown before the cross, so nobody reads it as something every answer
   needs. Refused in the write as well (verifyCount.js), since a missing box
   is a paint. */
/* The FC's answer to one card. `remarkOn` says which press asks WHY:
   'reject' (Work Maintenance: a record sent back has to say why) or
   'approve' (Night Watchman: only a night NOT completed reaches the FC, so
   approving it anyway is the decision that needs a reason, and a reject is
   just a reject). The other press answers at once. */
function Answer({ onOk, onNo, busy, err, t, remarkOn = 'reject' }) {
  const [asking, setAsking] = useState(null);
  const [remark, setRemark] = useState('');
  const [need, setNeed] = useState(false);
  const okAsks = remarkOn === 'approve';
  const send = () => {
    if (!remark.trim()) { setNeed(true); return; }
    setNeed(false);
    (asking === 'ok' ? onOk : onNo)(remark.trim());
  };
  if (asking) {
    const ok = asking === 'ok';
    return (
      <div className="mt-2" data-asking={asking} data-rejecting={ok ? undefined : ''}>
        <textarea
          autoFocus
          value={remark}
          onChange={(e) => { setRemark(e.target.value); if (e.target.value.trim()) setNeed(false); }}
          rows={2}
          placeholder={t(ok ? 'vrf.remarkApprove' : 'vrf.remark')}
          className={`w-full rounded-lg border px-2 py-1 text-[12px] resize-none ${need ? 'border-rose-400 bg-rose-50' : 'border-slate-200 bg-white'}`}
        />
        {need && <div className="text-[11px] font-bold text-rose-600">{t(ok ? 'vrf.remarkNeededApprove' : 'vrf.remarkNeeded')}</div>}
        <div className="mt-1 grid grid-cols-2 gap-1.5">
          <button type="button" disabled={busy} onClick={() => { setAsking(null); setRemark(''); setNeed(false); }}
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-black uppercase tracking-wider py-1.5 cursor-pointer">
            {t('vrf.cancel')}
          </button>
          <button type="button" disabled={busy} onClick={send}
            className={`rounded-lg ${ok ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'} disabled:opacity-60 text-white text-[11px] font-black uppercase tracking-wider py-1.5 cursor-pointer`}>
            {t(ok ? 'vrf.sendApprove' : 'vrf.sendReject')}
          </button>
        </div>
        {err && <div className="mt-1 text-[11px] font-bold text-rose-600">{err}</div>}
      </div>
    );
  }
  return (
    <div className="mt-2">
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" disabled={busy} onClick={() => (okAsks ? setAsking('ok') : onOk(''))} title={t('vrf.approve')} aria-label={t('vrf.approve')}
          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-1.5 grid place-items-center cursor-pointer">
          <Icon name="check" className="w-5 h-5" />
        </button>
        <button type="button" disabled={busy} onClick={() => (okAsks ? onNo('') : setAsking('no'))} title={t('vrf.reject')} aria-label={t('vrf.reject')}
          className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white py-1.5 grid place-items-center cursor-pointer">
          <Icon name="close" className="w-5 h-5" />
        </button>
      </div>
      {err && <div className="mt-1 text-[11px] font-bold text-rose-600">{err}</div>}
    </div>
  );
}

function Arrow({ dir, disabled, onClick, label, tone }) {
  const c = TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`grid place-items-center w-6 h-6 rounded-full border shrink-0 transition-colors ${
        disabled ? c.arrowOff : c.arrowOn
      }`}
    >
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor"
        strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dir === 'prev' ? <path d="m15 5-7 7 7 7" /> : <path d="m9 5 7 7-7 7" />}
      </svg>
    </button>
  );
}

/** One half of the board: a heading and arrows, and one card. The count that
    used to sit beside the title is gone — "how many are left" is answered by
    the stepper under the card (1 / 88), so the title was saying it twice. */
/* How many sections the board draws. Add one here when a section is
   added, and the last one stops spanning by itself: an odd count puts the
   last section across both columns, an even count makes equal boxes. */
export const SECTION_COUNT = 4;
export const lastSpan = (n) => (n % 2 === 1 ? 'col-span-2' : '');

function Half({ icon, title, tone, n, i, setI, children, emptyText, prevLabel, nextLabel }) {
  const c = TONE[tone];
  return (
    <div className={`rounded-xl border ${c.box} overflow-hidden flex flex-col`}>
      <div className={`flex items-center gap-1 px-2.5 py-1.5 border-b ${c.head}`}>
        <span className={`inline-flex items-center gap-1 font-black uppercase tracking-wider text-[11px] ${c.name} truncate min-w-0`}>
          {icon} {title}
        </span>
      </div>

      {n === 0 ? (
        <div className="px-2.5 py-4 text-center text-[12px] font-bold text-slate-400 uppercase tracking-wider">
          {emptyText}
        </div>
      ) : (
        <>
          <div className="flex-1 px-2.5 py-2 min-w-0">{children}</div>
          {/* The arrows sit UNDER the card rather than beside it: a 360px
              phone split in two leaves about 150px a column, and two
              arrows either side of that leave no room for the record they
              are stepping through. */}
          <div className={`flex items-center justify-between gap-1 px-2.5 py-1.5 border-t ${c.foot}`}>
            <Arrow dir="prev" tone={tone} disabled={i <= 0}
              onClick={() => setI((x) => Math.max(0, x - 1))} label={prevLabel} />
            <span className="text-[11px] font-black text-slate-400 tabular-nums">{i + 1} / {n}</span>
            <Arrow dir="next" tone={tone} disabled={i >= n - 1}
              onClick={() => setI((x) => Math.min(n - 1, x + 1))} label={nextLabel} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * PENDING VERIFICATION — the work that happened and nobody signed for.
 *
 * Two gaps, one shape. A delivery order whose loading gang was never ticked,
 * and a transplanted plot whose four jobs were never recorded. Both are work
 * that was really done, by people who are really owed for it, and in both
 * cases the only trace of the gap is a column nothing was looking at.
 *
 * It USED TO sit on the dashboard itself, last, and disappear when there was
 * nothing to verify — the right default for something that pushed itself in
 * front of you unasked. It is the floating dock's own window now, the same
 * one PALMS and Nelos already open from, so it is opened on purpose rather
 * than pushed — which is also why it no longer disappears when empty: a
 * window somebody chose to open and found blank is a bug, not a quiet
 * success, so it says "Nothing outstanding" instead of rendering nothing.
 * See VerifyWindow.jsx for the chrome and FloatingDock.jsx for the badge
 * that tells you whether to open it at all.
 *
 * The two reads (loadPendingDOs / loadPendingTransplants) are shared with
 * the dock's own badge count now, in lib/verifyCount.js — one copy, so the
 * number on the icon and the cards behind it cannot disagree.
 */
/* Who did the work, as the record names them. worked_by is stored as TEXT
   ("Awaludin, Rudi"), not an array, so asking Array.isArray read every crew
   as missing and the card fell back to reported_by, the conductor who keyed
   it (Amri over Awaludin, Dec 2026). Both shapes are read, so an older row
   or a phone that sent a list still names its crew. */
export function crewNames(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(',');
  return list.map((n) => String(n || '').trim()).filter(Boolean).join(', ');
}

export default function VerificationBoard({ onCount }) {
  const { permissions, staffName } = useAuth();
  const { t, lang } = useLang();

  const mayDo = canDo(permissions, 'view');
  const mayMaint = canMaintain(permissions, 'view');

  const [dos, setDos] = useState(null);
  const [plotMap, setPlotMap] = useState({});
  const [workers, setWorkers] = useState([]);
  const [tp, setTp] = useState(null);          // [{ plot, qty, batches, missing }]
  const [di, setDi] = useState(0);
  const [ti, setTi] = useState(0);
  const [mm, setMm] = useState(null);          // Mata Malam nights, see loadPendingNights
  const [mi, setMi] = useState(0);
  const [mmBusy, setMmBusy] = useState(false);
  const [mmErr, setMmErr] = useState('');
  const [mt, setMt] = useState(null);          // Work Maintenance records waiting, see loadPendingMaint
  const [mti, setMti] = useState(0);
  const [mtBusy, setMtBusy] = useState(false);
  const [mtErr, setMtErr] = useState('');
  const [sheetFor, setSheetFor] = useState(null);   // { nursery, plotNames }
  /* Bumped when the worker popup CLOSES, which re-reads the delivery
     orders. See the effect below for why it is not a callback. */
  const [doTick, setDoTick] = useState(0);

  const month = monthLabelOf(todayStr());

  const wt = useWorkerTick(workers);

  /* A DO ANSWERED HAS TO LEAVE THE LIST, and the only honest way to know
     whether it was answered is to ask again.

     openWorkerTick takes an `after` callback, but it is the wrong tool:
     closeWorkerTick runs it on BOTH routes, so a DO somebody skipped a
     second time would vanish exactly like one they filled in -- the card
     would be gone and the work still owed, which is the fault this whole
     board exists to stop.

     So the popup closing simply re-reads. One query, only on close, and it
     cannot be wrong in either direction: saved and it drops, skipped and it
     stays. */
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !wt.wtOpen) setDoTick((n) => n + 1);
    wasOpen.current = wt.wtOpen;
  }, [wt.wtOpen]);

  /* ── The delivery orders ─────────────────────────────────────────── */
  useEffect(() => {
    let live = true;
    loadPendingDOs(permissions).then(({ dos: rows, plotMap: map, workers: ws }) => {
      if (!live) return;
      setPlotMap(map);
      setWorkers(ws);
      setDos(rows);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mayDo, doTick]);

  /* ── The transplanted plots ──────────────────────────────────────── */
  useEffect(() => {
    let live = true;
    loadPendingTransplants(permissions).then((rows) => { if (live) setTp(rows); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mayMaint]);

  /* ── The Mata Malam nights ────────────────────────────────────────── */
  useEffect(() => {
    let live = true;
    loadPendingNights(permissions).then((rows) => { if (live) setMm(rows); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mayMaint]);

  /* ── Work Maintenance, the Verify Hub deck moved here ─────────────── */
  useEffect(() => {
    let live = true;
    loadPendingMaint(permissions).then((rows) => { if (live) setMt(rows); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mayMaint]);

  /* An answer takes the card off the list straight away -- the write either
     landed or said so -- and a failure keeps the card and says why. */
  async function onAnswerNight(n, answer, remark) {
    if (mmBusy) return;
    setMmBusy(true); setMmErr('');
    try {
      await verifyNight(n.loc, n.date, staffName, answer, remark);
      setMm((rows) => (rows || []).filter((r) => !(r.loc === n.loc && r.date === n.date)));
    } catch (e) {
      setMmErr(t(e && e.message === NIGHT_REJECT_SETUP ? 'vrf.rejectSetup' : 'vrf.mmFailed'));
    } finally {
      setMmBusy(false);
    }
  }
  async function onAnswerMaint(r, answer, remark) {
    if (mtBusy) return;
    setMtBusy(true); setMtErr('');
    try {
      if (answer === 'rejected') await rejectMaint(r.id, staffName, remark);
      else await approveMaint(r.id, staffName);
      setMt((rows) => (rows || []).filter((x) => x.id !== r.id));
    } catch (e) {
      setMtErr(t('vrf.mmFailed'));
    } finally {
      setMtBusy(false);
    }
  }

  /* A list that SHRANK under the card you are on -- answering a DO takes it
     off -- must not leave the stepper pointing past the end. */
  const nDo = (dos || []).length;
  const nTp = (tp || []).length;
  useEffect(() => { setDi((i) => clampIndex(i, nDo)); }, [nDo]);
  useEffect(() => { setTi((i) => clampIndex(i, nTp)); }, [nTp]);
  const nMm = (mm || []).length;
  useEffect(() => { setMi((i) => clampIndex(i, nMm)); }, [nMm]);
  const mmCard = (mm || [])[clampIndex(mi, nMm)] || null;
  const nMt = (mt || []).length;
  useEffect(() => { setMti((i) => clampIndex(i, nMt)); }, [nMt]);
  const mtCard = (mt || [])[clampIndex(mti, nMt)] || null;

  const doCard = (dos || [])[clampIndex(di, nDo)] || null;
  const tpCard = (tp || [])[clampIndex(ti, nTp)] || null;

  const total = nDo + nTp + nMm + nMt;
  /* Still loading is not the same as nothing to do: a card that appears a
     second after the page has settled is one that reads as an alert. Held
     back until both halves have answered. */
  const ready = dos !== null && tp !== null && mm !== null && mt !== null;
  /* Reports the count up to whoever opened this window — FloatingDock's
     badge is read before this has loaded, off the lighter pendingVerifyCount()
     call; once the real rows are in, this is the figure the cards agree
     with, and the one the badge corrects itself to if the two ever differ
     (a case settled on another screen in the second between the two reads,
     say). */
  useEffect(() => {
    if (ready && onCount) onCount(total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, total]);

  if (!ready) {
    return (
      <div className="py-16 text-center text-[11px] font-bold text-slate-400 uppercase tracking-widest animate-pulse">
        {t('common.loading')}
      </div>
    );
  }

  if (total === 0) {
    /* Opened on purpose now, through the dock, rather than pushed in front
       of anybody — so finding nothing here is the window working, and it
       says so instead of rendering a blank sheet somebody tapped a button
       to see. */
    return (
      <div className="py-16 text-center">
        <div className="text-[13px] font-black text-slate-500">{t('vrf.allDone')}</div>
        <div className="mt-1 text-[11px] font-bold text-slate-400">{t('vrf.footer')}</div>
      </div>
    );
  }

  return (
    <>
      {/* Side by side on every width, which is what the office asked for.
          The cards inside are built narrow enough to hold a 360px phone. */}
      <div className="grid grid-cols-2 gap-2 p-2">
        <Half
          icon={<Icon name="clipboard" className="w-3.5 h-3.5 shrink-0" />} tone="sky" title={t('vrf.loading')} n={nDo} i={di} setI={setDi}
          emptyText={t('vrf.allDone')} prevLabel={t('vrf.prev')} nextLabel={t('vrf.next')}
        >
          {doCard && (
            <button
              type="button"
              onClick={() => wt.openWorkerTick(doCard, plotMap)}
              className="w-full text-left"
            >
              <div className="font-mono font-black text-[16px] text-sky-800 truncate">
                {doCard.do_number || '—'}
              </div>
              {/* The CUSTOMER, which is not simply `customer_name`: this
                  portal writes it into the remark and leaves that column
                  empty, so the card used to read out the AL number. See
                  customerOfDO. */}
              <div className="text-[14px] font-bold text-slate-700 truncate">
                {customerOfDO(doCard) || '—'}
              </div>
              {/* And WHICH PLOT, which is what the gang was standing in.
                  Kept to one truncated line: the transplanting card beside
                  this one already taught us that a card which wraps to a
                  paragraph buries the thing somebody is looking for. */}
              <div className="text-[12px] font-bold text-slate-500 truncate">
                {plotsOfDO(doCard).join(' · ') || '—'}
              </div>
              <div className="text-[12px] text-slate-400 truncate">
                {(doCard.delivery_date || '—')}{doCard.total_qty ? ' · ' + doCard.total_qty : ''}
              </div>
              <div className="mt-2 text-[11px] font-black uppercase tracking-wider text-sky-700">
                {t('vrf.pickWorkers')} ›
              </div>
            </button>
          )}
        </Half>

        <Half
          icon={<Icon name="seedling" className="w-3.5 h-3.5 shrink-0" />} tone="emerald" title={t('vrf.transplanting')} n={nTp} i={ti} setI={setTi}
          emptyText={t('vrf.allDone')} prevLabel={t('vrf.prev')} nextLabel={t('vrf.next')}
        >
          {tpCard && (
            /* A PLOT ON NO NURSERY LIST OPENS NOTHING. TransplantSheet
               loads and saves BY NURSERY, so a sheet opened with none would
               file the crew -- which is somebody pay -- under no nursery at
               all. The card still RAISES the plot, which is the whole point
               of it, and says the one thing that fixes it. */
            <button
              type="button"
              onClick={() => {
                if (tpCard.unplaced) return;
                setSheetFor({ nursery: tpCard.nursery, plotNames: tpCard.plotNames });
              }}
              className="w-full text-left"
            >
              <div className="font-mono font-black text-[16px] text-emerald-800 truncate">
                {tpCard.plot}
              </div>
              <div className="text-[14px] font-bold text-slate-700 truncate">
                {tpCard.unplaced ? t('vrf.noNursery') : (tpCard.nursery || '—')}
              </div>
              {/* THE FIGURE IS WHAT IS OWED, not what the plot has ever
                  taken. B11 took 3,168 in September and 135 more in
                  October, and this line read 3,303 — the number the next
                  crew would have been paid for having moved 135. The
                  office: *"之前3168记录了就记录了 这次的135 不要combine起
                  来"*. A plot nobody has recorded anything for owes every
                  batch, so nothing moves for the ordinary case. */}
              <div className="text-[12px] text-slate-400 truncate">
                {(tpCard.owedQty == null ? tpCard.qty : tpCard.owedQty) || 0}
                {(tpCard.owed || []).length
                  ? ' · ' + tpCard.owed.join(', ')
                  : (tpCard.batch ? ' · ' + tpCard.batch : '')}
              </div>
              {/* THERE IS NO LINE SAYING "new batch not recorded", and the
                  office took it off in one sentence: *"干嘛要有那一行小字 …
                  他就和 B3 一样啊 同样 plot 不一样日期种"*. A second
                  delivery IS the ordinary case — the same plot, planted on
                  another day — and a card that explains itself reads as an
                  exception somebody has to think about.

                  It was put there for a reason that no longer exists: the
                  sheet used to open with all four jobs ticked green for the
                  earlier batch, so the card had to say why it was raising a
                  plot that looked finished. The sheet now says it where it
                  belongs — the ticks go back to TO DO and each job names
                  the batch it owes — so this line was the same answer
                  twice, in the place with the least room for it. */}
              {/* The job NAMES were here and the office asked for them out.
                  Four of them spelt in full -- "Lining & Arranging Polybag
                  15" x 18"" among them -- wrapped to three lines and made
                  the card a paragraph: the plot, which is what somebody is
                  looking for, had the least weight on it. Which jobs are
                  missing is the first thing the sheet says anyway, one tap
                  away. */}
              <div className={'mt-2 text-[11px] font-black uppercase tracking-wider '
                + (tpCard.unplaced ? 'text-amber-700' : 'text-emerald-700')}>
                {tpCard.unplaced ? t('vrf.addPlotFirst') : t('vrf.openSheet') + ' \u203a'}
              </div>
            </button>
          )}
        </Half>
        {/* WORK MAINTENANCE, the Verify Hub deck moved here: one record a
            card, approved with the tick or sent back with the cross and a
            remark, the same two writes the hub made. */}
        <div data-section="maintenance">
          <Half
            icon={<Icon name="tool" className="w-3.5 h-3.5 shrink-0" />} tone="amber" title={t('vrf.maint')} n={nMt} i={mti} setI={setMti}
            emptyText={t('vrf.allDone')} prevLabel={t('vrf.prev')} nextLabel={t('vrf.next')}
          >
            {mtCard && (
              <div>
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono font-black text-[16px] text-amber-800">{mtCard.plot_name || '—'}</span>
                  <span className="text-[13px] font-bold text-slate-700 truncate">{mtCard._nursery || ''}</span>
                </div>
                <div className="text-[12px] font-bold text-slate-600 truncate">
                  {workTypeLabel(workTypeByKey(mtCard.work_type), lang) || mtCard.jenis || mtCard.work_type}
                  {mtCard.chemical ? ' · ' + mtCard.chemical : ''}
                </div>
                <div className="text-[12px] text-slate-400 truncate">
                  {mtCard.work_date || '—'}
                  {mtCard.batch_name ? ' · ' + mtCard.batch_name : ''}
                  {mtCard.gps_distance_m ? ' · ' + (mtCard.gps_distance_m >= 1000 ? (mtCard.gps_distance_m / 1000).toFixed(2) + ' km' : Math.round(mtCard.gps_distance_m) + ' m') : ''}
                </div>
                <div className="mt-1 text-[12px] font-bold text-slate-500 truncate">
                  {crewNames(mtCard.worked_by) || mtCard.reported_by || '—'}
                </div>
                <Answer key={mtCard.id} t={t} busy={mtBusy} err={mtErr}
                  onOk={(rm) => onAnswerMaint(mtCard, 'approved', rm)}
                  onNo={(rm) => onAnswerMaint(mtCard, 'rejected', rm)} />
              </div>
            )}
          </Half>
        </div>
        {/* MATA MALAM, the row of the Monthly Night Watchman Record: the
            night, its check-in times, done / total, and who guarded it.
            It is the LAST section, and the last section takes the full
            width only while the count is odd (lastSpan): three sections
            read two over one, a fourth makes four equal boxes. */}
        <div className={lastSpan(SECTION_COUNT)} data-section="mata-malam">
          <Half
            icon={<Icon name="moon" className="w-3.5 h-3.5 shrink-0" />} tone="indigo" title={t('vrf.mataMalam')} n={nMm} i={mi} setI={setMi}
            emptyText={t('vrf.allDone')} prevLabel={t('vrf.prev')} nextLabel={t('vrf.next')}
          >
            {mmCard && (
              <div>
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono font-black text-[14px] text-indigo-800 whitespace-nowrap shrink-0">{mmCard.date}</span>
                  <span className="text-[14px] font-bold text-slate-700 truncate">{mmCard.loc}</span>
                </div>
                {/* The five times on ONE line, which half a phone can hold
                    only without the tick and cross glyphs: the colour says
                    it, and the hover names it. */}
                <div className="mt-1.5 flex flex-nowrap gap-px" data-mm-times>
                  {mmCard.times.map((tm) => (
                    <span key={tm.time} title={t(tm.state === 'ok' ? 'vrf.mmOk' : tm.state === 'rain' ? 'vrf.mmRain' : 'vrf.mmNo') + (tm.reason ? ': ' + tm.reason : '')}
                      className={`flex-1 min-w-0 text-center rounded-md border px-0 py-0.5 text-[9px] leading-tight font-bold tabular-nums tracking-tighter whitespace-nowrap overflow-hidden ${CHIP[tm.state] || CHIP.wait}`}>
                      {clock(tm.time)}
                    </span>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-[12px]">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                    mmCard.state === 'no' ? 'bg-rose-50 text-rose-700'
                      : mmCard.state === 'rain' ? 'bg-amber-50 text-amber-700'
                        : 'bg-emerald-50 text-emerald-700'}`}>
                    {t(mmCard.state === 'no' ? 'vrf.mmNo' : mmCard.state === 'rain' ? 'vrf.mmRain' : 'vrf.mmOk')}
                  </span>
                </div>
                <div className="mt-1 text-[12px] font-bold text-slate-500 truncate">
                  {mmCard.guards.length ? mmCard.guards.join(', ') : t('vrf.mmNobody')}
                </div>
                <Answer key={mmCard.loc + mmCard.date} t={t} busy={mmBusy} err={mmErr} remarkOn="approve"
                  onOk={(rm) => onAnswerNight(mmCard, 'approved', rm)}
                  onNo={(rm) => onAnswerNight(mmCard, 'rejected', rm)} />
              </div>
            )}
          </Half>
        </div>
      </div>

      <div className="px-1 py-1.5 text-[10px] font-bold text-slate-400">
        {t('vrf.footer')}
      </div>

      {wt.wtOpen && <WorkerTickModal wt={wt} staffName={staffName} />}

      {sheetFor && (
        <Suspense fallback={null}>
          <TransplantSheet
            nursery={sheetFor.nursery}
            month={month}
            plotNames={sheetFor.plotNames}
            workers={workers}
            staffName={staffName}
            mayEdit={canMaintCorrect(permissions, 'transplant_edit')}
            onClose={() => setSheetFor(null)}
          />
        </Suspense>
      )}
    </>
  );
}

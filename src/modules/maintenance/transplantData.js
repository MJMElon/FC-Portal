/**
 * The four jobs a plot needs when seedlings go into it.
 *
 * Everything on the left of this screen is the office's: which plots were
 * transplanted this month, with which batch and how many, read the same way
 * the Transplanting Report reads it — shared_inventory_logs, transaction
 * type Transplanted, quantity_change summed. Nobody re-keys a figure, so the
 * field and the office cannot disagree about what was planted.
 *
 * The report's approved Stock_Calibration adjustments only annotate its Qty
 * cell, they do not change the number, so the figure here is the report's
 * figure and not a near-miss of it.
 *
 * What the Field Conductor adds is the right of it: who did the work. Three
 * of the jobs are "these people did this plot". Polybag filling is paid by
 * the bag, so it is "these people did this many each", and the total has to
 * come to what the report says or somebody is being paid for bags that do
 * not exist.
 *
 * Storage is nops_transplant_field_records — see
 * shared/RUN_ME_transplant_records.sql in the office repository.
 */

import { nurseryKey } from '../../lib/access.js';
import { fetchAllRows, supabase } from '../../lib/supabase.js';

/** Raised when the table has not been created yet. */
export const TRANSPLANT_SETUP_NEEDED = 'TRANSPLANT_SETUP_NEEDED';

/* Raised when the table is there and the NOT DONE column is not. Kept apart
   from the one above because the answer is a different file to run, and
   because the two errors read alike: PostgREST says "could not find the
   'not_done' column ... in the schema cache" for a missing column and
   "could not find the table ... in the schema cache" for a missing table,
   and `missingTable` below matches "schema cache". A missing column tested
   second would be reported as a missing table. */
export const TRANSPLANT_NOT_DONE_SETUP_NEEDED = 'TRANSPLANT_NOT_DONE_SETUP_NEEDED';

/** Was this job answered with "nobody did it"? */
export const isNotDone = (rec) => !!(rec && rec.not_done);

const TABLE = 'nops_transplant_field_records';

/* ONE type, because this screen answers to the Transplanting Report and that
   report reads one — see runTransplantingReport() in
   operation/operation_reports.html, which says why in its own comment:
   Transplanted_Premium and Transplanted_DoubleTone are pre-nursery moves
   into the Premium Care and Double Tone holding TRAYS, not into a plot, and
   do not belong in a report titled Transplanting.

   They do not belong here either, and for a sharper reason: there is no plot
   to blanket-spray, line, fill or plant. A tray on this list is four jobs
   nobody can do.

   Deliberately NOT the three-type list in modules/palms/cullingSource.js.
   That one is measuring how much stock went into a block and wants every
   destination; this one is asking which plots need work. Two questions, two
   answers — do not "align" them. */
const TRANSPLANT_TYPES = ['Transplanted'];

/**
 * WHEN a ledger row happened, asked the way the Transplanting Report asks it.
 *
 * SHARED RULE — this is _logDate() and _RE_LOG_DATE in the office repository,
 * operation/operation_reports.html. Change one, change the other.
 *
 * Not every row carries a transaction_date. Some were keyed with the date in
 * the remark ("Date: 2026-09-23"), some have only the created_at they were
 * written with. The report has always fallen through those three in order, so
 * a row with no transaction_date still lands on its proper day.
 *
 * This screen used to ask PostgREST for transaction_date >= x, and PostgREST
 * answers a comparison against NULL by dropping the row. So a plot with two
 * deliveries — one dated, one not — arrived here carrying only one of them:
 * B4 read 2,309 where the report said 2,309 + 96, and the 96 was neither
 * shown nor recordable nor payable. Nothing said anything was missing, which
 * is the worst part of it; the plot simply looked smaller than it was.
 */
const _RE_LOG_DATE = /(?:Cull)?Date:\s*(\d{4}-\d{2}-\d{2})/i;
export function logDate(l) {
  if (l && l.transaction_date) return String(l.transaction_date).slice(0, 10);
  const m = l && l.remark ? String(l.remark).match(_RE_LOG_DATE) : null;
  if (m) return m[1];
  return l && l.created_at ? String(l.created_at).slice(0, 10) : null;
}

/**
 * The four jobs, in the order they happen in the nursery.
 *
 * `jenis` is the office's own wording — the nursery's names for these jobs,
 * not a translation of the English. It is stored on each record and is what
 * a Piece Rate is matched on in the payroll, so a job recorded in the field
 * lines up with the office record instead of being a near-miss spelling.
 *
 * `aka` is the wording a job carried BEFORE. Records saved under it are still
 * in the table with that jenis on them, and the payroll matches on the whole
 * list — so renaming a job here does not stop last month's work pricing.
 * Nothing is rewritten in the database; the old string simply stays known.
 *
 * `split` marks the one paid by the bag.
 */
export const TRANSPLANT_JOBS = [
  { key: 'blanket_spray', icon: '💨', jenis: 'Menyembur rumput secara rata',
    en: 'Blanket Spray',
    ms: 'Menyembur rumput secara rata',
    aka: ['Blanket Spray'] },
  { key: 'lining',        icon: '📐', jenis: 'Menyusun dan mengatur polibeg 15" X 18"',
    en: 'Lining & Arranging Polybag 15" × 18"',
    ms: 'Menyusun dan mengatur polibeg 15" X 18"',
    aka: ['Menyusun polibeg'] },
  { key: 'polybag_fill',  icon: '🪣', jenis: 'Mengisi polibeg 15" X 18"', split: true,
    en: 'Polybag Filling 15" × 18"',
    ms: 'Mengisi polibeg 15" X 18"',
    aka: ['Mengisi polibeg'] },
  { key: 'transplanting', icon: '🌱', jenis: 'Memindah anak sawit ke polibeg besar',
    en: 'Transplanting (Hy Plug → big polybag)',
    ms: 'Memindah anak sawit ke polibeg besar',
    aka: ['Menanam anak benih'] },
];

export const jobByKey   = (key) => TRANSPLANT_JOBS.find((j) => j.key === key) || null;
export const jobLabel   = (job, lang) => (job ? (lang === 'ms' ? job.ms : job.en) : '');

const MONTH_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/** "Sep 2026" → { from: '2026-09-01', to: '2026-09-30' }, or null. */
export function monthRange(label) {
  const m = /^([A-Za-z]{3})\s+(\d{4})$/.exec(String(label || '').trim());
  if (!m) return null;
  const i = MONTH_ABBR.findIndex((x) => x.toLowerCase() === m[1].toLowerCase());
  if (i < 0) return null;
  const y = parseInt(m[2], 10);
  const last = new Date(y, i + 1, 0).getDate();
  const p = (n) => String(n).padStart(2, '0');
  return { from: `${y}-${p(i + 1)}-01`, to: `${y}-${p(i + 1)}-${p(last)}` };
}

const plotKey = (v) => String(v == null ? '' : v).trim().toUpperCase().replace(/[^0-9A-Z]/g, '');

/**
 * The day this screen starts counting from.
 *
 * A plot is transplanted once, and the four jobs it then needs are spread
 * over the weeks after — the lining on the day, the filling over a week, the
 * blanket spray whenever the grass comes. Drawing the list from the month on
 * the board meant a plot transplanted on 28 August had until the 31st to
 * have all four recorded, and on 1 September it was simply gone: not done,
 * not late, not anywhere. The work still happened and the people still had to
 * be paid, so it was keyed into the payroll by hand or lost.
 *
 * So the list is everything transplanted SINCE this date, and it carries
 * forward until its four jobs are recorded. Fixed rather than rolling,
 * because a rolling window has the same hole in it further back, and fixed
 * rather than open-ended so the ledger read stays small and the list does not
 * fill with plots finished long before this screen existed.
 */
export const TRANSPLANT_FLOW_FROM = '2026-08-25';

/* ── ONE WINDOW A MONTH, AND THE BOARD IS THIS MONTH'S ──────────────────
   The office: "每个月就每个月的 不要一直用8月 里面写from last month xx to this
   month date xx", and asked: a month with nothing saved is from the 26th of
   last month to the 25th of this month, and the board shows THAT window only
   (nothing carried on from earlier months).
   One nops_maint_config row, `transplant_flow_from`, txt_value JSON
     { "fromDay": 26, "toDay": 25,
       "months": { "2026-11": { "from": "2026-10-28", "to": "2026-11-25" } } }
   SHARED RULE: tfWindow in the office plot_maintenance_script.js is the
   other copy; change one, change the other. A row that cannot be read is the
   26th to the 25th (fail open: the board still shows the month). */
const TF_FROM_DAY = 26, TF_TO_DAY = 25;
const _tfIso = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const _tfDay = (n) => { n = Math.floor(Number(n)); return n >= 1 && n <= 31 ? n : null; };
export function tfParse(txt) {
  let o = null;
  try { o = txt ? JSON.parse(txt) : null; } catch (_) { o = null; }
  const out = { fromDay: TF_FROM_DAY, toDay: TF_TO_DAY, months: {} };
  if (o && _tfDay(o.fromDay)) out.fromDay = _tfDay(o.fromDay);
  if (o && _tfDay(o.toDay)) out.toDay = _tfDay(o.toDay);
  if (o && o.months && typeof o.months === 'object') {
    Object.keys(o.months).forEach((m) => {
      const w = o.months[m];
      if (/^\d{4}-\d{2}$/.test(m) && w && _tfIso(w.from) && _tfIso(w.to) && w.from <= w.to) out.months[m] = { from: w.from, to: w.to };
    });
  }
  return out;
}
const _tfOn = (y, m, d) => {
  const last = new Date(y, m, 0).getDate();
  return y + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
};
/** Month ym's window: its own, else fromDay of the month before to toDay of ym. */
export function tfWindow(rule, ym) {
  if (rule && rule.months && rule.months[ym]) return rule.months[ym];
  const [y, m] = ym.split('-').map(Number);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  return { from: _tfOn(py, pm, (rule && rule.fromDay) || TF_FROM_DAY), to: _tfOn(y, m, (rule && rule.toDay) || TF_TO_DAY) };
}
/** The window of the calendar month today is in. The office: "U21是11月20种
 *  的啊" -- on 30 Nov it is still November, so the board is November window
 *  (26 Oct to 25 Nov), never December because the 25th has passed. */
export function tfCurrent(rule, today) {
  const d = today || new Date().toLocaleDateString('en-CA');
  const ym = d.slice(0, 7);
  return { ym, ...tfWindow(rule, ym) };
}
let _tfRule = { fromDay: TF_FROM_DAY, toDay: TF_TO_DAY, months: {} };
/** The window the board is on, as last read, for a screen that has to SAY it. */
export function flowWindow() { return tfCurrent(_tfRule); }
export async function loadFlowRule() {
  try {
    const { data, error } = await supabase.from('nops_maint_config')
      .select('key, txt_value').eq('key', 'transplant_flow_from');
    if (!error) _tfRule = tfParse(data && data[0] && data[0].txt_value);
  } catch (_) { /* the 26th to the 25th stands */ }
  return _tfRule;
}

/**
 * When the job form starts asking for the date the work was done.
 *
 * It asks from this day on; before it, the form behaves exactly as it always
 * has — the record is dated today and paid in the month the board is
 * showing, which is how September's work keyed in October ended up on
 * October's claim.
 *
 * Kept as a date rather than simply switching the field on, because the
 * records of a month already half made were written under the old rule and
 * the two have to meet somewhere. The 1st of a month is that somewhere: a
 * claim is a month, so no claim is ever half under one rule and half under
 * the other.
 *
 * Move this date, or delete it and the `asksDate` guard beside it, and the
 * field is simply on.
 */
export const TRANSPLANT_DATE_FROM = '2026-10-01';

/** Does the job form ask when the work was done yet? */
export function asksDate(today) {
  return String(today || '') >= TRANSPLANT_DATE_FROM;
}

/**
 * What the operation report says has gone into this nursery's plots since
 * TRANSPLANT_FLOW_FROM.
 *
 * Asked of the ledger by DATE, then narrowed to the plots this nursery
 * holds — the ledger has no nursery column, the plot list is what knows.
 * A plot transplanted twice is one row with the total: it is one plot to
 * line, to fill and to plant, however many deliveries it took.
 *
 * `from` is here so a caller can ask for a narrower window; nothing does
 * today, and the default is the one date this screen counts from.
 *
 * @returns {Promise<Array<{plot, batches:string[], batch:string, qty:number, last:string}>>}
 */
/* ── A TRANSPLANT FLOWS IN ONCE THE OFFICE HAS VERIFIED IT ─────────────
   The office: "transplanting的要等我verify才可以进去". A Transplanted row
   reaches this portal only once its line is signed off on the batch report
   Tab 3, by either of the two routes Life of Seedlings accepts:

   - one signature over the whole tab: operation_batch_verifications
     (batch_name, stage 'transplanting');
   - that plot row signed: a Row_Verification log whose plot_name is
     'transplanting::<rowKey>', the rowKey starting with the plot. Only the
     part before the first pipe is matched, as _losLineSigned does in
     operation/operation_reports.html (SHARED RULE: change one, change the
     other).

   Answers null when either read fails, and null means NO GATE: a check that
   cannot run must not empty the board (the fail-open every gate here
   follows). */
export async function loadTransplantSignoffs() {
  try {
    const [st, rv] = await Promise.all([
      fetchAllRows(() => supabase.from('operation_batch_verifications')
        .select('batch_name, stage').eq('stage', 'transplanting').order('id', { ascending: true })),
      fetchAllRows(() => supabase.from('shared_inventory_logs')
        .select('batch_name, plot_name').eq('transaction_type', 'Row_Verification')
        .like('plot_name', 'transplanting::%').order('id', { ascending: true })),
    ]);
    if (st.error || rv.error) return null;
    return transplantSignoffs(st.data, rv.data);
  } catch (e) {
    return null;
  }
}

/** The two lists of sign-offs as two lookups. Pure, so the test drives it. */
export function transplantSignoffs(stageRows, rowRows) {
  const stage = new Set();
  const rows = new Set();
  (stageRows || []).forEach((r) => {
    if (String(r.stage || '') === 'transplanting') stage.add(String(r.batch_name || '').trim());
  });
  (rowRows || []).forEach((r) => {
    const key = String(r.plot_name || '');
    if (key.indexOf('transplanting::') !== 0) return;
    const plot = key.slice('transplanting::'.length).split('|')[0];
    rows.add(String(r.batch_name || '').trim() + '::' + plotKey(plot));
  });
  return { stage, rows };
}

/** Has this Transplanted row been signed off? No sign-offs read = yes. */
export function transplantRowSigned(r, sig) {
  if (!sig) return true;
  const b = String(r.batch_name || '').trim();
  return sig.stage.has(b) || sig.rows.has(b + '::' + plotKey(r.plot_name));
}

/* ── THE THREE JOBS THE OFFICE CAN SEND AHEAD OF THE VERIFY ────────────
   A transplant reaches this portal once its Tab 3 line is signed, which is
   the rule above and is right for the TRANSPLANTING job: the drone count is
   what that signature is about.

   It is wrong for the other three. Blanket spray, lining and polybag filling
   are paid BY THE BAG -- the office own rate table says so -- and the bags
   are filled and lined before anybody counts anything. The crew has done the
   work and has to be paid this month, whether or not the checker has got to
   the drone count. So the office ticks those three across on their own, and
   `nops_transplant_sends` is the record of it:

     "一旦admin填进去了图一 (图二假设我还没填) 图三这里要show admin填了我还没
      填的plot ... 如果是我填了的照常直接flow过去FC portal"

   A SEND IS NOT A SIGNATURE, and the two must not be folded together: a sent
   plot offers the jobs that were sent and nothing else, where a signed one
   offers all four as it always has.

   Answers an EMPTY map when the table cannot be read -- not null, and never a
   throw. The fail-open everywhere else in this file means "do not take
   something away"; here the new thing is what is being added, so failing open
   is adding nothing and the board behaves exactly as it did before this
   existed. A database that has not had RUN_ME_transplant_sends.sql run is
   that case and is not a fault. */
export const TRANSPLANT_SENDS_TABLE = 'nops_transplant_sends';

export async function loadTransplantSends(plotNames) {
  const allowed = new Set((plotNames || []).map(plotKey));
  try {
    const res = await fetchAllRows(() => supabase
      .from(TRANSPLANT_SENDS_TABLE)
      .select('plot_name, nursery_name, batch_name, work_type, qty, schedule_month')
      .is('removed_at', null)
      .order('id', { ascending: true }));
    if (res.error) return {};
    return transplantSendsBy(res.data, allowed.size ? allowed : null);
  } catch (e) {
    return {};
  }
}

/* The rows as the board reads them: plotKey -> { jobs, qty, batch, nursery }.
   Pure, so the test drives the real rule.

   A JOB IS THE SUM OF ITS LIVE ROWS, because a correction is a row of its own
   carrying a negative: 1,000 sent in November and -200 corrected in December
   is a plot standing at 800. Summing is also what makes a correction visible
   to this board at all -- it is one more row, not an edit of a paid one. */
export function transplantSendsBy(rows, allowed) {
  const by = {};
  (rows || []).forEach((r) => {
    const k = plotKey(r.plot_name);
    if (!k || (allowed && !allowed.has(k))) return;
    const job = String(r.work_type || '').trim();
    if (!job) return;
    const cur = by[k] || (by[k] = { plot: String(r.plot_name || '').trim(), qty: {}, months: {},
                                    batch: '', nursery: '' });
    cur.qty[job] = (cur.qty[job] || 0) + Number(r.qty || 0);
    /* The month a job was LAST sent under, which is what the sheet needs to
       say "already paid, this is a correction" rather than only a figure. */
    const m = String(r.schedule_month || '').trim();
    if (m) cur.months[job] = m;
    if (!cur.batch && r.batch_name) cur.batch = String(r.batch_name).trim();
    if (!cur.nursery && r.nursery_name) cur.nursery = String(r.nursery_name).trim();
  });
  return by;
}

export async function loadTransplantingSince(plotNames, fromArg, knownPlots) {
  /* No `from` given is the office's own rule (loadFlowRule); a caller that
     names a date gets exactly that date, as before. */
  const win = fromArg ? { from: fromArg, to: '9999-12-31' } : tfCurrent(await loadFlowRule());
  const from = win.from;
  const allowed = new Set((plotNames || []).map(plotKey));
  if (!allowed.size) return [];
  /* A PLOT SEEDLING STOCK CANNOT PLACE MUST NOT VANISH.
     `allowed` is the plots of THIS conductor nurseries, so a ledger plot
     outside it is one of two completely different things: another
     nursery plot, which is correctly not his, or a plot that is on NO
     nursery list at all -- which is nobody plot, on nobody board, with
     four jobs owed and nobody ever asked to record them. That is
     somebody pay dropped on the floor, and it is the exact fault the DO
     half of this board already has a rule about.
     `knownPlots` is every plot Seedling Stock lists ANYWHERE. Given it,
     the two can be told apart and the unplaceable one is kept, marked.
     Not given it, this behaves exactly as it always did. */
  const known = knownPlots ? new Set(knownPlots.map(plotKey)) : null;

  /* A row with no transaction_date is kept and dated below, by the report's
     own rule. Narrowing in the query alone would drop exactly those rows —
     see logDate. The date is then applied in JS, so the window is the same
     one either way. */
  const res = await fetchAllRows(() => supabase
    .from('shared_inventory_logs')
    .select('plot_name, batch_name, quantity_change, transaction_date, created_at, remark')
    .in('transaction_type', TRANSPLANT_TYPES)
    .or(`transaction_date.gte.${from},transaction_date.is.null`)
    .order('id', { ascending: true }));
  if (res.error) throw res.error;
  /* Only what the office has VERIFIED on Tab 3 flows in; see
     loadTransplantSignoffs. An unread sign-off list gates nothing. */
  const sig = await loadTransplantSignoffs();
  /* ...OR what the office has SENT ahead of it, which is the three jobs paid
     by the bag. See loadTransplantSends. */
  const sends = await loadTransplantSends(plotNames);

  const byPlot = new Map();
  (res.data || []).forEach((r) => {
    const k = plotKey(r.plot_name);
    const sent = sends[k] || null;
    /* A SEND LETS THE PLOT THROUGH, AND IT LETS NOTHING ELSE THROUGH.
       The row still has to be one of this conductor plots, still has to be
       dated inside the window, and still has to carry a quantity. What the
       send replaces is the SIGNATURE and nothing more. */
    if (!transplantRowSigned(r, sig) && !sent) return;
    const unplaced = !!known && !allowed.has(k) && !known.has(k);
    if (!allowed.has(k) && !unplaced) return;
    const when = logDate(r);
    // Undated by every rule: it cannot be placed, so it is not placed.
    if (!when || when < win.from || when > win.to) return;
    const qty = Math.abs(Number(r.quantity_change || 0));
    if (!qty) return;
    const cur = byPlot.get(k)
      || { plot: String(r.plot_name || '').trim(), batches: [], qty: 0, last: '',
           unplaced, byBatch: {}, signed: false, sent: null, sentMonths: null };
    /* WHETHER THE PLOT GOT HERE BY SIGNATURE OR BY SEND, and it is asked of
       every row because a plot can have one batch signed and the next not.
       Any signed row makes the plot a signed one, which offers all four jobs
       exactly as it always has. */
    if (transplantRowSigned(r, sig)) cur.signed = true;
    if (sent) { cur.sent = sent.qty; cur.sentMonths = sent.months; }
    cur.qty += qty;
    const b = String(r.batch_name || '').trim();
    if (b && !cur.batches.includes(b)) cur.batches.push(b);
    /* WHAT EACH DELIVERY BROUGHT, kept apart as well as summed.
       `qty` is every arrival since the floor, which is the right figure
       for a plot nobody has recorded anything for. It is the WRONG figure
       for a plot coming back because a second delivery arrived: B11 took
       3,168 in September and 135 more in October, and the card offered
       3,303 — which is what the next crew would have been PAID for having
       moved 135 seedlings. The office said it in one line: *"之前3168记录
       了就记录了 这次的135 不要combine起来"*.
       Keyed on the batch name as the ledger spells it, which is what
       `batches` carries and what a record is matched by. */
    cur.byBatch[b] = (cur.byBatch[b] || 0) + qty;
    if (!cur.last || when > cur.last) cur.last = when;
    byPlot.set(k, cur);
  });

  /* A PLOT WITH A SEND AND NO LEDGER ROW IS STILL A PLOT SOMEBODY WORKED.
     The loop above is over the ledger, so a plot whose bags were filled and
     lined and that never took a seedling -- the case this whole change
     started from -- would be on no board at all, which is the one shape this
     board exists to stop. The office sent it, so the office has said both
     that the work happened and what it came to. */
  Object.keys(sends).forEach((k) => {
    if (byPlot.has(k)) return;
    /* Scoped exactly as a ledger row is: this conductor plots, plus a plot on
       NO nursery list at all, which is nobody plot and must not vanish. */
    const unplaced = !!known && !allowed.has(k) && !known.has(k);
    if (!allowed.has(k) && !unplaced) return;
    const s = sends[k];
    byPlot.set(k, {
      plot: s.plot, batches: s.batch ? s.batch.split(',').map((x) => x.trim()).filter(Boolean) : [],
      qty: 0, last: '', unplaced: !allowed.has(k), byBatch: {},
      signed: false, sent: s.qty, sentMonths: s.months, noLedger: true,
    });
  });

  /* Newest first. The plot somebody is standing in front of is the one
     transplanted most recently, and the older ones below it are the ones
     still waiting for a job — which is the order this list is read in. */
  return [...byPlot.values()]
    .map((p) => ({
      ...p,
      batch: p.batches.join(', '),
      /* WHICH JOBS THIS PLOT OFFERS. A signed plot offers all four, as it
         always has (null is no restriction). A plot here only because the
         office sent something offers EXACTLY WHAT WAS SENT, whatever that is.
         The office picks the plot and ticks the jobs by hand -- they cancelled
         the door that read the batch report, *"直接取消入口A"*, because the bags
         are filled before the transplant and so before any Tab 3 figure
         exists -- so any of the four may be sent and this offers those. Either
         way the office has said what the work came to and this asks nothing. */
      onlyJobs: p.signed || !p.sent ? null : Object.keys(p.sent),
    }))
    .sort((a, b) => String(b.last).localeCompare(String(a.last))
                 || a.plot.localeCompare(b.plot, undefined, { numeric: true }));
}

function missingTable(error) {
  const m = String((error && error.message) || '');
  return /relation .* does not exist|Could not find the table|schema cache/i.test(m);
}

/* The NOT DONE column is not on this database. Asked BEFORE missingTable,
   which matches "schema cache" and would answer yes to this as well. */
function missingNotDoneColumn(error) {
  return /not_done/i.test(String((error && error.message) || ''));
}

/** Every transplanting job already recorded for this nursery and month. */
/**
 * Every transplanting record for this nursery's plots, WHATEVER MONTH it was
 * saved under.
 *
 * It used to ask for one month's, which was right while the plot list was one
 * month's too. Now that a plot carries forward from TRANSPLANT_FLOW_FROM
 * until its jobs are done, asking by month would show an August plot's
 * blanket spray as "not recorded yet" on a September board — and the unique
 * key is (plot, work_type, schedule_month), so it would have accepted a
 * second record and the payroll would have paid the same plot's spray twice,
 * in two different months, with both sheets looking perfectly normal.
 *
 * So a job is done or it is not, and the month it was saved under is what it
 * gets PAID in, not what makes it count.
 */
export async function loadTransplantRecords(nursery) {
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .gte('work_date', tfCurrent(await loadFlowRule()).from)
    .order('plot_name');
  if (error) {
    if (missingTable(error)) throw new Error(TRANSPLANT_SETUP_NEEDED);
    throw error;
  }
  /* Filtered here rather than in the query: a record made before the nursery
     was written would vanish from its own plot's list.

     Matched through the same key the plot list uses — "UNN 1" and "UNN1" are
     one nursery, and a record saved under one spelling must not hide from
     the other. */
  const want = nursery ? nurseryKey(nursery) : null;
  return (data || []).filter(
    (r) => !want || !r.nursery_name || nurseryKey(r.nursery_name) === want
  );
}

/**
 * Save one job on one plot.
 *
 * Upserted on (plot, job, month), because recording the same job twice on
 * the same plot is a correction rather than a second crew — the unique index
 * says so and this matches it. Anything already there is replaced whole.
 *
 * EXCEPT WHEN THE RECORD IS ALREADY THERE AND ITS MONTH IS CHANGING. The
 * conflict key has the month in it, so an upsert of a September date onto a
 * record saved under October does not move it — it writes a SECOND row and
 * leaves the October one standing, and the payroll then pays the same plot's
 * job twice, in two months, with both sheets looking perfectly normal. So a
 * caller that knows which record it is editing passes `id`, and that row is
 * updated in place whatever the month says.
 */
export async function saveTransplantRecord(rec) {
  const workers = (rec.workers || [])
    .filter((w) => w && w.name)
    .map((w) => ({ name: w.name, qty: w.qty == null || w.qty === '' ? null : Number(w.qty) }));
  const total = workers.reduce((n, w) => n + (Number(w.qty) || 0), 0);
  const job = jobByKey(rec.workTypeKey);

  const row = {
    work_date:      rec.date,
    nursery_name:   rec.nursery || null,
    plot_name:      rec.plot,
    batch_name:     rec.batch || null,
    work_type:      rec.workTypeKey,
    jenis:          job ? job.jenis : null,
    schedule_month: rec.month,
    source_qty:     rec.sourceQty == null ? null : Number(rec.sourceQty),
    workers,
    total_qty:      job && job.split && !rec.notDone ? total : null,
    remark:         rec.remark || null,
    reported_by:    rec.reportedBy || null,
    updated_at:     new Date().toISOString(),
  };

  /* THE DECISION IS A COLUMN, NEVER THE REMARK.
     A job that is genuinely never going to be done -- a blanket spray on a
     plot where the grass never came -- is answered with "nobody did it", and
     that answer has to be a record: without one the plot owes four jobs for
     ever and sits on the Pending Verification board with nothing anybody can
     do about it. The remark is free text the office edits, and a decision
     that can be undone by somebody tidying a sentence is not a record of
     anything -- the same reason a rejected signup is two columns and not a
     remark.
     THE FLAG IS SENT ONLY BY CODE THAT KNOWS ABOUT IT. `notDone` left
     undefined omits the key, so every caller from before this existed writes
     exactly the row it always wrote and goes on working on a database that
     has not had RUN_ME_transplant_not_done.sql run. Passing it FALSE is how
     a not-done record is turned back into a real one, so that has to be
     sent as well. */
  if (rec.notDone !== undefined) row.not_done = !!rec.notDone;

  const { error } = rec.id
    ? await supabase.from(TABLE).update(row).eq('id', rec.id)
    : await supabase.from(TABLE).upsert(row, { onConflict: 'plot_name,work_type,schedule_month' });
  if (error) {
    /* IT REFUSES RATHER THAN WRITING THE ROW WITHOUT THE FLAG. Dropping it
       would store a record naming nobody, which every office screen reads as
       a crew somebody forgot to fill in -- "names nobody, go and add who did
       the work" about a job nobody is ever going to do. The job staying
       unrecorded is the truth, and the message says which file to run. */
    if (missingNotDoneColumn(error)) throw new Error(TRANSPLANT_NOT_DONE_SETUP_NEEDED);
    if (missingTable(error)) throw new Error(TRANSPLANT_SETUP_NEEDED);
    throw error;
  }
}

/** Undo a record — the job was not done after all. */
export async function deleteTransplantRecord(id) {
  const { error } = await supabase.from(TABLE).delete().eq('id', id);
  if (error) throw error;
}

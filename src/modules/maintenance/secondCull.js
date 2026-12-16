// 2nd cull (Pusing Polibeg) — the list, the month it belongs to, and the
// request's wording. Pure, so the rule can be checked without a database.
//
// THE RULE: a batch is due its 2nd cull in the fourth month after it was first
// transplanted into a plot. "First" means the earliest transplant of that
// plot-and-batch, and the month is the same month label the Batch Report
// fills in from the transplant date.
//
// The list is worked out from the ledger on every screen rather than stored,
// so it cannot drift from the ledger. Only the nursery's completion and the
// month's Nelos case are stored (nops_2nd_cull_nursery, nops_2nd_cull_case).
//
// Shared with mjm-ai-system: the Batch Record page reads the same status, and
// the month key 'YYYY-MM' is what both sides agree on.

import { batchKey, plotKey } from './plotBatches.js';
import { isReplantPlot, nurseryOfPlot } from '../palms/data.js';

export const SECOND_CULL_AFTER_MONTHS = 4;
export const SECOND_CULL_CATEGORY = 'Request Drone Terbang (2nd cull)';
export const SECOND_CULL_PRIORITY = 'normal';
export const SECOND_CULL_NURSERIES = ['BNN', 'UNN1', 'UNN2'];

// The card is not shown before this day of the month (the office: every
// month it appears on the 7th). Before it, the month list is not drawn and
// nothing is read; the list and the rule for which batches are due are
// unchanged.
export const SECOND_CULL_SHOW_FROM_DAY = 7;

/** Whether the 2nd cull cases open on `date`. Local time. `day` is the
 *  office setting (Seedling Stock System Settings, 2nd Cull Setting); a
 *  missing or unusable one is the 7th. */
export function secondCullShownOn(date = new Date(), day = SECOND_CULL_SHOW_FROM_DAY) {
  const d = Number(day);
  return date.getDate() >= (Number.isInteger(d) && d >= 1 && d <= 28 ? d : SECOND_CULL_SHOW_FROM_DAY);
}

/** The day of the month the office set, read from nops_maint_config key
 *  second_cull_case_day. Nothing saved, or a read that fails, is the 7th. */
export async function readSecondCullDay(supabase) {
  try {
    const { data, error } = await supabase.from('nops_maint_config')
      .select('num_value').eq('key', 'second_cull_case_day').maybeSingle();
    const d = Number(data && data.num_value);
    if (!error && Number.isInteger(d) && d >= 1 && d <= 28) return d;
  } catch (e) { /* the 7th */ }
  return SECOND_CULL_SHOW_FROM_DAY;
}

// Places that appear in the transplant ledger but are not a nursery plot, and
// are not part of the 2nd cull. Premium Care is one of them. Skipped outright,
// so they are not listed even as "not placed".
// plotKey cuts a name at its first space, so "Premium Care" arrives as PREMIUM.
export const NOT_A_PLOT = ['PREMIUM', 'PREMIUMCARE'];

// The transplant types the Batch Report counts as moved into a plot.
export const TRANSPLANT_TYPES = ['Transplanted', 'Transplanted_Premium', 'Transplanted_DoubleTone'];

// The record of a 2nd cull. A batch in a plot that carries one is done.
export const SECOND_CULL_TYPE = '2nd_Culling';

/* THE KEY A 2ND CULL RECORD IS MATCHED ON: one plot AND one batch, which is
   the unit the office named -- "batch in a plot". A plot with one batch culled
   and one not keeps its row, carrying only the batch still owed. */
export function cullKey(plot, batch) {
  const p = plotKey(plot);
  const b = batchKey(batch);
  return p && b ? `${p}#${b}` : '';
}

/** The plot-and-batch keys that already carry a 2nd cull record. */
export function culledKeys(rows) {
  const done = new Set();
  for (const r of rows || []) {
    const k = cullKey(r.plot_name, r.batch_name);
    if (k) done.add(k);
  }
  return done;
}

/**
 * `items` less every batch in a plot somebody has already culled.
 *
 * THE DUE RULE IS A DATE -- the fourth month after the first transplant -- so
 * it cannot know a plot was done early. The office, over U13 on the December
 * case: "U13 虽然schedule上是12月的2nd cull, 但实际上我11月已经提早做了 ...
 * 如果该月的list里面有batch in a plot 已经verify了 就要remove". The case is a
 * list of work that is NOT done, so a recorded cull comes off it.
 *
 * A nursery left with nothing is dropped, which is the same thing as having
 * had nothing due: the database writes the month row with no case.
 */
export function withoutCulled(items, culled) {
  const out = {};
  for (const [nursery, list] of Object.entries(items || {})) {
    const left = (list || []).filter((e) => !culled.has(cullKey(e.plot, e.batch)));
    if (left.length) out[nursery] = left;
  }
  return out;
}

function monthIndex(ym) {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}

function ymOf(index) {
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** The month label for today: 'YYYY-MM'. Local time, so the 1st is the 1st. */
export function monthKeyOf(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** The transplant month whose 2nd cull falls due in `dueYm`. */
export function transplantMonthOf(dueYm) {
  return ymOf(monthIndex(dueYm) - SECOND_CULL_AFTER_MONTHS);
}

/** The month the 2nd cull for a transplant month falls due. */
export function dueMonthOf(transplantYm) {
  return ymOf(monthIndex(transplantYm) + SECOND_CULL_AFTER_MONTHS);
}

function batchNumber(b) {
  const n = parseInt(b, 10);
  return Number.isFinite(n) ? n : Infinity;
}

/**
 * The 2nd cull due in `month`, grouped by nursery.
 *
 * @param rows   shared_inventory_logs rows of TRANSPLANT_TYPES, with
 *               plot_name, batch_name, transaction_date, created_at
 * @param month  'YYYY-MM'
 * @returns { items: { [nursery]: [{ plot, batch }] }, unplaced: [{ plot, batch }] }
 *   `unplaced` is a plot the ledger has but no nursery claims. It is named,
 *   never dropped: a due batch that appears on no list is the worst outcome.
 */
export function dueItems(rows, month) {
  const first = new Map(); // "PLOT#BATCH" -> { plot, batch, ym }
  for (const r of rows || []) {
    if (r.transaction_type && !TRANSPLANT_TYPES.includes(r.transaction_type)) continue;
    const plot = plotKey(r.plot_name);
    const batch = batchKey(r.batch_name);
    if (!plot || !batch || isReplantPlot(plot) || NOT_A_PLOT.includes(plot)) continue;
    const ym = String(r.transaction_date || r.created_at || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const key = `${plot}#${batch}`;
    const prev = first.get(key);
    if (!prev || ym < prev.ym) first.set(key, { plot, batch, ym });
  }

  const items = {};
  const unplaced = [];
  for (const e of first.values()) {
    if (dueMonthOf(e.ym) !== month) continue;
    const nursery = nurseryOfPlot(e.plot);
    if (!nursery) { unplaced.push({ plot: e.plot, batch: e.batch }); continue; }
    (items[nursery] = items[nursery] || []).push({ plot: e.plot, batch: e.batch });
  }
  const byPlotThenBatch = (a, b) =>
    a.plot.localeCompare(b.plot, undefined, { numeric: true })
    || batchNumber(a.batch) - batchNumber(b.batch);
  for (const n of Object.keys(items)) items[n].sort(byPlotThenBatch);
  unplaced.sort(byPlotThenBatch);
  return { items, unplaced };
}

/** The plots of one nursery, each with its batches, in plot order. */
export function plotsOf(list) {
  const byPlot = new Map();
  for (const { plot, batch } of list || []) {
    if (!byPlot.has(plot)) byPlot.set(plot, []);
    byPlot.get(plot).push(batch);
  }
  return [...byPlot.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([plot, batches]) => ({ plot, batches }));
}

/**
 * The Nelos case body. The wording is the office's own, one line per nursery,
 * and it names only plots: the drone flies the plot, and the batches are on
 * the list the nursery already has.
 */
export function requestText(items) {
  const lines = ['Request Drone Terbang', ''];
  for (const n of SECOND_CULL_NURSERIES) {
    const plots = plotsOf(items[n]).map((p) => p.plot);
    if (plots.length) lines.push(`${n}: ${plots.join(', ')}`);
  }
  lines.push('', 'Tujuan: Pusing Polibeg');
  return lines.join('\n');
}

/** Each nursery's 'done' rows, keyed by nursery code. */
export function doneByNursery(rows) {
  const out = {};
  for (const r of rows || []) out[r.nursery] = r;
  return out;
}

/* THE NURSERY CASE, as the office Batch Record page writes it -- the two
   must agree, because whichever page opens the case first is the one that
   stands. Plots in order, each with its batches; empty when nothing is due. */
export function nurseryCaseText(month, nursery, list) {
  const byPlot = plotsOf(list);
  if (!byPlot.length) return { plots: '', body: '' };
  const [y, m] = month.split('-').map(Number);
  const label = new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  const lines = byPlot.map((p) => `${p.plot}: batch ${p.batches.slice().sort((a, b) => batchNumber(a) - batchNumber(b)).join(', ')}`);
  return {
    plots: byPlot.map((p) => p.plot).join(', '),
    body: `2nd cull (Pusing Polibeg) due in ${label}, ${nursery}\n\n${lines.join('\n')}`
      + '\n\nResolve this case when the 2nd cull of every plot above is done.',
  };
}

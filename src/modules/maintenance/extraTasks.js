/**
 * A ROW THE OFFICE DID NOT PLAN, ADDED BY THE FIELD CONDUCTOR.
 *
 * The office: *"如果worker那边没有的schedule 我想要FC可以帮忙加 加了以后工人
 * 才开始做就有track record了"*.
 *
 * The worker's to-do list IS the office schedule — `periodTasks` is
 * `mergeWeekTasks` and nothing else — so a plot the office could not name on
 * the 1st has no row to tick on the 15th. A Field Conductor can already
 * record such a job himself, his own plot picker being `shared_plots` rather
 * than the plan; what he cannot do is put it in front of the person who will
 * actually walk it. **The TRACK is the whole of the ask**, and a track is
 * recorded by whoever walks the plot.
 *
 * **IT IS NOT WRITTEN INTO THE PLAN.** `nops_maint_state.payload` is written
 * WHOLE by the office's Work Maintenance page on every Save Schedule, so a
 * row a phone put inside it is one the next office save drops silently —
 * possibly while a worker is standing in the plot. The extra rows live in
 * `nops_maint_extra_tasks` beside the plan and are merged here, which is the
 * same shape the replant chips already use.
 *
 * This file is PURE — rows in, rows out, no React and no database — so the
 * question "why is this job on my list" can still be answered in plain node,
 * and so the two readers cannot come to disagree:
 *
 *   · the WORKER's list (`periodTasks`), which is what the ask is about;
 *   · the FC's own week board, which must show him what he added or the
 *     button is a write nobody can see.
 */
import { WORK_TYPES } from './helpers.js';
/* schedule.js imports nothing either, so this file stays unit-testable in
   plain node — which is the whole reason the rule lives here. */
import { WEEKS, mergeWeekTasks, roundChemicals } from './schedule.js';
/* The SAME plot rule the rest of the module compares with, and it KEEPS THE
   DASH on purpose: B3 and B3-R are two plots with two balances, so a key
   that folded them together would stand a conductor's B3-R row down the
   moment the office keyed B3. */
import { plotKey } from './plotBatches.js';

/** The job keys an extra row may name. Anything else is not a job. */
const KNOWN = WORK_TYPES.map((w) => w.key);

/** Loose enough that a stray space is not a second chemical. */
const chemKey = (s) => String(s == null ? '' : s).trim().toUpperCase();

/**
 * One stored row as the board reads a task.
 *
 * `extraId` is what the remove button names. It is deliberately NOT folded
 * into `id`: `idOf` is `workTypeKey|plot|chemical` and is what a recorded job
 * is matched on, so a row that carried its database id in there would stop
 * matching its own record the day the office keyed the same job.
 */
export function asTask(row) {
  if (!row) return null;
  const key = String(row.work_type || row.workTypeKey || '');
  if (KNOWN.indexOf(key) === -1) return null;
  const plot = String(row.plot_name || row.plot || '').trim();
  if (!plot) return null;
  return {
    extraId: row.id == null ? null : row.id,
    workTypeKey: key,
    plot,
    chemical: String(row.chemical || '').trim(),
    nursery: row.nursery || null,
    week: Number(row.week_no != null ? row.week_no : row.week) || 0,
    month: row.month || null,
    addedBy: row.added_by || row.addedBy || null,
  };
}

/**
 * The extra rows of ONE week that the plan does not already carry.
 *
 * `has(workTypeKey, plot, chemical)` is asked of the plan. The office keying
 * the very row a conductor added is the ordinary way one of these ends, and
 * the same job twice on one list is the job done twice — which is the one
 * failure this list must not have.
 *
 * **MATCHED ON THE CHEMICAL AS WELL AS THE PLOT, and that is a judgement.**
 * P and D are two sprays on one plot in one week and the system has always
 * told them apart by their chemical, so suppressing on the plot alone would
 * take a conductor's D spray off the moment the office keyed the P. The one
 * case that cannot be told apart is an extra row with NO chemical on it:
 * there is nothing to compare, so any planned row for that job and plot
 * stands it down. Erring towards one row rather than two, because a row
 * lost is a row somebody can see is missing and add again, and a row twice
 * is a plot sprayed twice.
 */
export function extraForWeek(extra, week, has) {
  const w = Number(week) || 0;
  const seen = new Set();
  const out = [];
  (extra || []).forEach((row) => {
    const t = asTask(row);
    if (!t || t.week !== w) return;
    /* One add is one row in the database, but a phone can be holding a
       cached copy beside a fresh read. Two rows that are the same job are
       one row on the list. */
    const k = `${t.workTypeKey}|${plotKey(t.plot)}|${chemKey(t.chemical)}`;
    if (seen.has(k)) return;
    seen.add(k);
    if (typeof has === 'function' && has(t.workTypeKey, t.plot, t.chemical)) return;
    out.push(t);
  });
  return out;
}

/**
 * Does a list of planned tasks already carry this job?
 *
 * Handed to `extraForWeek` as its `has`. Kept here rather than written out at
 * each call site, because the two readers hold the plan in two shapes — the
 * worker's is one flat list, the FC's is one list per work type — and the
 * test for "already planned" must be the same question in both.
 */
/**
 * The FC's week, with his own added rows merged in.
 *
 * `byJob` is `mergeWeekTasks`' shape — one list per work type, each task
 * `{plot, chemical, nursery, side}` and carrying no job key of its own. The
 * worker holds the same plan as ONE flat list, which is why this is here and
 * not written out at either call site: the two readers must answer the same
 * question about what is already planned, or the conductor presses Add, the
 * office keys the same row, and his copy stands on his screen alone.
 *
 * A conductor must see what he added or the button is a write nobody can
 * see, so this is not an optional nicety on his side either.
 */
export function withExtraByJob(byJob, extra, week, plotFilter) {
  const out = {};
  Object.keys(byJob || {}).forEach((k) => { out[k] = (byJob[k] || []).slice(); });
  if (!extra || !extra.length) return out;

  /* Asked per JOB. The plan is a list per work type here, so a flat `has`
     over the lot would stand a conductor's weeding row down the moment the
     office keyed the P and D on that plot. */
  Object.keys(out).forEach((k) => {
    const planned = out[k].map((t) => ({ ...t, workTypeKey: k }));
    extraForWeek(extra, week, plannedHas(planned)).forEach((t) => {
      if (t.workTypeKey !== k) return;
      if (plotFilter && !plotFilter(t.plot)) return;
      out[k].push({
        plot: t.plot,
        chemical: t.chemical || '',
        nursery: t.nursery || null,
        side: null,
        extraId: t.extraId,
        addedBy: t.addedBy || null,
      });
    });
  });
  return out;
}

export function plannedHas(tasks) {
  const exact = new Set();
  const byJobPlot = new Set();
  (tasks || []).forEach((t) => {
    if (!t) return;
    exact.add(`${t.workTypeKey}|${plotKey(t.plot)}|${chemKey(t.chemical)}`);
    byJobPlot.add(`${t.workTypeKey}|${plotKey(t.plot)}`);
  });
  return (workTypeKey, plot, chemical) =>
    (chemKey(chemical)
      ? exact.has(`${workTypeKey}|${plotKey(plot)}|${chemKey(chemical)}`)
      : byJobPlot.has(`${workTypeKey}|${plotKey(plot)}`));
}

/**
 * WHICH CHEMICALS THE ADD PANEL MAY OFFER, and in what order.
 *
 * The office, over a plot transplanted mid-month: *"add plot过后的chemical 从
 * schedule拿 例如N16 15号做好transplant 要做pxd 但schedule里面没有 你就去
 * schedule里面看接下来被安排的round有什么然后pull进来这个drop down"*.
 *
 * It was the planned ROWS of this week and nothing else, which answers with
 * NOTHING in exactly the case the panel exists for: a plot transplanted on
 * the 15th needs its first spray, and the office put nobody on that round —
 * so the conductor was offered no chemical at all and the row carried none.
 * A row with no chemical is honest but it is the weaker answer, and on P & D
 * it is the one field that tells two sprays of one plot apart.
 *
 * So the walk is THIS ROUND FIRST, then the rounds AFTER it, then the rounds
 * BEFORE it nearest-first, and at each one:
 *
 *   · the chemicals the office's own ticked ROWS carry — what they actually
 *     planned for the plots they keyed, combinations included;
 *   · then the chemicals their CONFIG names for the round, which is the half
 *     a round with nobody on it still has (see roundChemicals).
 *
 * Three things in it:
 *
 * **THE EARLIER ROUNDS ARE OFFERED LAST AND ARE NOT LEFT OUT.** The office
 * said *接下来*, and upcoming is what leads; but a month whose rounds were
 * all keyed early would then offer nothing while the office has named the
 * chemical perfectly well, and an empty dropdown is the fault this change is
 * for. Nearest-first, so round 2 comes before round 1 when standing in 3.
 *
 * **THE ROUND RIDES ON THE OPTION AND NOT ON THE STRING.** The stored
 * chemical is the office's own spelling and nothing else, or it would not
 * pair when the record reaches them; `week` is there so the panel can SAY
 * which round an option was taken from, which it has to once they can come
 * from more than one.
 *
 * **WHAT IT COSTS, named rather than buried: an added row can carry a LATER
 * round's chemical.** It is filed in the week the conductor is standing in,
 * because that is when the work has to be done, so the office may see a
 * week-3 row spelled with round 4's spray. That is their own instruction,
 * and the alternative — moving the row to round 4 — is a row the worker
 * cannot reach today, which is the whole thing this was built to fix.
 */
export function chemicalsForAdd(schedule, workTypeKey, week) {
  const rows = schedule || [];
  const w = Number(week) || 1;
  const order = [w, ...WEEKS.filter((x) => x > w), ...WEEKS.filter((x) => x < w).reverse()];
  const out = [];
  const seen = new Set();
  const push = (c, from) => {
    const v = String(c || '').trim();
    if (!v || seen.has(chemKey(v))) return;
    seen.add(chemKey(v));
    out.push({ chemical: v, week: from, own: from === w });
  };
  order.forEach((x) => {
    (mergeWeekTasks(rows, x)[workTypeKey] || []).forEach((task) => push(task && task.chemical, x));
    rows.forEach((e) => roundChemicals(e && e.payload, x, workTypeKey).forEach((c) => push(c, x)));
  });
  return out;
}

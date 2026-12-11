/**
 * The period's to-do list: what the office asked for, and what is already done.
 *
 * Pure — no React, no imports beyond the schedule reader — so the question
 * "why is this job on my list" can be answered in plain node.
 *
 * A PERIOD is the office's own week block: 1st–7th, 8th–14th, 15th–21st,
 * 22nd–end. It is not a rolling seven days, because the schedule is not: the
 * office ticks a plot for week 2 and means the 8th to the 14th, so a list that
 * showed "the next seven days" would show half of one block and half of the
 * next and match neither the plan nor the record.
 */
import { WORK_TYPES } from '../modules/maintenance/helpers.js';
import { mergeWeekTasks, monthLabelOf, weekOfDate } from '../modules/maintenance/schedule.js';
import { plotKey, replantParent } from '../modules/maintenance/plotBatches.js';
import { extraForWeek, plannedHas } from '../modules/maintenance/extraTasks.js';

/** A job's identity: the plot AND what is going on it. */
export const idOf = (t) => `${t.workTypeKey}|${t.plot}|${t.chemical || ''}`;

/**
 * Every job due in one week, flat and in one list.
 *
 * The FC Portal groups by work type, because a Field Conductor plans a
 * morning: all the spraying, then all the manuring. A worker is handed a list
 * and works down it, so the grouping is one thing between them and the first
 * job. Ordered by plot instead, so a worker walking B1 → B2 → B3 does the two
 * jobs on B1 while standing in it.
 *
 * `plotFilter` is the plot half of a boundary. A worker allowed four plots out
 * of nine must not be handed the other five as work — the database would
 * refuse the record, and only after they had walked it.
 *
 * ── A REPLANT THAT APPEARED AFTER THE SCHEDULE WAS KEYED ──
 *
 * `replantsStanding` is every -R plot of this worker's that has seedlings in
 * it. The office, describing their own month: *"1.11.2026那天tick的schedule
 * 没有B3-R, 但是我15.11.2026 要做B3,那时候B3-R有苗"* — and then the four
 * answers a worker must be able to give, which are the whole of why this
 * exists:
 *
 *   1. B3-R only, because B3 is about to be culled
 *   2. B3 only
 *   3. both
 *   4. and the FC approves each of the two separately
 *
 * None of 1, 3 or 4 was possible, and the boundary was not what stopped
 * them. THIS LIST IS THE OFFICE SCHEDULE, so a plot the office could not
 * name on the 1st — because a 3rd-culling transfer had not made it yet — has
 * no row to tick on the 15th, whatever the database would now accept.
 *
 * So a replant takes its PARENT'S ROWS for the week, which is the rule the
 * office side already follows (`seedReplantRounds`): the work was planned
 * for that ground, and the replant IS that ground's seedlings moved.
 *
 * Four things in it:
 *
 * - **IT IS AN OPTION ON THE PARENT'S ROW, never a row of its own.** It WAS
 *   a row of its own, and the office took that back the day they saw it:
 *   *"我不要四行变八行 原本几行就几行 但是里面有选项 ada buat B3-R?"*. They
 *   are right about the screen — a worker is handed a list and works down
 *   it, so doubling its length to ask a question about one plot is that
 *   question asked in the most expensive place on the phone. The row stays
 *   the office's row and CARRIES the replant; the four answers are given on
 *   the row at the moment the work is recorded, and one press writes **a
 *   record per plot ticked**, which is what keeps point 4 — `setVerified`
 *   is per record id, so two records are two cards and two approvals.
 *
 *   **WHAT IT COSTS, and it is the price of the layout they asked for:** the
 *   row leaves the to-do list as soon as ANYTHING answers it. So a worker
 *   who records B3 today and means to do B3-R tomorrow has no door back —
 *   with two rows there was one. It is not silent: the completed row NAMES
 *   the plots actually recorded (`on`), so the gap can be seen, and the FC
 *   Portal can record the replant at any time, its picker being
 *   `shared_plots` and not the schedule.
 * - **THE PARENT'S TICK DECIDES, never the parent's seedlings.** Point 1 is
 *   a parent with nothing left standing, so a rule that asked the parent for
 *   stock would refuse exactly the case the office opened with.
 * - **SOMETHING HAS TO BE STANDING IN THE REPLANT** — *那时候B3-R有苗*, and
 *   it is the office's own condition. `worker_plot_batches` already answers
 *   it (`qty > 0`), so nothing new is read and nothing is guessed.
 * - **A ROW THE OFFICE HAS SINCE KEYED IS NOT OFFERED TWICE.** The moment
 *   they press Save Schedule the replant is on the schedule properly, and
 *   this must stand aside rather than draw a second B3-R beside it.
 *
 * **WHERE THIS DELIBERATELY DIFFERS FROM THE OFFICE RULE**, and it is named
 * rather than buried: `seedReplantRounds` seeds the rounds whose week STARTS
 * on or after the day the transfer landed, so a replant that appeared on the
 * 17th is owed week 4 and not week 3. This offers it in week 3 all the same,
 * because the office asked for the 15th and asked for it LIVE. The two are
 * answering different questions — the schedule PLANS what is owed, this
 * OFFERS what a worker may record — and an offered row nobody ticks costs
 * nothing, which is what makes the looser condition safe. A row that IS
 * ticked lands as capacity either way: `applyFieldRecords` keys the Worker
 * Record tick on the field record's own id, and `seedReplantRounds` has
 * already put the replant into `NURSERY_PLOTS` off the ledger without
 * anybody pressing Save. What the office then sees, until they do press it,
 * is the record named under `_fieldUnpaired` — work that reached them and
 * paired with no planned round. Named, never silent.
 *
 * ── A ROW THE FIELD CONDUCTOR ADDED ──
 *
 * `extra` is the general form of the same problem, asked for in one line:
 * *"如果worker那边没有的schedule 我想要FC可以帮忙加 加了以后工人才开始做就有
 * track record了"*. The replant rule above answers it for one shape of
 * missing row — a plot the ledger made after the plan was keyed — and
 * nothing answered it for any other. See `extraTasks.js`.
 */
export function periodTasks(
  schedule, week, { plotFilter = null, replantsStanding = null, extra = null } = {}
) {
  const byType = mergeWeekTasks(schedule, week);
  const out = [];
  WORK_TYPES.forEach((wt) => {
    (byType[wt.key] || []).forEach((task) => {
      if (plotFilter && !plotFilter(task.plot)) return;
      out.push({
        id: idOf({ workTypeKey: wt.key, plot: task.plot, chemical: task.chemical }),
        workTypeKey: wt.key,
        plot: task.plot,
        chemical: task.chemical || '',
        nursery: task.nursery || null,
        side: task.side || null,
      });
    });
  });

  /* ── A ROW THE FIELD CONDUCTOR ADDED ──────────────────────────────────
     The office could not name the plot when the month was planned, so there
     is no row to tick and the worker cannot record the morning — and it is
     the WALK the office is after, which only the person in the plot can
     record. `extraTasks.js` says the whole of why it is merged here rather
     than written into the plan.

     Pushed BEFORE the replant loop below on purpose: an added row is an
     ordinary row of the list, so a replant standing in its ground rides on
     it exactly as it rides on one the office keyed.

     THE PLAN STILL WINS. `plannedHas` is asked of the rows already in `out`,
     so the day the office keys the job themselves the conductor's row stands
     aside rather than drawing a second one beside it — the same rule the
     replant chips follow, and for the same reason: the same job twice on one
     list is the job done twice.

     THE BOUNDARY IS ASKED HERE TOO, although `worker_extra_tasks` scopes by
     plot as well. `worker_submit_maint` refuses a save against a plot
     outside the boundary and raises 42501, so a row offered outside it is a
     plot somebody walks and is only then refused for. Two guards, because
     the cost of the gap is a walk nobody can record.

     WHERE IT LANDS IS THE SORT'S BUSINESS, not this loop's. The whole list
     is ordered by PLOT and then by work type at the foot of this function,
     so pushing is enough: an added row ends up exactly where the plan would
     have put it, among its plot's other jobs. Splicing it in by hand was
     tried first and was a second, worse copy of that ordering. */
  extraForWeek(extra, week, plannedHas(out)).forEach((t) => {
    if (plotFilter && !plotFilter(t.plot)) return;
    out.push({
      id: idOf({ workTypeKey: t.workTypeKey, plot: t.plot, chemical: t.chemical }),
      workTypeKey: t.workTypeKey,
      plot: t.plot,
      chemical: t.chemical || '',
      nursery: t.nursery || null,
      side: null,
      /* What the FC Portal's own remove button names. The worker's screen
         does not read it: a row is a row, and a tag saying where it came
         from answers a question nobody standing in a plot is asking. */
      extraId: t.extraId,
    });
  });

  /* The replants hang off the parent's rows rather than making rows of their
     own — so a parent the boundary filtered out carries nothing with it, and
     the list is exactly the length the office keyed.

     ASKED PER WORK TYPE AND CHEMICAL, never per plot: a replant the office
     HAS keyed has a row of its very own, and offering it here as well would
     be the same job in two places on one screen. A row that is itself a
     replant is never a parent either — `replantParent('B4-R2')` is B4, so
     B4-R2 rides on B4's row and never on B4-R's. */
  (replantsStanding || []).forEach((rp) => {
    const parent = replantParent(rp);
    if (!parent) return;
    const k = plotKey(rp);
    out.forEach((task) => {
      if (plotKey(task.plot) !== parent) return;
      const keyed = out.some((o) => plotKey(o.plot) === k
        && o.workTypeKey === task.workTypeKey
        && String(o.chemical) === String(task.chemical));
      if (keyed) return;                           // the office has keyed it
      task.replants = (task.replants || []).concat(rp);
    });
  });
  /* Plot first, then the order the work types are declared in — which is the
     order the office's own screen lists them, so two lists of the same week
     read the same way. */
  const rank = (k) => WORK_TYPES.findIndex((w) => w.key === k);
  /* P before D on the same plot — the pest spray then the disease spray, the
     order the office ticks them in. Sorted on the chemical instead, Antracol
     came before Decis and the two rows read back to front. */
  const sideRank = (s) => (s === 'P' ? 0 : s === 'D' ? 1 : 2);
  return out.sort((a, b) =>
    String(a.plot).localeCompare(String(b.plot), undefined, { numeric: true })
    || rank(a.workTypeKey) - rank(b.workTypeKey)
    || sideRank(a.side) - sideRank(b.side)
    || String(a.chemical).localeCompare(String(b.chemical)));
}

/**
 * Every plot one row may be recorded against: the office's own, then any
 * replant the row is carrying.
 *
 * It is what the row's own chips offer AND what `answers` matches on, so the
 * question the screen asks and the question "is this row finished" cannot
 * come to disagree.
 */
export const plotsOfTask = (task) =>
  [task && task.plot].concat((task && task.replants) || []).filter(Boolean);

/**
 * WHICH PLOTS A ROW WILL BE RECORDED FOR — the answer to *"ada buat B3-R?"*.
 *
 * Pure and out here rather than inside the card, so the test drives the REAL
 * rule: the office's points 1 to 3 are now given by these chips rather than
 * by two rows, so this is where those three answers live.
 *
 * `pick` is what the worker has tapped. **ON A ROW THAT ASKS THE QUESTION,
 * NOTHING IS TICKED UNTIL SOMEBODY TICKS IT** — *"默认两个都不要打勾 有做才
 * 打勾"*. The office settled this after both other defaults had been tried in
 * one afternoon, and the reason their answer is the right one is that the
 * other two both put a figure on a plot nobody had answered for: parent-only
 * left the replant unrecorded whenever the chips went unread, and both-on
 * recorded the replant whenever they went unread. Neither of those is a
 * worker saying what they did. Unticked costs a tap and says nothing untrue.
 *
 * **A ROW WITH NO REPLANT IS NOT ASKED AND SO IS NEVER EMPTY.** It has no
 * chips, so there is nothing for anybody to answer, and it records the plot
 * the office keyed exactly as this screen always did. `offered.length < 2` is
 * that test and it is the whole of the difference between the two kinds of
 * row.
 *
 * A pick naming a plot the row does not offer — a replant that has stopped
 * standing since it was tapped — is dropped rather than written to.
 */
export function plotsChosen(task, pick) {
  const offered = plotsOfTask(task);
  if (offered.length < 2) return offered;
  return (pick || []).filter((p) => offered.indexOf(p) !== -1);
}

/**
 * A row that asked which plots and has not been told.
 *
 * `complete` REFUSES one of these, which is the other half of the office's
 * default: with nothing ticked there is nothing to write, and a swipe that
 * writes nothing is the one thing the gesture this screen is worked with must
 * never do. So it answers — the row says to tick a plot — rather than looking
 * like an app that has stopped responding.
 */
export const needsPick = (task, pick) =>
  plotsOfTask(task).length > 1 && plotsChosen(task, pick).length === 0;

/**
 * Tap a chip; answers the new pick.
 *
 * EVERY CHIP CAN BE UNTICKED, the last one included — that is the way back to
 * the state the row starts in, and a tick that cannot be taken off is a
 * mistake somebody cannot correct. What stops an empty row being recorded is
 * `needsPick` at the save, not a chip that refuses to move.
 *
 * So the office's three answers are one tap each: B3 for B3 only, B3-R for
 * B3-R only, both for both.
 *
 * Kept in the ROW'S OWN ORDER, so the chips do not reshuffle under the thumb
 * and the records are written in the order they are read.
 */
export function togglePlotPick(task, pick, name) {
  const offered = plotsOfTask(task);
  if (offered.indexOf(name) === -1) return plotsChosen(task, pick);
  const now = plotsChosen(task, pick).slice();
  const at = now.indexOf(name);
  if (at === -1) now.push(name);
  else now.splice(at, 1);
  return offered.filter((p) => now.indexOf(p) !== -1);
}

/**
 * Does this record answer this task? The same match isDone makes — widened
 * to the row's replants, because a row answered on B3-R ONLY (the office's
 * point 1: B3 is about to be culled) must not come back on the list. A worker
 * who is handed it again does the job twice, which is the one failure this
 * screen must not have.
 */
function answers(r, task, week, month) {
  return r.work_type === task.workTypeKey
    && plotsOfTask(task).some((p) => r.plot_name === p)
    && (!task.chemical || !r.chemical || r.chemical === task.chemical
        || String(r.chemical).indexOf(task.chemical) !== -1)
    && (r.week_no ? r.week_no === week : weekOfDate(r.work_date) === week)
    && monthLabelOf(r.work_date) === month;
}

/**
 * WHICH PLOTS WERE ACTUALLY RECORDED, on a row that carried a replant.
 *
 * The row says B3 and the record behind it may name B3-R, so without this the
 * completed list claims work on ground nobody touched. The other direction is
 * the one somebody has to be able to see: B3 recorded and B3-R not, on a row
 * that has left the to-do list either way.
 *
 * A row carrying no replant is handed back UNTOUCHED — the plot is already on
 * it, and a second copy of the same name under it is a line that says nothing.
 */
const recordedOn = (task, hits) => {
  if (!task.replants || !task.replants.length) return task;
  const on = [];
  (hits || []).forEach((r) => {
    if (r.plot_name && on.indexOf(r.plot_name) === -1) on.push(r.plot_name);
  });
  return on.length ? { ...task, on } : task;
};

/** Two names for the same person, compared the way a register spells them. */
const sameName = (a, b) =>
  !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * The same list, split by whether it has been recorded.
 *
 * `records` must already include whatever the outbox is still holding — a job
 * done in a plot with no signal is DONE, and showing it as outstanding is how
 * it gets done twice.
 *
 * ── Work the conductor sent back ──
 *
 * A record swiped left in the Verify Hub is a record REFUSED: the work has
 * not been accepted, so the job is not finished. The FC Portal has always
 * read it that way (MaintenanceModule filters `accepted` before anything
 * counts) and the worker's phone never did — so a sent-back job sat under
 * "Completed" with a green tick and nobody redid it.
 *
 * It goes back to the person who recorded it, and to nobody else. That is a
 * decision about how the nursery is run, not a fact about the software: the
 * man who did it is the man who fixes it. It has one consequence worth
 * stating, because it is the cost of that choice — if he is off sick, the
 * plot stays unrepaired and no other phone shows it as outstanding. The
 * office sees it on the FC board either way.
 *
 * For everybody ELSE on that ground it stays under Completed, marked as sent
 * back. Not hidden: two workers must not both walk out to a plot, and a job
 * that vanished off one man's screen because it is another man's repair is a
 * job nobody can account for.
 *
 * `me` is the name on the worker's own row — what worker_submit_maint writes
 * into reported_by. Absent, nothing is treated as a repair, which is the
 * behaviour this had before and is the safe way to be wrong.
 */
export function splitDone(tasks, records, { week, month, me = null }) {
  const todo = [];
  const done = [];
  (tasks || []).forEach((task) => {
    const hits = (records || []).filter((r) => answers(r, task, week, month));
    if (!hits.length) { todo.push(task); return; }

    // Any record that was NOT sent back finishes the job, whoever made it.
    if (hits.some((r) => !r.rejected_at)) { done.push(recordedOn(task, hits)); return; }

    /* Everything matching was refused. Whose repair is it? */
    const mine = hits.find((r) => sameName(r.reported_by, me)
                               || sameName(r.worked_by, me));
    if (mine) {
      todo.push({ ...recordedOn(task, hits), sentBack: {
        by: mine.rejected_by || '', reason: mine.reject_reason || '', at: mine.rejected_at } });
    } else {
      done.push({ ...recordedOn(task, hits), sentBack: {
        by: hits[0].rejected_by || '', reason: hits[0].reject_reason || '',
        at: hits[0].rejected_at, mine: false, who: hits[0].reported_by || '' } });
    }
  });
  return { todo, done };
}

/**
 * "1 Aug – 7 Aug", from the week number and the month the office filed it
 * under. The FC Portal says "1st - 7th" beside a month heading that is already
 * on screen; here the period IS the screen, so it carries its own month.
 */
export function periodLabel(week, monthLbl, days) {
  const from = (week - 1) * 7 + 1;
  if (!days || from > days) return monthLbl || '';
  const to = week === 4 ? days : Math.min(from + 6, days);
  const mon = String(monthLbl || '').split(/\s+/)[0] || '';
  return `${from} ${mon} – ${to} ${mon}`;
}

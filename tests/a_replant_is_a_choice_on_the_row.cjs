/**
 * A REPLANT THAT APPEARED AFTER THE SCHEDULE WAS KEYED IS A CHOICE ON THE
 * PARENT'S ROW — *"ada buat B3-R?"*.
 *
 * The office, describing their own November and then the four answers a
 * worker must be able to give:
 *
 *   "我是worker 1.11.2026那天tick的schedule没有B3-R, 但是我15.11.2026 要做
 *    B3,那时候B3-R有苗:
 *      1. 如果我要做B3-R而已，B3不做了，因为要cull了，所以我可以按B3-R
 *      2. 如果我还是只做B3不做B3-R,也可以只选B3
 *      3. 两个都做可以两个都选
 *      4. 两个都选的话 FC需要approve两次for each"
 *
 * It shipped as a ROW of its own for each replant, and the office took that
 * back the day they saw it: *"我不要四行变八行 原本几行就几行 但是里面有选项
 * ada buat B3-R?"*. So the four answers are given on the office's own row, by
 * its chips, at the moment the work is recorded — and one press writes a
 * record per plot ticked, which is what keeps point 4.
 *
 * WHAT THE PREVIOUS BUILD DID is what section 1 is mostly about: eight rows
 * where the office keyed four, which is the fault being corrected, not a
 * detail of it.
 *
 * EVERY READER IS GUARDED: on the previous code `plotsOfTask`, `plotsChosen`
 * and `togglePlotPick` do not exist at all, so the failures have to arrive by
 * NAME rather than as a dead harness.
 */
'use strict';

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (got === undefined ? '' : '  -> got ' + JSON.stringify(got))); }
};
const safe = (name, fn) => {
  try { return fn(); }
  catch (e) { fail++; console.log('FAIL  ' + name + '  -> threw: ' + e.message); return undefined; }
};

const ROOT = path.join(__dirname, '..');

/* ── The office's November, keyed on the 1st ───────────────────────────────
   B3 is ticked for weeks 1 and 3 on every job. B3-R is on NO row, because a
   3rd-culling transfer had not made it yet. pdConfig is what names the
   chemical: without it weekTasks draws no P & D at all, which is how a
   fixture quietly tests three jobs instead of four. */
const NOV = [{
  nursery: 'BNN',
  month: 'Nov 2026',
  payload: {
    pdConfig: {
      W1: { P: { name: 'Decis', dose: 2, unit: 'ml' } },
      W3: { P: { name: 'Decis', dose: 2, unit: 'ml' } },
    },
    pd: { W1: { B3: { P: true } }, W2: {}, W3: { B3: { P: true } }, W4: {} },
    manuringConfig: [[{ name: 'NPK', dose: 5, unit: 'g' }], [], [{ name: 'NPK', dose: 5, unit: 'g' }], []],
    manuring: { B3: [[true], [false], [true], [false]] },
    weeding: { B3: { R1: true, R3: true } },
    interrowConfig: [[{ name: 'Monex', dose: 1, unit: 'l' }], [], [{ name: 'Monex', dose: 1, unit: 'l' }], []],
    interrow: { B3: [[true], [false], [true], [false]] },
  },
}];

/* The boundary carries the replant — the change that shipped the day before. */
const MINE = (p) => ['B3', 'B3-R'].includes(String(p || '').trim().toUpperCase());

(async () => {
  const wt = await safe('workerTasks.js loads',
    () => import(path.join(ROOT, 'src/worker/workerTasks.js')));
  if (!wt) {
    console.log('\n' + pass + ' passed, ' + fail + ' failed  (workerTasks.js would not load)');
    process.exit(1);
  }
  const { periodTasks, splitDone, idOf, plotsOfTask, plotsChosen, togglePlotPick,
          needsPick } = wt;

  /* Guarded stand-ins: on the previous build these three are undefined, and
     calling one bare takes the harness down with everything under it. */
  const offers = (task) => safe('plotsOfTask is exported',
    () => plotsOfTask(task)) || [];
  const chosen = (task, pick) => safe('plotsChosen is exported',
    () => plotsChosen(task, pick)) || null;
  const tap = (task, pick, name) => safe('togglePlotPick is exported',
    () => togglePlotPick(task, pick, name)) || null;
  const asks = (task, pick) => safe('needsPick is exported',
    () => needsPick(task, pick));

  const list = (opts) => safe('periodTasks', () => periodTasks(NOV, 3, opts)) || [];
  const plotsIn = (l) => [...new Set(l.map((t) => t.plot))].sort();
  const rowsFor = (l, p) => l.filter((t) => t.plot === p);

  // ── 1. The list is the length the office keyed ──────────────────────────
  console.log('\n-- 1. four rows stay four rows');

  const before = list({ plotFilter: MINE });
  ok('the schedule the office keyed carries B3 and only B3',
     plotsIn(before).join(',') === 'B3', plotsIn(before));
  ok('and it is four jobs, so the fixture is the whole week',
     before.length === 4, before.map((t) => t.workTypeKey));
  ok('with nothing standing, a row carries no replant at all',
     before.every((t) => !t.replants), before.map((t) => t.replants));

  const after = list({ plotFilter: MINE, replantsStanding: ['B3-R'] });
  /* THE HEADLINE, in the office's own words. */
  ok('B3-R standing does NOT make it eight rows',
     after.length === 4, after.length);
  ok('and every row is still the office own plot',
     plotsIn(after).join(',') === 'B3', plotsIn(after));
  ok('each of the four rows carries B3-R as a choice',
     after.length === 4 && after.every((t) => (t.replants || []).join(',') === 'B3-R'),
     after.map((t) => t.workTypeKey + ':' + (t.replants || []).join(',')));
  ok('so the row offers both plots, the office own first',
     after.every((t) => offers(t).join(',') === 'B3,B3-R'),
     after.map((t) => offers(t).join(',')));
  ok('and the job and chemical are untouched by any of it',
     after.every((t) => {
       const b = before.find((x) => x.workTypeKey === t.workTypeKey && x.side === t.side);
       return !!b && b.chemical === t.chemical && b.id === t.id;
     }));

  // ── 1b. What must NOT put a choice there ───────────────────────────────
  console.log('\n-- 1b. and what does not');

  ok('a replant with NOTHING standing is offered nothing',
     list({ plotFilter: MINE, replantsStanding: [] }).every((t) => !t.replants));
  /* A replant whose PARENT is on no row of this week has nothing to ride on.
     B9-R is a replant of a plot the office never ticked. */
  const orphan = list({
    plotFilter: (p) => ['B3', 'B3-R', 'B9', 'B9-R'].includes(String(p).toUpperCase()),
    replantsStanding: ['B3-R', 'B9-R'],
  });
  ok('a replant whose parent is on no row of this week reaches nothing',
     orphan.length === 4
       && orphan.every((t) => (t.replants || []).indexOf('B9-R') === -1),
     orphan.map((t) => (t.replants || []).join(',')));
  const wk2 = safe('week 2',
    () => periodTasks(NOV, 2, { plotFilter: MINE, replantsStanding: ['B3-R'] })) || [];
  ok('week 2, which the office ticked for nothing, stays empty',
     wk2.length === 0, wk2.map((t) => t.plot + ' ' + t.workTypeKey));

  /* THE BOUNDARY STILL DECIDES. A replant handed in whose parent the filter
     turned away must not come in through the back door. */
  const notMine = list({ plotFilter: () => false, replantsStanding: ['B3-R'] });
  ok('a boundary that allows nothing is still a boundary',
     notMine.length === 0, notMine.map((t) => t.plot));

  /* THE OFFICE PRESSING SAVE SCHEDULE: the replant gets rows of its very own,
     and must NOT also be a chip on the parent — that is the same job in two
     places on one screen. Asked per work type, because they keyed TWO of the
     four jobs and the other two must still carry the chip. */
  const keyed = JSON.parse(JSON.stringify(NOV));
  keyed[0].payload.pd.W3['B3-R'] = { P: true };
  keyed[0].payload.weeding['B3-R'] = { R3: true };
  const both = safe('after Save Schedule',
    () => periodTasks(keyed, 3, { plotFilter: MINE, replantsStanding: ['B3-R'] })) || [];
  const chipOn = (l, work) => ((l.find((t) => t.plot === 'B3' && t.workTypeKey === work) || {}).replants || []);
  ok('a job the office has since keyed gets its own row',
     both.filter((t) => t.plot === 'B3-R').length === 2,
     both.filter((t) => t.plot === 'B3-R').map((t) => t.workTypeKey));
  ok('   and is not ALSO a chip on the parent row',
     chipOn(both, 'pd').length === 0 && chipOn(both, 'weeding').length === 0,
     [chipOn(both, 'pd'), chipOn(both, 'weeding')]);
  ok('   while the two jobs they did not key keep the chip',
     chipOn(both, 'manuring').join(',') === 'B3-R'
       && chipOn(both, 'interrow').join(',') === 'B3-R',
     [chipOn(both, 'manuring'), chipOn(both, 'interrow')]);
  const ids = both.map((t) => t.id);
  ok('   and no row is drawn twice',
     ids.length === new Set(ids).size, ids.filter((x, i) => ids.indexOf(x) !== i));

  /* A replant of a replant rides on the PLOT's row, never on another
     replant's chip list. */
  const two = list({ plotFilter: (p) => ['B3', 'B3-R', 'B3-R2'].includes(String(p).toUpperCase()),
                     replantsStanding: ['B3-R', 'B3-R2'] });
  ok('B3-R2 rides on B3 own row, beside B3-R',
     two.length === 4
       && two.every((t) => (t.replants || []).slice().sort().join(',') === 'B3-R,B3-R2'),
     two.map((t) => (t.replants || []).join(',')));

  // ── 2. The office's four answers, on the chips ──────────────────────────
  console.log('\n-- 2. the four answers, given on the row');

  const row = after.find((t) => t.workTypeKey === 'weeding');
  ok('there is a weeding row to answer', !!row);

  /* NOTHING IS TICKED UNTIL SOMEBODY TICKS IT — *"默认两个都不要打勾 有做
     才打勾"*. Both other defaults were tried in one afternoon and both put a
     figure on a plot nobody had answered for: parent-only left the replant
     unrecorded whenever the chips went unread, both-on recorded it whenever
     they went unread. Unticked costs a tap and says nothing untrue. */
  ok('untouched, a row that asks has chosen nothing',
     JSON.stringify(chosen(row, undefined)) === '[]', chosen(row, undefined));
  ok('   and it SAYS it is still asking',
     asks(row, undefined) === true, asks(row, undefined));

  /* 2. B3 only — one tap. */
  ok('2. ticking B3 records B3 alone',
     JSON.stringify(tap(row, undefined, 'B3')) === '["B3"]', tap(row, undefined, 'B3'));
  /* 1. B3-R only, because B3 is about to be culled — one tap the other way. */
  ok('1. ticking B3-R records B3-R alone',
     JSON.stringify(tap(row, undefined, 'B3-R')) === '["B3-R"]', tap(row, undefined, 'B3-R'));
  /* 3. Both. */
  ok('3. ticking both records both',
     JSON.stringify(tap(row, ['B3'], 'B3-R')) === '["B3","B3-R"]', tap(row, ['B3'], 'B3-R'));
  ok('   and a row with something ticked is no longer asking',
     asks(row, ['B3-R']) === false, asks(row, ['B3-R']));

  /* EVERY CHIP CAN BE UNTICKED, the last one included — that is the way back
     to the state the row starts in, and a tick that cannot be taken off is a
     mistake nobody can correct. What stops an empty row being recorded is the
     save, not a chip that refuses to move. */
  ok('the last chip can be unticked again',
     JSON.stringify(tap(row, ['B3-R'], 'B3-R')) === '[]', tap(row, ['B3-R'], 'B3-R'));
  ok('   and the row goes back to asking',
     asks(row, tap(row, ['B3-R'], 'B3-R')) === true);

  /* A ROW WITH NO REPLANT IS NOT ASKED AND SO IS NEVER EMPTY — it has no
     chips, so there is nothing for anybody to answer. */
  ok('an ordinary row still records its own plot, unasked',
     JSON.stringify(chosen(before.find((t) => t.workTypeKey === 'weeding'), undefined)) === '["B3"]',
     chosen(before.find((t) => t.workTypeKey === 'weeding'), undefined));
  ok('   and is never waiting on a tick',
     asks(before.find((t) => t.workTypeKey === 'weeding'), undefined) === false);

  /* THE ORDER IS THE ROW'S, so the chips do not reshuffle under the thumb. */
  ok('ticking in the other order still reads B3 then B3-R',
     JSON.stringify(tap(row, ['B3-R'], 'B3')) === '["B3","B3-R"]',
     tap(row, ['B3-R'], 'B3'));

  /* A plot the row does not offer is not an answer it can give — a stale pick
     kept while the replant stopped standing must not write to it. */
  const plain = before.find((t) => t.workTypeKey === 'weeding');
  ok('a pick naming a plot the row no longer offers falls back to the office own',
     JSON.stringify(chosen(plain, ['B3-R'])) === '["B3"]', chosen(plain, ['B3-R']));
  ok('   and tapping a plot the row never offered changes nothing',
     JSON.stringify(tap(row, ['B3'], 'B9-R')) === '["B3"]', tap(row, ['B3'], 'B9-R'));

  // ── 3. A row answered on EITHER plot has been answered ─────────────────
  console.log('\n-- 3. the row leaves the list, whichever plot it was done on');

  const split = (recs) => safe('splitDone',
    () => splitDone(after, recs, { week: 3, month: 'Nov 2026', me: 'Siti' }))
    || { todo: [], done: [] };

  const rec = (plot, work, extra) => Object.assign({
    id: plot + work, plot_name: plot, work_type: work, chemical: '',
    work_date: '2026-11-15', week_no: 3, reported_by: 'Siti',
  }, extra || {});

  /* GUARDED. On the previous build a done row carries no `on` at all, and
     reading `.on.join` off it took the harness down with every check under
     it — which is the one thing this file's own header forbids. */
  const onOf = (l, work) => {
    const hit = (l || []).find((t) => t.workTypeKey === work);
    return (hit && hit.on) || null;
  };

  const onR = split([rec('B3-R', 'weeding')]);
  /* THE ONE FAILURE THIS SCREEN MUST NOT HAVE. Recorded on B3-R only, the row
     must not come back — a worker handed it again does the job twice. */
  ok('a record on the replant answers the row',
     onR.done.some((t) => t.workTypeKey === 'weeding'),
     onR.todo.map((t) => t.workTypeKey));
  ok('   and the completed row NAMES the plot it was recorded on',
     (onOf(onR.done, 'weeding') || []).join(',') === 'B3-R', onOf(onR.done, 'weeding'));

  const onParent = split([rec('B3', 'weeding')]);
  ok('a record on the office own plot answers it too',
     onParent.done.some((t) => t.workTypeKey === 'weeding'));
  ok('   and says so, because the gap is what somebody has to see',
     (onOf(onParent.done, 'weeding') || []).join(',') === 'B3',
     onOf(onParent.done, 'weeding'));

  const bothDone = split([rec('B3', 'weeding'), rec('B3-R', 'weeding')]);
  ok('both recorded reads as both',
     (onOf(bothDone.done, 'weeding') || []).slice().sort().join(',') === 'B3,B3-R',
     onOf(bothDone.done, 'weeding'));
  ok('and the other three jobs are untouched by any of it',
     bothDone.todo.map((t) => t.workTypeKey).sort().join(',') === 'interrow,manuring,pd',
     bothDone.todo.map((t) => t.workTypeKey));

  /* A ROW CARRYING NO REPLANT IS HANDED BACK UNTOUCHED — a second copy of the
     plot name under a row that already says it is a line that says nothing. */
  const plainDone = safe('splitDone, plain row',
    () => splitDone(before, [rec('B3', 'weeding')], { week: 3, month: 'Nov 2026', me: 'Siti' }))
    || { todo: [], done: [] };
  ok('an ordinary row names no plots under itself',
     onOf(plainDone.done, 'weeding') === null, onOf(plainDone.done, 'weeding'));

  /* SENT BACK still works, and still goes to the man who recorded it. */
  const back = split([rec('B3-R', 'weeding',
    { rejected_at: '2026-11-16', rejected_by: 'Akbar', reject_reason: 'kerja belum siap' })]);
  ok('a sent-back record puts the row back on the to-do list',
     back.todo.some((t) => t.workTypeKey === 'weeding' && t.sentBack),
     back.done.map((t) => t.workTypeKey));

  // ── 4. The screen writes one record per plot ticked ─────────────────────
  console.log('\n-- 4. one press, one record per plot');

  const SCREEN = safe('WorkerTasks.jsx reads',
    () => fs.readFileSync(path.join(ROOT, 'src/worker/WorkerTasks.jsx'), 'utf8')) || '';
  const noC = SCREEN.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const flat = noC.replace(/\s+/g, ' ');

  ok('it loads the batch balances', /source\.loadPlotBatches\(\)/.test(noC));
  ok('it hands periodTasks the standing replants',
     /periodTasks\([^)]*replantsStanding/.test(flat));
  ok('it asks isReplantPlot rather than a regex of its own',
     /isReplantPlot\(/.test(noC) && !/-R\\d/.test(noC));
  ok('and joins the two lists on plotKey, not on the spelling',
     /plotKey\(/.test(noC));
  /* THE WRITE IS A LOOP OVER THE CHOSEN PLOTS. Written as one submitRecord
     with one plot, every check above would pass over a screen that silently
     drops the replant the worker ticked. */
  ok('the record writer loops over the plots chosen',
     /for \(const name of want\)/.test(noC) && /const want = plotsFor\(task\)/.test(noC));
  ok('and each record names its OWN plot',
     /plots\.find\(\(p\) => p\.plot_name === name\)/.test(flat));
  ok('the chip rules come from workerTasks.js, not a copy in the card',
     /plotsChosen, plotsOfTask/.test(flat) && /togglePlotPick\(task,/.test(flat));
  /* A PLOT THAT WAS REFUSED WHILE ANOTHER LANDED HAS TO BE SAID. The row has
     left the to-do list on the strength of the one that went, so nothing will
     ask for the other again. */
  ok('a plot that did not save is named out loud',
     /wk\.plotNotSaved/.test(noC));
  /* THE REFUSAL IS ASKED BEFORE THE WALK IS STOPPED. Both finishing handlers
     build their argument with track.stop(), so a refusal that lived only
     inside complete() would throw the walk away on the way to telling
     somebody to tick a plot. And it is asked INSIDE complete() as well,
     because a toast is a sentence and a sentence is not a gate. */
  ok('the row refuses to finish while nothing is ticked',
     /if \(needsPick\(task, pick\[task\.id\]\)\) \{ askFirst\(task\); return; \}/.test(noC));
  ok('   and is asked before the walk is stopped, in both handlers',
     (noC.match(/askFirst\(task\)\) return/g) || []).length === 2,
     (noC.match(/askFirst\(task\)\) return/g) || []).length);
  ok('   naming what to do', /wk\.tickPlotFirst/.test(noC));

  const ROW = safe('TaskRow.jsx reads',
    () => fs.readFileSync(path.join(ROOT, 'src/worker/TaskRow.jsx'), 'utf8')) || '';
  const rowNoC = ROW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok('the row draws a chip per plot it offers',
     /task\.replants && task\.replants\.length > 0/.test(rowNoC)
       && /onTogglePlot\(name\)/.test(rowNoC));
  ok('and asks which plots above them',
     /wk\.whichPlots/.test(rowNoC));
  /* THE HALF-REMOVAL. The derived row's badge named a parent, and there are
     no derived rows any more — left in, it is a mark nothing can ever set. */
  ok('the derived-row badge is gone, stylesheet and all',
     !/replantOf/.test(ROW), 'replantOf still in TaskRow.jsx');

  const I18N = safe('i18n.js reads',
    () => fs.readFileSync(path.join(ROOT, 'src/i18n.js'), 'utf8')) || '';
  ['wk.whichPlots', 'wk.tickPlotFirst', 'wk.recordedOn', 'wk.plotNotSaved'].forEach((k) => {
    ok(k + ' is in both languages',
       (I18N.match(new RegExp("'" + k.replace('.', '\\.') + "'", 'g')) || []).length === 2,
       (I18N.match(new RegExp("'" + k.replace('.', '\\.') + "'", 'g')) || []).length);
  });
  ok('and the label the derived row used is gone with it',
     !/wk\.replantOf/.test(I18N), 'wk.replantOf still in i18n.js');

  // ── 5. Two records are two approvals, by construction ──────────────────
  console.log('\n-- 5. the FC approves each on its own');

  ok('the two plots of one row give two record identities',
     safe('idOf', () => idOf({ workTypeKey: 'weeding', plot: 'B3', chemical: '' })
                    !== idOf({ workTypeKey: 'weeding', plot: 'B3-R', chemical: '' })));

  const DATA = safe('data.js reads',
    () => fs.readFileSync(path.join(ROOT, 'src/modules/maintenance/data.js'), 'utf8')) || '';
  /* setVerified names ONE row. That is the whole of point 4: nothing had to
     change for it, and a writer that started verifying by plot or by week
     would take the two approvals back into one. */
  ok('setVerified writes one record by its id',
     /export function setVerified\(id, who\)/.test(DATA)
       && /writeVerification\(\s*\n?\s*id,/.test(DATA));
  const MOD = safe('MaintenanceModule.jsx reads',
    () => fs.readFileSync(path.join(ROOT, 'src/modules/maintenance/MaintenanceModule.jsx'), 'utf8')) || '';
  ok('and the conductor verifies a record, never a plot',
     /source\.setVerified\(rec\.id,/.test(MOD));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

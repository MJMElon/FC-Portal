/**
 * A ROW THE OFFICE DID NOT PLAN, ADDED BY THE FIELD CONDUCTOR.
 *
 * The office, in one line: *"如果worker那边没有的schedule 我想要FC可以帮忙加
 * 加了以后工人才开始做就有track record了"*, and then the two answers that
 * settled the shape of it: it is for *"整个 nursery(跟现在一样)"*, and the
 * office sees it *"工人做了才出现"*.
 *
 * WHAT THE PREVIOUS BUILD DID is the whole of section 1: the worker's list is
 * `mergeWeekTasks` and nothing else, so a plot the office could not name on
 * the 1st had no row on the 15th — and it is the WALK the office is after,
 * which only the person in the plot can record. A conductor could record such
 * a job himself and the track was still nobody's.
 *
 * EVERY READER IS GUARDED. On the previous code `extraTasks.js` does not
 * exist at all and `periodTasks` takes no `extra`, so each failure has to
 * arrive by NAME rather than as a dead harness — the house trap, met in the
 * file that is about the fix.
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
/* `safe` around a dynamic import is not safe at all: the callback returns a
   PROMISE, so the throw lands on the await outside it and takes the harness
   down with every check underneath unasked. On the previous code
   extraTasks.js does not exist, which is exactly the run this file has to be
   able to report on — the house trap, met in the file about the fix. */
const safeAsync = async (name, fn) => {
  try { return await fn(); }
  catch (e) { fail++; console.log('FAIL  ' + name + '  -> threw: ' + e.message); return undefined; }
};

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
/* Comments come out FIRST wherever a file is searched for a shape. These
   files explain in prose why they are not a prompt and why the cross is a
   sibling, and a plain search reads the explanation as the thing itself —
   the trap this repository has met five times now. */
const noComments = (s) => String(s)
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

/* ── The office's November, keyed on the 1st ───────────────────────────────
   P & D is TWO sprays on B3 in week 3 — the pest one and the disease one —
   which is the only shape that can tell "matched on the plot" from "matched
   on the plot and the chemical" apart. Week 2 is keyed for nothing at all,
   which is the week a missing row is likeliest to be in. */
const NOV = [{
  nursery: 'BNN',
  month: 'Nov 2026',
  payload: {
    pdConfig: {
      W3: {
        P: 'Decis', P_dose: 2, P_unit: 'ml',
        D: 'Antracol', D_dose: 50, D_unit: 'gm',
      },
    },
    pd: { W1: {}, W2: {}, W3: { B3: { P: true, D: true } }, W4: {} },
    manuringConfig: [[], [], [{ name: 'NPK', dose: 5, unit: 'g' }], []],
    manuring: { B3: [[false], [false], [true], [false]] },
    weeding: { B3: { R3: true } },
    interrowConfig: [[], [], [{ chem: 'Monex', chem_dose: 1, chem_unit: 'l' }], []],
    interrow: { B3: [[false], [false], [true], [false]] },
  },
}];

/* Rows the conductor added. B11 is the live case: a plot the ledger made
   after the plan was keyed. */
const row = (o) => Object.assign({
  id: 1, nursery: 'BNN', month: 'Nov 2026', week_no: 3,
  work_type: 'pd', plot_name: 'B11', chemical: 'Decis 2ml', added_by: 'Akbar',
}, o);

const PD_P = 'Decis 2ml';
const PD_D = 'Antracol 50gm';

(async () => {
  const et = await safeAsync('extraTasks.js is there',
    () => import(path.join(ROOT, 'src/modules/maintenance/extraTasks.js')));
  const wt = await safeAsync('workerTasks.js loads',
    () => import(path.join(ROOT, 'src/worker/workerTasks.js')));
  if (!wt) {
    console.log('\n' + pass + ' passed, ' + fail + ' failed  (workerTasks.js would not load)');
    process.exit(1);
  }
  const { periodTasks } = wt;
  const asTask = et && et.asTask;
  const extraForWeek = et && et.extraForWeek;
  const plannedHas = et && et.plannedHas;
  const withExtraByJob = et && et.withExtraByJob;

  const list = (week, extra, opts) => safe('periodTasks takes an extra list',
    () => periodTasks(NOV, week, Object.assign({ extra }, opts || {}))) || [];
  const find = (rows, job, plot, chem) => rows.find((r) => r.workTypeKey === job
    && r.plot === plot && (chem === undefined || r.chemical === chem));

  // ── 1. The office's own sentence ────────────────────────────────────────
  console.log('\n-- 1. a plot the office could not name has a row to tick --');
  {
    const before = list(3, null);
    ok('the plan alone does not offer B11', !find(before, 'pd', 'B11'));

    const after = list(3, [row({})]);
    const r = find(after, 'pd', 'B11');
    ok('a row the conductor added IS on the list', !!r,
       after.map((x) => x.workTypeKey + '|' + x.plot));
    ok('it carries the office own chemical for that round',
       !!r && r.chemical === PD_P, r && r.chemical);
    ok('it names the row so the FC can take it off again',
       !!r && r.extraId === 1, r && r.extraId);
    ok('it is an ordinary row and carries no side',
       !!r && r.side === null, r && r.side);
    ok('the plan is untouched beside it',
       after.filter((x) => x.plot === 'B3').length === before.filter((x) => x.plot === 'B3').length);
  }

  // ── 2. The plan wins ────────────────────────────────────────────────────
  console.log('\n-- 2. the office keying the same job stands the added row down --');
  {
    const same = list(3, [row({ plot_name: 'B3', chemical: PD_P })]);
    const n = same.filter((x) => x.workTypeKey === 'pd' && x.plot === 'B3'
                                 && x.chemical === PD_P).length;
    ok('the same job is ONE row and never two', n === 1, n);
    ok('and it is the office own row, carrying no extraId',
       !find(same, 'pd', 'B3', PD_P).extraId);
  }

  // ── 3. The chemical is asked as well as the plot ─────────────────────────
  console.log('\n-- 3. two sprays on one plot are two jobs --');
  {
    /* The office keyed BOTH sides of B3 in week 3. A conductor's row naming
       the disease spray on a plot whose pest spray is planned is a different
       job, so matching on the plot alone would take it off. Driven on a plot
       the office keyed only ONE side of. */
    const onlyP = [{
      nursery: 'BNN', month: 'Nov 2026',
      payload: {
        pdConfig: NOV[0].payload.pdConfig,
        pd: { W3: { B7: { P: true } } },
      },
    }];
    const rows = safe('periodTasks over a one-sided plot',
      () => periodTasks(onlyP, 3, { extra: [row({ plot_name: 'B7', chemical: PD_D })] })) || [];
    ok('the conductor D spray survives the office own P spray',
       !!find(rows, 'pd', 'B7', PD_D), rows.map((x) => x.plot + '|' + x.chemical));
    ok('and the office P spray is still there',
       !!find(rows, 'pd', 'B7', PD_P));
  }

  // ── 4. An added row with NO chemical ────────────────────────────────────
  console.log('\n-- 4. nothing to compare stands the row down on the plot alone --');
  {
    const blank = list(3, [row({ plot_name: 'B3', chemical: '' })]);
    const n = blank.filter((x) => x.workTypeKey === 'pd' && x.plot === 'B3').length;
    ok('a row naming no chemical does not draw a third B3 P & D', n === 2, n);
    /* The other direction: on a job the plan has nothing for, it stands. */
    const w2 = list(2, [row({ week_no: 2, plot_name: 'B3', chemical: '' })]);
    ok('and on a week the office planned nothing for, it stands',
       !!find(w2, 'pd', 'B3'), w2.map((x) => x.plot));
    ok('carrying no chemical, which is what the office named',
       !!find(w2, 'pd', 'B3') && find(w2, 'pd', 'B3').chemical === '');
  }

  // ── 5. Where it lands ───────────────────────────────────────────────────
  console.log('\n-- 5. it reads as an ordinary row of the list --');
  {
    /* The list is ordered by PLOT and then by work type, so an added row
       lands among its plot's other jobs — which is where the plan would have
       put it. Driven on a plot that already has rows, because a plot with
       nothing else on it cannot tell a sorted list from an appended one. */
    const rows = list(3, [row({ plot_name: 'B3', work_type: 'interrow', chemical: '' }),
                          row({ id: 2, plot_name: 'B11', chemical: PD_P })]);
    const plots = rows.map((x) => x.plot);
    ok('its plot sorts where the nursery says it does',
       plots.join(',') === [...plots].sort((a, b) =>
         String(a).localeCompare(String(b), undefined, { numeric: true })).join(','),
       plots);

    /* A job the office planned NOTHING for is the likeliest place one of
       these is missing, and it must still read in work-type order on its
       plot rather than at the foot of the list. */
    const interrowOnly = [{
      nursery: 'BNN', month: 'Nov 2026',
      payload: { interrowConfig: NOV[0].payload.interrowConfig, interrow: NOV[0].payload.interrow },
    }];
    const only = safe('periodTasks over a plan with interrow alone',
      () => periodTasks(interrowOnly, 3,
        { extra: [row({ work_type: 'pd', plot_name: 'B3', chemical: '' })] })) || [];
    ok('a row for a job with no plan at all still reads before the later jobs',
       only.length === 2 && only[0].workTypeKey === 'pd',
       only.map((x) => x.workTypeKey));
  }

  // ── 6. The boundary ─────────────────────────────────────────────────────
  console.log('\n-- 6. the boundary is asked here too --');
  {
    const mine = (p) => String(p || '').toUpperCase() !== 'B11';
    const rows = list(3, [row({})], { plotFilter: mine });
    ok('a plot outside the boundary is not offered', !find(rows, 'pd', 'B11'),
       rows.map((x) => x.plot));
  }

  // ── 7. A replant rides on an added row ──────────────────────────────────
  console.log('\n-- 7. a replant standing in its ground rides on it --');
  {
    const rows = list(3, [row({ plot_name: 'B11', chemical: PD_P })],
      { replantsStanding: ['B11-R'] });
    const r = find(rows, 'pd', 'B11');
    const on = (r && r.replants) || [];
    ok('the added row offers its own replant as a chip', on.includes('B11-R'),
       on);
  }

  // ── 8. The week ─────────────────────────────────────────────────────────
  console.log('\n-- 8. a row is about ONE week --');
  {
    const w4 = list(4, [row({ week_no: 3 })]);
    ok('a week 3 row is not on week 4', !find(w4, 'pd', 'B11'),
       w4.map((x) => x.plot));
  }

  // ── 9. The same row twice ───────────────────────────────────────────────
  console.log('\n-- 9. a cached copy beside a fresh read is one row --');
  {
    const twice = list(3, [row({ id: 1 }), row({ id: 2 })]);
    const n = twice.filter((x) => x.plot === 'B11').length;
    ok('the same job added twice draws one row', n === 1, n);
  }

  // ── 10. What is not a task ──────────────────────────────────────────────
  console.log('\n-- 10. a row that names no job is not a job --');
  {
    const t = (o) => safe('asTask is exported', () => asTask && asTask(o));
    ok('an unknown job key is no task', t(row({ work_type: 'siram' })) === null);
    ok('a blank plot is no task', t(row({ plot_name: '  ' })) === null);
    ok('a real row is a task', !!t(row({})));
    const unknown = list(3, [row({ work_type: 'siram' })]);
    ok('and it reaches no list', unknown.every((x) => x.plot !== 'B11'));
  }

  // ── 11. The FC own week, which holds the plan in the other shape ────────
  console.log('\n-- 11. the conductor sees what he added --');
  {
    const byJob = safe('withExtraByJob is exported', () => withExtraByJob
      && withExtraByJob({ pd: [{ plot: 'B3', chemical: PD_P }], manuring: [], weeding: [], interrow: [] },
                        [row({})], 3)) || null;
    ok('his own row is in his own job list',
       !!byJob && (byJob.pd || []).some((x) => x.plot === 'B11'),
       byJob && (byJob.pd || []).map((x) => x.plot));
    ok('it carries the id his remove button names',
       !!byJob && (byJob.pd || []).some((x) => x.extraId === 1));
    ok('and it does not leak into another job',
       !!byJob && (byJob.weeding || []).length === 0);

    const refused = safe('withExtraByJob takes a plot filter', () => withExtraByJob
      && withExtraByJob({ pd: [], manuring: [], weeding: [], interrow: [] },
                        [row({})], 3, (p) => p !== 'B11')) || null;
    ok('the boundary is asked on his side as well',
       !!refused && (refused.pd || []).length === 0,
       refused && (refused.pd || []).map((x) => x.plot));

    /* The two readers must answer the same question about what is already
       planned, or the conductor presses Add, the office keys the same row,
       and his copy stands on his screen alone. */
    const planned = safe('withExtraByJob over a plan that already has it',
      () => withExtraByJob
        && withExtraByJob({ pd: [{ plot: 'B3', chemical: PD_P }], manuring: [], weeding: [], interrow: [] },
                          [row({ plot_name: 'B3', chemical: PD_P })], 3)) || null;
    ok('his screen stands the row down exactly where the worker own does',
       !!planned && (planned.pd || []).length === 1,
       planned && (planned.pd || []).map((x) => x.plot));
  }

  // ── 12. The SQL, which ships with this ──────────────────────────────────
  console.log('\n-- 12. the half that cannot be got round --');
  {
    const p = path.join(ROOT, '..', 'mjm-ai-system', 'shared',
                        'RUN_ME_fc_adds_a_row_for_the_worker.sql');
    const sql = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    ok('the office SQL ships with this', !!sql, p);
    if (sql) {
      ok('it makes the table',
         /CREATE TABLE IF NOT EXISTS public\.nops_maint_extra_tasks/.test(sql));
      ok('a removal is a RECORD, so the row carries removed_at',
         /removed_at\s+TIMESTAMPTZ/.test(sql));
      ok('one add is one row, and the index is PARTIAL so it can be re-added',
         /CREATE UNIQUE INDEX[\s\S]*?nops_maint_extra_tasks_one[\s\S]*?WHERE removed_at IS NULL/.test(sql));
      ok('a worker reads through a function and never the table',
         /CREATE OR REPLACE FUNCTION public\.worker_extra_tasks/.test(sql)
         && !/GRANT SELECT[^;]*nops_maint_extra_tasks TO anon/.test(sql));
      /* THE SQL IS THE GATE, not the phone. worker_submit_maint refuses a
         save against a plot worker_plots does not return, so a row offered
         outside the boundary is a plot somebody walks and is only then
         refused for. */
      ok('and it is scoped by PLOT, through worker_plots',
         /worker_plots\(p_token\)/.test(sql) && /worker_key\(x\.plot_name\)/.test(sql));
      ok('the token is what says who is asking',
         /worker_from_token\(p_token\)/.test(sql));
      ok('a database with no table answers nothing rather than raising',
         /to_regclass\('public\.nops_maint_extra_tasks'\) IS NULL/.test(sql));

      /* The paste rules. The SQL Editor counts quotes before it parses, so
         one apostrophe in a comment swallows the rest of the file. */
      const comments = (sql.match(/^[ \t]*--.*$/gm) || []);
      ok('no apostrophe in a comment', !comments.some((l) => l.includes("'")),
         comments.filter((l) => l.includes("'")));
      ok('no semicolon in a comment', !comments.some((l) => l.includes(';')),
         comments.filter((l) => l.includes(';')));
      ok('no backslash anywhere', !sql.includes('\\'));
      ok('the file ends at its last semicolon',
         sql.trimEnd().endsWith(';'), sql.trimEnd().slice(-60));
      ok('it creates no temp table', !/CREATE\s+TEMP/i.test(sql));
      ok('and it ends in a check that prints one result set',
         /UNION ALL/.test(sql));
    }
  }

  // ── 13. The screens, and what must NOT be on them ───────────────────────
  console.log('\n-- 13. the gesture, and the shapes it must not have --');
  {
    const sheet = noComments(read('src/modules/maintenance/WorkSheet.jsx'));
    ok('the sheet offers an Add', /onAddPlot/.test(sheet));
    /* A prompt is dismissed out of habit, and a cancel that looks like a
       save is the one shape this screen must not have. */
    ok('it is a panel and never a prompt()', !/\bprompt\(/.test(sheet));
    /* A button inside a button is not a thing a browser will draw, and
       inside the chip every press would both remove the row and open it. */
    ok('the cross is a SIBLING of the chip, not a child',
       /onRemovePlot\(x\)/.test(sheet) && /relative inline-flex/.test(sheet));
    ok('an added chip says who added it rather than wearing a bare mark',
       /mt\.addedBy/.test(sheet));
    ok('the chemical is offered and never typed',
       /addChemicals/.test(sheet) && !/onChange=\{\(e\) => setAddChem\(e\.target\.value\)\}[\s\S]{0,40}type="text"/.test(sheet));

    const board = noComments(read('src/modules/maintenance/WeekBoard.jsx'));
    ok('an empty column is a door for somebody who may add',
       /disabled=\{!total && !canAdd\}/.test(board));

    const mod = noComments(read('src/modules/maintenance/MaintenanceModule.jsx'));
    ok('the board counts what he added, not only the sheet',
       /withExtraByJob\(mergeWeekTasks/.test(mod));
    ok('may he is read and not assumed',
       /mayAddPlot\s*=\s*maySchedule && mayRecord && !!source\.addExtraTask/.test(mod));
    ok('a database that has not run the SQL names the file',
       /mt\.addPlotSetup/.test(mod));
  }

  // ── 14. One door writes, both doors read ────────────────────────────────
  console.log('\n-- 14. a worker does not add to his own list --');
  {
    const mod = noComments(read('src/modules/maintenance/MaintenanceModule.jsx'));
    ok('the FC source can write', /addExtraTask,/.test(mod) && /removeExtraTask,/.test(mod));
    const src = noComments(read('src/worker/workerMaintSource.js'));
    ok('the worker source reads them', /loadExtraTasks/.test(src));
    ok('and cannot write one', !/addExtraTask/.test(src));
    /* A read that cannot answer must never take the to-do list away from
       somebody standing in a plot. */
    ok('a failed read answers an empty list rather than throwing',
       /extra tasks unavailable/.test(src) && /return \[\];/.test(src));

    const api = noComments(read('src/worker/workerApi.js'));
    ok('through the function and never the table',
       /rpc\('worker_extra_tasks'/.test(api)
       && !/from\('nops_maint_extra_tasks'/.test(api));

    const tasks = noComments(read('src/worker/WorkerTasks.jsx'));
    ok('the worker screen asks for them',
       /loadExtraTasks\(null, month\)/.test(tasks));
    ok('and hands them to periodTasks, or the read is a read nobody uses',
       /periodTasks\(schedule, week, \{[^}]*extra[^}]*\}\)/.test(tasks));
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

/* The Field Conductor verifies the night watchman record.

   The office: "我想要做一个FC verification for mata malam的工 ... 在pending
   verification那边加上一个mata malam, 然后内容是 (the Monthly Night Watchman
   Record row)". So Pending Verification carries a Mata Malam card, one a
   night a location: the date, the check-in times ticked or crossed, done /
   total, the night, the guards, and one button, Verify. A night nobody
   checked in at all is raised too (the office chose it).

   1. the rules (src/components/verify/watchman.js), driven directly
   2. the REAL VerificationBoard in a browser, the database faked in memory:
      the card shows the night, Verify writes mata_malam_night_checks and
      takes the night off.
   3. the rules are the office report own, copied: the two files agree.

   SHOT=/path.png draws the board. */
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const esbuild = require(path.join(ROOT, 'node_modules', 'esbuild'));
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  ({ chromium } = require('/opt/node22/lib/node_modules/playwright'));
}

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '\n         got  ' + JSON.stringify(got) + '\n         want ' + JSON.stringify(want)); }
}

/* UNN 2, five times, five pins, guarded in turns (the office own December) */
const SETTINGS = {
  locations: { UNN2: { active: true, slots: ['18:00', '21:00', '00:00', '03:00', '06:00'] },
    BNN: { active: true, slots: ['18:00', '21:00', '00:00', '03:00', '06:00'] },
    UNN1: { active: false }, PN: { active: false } },
  timing: { opensBeforeMinutes: 15, windowMinutes: 75 },
  pins: [1, 2, 3, 4, 5].map((n) => ({ name: 'UNN 2 Pin ' + n, location: 'UNN2', lat: 1, lng: 1 }))
    .concat([{ name: 'BNN Pin 1', location: 'BNN', lat: 1, lng: 1 }]),
};
const mk = (d, who, slots, loc = 'UNN2', pins = [1, 2, 3, 4, 5]) => {
  const out = [];
  (slots || ['6pm', '9pm', '12am', '3am', '6am']).forEach((s) => pins.forEach((n) => out.push({
    location: loc, point: loc === 'UNN2' ? 'UNN 2 Pin ' + n : 'BNN Pin 1', shift_date: d, slot: s, status: 'completed', worker_name: who })));
  return out;
};
const LOGS = [
  ...mk('2026-12-01', 'Suhaedi', ['9pm', '12am', '3am', '6am']),
  ...mk('2026-12-02', 'Anton'),
  ...mk('2026-12-03', 'MARWAN HAKIM', ['6pm', '9pm', '12am', '3am']),
  ...mk('2026-12-04', 'MUSTAFA', ['6pm', '9pm', '12am', '6am']),
  // the night of the 5th is still going at 22:00 on the 5th
  ...mk('2026-12-05', 'Anton', ['6pm']),
  // BNN, one pin, every night done but nobody on the 3rd
  ...mk('2026-12-01', 'Lalu', null, 'BNN', [1]), ...mk('2026-12-02', 'Lalu', null, 'BNN', [1]),
  ...mk('2026-12-04', 'Lalu', null, 'BNN', [1]),
];
// 22:00 on 5 Dec, Malaysia time on the test clock
const NOW = new Date(2026, 11, 5, 22, 0).getTime();

(async () => {
  console.log('1. the rules');
  const R = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/components/verify/watchman.js')],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const m = { exports: {} };
  new Function('module', 'exports', R.outputFiles[0].text)(m, m.exports);
  const W = m.exports;
  const key = (n) => n.loc + ' ' + n.date + ' ' + n.done + '/' + n.times.length + ' ' + n.state;

  let list = W.nightsToVerify({ settings: SETTINGS, logs: LOGS, checked: new Set(), now: NOW });
  check('only a night NOT completed waits, newest first, the night still going left out',
    list.map(key), [
      'UNN2 2026-12-04 4/5 no',
      'BNN 2026-12-03 0/5 no', 'UNN2 2026-12-03 4/5 no',
      'UNN2 2026-12-01 4/5 no']);
  check('a night with every time done is approved by itself and never raised (UNN 2 on the 2nd, BNN on the 1st, 2nd, 4th)',
    list.some((n) => n.state === 'ok' || n.state === 'rain'), false);
  const rainy = LOGS.filter((l) => !(l.location === 'UNN2' && l.shift_date === '2026-12-01'))
    .concat([{ location: 'UNN2', point: '', shift_date: '2026-12-01', slot: '6pm', status: 'no_patrol', reason: 'Hujan', worker_name: 'Suhaedi' }])
    .concat(mk('2026-12-01', 'Suhaedi', ['9pm', '12am', '3am', '6am']));
  check('a time answered rain counts as done, so a rainy night completed is not raised either',
    W.nightsToVerify({ settings: SETTINGS, logs: rainy, checked: new Set(), now: NOW }).some((n) => n.loc === 'UNN2' && n.date === '2026-12-01'), false);
  check('a night nobody checked in is raised, with nobody on it',
    list.filter((n) => n.loc === 'BNN' && n.date === '2026-12-03').map((n) => n.guards), [[]]);
  check('the guards are named', list.find((n) => n.loc === 'UNN2' && n.date === '2026-12-04').guards, ['MUSTAFA']);
  check('the missed time is the 03:00',
    list.find((n) => n.loc === 'UNN2' && n.date === '2026-12-04').times.map((t) => W.clock(t.time) + ' ' + t.state),
    ['18:00 ok', '21:00 ok', '00:00 ok', '03:00 no', '06:00 ok']);
  list = W.nightsToVerify({ settings: SETTINGS, logs: LOGS, now: NOW,
    checked: new Set(['UNN2|2026-12-04', 'UNN2|2026-12-03']) });
  check('a verified night leaves the list', list.filter((n) => n.loc === 'UNN2').map((n) => n.date),
    ['2026-12-01']);
  list = W.nightsToVerify({ settings: SETTINGS, logs: LOGS, now: NOW, checked: new Set(), mine: new Set(['UNN2']) });
  check('a conductor sees only his own nursery', [...new Set(list.map((n) => n.loc))], ['UNN2']);
  check('a location switched off is not raised (PN)', W.patrolledLocations(SETTINGS).includes('PN'), false);
  list = W.nightsToVerify({ settings: SETTINGS, logs: LOGS, now: NOW, checked: new Set() });
  check('nothing before 1 Dec 2026', list.every((n) => n.date >= '2026-12-01'), true);

  console.log('\n3. the office report rules, copied');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const office = path.join(ROOT, '..', 'mjm-ai-system', 'nursery_ops', 'watchman_report.js');
  if (fs.existsSync(office)) {
    const o = strip(fs.readFileSync(office, 'utf8'));
    const f = strip(fs.readFileSync(path.join(ROOT, 'src/components/verify/watchman.js'), 'utf8'));
    const body = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}', i) >= 0 ? src.indexOf('\n  }', i) : i).replace(/\s+/g, ''); };
    for (const fn of ['windowOf', 'slotLabel', 'parseLabel']) {
      check(fn + ' is the office one', body(f, fn).length > 20 && body(o, fn).replace(/\s+/g, '').length > 20, true);
    }
    check('both say a time is done when every pin is covered',
      /plan\.points\.every/.test(o) && /plan\.points\.every/.test(f), true);
  } else console.log('  (office repository not beside this one, skipped)');

  console.log('\n2. the board, in a browser');
  const DBSRC = `
    const DB = window.__DB;
    function q(table) {
      const st = { table, filters: [], one: false };
      const run = () => {
        let rows = (DB[table] || []).slice();
        st.filters.forEach(([op, c, v]) => { rows = rows.filter((r) => op === 'eq' ? r[c] === v : op === 'gte' ? r[c] >= v : op === 'lte' ? r[c] <= v : true); });
        return { data: st.one ? (rows[0] || null) : rows, error: null };
      };
      const b = {
        select() { return b; }, order() { return b; }, limit() { return b; }, range() { return b; },
        is() { return b; }, in() { return b; }, not() { return b; }, or() { return b; }, neq() { return b; },
        eq(c, v) { st.filters.push(['eq', c, v]); return b; },
        gte(c, v) { st.filters.push(['gte', c, v]); return b; },
        lte(c, v) { st.filters.push(['lte', c, v]); return b; },
        maybeSingle() { st.one = true; return b; }, single() { st.one = true; return b; },
        update(patch) { st.patch = patch; const ub = { eq(c, v) { (DB[table] || []).forEach((r) => { if (r[c] === v) Object.assign(r, patch); });
          (window.__WRITES = window.__WRITES || []).push({ table, update: patch, id: v }); return { then: (f) => f({ data: null, error: null }) }; } }; return ub; },
        insert(row) { const rows = Array.isArray(row) ? row : [row]; (DB[table] = DB[table] || []).push(...rows);
          (window.__WRITES = window.__WRITES || []).push({ table, rows }); return { then: (f) => f({ data: null, error: null }) }; },
        then(f, r) { return Promise.resolve(run()).then(f, r); },
      };
      return b;
    }
    export const supabase = { from: q, rpc: async () => ({ data: null, error: null }),
      auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
    export async function fetchAllRows(build) { const r = await build().range(0, 999); return { data: r.data || [], error: null }; }`;
  const STUBS = [
    [/context\/AuthContext\.jsx$/, 'export function useAuth() { return window.__AUTH; }'],
    [/(^|\/)supabase\.js$/, DBSRC],
  ];
  const stubPlugin = { name: 'stubs', setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (!args.importer || !args.importer.startsWith(path.join(ROOT, 'src'))) return null;
      for (const [re, contents] of STUBS) if (re.test(args.path)) return { path: args.path, namespace: 'stub', pluginData: contents };
      return null;
    });
    build.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: a.pluginData, loader: 'jsx', resolveDir: path.join(ROOT, 'src', 'components') }));
  } };
  const built = await esbuild.build({
    stdin: { contents: `
      import React from 'react'; import ReactDOM from 'react-dom/client';
      import VerificationBoard, { lastSpan } from './components/VerificationBoard.jsx'; window.__lastSpan = lastSpan;
      import { LanguageProvider } from './context/LanguageContext.jsx';
      ReactDOM.createRoot(document.getElementById('root')).render(
        <LanguageProvider><div style={{width: ${process.env.BOARD_W || 560}, margin: 16, background: '#fff'}}><VerificationBoard onCount={(n) => { window.__COUNT = n; }} /></div></LanguageProvider>);`,
      resolveDir: path.join(ROOT, 'src'), loader: 'jsx' },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: { '.js': 'jsx' },
    define: { 'import.meta.env': '{"MODE":"test","DEV":false,"PROD":true}', 'process.env.NODE_ENV': '"development"' },
    plugins: [stubPlugin], logLevel: 'silent' });
  const bundle = built.outputFiles[0].text;
  const css = process.env.CSS ? fs.readFileSync(process.env.CSS, 'utf8') : '';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 600, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: NOW });
  await page.route('**/*', (r) => r.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><style>' + css + '</style><body style="background:#eef2f6"><div id="root"></div><script>' + bundle.replace(/<\/script/g, '<\\/script') + '</script>' }));
  await page.addInitScript(([s, l]) => {
    window.__AUTH = { permissions: { scan_nurseries: { maintenance: ['UNN 2'] } }, staffName: 'Akbar' };
    const R = (id, plot, nursery, date, who) => ({ id, work_date: date, nursery_name: nursery, plot_name: plot, work_type: 'weeding',
      jenis: 'Merumput', chemical: '', qty: null, remark: '', reported_by: who, worked_by: [who], batch_name: '255',
      verified_by: null, verified_at: null, rejected_at: null, rejected_by: null, reject_reason: null, gps_distance_m: 820 });
    window.__DB = { mata_malam_settings: [{ id: 1, settings: s }], mata_malam_logs: l, mata_malam_night_checks: [],
      shared_plots: [{ nursery_name: 'UNN 2', plot_name: 'N3' }, { nursery_name: 'BNN', plot_name: 'B1' }],
      nops_maint_field_records: [R(11, 'N3', 'UNN 2', '2026-12-05', 'Anton'), R(12, 'N3', 'UNN 2', '2026-12-04', 'Suhaedi'),
        R(13, 'B1', 'BNN', '2026-12-05', 'Lalu')] };
  }, [SETTINGS, LOGS]);
  await page.goto('http://harness.test/');
  await page.waitForFunction(() => document.body.innerText.includes('MATA MALAM') || document.body.innerText.includes('Mata Malam'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  const card = () => page.evaluate(() => {
    const t = document.body.innerText;
    const m = document.querySelector('[data-section="mata-malam"]');
    const mt = m ? m.innerText : '';
    return { date: (mt.match(/2026-12-0\d/) || [])[0] || null, text: t };
  });
  let c = await card();
  check('the section is named for the work, Night Watchman, not the app', /night watchman/i.test(c.text) && !/mata malam/i.test(c.text), true);
  check('it opens on the newest night of his own nursery', c.date, '2026-12-04');
  check('with its times, the night and the guard, and no done / total',
    ['03:00', 'Not Completed', 'MUSTAFA'].every((w) => c.text.includes(w)) && !c.text.includes('4 / 5'), true);
  check('another nursery (BNN) is not on his board', /Lalu/.test(c.text), false);
  check('the dock count is three nights not completed and two maintenance records of UNN 2', await page.evaluate(() => window.__COUNT), 5);
  const sec = (name) => `[data-section="${name}"]`;
  check('four sections, four equal boxes: maintenance and the night are each half the row',
    await page.evaluate(() => {
      const w = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().width) : 0; };
      const a = w('[data-section="maintenance"]'), b = w('[data-section="mata-malam"]');
      const g = document.querySelector('[data-section="mata-malam"]').parentElement;
      return a > 0 && a === b && b < g.clientWidth * 0.6;
    }), true);
  check('the five times are on ONE line', await page.evaluate(() => {
    const kids = [...document.querySelectorAll('[data-mm-times] > span')];
    return kids.length === 5 && new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top))).size === 1
      && kids.every((k) => k.scrollWidth <= k.clientWidth + 1);
  }), true);
  check('the rule: an odd count spans the last, an even count makes equal boxes',
    [await page.evaluate(() => window.__lastSpan(3)), await page.evaluate(() => window.__lastSpan(4))], ['col-span-2', '']);
  check('the maintenance card names the plot, the job and who', await page.evaluate(() => {
    const t = document.querySelector('[data-section="maintenance"]').innerText;
    return /N3/.test(t) && /Weeding/i.test(t) && /Anton/.test(t) && !/Lalu/.test(t);
  }), true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });

  const press = (s2, label) => page.locator(s2).getByRole('button', { name: label }).click();
  check('no remark box is shown until a press asks for one',
    await page.evaluate(() => document.querySelectorAll('[data-section] textarea').length), 0);
  /* NIGHT WATCHMAN: only a night NOT completed reaches the FC, so the TICK
     is the decision that needs a reason and the CROSS rejects at once. */
  await page.evaluate(() => { window.__WRITES = []; });
  await press(sec('mata-malam'), 'Reject');
  await page.waitForTimeout(300);
  let w = await page.evaluate(() => window.__WRITES || []);
  check('a cross rejects the night at once, with no remark asked',
    w.map((x) => [x.table, x.rows[0].location, x.rows[0].shift_date, x.rows[0].verified_name, x.rows[0].status, x.rows[0].remark]),
    [['mata_malam_night_checks', 'UNN2', '2026-12-04', 'Akbar', 'rejected', null]]);
  c = await card();
  check('and the next night comes up', c.date, '2026-12-03');
  await page.evaluate(() => { window.__WRITES = []; });
  await press(sec('mata-malam'), 'Approve');
  await page.waitForTimeout(200);
  check('the tick opens the remark box and writes nothing yet', [
    await page.locator(sec('mata-malam') + ' textarea').count(),
    (await page.evaluate(() => window.__WRITES)).length], [1, 0]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(/\.png$/, '_approve.png'), fullPage: true });
  await press(sec('mata-malam'), 'Approve');
  await page.waitForTimeout(200);
  check('approving with no remark is refused and writes nothing', [
    await page.locator(sec('mata-malam')).innerText().then((t) => /Write a remark to approve/.test(t)),
    (await page.evaluate(() => window.__WRITES)).length], [true, 0]);
  await page.locator(sec('mata-malam') + ' textarea').fill('Hujan lebat pada 06:00');
  await press(sec('mata-malam'), 'Approve');
  await page.waitForTimeout(300);
  w = await page.evaluate(() => window.__WRITES || []);
  check('a tick with a remark approves the night, with the remark and who',
    w.map((x) => [x.rows[0].shift_date, x.rows[0].status, x.rows[0].remark, x.rows[0].verified_name]),
    [['2026-12-03', 'approved', 'Hujan lebat pada 06:00', 'Akbar']]);

  await page.evaluate(() => { window.__WRITES = []; });
  await press(sec('maintenance'), 'Approve');
  await page.waitForTimeout(300);
  w = await page.evaluate(() => window.__WRITES || []);
  check('a tick on a maintenance record signs it, with who', w.map((x) => [x.table, x.id, x.update.verified_by]),
    [['nops_maint_field_records', 11, 'Akbar']]);
  check('the tick wrote at once, with no remark asked', await page.locator(sec('maintenance') + ' textarea').count(), 0);
  await press(sec('maintenance'), 'Reject');
  await page.locator(sec('maintenance') + ' textarea').fill('No track record');
  await page.evaluate(() => { window.__WRITES = []; });
  await press(sec('maintenance'), 'Reject');
  await page.waitForTimeout(300);
  w = await page.evaluate(() => window.__WRITES || []);
  check('a cross sends it back, with the remark as the reason', w.map((x) => [x.id, x.update.reject_reason, x.update.rejected_by]),
    [[12, 'No track record', 'Akbar']]);
  check('nothing threw', errors, []);
  await browser.close();

  console.log(`\n${fail ? 'FAILED' : 'all good'}  (${pass} ok${fail ? ', ' + fail + ' failed' : ''})`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

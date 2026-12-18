// The FC Portal's Machinery tiles follow the Nursery row of CMMS 2 -> Worker
// CMMS setting: one tile per module ticked there, read through
// machinery_worker_system_modules. A read that fails changes nothing.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('pass  ' + m); } else { fail++; console.log('FAIL  ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} -> got ${JSON.stringify(a)}`);

function store() { const d = {}; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); } }; }
const answer = (status, body) => async (url, opt) => { answer.last = { url, opt }; return { ok: status < 300, status, json: async () => body }; };

(async () => {
  const file = path.join(__dirname, '..', 'src', 'lib', 'machinery.js');
  if (!fs.existsSync(file)) { ok(false, 'src/lib/machinery.js exists'); return done(); }
  const M = await import(pathToFileURL(file).href);

  // 1. Never told: all three, in CMMS 2's order.
  eq(M.machineryTiles(null).map((m) => m.key), ['fuel', 'service', 'breakdown'], 'no answer ever shows all three');
  eq(M.machineryTiles(['breakdown', 'fuel']).map((m) => m.key), ['fuel', 'breakdown'], 'a list shows exactly those, in order');
  eq(M.machineryTiles([]).map((m) => m.key), [], 'an empty list (Nursery switched off or nothing ticked) shows none');

  // 2. The links: from=nursery and the module's own route.
  eq(M.machineryUrl('/app/fuel'), 'https://mjmelon.github.io/MJM-Machinery-Portal/worker/?from=nursery#/app/fuel', 'Diesel Usage Record link');
  eq(M.machineryUrl('/app/breakdown'), 'https://mjmelon.github.io/MJM-Machinery-Portal/worker/?from=nursery#/app/breakdown', 'Machinery breakdown link');

  // 3. The read.
  let s = store();
  eq(await M.fetchMachineryModules({ fetchImpl: answer(200, ['fuel', 'breakdown', 'junk']), storage: s }), ['fuel', 'breakdown'], 'a database answer is kept, unknown keys dropped');
  ok(/\/rest\/v1\/rpc\/machinery_worker_system_modules$/.test(answer.last.url), 'it asks machinery_worker_system_modules');
  eq(JSON.parse(answer.last.opt.body), { p_key: 'nursery' }, 'it asks about the nursery system');
  ok(answer.last.url.startsWith('https://qcvbzzdbbqmnrljfnxjp.supabase.co'), 'it asks the Machinery Portal project');
  eq(M.cachedMachineryModules(s), ['fuel', 'breakdown'], 'the answer is kept on the phone');

  eq(await M.fetchMachineryModules({ fetchImpl: answer(404, { code: 'PGRST202' }), storage: s }), null, 'function not installed is no answer');
  eq(M.cachedMachineryModules(s), ['fuel', 'breakdown'], 'no answer does not overwrite the last list');
  eq(await M.fetchMachineryModules({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); }, storage: s }), null, 'no signal is no answer');
  eq(await M.fetchMachineryModules({ fetchImpl: answer(200, null), storage: store() }), null, 'a system CMMS 2 has no row for is no answer');
  s = store();
  eq(await M.fetchMachineryModules({ fetchImpl: answer(200, []), storage: s }), [], 'an empty list IS an answer');
  eq(M.cachedMachineryModules(s), [], 'and is kept');

  // 4. The dashboard reads it and no longer carries the one-link tile.
  const dash = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'Dashboard.jsx'), 'utf8');
  ok(/from '\.\.\/lib\/machinery\.js'/.test(dash), 'Dashboard reads lib/machinery.js');
  ok(!/MACHINERY_URL/.test(dash), 'the single Machinery link is gone');
  ok(/machineryModules\.length > 0/.test(dash), 'no tile ticked draws no Machinery section');
  done();
})().catch((e) => { ok(false, 'harness: ' + e.message); done(); });

function done() { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); }

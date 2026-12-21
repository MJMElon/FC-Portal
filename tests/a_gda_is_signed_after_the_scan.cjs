
/* A GOODS DELIVERY ACKNOWLEDGMENT IS SIGNED OFF THE SCAN SCREEN.
 *
 * The office makes a GDA for a DO that was short (mjm-ai-system
 * operation/operation_gda.html). On this phone the order shows again, the
 * shortage is scanned as seals, and the GDA is signed with a car plate photo
 * and the customer signature. It is a record only.
 *
 * Run: node tests/a_gda_is_signed_after_the_scan.cjs
 */
'use strict';
const GDA = (() => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/modules/scan/gda.js'), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const store = {};
  const c = {
    supabase: {}, cacheGet: () => null, cacheSet: () => {}, navigator: { onLine: false }, console,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    jobs: [], PERMANENT: 'OUTBOX_PERMANENT', SKIP: 'OUTBOX_SKIP',
    looksOffline: (e) => /Failed to fetch/.test(String((e && e.message) || e)),
    atob: (b) => Buffer.from(b, 'base64').toString('binary'), Blob: class { constructor(p) { this.p = p; } }, Uint8Array,
  };
  c.queueJob = async (kind, payload) => { c.jobs.push({ kind, payload }); return 'u' + c.jobs.length; };
  require('vm').createContext(c);
  require('vm').runInContext(src + '\n;globalThis.__g={gdasByAL,gdaRoom,gdaLines,signGDA,sendGdaJob,pendingGDAs,GDA_JOB};', c);
  c.__g.ctx = c;
  return c.__g;
})();
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let failed = 0;
const fail = (m) => { console.log('FAIL  ' + m); failed++; };
const ok = (m) => console.log('ok    ' + m);
const is = (got, want, m) => (JSON.stringify(got) === JSON.stringify(want)
  ? ok(m)
  : fail(m + '  — got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want)));
const yes = (c, m) => (c ? ok(m) : fail(m));

const SRC = R('src/modules/scan/ScanModule.jsx');

/* ── THE REAL recordScan, lifted out of the shipped file ───────────────
   Everything it leans on is supplied below: the COUNTING halves come from
   the real store.js (same trick as a_seal_is_counted_once.cjs), and only
   the noises, the toast and React's setters are stubbed. */
function liftArrow(src, header, params) {
  const at = src.indexOf(header);
  if (at < 0) throw new Error('not in the shipped file: ' + header);
  /* The arrow's OWN opening bracket, not useCallback's -- starting at
     useCallback's would take a bracket this never closes. */
  const from = src.indexOf(params, at);
  if (from < 0) throw new Error('the arrow does not take ' + params);
  let depth = 0;
  for (let j = src.indexOf('{', from); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(from, j + 1);
  }
  throw new Error('unbalanced braces after ' + header);
}
const recordSrc = liftArrow(SRC, 'const recordScan = useCallback(', '(rawCode, opts)');

/* The real seal rule and the real store, both with their import lines cut
   away and loaded side by side -- store.js leans on sealNo/sealDigits, and
   a stub of those would be a second copy of the very rule under test. */
const strip = (f) => R(f).replace(/^import .*$/gm, '').replace(/^export /gm, '');
const store = strip('src/lib/sealRanges.js') + '\n' + strip('src/modules/scan/store.js')
  /* scanPoints.js rides beside store.js where it exists (the scan point of
     each seal, see that file) -- recordScan leans on markPoint and
     pointHolding, and a stub of them would be a second copy. */
  + (fs.existsSync(require('path').join(__dirname, '..', 'src/modules/scan/scanPoints.js')) ? '\n' + strip('src/modules/scan/scanPoints.js') : '');

const said = [];          // every flash the run put up
const sent = [];          // every row handed to the server
function build(card, allocs, gdas, issued) {
  const ctx = {
    console, Date, JSON, Math, Object, Set, Array, String, Number, Boolean,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    supabase: { from: () => ({ insert: async () => ({}), select: () => ({}) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(store, ctx);
  Object.assign(ctx, {
    DEDUPE_DEBOUNCE_MS: 800,
    OVER_REPEAT_MS: 1200,
    activeRef: { current: card },
    consentsRef: { current: [card] },
    sealAllocsRef: { current: allocs },
    lastCodeRef: { current: '' },
    lastTimeRef: { current: 0 },
    lastOverRef: { current: 0 },
    seenRef: { current: new Set() },
    progressRef: { current: {} },
    pointRef: { current: { id: 'sp-test', name: 'Test point' } },
    issuedOfRef: { current: () => issued || 0 },
    gdaRef: { current: gdas || {} },
    gdaRoom: GDA.gdaRoom,
    flash: (text, kind) => said.push({ text, kind }),
    t: (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''),
    beepDuplicate: () => {}, beepAlarm: () => {}, beepSuccess: () => {}, beepComplete: () => {},
    vibrate: () => {},
    setLastInfo: () => {},
    setProgress: (fn) => { ctx.progressRef.current = fn(ctx.progressRef.current); },
    saveScanRecord: async (id, al, code) => { sent.push(code); },
    findBarcodeElsewhere: async () => null,
    takeBackScan: () => {},
    labelOfConsent: () => 'another order',
    sealRangesText: () => '035190-035199',
    useCallback: (fn) => fn,
    numText: (n) => String(n),
  });
  vm.runInContext('globalThis.__rec = ' + recordSrc + ';', ctx);
  return { rec: vm.runInContext('__rec', ctx), ctx };
}

/* One consent for 5, with seals 035190-035199 allocated to it. */
const CARD = { id: 'c1', al_number: 'AL-1', customer: 'Tan', qty: 5, memberIds: ['c1'] };
const ALLOCS = [{ consent_id: 'c1', al_number: 'AL-1', start_no: 35190, end_no: 35199 }];


/* ── 1. The pure rules ─────────────────────────────────────────────── */
const ROWS = [
  { gda_number: 'GDA-DO-AL-102', al_number: 'AL-1', total_qty: 3, status: 'open', created_at: '2026-12-02' },
  { gda_number: 'GDA-DO-AL-101', al_number: 'AL-1', total_qty: 2, status: 'open', created_at: '2026-12-01' },
  { gda_number: 'GDA-DO-X01', al_number: 'X', total_qty: 9, status: 'signed', created_at: '2026-12-01' },
];
const by = GDA.gdasByAL(ROWS);
is(Object.keys(by), ['AL-1'], 'a signed GDA is not offered');
is(by['AL-1'].map((g) => g.gda_number), ['GDA-DO-AL-101', 'GDA-DO-AL-102'], 'the oldest open GDA is offered first');
is(GDA.gdaRoom(by['AL-1']), 5, 'the room is every open GDA of the order');
is(GDA.gdaRoom(undefined), 0, 'an order with none has no extra room');
const DO = { plot_1: 'B3', breed_1: 'AAR', batch_1: '250', qty_1: 100, plot_2: 'U4', breed_2: 'UPB', batch_2: '251', qty_2: 50 };
is(GDA.gdaLines({ lines: [{ line: 2, qty: 7 }] }, DO), [{ line: 2, plot: 'U4', breed: 'UPB', batch: '251', qty: 7 }],
   'a GDA line reads its plot, breed and batch off the DO line it names');

/* ── 2. A fully collected order takes the GDA seals and no more ─────── */
{
  const { rec } = build(CARD, ALLOCS, {}, 5);
  is(rec('035190', { typed: true }).key, 'scan.orderFull', 'with no GDA a fully collected order takes nothing');
}
{
  const { rec, ctx } = build(CARD, ALLOCS, { 'AL-1': [{ gda_number: 'GDA-DO-AL-101', total_qty: 2 }] }, 5);
  is(rec('035195', { typed: true }).ok, true, 'with a GDA of 2 the first seal is taken');
  is(rec('035196', { typed: true }).ok, true, 'and the second');
  is(rec('035197', { typed: true }).key, 'scan.orderFull', 'and the third is refused');
  is(ctx.progressRef.current.c1.unique, 2, 'two seals are counted for the GDA');
}

/* ── 3. Signing needs a photo and a signature, and NO line ────────── */
(async () => {
  const c = GDA;
  /* SIGNED WITH NO LINE: kept on the phone, sent when a line comes back */
  const src = R('src/modules/scan/gda.js');
  const X = c.ctx;
  const g = { gda_number: 'GDA-DO-X01', al_number: 'AL1', total_qty: 2 };
  let threw = null;
  try { await c.signGDA({ gda: g, sealRanges: [{ from: '035195', to: '035196' }], photoBase64: 'data:image/jpeg;base64,QUJD', sigDataUrl: 'data:image/png;base64,QUJD', staff: 'Amri' }); } catch (e) { threw = e; }
  is(threw ? threw.message : 'none', 'none', 'signing with NO line is not refused');
  is(X.jobs.length, 1, 'the signature and the photo go on the outbox');
  is(X.jobs[0].kind, c.GDA_JOB, 'as a GDA job');
  yes(!!c.pendingGDAs()['GDA-DO-X01'], 'the GDA is marked as waiting to sync');
  is(Object.keys(c.gdasByAL([])).length, 0, '(control) an empty list is empty');
  /* the sweep, with a line */
  const calls = [];
  X.supabase = {
    storage: { from: () => ({ upload: async (path) => { calls.push('up:' + path); return {}; }, getPublicUrl: (path) => ({ data: { publicUrl: 'https://x/' + path } }) }) },
    rpc: async (fn, a) => { calls.push('rpc:' + fn + ':' + a.p_gda); return { error: null }; },
  };
  const said = await c.sendGdaJob(X.jobs[0].payload, 'u1');
  is(said, undefined, 'the sweep sends it and the job is done');
  yes(calls.some((x) => x === 'rpc:gda_sign:GDA-DO-X01'), 'it is signed through gda_sign');
  yes(calls.filter((x) => x.startsWith('up:') && x.includes('_u1.')).length === 2, 'the two files are named after the job, so a retry writes the same files');
  yes(!c.pendingGDAs()['GDA-DO-X01'], 'and it is no longer waiting');
  /* a reply lost on the way back: already signed is done */
  X.supabase.rpc = async () => ({ error: { message: 'GDA_SIGNED: GDA-DO-X01 is already signed' } });
  is(await c.sendGdaJob(X.jobs[0].payload, 'u1'), undefined, 'a GDA already signed (lost reply) counts as sent');
  /* still no line: kept for the next sweep */
  X.supabase.rpc = async () => { throw new Error('Failed to fetch'); };
  let kept = null; try { await c.sendGdaJob(X.jobs[0].payload, 'u1'); } catch (e) { kept = e.message; }
  is(kept, 'Failed to fetch', 'a dropped line leaves it on the outbox');
  /* another refusal is kept and does not hold up the scans behind it */
  X.supabase.rpc = async () => ({ error: { message: 'permission denied' } });
  is(await c.sendGdaJob(X.jobs[0].payload, 'u1'), 'OUTBOX_SKIP', 'a refusal keeps it and moves on');
  yes(!!c.pendingGDAs()['GDA-DO-X01'].error, 'and says why');
  const ST = R('src/modules/scan/store.js');
  yes(/\[GDA_JOB\]:/.test(ST), 'the scan sweep sends queued GDAs, after the scans queued before them');
  yes(!/navigator\.onLine\) \{ setErr/.test(R('src/modules/scan/GdaModal.jsx')), 'the form no longer refuses with no line');
  yes(/rpc\('gda_sign'/.test(src), 'it signs through gda_sign and nothing else');
  yes(!/from\('shared_gda'\)\s*\.update/.test(src), 'the phone never writes the GDA row directly');
  const M = R('src/modules/scan/GdaModal.jsx');
  yes(/have !== need/.test(M), 'the seals scanned must be exactly the GDA quantity');
  yes(/if \(!photo\) missing\.push/.test(M) && /if \(!signed\) missing\.push/.test(M), 'the car plate photo and the signature are both compulsory');
  yes(/disabled=\{busy \|\| missing\.length > 0\}/.test(M) && /if \(busy \|\| missing\.length\) return;/.test(M), 'the button is greyed AND refuses in code');
  /* the list and the scanner */
  yes(/hasGDA\(c\)\);/.test(SRC), 'a card whose order has an open GDA stays on the list');
  yes(/const sessionQty = Math\.max\(0, consent\.qty - issuedQty\) \+ gdaQty;/.test(SRC), 'the scanner opens again for the GDA quantity');
  yes(/gdaQty > 0 && consent\.qty - issuedQty <= 0/.test(SRC), 'Issue DO is not offered for GDA seals on a collected order');
  yes(/data-gda-issue/.test(SRC), 'the scan screen offers Sign GDA');
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall green');
  process.exit(failed ? 1 : 0);
})();

/* A consent whose AL is Cancelled is not offered on the scan list
   (ABWST0 was cancelled and its seven consents were still there). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const ok = (m) => console.log('ok    ' + m);
const fail = (m) => { console.log('FAIL  ' + m); failed++; };
const yes = (c, m) => (c ? ok(m) : fail(m));
const strip = (f) => R(f).replace(/^import .*$/gm, '').replace(/^export /gm, '');
const LIB = strip('src/lib/sealRanges.js') + '\n' + strip('src/modules/scan/store.js');

function lib(supabase) {
  const ctx = { supabase, console, localStorage: { getItem: () => null, setItem() {} }, navigator: { onLine: true }, Set, Map, Date, Promise };
  for (const n of ['cacheGet', 'cacheSet', 'queueJob', 'listJobs', 'registerJobKind', 'removeJob', 'numText', 't']) ctx[n] = () => null;
  vm.createContext(ctx);
  vm.runInContext(LIB + '\nthis.L = { fetchConsents: typeof fetchConsents === "function" ? fetchConsents : null, isCancelledAL: typeof isCancelledAL === "function" ? isCancelledAL : null };', ctx);
  return ctx.L;
}

const CONSENTS = [
  { id: 'a', al_number: 'ABWST0', consent_qty: 2 },
  { id: 'b', al_number: 'ABWST0', consent_qty: 100 },
  { id: 'c', al_number: '2FD8C5', consent_qty: 9 },
];
function sb(alStatus, alError) {
  return {
    from: (t) => {
      const b = {
        select: () => b, order: () => b, in: () => b,
        limit: () => Promise.resolve({ data: CONSENTS, error: null }),
        then: (res) => Promise.resolve(t === 'shared_al_orders'
          ? (alError ? { data: null, error: { message: 'no' } } : { data: alStatus, error: null })
          : { data: CONSENTS, error: null }).then(res),
      };
      return b;
    },
  };
}

(async () => {
  let L;
  try { L = lib(sb([{ al_number: 'ABWST0', status: 'Cancelled' }, { al_number: '2FD8C5', status: 'Verified' }])); } catch (e) { fail('library does not load: ' + e.message); return finish(); }
  const rows = await L.fetchConsents();
  yes(!rows.some((r) => r.al_number === 'ABWST0'), 'ABWST0, cancelled, is not on the scan list');
  yes(rows.some((r) => r.al_number === '2FD8C5'), 'an order that is not cancelled stays');
  const L2 = lib(sb(null, true));
  yes((await L2.fetchConsents()).length === 3, 'a read of the ALs that fails leaves the list as it was');
  yes(!!L.isCancelledAL && L.isCancelledAL(' cancelled ') && !L.isCancelledAL('Closed'), 'cancelled matched in any case, and nothing else');
  finish();
})().catch((e) => { fail('harness died: ' + e.message); finish(); });

function finish() {
  console.log('\n' + (failed ? failed + ' FAILED' : 'all checks passed'));
  process.exit(failed ? 1 : 0);
}

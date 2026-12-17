/* A DO THAT NEVER REACHED THE SYSTEM GIVES ITS SEALS BACK.

   2MAYA3, 14 Dec 2026: Azhar scanned 70 seals and pressed Issue DO with no
   line. The phone marked all 70 as "on a DO" (markSealsOnDO) and queued the
   DO, and the queue write failed on a full phone, so the DO was stored
   nowhere. Three days later the scan screen read "0 / 70" over a log of 70
   and Issue DO was greyed out: the phone believed the seals had gone, and
   markSealsOnDO only ever ADDS, so nothing could tell it otherwise.

   settleSealsOnDO is the server answering. Drives the SHIPPED store.js and
   scanPoints.js, and checks ScanModule.jsx asks it only when no DO of the
   order is queued on the phone.

   Run: node tests/a_lost_do_gives_its_seals_back.cjs
*/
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
const LIB = strip('src/lib/sealRanges.js') + '\n' + strip('src/modules/scan/store.js') + '\n'
  + strip('src/modules/scan/scanPoints.js');
const ctx = {
  console, Date, JSON, Math, Object, Set, Map, Array, String, Number, Boolean, Promise, Error,
  crypto: require('crypto').webcrypto,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  supabase: { from: () => ({}) },
};
vm.createContext(ctx);
vm.runInContext(LIB, ctx);
const L = ctx;
const has = typeof L.settleSealsOnDO === 'function';
if (!has) fail('settleSealsOnDO is not in this build -- a seal marked on a lost DO stays marked for ever');
const settle = (...a) => (has ? L.settleSealsOnDO(...a) : a[0]);

/* The 2MAYA3 card as the phone held it. */
const seals = [];
for (let n = 55358; n <= 55363; n++) seals.push('0' + n);
for (let n = 55379; n <= 55392; n++) seals.push('0' + n);
for (let n = 58751; n <= 58800; n++) seals.push('0' + n);
const POINT = 'pt-azhar';
let card = L.defaultProgress();
card = L.addBarcodes(card, seals, (code) => ({ code, time: '-', over: false }));
card = { ...card, pointOf: Object.fromEntries(seals.map((c) => [c, POINT])) };
card = L.markSealsOnDO(card, seals);   // what Issue DO did on 14 Dec

console.log('\n1. the phone as the office found it');
yes(seals.length === 70, '70 seals scanned');
yes(L.sealsMineForDO(card, POINT).length === 0, 'Issue DO has nothing to carry (the greyed button)');

console.log('\n2. the server answers: no DO carries any of them');
const fixed = settle(card, [], new Set(), []);
yes(L.sealsMineForDO(fixed, POINT).length === 70, 'all 70 are back for the next DO');
yes(fixed.doSeals && fixed.doSeals.length === 0, 'none is left marked as on a DO');

console.log('\n3. what must NOT be given back');
const onServer = settle(card, seals.slice(0, 6), new Set(), []);
yes(L.sealsMineForDO(onServer, POINT).length === 64, 'a seal the server rows put on a DO stays on it');
const inRanges = settle(card, [], new Set(), [{ start: '058751', end: '058800', qty: 50 }]);
yes(L.sealsMineForDO(inRanges, POINT).length === 20, 'a seal inside a DO seal_ranges stays on it');
const queued = settle(card, [], new Set(seals.slice(0, 10)), []);
yes(L.sealsMineForDO(queued, POINT).length === 60, 'a seal still in the scan outbox stays on it');

console.log('\n4. a read that did not answer moves nothing');
yes(settle(card, null, new Set(), []) === card, 'server codes unread: unchanged');
yes(settle(card, [], null, []) === card, 'outbox unread: unchanged');
yes(settle(card, [], new Set(), null) === card, 'DOs unread: unchanged');
const old = { ...card }; delete old.doSeals;
yes(settle(old, [], new Set(), []) === old, 'an old card counted by issuedQty is left alone');

console.log('\n5. the scan screen asks it only with no DO of the order queued');
const SRC = R('src/modules/scan/ScanModule.jsx');
const at = SRC.indexOf('function markServerDOSeals(');
const body = at < 0 ? '' : SRC.slice(at, SRC.indexOf('\n  }\n', at));
yes(/settleSealsOnDO\(/.test(body), 'markServerDOSeals calls settleSealsOnDO');
yes(/doQueuedFor\(cardId\) === false/.test(body), 'only when no DO of the order is queued on the phone');
yes(/waitingScanCodes\(/.test(body) && /loadDOsForAL\(/.test(body), 'it reads the outbox and the order own DOs first');

console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
process.exit(failed ? 1 : 0);

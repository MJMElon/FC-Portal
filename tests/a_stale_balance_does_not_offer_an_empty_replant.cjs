/**
 * A REPLANT WITH NOTHING STANDING IN IT IS NOT OFFERED, CACHE OR NO CACHE.
 *
 * The office, over two rows on their own Work Records list: "28号U14-R
 * U15-R根本没有苗 没有的话 就不可以show 那工人怎么按到?" — U14-R and U15-R
 * were recorded by two workers on 26 and 28 Nov, and both had been emptied
 * by a 3rd culling weeks before.
 *
 * THE LIVE RULE WAS NEVER THE FAULT. The chip asks one question — which of
 * this worker's -R plots have seedlings standing — and `worker_plot_batches`
 * answers `qty > 0` off the Movement Report, which has had no row for either
 * plot since early November. Asked online, neither can draw a chip.
 *
 * THE HOLE WAS THE CACHE. `batchesAt` was written on every good read and
 * read by nobody, so a phone that last got a good answer while the replant
 * still had stock went on offering it FOR EVER — and those two records sat
 * in the outbox for days, which is a phone with no signal, which is exactly
 * when the cached copy is reached for.
 *
 * `loadPlotBatches` is LIFTED out of the shipped file rather than imported:
 * that module pulls in supabase and the outbox, and stubbing a dozen modules
 * to reach one method is a thicker fixture than the method. Every reader is
 * guarded, so a build that has no BATCHES_GOOD_FOR_H fails by NAME instead
 * of taking the harness down with it.
 *
 * Run: node tests/a_stale_balance_does_not_offer_an_empty_replant.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (got === undefined ? '' : '  -> got ' + JSON.stringify(got))); }
};
/* ok() takes a CONDITION. An array or a string handed to it is truthy
   whatever it holds — [] included — so every comparison of a value goes
   through eq(), which was learned the hard way writing this file: the first
   run of it passed on the code it was written to fail. */
const eq = (name, got, want) =>
  ok(name, JSON.stringify(got) === JSON.stringify(want),
     JSON.stringify(got) + ' , wanted ' + JSON.stringify(want));
const safe = (name, fn) => {
  try { return fn(); }
  catch (e) { fail++; console.log('FAIL  ' + name + '  -> threw: ' + e.message); return undefined; }
};

const ROOT = path.join(__dirname, '..');
const WS = path.join(ROOT, 'src/worker/workerMaintSource.js');
const WT = path.join(ROOT, 'src/worker/WorkerTasks.jsx');
const src = fs.readFileSync(WS, 'utf8');

const H = 3600e3;

/* ── 1. THE WINDOW IS DECLARED AND IT IS NOUGHT ────────────────────────── */
/* It shipped as a day and the office closed it the rest of the way in one
   sentence: *"只要一没有苗 不管怎样工人那边都看不到 做得到吗？？"* — and the
   only number that answers that is nought, because a phone with no signal
   cannot know a 3rd culling was keyed an hour ago. */
console.log('\n1. The window');
const decl = /export const BATCHES_GOOD_FOR_H\s*=\s*(\d+)/.exec(src);
ok('workerMaintSource declares how old a cached balance may be', !!decl);
const HOURS = decl ? Number(decl[1]) : -1;
ok('…and it is NOUGHT: the cache is not asked at all', HOURS === 0, HOURS);

/* ── Lift the method out of the shipped file ───────────────────────────── */
/* A METHOD, so the body opens after the parameter list and not at the first
   brace on the line — the trap this suite already had to learn once. */
function liftMethod(text, name) {
  const i = text.indexOf('async ' + name + '(');
  if (i < 0) return null;
  const open = text.indexOf('{', text.indexOf(')', i));
  if (open < 0) return null;
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}' && --depth === 0) return text.slice(open, k + 1);
  }
  return null;
}
const body = liftMethod(src, 'loadPlotBatches');
ok('loadPlotBatches lifts out of the shipped file', !!body);

/* The world it runs in. Everything it closes over is a stub EXCEPT the rule
   under test, which is the lifted body itself. */
function run({ online, cache, answer, throws }) {
  const calls = { read: 0, wrote: null };
  const scope = {
    BATCHES_GOOD_FOR_H: HOURS < 0 ? 0 : HOURS,
    workerId: 7,
    token: 'tok',
    isOnline: () => online,
    looksOffline: (e) => /offline|network|fetch/i.test(String(e && e.message)),
    cachedBatches: () => (cache ? { map: cache.map, at: cache.at } : null),
    cacheBatches: (_id, m) => { calls.wrote = m; },
    asBatchMap: (rows) => new Map(rows || []),
    api: {
      plotBatches: async () => {
        calls.read++;
        if (throws) throw throws;
        return answer || [];
      },
    },
  };
  const names = Object.keys(scope);
  // eslint-disable-next-line no-new-func
  const fn = new Function(...names, 'return (async function loadPlotBatches() ' + body + ');')
    (...names.map((n) => scope[n]));
  return fn().then((map) => ({ map, calls }));
}

const standing = (map) => [...(map || new Map()).keys()].sort();

(async () => {
  /* DRIVEN EVEN WHERE THE RULE IS ABSENT, with the window the fix uses, so
     the previous build fails the office's own case BY NAME rather than
     leaving ten checks unasked — which would prove nothing about it. */
  if (!body) {
    console.log('\n(the rest is not asked: loadPlotBatches could not be lifted)');
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
  }

  const FRESH = { map: new Map([['U14-R', [{ batch: '237', qty: 696 }]]]), at: Date.now() - 1 * H };
  const STALE = { map: new Map([['U14-R', [{ batch: '237', qty: 696 }]]]), at: Date.now() - 30 * H };

  /* ── 2. WITH NO SIGNAL ──────────────────────────────────────────────── */
  console.log('\n2. With no signal');
  /* THE OFFICE'S SENTENCE, ASKED AT ITS HARDEST: an hour old is as fresh as
     a cached balance ever gets, and it is still not believed. */
  const a = await safe('offline, fresh', () => run({ online: false, cache: FRESH }));
  eq('a balance read AN HOUR ago offers nothing either', standing(a && a.map), []);
  ok('…and nothing was read over the wire', !!a && a.calls.read === 0, a && a.calls.read);

  /* THE OFFICE'S OWN CASE. */
  const b = await safe('offline, stale', () => run({ online: false, cache: STALE }));
  eq('a balance read 30 hours ago offers NOTHING — the office own U14-R',
     standing(b && b.map), []);

  /* WRITTEN IN THE SAME MILLISECOND, which `age > 0` would have believed —
     a rule the office reads as absolute must not have a case in it. */
  const a0 = await safe('offline, this instant', () => run({
    online: false, cache: { map: FRESH.map, at: Date.now() } }));
  eq('…nor one written this very instant', standing(a0 && a0.map), []);

  /* MEASURED IN BOTH DIRECTIONS, like the parked walk: a phone whose clock
     runs ahead caches in the future, and a one-sided test keeps exactly the
     copy it should drop. */
  const c = await safe('offline, future', () => run({
    online: false, cache: { map: STALE.map, at: Date.now() + 30 * H } }));
  eq('…and so does one stamped 30 hours in the FUTURE', standing(c && c.map), []);

  const d = await safe('offline, no cache', () => run({ online: false, cache: null }));
  eq('a phone that has never had a good read offers nothing', standing(d && d.map), []);

  /* ── 3. WITH SIGNAL, NOTHING CHANGED ────────────────────────────────── */
  console.log('\n3. With signal, nothing changed');
  const e = await safe('online', () => run({
    online: true, cache: STALE, answer: [['U7-R', [{ batch: '248', qty: 12 }]]] }));
  eq('the live answer wins over any cache whatever its age', standing(e && e.map), ['U7-R']);
  eq('…and it is what gets cached', standing(e && e.calls.wrote), ['U7-R']);
  /* An empty live answer is an ANSWER — it is how a replant that has just
     been culled stops being offered within the minute. */
  const f = await safe('online, empty', () => run({ online: true, cache: FRESH, answer: [] }));
  eq('an empty live answer is believed, not fallen back from', standing(f && f.map), []);

  /* ── 4. A LINE THAT DROPS MID-READ IS THE SAME AS NO SIGNAL ─────────── */
  console.log('\n4. A line that drops mid-read');
  /* navigator.onLine says yes on a dead network, so this is the path the
     office's phone most likely took, and it must age the cache too. */
  const g = await safe('online, read fails, stale', () => run({
    online: true, cache: STALE, throws: new Error('network request failed') }));
  eq('a stale cache is not resurrected by a failed read', standing(g && g.map), []);
  const h = await safe('online, read fails, fresh', () => run({
    online: true, cache: FRESH, throws: new Error('network request failed') }));
  eq('…and neither is a fresh one, now the window is nought',
     standing(h && h.map), []);

  /* A REFUSAL IS NOT A DROPPED LINE. The office's balance view may not exist
     on a database nobody has migrated; the board copes with no batches and
     must not fail to open over it. */
  const i = await safe('online, refused', () => run({
    online: true, cache: FRESH, throws: new Error('relation does not exist') }));
  eq('a refusal still answers an empty map rather than throwing', standing(i && i.map), []);

  /* ── 5. THE CHIP HAS EXACTLY ONE SOURCE OF TRUTH ────────────────────── */
  console.log('\n5. The chip has one source of truth');
  /* All of the above is worth nothing if the chip can be drawn off the plot
     LIST instead — the boundary carries every -R plot of this worker's
     whether or not anything is growing in it, so a replant offered off
     `plots` alone is the office's fault back with no cache in sight. */
  const jsx = safe('read WorkerTasks.jsx', () => fs.readFileSync(WT, 'utf8')) || '';
  const memo = /const replantsStanding = useMemo\(\(\) => \{([\s\S]*?)\n  \}, \[/.exec(jsx);
  ok('replantsStanding is still one place', !!memo);
  const rule = memo ? memo[1] : '';
  ok('…and it asks the balances, never the plot list alone',
     /batchMap/.test(rule) && /standing\.has/.test(rule), rule ? 'rule read' : 'no rule');
  ok('…and a plot only counts while something is standing in it',
     /qty\)\s*>\s*0/.test(rule), true);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

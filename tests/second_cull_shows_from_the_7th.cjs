/* The 2nd cull card appears on the 7th of each month and not before. */
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => {
  const src = path.join(__dirname, '..', 'src', 'modules', 'maintenance');
  let mod = null;
  try { mod = await import(path.join(src, 'secondCull.js')); } catch (e) { console.log('FAIL load secondCull.js:', e.message); }
  const shown = mod && mod.secondCullShownOn;
  ok(typeof shown === 'function', 'secondCull.js exports secondCullShownOn');
  if (typeof shown === 'function') {
    ok(!shown(new Date(2026, 11, 1)), 'not shown on 1 Dec');
    ok(!shown(new Date(2026, 11, 6)), 'not shown on 6 Dec');
    ok(shown(new Date(2026, 11, 7)), 'shown on 7 Dec');
    ok(shown(new Date(2026, 11, 31)), 'shown on 31 Dec');
    ok(!shown(new Date(2026, 11, 9), 10) && shown(new Date(2026, 11, 10), 10), 'the office day decides: set to the 10th, not on the 9th, on the 10th');
    ok(shown(new Date(2026, 11, 7), null) && !shown(new Date(2026, 11, 6), 'x'), 'no usable day is the 7th');
  }
  const card = fs.readFileSync(path.join(src, 'SecondCullCard.jsx'), 'utf8');
  ok(/if \(!secondCullShownOn\(new Date\(\), await readSecondCullDay\(supabase\)\)/.test(card), 'nothing is asked before the day the office set');
  ok(/return null;\s*}\s*$/.test(card.trim() + '\n'), 'the FC Portal draws nothing for the 2nd cull');
  ok(!/2nd cull done|raiseCase|nops_2nd_cull_nursery/.test(card.replace(/\/\*[\s\S]*?\*\//g, '')), 'no done button, no case raised from the phone itself');
  ok(/nops_2nd_cull_open_fc/.test(card), 'it opens the nursery cases through the database');
  /* The remark must read the same whichever page opened the case. */
  const t = mod && mod.nurseryCaseText && mod.nurseryCaseText('2026-12', 'BNN',
    [{ plot: 'B3', batch: '261' }, { plot: 'B3', batch: '260' }, { plot: 'B10', batch: '270' }]);
  ok(t && t.plots === 'B3, B10', 'the plots in order');
  ok(t && t.body === '2nd cull (Pusing Polibeg) due in December 2026, BNN\n\nB3: batch 260, 261\nB10: batch 270\n\nResolve this case when the 2nd cull of every plot above is done.', 'the remark, word for word as the office writes it');
  ok(mod && mod.nurseryCaseText('2026-12', 'UNN2', []).body === '', 'nothing due is an empty remark');

  /* A PLOT ALREADY CULLED IS NOT ASKED FOR AGAIN -- the office's own U13.
     "U13 虽然schedule上是12月的2nd cull, 但实际上我11月已经提早做了 ... 如果该
      月的list里面有batch in a plot 已经verify了 就要remove". The due rule is a
     date, so it cannot know somebody went early.

     Every reader is guarded: on a build with neither function the file has to
     fail by NAME, not die on the first call with the rest unasked. */
  const culledKeys = mod && mod.culledKeys, withoutCulled = mod && mod.withoutCulled;
  ok(typeof culledKeys === 'function', 'secondCull.js exports culledKeys');
  ok(typeof withoutCulled === 'function', 'secondCull.js exports withoutCulled');
  const DUE = {
    BNN: [{ plot: 'B3', batch: '260' }, { plot: 'B3', batch: '261' }],
    UNN1: [{ plot: 'U13', batch: '256' }],
    UNN2: [{ plot: 'N8', batch: '267' }],
  };
  const safe = (f, d) => { try { return f(); } catch (e) { return d; } };
  const done = safe(() => culledKeys([
    { plot_name: 'B3', batch_name: '260' },
    { plot_name: 'U13', batch_name: '256' },
  ]), new Set());
  const left = safe(() => withoutCulled(DUE, done), null);
  ok(left && JSON.stringify(left.BNN) === JSON.stringify([{ plot: 'B3', batch: '261' }]),
     'the batch culled early comes off and the one still owed stays');
  ok(left && !('UNN1' in left),
     'a nursery whose only due batch is culled is left with nothing');
  ok(left && JSON.stringify(left.UNN2) === JSON.stringify(DUE.UNN2),
     'a nursery with nothing culled is untouched');
  ok(safe(() => JSON.stringify(withoutCulled(DUE, new Set())), null) === JSON.stringify(DUE),
     'nothing culled changes nothing at all');
  /* The key is the repository's own plotKey/batchKey, so the note a ledger
     row carries in its batch field is still the same batch in the same plot
     -- which is why the card reads every 2nd cull row rather than asking the
     column for a list of normalised names it may not be spelled with. */
  const odd = safe(() => withoutCulled(DUE,
    culledKeys([{ plot_name: ' b3 ', batch_name: '260 (B13)' }])), null);
  ok(odd && JSON.stringify(odd.BNN) === JSON.stringify([{ plot: 'B3', batch: '261' }]),
     'matched on the plot and batch KEY, not on the spelling');
  ok(safe(() => culledKeys([{ plot_name: '', batch_name: '' }]).size, -1) === 0,
     'a row naming no plot or no batch is no answer');
  /* The phone and the office page open the SAME case, so whichever runs
     first stands: the card has to drop them too, not only the office. */
  const cardCode = card.replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/withoutCulled\(/.test(cardCode), 'the card drops the culled plots before it opens the case');
  ok(/'2nd_Culling'|SECOND_CULL_TYPE/.test(cardCode), 'reading the 2nd cull record to do it');

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

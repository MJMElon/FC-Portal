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
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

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
  }
  const card = fs.readFileSync(path.join(src, 'SecondCullCard.jsx'), 'utf8');
  ok(/if \(!secondCullShownOn\(\)\) return null;/.test(card), 'the card returns nothing before the 7th');
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

/* A TRACK THAT DROPPED A FEW ROUGH FIXES MUST PICK UP AGAIN.

   The office: "why the route still record like this even tho the phone screen
   doesnt off" -- 108 m over 3 fixes, one straight line across a plot that was
   walked. The screen was on, so fixes were arriving; addFix was throwing them
   away. A jump was any step over 120 m from the last KEPT point, and once a
   few fixes in a row were dropped (accuracy worse than 60 m) the walker was
   more than 120 m on, so every later fix was a "jump" too and the last kept
   point never moved again. The allowance now grows with the time since the
   last kept point, at walking pace (maxStepAfter).

   Run: node tests/a_track_keeps_growing_after_dropped_fixes.cjs */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (x !== undefined ? '\n         ' + JSON.stringify(x) : '')); } };

(async () => {
  const T = await import(pathToFileURL(path.join(__dirname, '..', 'src/modules/maintenance/track/track.js')).href);
  // Walk due north at 1.2 m/s, one fix a second. 1 m of latitude ~ 0.000009 deg.
  const DEG = 1 / 111195;
  const at = (s, acc = 8) => ({ lat: 2.5 + s * 1.2 * DEG, lng: 101.5, accuracy: acc, t: s });

  let st = { points: [], distance: 0 };
  for (let s = 0; s <= 20; s += 5) st = T.addFix(st, at(s));
  const before = st.points.length;
  // 150 seconds under the trees: every fix too rough to keep.
  for (let s = 25; s <= 175; s += 5) st = T.addFix(st, at(s, 90));
  ok('rough fixes are dropped as weak', st.points.length === before);
  // Out in the open again, 186 m on from the last kept point.
  let r = T.addFix(st, at(180));
  ok('the first good fix after the rough stretch is KEPT, not called a jump', r.added, r.why);
  st = r;
  for (let s = 185; s <= 300; s += 5) st = T.addFix(st, at(s));
  ok('…and the line keeps growing after it', st.points.length > before + 20, st.points.length);
  ok('…and its length is the walk, about 360 m', Math.abs(st.distance - 360) < 10, Math.round(st.distance));

  // A genuinely wild fix seconds after a good one is still thrown out.
  const wild = T.addFix(st, { lat: 2.5 + 2000 * DEG, lng: 101.5, accuracy: 10, t: 302 });
  ok('a 1.6 km leap in two seconds is still a jump', !wild.added && wild.why === 'jump', wild.why);
  ok('the allowance never drops below 120 m', T.maxStepAfter(0) === 120 && T.maxStepAfter(5) === 120);
  ok('…and grows at walking pace after that', T.maxStepAfter(100) === 300);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

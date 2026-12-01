/* A GPS WATCH THAT GOES QUIET WITH THE SCREEN ON IS RESTARTED.

   "i want all record like this. dont become 1 straight line". A watch can
   stop answering while the page is on screen -- after coming back from
   another app, or simply dropped -- and nothing reports it, so the record
   joins the last fix to the next with a straight line. keepWatching re-arms
   it when the page comes back into view and when it has been quiet for
   QUIET_MS with the page visible. Both recorders must use it.

   Run: node tests/a_quiet_gps_watch_is_restarted.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (x !== undefined ? '\n         ' + JSON.stringify(x) : '')); } };
const ROOT = path.resolve(__dirname, '..');

(async () => {
  let K;
  try { K = await import(pathToFileURL(path.join(ROOT, 'src/lib/keepWatching.js')).href); }
  catch (e) { ok('src/lib/keepWatching.js exists', false, e.message); }
  if (K) {
    let clock = 0, tick = null, watches = 0, cleared = 0, cb = null;
    const listeners = {};
    const doc = { visibilityState: 'visible',
      addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener: (e) => { delete listeners[e]; } };
    const geo = { watchPosition: (f) => { watches++; cb = f; return watches; }, clearWatch: () => { cleared++; } };
    const got = [];
    const stop = K.keepWatching(geo, (p) => got.push(p), null, {}, {
      document: doc, now: () => clock, setInterval: (f) => { tick = f; return 1; }, clearInterval: () => { tick = null; } });
    ok('it starts one watch', watches === 1);
    clock = 10000; cb({ coords: {} }); tick();
    ok('a watch that answers is left alone', watches === 1 && got.length === 1);
    clock = 10000 + K.QUIET_MS; tick();
    ok('quiet for QUIET_MS with the page on screen: restarted', watches === 2 && cleared === 1, { watches, cleared });
    doc.visibilityState = 'hidden'; clock += 3 * K.QUIET_MS; tick();
    ok('while the page is hidden it is not churned', watches === 2);
    doc.visibilityState = 'visible'; listeners.visibilitychange();
    ok('coming back into view restarts it', watches === 3);
    stop();
    ok('stop clears the watch and the timer', tick === null && cleared >= 3 && !listeners.visibilitychange);
  }
  for (const f of ['src/worker/useWorkerTrack.js', 'src/modules/maintenance/track/TrackMap.jsx']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    ok(f + ' records through keepWatching', /keepWatching\(/.test(s) && !/\.watchPosition\(/.test(s));
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

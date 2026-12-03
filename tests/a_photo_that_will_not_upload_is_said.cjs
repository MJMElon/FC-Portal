#!/usr/bin/env node
/*
 * A PHOTO THAT WILL NOT UPLOAD IS NEVER DROPPED IN SILENCE.
 *
 * The office: the Field Conductor says he photographed every plot and the
 * Work Records list reads "No photo" on a part of them. The pictures are
 * taken with the app camera, so there is no copy in his gallery.
 *
 * `uploadMaintPhotos` swallowed every failure into a console.warn and handed
 * back the urls it had. The record then saved, the conductor was told it
 * saved, and the picture was gone with nothing anywhere saying so.
 *
 * Two outcomes now, and they are the split every other write here makes:
 *
 *   the LINE     raise, so the whole job goes back into the outbox WITH its
 *                data URLs and the picture goes up on the next sweep.
 *   a REFUSAL    the work still saves — a morning must not be lost over a
 *                picture — and the count comes back so the screen says it.
 *
 * The real `uploadMaintPhotos` and the real `sendRecord` are driven against
 * a stubbed storage client; only supabase and the outbox are stubbed.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (got !== undefined ? '  -> got ' + JSON.stringify(got) : '')); }
};
const safeAsync = async (name, fn) => {
  try { return await fn(); }
  catch (e) { fail++; console.log('FAIL  ' + name + '  -> threw: ' + e.message); return undefined; }
};

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
/* Comments come out FIRST wherever a file is searched for a shape: this file
   and the one it tests both explain in prose what they no longer do, and a
   plain search reads the explanation as the thing itself. */
const noComments = (s) => String(s)
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

/* data.js cannot be IMPORTED here: its chain reaches supabaseClient.js, which
   reads import.meta.env and is undefined outside Vite. So the two functions
   are LIFTED out of the shipped file and run with the real looksOffline in
   scope — the stronger check anyway, since a rule restated in a test cannot
   disagree with itself. The body opens after the PARAMETER LIST and not at
   the first brace on the line, which is the trap this harness already had to
   learn once. */
const liftFn = (src, name) => {
  let i = src.indexOf('export async function ' + name + '(');
  let head = 'export async function ';
  if (i < 0) { i = src.indexOf('export function ' + name + '('); head = 'export function '; }
  if (i < 0) return null;
  const open = src.indexOf('{', src.indexOf(')', i));
  if (open < 0) return null;
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i + 'export '.length, k + 1);
  }
  return null;
};

/* What was attempted, and what the bucket says to each. */
const state = { uploads: [], answer: () => ({ error: null }), rows: [], pub: null };
const DATA = 'data:image/jpeg;base64,AAAA';
const supabase = {
  storage: {
    from() {
      return {
        async upload(p) { state.uploads.push(p); return state.answer(p); },
        getPublicUrl(p) {
          return state.pub ? state.pub(p)
            : { data: { publicUrl: 'https://x/storage/v1/object/public/documents/' + p } };
        },
      };
    },
  },
};
const dataUrlToBlob = (u) => ({ size: String(u).length });

/* THE PREVIOUS CODE HANDS BACK AN ARRAY, so every `r.urls.length` in here is
   a TypeError against it and the harness dies at the first check with the
   twenty underneath never asked — the trap this repository has met more than
   once. Read through these instead, so a previous-code shape fails by NAME. */
const URLS = (r) => (r && Array.isArray(r.urls) ? r.urls : (Array.isArray(r) ? r : []));
const REF  = (r) => (r && typeof r.refused === 'number' ? r.refused : null);
const PREF = (s) => (s && typeof s.photosRefused === 'number' ? s.photosRefused : null);

(async () => {
  /* navigator.onLine is the first thing looksOffline asks. */
  globalThis.navigator = { onLine: true };

  const ob = await safeAsync('outbox.js loads',
    () => import('file://' + path.join(ROOT, 'src/lib/outbox.js')));
  const looksOffline = ob && ob.looksOffline;
  const src = read('src/modules/maintenance/data.js');

  const upSrc = liftFn(src, 'uploadMaintPhotos');
  ok('uploadMaintPhotos lifts out of the shipped file', upSrc !== null);
  const sendSrc = liftFn(src, 'sendRecord');
  ok('sendRecord lifts out of the shipped file', sendSrc !== null);
  if (upSrc === null || sendSrc === null || !looksOffline) {
    console.log('\n' + pass + ' passed, ' + fail + ' failed  (nothing to drive)');
    process.exit(1);
  }

  const uploadMaintPhotos = new Function('supabase', 'dataUrlToBlob', 'looksOffline',
    upSrc + '\nreturn uploadMaintPhotos;')(supabase, dataUrlToBlob, looksOffline);
  const saveRecord = async (row) => { state.rows.push(row); };
  const sendRecord = new Function('uploadMaintPhotos', 'saveRecord',
    sendSrc + '\nreturn sendRecord;')(uploadMaintPhotos, saveRecord);

  const where = { plot: 'U6', workTypeKey: 'interrow', date: '2026-11-28' };

  // ── 1. The ordinary case is untouched ───────────────────────────────────
  console.log('\n-- 1. a picture that goes up is a picture that goes up --');
  {
    state.uploads = []; state.answer = () => ({ error: null });
    const r = await safeAsync('it uploads', () => uploadMaintPhotos([DATA, DATA], where));
    ok('both pictures went', URLS(r).length === 2, URLS(r).length);
    ok('and none was refused', REF(r) === 0, REF(r));
    ok('the path is under maint_photos, so the office can place it',
       state.uploads.every((p) => p.indexOf('maint_photos/2026-11-28/U6_interrow') === 0), state.uploads);
  }

  // ── 2. THE LINE: the job waits, the picture is not thrown away ──────────
  console.log('\n-- 2. a dropped line takes the whole job back into the queue --');
  {
    state.answer = () => ({ error: { message: 'Failed to fetch' } });
    let threw = null;
    try { await uploadMaintPhotos([DATA], where); } catch (e) { threw = e; }
    ok('it RAISES rather than handing back an empty list', !!threw, threw && threw.message);
    ok('and the error still looks like the line, so submitRecord queues it',
       !!threw && /Failed to fetch/.test(String(threw.message)), threw && threw.message);

    /* The whole point: nothing was written. A record saved without the
       picture is the fault — the queued job carries the data URL and will
       try again. */
    state.rows.length = 0;
    let sendThrew = null;
    try {
      await sendRecord({ plot: { plot_name: 'U6' }, workTypeKey: 'interrow',
                         date: '2026-11-28', photos: [DATA] });
    } catch (e) { sendThrew = e; }
    ok('sendRecord does not save the row either', state.rows.length === 0, state.rows.length);
    ok('it raises, so submitRecord can queue the record WITH its picture', !!sendThrew);
  }

  // ── 3. A REFUSAL: the work saves and the count comes back ───────────────
  console.log('\n-- 3. a picture the server will not take is saved around, and counted --');
  {
    state.answer = () => ({ error: { message: 'new row violates row-level security policy' } });
    const r = await safeAsync('it does not raise on a refusal',
      () => uploadMaintPhotos([DATA, DATA], where));
    ok('no url comes back', URLS(r).length === 0, URLS(r));
    ok('and BOTH are counted rather than lost in a console line',
       REF(r) === 2, REF(r));

    state.rows.length = 0;
    const s = await safeAsync('sendRecord still saves the morning',
      () => sendRecord({ plot: { plot_name: 'U6' }, workTypeKey: 'interrow',
                         date: '2026-11-28', photos: [DATA] }));
    ok('the record IS written — a morning is not lost over a picture',
       state.rows.length === 1, state.rows.length);
    ok('with no photo_urls on it, which is the truth',
       state.rows.length === 1 && !(state.rows[0].photoUrls || []).length, state.rows[0]);
    ok('and the caller is told how many', PREF(s) === 1, s);
  }

  // ── 4. A bucket that answers no url at all ──────────────────────────────
  console.log('\n-- 4. no error and no url is still a picture that did not arrive --');
  {
    state.answer = () => ({ error: null });
    state.pub = () => ({ data: null });
    const r = await safeAsync('it copes', () => uploadMaintPhotos([DATA], where));
    state.pub = null;
    ok('it is counted, not silently skipped', REF(r) === 1 && URLS(r).length === 0, r);
  }

  // ── 5. A picture already up is not sent again ───────────────────────────
  console.log('\n-- 5. an edit does not re-upload what is already in the bucket --');
  {
    state.uploads = []; state.answer = () => ({ error: null }); state.rows.length = 0;
    const url = 'https://x/storage/v1/object/public/documents/maint_photos/a/b.jpg';
    const s = await safeAsync('an edit sends',
      () => sendRecord({ id: 7, plot: { plot_name: 'U6' }, workTypeKey: 'interrow',
                         date: '2026-11-28', photos: [url, DATA] }));
    ok('only the NEW picture is uploaded', state.uploads.length === 1, state.uploads);
    ok('and the row names both', state.rows.length === 1
       && (state.rows[0].photoUrls || []).length === 2, state.rows[0]);
    ok('nothing was refused', PREF(s) === 0, s);
  }

  // ── 6. The screen has to SAY it ─────────────────────────────────────────
  console.log('\n-- 6. the conductor is told, in both languages --');
  {
    const mm = noComments(read('src/modules/maintenance/MaintenanceModule.jsx'));
    ok('both save handlers read the count back',
       (mm.match(/const \{ queued, photosRefused \} = await source\.submitRecord/g) || []).length === 2,
       (mm.match(/photosRefused/g) || []).length);
    ok('and each one says it INSTEAD of the ordinary saved line',
       (mm.match(/flash\(photosRefused/g) || []).length === 2);

    const data = noComments(read('src/modules/maintenance/data.js'));
    ok('submitRecord hands it up', /photosRefused: \(r && r\.photosRefused\) \|\| 0/.test(data));
    ok('a line failure is raised rather than swallowed',
       (data.match(/if \(looksOffline\((error|e)\)\) throw \1;/g) || []).length >= 2,
       (data.match(/looksOffline/g) || []).length);
    ok('and no failure is left as a bare continue',
       !/console\.warn\('\[maintenance\] photo upload failed/.test(data));

    const i18n = read('src/i18n.js');
    ok('the sentence is in both languages',
       (i18n.match(/'mt\.photoRefused'/g) || []).length === 2);
    ok('and it names the plot and the number',
       /mt\.photoRefused': '[^']*\{plot\}[^']*\{n\}|mt\.photoRefused': '[^']*\{n\}[^']*\{plot\}/.test(i18n));
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

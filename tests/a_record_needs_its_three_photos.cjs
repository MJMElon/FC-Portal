#!/usr/bin/env node
/*
 * A RECORD NEEDS ITS THREE PHOTOS BEFORE IT CAN BE SAVED.
 *
 * The office, after the run that settled where the missing photos went:
 * "至少三张". Of the Field Conductors own 1,133 records about ten carry no
 * photo at all, and nothing anywhere had ever asked for one -- a save
 * needed a plot, a date, a work type and a name, so a conductor could
 * finish a morning having photographed nothing with no word on the screen.
 *
 * THE COUNT WAS WRITTEN TWICE before this, once in each form, which cost
 * nothing while it was only the number of SLOTS and is the two forms
 * demanding different things the moment it is also the number REQUIRED. So
 * section 1 asserts there is now exactly ONE declaration and both forms
 * read it.
 *
 * `needsPhotos` is LIFTED out of the shipped PhotoSlots.jsx rather than
 * restated here -- a rule a test rewrites cannot disagree with itself, and
 * that file cannot be imported (JSX, and its chain reaches the language
 * context).
 *
 * THE EXEMPTIONS ARE THE HALF THAT MATTERS, because each one would
 * otherwise make a record uncorrectable: photos switched off, an existing
 * record being edited, and a correction to a task already done.
 */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (got !== undefined ? '  -> got ' + JSON.stringify(got) : '')); }
};
const safe = (name, fn) => {
  try { return fn(); }
  catch (e) { fail++; console.log('FAIL  ' + name + '  -> threw: ' + e.message); return undefined; }
};

const ROOT = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
  catch (e) { return null; }
};
/* Comments come out FIRST wherever a file is searched for a shape: both
   forms and PhotoSlots explain in prose what the rule is and what is exempt
   from it, and a plain search reads the explanation as the thing itself.
   Fourth time this trap has been met in this repository. */
const noComments = (s) => String(s || '')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

/* The body opens after the PARAMETER LIST and not at the first brace on the
   line, which is the trap this harness already had to learn once. */
const liftFn = (src, name) => {
  const i = String(src || '').indexOf('export function ' + name + '(');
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

const SLOTS = read('src/modules/maintenance/PhotoSlots.jsx');
const SHEET = read('src/modules/maintenance/WorkSheet.jsx');
const MOD   = read('src/modules/maintenance/MaintenanceModule.jsx');
const I18N  = read('src/i18n.js');

ok('PhotoSlots.jsx is there', !!SLOTS);
ok('WorkSheet.jsx is there', !!SHEET);
ok('MaintenanceModule.jsx is there', !!MOD);

/* ── 1. The count is declared ONCE, and both forms read it ───────────── */
const declOf = (src) =>
  (noComments(src).match(/const\s+(?:MAX|MIN)_PHOTOS\s*=/g) || []).length;

ok('PhotoSlots declares the count', /export const MAX_PHOTOS\s*=\s*3/.test(noComments(SLOTS)));
ok('and the floor beside it', /export const MIN_PHOTOS\s*=\s*3/.test(noComments(SLOTS)));
ok('WorkSheet declares neither any more', declOf(SHEET) === 0, declOf(SHEET));
ok('MaintenanceModule declares neither any more', declOf(MOD) === 0, declOf(MOD));
ok('WorkSheet imports them from PhotoSlots',
   /import PhotoSlots,\s*\{[^}]*MAX_PHOTOS[^}]*MIN_PHOTOS[^}]*needsPhotos[^}]*\}\s*from '\.\/PhotoSlots\.jsx'/
     .test(noComments(SHEET)));
ok('MaintenanceModule imports them from PhotoSlots',
   /import PhotoSlots,\s*\{[^}]*MAX_PHOTOS[^}]*MIN_PHOTOS[^}]*needsPhotos[^}]*\}\s*from '\.\/PhotoSlots\.jsx'/
     .test(noComments(MOD)));

/* ── 2. The REAL rule, lifted and driven ─────────────────────────────── */
const lifted = [liftFn(SLOTS, 'photoCount'), liftFn(SLOTS, 'needsPhotos')];
ok('photoCount lifts out of the shipped file', !!lifted[0]);
ok('needsPhotos lifts out of the shipped file', !!lifted[1]);

let needsPhotos = null, MIN = 0;
safe('the lifted rule evaluates', () => {
  const m = noComments(SLOTS).match(/export const MIN_PHOTOS\s*=\s*(\d+)/);
  MIN = m ? Number(m[1]) : 0;
  // eslint-disable-next-line no-new-func
  needsPhotos = new Function(
    lifted.map((s) => s.replace(/^export /, '')).join('\n') + '\nreturn needsPhotos;'
  )();
});

const slots = (n) => {
  const a = [null, null, null];
  for (let i = 0; i < n; i++) a[i] = 'data:image/jpeg;base64,AAA' + i;
  return a;
};

if (needsPhotos) {
  ok('the floor the office asked for is three', MIN === 3, MIN);
  ok('nought photos is refused',  needsPhotos(MIN, slots(0)) === true);
  ok('one photo is refused',      needsPhotos(MIN, slots(1)) === true);
  ok('two photos are refused',    needsPhotos(MIN, slots(2)) === true);
  ok('three photos go through',   needsPhotos(MIN, slots(3)) === false);
  /* The slot array keeps its numbers, so a cleared FIRST slot is two
     photos and not three -- counted by what is in them, never by length. */
  ok('a cleared first slot is two, not three',
     needsPhotos(MIN, [null, 'a', 'b']) === true);
  ok('an already filtered array counts the same',
     needsPhotos(MIN, ['a', 'b', 'c']) === false);
  /* min nought is every exemption, which is what makes them one number
     rather than three conditions written out in two files. */
  ok('a floor of nought asks for nothing', needsPhotos(0, slots(0)) === false);
  ok('and so does an absent floor',
     needsPhotos(undefined, slots(0)) === false && needsPhotos(null, []) === false);
  ok('a shape that is not an array is not a photo',
     needsPhotos(MIN, null) === true && needsPhotos(MIN, 'abc') === true);
}

/* ── 3. Asked at the button AND inside the press, in BOTH forms ──────── */
const sheetSave = (() => {
  const s = noComments(SHEET);
  const i = s.lastIndexOf('disabled={saving || needsWhoDidIt');
  return i < 0 ? '' : s.slice(i, i + 600);
})();
ok('the work sheet button is disabled by it',
   /disabled=\{[^}]*needsPhotos\(photoMin, photos\)/.test(sheetSave));
ok('and the work sheet press asks again',
   /if \(needsPhotos\(photoMin, photos\)\) return;/.test(sheetSave));

const modSave = (() => {
  const s = noComments(MOD);
  const i = s.lastIndexOf('needsWhoDidIt(workers, workedBy)) return;');
  return i < 0 ? '' : s.slice(i - 200, i + 900);
})();
ok('the entry form press asks it',
   /if \(needsPhotos\(photoMin, photos\)\) return;/.test(modSave));
ok('and the entry form button is disabled by it',
   /disabled=\{[^}]*needsPhotos\(photoMin, photos\)/.test(modSave));

/* ── 4. The exemptions ───────────────────────────────────────────────── */
ok('the work sheet floor is nought with photos switched off',
   /const photoMin\s*=\s*allowPhotos && [^;]*\?\s*MIN_PHOTOS\s*:\s*0/.test(noComments(SHEET)));
ok('and nought on a task already done, which is a correction',
   /const photoMin\s*=\s*allowPhotos && plot && !isDone\(plot\)\s*\?\s*MIN_PHOTOS\s*:\s*0/
     .test(noComments(SHEET)));
ok('the entry form floor is nought when a record is being edited',
   /const photoMin\s*=\s*allowPhotos && !record\s*\?\s*MIN_PHOTOS\s*:\s*0/.test(noComments(MOD)));

/* ── 5. One number drives the paint as well as the gate ──────────────── */
ok('the work sheet hands the same floor to the control',
   /<PhotoSlots[^>]*min=\{photoMin\}/.test(noComments(SHEET)));
ok('and so does the entry form',
   /<PhotoSlots[^>]*min=\{photoMin\}/.test(noComments(MOD)));
ok('the control takes a floor',
   /function PhotoSlots\(\{[^}]*\bmin\s*=\s*0\b/.test(noComments(SLOTS)));
ok('the control SAYS it, where the slots are',
   /data-photos-required/.test(noComments(SLOTS))
   && /needsPhotos\(min, value\)/.test(noComments(SLOTS)));
/* A button that will not press and says nothing is reported as a broken
   app, and Optional is a lie the moment a floor is set. */
ok('Optional is not shown under a floor',
   /min \? '' : t\('mt\.photoOptional'\)/.test(noComments(SLOTS)));

/* ── 6. The sentence exists in both languages ───────────────────────── */
const keyCount = (I18N || '').split("'mt.photosRequired':").length - 1;
ok('mt.photosRequired is in both languages', keyCount === 2, keyCount);
ok('and it names the number rather than hard-coding one',
   /'mt\.photosRequired':\s*'\{n\}[^']*'/.test(I18N || ''));

/* ── 7. The worker portal is NOT in this ─────────────────────────────
   The office said it in as many words: 工人本来就不需要拍照. The worker
   portal has a screen of its own (WorkerTasks.jsx says why it is not this
   module with a flag), so it is untouched by construction -- but a later
   hand that imports the rule there would take photographs away from the one
   group the office exempted, so the absence is asserted. */
const WK = read('src/worker/WorkerTasks.jsx');
ok('WorkerTasks.jsx is there', !!WK);
ok('the worker screen does not ask for photos',
   !/needsPhotos|MIN_PHOTOS/.test(noComments(WK || '')));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

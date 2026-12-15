#!/usr/bin/env node
/*
 * AN EDIT OPENS ON THE WORKER THE CARD NAMES, and it does not take the
 * record off them on the way out.
 *
 * The office, over B7-R on 15 Dec: "sejarah里面已经有Yuyak了 但是如果我按
 * Ubah 一打开 工人又要重新选".
 *
 * Record 4218 in the live table is the shape: plot B7-R, work_type pd,
 * `worked_by` EMPTY, `reported_by` = Yuyak -- a morning a WORKER saved from
 * their own phone. The card reads it through didTheWork's second branch and
 * says Yuyak; the form split `worked_by` and nothing else, so it opened with
 * nobody ticked.
 *
 * TWO FAULTS, AND THE SECOND IS THE ONE NOBODY HAD SEEN. `saveRecord` writes
 * `reported_by` on every save, UPDATE included, and handleSave passed the
 * conductor's own name -- so pressing Ubah to correct a plot replaced Yuyak
 * with the conductor, and with `worked_by` still empty the card then read
 * NOBODY TICKED, in amber, on a record that had a worker's name on it a
 * moment before. That is a crew's pay, and it was silent.
 *
 * The rules are LIFTED out of the shipped files rather than restated: the
 * whole of the first fault was one reader disagreeing with another about one
 * record, and a test carrying its own copy of either could not have seen it.
 *
 * Section 4 lifts the `reportedBy:` EXPRESSION out of handleSave and drives
 * it, rather than searching the file for words -- the words are in a comment
 * explaining why the conductor's name is not written, which a plain search
 * reads as the conductor's name still being written.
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
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const HELPERS = read('src/modules/maintenance/helpers.js');
const MODULE  = read('src/modules/maintenance/MaintenanceModule.jsx');

/* Comments stripped before any search of the source: both files explain in
   prose exactly what they no longer do. Same trap, met again. */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ');

/* ── 1. the rule, lifted ───────────────────────────────────────────── */
console.log('\n1. crewForEdit, lifted out of helpers.js\n');

const crewForEdit = safe('crewForEdit lifts out of the shipped helpers', () => {
  const from = HELPERS.indexOf('const sameName =');
  const end  = HELPERS.indexOf('\n}', HELPERS.indexOf('export function crewForEdit')) + 2;
  if (from < 0 || end < 2) throw new Error('crewForEdit is not in helpers.js');
  const body = HELPERS.slice(from, end).replace(/export function /g, 'function ');
  return new Function(body + '\nreturn crewForEdit;')();
});

// The nursery's own general workers, as WhoDidIt draws its chips from them.
const ROSTER = ['Andi Rosmini', 'Ayub Kamarudin', 'Muhamad Irsan', 'Wira Wijaya', 'Yuyak'];

const S = (fn) => (crewForEdit ? fn() : '(crewForEdit is missing)');

ok("the office's own record: worked_by empty, reported_by Yuyak",
  S(() => crewForEdit({ worked_by: '', reported_by: 'Yuyak' }, ROSTER).join(', ')) === 'Yuyak',
  S(() => crewForEdit({ worked_by: '', reported_by: 'Yuyak' }, ROSTER)));

ok('a crew the conductor ticked opens on that crew',
  S(() => crewForEdit({ worked_by: 'Wira Wijaya, Yuyak', reported_by: 'Lalu Aenal mashuri' }, ROSTER).join(', '))
    === 'Wira Wijaya, Yuyak');

ok('a CONDUCTOR who ticked nobody is NOT pre-ticked as the worker',
  S(() => crewForEdit({ worked_by: '', reported_by: 'Lalu Aenal mashuri' }, ROSTER).length) === 0,
  S(() => crewForEdit({ worked_by: '', reported_by: 'Lalu Aenal mashuri' }, ROSTER)));

ok('a record with nothing on it pre-ticks nobody',
  S(() => crewForEdit({ worked_by: '', reported_by: '' }, ROSTER).length) === 0);

/* ── 2. the register's own spelling ────────────────────────────────── */
console.log('\n2. it answers in the spelling the CHIPS are matched on\n');

/* WhoDidIt lights a chip on `picked.includes(w.full_name)` -- exactly. So a
   name resolved in the record's own spelling lights nothing, and the save
   then writes a SECOND spelling of one person. `reported_by` really is keyed
   loosely in this table: "Lalu Aenal mashuri" sits beside the register's own
   capitalisation on live rows. */
const chipLights = (names, roster) => names.every((n) => roster.includes(n));

ok('a reporter stored in another case comes back as the REGISTER spells it',
  S(() => crewForEdit({ worked_by: '', reported_by: '  yuyak ' }, ROSTER).join(', ')) === 'Yuyak',
  S(() => crewForEdit({ worked_by: '', reported_by: '  yuyak ' }, ROSTER)));

ok('so the chip actually lights',
  S(() => chipLights(crewForEdit({ worked_by: '', reported_by: 'YUYAK' }, ROSTER), ROSTER)) === true);

ok('a ticked crew stored in another case lights its chips too',
  S(() => crewForEdit({ worked_by: 'wira wijaya', reported_by: '' }, ROSTER).join(', ')) === 'Wira Wijaya');

ok('a name the roster cannot place is KEPT, never dropped',
  S(() => crewForEdit({ worked_by: 'Somebody Who Left', reported_by: '' }, ROSTER).join(', '))
    === 'Somebody Who Left');

ok('no roster at all pre-ticks nobody rather than throwing',
  S(() => crewForEdit({ worked_by: '', reported_by: 'Yuyak' }, []).length) === 0);

/* ── 3. the form is wired to it ────────────────────────────────────── */
console.log('\n3. EntrySheet asks crewForEdit, and the raw split is GONE\n');

const sheetFrom = MODULE.indexOf('function EntrySheet');
const SHEET = strip(sheetFrom < 0 ? '' : MODULE.slice(sheetFrom));

ok('MaintenanceModule imports crewForEdit',
  /import\s*\{[^}]*\bcrewForEdit\b[^}]*\}\s*from\s*'\.\/helpers\.js'/.test(strip(MODULE)));

ok("EntrySheet's workedBy is seeded from crewForEdit",
  /const\s*\[\s*workedBy\s*,\s*setWorkedBy\s*\][\s\S]{0,400}?crewForEdit\s*\(/.test(SHEET));

ok('it is handed the CHIP roster, so nothing is pre-ticked that has no chip',
  /crewForEdit\s*\(\s*record\s*,\s*\(\s*workers\s*\|\|\s*\[\]\s*\)[\s\S]{0,120}?full_name/.test(SHEET));

ok('the raw worked_by split is gone from the sheet',
  !/record\.worked_by[\s\S]{0,120}?\.split\(/.test(SHEET),
  (SHEET.match(/record\.worked_by[^\n]*/g) || []).slice(0, 2));

/* ── 4. an edit keeps who KEYED it ─────────────────────────────────── */
console.log('\n4. an edit does not take reported_by off somebody else\n');

const reportedBy = safe('the reportedBy expression lifts out of handleSave', () => {
  const h = MODULE.indexOf('async function handleSave');
  if (h < 0) throw new Error('handleSave is not in MaintenanceModule.jsx');
  const body = strip(MODULE.slice(h, h + 2500));
  const m = body.match(/reportedBy\s*:\s*([^\n]+?),\s*$/m);
  if (!m) throw new Error('no reportedBy line in handleSave');
  return new Function('was', 'staffName', 'return (' + m[1] + ');');
});

const R = (fn) => (reportedBy ? fn() : '(reportedBy is missing)');
const FC = 'Lalu Aenal mashuri';

ok("editing a WORKER's record keeps the worker as the keyer",
  R(() => reportedBy({ id: 4218, reported_by: 'Yuyak' }, FC)) === 'Yuyak',
  R(() => reportedBy({ id: 4218, reported_by: 'Yuyak' }, FC)));

ok('a NEW record is still keyed by the person at the keyboard',
  R(() => reportedBy(null, FC)) === FC);

ok('editing a record that carries no keyer falls back to the conductor',
  R(() => reportedBy({ id: 1, reported_by: '' }, FC)) === FC);

ok("editing the conductor's own record keeps his name",
  R(() => reportedBy({ id: 2, reported_by: FC }, FC)) === FC);

/* ── 5. the two halves together, which is the office's own press ───── */
console.log("\n5. the office's own press: Ubah on B7-R, then Save\n");

/* didTheWork is what the card reads back afterwards, so the round trip is
   what says the record is still Yuyak's. */
const didTheWork = safe('didTheWork lifts too', () => {
  const from = HELPERS.indexOf('const sameName =');
  const end  = HELPERS.indexOf('\n}', HELPERS.indexOf('export function didTheWork')) + 2;
  const body = HELPERS.slice(from, end).replace(/export function /g, 'function ');
  return new Function(body + '\nreturn didTheWork;')();
});

const before = { id: 4218, plot_name: 'B7-R', worked_by: '', reported_by: 'Yuyak' };

const after = (crewForEdit && reportedBy) ? (() => {
  const crew = crewForEdit(before, ROSTER);            // what the form opens on
  return {
    // saveRecord writes worked_by only where there is something to say.
    worked_by: crew.length ? crew.join(', ') : before.worked_by,
    reported_by: reportedBy(before, FC),
  };
})() : null;

ok('the form opens with Yuyak already ticked',
  S(() => crewForEdit(before, ROSTER).join(', ')) === 'Yuyak');

ok('after the save the record still names Yuyak as the worker',
  !!after && didTheWork && didTheWork(after, ROSTER).names.join(', ') === 'Yuyak',
  after && didTheWork ? didTheWork(after, ROSTER) : after);

ok('and it does NOT go amber reading nobody ticked',
  !!after && didTheWork && didTheWork(after, ROSTER).nobodyTicked === false,
  after && didTheWork ? didTheWork(after, ROSTER).nobodyTicked : after);

/* THE CONTROL. Without it every check above passes just as green on a build
   that pre-ticks the conductor on every record -- which is the one thing
   didTheWork exists to stop. */
const fcBefore = { id: 9, plot_name: 'B7-R', worked_by: '', reported_by: FC };
const fcAfter = (crewForEdit && reportedBy) ? (() => {
  const crew = crewForEdit(fcBefore, ROSTER);
  return {
    worked_by: crew.length ? crew.join(', ') : fcBefore.worked_by,
    reported_by: reportedBy(fcBefore, FC),
  };
})() : null;

ok('CONTROL: a conductor who ticked nobody is still nobody after the save',
  !!fcAfter && didTheWork && didTheWork(fcAfter, ROSTER).nobodyTicked === true,
  fcAfter);

console.log('\n' + (fail ? `FAILED  ${pass} passed, ${fail} failed` : `all correct  (${pass} checks)`));
process.exit(fail ? 1 : 0);

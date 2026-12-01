/* A Field Conductor record must name at least one worker. Left blank it was
   credited to the conductor, who is not on the register, and nobody was paid
   (Handan). */
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'src', 'modules', 'maintenance');
const who = fs.readFileSync(path.join(dir, 'WhoDidIt.jsx'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const m = /export function needsWhoDidIt\([^)]*\) \{[\s\S]*?\n\}/.exec(who);
ok(!!m, 'WhoDidIt.jsx exports needsWhoDidIt');
if (m) {
  const fn = new Function(m[0].replace('export ', '') + '; return needsWhoDidIt;')();
  ok(fn([{ full_name: 'Wina' }], []) === true, 'a roster with nobody ticked cannot save');
  ok(fn([{ full_name: 'Wina' }], ['Wina']) === false, 'one name ticked can save');
  ok(fn(null, []) === false, 'no roster (a worker own record) is not asked');
  ok(fn([], []) === false, 'an empty roster is not asked');
}
for (const f of ['WorkSheet.jsx', 'MaintenanceModule.jsx']) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8');
  ok(/disabled=\{[^}]*needsWhoDidIt\(workers, workedBy\)/.test(s), f + ': the Save button is off until somebody is ticked');
  ok(/if \(needsWhoDidIt\(workers, workedBy\)\) return;/.test(s), f + ': the save itself refuses too');
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

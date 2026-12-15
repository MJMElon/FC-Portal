/* The Pending Verification card names WHO DID THE WORK.
   worked_by is stored as text ("Awaludin"), and the card asked
   Array.isArray of it, so every record keyed by a conductor showed the
   conductor (Amri) instead of the worker he ticked (UNN 2, N3, Dec 2026). */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/components/VerificationBoard.jsx'), 'utf8');
let fail = 0; const ok = (c, m, g) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : '  -> got ' + JSON.stringify(g))); if (!c) fail++; };
const m = src.match(/export function crewNames\(v\) \{[\s\S]*?\n\}/);
ok(!!m, 'crewNames is shipped in VerificationBoard.jsx');
const crewNames = m ? new Function(m[0].replace('export ', '') + '; return crewNames;')() : () => '';
ok(crewNames('Awaludin') === 'Awaludin', 'a crew stored as text is read', crewNames('Awaludin'));
ok(crewNames('Awaludin, Rudi') === 'Awaludin, Rudi', 'two names stored as text', crewNames('Awaludin, Rudi'));
ok(crewNames(['Awaludin', ' Rudi ']) === 'Awaludin, Rudi', 'a list still reads');
ok(crewNames(null) === '' && crewNames('') === '' && crewNames(' , ') === '', 'no crew is empty, so the keyer is the fallback');
ok(/crewNames\(mtCard\.worked_by\)\s*\|\|\s*mtCard\.reported_by/.test(src), 'the card asks the crew first and the keyer only when there is none');
ok(!/Array\.isArray\(mtCard\.worked_by\)/.test(src), 'the array-only test is gone');
console.log(fail ? fail + ' failed' : 'all good'); process.exit(fail ? 1 : 0);

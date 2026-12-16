// A culling case the office switched OFF on Case Automate greys its button
// and says why (cullingSwitches.js). The database is the gate; this holds
// the paint and the refusal wording.
const fs = require('fs');
const path = require('path');
let bad = 0;
const ok = (m) => console.log('ok    ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const R = (p) => { try { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); } catch (e) { return ''; } };
const TAB = R('src/modules/palms/CullingTab.jsx');
const SW = R('src/modules/palms/cullingSwitches.js');
const I18N = R('src/i18n.js');

SW ? ok('cullingSwitches.js exists') : fail('no cullingSwitches.js');
/from\('nelos_categories'\)\.select\('name, auto_on'\)/.test(SW) ? ok('it reads auto_on') : fail('it does not read auto_on');
/if \(error\) return null;/.test(SW) ? ok('an error answers nothing (fails open)') : fail('an error is not failing open');
/const canDrone = wantDrone && !isOff\(action\);/.test(TAB) ? ok('the drone button asks the switch') : fail('the drone button ignores the switch');
/const canFinal = wantFinal && !isOff\(action\);/.test(TAB) ? ok('the auditor button asks the switch') : fail('the auditor button ignores the switch');
/const canHq    = wantHq && !isOff\(HQ_ACTION\);/.test(TAB) ? ok('the HQ button asks the switch') : fail('the HQ button ignores the switch');
/data-auto-off/.test(TAB) ? ok('the screen says why') : fail('a grey button with no reason');
/isAutoOffError\(error\)/.test(TAB) ? ok('a refusal by the gate is named') : fail('a refusal by the gate reads as a failure');
(I18N.match(/'cull\.autoOff'/g) || []).length === 2 ? ok('both languages carry the sentence') : fail('cull.autoOff is not in both languages');

// The refusal test, lifted out of the shipped file.
const m = SW.match(/export const isAutoOffError = ([\s\S]*?);\n/);
if (m) {
  const f = eval(m[1]);
  f({ message: 'NELOS_AUTO_OFF: X is switched off on Case Control' }) ? ok('the gate message is recognised') : fail('the gate message is not recognised');
  !f({ message: 'network down' }) ? ok('another error is not') : fail('every error reads as switched off');
} else fail('isAutoOffError not found');

console.log(bad ? `\n${bad} FAILED` : '\nall good');
process.exit(bad ? 1 : 0);

/* A DO keyed by hand on the DO page carries no seals. In Dec 2026 twelve DOs
   went out that way minutes after their seals were scanned (DO-HJBX2404/05,
   DO-3W6XJ902 ...), so the scans stayed "with customer" for ever and nothing
   said so. These checks hold the two halves of the fix:
     1. the DO page asks the order how many scanned seals wait for a DO, and
        a non-zero answer raises a dialog before the form opens;
     2. a DO from the Scan screen carries its seals whatever the phone has
        cached (the sealFeatureLive wait dropped them silently).
   Run: node tests/a_do_keyed_by_hand_asks_about_waiting_seals.cjs */
const fs = require('fs');
const path = require('path');
const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

const data = strip(R('src/modules/do/data.js'));
const fn = data.slice(data.indexOf('export async function countSealsWaitingForDO'), data.indexOf('export async function loadIssuedQtyByALs'));
ok(fn.length > 0, 'do/data.js exports countSealsWaitingForDO');
ok(/from\('fcportal_scan_records'\)/.test(fn), 'it reads the scan table');
ok(/\.is\('do_number', null\)/.test(fn), 'it counts only seals on no DO');
ok(/\.eq\('al_number'/.test(fn), 'it asks one order');
ok(/lte\('seal_no', 999999\)/.test(fn), 'a product barcode is not a seal');
ok(/return null/.test(fn), 'it answers null when it cannot ask, not nought');

const mod = strip(R('src/modules/do/DoModule.jsx'));
const oc = mod.slice(mod.indexOf('async function openChoice'), mod.indexOf('function openForm'));
ok(/countSealsWaitingForDO\(/.test(oc), 'opening a DO asks for waiting seals first');
ok(/n > 0/.test(oc) && /setSealGuard/.test(oc), 'a waiting seal raises the dialog instead of the form');
ok(/data-seal-guard/.test(mod), 'the dialog is drawn');
ok(/navigate\('\/scan'\)/.test(mod), 'it offers the Scan screen');
ok(/data-guard="anyway"[^\n]*openForm\(/.test(mod), 'keying anyway is still possible');
ok(!/confirm\(/.test(mod), 'it is a dialog, never confirm()');

const i18n = R('src/i18n.js');
['do.sealsWaitingTitle', 'do.sealsWaitingBody', 'do.sealsWaitingScan', 'do.sealsWaitingAnyway'].forEach((k) => {
  ok(i18n.split("'" + k + "'").length - 1 === 2, k + ' is in both languages');
});

const scan = strip(R('src/modules/scan/ScanModule.jsx'));
const ws = scan.slice(scan.indexOf('function withSeals'), scan.indexOf('function onDoSaved'));
ok(ws.length > 0 && !/sealFeatureLive/.test(ws), 'a Scan screen DO carries its seals without waiting for a cache');
ok(/seal_ranges: ranges/.test(ws), 'and still writes them on the payload');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

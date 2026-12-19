/* The Machinery tiles on the FC Portal dashboard follow System Setting ->
   Portal View & Function, the FC Portal column of the Machinery row
   (modules.machinery, actions.machinery.{fuel,service,breakdown} in
   shared_portal_settings). Only an explicit OFF hides one. Run:
   node tests/machinery_follows_system_setting.cjs */
const path = require('path');
let fails = 0, passes = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passes++ : fails++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok ? '' : `\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`}`);
};
(async () => {
  const m = await import(path.join(__dirname, '..', 'src', 'lib', 'machinery.js'));
  const keys = (c) => m.machineryTiles(c).map((t) => t.key);
  eq('no answer (company null) shows all three', keys(null), ['fuel', 'service', 'breakdown']);
  eq('a row nobody has saved shows all three', keys({ modules: {}, actions: {} }), ['fuel', 'service', 'breakdown']);
  eq('Machinery off shows none', keys({ modules: { machinery: false }, actions: { machinery: { fuel: true } } }), []);
  eq('one module off hides only that one', keys({ modules: { machinery: true }, actions: { machinery: { service: false } } }), ['fuel', 'breakdown']);
  eq('only an explicit false hides', keys({ actions: { machinery: { fuel: null, service: 0, breakdown: false } } }), ['fuel', 'service']);
  eq('another module switched off does not touch Machinery', keys({ modules: { siram_go: false }, actions: { maintenance: { gps: false } } }), ['fuel', 'service', 'breakdown']);
  /* CMMS 2's Worker CMMS setting (its Nursery row) has to allow a module too. */
  const both = (c, cm) => m.machineryTiles(c, cm).map((t) => t.key);
  eq('CMMS 2 unticking breakdown for the Nursery hides that tile', both(null, ['fuel', 'service']), ['fuel', 'service']);
  eq('both sides have to allow it', both({ actions: { machinery: { fuel: false } } }, ['fuel', 'service']), ['service']);
  eq('CMMS 2 opening nothing (row off) shows none', both(null, []), []);
  eq('no answer from CMMS 2 (null) vetoes nothing', both(null, null), ['fuel', 'service', 'breakdown']);
  eq('each tile opens its own Worker CMMS screen',
     m.MACHINERY_MODULES.map((t) => m.machineryUrl(t.path)),
     ['fuel', 'service', 'breakdown'].map((k) => `https://mjmelon.github.io/MJM-Machinery-Portal/worker/?from=nursery#/app/${k}`));
  const fs = require('fs');
  const sys = path.join(__dirname, '..', '..', 'mjm-ai-system', 'scan', 'scan_system_setting.html');
  if (fs.existsSync(sys)) {
    const html = fs.readFileSync(sys, 'utf8');
    const block = html.slice(html.indexOf('const MACHINERY_FUNCTIONS'), html.indexOf('];', html.indexOf('const MACHINERY_FUNCTIONS')));
    eq('System Setting spells the same three keys', [...block.matchAll(/key:'(\w+)'/g)].map((x) => x[1]), ['fuel', 'service', 'breakdown']);
  }
  const dash = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'Dashboard.jsx'), 'utf8');
  eq('the dashboard asks the company switches and CMMS 2 ticks, through machineryTiles', [/machineryTiles\(company[,)]/.test(dash), /fetchMachineryModules/.test(dash)], [true, false]);
  /* The three are combined under ONE Machinery tile, which opens /machinery. */
  eq('the dashboard draws one Machinery tile, to /machinery, and no module tiles',
     [/to: '\/machinery'/.test(dash), /machineryUrl/.test(dash)], [true, false]);
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'machinery', 'MachineryModule.jsx'), 'utf8');
  eq('the Machinery page lists the modules off the same rule',
     [/machineryTiles\(company[,)]/.test(page), /machineryUrl\(m\.path\)/.test(page), /useWorkerCmms/.test(page)], [true, true, true]);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8');
  eq('the app routes /machinery to that page', /path="\/machinery"[\s\S]{0,300}<MachineryModule \/>/.test(app), true);
  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

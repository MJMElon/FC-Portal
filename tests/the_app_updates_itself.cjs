/* A phone that keeps the app open picks up a new build by itself.
 * Needs a build: DIST=<dir with index.html and assets>, as the deploy makes it
 * (npx vite build --outDir X, then mv X/app.html X/index.html).
 * It serves DIST itself, opens the app, then swaps the live index.html for one
 * naming a new main script and brings the page back into view. */
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('playwright');
const DIST = process.env.DIST;
let ok = 0, bad = 0;
const check = (name, cond, got) => { if (cond) { ok++; console.log('  ok  ', name); } else { bad++; console.log('  FAIL', name, got === undefined ? '' : '-> got ' + JSON.stringify(got)); } };
if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) { console.log('Set DIST to a built app (see header).'); process.exit(1); }
const realHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const entry = (realHtml.match(/assets\/app-[A-Za-z0-9_-]+\.js/) || [])[0];
let served = realHtml, indexHits = 0;
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/' || u === '/index.html') { indexHits++; res.writeHead(200, { 'content-type': 'text/html' }); return res.end(served); }
  const f = path.join(DIST, u);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const ty = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': ty }); fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route(/supabase\.co/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  const page = await ctx.newPage();
  const loads = [];
  page.on('load', () => loads.push(page.url()));
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  console.log('\n1. Nothing new out: nothing happens');
  await page.goto(base);
  await page.waitForTimeout(1500);
  const n0 = loads.length;
  await comeBack(); await page.waitForTimeout(1200);
  check('the page did not reload', loads.length === n0, loads.length - n0);
  check('it asked the server', indexHits >= 2, indexHits);
  check('no update bar', !(await page.$('#mjm-update-bar')));

  console.log('\n2. A new build is out and the page is idle: it reloads by itself');
  served = realHtml.split(entry).join('assets/app-NEWBUILD1.js');
  await comeBack(); await page.waitForTimeout(1500);
  check('the page reloaded', loads.length > n0, loads.length - n0);
  check('with a cache-buster', /[?]cb=\d+/.test(page.url()), page.url());

  console.log('\n3. A new build is out while somebody is typing: it waits and says so');
  served = realHtml;              // back to the real build so the app loads
  await page.goto(base); await page.waitForTimeout(1500);
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 't-box'; document.body.appendChild(i); i.focus(); });
  const n1 = loads.length;
  served = realHtml.split(entry).join('assets/app-NEWBUILD2.js');
  await comeBack(); await page.waitForTimeout(1200);
  check('the page did NOT reload', loads.length === n1, loads.length - n1);
  check('the update bar is shown', !!(await page.$('#mjm-update-bar')));
  await page.evaluate(() => document.getElementById('t-box').blur());
  await comeBack(); await page.waitForTimeout(1500);
  check('once idle and back in view, it reloads', loads.length > n1, loads.length - n1);

  console.log('\n4. A walk being recorded holds the reload');
  served = realHtml;
  await page.goto(base); await page.waitForTimeout(1500);
  await page.evaluate(() => localStorage.setItem('mjm.fc.track', '{"pts":[]}'));
  const n2 = loads.length;
  served = realHtml.split(entry).join('assets/app-NEWBUILD3.js');
  await comeBack(); await page.waitForTimeout(1200);
  check('the page did NOT reload during a walk', loads.length === n2, loads.length - n2);
  await page.evaluate(() => localStorage.removeItem('mjm.fc.track'));

  console.log('\n5. No signal: nothing breaks');
  served = realHtml;
  await page.goto(base); await page.waitForTimeout(1500);
  await ctx.route(/index\.html/, (r) => r.abort());
  const n3 = loads.length; const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await comeBack(); await page.waitForTimeout(1000);
  check('no reload and no error', loads.length === n3 && !errs.length, errs);

  await browser.close(); srv.close();
  console.log(`\n${ok} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

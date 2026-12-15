/* The Worker Portal opens with ONE BAR of signal, not only with none.
 *
 * UNN2, Dec 2026: the guard could not open the Worker Portal all night, so
 * he could not reach Mata Malam. With NO signal it opened (the request fails
 * at once and the phone copy answers). With a weak one every request HANGS,
 * and three things waited on it for ever: the HTML in sw.js, the Google
 * font stylesheet (render blocking, so the app script waited too), and the
 * worker check before the portal is drawn.
 *
 * Needs a build: DIST=<dir>, as the deploy makes it (npx vite build --outDir X,
 * then mv X/app.html X/index.html). It serves DIST itself, signs a worker in
 * with the network up, then makes EVERY request hang and opens the portal.
 * Also asks the three causes off the source, so a change to one is named. */
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('playwright');
const DIST = process.env.DIST;
const ROOT = path.join(__dirname, '..');
let ok = 0, bad = 0;
const check = (name, cond, got) => { if (cond) { ok++; console.log('  ok  ', name); } else { bad++; console.log('  FAIL', name, got === undefined ? '' : '-> got ' + JSON.stringify(got)); } };

console.log('\n1. The three waits, off the source');
const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
check('sw.js gives the network a limit for HTML', /HTML_WAIT_MS\s*=\s*\d+/.test(sw) && /Promise\.race\(/.test(sw));
const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
const font = (html.match(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/) || [''])[0];
check('the font stylesheet does not block the app', /media="print"/.test(font) && /onload=/.test(font), font);
const auth = fs.readFileSync(path.join(ROOT, 'src/worker/WorkerAuthContext.jsx'), 'utf8');
check('a worker known to this phone is drawn without waiting for the check', /if \(known\) \{ setIdentity\(known\); setLoading\(false\); \}/.test(auth));

if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) {
  console.log('\n(Set DIST to a built app for the browser half.)');
  console.log(`\n${ok} ok, ${bad} failed`); process.exit(bad ? 1 : 0);
}
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const ty = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': ty }); fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 820 } });
  const who = { token: '11111111-1111-1111-1111-111111111111', worker: { id: 5, name: 'Anton', role: 'Night Watchman' }, company: {}, modules: {} };
  await ctx.route(/supabase\.co/, (r) => /worker_whoami/.test(r.request().url())
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(who) })
    : r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ctx.route(/fonts\.g(oogleapis|static)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const p = await ctx.newPage();
  console.log('\n2. Signed in with signal, then one bar');
  await p.goto(base + '#/worker');
  await p.evaluate((w) => { localStorage.setItem('mjm_worker_token', w.token); localStorage.setItem('mjm_worker_offline_v1', JSON.stringify({ workerId: 5, identityAt: Date.now(), identity: w })); }, who);
  await p.reload();
  for (let i = 0; i < 30 && !(await p.evaluate(() => !!navigator.serviceWorker.controller)); i++) { await p.waitForTimeout(500); if (i === 10) await p.reload(); }
  await p.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 40; i++) { const ks = await caches.keys(); if (ks.length) { const c = await caches.open(ks[0]); if ((await c.keys()).length > 5) return; } await new Promise((r) => setTimeout(r, 250)); } });
  check('the offline copy is in place', await p.evaluate(() => !!navigator.serviceWorker.controller), true);
  await ctx.route('**/*', () => { /* one bar: nothing ever answers */ });
  const q = await ctx.newPage(); const t0 = Date.now();
  q.goto(base + '#/worker', { timeout: 60000 }).catch(() => {});
  let shown = '';
  while (Date.now() - t0 < 12000) {
    await q.waitForTimeout(500);
    shown = await Promise.race([q.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => ''), new Promise((r) => setTimeout(() => r(''), 1500))]);
    if (/Anton/.test(shown)) break;
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  check('the portal opens within 12 seconds, showing the worker', /Anton/.test(shown), shown.slice(0, 60) || '(nothing)');
  console.log('        ' + (/Anton/.test(shown) ? 'opened after about ' : 'nothing after ') + secs + ' s');
  browser.close().catch(() => {}); srv.close();   // not awaited: requests left hanging on purpose
  console.log(`\n${ok} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

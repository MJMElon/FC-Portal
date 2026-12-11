/**
 * A phone that keeps the app open picks up a new build BY ITSELF.
 *
 * The office: "可以直接FC开电话就是最新版本吗， 要不让Fc每次要一直刷新".
 * Opening the app fresh already gets the live build (sw.js is network first
 * for HTML). What did not was a phone that never closes it: the page sits in
 * the background for days and comes back exactly as it was, so a fix pushed
 * on Monday reached nobody until somebody pressed refresh.
 *
 * So the app asks, without anybody pressing anything:
 *   - when the page comes back into view (the FC opens the phone again),
 *   - and every CHECK_EVERY_MS while it is on screen.
 * It reads index.html past every cache and compares the name of its main
 * script (assets/app-<hash>.js, a new name every build) with the one this
 * page is running. Different means a new build is out.
 *
 * Then it reloads, but ONLY when nothing would be lost:
 *   - nothing is being typed (a box has the focus),
 *   - no window is open over the screen (a form, a sheet, the track map),
 *   - no walk is being recorded (a parked track is waiting).
 * A reload while any of those is true would throw away somebody's work, so
 * instead a small bar says a new version is ready, with a button, and the
 * reload happens by itself the next time the page comes back and is idle.
 *
 * Records are never at risk either way: they wait in the outbox, which a
 * reload does not touch.
 */
export const CHECK_EVERY_MS = 10 * 60 * 1000;
const BUSY_KEYS = ['mjm.fc.track', 'mjm.worker.track'];

/** The main script a page of HTML names, or null. */
export function entryOf(html) {
  const m = String(html || '').match(/assets\/app-[A-Za-z0-9_-]+\.js/);
  return m ? m[0] : null;
}

/** The main script THIS page is running, or null (the dev server has none). */
export function runningEntry(doc = document) {
  const s = doc.querySelector('script[type="module"][src*="assets/app-"]');
  return s ? entryOf(s.getAttribute('src')) : null;
}

/** True when a reload now would throw somebody's work away. */
export function isBusy(win = window) {
  const doc = win.document;
  const a = doc.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) {
    const ty = (a.type || '').toLowerCase();
    if (!['checkbox', 'radio', 'button', 'submit'].includes(ty)) return true;
  }
  try {
    for (const k of BUSY_KEYS) if (win.localStorage.getItem(k)) return true;
  } catch (e) { /* storage blocked: nothing parked we can see */ }
  // A window open over the screen: anything fixed that covers most of it.
  const vw = win.innerWidth || 1, vh = win.innerHeight || 1;
  for (const el of doc.body.querySelectorAll('*')) {
    if (el.id === 'mjm-update-bar') continue;
    const cs = win.getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height >= 0.5 * vw * vh) return true;
  }
  return false;
}

function reloadNow(win) {
  const loc = win.location;
  const base = loc.pathname.replace(/[?].*$/, '');
  loc.replace(base + '?cb=' + Date.now() + (loc.hash || ''));
}

function showBar(win, onPress) {
  const doc = win.document;
  if (doc.getElementById('mjm-update-bar')) return;
  let lang = 'en';
  try { if (win.localStorage.getItem('mjm.lang') === 'ms') lang = 'ms'; } catch (e) { /* */ }
  const bar = doc.createElement('button');
  bar.id = 'mjm-update-bar';
  bar.type = 'button';
  bar.textContent = lang === 'ms'
    ? 'Versi baharu sedia — tekan untuk kemas kini'
    : 'New version ready — tap to update';
  bar.setAttribute('style', [
    'position:fixed', 'left:50%', 'transform:translateX(-50%)',
    'bottom:calc(14px + env(safe-area-inset-bottom, 0px))', 'z-index:2147483000',
    'background:#1b4332', 'color:#fff', 'border:0', 'border-radius:999px',
    'padding:10px 18px', 'font:600 14px/1.2 system-ui,sans-serif',
    'box-shadow:0 6px 20px rgba(0,0,0,.25)', 'max-width:92vw',
  ].join(';'));
  bar.addEventListener('click', onPress);
  doc.body.appendChild(bar);
}

/**
 * Start watching for a new build. `env` lets a test hand in its own window,
 * fetch and clock; the app passes nothing.
 */
export function startAppUpdate(env = {}) {
  const win = env.window || window;
  const doFetch = env.fetch || ((u, o) => win.fetch(u, o));
  const running = runningEntry(win.document);
  if (!running) return () => {};                 // dev server, or not our build
  let waiting = false;                            // a new build is known to be out
  let asking = false;

  const tryReload = () => {
    if (!waiting) return false;
    if (isBusy(win)) { showBar(win, () => reloadNow(win)); return false; }
    reloadNow(win);
    return true;
  };

  const check = async () => {
    if (asking || win.document.visibilityState === 'hidden') return;
    if (waiting) { tryReload(); return; }
    asking = true;
    try {
      const res = await doFetch('./index.html?v=' + Date.now(), { cache: 'no-store' });
      if (!res || !res.ok) return;                // no signal, or a bad answer: ask later
      const live = entryOf(await res.text());
      if (live && live !== running) { waiting = true; tryReload(); }
    } catch (e) { /* no signal: ask again later */ } finally { asking = false; }
  };

  const onVis = () => { if (win.document.visibilityState !== 'hidden') check(); };
  win.document.addEventListener('visibilitychange', onVis);
  win.addEventListener('focus', onVis);
  win.addEventListener('pageshow', onVis);
  const timer = setInterval(check, env.every || CHECK_EVERY_MS);
  const first = setTimeout(check, env.firstAfter != null ? env.firstAfter : 30000);
  const stop = () => {
    clearInterval(timer); clearTimeout(first);
    win.document.removeEventListener('visibilitychange', onVis);
    win.removeEventListener('focus', onVis);
    win.removeEventListener('pageshow', onVis);
  };
  stop.check = check;
  return stop;
}

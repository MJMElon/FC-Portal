/**
 * The phone's one location watch, shared by everything that needs a position.
 *
 * ONE WATCH PER PHONE. Two watchPosition calls on one page take turns on the
 * same GPS and neither gets a clean run of fixes — the FC map found this out
 * the hard way and says so in TrackMap.jsx. So nothing else asks the browser
 * for positions directly: it subscribes here, and this module starts the watch
 * when somebody needs one and stops it when nobody does.
 *
 * WHO NEEDS ONE:
 *   · a walk in progress — the worker session (taskTrack.js). The session lives
 *     here, not in a React component, so leaving the Worker Tasks screen does
 *     NOT stop a walk. Night Watchman keeps its route running across screens
 *     for the same reason.
 *   · the Worker Tasks list, while it is open with nothing running — so the
 *     accuracy is known before Start is pressed (holdIdle).
 *   · the FC track map, while it is open and watching for itself (subscribeFix).
 *
 * Night Watchman's rules for an open walk are kept here too: 30 s timeout, and
 * a warning when the page was hidden for longer than AWAY_ALERT_MS, because the
 * phone does not record anything while the page is away.
 */
import * as T from './taskTrack.js';

/** Away longer than this and the walk says so when the page comes back. */
export const AWAY_ALERT_MS = 20000;

const POSITION_OPTIONS = { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 };

let session = null;              // the walk, or null — read back from storage (below)
let lastFix = null;              // newest position, whether or not a walk runs
let denied = false;              // the browser refused location
let geoId = null;
let hiddenAt = 0;                // when the page was hidden during a walk, else 0
let idleHolders = 0;             // the Worker Tasks list, asking for accuracy

const sessionListeners = new Set();
const fixListeners = new Set();

function wanted() {
  return fixListeners.size > 0 || idleHolders > 0
    || (!!session && session.status === 'running');
}

function sync() {
  const geo = typeof navigator !== 'undefined' && navigator.geolocation;
  if (!geo) return;
  if (wanted() && geoId == null) {
    geoId = geo.watchPosition(onPosition, onError, POSITION_OPTIONS);
  } else if (!wanted() && geoId != null) {
    geo.clearWatch(geoId);
    geoId = null;
  }
}

function notifySession() {
  sessionListeners.forEach((fn) => fn());
}

function onPosition(pos) {
  const c = pos && pos.coords;
  if (!c) return;
  const fix = { lat: c.latitude, lng: c.longitude,
                accuracy: c.accuracy == null ? null : Math.round(c.accuracy) };
  lastFix = fix;
  denied = false;
  fixListeners.forEach((fn) => fn(fix));
  const next = T.fix(session, { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy });
  if (next !== session) {
    session = next;
    T.save(session);
  }
  notifySession();
}

function onError(err) {
  // Refused is the one worth saying out loud. A timeout is a shade house.
  if (err && err.code === 1) {
    denied = true;
    notifySession();
  }
}

/* ── for the walk and the screens that show it ── */

export function getSession() { return session; }
export function getLastFix() { return lastFix; }
export function getDenied() { return denied; }

/** Replace the walk (start, pause, resume, stop or cancel) and keep the watch right. */
export function setSession(next) {
  session = next;
  T.save(next);
  sync();
  notifySession();
}

export function subscribeSession(fn) {
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

/* ── for anything else that wants fixes ── */

/** The FC track map, while open. Returns the function that lets go. */
export function subscribeFix(fn) {
  fixListeners.add(fn);
  sync();
  return () => { fixListeners.delete(fn); sync(); };
}

/** The Worker Tasks list, while open with nothing running. */
export function holdIdle() {
  idleHolders += 1;
  sync();
  return () => { idleHolders = Math.max(0, idleHolders - 1); sync(); };
}

/* ── the page going away and coming back ── */

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (session && session.status === 'running') hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away > AWAY_ALERT_MS && session && session.status === 'running') {
      const minutes = Math.max(1, Math.round(away / 60000));
      window.alert(
        `The screen was off or another app was open for about ${minutes} min. `
        + 'The phone does not record the walk during that time. Keep the app open on the screen while walking.\n\n'
        + `Skrin ditutup atau aplikasi lain dibuka selama kira-kira ${minutes} min. `
        + 'Telefon tidak merekod laluan dalam masa itu. Biarkan aplikasi terbuka di skrin semasa berjalan.');
    }
  });
}

/* A walk saved before the page was let go comes back as soon as IndexedDB has
   answered, and is watched from then on. If one was started in the meantime
   that is the one kept: a late answer never replaces a walk in progress. */
T.load().then((restored) => {
  if (session === null) session = restored;
  sync();
  notifySession();
}).catch(() => { sync(); });

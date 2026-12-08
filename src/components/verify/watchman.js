/* MATA MALAM NIGHTS WAITING FOR THE FIELD CONDUCTOR — the rules, on their own.
 *
 * The office: the FC verifies the night watchman record, and the card is the
 * row of the Monthly Night Watchman Record (date, the check-in times, done /
 * total, the night, the guards). So these are the report own rules, COPIED
 * from mjm-ai-system nursery_ops/watchman_report.js (which copied them from
 * the Mata Malam app). Change one, change the other.
 *
 * Pure, no imports, so a test drives the real ones.
 *
 * A night is raised when it is OVER (not In Progress) and nobody has verified
 * it yet, from MM_VERIFY_FROM on. A night with nobody checked in at all is
 * raised too: the office asked for it, so they know the FC saw it.
 */

export const MM_VERIFY_FROM = '2026-12-01';

const DEFAULT_SLOTS = ['18:00', '21:00', '00:00', '03:00', '06:00'];
const DEFAULT_TIMING = { opensBeforeMinutes: 15, windowMinutes: 60 };
const MIN = 60 * 1000;

export const mmCode = (name) => String(name || '').replace(/\s+/g, '').toUpperCase();
const isMain = (c) => /^(BNN|UNN)\d*$/.test(c);

export function shiftDate(now) {
  const d = new Date(now.getTime() - 12 * 60 * MIN);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const offsetOf = (h, m) => (h < 12 ? h + 24 : h) * 60 + m;
function slotLabel(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suf = h < 12 ? 'am' : 'pm';
  return m === 0 ? `${h12}${suf}` : `${h12}:${String(m).padStart(2, '0')}${suf}`;
}
function parseLabel(label) {
  const mt = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(label || '');
  if (!mt) return NaN;
  return offsetOf((Number(mt[1]) % 12) + (mt[3] === 'pm' ? 12 : 0), Number(mt[2] || 0));
}
const isSlotList = (v) => Array.isArray(v) && v.length > 0 && v.every((s) => /^\d{2}:\d{2}$/.test(s));
function sortSlots(list) {
  const off = (s) => { const [h, m] = s.split(':').map(Number); return offsetOf(h, m); };
  return [...list].sort((a, b) => off(a) - off(b));
}
export function clock(label) {
  const off = parseLabel(label);
  if (Number.isNaN(off)) return label;
  return `${String(Math.floor(off / 60) % 24).padStart(2, '0')}:${String(off % 60).padStart(2, '0')}`;
}
function windowOf(date, label, timing) {
  const [y, mo, d] = date.split('-').map(Number);
  const at = new Date(y, mo - 1, d, 0, parseLabel(label)).getTime();
  return at - timing.opensBeforeMinutes * MIN + timing.windowMinutes * MIN;
}
const covers = (log, point) => !log.point || !point || log.point === point;
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/* What System Setting > Mata Malam says about one location */
export function planFor(settings, loc) {
  const s = (settings && settings.locations && settings.locations[loc]) || {};
  const active = typeof s.active === 'boolean' ? s.active : isMain(loc);
  const slots = isSlotList(s.slots) ? sortSlots(s.slots) : [...DEFAULT_SLOTS];
  const tm = settings && settings.timing;
  const timing = tm && Number.isFinite(tm.opensBeforeMinutes) && Number.isFinite(tm.windowMinutes)
    ? { opensBeforeMinutes: tm.opensBeforeMinutes, windowMinutes: tm.windowMinutes } : { ...DEFAULT_TIMING };
  const points = [];
  const pins = settings && settings.pins;
  if (Array.isArray(pins)) {
    pins.forEach((p) => {
      const name = String((p && p.name) || '').trim();
      if (p && mmCode(p.location) === loc && name && !points.includes(name)) points.push(name);
    });
  } else if (pins && typeof pins === 'object' && pins[loc]) points.push(`${loc} pin`);
  return { active, times: slots.map(slotLabel), timing, points: points.length ? points : [''] };
}

/* One location on one night */
export function night(date, loc, plan, logs, now) {
  const mine = logs.filter((l) => l.shift_date === date && mmCode(l.location) === loc && l.status !== 'missed');
  const guards = new Set();
  const times = plan.times.map((time) => {
    const at = mine.filter((l) => l.slot === time);
    const np = at.find((l) => l.status === 'no_patrol');
    const done = !!np || plan.points.every((pt) => at.some((l) => covers(l, pt)));
    at.forEach((l) => { if (l.worker_name) guards.add(l.worker_name); });
    const closes = windowOf(date, time, plan.timing);
    return { time, done, state: np ? 'rain' : (done ? 'ok' : (now < closes ? 'wait' : 'no')), reason: np ? (np.reason || '') : '' };
  });
  const done = times.filter((t) => t.done).length;
  const state = !times.length ? null
    : (done === times.length ? (times.some((t) => t.state === 'rain') ? 'rain' : 'ok')
      : (times.some((t) => t.state === 'wait') ? 'wait' : 'no'));
  return { date, loc, times, done, state, guards: [...guards] };
}

/* Every location Mata Malam patrols: the settings own keys and the three main nurseries */
export function patrolledLocations(settings) {
  const keys = new Set(['BNN', 'UNN1', 'UNN2']);
  Object.keys((settings && settings.locations) || {}).forEach((k) => keys.add(mmCode(k)));
  return [...keys].filter((loc) => planFor(settings, loc).active).sort();
}

/* The nights waiting for the FC: over, NOT COMPLETED, not verified, from the floor on.
   `mine` narrows the locations (null is every one). Newest first, the way the
   report opens. `checked` is a Set of 'LOC|YYYY-MM-DD'. */
export function nightsToVerify({ settings, logs, checked, mine = null, now = Date.now(), from = MM_VERIFY_FROM }) {
  const today = shiftDate(new Date(now));
  const out = [];
  patrolledLocations(settings).forEach((loc) => {
    if (mine && !mine.has(loc)) return;
    const plan = planFor(settings, loc);
    for (let d = today; d >= from; d = addDays(d, -1)) {
      if (checked && checked.has(loc + '|' + d)) continue;
      const n = night(d, loc, plan, logs, now);
      // A night with every time done needs nobody: it is approved by itself,
      // and the office report reads it that way (watchman_report.js). Only a
      // night NOT completed waits for the FC.
      if (n.state === 'no') out.push(n);
    }
  });
  return out.sort((a, b) => (b.date.localeCompare(a.date)) || a.loc.localeCompare(b.loc));
}

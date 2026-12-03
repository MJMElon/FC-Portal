/**
 * A walked track: the maths, with nothing on screen and nothing async.
 *
 * Kept apart from the map so it can be tested in plain node — the awkward
 * parts of a GPS track are all decisions about which fixes to believe, and
 * those are exactly the parts worth having a test for.
 *
 * A point is [lng, lat, t, acc]:
 *   lng, lat  degrees, six decimals. Longitude FIRST — the same order the
 *             site boundary uses (see scan_system_setting.html, which says the
 *             same thing rather more loudly), and the order GeoJSON wants. Get
 *             it backwards and the track is not obviously wrong, it is just
 *             somewhere in the sea.
 *   t         seconds since the track started. Not a timestamp per point: a
 *             thousand full ISO strings is most of the size of the record.
 *   acc       the phone's own radius in metres, kept so a track can be judged
 *             later rather than only believed.
 */

/** Below this, a fix is good enough to START a recording. */
export const START_ACCURACY_M = 30;

/**
 * And below THIS, a fix is good enough to keep during one. Looser on purpose:
 * a track that stops the moment somebody walks under a shade house is worse
 * than one with a slightly soft corner in it, and the accuracy is stored per
 * point so a soft corner can be seen for what it is.
 */
export const KEEP_ACCURACY_M = 50;

/**
 * A fix nearer than this to the last one is not a step, it is the GPS
 * breathing. The floor of the step; see routeMinStep.
 */
export const MIN_STEP_M = 3;

/**
 * The step is looser where the fix is worse: half the accuracy circle, never
 * under 3 m and never over 8 m. A standing phone with a wide circle then does
 * not draw a scribble, and a clear fix still records every few metres.
 * The same rule Night Watchman uses (routeMinStep in its app.js).
 */
export const MAX_STEP_LIMIT_M = 8;
export function routeMinStep(accuracy) {
  return Math.min(MAX_STEP_LIMIT_M, Math.max(MIN_STEP_M, (accuracy || 0) / 2));
}

/**
 * And this long without a fix, while recording, is not a quiet stretch — it is
 * a line that has STOPPED GROWING, and the commonest reason is the screen
 * going to sleep. The phone gives a position every second or two in the open;
 * three quarters of a minute of nothing has never been the sky.
 *
 * It is a number rather than a feeling because the screen says it out loud:
 * a track that quietly stops is how somebody walks a whole plot for nothing.
 */
export const STALL_AFTER_S = 45;

/** How long the line has been standing still, in whole seconds. */
export function stalledFor(lastFixAtMs, nowMs) {
  if (!lastFixAtMs) return 0;
  return Math.max(0, Math.round((nowMs - lastFixAtMs) / 1000));
}

/** Is that long enough to be worth saying? */
export function isStalled(lastFixAtMs, nowMs) {
  return stalledFor(lastFixAtMs, nowMs) >= STALL_AFTER_S;
}

const R = 6371000;                      // metres
const rad = (d) => (d * Math.PI) / 180;

/** Metres between two [lng, lat] points, on the sphere. */
export function metresBetween(a, b) {
  if (!a || !b) return 0;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const la1 = rad(a[1]), la2 = rad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Six decimals, so the numbers stop growing. About a tenth of a metre. */
const six = (n) => Number(Number(n).toFixed(6));

/**
 * Offer a fix to a track.
 *
 * Returns { points, distance, added, why } — the track either with the point
 * on the end or exactly as it was, and the reason when it was not taken, which
 * is what the screen shows so the worker is never left wondering why the line
 * stopped growing.
 */
export function addFix(state, fix) {
  const points = state.points || [];
  const distance = state.distance || 0;

  if (!fix || fix.lat == null || fix.lng == null) {
    return { points, distance, added: false, why: 'nofix' };
  }
  if (fix.accuracy != null && fix.accuracy > KEEP_ACCURACY_M) {
    return { points, distance, added: false, why: 'weak' };
  }

  const p = [six(fix.lng), six(fix.lat),
             Math.max(0, Math.round(fix.t || 0)),
             fix.accuracy == null ? null : Math.round(fix.accuracy)];

  if (!points.length) return { points: [p], distance: 0, added: true, why: null };

  const last = points[points.length - 1];
  const step = metresBetween(last, p);
  if (step < routeMinStep(fix.accuracy)) return { points, distance, added: false, why: 'still' };
  // No jump limit: a long gap is kept as a real distance, as Night Watchman
  // keeps it. A wild fix can add distance; a dropped real walk is lost for ever.

  return { points: [...points, p], distance: distance + step, added: true, why: null };
}

/** Can a recording be started on this fix? */
export function mayStart(fix) {
  return !!fix && fix.accuracy != null && fix.accuracy < START_ACCURACY_M;
}

/** "820 m" / "1.4 km" — a distance as somebody would say it. */
export function formatDistance(m) {
  const n = Number(m) || 0;
  return n < 1000 ? `${Math.round(n)} m` : `${(n / 1000).toFixed(2)} km`;
}

/** "8m 40s" — how long the track took. */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
}

/**
 * What is saved with the record.
 *
 * The whole track, plus the summary spelt out beside it — the board lists a
 * nursery's month and must not have to open and add up a thousand points to
 * show "820 m" against a row.
 */
export function trackPayload(state) {
  const points = (state && state.points) || [];
  if (!points.length) return null;
  const first = points[0];
  const startedAt = state.startedAt || null;
  const seconds = points[points.length - 1][2] || 0;
  return {
    track: points,
    points: points.length,
    distance_m: Math.round(state.distance || 0),
    started_at: startedAt,
    // When Stop was pressed, when the walk is known to have been stopped. The
    // last fix is only the last place the phone could see, which can be
    // minutes earlier. Falls back to it for a caller that never passed one.
    ended_at: state.endedAt
      || (startedAt ? new Date(Date.parse(startedAt) + seconds * 1000).toISOString() : null),
    // The time actually walked: Start to Stop with every paused minute taken
    // off. Null where the caller did not measure it, and the screens then fall
    // back to ended minus started, which is what they always showed.
    active_s: state.active_s == null ? null : state.active_s,
    // The first fix, kept in its own columns: "where was this job" is a
    // question the office asks of five hundred rows at once, and it should not
    // cost a JSON array each to answer.
    lat: first[1],
    lng: first[0],
    accuracy: first[3],
  };
}

/** Opens a spot in whatever map the phone uses. */
export function mapsUrl(lat, lng) {
  return `https://www.google.com/maps?q=${Number(lat)},${Number(lng)}`;
}

/**
 * Seconds of walking: from Start to Stop, with every paused minute taken off.
 *
 * `pausedMs` is the total of the paused stretches already finished, and
 * `pausedAt` is set while the walk is paused right now. A walk paused and then
 * stopped counts up to the moment it was PAUSED, not to the moment it was
 * stopped: the minutes after the pause were not walked, however long they sat
 * there before Stop was pressed.
 */
export function activeSecondsOf(state, nowMs) {
  if (!state || !state.startedAt) return 0;
  const start = Date.parse(state.startedAt);
  const end = state.pausedAt ? Date.parse(state.pausedAt) : nowMs;
  const paused = Number(state.pausedMs) || 0;
  return Math.max(0, Math.round((end - start - paused) / 1000));
}

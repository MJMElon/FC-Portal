/**
 * navigator.geolocation.watchPosition, restarted when it goes quiet.
 *
 * A watch can stop answering while the page is ON screen: after the page
 * came back from another app or a dimmed screen (iOS Safari in particular),
 * or when the phone simply drops it. Nothing reports that, so the track goes
 * on looking like a track that is recording, and the record comes out as a
 * straight line from where the fixes stopped to where they started again.
 *
 * So the watch is re-armed (cleared and asked for afresh) when the page comes
 * back into view, and whenever the page is visible and no position has
 * arrived for QUIET_MS. A position that arrives proves the watch is alive,
 * whether or not the track keeps it. Nothing here can give positions to a
 * page that is NOT on screen; that is the browser, and only a store app can.
 *
 * Used by the worker task row (useWorkerTrack.js) and the FC track map
 * (TrackMap.jsx), which are the two recorders.
 */
export const QUIET_MS = 20000;

export function keepWatching(geo, onPos, onErr, opts, env = {}) {
  const doc = env.document !== undefined ? env.document : (typeof document !== 'undefined' ? document : null);
  const now = env.now || (() => Date.now());
  const setI = env.setInterval || ((f, ms) => setInterval(f, ms));
  const clearI = env.clearInterval || ((id) => clearInterval(id));
  let id = null;
  let lastAt = now();
  let stopped = false;
  let rearms = 0;

  const arm = () => {
    if (stopped) return;
    if (id != null) { try { geo.clearWatch(id); } catch (e) { /* */ } }
    lastAt = now();
    id = geo.watchPosition((pos) => { lastAt = now(); onPos(pos); }, onErr, opts);
  };
  const visible = () => !doc || doc.visibilityState !== 'hidden';
  const onVis = () => { if (visible()) { rearms++; arm(); } };

  arm();
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
  const timer = setI(() => {
    if (visible() && now() - lastAt >= QUIET_MS) { rearms++; arm(); }
  }, 5000);

  const stop = () => {
    stopped = true;
    if (id != null) { try { geo.clearWatch(id); } catch (e) { /* */ } }
    id = null;
    clearI(timer);
    if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
  };
  stop.rearms = () => rearms;
  return stop;
}

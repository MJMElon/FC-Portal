import { useCallback, useEffect, useState } from 'react';
import { holdScreenAwake } from '../lib/screenWake.js';
import { START_ACCURACY_M, mayStart } from '../modules/maintenance/track/track.js';
import * as T from './taskTrack.js';
import * as W from './trackWatch.js';

/**
 * The phone's GPS, wired to one walked job.
 *
 * ONE at a time, deliberately. A worker is standing in one plot doing one
 * thing; two tracks running at once would be two lines drawn from the same
 * pocket. Starting a second job stops the first — see `start`.
 *
 * The walk itself lives in trackWatch.js, not here. It is held there so that
 * leaving the Worker Tasks screen does not stop it, which is how Night
 * Watchman's route behaves. This hook only reads it and asks for changes.
 *
 * `watchIdle` asks the watch to run while the list is open with nothing
 * walking, so the accuracy is known before Start is pressed. A track may only
 * begin under START_ACCURACY_M, and a Start that can be pressed and then
 * refuses is worse than one that says why it is grey.
 */
export function useWorkerTrack(watchIdle = false) {
  const [session, setS] = useState(() => W.getSession());
  const [fix, setFix] = useState(() => W.getLastFix());
  const [denied, setDenied] = useState(() => W.getDenied());
  // Re-rendered once a second while running, so the clock on the row moves.
  const [, tick] = useState(0);

  useEffect(() => W.subscribeSession(() => {
    setS(W.getSession());
    setFix(W.getLastFix());
    setDenied(W.getDenied());
  }), []);

  useEffect(() => (watchIdle ? W.holdIdle() : undefined), [watchIdle]);

  const running = !!session && session.status === 'running';

  /* Keeping the screen awake while a walk is running. The whole of the why is
     in lib/screenWake.js. Held only while running. */
  useEffect(() => (running ? holdScreenAwake() : undefined), [running]);

  // The clock. Only while running — a paused row's time is not moving.
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  /* Refuses on a fix too rough to walk from, rather than starting a track that
     the first hundred metres would be a guess at. */
  const start = useCallback((task) => {
    if (!mayStart(W.getLastFix())) return null;
    const next = T.start(task);
    W.setSession(next);
    return next;
  }, []);

  const pause = useCallback(() => W.setSession(T.pause(W.getSession(), new Date())), []);
  const resume = useCallback(() => W.setSession(T.resume(W.getSession(), new Date())), []);

  /** Stop, and hand back what should be saved with the record. */
  const stop = useCallback(() => {
    const payload = T.payload(W.getSession(), new Date());
    W.setSession(null);
    return payload;
  }, []);

  /** Throw the walk away without recording anything. */
  const cancel = useCallback(() => W.setSession(null), []);

  return {
    session,
    denied,
    running,
    fix,
    /* Whether Start may be pressed at all, and the number behind the answer
       so the screen can say why not. */
    canStart: mayStart(fix),
    accuracy: fix && fix.accuracy != null ? fix.accuracy : null,
    needAccuracy: START_ACCURACY_M,
    trackingId: session ? session.id : null,
    elapsed: T.elapsed(session),
    start,
    pause,
    resume,
    stop,
    cancel,
  };
}

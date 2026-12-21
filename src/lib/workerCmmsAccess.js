import { useEffect, useState } from 'react';

/* May this person use Worker CMMS (the Machinery tiles)? That is CMMS 2's
   answer, not this portal's: the tick "Use Worker CMMS" in CMMS 2 User Access
   (Worker CMMS), given to the person's MJM Intranet / CMMS 2 login of the same
   e-mail. Asked of CMMS 2's worker-cmms-check with this portal's own sign-in
   token, which CMMS 2 checks with this project; nothing is taken on trust.

   Not ticked: no Machinery tiles at all. The last answer is kept per e-mail, so
   the tiles stay as they were with no signal; a phone that has never had an
   answer shows none until it gets one (a tick nobody has confirmed is not a
   tick). Which tiles, once allowed, is still lib/machinery.js. */
const CHECK_URL = 'https://qcvbzzdbbqmnrljfnxjp.supabase.co/functions/v1/worker-cmms-check';
const CMMS_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjdmJ6emRiYnFtbnJsamZueGpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg1NDM0ODQsImV4cCI6MjA5NDExOTQ4NH0.PyNPxA_KR9LZ-QzYa5OuGTSYHTjvtG9Fm9ErxXtv-jM';
const keyOf = (email) => `mjm.workerCmms.${String(email || '').toLowerCase()}`;
const modsKeyOf = (email) => `mjm.workerCmmsModules.${String(email || '').toLowerCase()}`;

function kept(email) {
  try {
    const v = localStorage.getItem(keyOf(email));
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}

function keptModules(email) {
  try {
    const v = JSON.parse(localStorage.getItem(modsKeyOf(email)) || 'null');
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/* CMMS 2's last answer for this person: { access, modules }.
   access  true / false, null: none yet.
   modules the keys CMMS 2's Worker CMMS setting opens for the Nursery
           (null: not told, which vetoes nothing — see machineryTiles). */
export function useWorkerCmms(session) {
  const email = session?.user?.email || '';
  const token = session?.access_token || '';
  const [state, setState] = useState(() => ({ access: kept(email), modules: keptModules(email) }));
  useEffect(() => {
    setState({ access: kept(email), modules: keptModules(email) });
    if (!email || !token) return undefined;
    let active = true;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000);
    fetch(CHECK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: CMMS_ANON, authorization: `Bearer ${CMMS_ANON}` },
      body: JSON.stringify({ system: 'nursery', token }),
      signal: ctl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (!active || !r || typeof r.access !== 'boolean') return; // no answer: keep the last one
        const modules = Array.isArray(r.modules) ? r.modules : null;
        try {
          localStorage.setItem(keyOf(email), r.access ? '1' : '0');
          localStorage.setItem(modsKeyOf(email), JSON.stringify(modules));
        } catch { /* private mode */ }
        setState({ access: r.access, modules });
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [email, token]);
  return state;
}

/** true / false: CMMS 2's last answer for this person; null: none yet. */
export const useWorkerCmmsAccess = (session) => useWorkerCmms(session).access;

/* A Machinery tile pressed: open Worker CMMS SIGNED IN as this person, the way
   Mantap does. CMMS 2 checks this portal's sign-in again and hands back a
   one-time CMMS 2 sign-in (token_hash) and a code for the person (mu), which go
   on the link after the route (#/app/fuel?mt=…&mu=…&lang=…) and are read once
   by Worker CMMS (worker/src/lib/linkIn.js in MJM-Machinery-Portal). The same
   press also brings CMMS 2 this portal's Machinery switches, which decide the
   modules inside. No answer (no signal, a refusal): the plain link, as before —
   Worker CMMS then asks for its own sign-in, or keeps the one it has. */
export async function machineryHandover(session, lang) {
  const token = session?.access_token || '';
  if (!token || (typeof navigator !== 'undefined' && navigator.onLine === false)) return '';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(CHECK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: CMMS_ANON, authorization: `Bearer ${CMMS_ANON}` },
      body: JSON.stringify({ system: 'nursery', token, session: true }),
      signal: ctl.signal,
    });
    const a = r.ok ? await r.json() : null;
    if (!a || !a.access || !a.token_hash || !a.mu) return '';
    const q = new URLSearchParams({ mt: a.token_hash, mu: a.mu });
    if (lang === 'en' || lang === 'ms') q.set('lang', lang);
    return q.toString();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/* Tapping a Machinery tile should open it at once, not wait for CMMS 2. So the
   one-time sign-in is asked for AHEAD of the tap (prepareMachinery: when the
   dashboard or the Machinery page shows) and the tap only reads it. A sign-in
   is single-use and only the newest one works, so the answer is kept once,
   used once, and a fresh one is asked for after it is used. One older than
   FRESH_MS is not trusted and is asked for again. */
const FRESH_MS = 4 * 60 * 1000;
let prepared = null; // { key, at, promise, value }

export function prepareMachinery(session, lang) {
  const key = (session?.access_token || '') + '|' + (lang || '');
  if (!session?.access_token) return;
  if (prepared && prepared.key === key && Date.now() - prepared.at < FRESH_MS) return;
  const p = { key, at: Date.now(), value: undefined };
  p.promise = machineryHandover(session, lang).then((v) => { p.value = v; return v; });
  prepared = p;
}

/** The sign-in for a tap: at once when it was prepared, else asked for now. Used once. */
export function takeMachineryHandover(session, lang) {
  const key = (session?.access_token || '') + '|' + (lang || '');
  const p = prepared;
  prepared = null;
  if (p && p.key === key && Date.now() - p.at < FRESH_MS) {
    if (p.value !== undefined && p.value !== '') return p.value; // ready: no waiting
    if (p.value === undefined) return p.promise; // still on its way: wait for it
    // it came back empty (no signal then): ask again now
  }
  return machineryHandover(session, lang);
}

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

function kept(email) {
  try {
    const v = localStorage.getItem(keyOf(email));
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}

/** true / false: CMMS 2's last answer for this person; null: none yet. */
export function useWorkerCmmsAccess(session) {
  const email = session?.user?.email || '';
  const token = session?.access_token || '';
  const [access, setAccess] = useState(() => kept(email));
  useEffect(() => {
    setAccess(kept(email));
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
        try { localStorage.setItem(keyOf(email), r.access ? '1' : '0'); } catch { /* private mode */ }
        setAccess(r.access);
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [email, token]);
  return access;
}


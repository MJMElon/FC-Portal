/* Machinery: the Worker CMMS phone screens, kept in CMMS 2 (the Machinery
   Portal). This portal only LINKS to them, one tile per module:

     Diesel Usage Record            …/worker/?from=nursery#/app/fuel
     Machine Service & Maintenance  …/worker/?from=nursery#/app/service
     Machinery breakdown            …/worker/?from=nursery#/app/breakdown

   WHICH TILES ARE SHOWN IS CMMS 2's ANSWER, not this portal's: the ticks on
   the Nursery row of CMMS 2 → Worker CMMS setting (machinery_worker_systems).
   That table is in another Supabase project and only a CMMS 2 login may read
   it, so it is asked through ONE function there, machinery_worker_system_modules
   (mjm-ai-system/shared/RUN_ME_machinery_modules_for_the_fc_portal.sql), which
   hands out the ticks of one system and nothing else.

   Three answers, and only the first narrows anything:
     - a list the database sent      → exactly those tiles (an empty list: none)
     - no answer (no signal, a refusal, the function not installed yet)
                                     → the last list this phone was given, else
                                       all three. A read that fails changes
                                       nothing — the fail-open rule every gate
                                       here follows. CMMS 2 still decides what
                                       the person may do once it is open.
   What a person may DO there is still their own CMMS 2 User Access. */

export const MACHINERY_SYSTEM = 'nursery';
export const MACHINERY_BASE = 'https://mjmelon.github.io/MJM-Machinery-Portal/worker/';

// The Machinery Portal's own project. The anon key is public — it is in CMMS 2's
// own pages — and can do nothing here but call that one function.
const MACHINERY_URL = 'https://qcvbzzdbbqmnrljfnxjp.supabase.co';
const MACHINERY_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjdmJ6emRiYnFtbnJsamZueGpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg1NDM0ODQsImV4cCI6MjA5NDExOTQ4NH0.PyNPxA_KR9LZ-QzYa5OuGTSYHTjvtG9Fm9ErxXtv-jM';

/* The three modules, in CMMS 2's own order and with its own keys
   (WORKER_MODULES in that repository). Change one, change the other. */
export const MACHINERY_MODULES = [
  { key: 'fuel', path: '/app/fuel', icon: 'fuel', fg: 'text-amber-600', tint: 'bg-amber-100', titleKey: 'dash.machFuel' },
  { key: 'service', path: '/app/service', icon: 'tool', fg: 'text-sky-600', tint: 'bg-sky-100', titleKey: 'dash.machService' },
  { key: 'breakdown', path: '/app/breakdown', icon: 'warning', fg: 'text-rose-600', tint: 'bg-rose-100', titleKey: 'dash.machBreakdown' },
];
const KEYS = MACHINERY_MODULES.map((m) => m.key);

export const machineryUrl = (path) => `${MACHINERY_BASE}?from=${MACHINERY_SYSTEM}#${path}`;

const CACHE = 'mjm.machinery.modules.v1';

/** The ticks this phone was last given, or null when it has never been told. */
export function cachedMachineryModules(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(CACHE) || 'null');
    return Array.isArray(v) ? v.filter((k) => KEYS.includes(k)) : null;
  } catch {
    return null;
  }
}

/**
 * Asks CMMS 2 which modules the Nursery system may open.
 * Resolves to an array of module keys, or null when there was no answer.
 * A system CMMS 2 has no row for is also null: nobody has been asked.
 */
export async function fetchMachineryModules({ fetchImpl = globalThis.fetch, storage = globalThis.localStorage, timeoutMs = 8000 } = {}) {
  if (typeof fetchImpl !== 'function') return null;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(`${MACHINERY_URL}/rest/v1/rpc/machinery_worker_system_modules`, {
      method: 'POST',
      headers: { apikey: MACHINERY_ANON, Authorization: `Bearer ${MACHINERY_ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: MACHINERY_SYSTEM }),
      signal: ctl?.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data)) return null;
    const list = data.filter((k) => KEYS.includes(k));
    try { storage?.setItem(CACHE, JSON.stringify(list)); } catch { /* private mode: not remembered */ }
    return list;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The tiles to draw for a list of keys; null (no answer ever) is all three. */
export function machineryTiles(keys) {
  const allowed = Array.isArray(keys) ? keys : KEYS;
  return MACHINERY_MODULES.filter((m) => allowed.includes(m.key));
}

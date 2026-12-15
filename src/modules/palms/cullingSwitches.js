/* Which culling cases the office has switched OFF on NELOS Setting, Case
   Control, Case Automate (nelos_categories.auto_on, from
   mjm-ai-system/shared/RUN_ME_nelos_auto_on_off.sql).

   THE DATABASE IS THE GATE: a_nelos_auto_gate refuses a case filed under a
   title that is switched off, whatever app or version sends it. This only
   lets the button say so BEFORE it is pressed, which is the paint.

   It fails OPEN: no answer (no signal, no column yet) is nobody having
   switched anything off, and the last answer this phone was given is kept
   for when there is no line. */
import { supabase } from '../../lib/supabase.js';

const KEY = 'mjm.cull.autoOff.v1';

export function cachedOff() {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); }
  catch (e) { return new Set(); }
}

export async function loadOff(names) {
  try {
    const { data, error } = await supabase
      .from('nelos_categories').select('name, auto_on').in('name', names);
    if (error) return null;
    const off = (data || []).filter((r) => r.auto_on === false).map((r) => r.name);
    try { localStorage.setItem(KEY, JSON.stringify(off)); } catch (e) { /* storage blocked */ }
    return new Set(off);
  } catch (e) {
    return null;
  }
}

/* The refusal the gate raises, so the toast can say the real reason. */
export const isAutoOffError = (e) =>
  String((e && (e.message || e)) || '').indexOf('NELOS_AUTO_OFF') >= 0;

/* WHAT IS PENDING VERIFICATION — the two reads, shared.
 *
 * FloatingDock needs a COUNT to badge its icon with, before anybody has
 * tapped anything; VerificationBoard (now the window the icon opens) needs
 * the full rows to draw the cards from. Both used to run their own copy of
 * these two queries — a DO's missing-worker read and a plot's missing-job
 * read — which is exactly the shape of bug this codebase keeps finding:
 * two readers of one question, free to drift apart. So there is one copy
 * of each, here, and both callers go through it.
 */
import { allowedNurseries, canDo, canMaintain, nurseryKey } from './access.js';
import { loadDOsMissingWorkers, loadDOWorkers, loadDropdownData } from '../modules/do/data.js';
import {
  loadTransplantRecords,
  loadTransplantingSince,
  TRANSPLANT_SETUP_NEEDED,
} from '../modules/maintenance/transplantData.js';
import { doIsMine, doNeedsWorkers, LOADING_WORKERS_FROM, plotsOwingJobs } from '../components/verify/pending.js';
import { MM_VERIFY_FROM, nightsToVerify } from '../components/verify/watchman.js';
import { supabase } from './supabase.js';

/* A delivery order whose loading gang was never named, SCOPED to the
   conductor own nurseries the way the transplanting half beside it always
   has been -- the office asked for the two halves to agree: *"BNN acc 只看
   到 BNN 的 plot, UNN1 只看到 UNN1 的 plot"*. The rule itself is
   `doIsMine` in verify/pending.js, where a test can drive it.

   SCOPED HERE AND NOT IN THE CARD, because this one read feeds both the
   dock badge and the board. Narrowing the cards alone would badge the icon
   with a number nobody could find anything behind.

   Fails soft to an empty list: this exists to RAISE work, and raising none
   is better than raising a wrong one over a read that failed. */
export async function loadPendingDOs(permissions) {
  if (!canDo(permissions, 'view')) return { dos: [], plotMap: {}, workers: [] };
  try {
    const [rows, { plots }, ws] = await Promise.all([
      loadDOsMissingWorkers(LOADING_WORKERS_FROM),
      loadDropdownData().catch(() => ({ plots: [] })),
      loadDOWorkers().catch(() => []),
    ]);
    const plotMap = {};
    (plots || []).forEach((p) => { plotMap[p.plot_name] = p.nursery_name; });
    /* The DO page's OWN nursery list, not maintenance's -- they are two
       doors and the office may well narrow one and not the other. Absent
       is every nursery, because access fails open. */
    const allowed = allowedNurseries(permissions, 'do');
    return {
      dos: (rows || [])
        .filter(doNeedsWorkers)
        .filter((d) => doIsMine(d, plotMap, allowed)),
      plotMap,
      workers: ws || [],
    };
  } catch (e) {
    return { dos: [], plotMap: {}, workers: [] };
  }
}

/* A transplanted plot whose four jobs are not all recorded, scoped to the
   same nurseries the Maintenance module scopes itself to — through
   nurseryKey, the same rule the access tick list is matched by everywhere
   else, because it is typed by hand and says "UNN1" where shared_plots
   says "UNN 1". */
export async function loadPendingTransplants(permissions) {
  if (!canMaintain(permissions, 'view')) return [];
  try {
    const allowed = allowedNurseries(permissions, 'maintenance');
    const { plots } = await loadDropdownData();
    const mine = (plots || []).filter((p) => allowed === null
      || allowed.some((a) => nurseryKey(a) === nurseryKey(p.nursery_name)));
    const names = mine.map((p) => p.plot_name);
    if (!names.length) return [];

    const nurseries = [...new Set(mine.map((p) => p.nursery_name).filter(Boolean))];
    /* EVERY plot Seedling Stock lists, not only this conductor own, so the
       read can tell "another nursery plot" from "a plot on NO list". The
       first is correctly not his; the second is on nobody board at all,
       with its four jobs owed and nobody ever asked to record them. */
    const everyPlot = (plots || []).map((p) => p.plot_name).filter(Boolean);
    const [rows, ...recsPer] = await Promise.all([
      loadTransplantingSince(names, undefined, everyPlot),
      ...nurseries.map((n) => loadTransplantRecords(n).catch((e) => {
        if (e && e.message === TRANSPLANT_SETUP_NEEDED) return [];
        throw e;
      })),
    ]);
    const recs = recsPer.flat();
    const nurseryOf = {};
    mine.forEach((p) => { nurseryOf[p.plot_name] = p.nursery_name; });
    return plotsOwingJobs(rows, recs).map((r) => ({
      ...r,
      nursery: nurseryOf[r.plot] || '',
      /* A plot on no nursery list has no sheet to open: TransplantSheet
         loads and saves BY NURSERY, so opening one would file the crew
         under no nursery at all. The card says what to do instead. */
      plotNames: r.unplaced ? [] : mine
        .filter((p) => nurseryKey(p.nursery_name) === nurseryKey(nurseryOf[r.plot] || ''))
        .map((p) => p.plot_name),
    }));
  } catch (e) {
    return [];
  }
}

/* A MATA MALAM NIGHT the Field Conductor has not verified yet — the row of
   the Monthly Night Watchman Record, one card a night a location. Scoped to
   the conductor own nurseries the way Maintenance is (UNN 1 and UNN1 are one
   nursery through nurseryKey). The verifications are
   mata_malam_night_checks (shared/RUN_ME_mata_malam_fc_verify.sql in the
   office repository); a database without that table raises NOTHING, because
   a card whose Verify can never be saved is a card that never goes away.
   Fails soft to an empty list, like the two above. */
export async function loadPendingNights(permissions) {
  if (!canMaintain(permissions, 'view')) return [];
  try {
    const [s, l, c] = await Promise.all([
      supabase.from('mata_malam_settings').select('settings').eq('id', 1).maybeSingle(),
      supabase.from('mata_malam_logs')
        .select('location, point, shift_date, slot, status, worker_name, reason')
        .gte('shift_date', MM_VERIFY_FROM).limit(20000),
      supabase.from('mata_malam_night_checks').select('location, shift_date')
        .gte('shift_date', MM_VERIFY_FROM).limit(20000),
    ]);
    if (s.error || l.error || c.error) return [];
    const allowed = allowedNurseries(permissions, 'maintenance');
    const mine = allowed === null ? null : new Set(allowed.map(nurseryKey));
    const checked = new Set((c.data || []).map((r) => nurseryKey(r.location) + '|' + r.shift_date));
    return nightsToVerify({ settings: (s.data && s.data.settings) || {}, logs: l.data || [], checked, mine });
  } catch (e) {
    return [];
  }
}

/* The FC presses Verify on one night. Who verified comes off the session on
   the database side; the name is what the office report prints. A night
   already verified by somebody else is not an error: it is verified. */
export async function verifyNight(loc, date, name) {
  const { error } = await supabase.from('mata_malam_night_checks')
    .insert({ location: loc, shift_date: date, verified_name: name || null });
  if (error && error.code !== '23505') throw error;
}

/* The badge only — FloatingDock's own count, read before anybody has
   opened the window. Fails soft to null (no badge), the same shape
   pendingCases() answers Nelos with, so a read that could not be reached
   never reads as "nothing pending". */
export async function pendingVerifyCount(permissions) {
  if (!canDo(permissions, 'view') && !canMaintain(permissions, 'view')) return 0;
  try {
    const [{ dos }, tp, mm] = await Promise.all([
      loadPendingDOs(permissions),
      loadPendingTransplants(permissions),
      loadPendingNights(permissions),
    ]);
    return dos.length + tp.length + mm.length;
  } catch (e) {
    return null;
  }
}

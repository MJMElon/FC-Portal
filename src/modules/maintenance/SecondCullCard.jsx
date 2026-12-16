import { useEffect } from 'react';
import { supabase } from '../../lib/supabase.js';
import {
  SECOND_CULL_TYPE,
  TRANSPLANT_TYPES,
  culledKeys,
  dueItems,
  monthKeyOf,
  nurseryCaseText,
  transplantMonthOf,
  secondCullShownOn,
  readSecondCullDay,
  withoutCulled,
} from './secondCull.js';

/**
 * 2nd cull (Pusing Polibeg). Draws nothing: from the 7th it opens the month
 * Nelos cases, one per nursery. See the component at the foot.
 */

const PAGE = 1000;

// PostgREST answers at most 1,000 rows per request, so every read below is
// paged, and a silent cut is never taken as the end of the list.
async function readAllPages(build) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const TRANSPLANT_COLS = 'plot_name, batch_name, transaction_date, created_at, transaction_type';

/**
 * The rows the due list is worked out from, for one due month.
 *
 * A batch is due in the month after four months only when its FIRST transplant
 * into that plot was in the transplant month, so two reads are needed:
 *   1. every transplant in the transplant month (the candidates), and
 *   2. every EARLIER transplant of those same batches, which knocks out any
 *      that were first transplanted before that month.
 * Both are small. Nothing older than the batches on the list is read.
 */
async function readTransplants(dueYm) {
  const tYm = transplantMonthOf(dueYm);
  const from = `${tYm}-01`;
  const [y, m] = tYm.split('-').map(Number);
  const to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;

  const inMonth = await readAllPages(() => supabase
    .from('shared_inventory_logs')
    .select(TRANSPLANT_COLS)
    .in('transaction_type', TRANSPLANT_TYPES)
    .gte('transaction_date', from)
    .lt('transaction_date', to)
    .order('id', { ascending: true }));

  const batches = [...new Set(inMonth.map((r) => r.batch_name).filter(Boolean))];
  if (!batches.length) return inMonth;

  const earlier = await readAllPages(() => supabase
    .from('shared_inventory_logs')
    .select(TRANSPLANT_COLS)
    .in('transaction_type', TRANSPLANT_TYPES)
    .in('batch_name', batches)
    .lt('transaction_date', from)
    .order('id', { ascending: true }));

  return [...inMonth, ...earlier];
}

/**
 * Every 2nd cull on record, as plot-and-batch keys.
 *
 * NOT SCOPED TO THE DUE BATCHES, and that is the point: the key rule is
 * batchKey/plotKey, so scoping by an `in` on the normalised names would match
 * the column only while every batch_name happens to be plain alphanumeric --
 * true of all 658 transplant and cull rows today, and luck rather than a rule.
 * It is one 2nd cull per batch per plot, about fifteen a month, and the read
 * is paged, so the whole of it is one request.
 */
async function readCulled() {
  return culledKeys(await readAllPages(() => supabase
    .from('shared_inventory_logs')
    .select('plot_name, batch_name')
    .eq('transaction_type', SECOND_CULL_TYPE)
    .order('id', { ascending: true })));
}

/* NOTHING IS DRAWN. The office: "现在我不要这个出现在FC portal, 我要7号自动开case在
   Nelos, 一个nursery开一个case, assign 给各自的FC". From the 7th, opening the
   FC Portal opens the month cases that are not open yet, one per nursery,
   through nops_2nd_cull_open_fc (shared/RUN_ME_2nd_cull_fc_cases.sql), which
   assigns each to the Field Conductor Worker System files under it and opens
   each only once whoever asks. The office Batch Record page does the same.
   The FC answers the case in Nelos; when every nursery case is Resolved or
   Closed the database opens the drone case. */
export default function SecondCullCard({ online }) {
  useEffect(() => {
    if (online === false) return;
    let gone = false;
    (async () => {
      try {
        if (!secondCullShownOn(new Date(), await readSecondCullDay(supabase)) || gone) return;
        const month = monthKeyOf();
        const { data: st, error } = await supabase.rpc('nops_2nd_cull_status', { p_month: month });
        if (error) throw error;
        const todo = (st || []).filter((r) => !r.opened).map((r) => r.nursery);
        if (!todo.length || gone) return;
        const { items: all } = dueItems(await readTransplants(month), month);
        /* A PLOT ALREADY CULLED IS NOT ASKED FOR AGAIN -- withoutCulled says
           why. A READ THAT FAILED OPENS NOTHING: the case opens ONCE a month
           and the database returns early ever after, so a list that could not
           be checked is a list that is wrong for the month with no way back.
           Throwing leaves the month unopened and the next load asks again. */
        const items = withoutCulled(all, await readCulled());
        if (gone) return;
        for (const n of todo) {
          const { plots, body } = nurseryCaseText(month, n, items[n] || []);
          const { error: oe } = await supabase.rpc('nops_2nd_cull_open_fc',
            { p_month: month, p_nursery: n, p_plots: plots, p_body: body });
          if (oe) throw oe;
        }
      } catch (e) {
        console.warn('[2nd cull] the nursery cases could not be opened:', e);
      }
    })();
    return () => { gone = true; };
  }, [online]);
  return null;
}

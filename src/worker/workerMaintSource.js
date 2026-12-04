/*
 * The Maintenance board's data, for somebody signed in with a PIN.
 *
 * It answers the same questions modules/maintenance/data.js answers, in the
 * same shapes, so the FC Portal's Maintenance module renders unchanged for a
 * worker — the same week card, the same month timeline, the same ticks. What
 * differs is underneath: a worker is `anon` and cannot read shared_plots,
 * nops_maint_field_records, nops_maint_state or nops_maint_published at
 * all, so every question goes to a worker_* database function which checks
 * the token and the boundary before it answers.
 *
 * Two things are deliberately NOT the same:
 *
 *   deleteRecord  refuses. Correcting a record already made is the office's
 *                 job, not the job of whoever happens to be holding a phone.
 *                 The module hides the control too, but a screen that hides a
 *                 button is not the same as a thing that cannot be done.
 *
 *   photos        go up through a TICKET rather than straight into the
 *                 bucket. See uploadPhotos below, and workerApi.photoTicket,
 *                 for why an `anon` sign-in cannot simply be given the
 *                 bucket.
 */

import { dataUrlToBlob } from '../lib/image.js';
import { supabase } from '../lib/supabase.js';
import { PERMANENT, flushOutbox, isOnline, listJobs, looksOffline, queueJob } from '../lib/outbox.js';
import { sortRecords, workTypeByKey } from '../modules/maintenance/helpers.js';
import { batchKey, plotKey, replantParent } from '../modules/maintenance/plotBatches.js';
import { applicableSchedules } from '../modules/maintenance/schedule.js';
import { applyCompanySwitches } from '../lib/portalSettings.js';
import * as api from './workerApi.js';
import {
  cacheBatches, cacheData, cacheExtraTasks, cacheRoster, cacheSchedules,
  cachedBatches, cachedData, cachedExtraTasks, cachedRoster, cachedSchedules,
} from './workerOffline.js';

/* Its own queue kind, separate from the FC portal's 'maint_record'. The two
   can sit in one browser — a Field Conductor's phone that a worker borrowed —
   and a job queued by one must not be flushed by the other, which would send
   it under the wrong name and against the wrong boundary. */
export const WORKER_MAINT_JOB = 'worker_maint_record';

/* HOW OLD A CACHED PLOT BALANCE MAY BE AND STILL BE BELIEVED: NOUGHT.

   It shipped as a day, which is the span of one shift away from signal, and
   the office closed the door the rest of the way in one sentence — *"只要
   一没有苗 不管怎样工人那边都看不到 做得到吗？？"*

   IT IS DONE BY NOT ASKING THE CACHE AT ALL, and there is no other way: a
   phone with no signal cannot know a 3rd culling was keyed an hour ago, so
   any window at all is a window in which an emptied replant is still being
   offered. Nought is the only number that answers their sentence.

   WHAT IT COSTS, and it was said before it was done: a worker standing in a
   replant that really does have seedlings, with no signal, is offered no
   chip either, and that morning has to be keyed by the Field Conductor —
   whose picker is `shared_plots` and has never asked this question. The
   office chose that with the cost in front of them.

   It is kept as a NAMED NUMBER rather than deleted so the decision has one
   place to live and one line to change the day they want the window back.
   The write stays too: `cacheBatches` still records every good read, so
   putting an hour here is the whole of it. */
export const BATCHES_GOOD_FOR_H = 0;

/** The record shape the module expects, from what the RPC returns. */
function asRecords(rows) {
  return sortRecords(rows || []);
}

/** batchMap: plot key → [{ batch, qty }], newest batch number last. */
function asBatchMap(rows) {
  const out = new Map();
  for (const r of rows || []) {
    const pk = plotKey(r.plot_name);
    if (!pk) continue;
    if (!out.has(pk)) out.set(pk, []);
    out.get(pk).push({ batch: r.batch_name, qty: Number(r.qty || 0) });
  }
  out.forEach((list) => list.sort(
    (a, b) => (parseInt(batchKey(a.batch), 10) || 0) - (parseInt(batchKey(b.batch), 10) || 0)
  ));
  return out;
}

/** What the phone actually sends when a job is recorded. */
function payloadOf(args) {
  const { plot, workTypeKey, date, qty, chemical, remark, batches, weekNo, scheduleMonth,
          gps, photos } = args || {};
  const wt = workTypeByKey(workTypeKey);
  return {
    /* The pictures themselves, as data: URLs, and NOT part of the row.
       They travel in the queued job so a job recorded in a plot with no
       signal still has its photos when the phone walks back into coverage —
       which is the whole reason the outbox is IndexedDB and not
       localStorage. send() lifts them out and turns them into links before
       anything reaches the database. */
    photos: (photos || []).filter(Boolean),
    plot_name:  plot && plot.plot_name,
    work_type:  workTypeKey,
    jenis:      wt ? wt.jenis : null,
    work_date:  date,
    qty:        qty === '' || qty == null ? null : qty,
    chemical:   chemical || null,
    remark:     remark || null,
    batch_name: batches && batches.length ? batches.join(', ') : null,
    week_no:    weekNo || null,
    schedule_month: scheduleMonth || null,
    // The track walked, when the GPS switch is on for this worker and they
    // recorded one. worker_submit_maint writes these only if the columns are
    // there, so a database part way through the migrations still takes the job.
    gps_lat:        (gps && gps.lat) ?? null,
    gps_lng:        (gps && gps.lng) ?? null,
    gps_accuracy:   (gps && gps.accuracy) ?? null,
    gps_track:      (gps && gps.track) || null,
    gps_points:     (gps && gps.points) ?? null,
    gps_distance_m: (gps && gps.distance_m) ?? null,
    gps_started_at: (gps && gps.started_at) || null,
    gps_ended_at:   (gps && gps.ended_at) || null,
    // Written by set_track_active after the row exists: the submit function
    // does not take it, so it is sent on its own (see send below).
    gps_active_s:   (gps && gps.active_s != null) ? gps.active_s : null,
  };
}

/* Thrown when the office has photos switched off, or the database has not
   had RUN_ME_worker_photos.sql run over it yet. Not a network failure, so
   the job must not sit in the queue for ever waiting for one — the work goes
   in without the pictures and the worker is told which half is missing. */
const NO_PHOTOS = 'WORKER_PHOTOS_REFUSED';

/**
 * The pictures, up to the documents bucket, through a ticket.
 *
 * Three steps and each has a reason:
 *
 *   ask     worker_photo_ticket checks the token AND the photos switch, in
 *           the database, where a tampered-with app cannot argue. This is the
 *           gate; the camera button on the row is only a courtesy.
 *   upload  into worker_photos/<ticket>/ — the only path in the bucket that
 *           an `anon` sign-in can write, and only while the ticket lives.
 *   burn    worker_photo_done, so the ten-minute window closes in seconds.
 *
 * Best effort per PICTURE, like the FC portal's own uploader: one photo that
 * will not go up is left out rather than losing the record it belongs to. A
 * refused TICKET is different and is raised, because that is the office
 * having said no and it has to be visible.
 */
async function uploadPhotos(token, dataUrls, { plot_name, work_type, work_date }) {
  let ticket;
  try {
    ticket = await api.photoTicket(token);
  } catch (e) {
    if (looksOffline(e)) throw e;                 // try the whole job again later
    throw new Error(NO_PHOTOS);
  }
  if (!ticket) throw new Error(NO_PHOTOS);

  const safe = (s) => String(s || '').replace(/[^0-9A-Za-z_-]+/g, '_');
  const stem = `${safe(work_date)}_${safe(plot_name)}_${safe(work_type)}`;
  const urls = [];
  try {
    for (let i = 0; i < dataUrls.length; i++) {
      try {
        // .jpg, because the storage rule insists on it — a bucket that can be
        // handed anything by an anonymous caller is a bucket that will be.
        const path = `worker_photos/${ticket}/${stem}_${Date.now()}_${i}.jpg`;
        const { error } = await supabase.storage.from('documents')
          .upload(path, dataUrlToBlob(dataUrls[i]), { contentType: 'image/jpeg', upsert: true });
        if (error) { console.warn('[worker-maint] photo upload failed:', error.message); continue; }
        const { data } = supabase.storage.from('documents').getPublicUrl(path);
        if (data && data.publicUrl) urls.push(data.publicUrl);
      } catch (e) {
        console.warn('[worker-maint] photo upload failed:', e);
      }
    }
  } finally {
    await api.photoDone(token, ticket);
  }
  return urls;
}

export function makeWorkerMaintSource(token, workerId = null) {
  /**
   * One job, sent: the pictures up to storage, then the row that links to
   * them. Used by submitRecord and again by the flush, so a record made with
   * no signal takes exactly the same path when it finally goes.
   *
   * Answers whether the photos had to be left behind, rather than throwing
   * over them — the WORK is the thing being recorded, and a picture that
   * cannot be attached must not cost somebody their morning.
   */
  async function send(payload) {
    const { photos, ...row } = payload || {};
    const fresh   = (photos || []).filter((u) => u && String(u).startsWith('data:'));
    const already = (photos || []).filter((u) => u && !String(u).startsWith('data:'));

    let urls = already;
    let dropped = false;
    if (fresh.length) {
      try {
        urls = already.concat(await uploadPhotos(token, fresh, row));
      } catch (e) {
        if (e && e.message === NO_PHOTOS) {
          console.warn('[worker-maint] photos are switched off, or not migrated — recording without them');
          dropped = true;
        } else {
          throw e;                                 // offline: the whole job waits
        }
      }
    }
    const id = await api.submitMaintenance(token, {
      ...row,
      photo_urls: urls.length ? urls.join(',') : null,
    });
    // The time walked, with paused minutes left out. Its own call, after the
    // row exists, because the submit function predates the column. A failure
    // here costs the duration only — the job and the track are already saved.
    if (row.gps_active_s != null && id) {
      try { await api.setTrackActive(token, id, row.gps_active_s); }
      catch (e) { console.warn('[worker-maint] time walked could not be saved', e); }
    }
    return { dropped };
  }

  return {
    /* The list, and what has already been done against it.
     *
     * Kept on the phone after every good read and served from there when the
     * network cannot answer. Without this a worker who reopened the portal in
     * a plot was shown an empty list under "Everything on the plan is done.
     * Well done." — which is not a blank screen, it is a wrong instruction,
     * and this screen IS the instruction.
     *
     * `fromCache` lets the list say which it is showing. A REFUSAL is still
     * raised: "you are not signed in", "the module is switched off for you"
     * are answers the worker has to be given, and covering them with
     * yesterday's copy would hide a supervisor's decision behind a screen
     * that looks like it is working. */
    async loadData() {
      const fallback = () => {
        const hit = cachedData(workerId);
        return {
          plots: (hit && hit.plots) || [],
          records: asRecords((hit && hit.records) || []),
          fromCache: true,
          cachedAt: (hit && hit.at) || 0,
        };
      };
      if (!isOnline()) return fallback();
      try {
        const [plots, records] = await Promise.all([
          api.plots(token),
          /* As many as the function will give. Five hundred was the same
             fault the FC portal's own read had: at a hundred records a day
             it is five days, and a worker looking for last week's job was
             told it had never happened. worker_maint_records carries the
             summary and not the track precisely so it can afford this — see
             shared/create_worker_portal.sql, and the date window
             shared/RUN_ME_worker_records_window.sql puts on it. */
          api.maintRecords(token, 2000),
        ]);
        const out = { plots: plots || [], records: asRecords(records) };
        cacheData(workerId, out);
        return out;
      } catch (e) {
        if (looksOffline(e)) return fallback();
        throw e;
      }
    },

    /* ── A STALE BALANCE OFFERS A PLOT THAT HAS NOTHING STANDING IN IT ──
       The office found it on their own board: U14-R and U15-R were recorded
       by two workers on 26 and 28 Nov, and BOTH had been emptied by a 3rd
       culling weeks earlier — *"28号U14-R U15-R根本没有苗 没有的话 就不可以
       show 那工人怎么按到?"*

       They are right, and the live rule is not what let it through: this map
       is read for ONE question — which of this worker's -R plots have
       seedlings standing — and `worker_plot_batches` answers `qty > 0` off
       the Movement Report, which has had no row for either plot since early
       November. Asked online, neither plot can draw a chip.

       THE HOLE IS THIS CACHE, which had no age at all. `batchesAt` was
       written on every good read and then read by nobody, so a phone that
       last got a good answer while the replant still had stock went on
       offering it FOR EVER — and those two records were queued in the
       outbox for days, which is a phone that had no signal, which is
       exactly when the fallback is reached.

       SO IT IS NOT ASKED AT ALL — see BATCHES_GOOD_FOR_H, which the office
       closed from a day to nought: *"只要一没有苗 不管怎样工人那边都看不到"*.
       The direction is the safe one. A chip that is not offered costs a
       tap: the plot is still on the FC Portal's own picker, which is
       `shared_plots` and not this. A chip offered wrongly costs a record
       against ground with nothing growing on it — which is somebody keying
       a morning the office then has to find, question and send back.
       Nothing else on the list is touched: the schedule, the plots and the
       records keep their own caches, so a worker offline for a week still
       has the whole of the office's own list, minus the replant chips.

       THE AGE TEST STAYS THOUGH THE WINDOW IS NOUGHT, because the window is
       one number and this is where it would bite. MEASURED IN BOTH
       DIRECTIONS, like the parked walk: a phone whose clock runs ahead
       caches in the future, and a one-sided test would keep exactly the
       copy it should drop. */
    async loadPlotBatches() {
      const fallback = () => {
        /* NOUGHT MEANS NEVER, spelled out rather than left to `age > 0` —
           which would believe a copy written in the same millisecond, and a
           rule the office reads as absolute must not have a case in it. */
        if (!(BATCHES_GOOD_FOR_H > 0)) return new Map();
        const hit = cachedBatches(workerId);
        if (!hit) return new Map();
        const age = Math.abs(Date.now() - (Number(hit.at) || 0));
        if (age > BATCHES_GOOD_FOR_H * 3600e3) return new Map();
        return hit.map;
      };
      if (!isOnline()) return fallback();
      try {
        const map = asBatchMap(await api.plotBatches(token));
        cacheBatches(workerId, map);
        return map;
      } catch (e) {
        if (looksOffline(e)) return fallback();
        // The office's balance view may not exist yet. The board copes with
        // no batches; it must not fail to open over it.
        console.warn('[worker-maint] batches unavailable:', e && e.message);
        return new Map();
      }
    },

    /* The module asks for named nurseries and a month. Which nurseries is
       already decided by the boundary, so that argument is ignored here — but
       the month is not, and neither is what has to happen to the rows before
       the board can read them.

       applicableSchedules is the same step data.js takes on the FC side: it
       picks the plan that applies (the office carries a plan forward without
       writing a row, so the newest month at or before this one wins) and
       migrates payloads saved under the older manuring/inter-row shape.
       Returning the raw rows instead left every week chip empty, because the
       board was handed a shape it does not read. */
    async loadSchedules(_keys, monthLabel) {
      /* The plan matters more here than anywhere: it IS the to-do list. Lose
         it and the screen has nothing to put on the list, and says the period
         is clear. Cached per month, which is the unit the board asks for. */
      const fallback = () => (cachedSchedules(workerId, monthLabel) || { rows: [] }).rows;
      if (!isOnline()) return fallback();
      try {
        const rows = applicableSchedules(await api.schedules(token), monthLabel);
        cacheSchedules(workerId, monthLabel, rows);
        return rows;
      } catch (e) {
        if (looksOffline(e)) return fallback();
        console.warn('[worker-maint] schedules unavailable:', e && e.message);
        return [];
      }
    },

    /* The rows a Field Conductor added to a month the office never planned.
       Merged onto the list by periodTasks; see extraTasks.js for why they do
       not live in the plan itself.

       EVERY FAILURE IS AN EMPTY LIST and never a throw. The list of work is
       the office's plan, and this is an addition to it: a database that has
       not run the SQL, a refusal, a function PostgREST has not reloaded yet
       — none of those may take the to-do list away from somebody standing in
       a plot. Offline it answers from the cache like the plan does. */
    async loadExtraTasks(_keys, monthLabel) {
      const fallback = () => (cachedExtraTasks(workerId, monthLabel) || { rows: [] }).rows;
      if (!isOnline()) return fallback();
      try {
        const rows = (await api.extraTasks(token)).filter(
          (r) => String((r && r.month) || '') === String(monthLabel || '')
        );
        cacheExtraTasks(workerId, monthLabel, rows);
        return rows;
      } catch (e) {
        if (looksOffline(e)) return fallback();
        console.warn('[worker-maint] extra tasks unavailable:', e && e.message);
        return [];
      }
    },

    /* Offline goes straight to the queue; online is tried and only queued if
       the attempt failed for a reason a retry could fix. A worker in a plot
       with no signal gets an answer immediately and never loses the morning.

       A refusal — outside your boundary, module switched off — is NOT such a
       reason, and is raised so the worker is told now rather than finding out
       nothing was ever recorded. */
    async submitRecord(args) {
      const payload = payloadOf(args);
      if (!isOnline()) {
        await queueJob(WORKER_MAINT_JOB, payload);
        return { queued: true };
      }
      try {
        const { dropped } = await send(payload);
        return { queued: false, photosDropped: dropped };
      } catch (e) {
        if (looksOffline(e)) {
          await queueJob(WORKER_MAINT_JOB, payload);
          return { queued: true };
        }
        throw e;
      }
    },

    /* The colleagues this worker may credit a job to.
     *
     * This used to be null — no roster for a PIN sign-in at all — on the
     * reasoning that a worker recording their own morning has already
     * answered the question, and a list of colleagues is a way to credit work
     * to the wrong person. That is a judgement about how a nursery is run,
     * not a fact about the software, and it is the office's to make: it is a
     * switch now, in System Setting and on the worker's own row, and this
     * just answers when asked.
     *
     * Names only, and only inside the boundary — worker_maint_roster, not the
     * Settings screen's roster. The module asks only when the `workers`
     * switch is on, and a database without the function simply has no tick
     * list rather than a broken form.
     */
    /* One record's walked line, fetched only when somebody opens that job.
       A database that has not run RUN_ME_worker_track_view.sql simply has no
       function to call, and the summary then shows the distance without the
       map rather than failing to open. */
    async loadTrack(id) {
      try {
        return await api.maintTrack(token, id);
      } catch (e) {
        console.warn('[worker-maint] track unavailable:', e && e.message);
        return null;
      }
    },

    async loadWorkers() {
      const fallback = () => (cachedRoster(workerId) || { rows: [] }).rows;
      if (!isOnline()) return fallback();
      try {
        const rows = await api.maintRoster(token);
        cacheRoster(workerId, rows || []);
        return rows;
      } catch (e) {
        if (looksOffline(e)) return fallback();
        console.warn('[worker-maint] roster unavailable:', e && e.message);
        return [];
      }
    },

    deleteRecord() {
      return Promise.reject(new Error('Only the office can remove a record.'));
    },

    flushQueue() {
      return flushOutbox({
        [WORKER_MAINT_JOB]: async (payload) => {
          try {
            // The same send() the online path uses, so the photos a worker
            // attached in a plot with no signal go up when the signal comes
            // back rather than being dropped on the way out of the queue.
            await send(payload);
          } catch (e) {
            if (looksOffline(e)) throw e;          // try again later
            throw new Error(PERMANENT);            // the database refused it
          }
        },
      });
    },

    async pending() {
      const jobs = await listJobs();
      return jobs.filter((j) => j.kind === WORKER_MAINT_JOB);
    },
  };
}

/* What the module's access checks should conclude about a worker.
 *
 * Built here rather than special-casing lib/access.js: the rules there are
 * the rules, and a worker's boundary is just another way of arriving at the
 * same two answers — which nurseries, and which actions.
 *
 *   record   yes, that is the whole point of the portal — unless a supervisor
 *            has switched it off in the Worker Portal's Settings
 *   edit     no, and `delete` likewise. Both are answered here rather than
 *            left absent, because an absent one now falls back to "is this an
 *            Operation admin" and a worker must not depend on that staying
 *            false. There is no worker_* function to change or remove a record
 *            with either, so the buttons would fail on the phone.
 *   export   no; a worker does not need the nursery's month as a spreadsheet
 *
 * `actions` is the worker's own row of switches — portal.actions.maintenance,
 * set per worker in Settings, the same keys the office sets per Field
 * Conductor. It goes in LAST so a supervisor's answer wins, and anything not
 * set there is left absent so functions.js can apply the documented default
 * rather than this file inventing a second one.
 *
 * `workers` used to be forced off here and is not any more — the tick list is
 * the office's decision, and worker_maint_roster answers it with names inside
 * the boundary and nothing else.
 *
 * `photos` was forced off here too, and that was not a judgement either: there
 * was no upload path for a PIN sign-in at all, because the documents bucket
 * takes uploads from `authenticated` and a worker is `anon` with a public
 * key. There is one now — a ticket, minted by the database against the
 * worker's own token and good for one folder for ten minutes. See
 * uploadPhotos above and shared/RUN_ME_worker_photos.sql. So the switch is
 * left alone and answered honestly, which is what it looked like it did all
 * along.
 */
export function workerPermissions(boundary, actions, company) {
  const nurseries = boundary && boundary.nurseries;
  const a = (actions && actions.maintenance) || {};
  const built = {
    manage_users: false,
    modules: {},
    scan_nurseries: Array.isArray(nurseries) ? { maintenance: nurseries } : {},
    scan_actions: {
      maintenance: {
        ...a,
        view: true,
        record: a.record === false ? false : true,
        edit: false,
        delete: false,
        export: false,
      },
    },
  };
  /* And then the company's own vetoes over the top of all of it — the switches
     on System Setting → Portal View & Function, which reach this phone with
     the sign-in because `anon` cannot read that table for itself. Off beats
     on, so this can only ever take something away. */
  return applyCompanySwitches(built, company);
}

/* The plot half of a boundary, as a predicate. null means every plot in the
   allowed nurseries, which is what most workers have.

   A PLOT CARRIES ITS OWN REPLANT, and the office asked for it in the one
   sentence that says why it cannot be keyed by hand: *"月头 没有B3-R 结果
   15号那天B3-R出现 … 如果有做B3-R就按B3-R 如果两边都有做 B3 和 B3-R都要按"*.

   A -R plot is MADE mid-month, by a 3rd-culling transfer landing on ground
   that did not exist as a plot the day before — so a boundary keyed at the
   start of the month cannot possibly name it, and the office would have to
   re-key every bounded worker the morning one appears. plotKey KEEPS THE
   DASH, deliberately, because B3 and B3-R are two different plots with two
   different balances; so "B3" and "B3-R" are two different keys and the
   replant was silently outside the boundary for ever.

   WHAT THAT COST IS THE OFFICE'S OWN SENTENCE and it is why this is not
   cosmetic: *"可能B3已经没有苗了 要cull了 但是B3-R没出现 他们就会按B3 结果
   B3的balance其实是要被cull的"*. The replant is where the seedlings now
   are; the parent is the ground about to be culled. A worker handed only
   the parent ticks the parent, and the morning is recorded against a
   balance that is on its way out.

   IT TRAVELS ONE WAY ONLY — parent to replant, never back. A boundary
   naming B3-R does NOT open B3: the office put that worker on the replant,
   and the parent is other seedlings and somebody else's morning. The
   widening is safe in the direction it goes because the replant IS the
   parent's own ground, moved: whoever was trusted with B3 is who the -R
   plot was made out of.

   Naming B3-R in a boundary still works and still means only B3-R, and an
   EMPTY list still means nobody, because no key matches either way. */
export function workerPlotFilter(boundary) {
  const plots = boundary && boundary.plots;
  if (!Array.isArray(plots)) return null;
  const keys = new Set(plots.map((n) => plotKey(n)));
  return (plotName) => {
    if (keys.has(plotKey(plotName))) return true;
    const parent = replantParent(plotName);
    return parent ? keys.has(parent) : false;
  };
}

// Data layer for the Maintenance module. Pure helpers live in helpers.js
// (no imports there, so they stay unit-testable in plain node).

import { dataUrlToBlob } from '../../lib/image.js';
import { PERMANENT, flushOutbox, isOnline, listJobs, looksOffline, queueJob } from '../../lib/outbox.js';
import {
  cacheBatches, cacheCapacity, cacheData, cacheExtraTasks, cacheSchedules, cacheWorkers,
  cachedBatches, cachedCapacity, cachedData, cachedExtraTasks, cachedSchedules, cachedWorkers,
} from './offline.js';
import { fetchAllRows, supabase } from '../../lib/supabase.js';
import { sortRecords, workTypeByKey } from './helpers.js';
import { batchKey, batchesByPlot, plotKey } from './plotBatches.js';
import { applicableSchedules } from './schedule.js';

export {
  WORK_TYPES,
  allowedNurseries,
  canMaintain,
  sortRecords,
  toCsv,
  todayStr,
  workTypeByKey,
  workTypeLabel,
} from './helpers.js';
export { isModuleAdmin, nurseryKey } from '../../lib/access.js';

/** Raised when the table has not been created yet, so the UI can say which
    SQL to run instead of showing a raw PostgREST error. */
export const SETUP_NEEDED = 'SETUP_NEEDED';

/** Raised when the verify columns have not been added yet. */
export const VERIFY_SETUP_NEEDED = 'VERIFY_SETUP_NEEDED';

/** Raised when the batch/week columns have not been added yet. */
export const BATCH_SETUP_NEEDED = 'BATCH_SETUP_NEEDED';

function isMissingColumn(error) {
  return /column .* does not exist|Could not find the '.*' column/i.test(
    String((error && error.message) || '')
  );
}

function isMissingTable(error) {
  const m = String((error && error.message) || '');
  return /relation .* does not exist|Could not find the table|schema cache/i.test(m);
}

/** Told no, as opposed to not answered — a setup problem, not a wobble. */
function isPermissionDenied(error) {
  const m = String((error && error.message) || '');
  const code = String((error && error.code) || '');
  return code === '42501' || /permission denied|not authori[sz]ed|insufficient privilege/i.test(m);
}

/* What to answer when the network cannot be reached: the last good read, and
   a flag saying so. `fromCache` is what lets the board say "showing what was
   last loaded" instead of drawing an empty week as though it were an empty
   plan. A phone that has never had a good read answers with nothing AND
   fromCache true — "nothing has been loaded onto this phone" is still a
   different sentence from "there is nothing to do". */
function offlineData() {
  const hit = cachedData();
  return {
    plots: (hit && hit.plots) || [],
    records: sortRecords((hit && hit.records) || []),
    fromCache: true,
    cachedAt: (hit && hit.at) || 0,
  };
}

/* WHAT THE BOARD DRAWS, AND NOT THE WALK.

   This read used to be `select('*')`, which carries gps_track — every point
   walked, hundreds to a record. That is why it could only ever ask for 500
   of them, and 500 was the whole fault behind "the office can see this job
   and my History cannot": at a hundred records a day, five hundred rows is
   FIVE DAYS. Everything before that was simply not on the phone, and the
   number moved every time somebody saved a job, so the day it cut off in the
   middle of was a different day every morning.

   The worker portal's own read had already worked this out — see
   worker_maint_records in shared/create_worker_portal.sql, which lists its
   columns and says in as many words that the track is deliberately not among
   them. This is the same rule for the FC portal's read. Change one, change
   the other.

   The summary columns (distance, points, start and end) are stored BESIDE the
   track exactly so a list can show "820 m" without carrying the walk. The
   track itself is fetched for the one record somebody opens — see loadTrack.

   Listed explicitly rather than excluded, because PostgREST has no way to say
   "everything but this one". CORE is what every copy of the table has; the
   rest arrive with the migrations, so a database part-way through them falls
   back to CORE rather than answering 400 and showing an empty board. */
const REC_CORE = 'id, work_date, nursery_name, plot_name, work_type, jenis, '
               + 'chemical, qty, remark, reported_by, created_at, updated_at';
const REC_COLS = REC_CORE
               + ', batch_name, week_no, schedule_month, photo_urls, client_uid'
               + ', worked_by, verified_by, verified_at'
               + ', rejected_at, rejected_by, reject_reason'
               + ', gps_lat, gps_lng, gps_accuracy, gps_points, gps_distance_m'
               + ', gps_started_at, gps_ended_at, gps_active_s';

/* How far back the phone carries. A COUNT of rows is the wrong unit: it is
   five days in a busy month and two months in a quiet one, and nobody can
   tell which they are looking at. A date can be said out loud — "the last
   three months" — and does not move underneath somebody between one load and
   the next.

   The row cap that remains is a seatbelt, not the rule: it is there so a
   pathological table cannot hang a phone on a nursery road, and it is far
   above what three months of this nursery comes to. */
const REC_DAYS = 92;
const REC_CAP  = 20000;

function recSince(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export async function loadMaintenanceData() {
  // No signal at all: do not even try. The failure takes seconds the person
  // standing in the plot does not have.
  if (!isOnline()) return offlineData();

  const since = recSince(REC_DAYS);
  // A record with no work date is kept whatever the window says: it is a row
  // somebody has to look at, and hiding it behind a date it does not have is
  // how it stays unlooked-at for ever.
  const recsQuery = (cols) => () => supabase
    .from('nops_maint_field_records')
    .select(cols)
    .or(`work_date.gte.${since},work_date.is.null`)
    .order('work_date', { ascending: false })
    .order('id', { ascending: false });

  const [plotsRes, recRes] = await Promise.all([
    supabase.from('shared_plots').select('nursery_name, plot_name').order('plot_name'),
    fetchAllRows(recsQuery(REC_COLS), 1000)
      .then((r) => (r.error && isMissingColumn(r.error)
        ? fetchAllRows(recsQuery(REC_CORE), 1000)
        : r))
      .then((r) => (r.data && r.data.length > REC_CAP
        ? { ...r, data: r.data.slice(0, REC_CAP) } : r)),
  ]);
  /* A dropped connection falls back; a REFUSAL does not. "The table is not
     there" and "you are not allowed" are things the person has to be told,
     and answering them with yesterday's copy would hide a broken deploy
     behind a screen that looks like it is working. */
  if (plotsRes.error) {
    if (looksOffline(plotsRes.error)) return offlineData();
    throw plotsRes.error;
  }
  if (recRes.error) {
    if (looksOffline(recRes.error)) return offlineData();
    if (isMissingTable(recRes.error)) throw new Error(SETUP_NEEDED);
    throw recRes.error;
  }
  const out = {
    plots: plotsRes.data || [],
    records: sortRecords(recRes.data || []),
  };
  cacheData(out);
  return out;
}

/* THE WALK ITSELF, for the one record somebody has opened.

   The list above deliberately leaves gps_track behind, so a card that wants
   to draw the line asks for it here — one row, when a person taps it, which
   needs a signal anyway. The office's list does exactly this (openTrack in
   nursery_ops/plot_maintenance_script.js), and so has the Worker Portal all
   along: worker_maint_track in shared/RUN_ME_worker_track_view.sql, whose
   own comment says why the list must not carry the track.

   Answers the SAME SHAPE that function does — { track, points, distance_m,
   lat, lng, started_at, ended_at } — because both doors feed the same cards
   through source.loadTrack, and two shapes would be two cards.

   Answers null rather than throwing: a map that cannot be drawn is a map
   that says so, not a screen that falls over. */
export async function loadTrack(id) {
  if (id == null) return null;
  try {
    const { data, error } = await supabase
      .from('nops_maint_field_records')
      .select('gps_track, gps_points, gps_distance_m, gps_lat, gps_lng, '
            + 'gps_started_at, gps_ended_at, gps_active_s')
      .eq('id', id)
      .maybeSingle();
    if (error || !data || !data.gps_track) return null;
    return {
      track:      data.gps_track,
      points:     data.gps_points,
      distance_m: data.gps_distance_m,
      lat:        data.gps_lat,
      lng:        data.gps_lng,
      started_at: data.gps_started_at,
      ended_at:   data.gps_ended_at,
      active_s:   data.gps_active_s,
    };
  } catch (e) {
    return null;
  }
}

/**
 * Photos of the work, into the shared `documents` bucket.
 *
 * They arrive already shrunk (see lib/image.js) — a phone hands over several
 * megabytes and what is kept is a couple of hundred kilobytes. Object storage
 * rather than a column in the database: these are files, and the database has
 * a disk to protect.
 *
 * A PICTURE REFUSED BY THE LINE TAKES THE WHOLE JOB BACK INTO THE QUEUE, and
 * a picture refused by the SERVER is left out and SAID.
 *
 * It used to swallow both into a console.warn and hand back the urls it had.
 * The record then saved, the conductor was told it saved, and the picture was
 * gone — **and these are taken with the app camera, so there is no copy in
 * the phone gallery to go back to.** The office met it from the other end:
 * a Field Conductor who photographed every plot, and a Work Records list
 * reading "No photo" on a part of them.
 *
 * The split is the one every other write here makes. A dropped connection is
 * a reason to WAIT: the queued job carries the data URLs, so raising hands
 * the whole record to the outbox and the picture goes up with it on the next
 * sweep. A refusal — a policy, a type, a size — is an answer no retry will
 * change, so the work still goes in (a morning must not be lost over a
 * picture) and the count comes back for somebody to be told.
 */
export async function uploadMaintPhotos(dataUrls, { plot, workTypeKey, date }) {
  const urls = [];
  let refused = 0;
  for (let i = 0; i < (dataUrls || []).length; i++) {
    const safe = (s) => String(s || '').replace(/[^0-9A-Za-z_-]+/g, '_');
    const path = `maint_photos/${safe(date)}/${safe(plot)}_${safe(workTypeKey)}_${Date.now()}_${i}.jpg`;
    try {
      const { error } = await supabase.storage
        .from('documents')
        .upload(path, dataUrlToBlob(dataUrls[i]), { contentType: 'image/jpeg', upsert: true });
      if (error) {
        if (looksOffline(error)) throw error;          // the line: wait, do not drop it
        console.warn('[maintenance] photo refused:', error.message);
        refused++;
        continue;
      }
      const { data } = supabase.storage.from('documents').getPublicUrl(path);
      /* No public url and no error is the bucket answering something this
         code cannot use. Counted rather than ignored, or the record saves
         pointing at nothing and nobody is told. */
      if (data && data.publicUrl) urls.push(data.publicUrl);
      else refused++;
    } catch (e) {
      if (looksOffline(e)) throw e;
      console.warn('[maintenance] photo refused:', e);
      refused++;
    }
  }
  return { urls, refused };
}

/**
 * A queued record, in the shape of the database row it is going to become.
 *
 * The work HAS been done — only the upload is outstanding — so anything
 * counting or listing work has to see it, or a Field Conductor offline is
 * told a plot is still due and does it twice.
 */
export function queuedAsRecord(job) {
  const a = (job && job.payload) || {};

  /* Two portals queue two shapes, and this has to read both.
   *
   * The FC portal parks the arguments it was called with — { plot: {…},
   * workTypeKey, date, weekNo }. The Worker Portal parks the finished database
   * row instead, because its RPC takes exactly that (workerMaintSource's
   * payloadOf). Read only the first shape, a worker's queued job came back
   * with plot_name undefined and work_type undefined, so isDone matched
   * nothing: a worker who finished a plot with no signal was shown it as still
   * due and did it again. The row shape is already the answer, so it is
   * carried through rather than translated. */
  if (a.plot_name !== undefined || a.work_type !== undefined) {
    return {
      id: a.id != null ? a.id : 'pending:' + (job && job.uid),
      _pendingEdit: a.id != null,
      _pending: true,
      ...a,
    };
  }

  return {
    // A queued EDIT keeps the id of the row it is changing, so it stands in
    // place of that row rather than appearing beside it as a second copy.
    id: a.id != null ? a.id : 'pending:' + (job && job.uid),
    _pendingEdit: a.id != null,
    _pending: true,
    work_date: a.date,
    plot_name: a.plot && a.plot.plot_name,
    nursery_name: a.plot && a.plot.nursery_name,
    work_type: a.workTypeKey,
    chemical: a.chemical || null,
    qty: a.qty ?? null,
    remark: a.remark || null,
    reported_by: a.reportedBy || null,
    batch_name: (a.batches || []).join(', '),
    week_no: a.weekNo || null,
    schedule_month: a.scheduleMonth || null,
    photo_urls: (a.photos || []).join(','),
    gps_lat: (a.gps && a.gps.lat) ?? null,
    gps_lng: (a.gps && a.gps.lng) ?? null,
    gps_accuracy: (a.gps && a.gps.accuracy) ?? null,
    gps_points: (a.gps && a.gps.points) ?? null,
    gps_distance_m: (a.gps && a.gps.distance_m) ?? null,
  };
}

/** Saved rows plus whatever the outbox is still holding, edits standing in
    place of the row they change rather than doubling it. */
export function withQueued(records, jobs) {
  const queued = (jobs || []).map(queuedAsRecord);
  const editedIds = new Set(queued.filter((r) => r._pendingEdit).map((r) => r.id));
  return [...queued, ...(records || []).filter((r) => !editedIds.has(r.id))];
}

/* The kind of job the outbox holds for this module. */
export const MAINT_JOB = 'maint_record';

/**
 * Save a record, signal or no signal.
 *
 * Offline it goes straight to the queue; online it is tried and only queued
 * if the attempt failed for a reason a retry could fix. Either way the Field
 * Conductor gets an answer immediately and never loses the work.
 *
 * Returns { queued, photosRefused } so the screen can say which happened —
 * and, where the server would not take a picture, that it did not.
 */
export async function submitRecord(args) {
  if (!isOnline()) {
    await queueJob(MAINT_JOB, args);
    return { queued: true };
  }
  try {
    const r = await sendRecord(args);
    return { queued: false, photosRefused: (r && r.photosRefused) || 0 };
  } catch (e) {
    if (e && e.message === BATCH_SETUP_NEEDED) throw e;   // saved; only columns missing
    if (looksOffline(e)) {
      await queueJob(MAINT_JOB, args);
      return { queued: true };
    }
    throw e;
  }
}

/**
 * Everything a queued record needs doing, in order: the photos up to storage,
 * then the row. Used by submitRecord and, later, by the flush.
 *
 * Answers how many pictures the server would not take, so the screen can say
 * it. A dropped line does not come back here at all — the uploader raises and
 * the whole job waits in the queue with its pictures.
 */
export async function sendRecord(args) {
  const { photos, ...rest } = args || {};
  const already  = (photos || []).filter((u) => u && !String(u).startsWith('data:'));
  const fresh    = (photos || []).filter((u) => u && String(u).startsWith('data:'));
  const up = fresh.length
    ? await uploadMaintPhotos(fresh, { plot: rest.plot && rest.plot.plot_name, workTypeKey: rest.workTypeKey, date: rest.date })
    : { urls: [], refused: 0 };
  await saveRecord({ ...rest, photoUrls: [...already, ...up.urls] });
  return { photosRefused: up.refused };
}

/** Send everything the queue is holding. */
export function flushMaintenance() {
  return flushOutbox({
    [MAINT_JOB]: async (payload, uid) => {
      try {
        await sendRecord({ ...payload, clientUid: uid });
      } catch (e) {
        // A row this uid already wrote — the last flush was cut off between
        // the server taking it and the queue letting go of it.
        if (/duplicate key|already exists|23505/i.test(String((e && e.message) || ''))) return;
        if (looksOffline(e)) throw e;                 // try again later
        throw new Error(PERMANENT);                   // the server refused it
      }
    },
  });
}

/** What is still waiting, so a screen can show it rather than lose it. */
export async function pendingRecords() {
  const jobs = await listJobs();
  return jobs.filter((j) => j.kind === MAINT_JOB);
}

/** Create or update one record. `id` present = update. */
export async function saveRecord({ id, plot, workTypeKey, date, qty, chemical, remark, reportedBy,
                                   workedBy, batches, weekNo, scheduleMonth, photoUrls, gps,
                                   clientUid }) {
  const wt = workTypeByKey(workTypeKey);
  const row = {
    work_date: date,
    nursery_name: (plot && plot.nursery_name) || null,
    plot_name: plot.plot_name,
    work_type: workTypeKey,
    // The office's own wording, stored alongside, so the two systems can be
    // matched up without re-deriving it there.
    jenis: wt ? wt.jenis : null,
    chemical: chemical || null,
    qty: qty === '' || qty == null ? null : Number(qty),
    remark: remark || null,
    reported_by: reportedBy || null,
    updated_at: new Date().toISOString(),
  };
  // Which batches were standing in the plot, and which slot of the schedule
  // the job answers. Sent only when there is something to say, so a record
  // made the old way still saves against a table without these columns.
  const extra = {};
  if (batches && batches.length) extra.batch_name = batches.join(', ');
  if (weekNo) extra.week_no = weekNo;
  if (scheduleMonth) extra.schedule_month = scheduleMonth;
  if (photoUrls && photoUrls.length) extra.photo_urls = photoUrls.join(',');
  // Written by a queued record so a repeated flush is refused by the unique
  // index rather than saving the same morning's work twice.
  if (clientUid) extra.client_uid = clientUid;
  /* Who actually did the job, when the conductor keyed it for somebody else.
     Sent only when there is something to say, so a record made the ordinary
     way still saves against a table without the column. */
  if (workedBy && workedBy.length) extra.worked_by = workedBy.join(', ');
  /* The track walked while the job was done, when the GPS switch is on for
     this person and they actually recorded one. Columns from
     shared/add_maint_field_gps.sql; a database without them falls into the
     retry below and the job itself still saves.

     The summary is written into its own columns beside the track rather than
     being worked out from it later: the office lists a nursery's month, and
     adding up a thousand points per row to show one distance is not a query
     anybody wants to run. */
  if (gps && gps.lat != null && gps.lng != null) {
    extra.gps_lat = gps.lat;
    extra.gps_lng = gps.lng;
    if (gps.accuracy != null)   extra.gps_accuracy   = gps.accuracy;
    if (gps.track)              extra.gps_track      = gps.track;
    if (gps.points != null)     extra.gps_points     = gps.points;
    if (gps.distance_m != null) extra.gps_distance_m = gps.distance_m;
    if (gps.started_at)         extra.gps_started_at = gps.started_at;
    if (gps.ended_at)           extra.gps_ended_at   = gps.ended_at;
    if (gps.active_s != null)   extra.gps_active_s   = gps.active_s;
  }

  const run = (payload) => (id
    ? supabase.from('nops_maint_field_records').update(payload).eq('id', id)
    : supabase.from('nops_maint_field_records').insert(payload));

  let { error } = await run({ ...row, ...extra });
  // The columns are added by shared/add_maint_field_batch.sql. Until someone
  // runs it, save the job itself rather than losing a morning's work — and
  // say so, so the SQL actually gets run.
  if (error && Object.keys(extra).length && isMissingColumn(error)) {
    const retry = await run(row);
    if (retry.error) throw retry.error;
    throw new Error(BATCH_SETUP_NEEDED);
  }
  if (error) throw error;
}

/**
 * Has this record been checked, sent back, or neither?
 *
 * Three columns say it — verified_at, rejected_at, and nothing — and exactly
 * one of them is set at a time. See shared/add_maint_field_verify.sql and
 * shared/add_maint_field_reject.sql in the office repository.
 */
export function verifyState(r) {
  if (!r) return 'awaiting';
  if (r.rejected_at) return 'rejected';
  if (r.verified_at) return 'verified';
  return 'awaiting';
}

/** Still waiting for a conductor to look at it. A record on its way up from a
    phone is not in the deck: there is nothing to sign for until it lands. */
export const awaitingVerify = (rows) =>
  (rows || []).filter((r) => !r._pending && verifyState(r) === 'awaiting');

/**
 * What the database can hold an answer in.
 *
 * Read off a row rather than asked of the server: the caller already has the
 * records, and a column that exists comes back as a key whether or not it is
 * set. With no records at all there is nothing to verify either way.
 *
 * TWO questions, deliberately. Signing needs verified_at, which
 * shared/add_maint_field_verify.sql has been adding for months. Sending back
 * needs rejected_at, which arrived later with
 * shared/add_maint_field_reject.sql. Asking them as one question emptied the
 * whole hub on every database that had run only the first file — the
 * morning's work was there, and the conductor was shown nothing.
 */
export function hasVerifyColumns(rows) {
  const r = (rows || []).find((x) => x && !x._pending);
  return !!r && 'verified_at' in r;
}

export function hasRejectColumns(rows) {
  const r = (rows || []).find((x) => x && !x._pending);
  return !!r && 'rejected_at' in r;
}

/**
 * The office's schedule for a nursery and month, and the batches currently
 * standing in each plot. Both feed the week timeline.
 *
 * A missing schedule is not an error — the office simply has not planned that
 * month yet — so it comes back as null and the timeline says as much.
 *
 * Reads nops_maint_published, not nops_maint_state — on purpose. The office
 * writes nops_maint_state on every tick, live, the moment it is made; a
 * board reading that table shows a tick the second it happens, which is not
 * "published", it is "typed". nops_maint_published only gets a row (or a
 * fresher one) when the office presses Sync — see saveSchedule()/
 * publishSchedule() in nursery_ops/plot_maintenance_script.js — so this is
 * the one query that actually honours Sync as a gate rather than a
 * formality. Same (nursery, month, payload) shape as nops_maint_state, so
 * nothing downstream of this query (applicableSchedules, weekTasks, the
 * offline cache) needed to change.
 */
export async function loadSchedules(nurseryKeys, monthLabel) {
  const keys = (nurseryKeys || []).filter(Boolean);
  if (!keys.length) return [];

  /* The plan matters most of all offline: it is the LIST OF WORK, and
     without it the week card draws four empty jobs and says everything is
     done. Cached per month, because that is the unit the board asks for and
     a conductor may page back to last month's while standing in a plot. */
  const fallback = () => (cachedSchedules(monthLabel) || { rows: [] }).rows;
  if (!isOnline()) return fallback();

  // Every month this nursery has ever had a plan for, not just this one: the
  // office carries a plan forward without writing a row until it is Synced,
  // so the applicable month has to be worked out here. There is at most one
  // row per nursery per month, so this stays small.
  const { data, error } = await supabase
    .from('nops_maint_published')
    .select('nursery, month, payload')
    .in('nursery', keys);
  if (error) {
    if (looksOffline(error)) return fallback();
    // Same treatment as a missing table: a database that has not run
    // RUN_ME_maint_published_payload.sql yet has nops_maint_published
    // without its payload column, and this query would otherwise throw,
    // fall into the catch below in MaintenanceBoard.jsx, and silently show
    // whatever was cached from BEFORE that migration — stale live-tick
    // counts from the old (unsynced-but-visible) behaviour, which reads as
    // "the fix did nothing" when the real story is "the SQL hasn't run
    // yet". Answering "nothing scheduled" instead is honest and matches
    // what a genuinely unsynced month already looks like.
    if (isMissingTable(error) || isMissingColumn(error)) return [];
    throw error;
  }
  /* applicableSchedules picks the plan that applies and migrates the older
     payload shapes. Its OUTPUT is cached, not the raw rows: it is what the
     board reads, it is smaller, and doing the work once online beats doing
     it on a phone that is already struggling. */
  const rows = applicableSchedules(data || [], monthLabel);
  cacheSchedules(monthLabel, rows);
  return rows;
}

/**
 * The rows a Field Conductor added to a month the office never planned.
 *
 * The office: *"如果worker那边没有的schedule 我想要FC可以帮忙加 加了以后工人
 * 才开始做就有track record了"*. A plot the office could not name on the 1st
 * has no row on the 15th, and the worker's list IS the plan — so the TRACK,
 * which is the whole of the ask, was unreachable for such a job.
 *
 * NOT written into nops_maint_state. The office's Work Maintenance page
 * writes that payload WHOLE on every Save Schedule, so a row a phone put
 * inside it is one the next office save drops silently, possibly while
 * somebody is standing in the plot. These live beside the plan
 * (shared/RUN_ME_fc_adds_a_row_for_the_worker.sql in the office repository)
 * and are merged on the phone by extraTasks.js, which is the same shape the
 * replant chips already use.
 *
 * A DATABASE THAT HAS NOT RUN THE SQL ANSWERS [], never an error. The board
 * copes with an empty plan, so it copes with no extra rows, and the whole of
 * the module behaves exactly as it did before this existed.
 */
export async function loadExtraTasks(nurseryKeys, monthLabel) {
  const keys = (nurseryKeys || []).filter(Boolean);
  if (!keys.length) return [];

  /* Cached for the same reason the plan is: this IS part of the list of
     work, and a conductor who added a row yesterday must see it in the plot
     today whether or not there is a bar of signal. */
  const fallback = () => (cachedExtraTasks(monthLabel) || { rows: [] }).rows;
  if (!isOnline()) return fallback();

  const { data, error } = await supabase
    .from('nops_maint_extra_tasks')
    .select('id, nursery, month, week_no, work_type, plot_name, chemical, added_by, added_at')
    .in('nursery', keys)
    .eq('month', monthLabel || '')
    .is('removed_at', null);
  if (error) {
    if (looksOffline(error)) return fallback();
    if (isMissingTable(error) || isMissingColumn(error)) return [];
    throw error;
  }
  const rows = data || [];
  cacheExtraTasks(monthLabel, rows);
  return rows;
}

/**
 * Add one row to a month, for the whole nursery.
 *
 * The office answered that half themselves — *"整个 nursery(跟现在一样)"* —
 * so an added row is exactly the shape every planned row has: a job, a plot
 * and a week, and whoever is on the sheet that week may tick it. It is NOT
 * assigned to a person.
 *
 * `chemical` is the office's own, taken off the rows they already planned for
 * that job and week, and never typed: a chemical keyed by hand is a second
 * spelling of one the office already named, and the two would not pair when
 * the record reaches the office. Where they planned nothing for the week
 * there is nothing to take and the row carries none, which is honest and is
 * what a weeding row has always looked like.
 *
 * SETUP_NEEDED rather than a raw PostgREST error, so the screen can name the
 * file to run. The read above answers [] on the same database — a missing
 * table must not take the board down, and it must not swallow a press.
 */
export async function addExtraTask({ nursery, month, week, workTypeKey, plot, chemical, by }) {
  const { data, error } = await supabase
    .from('nops_maint_extra_tasks')
    .insert({
      nursery,
      month,
      week_no: week,
      work_type: workTypeKey,
      plot_name: plot,
      chemical: chemical || null,
      added_by: by || null,
    })
    .select('id, nursery, month, week_no, work_type, plot_name, chemical, added_by, added_at')
    .single();
  if (error) {
    if (isMissingTable(error) || isMissingColumn(error)) throw new Error(SETUP_NEEDED);
    throw error;
  }
  return data;
}

/**
 * Take an added row off again — a RECORD and never a delete.
 *
 * Same choice the rejected signup and the admin-closed plot made: a
 * conductor who added the wrong plot must not need the Supabase dashboard to
 * put it right, and a row somebody added is a thing somebody did. The unique
 * index is PARTIAL on removed_at, so the same plot can be added again
 * afterwards.
 */
export async function removeExtraTask(id, by) {
  const { error } = await supabase
    .from('nops_maint_extra_tasks')
    .update({ removed_by: by || null, removed_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    if (isMissingTable(error) || isMissingColumn(error)) throw new Error(SETUP_NEEDED);
    throw error;
  }
}

/**
 * What the week's store figures are worked out from.
 *
 * Four small tables the office's Setting tab owns: how many seedlings each
 * plot holds, how many a tray holds where a nursery counts in trays, each
 * chemical's own pump coverage, and the coverage preset for the ones with
 * none. The board needs them to say how much Becker to draw for week 2.
 *
 * Every one is optional. A nursery that has not filled its capacity table
 * in, a database where these tables do not exist yet, a refusal — all of
 * them mean the board shows the week's jobs with no figures under them,
 * which is what it did before. A wrong figure is the only unacceptable
 * answer, so a missing one is never guessed at.
 */
export async function loadCapacity() {
  if (!isOnline()) return cachedCapacity();

  const soft = (p) => p.then((r) => r, () => ({ data: [] }));
  const [qtyRes, traySizeRes, chemRes, cfgRes] = await Promise.all([
    /* `trays` arrives with migration_nops_maint_settings.sql. Without it the
       select 400s, so ask for it and fall back — the same two-step the
       office page does. */
    soft(supabase.from('nops_maint_plot_qty').select('nursery, plot, qty, trays')
      .then((r) => (r.error
        ? supabase.from('nops_maint_plot_qty').select('nursery, plot, qty')
        : r))),
    soft(supabase.from('nops_maint_tray_size').select('nursery, per_tray')),
    soft(supabase.from('nops_maint_chemicals').select('name, coverage')),
    soft(supabase.from('nops_maint_config').select('key, num_value')),
  ]);

  const qty = {}, trays = {}, traySize = {};
  (qtyRes.data || []).forEach((r) => {
    if (!qty[r.nursery]) qty[r.nursery] = {};
    if (r.qty != null) qty[r.nursery][r.plot] = Number(r.qty) || 0;
    if (r.trays != null) {
      if (!trays[r.nursery]) trays[r.nursery] = {};
      trays[r.nursery][r.plot] = Number(r.trays) || 0;
    }
  });
  (traySizeRes.data || []).forEach((r) => {
    const per = Number(r.per_tray) || 0;
    if (per > 0) traySize[r.nursery] = per;
  });
  const preset = ((cfgRes.data || []).find((r) => r.key === 'pump_coverage') || {}).num_value;

  const out = {
    qty, trays, traySize,
    chemicals: chemRes.data || [],
    preset: Number(preset) > 0 ? Number(preset) : null,
  };
  // Nothing read at all is not worth overwriting yesterday's copy with.
  if ((qtyRes.data || []).length) cacheCapacity(out);
  return (qtyRes.data || []).length ? out : (cachedCapacity() || out);
}

/**
 * What is standing in each plot.
 *
 * Postgres works this out in shared_plot_batch_balance — see
 * shared/create_plot_batch_balance.sql in the office repository. That turns
 * tens of thousands of ledger rows crossing the network into one row per
 * plot·batch, which is the difference between a phone downloading the whole
 * nursery's history and asking a question.
 *
 * Until that view exists the old way still works, so the app is never
 * waiting on a migration to be run.
 */
export async function loadPlotBatches() {
  /* What is standing in each plot, so the record form can offer the batches
     rather than ask somebody to type one. Cached like the rest: without it
     the form still saves, but the batch has to be remembered rather than
     picked, which is exactly the typing this module exists to avoid. */
  const fallback = () => (cachedBatches() || { map: new Map() }).map;
  if (!isOnline()) return fallback();

  const view = await fetchAllRows(() => supabase
    .from('shared_plot_batch_balance')
    .select('plot_key, plot_name, batch_name, qty')
    .order('plot_key', { ascending: true }));
  if (!view.error) {
    const map = mapFromBalances(view.data || []);
    cacheBatches(map);
    return map;
  }
  if (looksOffline(view.error)) return fallback();

  /* The long way round is for a view that is NOT THERE — never created, not
     granted, renamed. It is emphatically NOT for a view that merely failed to
     answer, and it used to be used for both.

     That mattered, because of when it fires. A database under strain is
     exactly when the view read fails, and the old rule answered a failure by
     paging the ENTIRE inventory ledger — tens of thousands of rows, a
     thousand at a time — from every phone that opened Maintenance. So the
     moment the database started struggling, every Field Conductor's phone
     began doing the single most expensive thing this module knows how to do.
     A wobble became a stampede, and the stampede kept the wobble going.

     A missing view is a permanent condition and a one-off cost, and still
     takes the long way. A failure is transient and is raised: the caller
     already draws a board with no batches, which is a form a conductor can
     still work with — and the read is retried next time it is opened rather
     than a hundred times in the same minute. */
  if (!isMissingTable(view.error) && !isPermissionDenied(view.error)) {
    console.warn('[maintenance] plot balances could not be read, and the ledger is ' +
      'not a substitute for a database that is already struggling:', view.error.message);
    throw view.error;
  }

  console.warn('[maintenance] plot balance view is not there, reading the ledger:',
    view.error.message);
  const map = await loadPlotBatchesFromLedger();
  cacheBatches(map);
  return map;
}

/** The view's rows in the shape the form already expects. */
function mapFromBalances(rows) {
  const out = new Map();
  for (const r of rows) {
    const pk = r.plot_key || plotKey(r.plot_name);
    if (!pk) continue;
    if (!out.has(pk)) out.set(pk, []);
    out.get(pk).push({ batch: r.batch_name, qty: Number(r.qty || 0) });
  }
  // Ordered by batch number, so the list reads against the office movement
  // report row for row.
  out.forEach((list) => list.sort(
    (a, b) => (parseInt(batchKey(a.batch), 10) || 0) - (parseInt(batchKey(b.batch), 10) || 0)
  ));
  return out;
}

/** The whole ledger, added up here. Only for a database without the view. */
async function loadPlotBatchesFromLedger() {
  const [logsRes, dosRes] = await Promise.all([
    fetchAllRows(() => supabase.from('shared_inventory_logs')
      .select('transaction_type, plot_name, batch_name, quantity_change, remark')
      .in('transaction_type', ['Seeds_Received', 'Planted', 'Transplanted',
        'Transplanted_Premium', 'Transplanted_DoubleTone', 'Damaged_Seeds',
        '1st_Culling', '2nd_Culling', '3rd_Culling', 'Cull3_Transfer'])
      .order('id', { ascending: true })),
    fetchAllRows(() => supabase.from('shared_do_records')
      .select('status, remark, plot_1, qty_1, batch_1, plot_2, qty_2, batch_2, plot_3, qty_3, batch_3, plot_4, qty_4, batch_4, plot_5, qty_5, batch_5')
      .order('id', { ascending: true }))
      .then((r) => r, () => ({ data: [] })),
  ]);
  if (logsRes.error) throw logsRes.error;
  return batchesByPlot(logsRes.data || [], (dosRes && dosRes.data) || []);
}

/**
 * A Field Conductor's signature on a record.
 *
 * Workers record their own morning, so a record is a claim until somebody who
 * answers for the plot has looked at it. This is that: a name and a time, and
 * nothing else changes — the work still counts for the week either way.
 *
 * Passing null un-verifies, for the times it was pressed on the wrong row.
 *
 * Columns from shared/add_maint_field_verify.sql. A database without them
 * says so plainly rather than failing with PostgREST's wording, because the
 * fix is to run one file.
 */
/**
 * The workers a Field Conductor may credit a job to: the payroll register,
 * filtered to his nurseries by the caller.
 *
 * This is the same roster the 555 Worker Portal signs people in against, so a
 * name a conductor ticks here and a name a worker records under themselves
 * are the same string. Two rosters would mean two spellings of one person,
 * and nothing downstream could add them up.
 *
 * NOTE the select list. `pin` is a column on this table and is NEVER asked
 * for: a PIN is a door number the office hands out, and no screen outside the
 * Payroll register has business holding one. Do not add it.
 *
 * A database without the payroll module returns nothing, and the tick list
 * simply does not appear.
 */
export async function loadWorkers() {
  /* The colleagues a job can be credited to. Cached with the rest, because
     "record offline" has to mean the WHOLE form: without this the tick list
     is empty in the plot, and the conductor either credits nobody or keys a
     name — which is the typing the list exists to remove. */
  const fallback = () => (cachedWorkers() || { rows: [] }).rows;
  if (!isOnline()) return fallback();

  const { data, error } = await supabase
    .from('mjmnpayroll_workers')
    .select('id, worker_no, full_name, nursery, section, role, job_title, maint_general, active')
    .eq('active', true)
    .order('full_name');
  if (error) {
    if (looksOffline(error)) return fallback();
    if (isMissingTable(error)) return [];
    throw error;
  }
  const rows = data || [];
  cacheWorkers(rows);
  return rows;
}

/* One write for the whole answer, because it IS one answer: a record is
   waiting, verified, or sent back, and setting one of those means clearing
   the others. Leaving the old columns behind would give a row two answers at
   once, which no screen can read.

   The reject columns are shared/add_maint_field_reject.sql and arrived after
   the verify ones, so a database with only the older file still has to work:
   naming a column that is not there fails the whole update, and the tick a
   conductor has been pressing for weeks would stop. So the write is tried
   whole, and once more without the newer columns if that is what is missing.
   Only a database missing the verify columns too raises. */
async function writeVerification(id, full, verifyOnly) {
  const run = (patch) => supabase
    .from('nops_maint_field_records').update(patch).eq('id', id);

  let { error } = await run(full);
  if (error && isMissingColumn(error)) ({ error } = await run(verifyOnly));
  if (error) {
    if (isMissingColumn(error)) throw new Error(VERIFY_SETUP_NEEDED);
    throw error;
  }
}

/**
 * Which batches the work was actually done on, decided at verification.
 *
 * A worker records a plot; which of the batches standing in it he walked is
 * the conductor's answer, given while checking the record and not before —
 * he is the one who was there and knows. Stored the way the record form
 * stores it, comma-separated, so one column reads the same whoever filled it.
 *
 * Its own write rather than a field on setVerified: the batches are a fact
 * about the work and the signature is a fact about the checking, and a
 * conductor correcting the batches on a record he has already signed must not
 * have to un-sign it first.
 */
export async function setBatches(id, batchName) {
  const { error } = await supabase.from('nops_maint_field_records')
    .update({ batch_name: batchName || null }).eq('id', id);
  if (error) throw error;
}

/** Checked and signed for — or, with no name, back to waiting. */
export function setVerified(id, who) {
  const signed = who
    ? { verified_by: who, verified_at: new Date().toISOString() }
    : { verified_by: null, verified_at: null };
  return writeVerification(
    id,
    { ...signed, rejected_by: null, rejected_at: null, reject_reason: null },
    signed
  );
}

/**
 * Sent back, with the reason.
 *
 * The row stays and the work may well have been done — what is refused is the
 * RECORD of it. The FC Portal stops counting a rejected record towards the
 * week, so the plot goes back on the list as still outstanding, which is the
 * whole point of the button.
 *
 * There is no "verify only" fallback here: without the reject columns there
 * is nowhere to put this at all, so it says so rather than silently doing
 * half of it.
 */
export function setRejected(id, who, reason) {
  const patch = {
    rejected_by: who || null,
    rejected_at: new Date().toISOString(),
    reject_reason: reason || null,
    verified_by: null,
    verified_at: null,
  };
  return writeVerification(id, patch, patch);
}

export async function deleteRecord(id) {
  const { error } = await supabase.from('nops_maint_field_records').delete().eq('id', id);
  if (error) throw error;
}

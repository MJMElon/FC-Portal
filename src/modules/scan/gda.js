import { supabase } from '../../lib/supabase.js';
import { cacheGet, cacheSet } from '../../lib/cache.js';
import { queueJob, looksOffline, PERMANENT, SKIP } from '../../lib/outbox.js';

/* GOODS DELIVERY ACKNOWLEDGMENT (GDA). The office makes one for a DO that
   was short (Customer Order Monitoring, tab GDA, mjm-ai-system
   operation/operation_gda.html). It is a RECORD and nothing else: no stock
   comes off, no report or batch record moves, no loading gang, no payroll.

   On this phone it appears on the order the DO came off: the seals are
   scanned as for a DO, then the car plate is photographed and the customer
   signs. gda_sign is the one way it is signed
   (shared/RUN_ME_goods_delivery_acknowledgment.sql).

   SIGNING NEEDS NO LINE. The signature and the car plate photo go into the
   outbox (IndexedDB) beside the scans, and the sweep that sends the scans
   sends the GDA right after them, the moment the phone has a line again
   (flushScanRecords in store.js). The scans have to reach the server FIRST,
   because gda_sign files them under the GDA number, and the outbox sends
   oldest first, so a seal scanned before the signature always goes before
   it. */

const CACHE_KEY = 'scan_open_gdas';

/* Every open GDA, by AL number. With no line, or no table yet, the last
   list this phone read (or nothing). */
const PENDING_KEY = 'mjm.gda.pending.v1';

/* GDAs signed on this phone and not yet on the server. They are kept off the
   open list, or an online read would bring a signed GDA back onto the card. */
export function pendingGDAs() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') || {}; } catch (_) { return {}; }
}
function setPending(map) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(map || {})); } catch (_) { /* best effort */ }
}
function markPending(gdaNumber, al, error) {
  const m = pendingGDAs();
  m[gdaNumber] = { al, at: m[gdaNumber]?.at || Date.now(), error: error || null };
  setPending(m);
}
function clearPending(gdaNumber) {
  const m = pendingGDAs();
  if (m[gdaNumber]) { delete m[gdaNumber]; setPending(m); }
}
function withoutPending(byAL) {
  const p = pendingGDAs();
  const out = {};
  Object.keys(byAL || {}).forEach((al) => {
    const list = (byAL[al] || []).filter((g) => !p[g.gda_number]);
    if (list.length) out[al] = list;
  });
  return out;
}

export async function loadOpenGDAs() {
  const cached = withoutPending(cacheGet(CACHE_KEY)?.value || {});
  if (typeof navigator !== 'undefined' && !navigator.onLine) return cached;
  try {
    const { data, error } = await supabase
      .from('shared_gda')
      .select('id, gda_number, do_number, al_number, lines, total_qty, remark, status, created_at')
      .eq('status', 'open');
    if (error) return error.code === '42P01' || /shared_gda/.test(error.message || '') ? {} : cached;
    const byAL = gdasByAL(data || []);
    cacheSet(CACHE_KEY, byAL);
    return withoutPending(byAL);
  } catch (_) {
    return cached;
  }
}

/* One open GDA per DO, but an AL can carry several DOs; the oldest open one
   is offered first. */
export function gdasByAL(rows) {
  const out = {};
  (rows || []).slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))).forEach((g) => {
    if (!g.al_number || g.status === 'signed') return;
    (out[g.al_number] = out[g.al_number] || []).push(g);
  });
  return out;
}

/* How many more seals an order may take because of its open GDAs. */
export function gdaRoom(gdas) {
  return (gdas || []).reduce((n, g) => n + (Number(g.total_qty) || 0), 0);
}

/* The DO a GDA came off, for its plots, breeds and batches: the GDA keeps
   only the DO line numbers. */
export async function loadGdaDO(doNumber) {
  const { data, error } = await supabase.from('shared_do_records').select('*').eq('do_number', doNumber).maybeSingle();
  if (error) throw error;
  return data;
}

export function gdaLines(gda, doRec) {
  return (gda?.lines || []).map((l) => {
    const i = Number(l.line);
    return {
      line: i,
      plot: doRec?.[`plot_${i}`] || '',
      breed: doRec?.[`breed_${i}`] || '',
      batch: doRec?.[`batch_${i}`] || '',
      qty: Number(l.qty) || 0,
    };
  });
}

async function uploadPng(base64, path, type) {
  const b64 = String(base64 || '').split(',')[1];
  if (!b64) throw new Error('nothing to upload');
  const bytes = atob(b64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  const { error } = await supabase.storage.from('documents')
    .upload(path, new Blob([arr], { type }), { contentType: type, upsert: true });
  if (error) throw error;
  const { data } = supabase.storage.from('documents').getPublicUrl(path);
  if (!data?.publicUrl) throw new Error('no link for the upload');
  return data.publicUrl;
}

export const GDA_JOB = 'gda_sign';

/* Sign it, with or without a line: the job goes on the outbox and is sent by
   the next sweep (sendGdaJob). Nothing is lost if the phone is offline for
   hours; the GDA leaves this phone's open list at once. */
export async function signGDA({ gda, sealRanges, photoBase64, sigDataUrl, staff }) {
  if (!photoBase64 || !sigDataUrl) throw new Error('A car plate photo and the customer signature are both needed.');
  await queueJob(GDA_JOB, {
    gda_number: gda.gda_number,
    al_number: gda.al_number,
    sealRanges: sealRanges && sealRanges.length ? sealRanges : null,
    photo: photoBase64,
    sig: sigDataUrl,
    staff: staff || '',
  });
  markPending(gda.gda_number, gda.al_number);
  const map = cacheGet(CACHE_KEY)?.value || {};
  if (map[gda.al_number]) {
    map[gda.al_number] = map[gda.al_number].filter((g) => g.gda_number !== gda.gda_number);
    if (!map[gda.al_number].length) delete map[gda.al_number];
    cacheSet(CACHE_KEY, map);
  }
  return { ...gda, status: 'pending' };
}

/* One queued signature to the server. The file names carry the job uid, so a
   retry writes the same two files rather than new ones. A GDA already signed
   (a reply lost on the way back) is done; one the office deleted is dropped;
   any other refusal is kept and tried again on the next sweep, without
   holding up the scans behind it. */
export async function sendGdaJob(p, uid) {
  try {
    const photoUrl = await uploadPng(p.photo, `gda/${p.al_number}/${p.gda_number}_car_${uid}.jpg`, 'image/jpeg');
    const sigUrl = await uploadPng(p.sig, `gda/${p.al_number}/${p.gda_number}_sig_${uid}.png`, 'image/png');
    const { error } = await supabase.rpc('gda_sign', {
      p_gda: p.gda_number,
      p_seal_ranges: p.sealRanges,
      p_car_photo: photoUrl,
      p_signature: sigUrl,
      p_signed_by: p.staff || '',
    });
    if (error) throw error;
    clearPending(p.gda_number);
  } catch (e) {
    const m = String((e && e.message) || e || '');
    if (/GDA_SIGNED/.test(m)) { clearPending(p.gda_number); return; }
    if (/GDA_NOT_FOUND/.test(m)) { clearPending(p.gda_number); throw new Error(PERMANENT); }
    if (looksOffline(e)) throw e;
    markPending(p.gda_number, p.al_number, m.slice(0, 200));
    return SKIP;
  }
}

import { supabase } from '../../lib/supabase.js';
import { cacheGet, cacheSet } from '../../lib/cache.js';

/* GOODS DELIVERY ACKNOWLEDGMENT (GDA). The office makes one for a DO that
   was short (Customer Order Monitoring, tab GDA, mjm-ai-system
   operation/operation_gda.html). It is a RECORD and nothing else: no stock
   comes off, no report or batch record moves, no loading gang, no payroll.

   On this phone it appears on the order the DO came off: the seals are
   scanned as for a DO, then the car plate is photographed and the customer
   signs. gda_sign is the one way it is signed
   (shared/RUN_ME_goods_delivery_acknowledgment.sql). Signing needs a line,
   because the GDA is one shared row the office is looking at too. */

const CACHE_KEY = 'scan_open_gdas';

/* Every open GDA, by AL number. With no line, or no table yet, the last
   list this phone read (or nothing). */
export async function loadOpenGDAs() {
  const cached = cacheGet(CACHE_KEY)?.value || {};
  if (typeof navigator !== 'undefined' && !navigator.onLine) return cached;
  try {
    const { data, error } = await supabase
      .from('shared_gda')
      .select('id, gda_number, do_number, al_number, lines, total_qty, remark, status, created_at')
      .eq('status', 'open');
    if (error) return error.code === '42P01' || /shared_gda/.test(error.message || '') ? {} : cached;
    const byAL = gdasByAL(data || []);
    cacheSet(CACHE_KEY, byAL);
    return byAL;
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

/* Sign it. Both pictures go up first; a picture that will not upload is a
   refusal, never a GDA signed with nothing behind it. */
export async function signGDA({ gda, sealRanges, photoBase64, sigDataUrl, staff }) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('A GDA is signed with signal. Wait for a line and press again.');
  }
  const stamp = Date.now();
  const photoUrl = await uploadPng(photoBase64, `gda/${gda.al_number}/${gda.gda_number}_car_${stamp}.jpg`, 'image/jpeg');
  const sigUrl = await uploadPng(sigDataUrl, `gda/${gda.al_number}/${gda.gda_number}_sig_${stamp}.png`, 'image/png');
  const { data, error } = await supabase.rpc('gda_sign', {
    p_gda: gda.gda_number,
    p_seal_ranges: sealRanges && sealRanges.length ? sealRanges : null,
    p_car_photo: photoUrl,
    p_signature: sigUrl,
    p_signed_by: staff || '',
  });
  if (error) throw error;
  const map = cacheGet(CACHE_KEY)?.value || {};
  if (map[gda.al_number]) {
    map[gda.al_number] = map[gda.al_number].filter((g) => g.gda_number !== gda.gda_number);
    if (!map[gda.al_number].length) delete map[gda.al_number];
    cacheSet(CACHE_KEY, map);
  }
  return data;
}

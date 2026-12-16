/* Mata Malam alert (the clock button): the phone half.
 *
 * The database decides who is told (shared/RUN_ME_mata_malam_alert.sql in the
 * office repository) and the Edge Function mm-alert sends the push. This file
 * asks the phone for a subscription and hands it to the database, and knows
 * whose eyes are looking: a worker by the PIN token, or a staff account by its
 * Supabase login.
 *
 * VAPID_PUBLIC is the public half of the key pair; the private half is a
 * secret of the Edge Function only. Change both together.
 */
import { supabase } from './supabase.js';
import { savedToken } from '../worker/workerApi.js';

export const VAPID_PUBLIC =
  'BDx9ps5Zz9ZhMFTep6qmA0225pfeVpqxs6bZg9D3vf2f8bSNyLn4UDxAyqkfSxnWUixLiM4AzOOuFLVWqQEGqxo';

const ME_KEY = 'mjm_mm_alert_me';
const SNOOZE_KEY = 'mjm_mm_alert_banner_snooze';

/* Who is looking. On the Worker Portal it is the worker; anywhere else a
   signed-in staff account, falling back to a worker token on the phone. */
export async function viewerToken(onWorkerPortal) {
  const tok = savedToken();
  if (onWorkerPortal && tok) return tok;
  try {
    const { data } = await supabase.auth.getSession();
    if (data && data.session) return null;
  } catch (_) { /* fall through */ }
  return tok || undefined;          // undefined = nobody at all
}

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator
    && 'PushManager' in window && 'Notification' in window;
}

/* An iPhone can only receive a web push once the site is on the Home Screen. */
export function needsHomeScreen() {
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const standalone = window.navigator.standalone === true
    || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  return ios && !standalone;
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/* Ask for (or refresh) this phone's subscription and file it under whoever is
   looking. `ask` true may show the permission prompt, so only call it from a
   tap; false only refreshes a permission already given. */
export async function subscribe(token, ask) {
  if (!pushSupported() || token === undefined) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') {
    if (!ask) return 'ask';
    const r = await Notification.requestPermission();
    if (r !== 'granted') return r === 'denied' ? 'denied' : 'ask';
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC),
    });
  }
  const { error } = await supabase.rpc('mm_push_subscribe', {
    p_token: token, p_sub: sub.toJSON(),
  });
  if (error) throw error;
  return 'on';
}

/* A test notification shown by the phone itself, right after the alert is
   switched on. Android makes the app's notification category (where the
   sound is chosen and Do Not Disturb overridden) only once a first
   notification has been shown, so without this nobody could set the alert
   sound until a real alert came. It also proves to the person that this
   phone really rings. Nothing is sent to the database. */
const TESTED_KEY = 'mjm_mm_alert_tested';
export async function showTestNotification() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('\u23F0 Amaran Mata Malam', {
    body: 'Amaran sudah aktif \u2713 Telefon ini akan berbunyi bila ada kecemasan.',
    tag: 'mm-test', renotify: true, requireInteraction: false,
    vibrate: [500, 200, 500],
    data: { test: true },
  });
  try { localStorage.setItem(TESTED_KEY, String(Date.now())); } catch (_) {}
  return true;
}
export function testShown() {
  try { return !!localStorage.getItem(TESTED_KEY); } catch (_) { return true; }
}

/* The phone's own view of itself, kept so the guard has the FC number when
   there is no signal. */
export async function loadMe(token) {
  try {
    const { data, error } = await supabase.rpc('mm_alert_me', { p_token: token });
    if (error) throw error;
    try { localStorage.setItem(ME_KEY, JSON.stringify(data || {})); } catch (_) {}
    return data || {};
  } catch (_) {
    return keptMe();
  }
}
export function keptMe() {
  try { return JSON.parse(localStorage.getItem(ME_KEY) || 'null') || {}; } catch (_) { return {}; }
}

export function bannerSnoozed() {
  try { return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch (_) { return false; }
}
export function snoozeBanner() {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + 24 * 3600 * 1000)); } catch (_) {}
}

export async function currentAlert(token) {
  const { data, error } = await supabase.rpc('mm_alert_current', { p_token: token });
  if (error) throw error;
  return data || null;
}
export async function alertStatus(token, id) {
  const { data, error } = await supabase.rpc('mm_alert_status', { p_token: token, p_id: id });
  if (error) throw error;
  return data;
}
export async function ackAlert(token, id) {
  const { data, error } = await supabase.rpc('mm_alert_ack', { p_token: token, p_id: id });
  if (error) throw error;
  return data;
}
export async function endAlert(token, id) {
  const { data, error } = await supabase.rpc('mm_alert_end', { p_token: token, p_id: id });
  if (error) throw error;
  return data;
}

export function timeOf(at) {
  try {
    return new Date(at).toLocaleTimeString('en-MY',
      { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kuala_Lumpur' });
  } catch (_) { return ''; }
}

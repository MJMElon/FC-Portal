/* Mata Malam alert: the screen a phone opens on, and the watcher that takes
 * it there.
 *
 * The screen is one red circle with the nursery in it and a small line with
 * who pressed and when. It says nothing else on purpose: the office asked for
 * a signal only the people in the know can read, not a description.
 *   - an FC or Assistant FC sees "OK"; one press stops it everywhere
 *   - everybody else sees "Menunggu FC..." until somebody answers, then the
 *     circle turns green with the name of who is coming
 * While the alert is open and the page is on screen it rings, every second,
 * until it is answered, ended or runs out. A locked phone only gets the
 * notification sound; the database rings that once a minute.
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  viewerToken, alertStatus, ackAlert, endAlert, currentAlert, timeOf,
  subscribe, pushSupported, needsHomeScreen, loadMe, bannerSnoozed, snoozeBanner,
  showTestNotification, testShown,
} from '../lib/mmPush.js';

const onWorkerPath = (p) => (p || '').startsWith('/worker');

/* Two-tone ring, made in the page so there is no file to fetch. A browser
   may refuse to make sound before the person has touched the page; the
   circle then asks for one tap. */
function useSiren(on) {
  const ctxRef = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    let stop = false;
    let ctx = ctxRef.current;
    try {
      if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); ctxRef.current = ctx; }
    } catch (_) { return undefined; }
    const beep = () => {
      if (stop) return;
      if (ctx.state !== 'running') { ctx.resume().catch(() => {}); setBlocked(ctx.state !== 'running'); }
      else setBlocked(false);
      [0, 0.35].forEach((dt, i) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = 'square'; o.frequency.value = i ? 660 : 880;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + dt);
        g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + dt + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dt + 0.3);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + dt); o.stop(ctx.currentTime + dt + 0.32);
      });
      try { navigator.vibrate && navigator.vibrate([300, 100, 300]); } catch (_) {}
    };
    beep();
    const t = setInterval(beep, 1000);
    return () => { stop = true; clearInterval(t); try { navigator.vibrate && navigator.vibrate(0); } catch (_) {} };
  }, [on]);
  const unblock = () => { try { ctxRef.current && ctxRef.current.resume(); } catch (_) {} setBlocked(false); };
  return { blocked, unblock };
}

export function MmAlertScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(undefined);
  const [a, setA] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { viewerToken(false).then(setToken); }, []);
  useEffect(() => {
    if (token === undefined || !id) return undefined;
    let live = true;
    const read = () => alertStatus(token, Number(id))
      .then((d) => { if (live) { setA(d); setErr(''); } })
      .catch(() => { if (live) setErr('Tiada talian'); });
    read();
    const t = setInterval(read, 3000);
    return () => { live = false; clearInterval(t); };
  }, [token, id]);

  const open = a && a.status === 'open';
  const ringing = open && !a.mine;
  const { blocked, unblock } = useSiren(ringing);

  const act = async (fn) => {
    setBusy(true);
    try { setA(await fn(token, Number(id))); } catch (e) { setErr((e && e.message) || 'Gagal'); }
    setBusy(false);
  };

  const acked = a && a.status === 'acked';
  const bg = acked ? '#065f46' : open ? '#7f1d1d' : '#1f2937';
  const ring = acked ? '#10b981' : open ? '#ef4444' : '#6b7280';
  const back = () => navigate(token ? '/worker' : '/dashboard');

  return (
    <div style={{ minHeight: '100vh', background: bg, color: '#fff', display: 'flex',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24,
      fontFamily: 'Outfit, system-ui, sans-serif' }} onClick={blocked ? unblock : undefined}>
      <style>{`@keyframes mmPulse{0%{box-shadow:0 0 0 0 rgba(239,68,68,.7)}70%{box-shadow:0 0 0 40px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}`}</style>
      {!a ? (
        <div style={{ opacity: .7, fontSize: 14 }}>{err || '...'}</div>
      ) : (
        <>
          <div data-mm-circle style={{ width: 220, height: 220, borderRadius: '50%', background: ring,
            display: 'grid', placeItems: 'center', animation: open ? 'mmPulse 1.2s infinite' : 'none' }}>
            <div style={{ fontSize: 54, fontWeight: 900, letterSpacing: 1 }}>{a.location || '?'}</div>
          </div>
          <div style={{ marginTop: 18, fontSize: 14, opacity: .85 }}>
            {[a.raised_name, timeOf(a.raised_at)].filter(Boolean).join(' · ')}
          </div>
          {blocked && <div style={{ marginTop: 10, fontSize: 13, opacity: .9 }}>Ketik skrin untuk bunyi</div>}

          <div style={{ marginTop: 28, width: '100%', maxWidth: 320, textAlign: 'center' }}>
            {acked ? (
              <div data-mm-acked style={{ fontSize: 18, fontWeight: 800 }}>{'✓ '}{a.acked_name}: OK</div>
            ) : open && a.may_ack ? (
              <button data-mm-ack disabled={busy} onClick={(e) => { e.stopPropagation(); act(ackAlert); }}
                style={{ width: '100%', padding: '18px 0', borderRadius: 16, border: 0, background: '#fff',
                  color: '#7f1d1d', fontSize: 20, fontWeight: 900 }}>OK</button>
            ) : open ? (
              <div data-mm-wait style={{ fontSize: 16, fontWeight: 700 }}>Menunggu FC...</div>
            ) : (
              <div style={{ fontSize: 16, fontWeight: 700 }}>Tamat</div>
            )}
            {open && a.mine && (
              <>
                {(a.phones || []).map((n) => (
                  <a key={n} href={'tel:' + n} style={{ display: 'block', marginTop: 12, padding: '14px 0',
                    borderRadius: 14, background: '#fff', color: '#7f1d1d', fontWeight: 900, textDecoration: 'none' }}>
                    {'📞 Telefon FC '}{n}</a>
                ))}
                <button disabled={busy} onClick={() => act(endAlert)} style={{ marginTop: 12, width: '100%',
                  padding: '12px 0', borderRadius: 14, border: '1px solid rgba(255,255,255,.5)',
                  background: 'transparent', color: '#fff', fontWeight: 700 }}>Tamat</button>
              </>
            )}
            {!open && <button onClick={back} style={{ marginTop: 18, background: 'transparent', border: 0,
              color: '#fff', opacity: .8, textDecoration: 'underline' }}>Kembali</button>}
            {err && a && <div style={{ marginTop: 10, fontSize: 12, opacity: .8 }}>{err}</div>}
          </div>
        </>
      )}
    </div>
  );
}

/* Drawn once, outside the routes. Takes the phone to an alert when the push
   arrives while a portal is on screen, or when a portal is opened while one
   is still going; keeps the subscription filed under whoever is looking; and
   offers to switch notifications on when they are not. */
export function MmAlertWatcher() {
  const loc = useLocation();
  const navigate = useNavigate();
  const [offer, setOffer] = useState(null);   // null, 'ask', 'homescreen', 'test', 'done'
  const path = loc.pathname;
  const onAlert = path.startsWith('/alert/');

  useEffect(() => {
    if (!pushSupported()) return undefined;
    const onMsg = (ev) => {
      const d = ev.data || {};
      const id = d.mmOpen || (d.mm && d.mm.type === 'alert' && d.mm.id);
      if (id) navigate('/alert/' + id);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [navigate]);

  useEffect(() => {
    if (onAlert) return undefined;
    let live = true;
    const check = async () => {
      const token = await viewerToken(onWorkerPath(path));
      if (!live || token === undefined) return;
      try {
        const id = await currentAlert(token);
        if (live && id) { navigate('/alert/' + id); return; }
      } catch (_) { /* no signal: nothing to do */ }
      const me = await loadMe(token);
      if (!live || !me || !me.name || me.listed === false) { setOffer(null); return; }
      if (!pushSupported()) { setOffer(needsHomeScreen() ? 'homescreen' : null); return; }
      if (Notification.permission === 'granted') {
        subscribe(token, false).catch(() => {});
        /* Switched on before the test notification existed: offer it once,
           so the phone gets its notification category and can be given a
           loud sound without waiting for a real alert. */
        setOffer((o) => (o === 'done' ? o : (!testShown() && !bannerSnoozed() ? 'test' : null)));
      } else if (Notification.permission === 'default' && !bannerSnoozed()) {
        setOffer('ask');
      } else setOffer(null);
    };
    check();
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { live = false; document.removeEventListener('visibilitychange', onVis); };
  }, [path, onAlert, navigate]);

  if (onAlert || !offer || path === '/') return null;
  const turnOn = async () => {
    const token = await viewerToken(onWorkerPath(path));
    try {
      const r = await subscribe(token, true);
      if (r === 'on') { await test(); return; }
      if (r === 'denied') setOffer(null);
    } catch (_) { /* leave the offer up */ }
  };
  const test = async () => {
    try { await showTestNotification(); } catch (_) { /* the steps still help */ }
    setOffer('done');
  };
  const android = /Android/i.test(navigator.userAgent || '');
  if (offer === 'done') {
    return (
      <div data-mm-offer="done" style={{ position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 60,
        background: '#111827', color: '#fff', borderRadius: 14, padding: '12px 14px', fontSize: 13,
        lineHeight: 1.45, boxShadow: '0 8px 24px rgba(0,0,0,.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 20 }}>{'⏰'}</span>
          <b style={{ flex: 1, fontSize: 14 }}>{'Amaran sudah aktif ✓'}</b>
          <button aria-label="Tutup" onClick={() => setOffer(null)}
            style={{ background: 'transparent', color: '#fff', border: 0, opacity: .7, fontSize: 16 }}>{'✕'}</button>
        </div>
        {android ? (
          <ol style={{ margin: '0 0 8px 18px', padding: 0 }}>
            <li>Buka <b>Tetapan &rarr; Aplikasi &rarr; FC Portal</b> (jika tiada, pilih <b>Chrome</b>) &rarr; <b>Pemberitahuan</b>.</li>
            <li>Tekan jenis pemberitahuan yang baru muncul, pilih <b>Bunyi</b> yang kuat dan berbeza.</li>
            <li>Hidupkan <b>Atasi Jangan Ganggu</b> jika ada.</li>
            <li>Matikan <b>Urus aplikasi tidak digunakan</b>, supaya amaran tidak dimatikan sendiri.</li>
          </ol>
        ) : (
          <div style={{ marginBottom: 8 }}>Pastikan telefon <b>tidak senyap</b> dan <b>Jangan Ganggu</b> dimatikan semasa bertugas.</div>
        )}
        <button onClick={test} style={{ background: '#374151', color: '#fff', border: 0,
          borderRadius: 10, padding: '6px 12px', fontWeight: 700 }}>Uji bunyi lagi</button>
      </div>
    );
  }
  return (
    <div data-mm-offer style={{ position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 60,
      background: '#111827', color: '#fff', borderRadius: 14, padding: '10px 12px', display: 'flex',
      alignItems: 'center', gap: 10, fontSize: 13, boxShadow: '0 8px 24px rgba(0,0,0,.25)' }}>
      <span style={{ fontSize: 20 }}>{'⏰'}</span>
      {offer === 'homescreen' ? (
        <span style={{ flex: 1 }}>Untuk terima amaran: Kongsi &rarr; Tambah ke Skrin Utama, kemudian buka dari situ.</span>
      ) : (
        <>
          <span style={{ flex: 1 }}>{offer === 'test' ? 'Uji bunyi amaran Mata Malam' : 'Hidupkan amaran Mata Malam'}</span>
          <button onClick={offer === 'test' ? test : turnOn} style={{ background: '#ef4444', color: '#fff', border: 0,
            borderRadius: 10, padding: '6px 12px', fontWeight: 800 }}>{offer === 'test' ? 'Uji' : 'Hidupkan'}</button>
        </>
      )}
      <button aria-label="Tutup" onClick={() => { snoozeBanner(); setOffer(null); }}
        style={{ background: 'transparent', color: '#fff', border: 0, opacity: .7, fontSize: 16 }}>{'✕'}</button>
    </div>
  );
}

export default MmAlertScreen;

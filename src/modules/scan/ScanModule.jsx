import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import TopNav from '../../components/TopNav.jsx';
import { useLang } from '../../context/LanguageContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { cacheGet, cacheSet } from '../../lib/cache.js';
import { printDO } from '../../lib/pdf.js';
import { compressSeals, formatSealRanges, sealDigits, rangeQty, rangeHolding, SHOW_SEALS_ON_DO } from '../../lib/sealRanges.js';
import EntryModal from '../do/EntryModal.jsx';
import GdaModal from './GdaModal.jsx';
import { loadOpenGDAs, gdaRoom } from './gda.js';
import { loadALByNumber, loadDropdownData, loadBatchData, loadDOWorkers, persistDO, flushDOQueue, loadDOsForAL, loadConsentsForAL, loadIssuedQtyByALs, issuedQtyByAL, readDOQueue, doQueueSummary } from '../do/data.js';
import { useWorkerTick } from '../do/useWorkerTick.js';
import WorkerTickModal from '../do/WorkerTickModal.jsx';
import {
  cachedConsents,
  fetchConsents,
  cachedTodayALs,
  fetchTodayBookingALs,
  addBarcodes,
  findBarcodeLocally,
  removeBarcode,
  rememberElsewhere,
  rejectedLabel,
  loadProgress,
  saveProgress,
  defaultProgress,
  mergeConsents,
  issuedShares,
  applyIssuedShares,
  statusOf,
  saveScanRecord,
  flushScanRecords,
  fetchScanRecords,
  waitingScanCodes,
  subscribeScanRecords,
  unsubscribeScanRecords,
  findBarcodeElsewhere,
  cachedSealAllocations,
  fetchSealAllocations,
  sealsForNextDO,
  allocationsOf,
  sealVerdict,
  barcodeKey,
  markSealsOnDO,
  settleSealsOnDO,
  fetchSealsOnDO,
  resetUnsynced,
  resetScansOnServer,
  broadcastReset,
  commitScans,
  scanQueueCounts,
  sealsAlreadyOnDO,
} from './store.js';
import { myScanPoint, setScanPointName, markPoint, notePoints, countsByPoint, pointHolding, resetPoint, reconcileWithServer, sealsMineForDO, orderRoomLeft, dropSeals, NO_POINT } from './scanPoints.js';
import { ensureAudio, beepSuccess, beepDuplicate, beepComplete, beepAlarm, vibrate } from './audio.js';
import Icon from '../../components/Icon.jsx';
import { numText } from '../../lib/numberText.js';

/* A seal number keyed by hand on the Add dialog is exactly this many digits. */
const MANUAL_SEAL_DIGITS = 6;

const DEDUPE_DEBOUNCE_MS = 800;
const OVER_REPEAT_MS = 1200;

export default function ScanModule() {
  const { t } = useLang();
  const { staffName } = useAuth();

  const [serverConsents, setServerConsents] = useState(() => cachedConsents());
  const [todayALs, setTodayALs] = useState(() => cachedTodayALs());
  const [progress, setProgress] = useState(() => loadProgress());
  const [activeId, setActiveId] = useState(null);
  const [syncing, setSyncing] = useState(false);
  /* The open order's scans still on this phone: `open` has no DO yet, so
     Reset may take it back; `sending` has its DO issued and waits for a
     line. null: the outbox could not be read. */
  const [queue, setQueue] = useState({ open: 0, sending: 0 });
  const [toast, setToast] = useState(null);
  const [lastInfo, setLastInfo] = useState({ key: 'scan.waitingFirst' });
  /* THIS PHONE'S SCAN POINT -- see scanPoints.js. One order can be scanned
     at two places at once, and each phone keeps its own count of it. */
  const [point, setPoint] = useState(() => myScanPoint(staffName));
  const pointRef = useRef(point);
  pointRef.current = point;
  useEffect(() => { setPoint(myScanPoint(staffName)); }, [staffName]);
  const [doQueue, setDoQueue] = useState(() => doQueueSummary());
  /* The seal ranges handed to each customer (see fetchSealAllocations).
     null = never read, which is "no seal feature" everywhere it is asked. */
  const [sealAllocs, setSealAllocs] = useState(() => cachedSealAllocations());
  const sealAllocsRef = useRef(sealAllocs);
  sealAllocsRef.current = sealAllocs;
  /* The seals the DO being saved right now carries, so onDoSaved can mark
     them as gone once the save (or the queue) has taken it. */
  const doSealsRef = useRef(null);
  const issuedOfRef = useRef(() => 0);
  /* Open Goods Delivery Acknowledgments, by AL (see gda.js). An order with
     one stays on the list and may take that many more seals. */
  const [gdaByAL, setGdaByAL] = useState(() => cacheGet('scan_open_gdas')?.value || {});
  const gdaRef = useRef(gdaByAL);
  gdaRef.current = gdaByAL;
  const [gdaEntry, setGdaEntry] = useState(null);

  // Issue DO popup state (opens the DO entry form in-place, no navigation).
  const [doEntry, setDoEntry] = useState(null); // { al, suggestQty, scannedQty, consentId }
  const [doPlots, setDoPlots] = useState([]);
  const [doBreeds, setDoBreeds] = useState([]);
  /* The batches standing in each plot. EntryModal is shared with the DO
     module, and it only draws the batch tiles when it is HANDED this --
     without it batchesFor() answers [] and the row silently has no
     batches, which is exactly how the scan form came to look like the
     old one while the DO module looked new. The form is shared; the data
     feeding it is loaded per module, so a new feed has to be added in
     BOTH places. */
  const [doBatchMap, setDoBatchMap] = useState(() => new Map());
  const [issuing, setIssuing] = useState(false);
  const [printPrompt, setPrintPrompt] = useState(null);
  const [activeDOs, setActiveDOs] = useState([]);
  const [workers, setWorkers] = useState(() => cacheGet('do_workers')?.value || []);
  const wt = useWorkerTick(workers);

  const progressRef = useRef(progress);
  progressRef.current = progress;
  const seenRef = useRef(new Set());
  const lastCodeRef = useRef('');
  const lastTimeRef = useRef(0);
  const lastOverRef = useRef(0);
  const activeRef = useRef(null);
  const realtimeChannelRef = useRef(null);
  const consentsRef = useRef([]);

  const flash = useCallback((text, kind = '') => {
    setToast({ text, kind });
    clearTimeout(flash._t);
    flash._t = setTimeout(() => setToast(null), 1800);
  }, []);

  const consents = useMemo(() => mergeConsents(serverConsents, progress), [serverConsents, progress]);
  consentsRef.current = consents;
  const active = consents.find((c) => c.id === activeId) || null;

  /* How much has gone out on THIS card. activeDOs is every DO on the AL,
     and it used to be compared whole against this one card's quantity, so
     0HVUL3's 300 consent opened reading Fully Collected off the 700 DO
     of the consent before it. It is this card's SHARE now, the same
     oldest-first split the list uses (issuedShares). With no DOs read yet
     the phone's own figure stands, and so does a higher one while a DO
     for this AL is still waiting on the phone to be sent. */
  function cardIssued(card) {
    if (!card) return 0;
    const local = progress[card.id]?.issuedQty || 0;
    if (!activeDOs.length || !card.al_number || activeDOs[0].al_number !== card.al_number) return local;
    const cards = consents.filter((c) => c.al_number === card.al_number);
    const share = issuedShares(cards, issuedQtyByAL(activeDOs))[card.id] || 0;
    return queuedDOALs().has(card.al_number) ? Math.max(local, share) : share;
  }
  activeRef.current = active;
  /* recordScan is a callback that outlives renders, so it reads what has
     gone out on a DO through this ref and not a stale closure. */
  issuedOfRef.current = cardIssued;

  function refreshUnsynced(card) {
    const c = card || activeRef.current;
    if (!c) return;
    scanQueueCounts(c.memberIds || [c.id])
      .then((q) => { if (activeRef.current?.id === c.id) setQueue(q); })
      .catch(() => {});
  }

  /* SYNC sends what is waiting -- the DOs and every queued scan -- and
     brings the latest back. Every order on the list that this phone holds
     seals for is read again too, not only the open one, so a scan record
     deleted in the database (or reset at another place) leaves the front
     page without anybody having to open each order. */
  const sync = useCallback(async () => {
    loadOpenGDAs().then(setGdaByAL, () => {});
    setSyncing(true);
    try {
      await flushDOQueue().catch(() => {});
      setDoQueue(doQueueSummary());
      await flushScanRecords().catch(() => {});
      const a = activeRef.current;
      if (a) pullServerScans(a.id, a.memberIds || [a.id], true);
      (consentsRef.current || []).forEach((c) => {
        if (a && c.id === a.id) return;
        const held = (progressRef.current || {})[c.id];
        if (held && (held.seen || []).length) pullServerScans(c.id, c.memberIds || [c.id], false);
      });
      const [data, today] = await Promise.all([fetchConsents(), fetchTodayBookingALs().catch(() => null)]);
      setServerConsents(data);
      if (today) setTodayALs(today);
      /* Best effort beside the list: a failure (no SQL yet, a flaky line)
         leaves the cached ranges, or none, and scanning goes on as it was. */
      fetchSealAllocations(data.map((c) => c.al_number))
        .then(setSealAllocs)
        .catch(() => {});
      flash(t('scan.synced', { n: data.length }), 'done');
    } catch (e) {
      flash(t('scan.syncFailed', { msg: e.message }), 'danger');
    } finally {
      setSyncing(false);
    }
  }, [flash, t]);

  useEffect(() => {
    if (navigator.onLine) sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* A DO waiting on this phone is a DO the office cannot see. It is said on
     the screen, with the reason the server last gave, and sent again on a
     timer as well as on Sync. */
  useEffect(() => {
    const tick = setInterval(async () => {
      if (navigator.onLine && doQueueSummary().n) await flushDOQueue().catch(() => {});
      setDoQueue(doQueueSummary());
    }, 30000);
    return () => clearInterval(tick);
  }, []);
  async function sendDOQueueNow() {
    await flushDOQueue().catch(() => {});
    setDoQueue(doQueueSummary());
  }

  // The "Who Loaded This DO" roster and the plot→nursery map it groups by —
  // same lists the DO module loads, cached the same way, loaded up front so
  // both Issue DO and the Workers button on an already-issued DO have them
  // ready rather than only after openIssueDO's own lazy fetch.
  useEffect(() => {
    if (!navigator.onLine) return;
    loadDOWorkers()
      .then((rows) => { setWorkers(rows); cacheSet('do_workers', rows); })
      .catch(() => {});
    if (!doPlots.length) {
      loadDropdownData()
        .then(({ plots, breeds }) => {
          setDoPlots(plots);
          setDoBreeds(breeds);
          cacheSet('do_plots', plots);
          cacheSet('do_breeds', breeds);
        })
        .catch(() => {});
    }
    /* Best effort beside the dropdowns, the same way DoModule treats it:
       the form still works without it, the batch row just does not
       appear. */
    loadBatchData().then(({ batchMap }) => setDoBatchMap(batchMap), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load issued DOs from the server for the active consent's AL.
  // Also sync the server-derived total issued qty into localStorage so that the
  // consent list shows the correct balance even if the DO was issued through the
  // AI system rather than through this scan module.
  useEffect(() => {
    const alNumber = active?.al_number;
    const consentId = active?.id;
    if (!alNumber || /^MANUAL-/i.test(alNumber)) {
      setActiveDOs([]);
      return;
    }
    if (!navigator.onLine) return;
    loadDOsForAL(alNumber).then((dos) => {
      setActiveDOs(dos);
      if (!consentId) return;
      // The AL total is shared over the AL's cards -- see issuedShares.
      const cards = consentsRef.current.filter((c) => c.al_number === alNumber);
      const shares = issuedShares(cards, { [alNumber]: issuedQtyByAL(dos)[alNumber] || 0 });
      setProgress((prev) => {
        const map = applyIssuedShares(prev, cards, shares, queuedDOALs());
        if (map !== prev) saveProgress(map);
        return map;
      });
    }).catch(() => {});
  }, [active?.al_number]);

  // Same idea as the per-AL effect above, but for every consent in the list
  // up front — otherwise a fully collected order (its DO issued via another
  // device, or through the AI system, never opened here yet) kept showing
  // in Signed Consents as "Pending to Scan" until someone happened to tap
  // into it once. One request covering every AL in the list, run after
  // each sync() rather than per consent opened.
  useEffect(() => {
    if (!navigator.onLine) return;
    const alNumbers = [...new Set(
      consentsRef.current.map((c) => c.al_number).filter((al) => al && !/^MANUAL-/i.test(al))
    )];
    if (!alNumbers.length) return;
    loadIssuedQtyByALs(alNumbers).then((byAL) => {
      // Every AL asked about has an answer, nought included: an AL with no
      // DO left standing is one whose cards have collected nothing.
      const full = {};
      alNumbers.forEach((al) => { full[al] = byAL[al] || 0; });
      const cards = consentsRef.current;
      const shares = issuedShares(cards, full);
      setProgress((prev) => {
        // applyIssuedShares also marks a merged card's other members, for
        // the reason onDoSaved gives.
        const map = applyIssuedShares(prev, cards, shares, queuedDOALs());
        if (map !== prev) saveProgress(map);
        return map;
      });
    }).catch(() => {});
    // Re-runs only when the server list itself changes (a sync), not on
    // every local progress update this same effect can trigger — consents
    // is read from consentsRef so the closure still sees the latest list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverConsents]);

  // Unsubscribe from Realtime on full unmount.
  useEffect(() => {
    return () => unsubscribeScanRecords(realtimeChannelRef.current);
  }, []);

  // On consent change: reset dedupe, seed from localStorage, then merge server records
  // and subscribe to live scans from other devices.
  useEffect(() => {
    unsubscribeScanRecords(realtimeChannelRef.current);
    realtimeChannelRef.current = null;

    lastCodeRef.current = '';
    lastTimeRef.current = 0;
    lastOverRef.current = 0;
    setLastInfo({ key: 'scan.waitingFirst' });

    // Seed from localStorage immediately — works offline and is instant.
    seenRef.current = new Set(progressRef.current[activeId]?.seen || []);

    if (!activeId || !navigator.onLine) return;
    // A merged card's scans can be filed against any of its member consent
    // rows (one device may still be writing against a row that just joined
    // the group), not only the group's anchor id.
    const scanIds = activeRef.current?.memberIds || [activeId];

    // Pull server records → merge in barcodes scanned by other devices.
    pullServerScans(activeId, scanIds);
    refreshUnsynced(consentsRef.current.find((c) => c.id === activeId));

    /* Seals any phone already put on a DO for this card, so they are not
       counted as waiting for one. It used to wait until this phone had read
       seal_allocations once (proof the do_number column exists), so a phone
       that never had took every seal another phone sent as still waiting:
       BB0RS8 read 1,470 scanned against a balance of 299 and would take no
       more, though all 1,470 were on DO-BB0RS801..803. The column is in;
       a database without it simply refuses this read, which changes
       nothing. Asked again on every read of the order (pullServerScans). */
    markServerDOSeals(activeId, scanIds);

    // Subscribe to live INSERTs from other devices scanning the same consent.
    realtimeChannelRef.current = subscribeScanRecords(scanIds, (barcode, row) => {
      const fresh = !seenRef.current.has(barcode);
      seenRef.current.add(barcode);
      setProgress((prev) => {
        const cur = prev[activeId] || defaultProgress();
        const qty = activeRef.current?.qty || 0;
        const time = new Date().toLocaleTimeString();
        let next = fresh ? addBarcodes(cur, [barcode], (code, n) => ({ code, time, over: n > qty })) : cur;
        /* The row says which point took it -- the server's answer, so a
           seal two phones both took with no line goes to whichever reached
           the table first. */
        next = notePoints(next, [row || { barcode }]);
        if (next === cur) return prev;
        next = { ...next, over: Math.max(0, next.unique - qty) };
        const map = { ...prev, [activeId]: next };
        saveProgress(map);
        return map;
      });
    }, (msg) => {
      /* Another point reset its part: read the order again, which takes
         its seals off here (reconcileWithServer). */
      if (msg && msg.point === pointRef.current.id) return;
      pullServerScans(activeId, scanIds);
      flash(t('scan.resetByOther'), 'warn');
    });

    /* A phone that missed the broadcast (asleep, a dropped socket) still
       hears a reset: the order is read again every 20 seconds while it is
       open. */
    const tick = setInterval(() => {
      if (navigator.onLine) pullServerScans(activeId, scanIds);
    }, 20000);
    return () => clearInterval(tick);
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  /* THE SERVER'S LIST OF THIS ORDER'S SEALS, merged in: seals other phones
     took are added, which point holds each is taken off the rows, and a seal
     another point has since reset is taken off here too. A read that fails
     changes nothing. */
  function markServerDOSeals(cardId, scanIds) {
    fetchSealsOnDO(scanIds).then(async (codes) => {
      /* With no DO of this order waiting on the phone, the server is the
         answer: a seal marked as on a DO that no DO carries is put back
         (settleSealsOnDO). Every read must answer, or nothing moves. */
      let settle = null;
      const card = (consentsRef.current || []).find((x) => x.id === cardId);
      if (doQueuedFor(cardId) === false && navigator.onLine && card && card.al_number) {
        const [waiting, dos] = await Promise.all([
          waitingScanCodes(scanIds),
          loadDOsForAL(card.al_number).catch(() => null),
        ]);
        const ranges = Array.isArray(dos)
          ? dos.flatMap((d) => {
              let r = d && d.seal_ranges;
              if (typeof r === 'string') { try { r = JSON.parse(r); } catch (_) { r = null; } }
              return Array.isArray(r) ? r : [];
            })
          : null;
        settle = { waiting, ranges };
      }
      if (!codes.length && !settle) return;
      setProgress((prev) => {
        const cur = prev[cardId] || defaultProgress();
        let next = codes.length ? markSealsOnDO(cur, codes) : cur;
        if (settle) next = settleSealsOnDO(next, codes, settle.waiting, settle.ranges);
        if (next === cur) return prev;
        if ((next.doSeals || []).length === (cur.doSeals || []).length && Array.isArray(cur.doSeals)
          && (next.doSeals || []).every((c, i) => c === cur.doSeals[i])) return prev;
        const map = { ...prev, [cardId]: next };
        saveProgress(map);
        return map;
      });
    }).catch(() => {});
  }

  /* Is a DO of this card's order still waiting on this phone to be sent?
     Undefined when the card is not known, so nothing on a DO moves. */
  function doQueuedFor(cardId) {
    const c = (consentsRef.current || []).find((x) => x.id === cardId);
    if (!c || !c.al_number) return undefined;
    try { return queuedDOALs().has(c.al_number); } catch (_) { return undefined; }
  }

  function pullServerScans(cardId, scanIds, say) {
    markServerDOSeals(cardId, scanIds);
    /* The outbox is read BEFORE the table: a seal sent in between is then
       either still listed as waiting or already in the rows, never neither. */
    waitingScanCodes(scanIds).then((waiting) => fetchScanRecords(scanIds).then((rows) => [rows, waiting])).then(([rows, waiting]) => {
      /* Counted off the ref, outside the updater: React runs an updater when
         it renders, which is after the message below would be decided. */
      const before = (progressRef.current || {})[cardId] || defaultProgress();
      const gone = reconcileWithServer(notePoints(before, rows), rows, pointRef.current.id, 0, waiting, doQueuedFor(cardId)).dropped.length;
      setProgress((prev) => {
        const cur = prev[cardId] || defaultProgress();
        const qty = (consentsRef.current.find((c) => c.id === cardId) || {}).qty || 0;
        /* A merged card is several consent rows, and the scan table is
           unique on (consent_id, barcode) -- so ONE seal filed against two
           of its members comes back as two rows. addBarcodes filters the
           batch against itself as well as against what is held. */
        let next = addBarcodes(cur, rows.map((r) => r.barcode), (code, n) => ({ code, time: '–', over: n > qty }));
        next = notePoints(next, rows);
        next = reconcileWithServer(next, rows, pointRef.current.id, qty, waiting, doQueuedFor(cardId)).progress;
        if (next === cur) return prev;
        next = { ...next, over: Math.max(0, next.unique - qty) };
        if (activeRef.current?.id === cardId) seenRef.current = new Set(next.seen || []);
        const map = { ...prev, [cardId]: next };
        saveProgress(map);
        return map;
      });
      /* A seal the cloud has not got and nothing is waiting to send came
         off: refused at Sync, or cleared elsewhere. Said, so a count that
         went down is never a mystery. */
      if (say && gone) flash(t('scan.droppedAtSync', { n: numText(gone) }), 'warn');
      if (activeRef.current?.id === cardId) refreshUnsynced(activeRef.current);
    }).catch(() => {/* stay with localStorage */});
  }

  /* RESET CLEARS THIS PHONE'S SCANS THAT HAVE NO DO YET, and only those.
     Scans go up the moment there is a line, so they are in two places:
     still queued (taken out of the outbox, no line needed), and already in
     the cloud (deleted by the server, which needs a line and never touches
     a row on a DO). A seal on a DO is a real collection and stays.

     A DO of this order still waiting to send is refused first: its seals
     are on the phone's DO but the server does not know it yet, so the
     server would read them as free to delete. */
  async function resetMyScans() {
    const a = activeRef.current;
    if (!a) return { ok: false };
    const me = pointRef.current;
    const ids = a.memberIds || [a.id];
    try {
      const cur0 = progressRef.current[a.id] || defaultProgress();
      const keep = new Set(sealsAlreadyOnDO(cur0).map(barcodeKey));
      const pointOf = cur0.pointOf || {};
      const mine = (cur0.seen || []).map(barcodeKey).filter((c) => c && pointOf[c] === me.id && !keep.has(c));
      const codes = await resetUnsynced(ids, keep);
      const queued = new Set(codes);
      const sentMine = mine.filter((c) => !queued.has(c));
      let serverN = 0;
      if (sentMine.length) {
        if (!navigator.onLine) {
          const msg = t('scan.resetNeedsLine', { n: numText(sentMine.length) });
          if (!codes.length) { flash(msg, 'warn'); return { ok: false, msg }; }
          flash(msg, 'warn');
        } else if (a.al_number && queuedDOALs().has(a.al_number)) {
          const msg = t('scan.resetDOWaiting');
          if (!codes.length) { flash(msg, 'warn'); return { ok: false, msg }; }
          flash(msg, 'warn');
        } else {
          serverN = await resetScansOnServer(ids, me.id);
          broadcastReset(realtimeChannelRef.current, { point: me.id });
        }
      }
      const cleared = new Set([...codes, ...(serverN ? sentMine : [])]);
      if (!cleared.size) {
        const msg = t('scan.resetNothingUnsynced');
        flash(msg, 'warn');
        refreshUnsynced(a);
        return { ok: false, msg };
      }
      let dropped = 0;
      setProgress((prev) => {
        const res = resetPoint(prev[a.id] || defaultProgress(), [...cleared], a.qty);
        dropped = res.dropped.length;
        const map = { ...prev, [a.id]: res.progress };
        seenRef.current = new Set(res.progress.seen || []);
        saveProgress(map);
        return map;
      });
      refreshUnsynced(a);
      if (serverN && navigator.onLine) pullServerScans(a.id, ids);
      lastCodeRef.current = '';
      setLastInfo({ key: 'scan.waitingFirst' });
      const total = Math.max(cleared.size, dropped);
      flash(t('scan.resetDone', { n: numText(total), name: me.name }), 'done');
      return { ok: true, n: total };
    } catch (e) {
      const msg = t('scan.resetFailed', { msg: e.message || String(e) });
      flash(msg, 'danger');
      return { ok: false, msg };
    }
  }

  function renamePoint(name) {
    setPoint(setScanPointName(name));
  }

  /* ONE DOOR, and a seal keyed by hand comes through it too.
     `opts.typed` is the Add button on the scan log -- the seal whose
     sticker will not read. It is the SAME seal and the same record, so it
     takes the same path: the duplicate guard, the spoken-for guard, the
     consent's own seal ranges, the server write, the over-quota count.
     A second writer would be a second set of rules to keep in step, and
     the one it would skip is the one that catches a typo.

     Two things differ, and only two:

     - The DEBOUNCE is skipped. It exists because a camera reads the same
       barcode ten times a second; a person pressing Add has done one
       deliberate thing, and swallowing it would be silence where the
       answer matters most.
     - It RETURNS its verdict, so the dialog can print the very sentence
       the toast prints. The toast is behind the dialog at that moment,
       and two wordings for one outcome is how they drift apart.

     The camera and the hardware wedge ignore the return, as they always
     have. */
  const recordScan = useCallback(
    (rawCode, opts) => {
      const typed = !!(opts && opts.typed);
      const a = activeRef.current;
      if (!a) return { ok: false };
      const code = String(rawCode).trim();
      if (!code) return { ok: false, key: 'scan.manualEmpty' };
      /* A SEAL NUMBER IS SIX DIGITS, read or typed. The camera and the gun
         also read the other barcodes on a bag -- 12 and 13 digit product
         codes went into the table as seals -- so a reading that is not
         exactly six digits is not a seal and is not counted. */
      if (!/^[0-9]{6}$/.test(code)) {
        const vars = { code };
        beepAlarm();
        vibrate([120, 60, 120]);
        setLastInfo({ key: 'scan.notASeal', vars });
        flash(t('scan.notASeal', vars), 'danger');
        return { ok: false, key: 'scan.notASeal', vars };
      }
      const now = Date.now();
      if (!typed && code === lastCodeRef.current && now - lastTimeRef.current < DEDUPE_DEBOUNCE_MS) {
        return { ok: false };
      }
      lastCodeRef.current = code;
      lastTimeRef.current = now;

      if (seenRef.current.has(code)) {
        beepDuplicate();
        vibrate([20, 40, 20]);
        /* Two points on one order cannot overlap: a seal another phone
           already took is refused here, and the message says where it is. */
        const at = pointHolding(progressRef.current[a.id], code);
        if (at && at.id !== NO_POINT && at.id !== pointRef.current.id) {
          const vars = { code, who: at.name || t('scan.pointOther') };
          flash(t('scan.duplicateAt', vars), 'warn');
          return { ok: false, key: 'scan.duplicateAt', vars };
        }
        flash(t('scan.duplicate', { code }), 'warn');
        return { ok: false, key: 'scan.duplicate', vars: { code } };
      }

      /* THE ORDER IS FULL, COUNTED OVER EVERY SCAN POINT. Two places can
         scan one order, and the seals they take together may not pass the
         order quantity: with 9 ordered and 9 taken at the other place,
         this phone cannot take a 10th, though it has scanned none. The
         database asks the same question as the row arrives, which is what
         settles two phones taking the last seal in the same second. */
      if (orderRoomLeft(progressRef.current[a.id], a.qty + gdaRoom(gdaRef.current[a.al_number]), issuedOfRef.current(a)) <= 0) {
        const vars = { code, q: numText(a.qty) };
        beepAlarm();
        vibrate([120, 60, 120, 60, 200]);
        setLastInfo({ key: 'scan.orderFull', vars });
        flash(t('scan.orderFull', vars), 'danger');
        return { ok: false, key: 'scan.orderFull', vars };
      }

      /* A seal counted onto an earlier customer's lorry is spoken for, so
         it is NOT counted here -- it is the same seedlings being counted
         twice, and this order would be short by that much with nothing on
         either screen saying where it went.

         Asked of this phone first, which is the ordinary case and needs no
         line: one conductor, one phone, one order after another. A seal
         another DEVICE took is caught by the server check below and taken
         back. */
      const curP = progressRef.current[a.id] || defaultProgress();
      const refusedBefore = rejectedLabel(curP, code);
      const heldBy = refusedBefore === null
        ? findBarcodeLocally(progressRef.current, code, a.memberIds || [a.id])
        : null;
      if (refusedBefore !== null || heldBy) {
        const who = refusedBefore || labelOfConsent(heldBy);
        if (heldBy) {
          setProgress((prev) => {
            const map = { ...prev, [a.id]: rememberElsewhere(prev[a.id] || defaultProgress(), code, who) };
            saveProgress(map);
            return map;
          });
        }
        beepAlarm();
        vibrate([120, 60, 120, 60, 200]);
        setLastInfo({ key: 'scan.notCountedElsewhere', vars: { code, who } });
        flash(t('scan.notCountedElsewhere', { code, who }), 'danger');
        return { ok: false, key: 'scan.notCountedElsewhere', vars: { code, who } };
      }

      /* IS THIS SEAL THIS CUSTOMER'S? Only asked of an order whose consent
         named seal ranges -- one signed before they existed has none, and
         scans exactly as it always did. Answered off the cached
         allocations, so it needs no line. A seal that slips past (a phone
         that has not synced the newest consent) is caught by the database
         when the scan arrives, and the case is raised there, not here. */
      const verdict = sealVerdict(code, a, sealAllocsRef.current);
      if (verdict && !verdict.ok) {
        const current = a.customer + (a.al_number ? ' (' + a.al_number + ')' : '');
        let key, vars;
        if (verdict.kind === 'other') {
          const o = verdict.other;
          const who = (o.customer_name || t('scan.anotherOrder')) + (o.al_number ? ' (' + o.al_number + ')' : '');
          key = 'scan.sealOtherCustomer';
          vars = { code, customer: o.customer_name || t('scan.anotherOrder'), al: o.al_number || '—', current };
          /* Remembered like any seal that is somebody else's, so it reads
             as rejected the next time it is waved. */
          setProgress((prev) => {
            const map = { ...prev, [a.id]: rememberElsewhere(prev[a.id] || defaultProgress(), code, who) };
            saveProgress(map);
            return map;
          });
        } else {
          /* Not remembered: the remembered message says whose a seal is,
             and this one is nobody's. The check is instant and needs no
             line, so the next wave is refused the same way anyway. */
          key = 'scan.sealNotOnConsent';
          vars = { code, ranges: sealRangesText(allocationsOf(a, sealAllocsRef.current)) };
        }
        beepAlarm();
        vibrate([120, 60, 120, 60, 200]);
        setLastInfo({ key, vars });
        flash(t(key, vars), 'danger');
        return { ok: false, key, vars };
      }

      seenRef.current.add(code);

      /* Sent at once when there is a line, so the office seal log goes
         green straight away; with none it waits in the outbox -- see
         saveScanRecord. A seal the server refused (the order full across
         every scan point) is taken back off this phone by reading the
         order again. */
      saveScanRecord(a.id, a.al_number, code, typed, { id: pointRef.current.id, name: pointRef.current.name })
        .then(() => refreshUnsynced(a))
        .then(() => (navigator.onLine ? flushScanRecords() : null))
        .then((r) => {
          refreshUnsynced(a);
          if (r && r.dropped) pullServerScans(a.id, a.memberIds || [a.id], true);
        })
        .catch(() => {});

      // Does this seal already belong to a DIFFERENT order? Scanning stays
      // fast/optimistic — this runs in the background and flags the entry
      // after the fact rather than making every scan wait on a round trip.
      // No line, or the check itself fails: fail open, same as every other
      // best-effort sync here (realtime, the issued-qty sync) — there is no
      // way to know about another device's scans without one anyway.
      findBarcodeElsewhere(code, a.memberIds || [a.id])
        .then((hit) => {
          if (!hit) return;
          const other = consentsRef.current.find((c) =>
            (c.memberIds || [c.id]).map(String).includes(String(hit.consent_id))
          );
          const label = other
            ? other.customer + (other.al_number ? ' (' + other.al_number + ')' : '')
            : (hit.al_number || t('scan.anotherOrder'));
          takeBackScan(a.id, code, label);
          flash(t('scan.takenBackElsewhere', { code, who: label }), 'danger');
          beepAlarm();
          vibrate([120, 60, 120, 60, 200]);
        })
        .catch(() => {});

      const cur = progressRef.current[a.id] || defaultProgress();
      const time = new Date().toLocaleTimeString();
      /* The seenRef guard above has already turned a repeat away, so this
         is a seal the card has not had. It goes on through the one door
         all the same, because that is where `unique` comes from. */
      const added = markPoint(
        addBarcodes(cur, [code], (c, n) => ({ code: c, time, over: n > a.qty })),
        [code], pointRef.current.id, pointRef.current.name
      );
      const unique = added.unique;
      const willBeOver = unique > a.qty;
      const next = { ...added, over: Math.max(0, unique - a.qty) };

      if (willBeOver) {
        setLastInfo({ key: 'scan.overItem', vars: { code } });
        if (now - lastOverRef.current > OVER_REPEAT_MS) {
          beepAlarm();
          lastOverRef.current = now;
        }
        vibrate([120, 60, 120, 60, 200]);
        flash(t('scan.overQuota', { u: numText(unique), q: numText(a.qty) }), 'danger');
        next.overFired = true;
      } else {
        setLastInfo({ key: 'scan.latest', vars: { code } });
        beepSuccess();
        vibrate(40);
      }
      if (!cur.completedFired && unique === a.qty) {
        next.completedFired = true;
        next.completedAt = Date.now();
        beepComplete();
        vibrate([80, 60, 80, 60, 200]);
        flash(t('scan.targetReached', { q: numText(a.qty) }), 'done');
      }

      setProgress((prev) => {
        const map = { ...prev, [a.id]: next };
        saveProgress(map);
        return map;
      });
      return willBeOver
        ? { ok: true, key: 'scan.overItem', vars: { code } }
        : { ok: true, key: 'scan.manualAdded', vars: { code } };
    },
    [flash, t]
  );

  // What the card calls another order, for the message that says where a
  // seal has gone. A merged group answers to any of its member ids.
  function labelOfConsent(consentId) {
    const other = consentsRef.current.find((c) =>
      (c.memberIds || [c.id]).map(String).includes(String(consentId))
    );
    if (!other) return t('scan.anotherOrder');
    return other.customer + (other.al_number ? ' (' + other.al_number + ')' : '');
  }

  // TAKES A SEAL BACK OFF THIS ORDER once the background check says it was
  // already counted on another one.
  //
  // It used to be left counted and only marked, so the office could go and
  // sort out which order the physical seal belonged to. That was the wrong
  // way round: a seal carries one lot of seedlings, so leaving it counted
  // here means the same seedlings are counted on two orders and this one
  // goes out over its quota on a seal it does not own. The office asked
  // for it not to count, so it comes off — the count, the log and all.
  //
  // The refusal is remembered on the card, which matters most here: the
  // order that really owns the seal may be on another phone entirely, so
  // without it the next wave of the same seal would be counted and taken
  // back all over again.
  function takeBackScan(consentId, code, label) {
    setProgress((prev) => {
      const cur = prev[consentId];
      if (!cur) return prev;
      const qty = (consentsRef.current.find((c) => String(c.id) === String(consentId)) || {}).qty || 0;
      const without = removeBarcode(cur, code);
      const next = rememberElsewhere(without, code, label);
      next.over = Math.max(0, next.unique - qty);
      const map = { ...prev, [consentId]: next };
      saveProgress(map);
      return map;
    });
    if (String(activeRef.current?.id) === String(consentId)) seenRef.current.delete(code);
  }

  /* SIGN A GDA off this card: this phone own seals not yet on a DO go on
     it, exactly as they would on a DO. */
  function openGDA(consent) {
    const g = (gdaRef.current[consent.al_number] || [])[0];
    if (!g) return;
    const codes = sealsMineForDO(progressRef.current[consent.id] || defaultProgress(), pointRef.current.id);
    const seals = codes.filter((c) => sealDigits(c) != null);
    setGdaEntry({ gda: g, consentId: consent.id, memberIds: consent.memberIds || [consent.id], customer: consent.customer, codes, ranges: seals.length ? compressSeals(seals) : [] });
  }
  function onGdaSigned(row, codes) {
    const e = gdaEntry;
    setGdaEntry(null);
    if (!e) return;
    setGdaByAL((prev) => {
      const list = (prev[e.gda.al_number] || []).filter((x) => x.gda_number !== e.gda.gda_number);
      const next = { ...prev };
      if (list.length) next[e.gda.al_number] = list; else delete next[e.gda.al_number];
      return next;
    });
    if (codes.length) {
      commitScans(e.memberIds, codes).then(() => flushScanRecords().catch(() => {})).catch(() => {});
      setProgress((prev) => {
        const map = { ...prev, [e.consentId]: markSealsOnDO(prev[e.consentId] || defaultProgress(), codes) };
        saveProgress(map);
        return map;
      });
    }
    /* The signature is on the outbox; send it now if there is a line, or
       the app-wide sweep sends it the moment one comes back. */
    if (!codes.length && navigator.onLine) flushScanRecords().catch(() => {});
    setActiveId(null);
    flash(t(navigator.onLine ? 'gda.saved' : 'gda.queued', { no: e.gda.gda_number }), 'done');
  }

  async function openIssueDO(consent) {
    if (!consent || issuing) return;
    /* A DO FROM THE SCANNER IS ISSUED FOR WHAT WAS SCANNED, and for nothing
       else. With no seal scanned here it is refused: the form used to offer
       the order balance instead, so DO-BB0RS804 went out for 299 and
       DO-P4P0M108 for 100 with not one seal behind either. A DO with no
       scan is the DO module's own manual entry, not this screen's. */
    if (!sealsMineForDO(progressRef.current[consent.id] || defaultProgress(), pointRef.current.id).length) {
      flash(t('scan.scanBeforeDO'), 'warn');
      return;
    }
    setIssuing(true);
    let al = null;
    try {
      al = await loadALByNumber(consent.al_number);
    } catch (e) {
      /* offline / not found */
    }
    if (!al) {
      al = {
        id: null,
        al_number: consent.al_number || '',
        customer_name: consent.customer || '',
        order_number: consent.order_number || '',
        product_name: '',
        quantity_ordered: consent.qty || null,
        balance_quantity: 999999,
      };
    }
    let plots = cacheGet('do_plots')?.value || [];
    let breeds = cacheGet('do_breeds')?.value || [];
    if (navigator.onLine && (!plots.length || !breeds.length)) {
      try {
        const dd = await loadDropdownData();
        plots = dd.plots;
        breeds = dd.breeds;
        cacheSet('do_plots', plots);
        cacheSet('do_breeds', breeds);
      } catch (e) {
        /* keep cached */
      }
    }
    setDoPlots(plots);
    setDoBreeds(breeds);
    /* The prewarm above runs once at mount and is skipped when the phone
       was offline then. Asked again here so opening the form after the
       line comes back still offers the batches. */
    if (navigator.onLine) {
      loadBatchData().then(({ batchMap }) => setDoBatchMap(batchMap), () => {});
    }
    setIssuing(false);
    /* THIS PHONE'S OWN SEALS, not the order's: the other place issues its
       own DO for what it scanned. See sealsMineForDO. The DO is issued for
       exactly that many -- the form fills it on one batch and makes several
       batches tally to it (see do/qty.js) -- and the refusal at the top of
       this function means there is always at least one. */
    const newScans = sealsMineForDO(progressRef.current[consent.id] || defaultProgress(), pointRef.current.id).length;
    const suggestQty = newScans;
    const scannedQty = newScans;
    setDoEntry({ al, suggestQty, scannedQty, consentId: consent.id, consentQty: consent.qty || 0, memberIds: consent.memberIds || [consent.id] });
  }

  /* THE SEALS THAT WENT OUT ON THIS DO: everything scanned on the card
     since its last DO. Added here and not in EntryModal, because the DO
     module's own DOs are keyed with no scanner and carry no seals.

     The keys are put on the payload whenever there is a seal to name. They
     used to wait for this phone to have read seal_allocations once, as the
     proof the seal SQL was in -- and a phone that had not (new, cleared, or
     with storage full) issued its DO with NO seals and said nothing, so the
     scans stayed "with customer" for ever. The column has been in the
     database since Oct 2026, so that wait now only loses seals.

     The payload is queued as it stands, so an offline DO takes its seals
     with it. */
  function withSeals(args, consentId) {
    doSealsRef.current = null;
    if (!consentId) return args;
    const codes = sealsMineForDO(progressRef.current[consentId] || defaultProgress(), pointRef.current.id);
    doSealsRef.current = { consentId, codes };
    const seals = codes.filter((c) => sealDigits(c) != null);
    if (!seals.length) return args;
    const ranges = compressSeals(seals);
    return {
      ...args,
      payload: { ...args.payload, seal_ranges: ranges, seal_qty: ranges.reduce((n, r) => n + r.qty, 0) },
    };
  }

  function onDoSaved(payload, sigDataUrl, queued, photoBase64, savedRow) {
    const al = doEntry?.al || {};
    const consentId = doEntry?.consentId;
    const consentQty = doEntry?.consentQty || 0;
    const memberIds = doEntry?.memberIds || (consentId ? [consentId] : []);
    const sealsOut = doSealsRef.current && doSealsRef.current.consentId === consentId ? doSealsRef.current.codes : [];
    doSealsRef.current = null;
    setDoEntry(null);
    /* ISSUE DO IS THE SYNC for these seals: they are committed -- no
       longer resettable -- and sent now if there is a line. With none they
       stay on the phone and go up by themselves when the line returns; a
       record leaves the phone only once the server has taken it. */
    if (consentId && sealsOut.length) {
      commitScans(memberIds, sealsOut)
        .then(() => flushScanRecords().catch(() => {}))
        .then(() => {
          const c = consentsRef.current.find((x) => x.id === consentId);
          refreshUnsynced(c);
          if (navigator.onLine) pullServerScans(consentId, memberIds);
        })
        .catch(() => {});
    }
    if (consentId) {
      setProgress((prev) => {
        /* Marked as gone whether or not the DO could name them -- they went
           out on this lorry either way, and must not reappear on the next. */
        const cur = markSealsOnDO(prev[consentId] || defaultProgress(), sealsOut);
        const issuedQty = (cur.issuedQty || 0) + (payload.total_qty || 0);
        /* doIssued means FINISHED — every bit of this card's own qty has
           gone out — not merely "something has". A DO for PART of a card
           (450 of its own 600, say) used to mark it doIssued:true all the
           same, which is exactly what mergeConsents reads as "a genuinely
           separate, finished collection" and excludes from grouping — so a
           second consent signed for the rest of the order could never
           rejoin this one, and the 150 still owed on this card alone was
           the only thing anyone could scan for. See the long comment in
           mergeConsents. */
        const fullyIssued = consentQty > 0 && issuedQty >= consentQty;
        const map = {
          ...prev,
          [consentId]: {
            ...cur,
            doIssued: fullyIssued,
            issuedQty,
          },
        };
        // A merged card's OTHER member rows carry no progress of their own
        // (all scans and the issuedQty live under the anchor id above) — but
        // they still need doIssued so mergeConsents stops treating them as
        // open and folding them back into a fresh group next load, once the
        // WHOLE group (not just this one DO) is actually finished. Stamped
        // with the GROUP's own qty, not a share of it this function has no
        // way to know — see the matching comment in applyIssuedShares.
        if (fullyIssued) {
          memberIds.forEach((id) => {
            if (id === consentId) return;
            map[id] = { ...(map[id] || defaultProgress()), doIssued: true, issuedQty: consentQty };
          });
        }
        saveProgress(map);
        return map;
      });
    }
    setActiveId(null);
    setDoQueue(doQueueSummary());
    flash(queued ? t('do.savedOffline') : t('do.doSavedToast', { do: payload.do_number }), 'done');
    const printJob = { payload, sigDataUrl, al, plots: doPlots, photoBase64, queued: !!queued };
    // Same rule as the DO module: a queued (offline) save has no server row
    // yet to tick workers against, so it falls straight to the print prompt.
    if (!queued && savedRow) {
      const plotMap = {};
      doPlots.forEach((p) => { plotMap[p.plot_name] = p.nursery_name; });
      wt.openWorkerTick(savedRow, plotMap, () => setPrintPrompt(printJob));
    } else {
      setPrintPrompt(printJob);
    }
  }

  function doPrint(pp) {
    printDO(pp.payload, pp.al || {}, staffName, pp.sigDataUrl, pp.photoBase64);
    flash(t('do.printedToast', { do: pp.payload.do_number }), 'done');
  }

  function shareWhatsApp(pp) {
    const p = pp.payload;
    const al = pp.al || {};
    const plots = pp.plots || [];
    const customer = al.customer_name || p.remark || '—';
    const orderNumber = al.order_number || '—';

    const lines = [
      '*MJM Nursery — Delivery Order*',
      `Order No: ${orderNumber}`,
      `DO No: ${p.do_number}`,
      `Customer: ${customer}`,
      `Date: ${p.delivery_date || '—'}`,
      '',
      '*Items:*',
    ];

    for (let i = 1; i <= 5; i++) {
      const plotName = p[`plot_${i}`];
      const breed = p[`breed_${i}`];
      const qty = p[`qty_${i}`];
      if (!plotName && !breed && !qty) continue;
      const nurseryName = plots.find((pl) => pl.plot_name === plotName)?.nursery_name || '';
      const parts = [];
      if (nurseryName) parts.push(`Nursery: ${nurseryName}`);
      if (plotName) parts.push(`Plot: ${plotName}`);
      if (breed) parts.push(`Breed: ${breed}`);
      if (qty) parts.push(`Qty: ${qty}`);
      lines.push(parts.join(', '));
    }

    lines.push('', `*Total Qty: ${p.total_qty || 0}*`);
    /* A DO still waiting on this phone is not in the system yet, and the
       number it carries is the form preview: the database may give it
       another one when it arrives (DO-GWVRZ106, 16 Dec). Said, not hidden. */
    if (pp.queued) lines.push('', '_Not yet sent to the system. The DO number may change when it syncs._');
    if (SHOW_SEALS_ON_DO && Array.isArray(p.seal_ranges) && p.seal_ranges.length) {
      lines.push(`Seal No: ${formatSealRanges(p.seal_ranges)}`, `Seal Qty: ${p.seal_qty || 0}`);
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
  }

  return (
    <div className="min-h-screen bg-[#0a0f14] text-[#e6edf3]">
      <TopNav title="MJM // SCAN" back={active ? undefined : '/dashboard'} user={staffName} theme="dark" />
      {doQueue.n > 0 && (
        <div className="max-w-[560px] mx-auto px-4 pt-3" data-do-queue>
          <div className="bg-amber-500/10 border border-amber-500 text-amber-300 rounded-xl px-4 py-3 font-mono text-xs flex items-center gap-3">
            <Icon name="warning" className="w-4 h-4 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-bold">{t('do.queueWaiting', { n: doQueue.n })}</div>
              {doQueue.lastError && <div className="text-[10px] text-amber-200/80 break-words">{t('do.queueError', { msg: doQueue.lastError })}</div>}
            </div>
            <button type="button" onClick={sendDOQueueNow}
              className="shrink-0 border border-amber-500 rounded-lg px-3 py-1 uppercase tracking-wider text-[10px] hover:bg-amber-500 hover:text-[#0a0f14]">
              {t('do.queueSendNow')}
            </button>
          </div>
        </div>
      )}
      {active ? (
        <Scanner
          consent={active}
          lastInfo={lastInfo}
          issuing={issuing}
          activeDOs={activeDOs}
          issuedQty={cardIssued(active)}
          sealAllocs={sealAllocs}
          point={point}
          pointCounts={countsByPoint(progress[active.id], point.id, point.name)}
          queue={queue}
          syncing={syncing}
          onSync={sync}
          onReset={resetMyScans}
          onRenamePoint={renamePoint}
          onScan={recordScan}
          onBack={() => setActiveId(null)}
          onIssueDO={() => openIssueDO(active)}
          gdas={gdaByAL[active.al_number] || []}
          onIssueGDA={() => openGDA(active)}
        />
      ) : (
        <ConsentList consents={consents} gdaByAL={gdaByAL} todayALs={todayALs} loaded={serverConsents !== null} syncing={syncing} onSync={sync} onOpen={setActiveId} />
      )}

      {gdaEntry && (
        <GdaModal
          gda={gdaEntry.gda}
          customer={gdaEntry.customer}
          sealCodes={gdaEntry.codes}
          sealRanges={gdaEntry.ranges}
          staff={staffName}
          onDone={onGdaSigned}
          onClose={() => setGdaEntry(null)}
        />
      )}

      {doEntry && (
        <EntryModal
          al={doEntry.al}
          plots={doPlots}
          breeds={doBreeds}
          batchMap={doBatchMap}
          photoBase64={null}
          initialQty={doEntry.suggestQty}
          scannedQty={doEntry.scannedQty}
          toast={(m) => flash(m, 'warn')}
          onSubmit={(args) => persistDO({ ...withSeals(args, doEntry.consentId), staff: staffName })}
          onSaved={onDoSaved}
          onClose={() => setDoEntry(null)}
        />
      )}

      {printPrompt && (
        <div className="modal-overlay open" onClick={() => setPrintPrompt(null)}>
          <div className="bg-white rounded-3xl p-7 w-full max-w-sm shadow-2xl text-center" onClick={(e) => e.stopPropagation()}>
            <Icon name="checkCircle" className="w-10 h-10 mx-auto mb-3 text-emerald-500" />
            <div className="font-black text-slate-800 text-lg uppercase tracking-wide mb-1">{t('do.doSavedTitle')}</div>
            <div className="text-sm font-bold text-slate-500 mb-1">{printPrompt.payload.do_number}</div>
            <div className="text-xs font-bold text-slate-400 mb-5">{t('do.printPrompt')}</div>
            <div className="flex flex-col gap-3">
              <button
                onClick={() => { shareWhatsApp(printPrompt); setPrintPrompt(null); }}
                className="w-full py-3 text-white font-black text-[11px] uppercase tracking-widest rounded-xl border-none cursor-pointer flex items-center justify-center gap-1.5"
                style={{ background: '#25D366' }}
              >
                <Icon name="share" className="w-4 h-4" /> {t('scan.shareWhatsApp')}
              </button>
              <button
                onClick={() => { doPrint(printPrompt); setPrintPrompt(null); }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] uppercase tracking-widest rounded-xl border-none cursor-pointer"
              >
                {t('do.yesPrint')}
              </button>
              <button
                onClick={() => setPrintPrompt(null)}
                className="w-full py-2.5 text-[10px] font-black text-slate-500 hover:text-slate-800 uppercase tracking-widest bg-slate-50 border border-slate-200 rounded-xl cursor-pointer"
              >
                {t('do.maybeLater')}
              </button>
            </div>
          </div>
        </div>
      )}

      <WorkerTickModal wt={wt} staffName={staffName} />

      {toast && (
        <div
          className={`fixed left-1/2 bottom-6 -translate-x-1/2 px-5 py-3 rounded-xl font-mono text-xs tracking-wider z-50 border bg-[#111821] flex items-center gap-2 ${
            toast.kind === 'danger'
              ? 'border-red-500 text-red-400'
              : toast.kind === 'warn'
              ? 'border-amber-400 text-amber-300'
              : toast.kind === 'done'
              ? 'border-emerald-400 text-emerald-300'
              : 'border-slate-600 text-slate-200'
          }`}
        >
          <Icon
            name={toast.kind === 'danger' ? 'blocked' : toast.kind === 'warn' ? 'warning' : toast.kind === 'done' ? 'checkCircle' : 'sparkles'}
            className="w-4 h-4 shrink-0"
          />
          {toast.text}
        </div>
      )}
    </div>
  );
}

// ── Consent list view ──────────────────────────────────────────
function ConsentList({ consents, gdaByAL = {}, todayALs = {}, loaded, syncing, onSync, onOpen }) {
  const { t } = useLang();
  const [query, setQuery] = useState('');
  const order = { over: 0, progress: 1, pending: 2, done: 3 };
  const bookedToday = (c) => c.al_number && c.al_number in todayALs;
  /* A card whose AL carries an open GDA stays on the list though its DOs
     are all out: the shortage is still owed. */
  const hasGDA = (c) => !!(c.al_number && (gdaByAL[c.al_number] || []).length);
  const pending = consents.filter((c) => !c.doIssued || (c.issuedQty || 0) < c.qty || hasGDA(c));
  const sorted = pending.slice().sort((a, b) => {
    const ta = bookedToday(a) ? 0 : 1;
    const tb = bookedToday(b) ? 0 : 1;
    if (ta !== tb) return ta - tb;
    if (ta === 0) {
      const sa = todayALs[a.al_number] || '99:99';
      const sb = todayALs[b.al_number] || '99:99';
      if (sa !== sb) return sa < sb ? -1 : 1;
    }
    const d = order[statusOf(a)] - order[statusOf(b)];
    return d !== 0 ? d : b.createdAt - a.createdAt;
  });

  const lower = query.trim().toLowerCase();
  const filtered = lower
    ? sorted.filter(
        (c) =>
          c.customer.toLowerCase().includes(lower) ||
          (c.al_number && c.al_number.toLowerCase().includes(lower))
      )
    : sorted;

  return (
    <div className="max-w-[560px] mx-auto px-4 py-5">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h1 className="font-mono text-xl font-extrabold tracking-tight">{t('scan.brandTitle')}</h1>
        <button
          onClick={onSync}
          disabled={syncing}
          className="shrink-0 bg-emerald-500 text-[#0a0f14] font-mono font-bold text-xs uppercase tracking-wider rounded-lg px-4 py-2.5 disabled:opacity-60"
        >
          {syncing ? t('scan.syncing') : '⟳ ' + t('scan.sync')}
        </button>
      </div>
      <p className="text-slate-400 text-sm mb-3">{t('scan.subtitle')}</p>

      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('scan.searchPlaceholder')}
        className="w-full bg-[#0f1620] border border-[#1f2a38] text-slate-200 placeholder-slate-500 font-mono text-sm rounded-xl px-4 py-2.5 mb-4 outline-none focus:border-emerald-500 transition-colors"
      />

      <div className="flex flex-col gap-2.5">
        {filtered.length === 0 ? (
          <div className="text-center py-10 text-slate-500 font-mono text-xs bg-[#0f1620] border border-dashed border-[#1f2a38] rounded-2xl px-4">
            {loaded ? (lower ? t('scan.noSearchResults') : t('scan.noneSynced')) : t('common.loading')}
          </div>
        ) : (
          filtered.map((c) => {
            const st = statusOf(c);
            const pct = c.qty > 0 ? Math.min(100, (c.unique / c.qty) * 100) : 0;
            const collected = c.issuedQty || 0;
            const balance = c.qty - collected;
            return (
              <button
                key={c.id}
                onClick={() => onOpen(c.id)}
                className={`text-left bg-[#0f1620] border rounded-2xl px-4 py-3.5 transition-colors ${
                  st === 'over' ? 'border-red-500' : st === 'done' ? 'border-emerald-600' : 'border-[#1f2a38]'
                }`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    {bookedToday(c) && (
                      <span className="inline-block bg-amber-400 text-[#0a0f14] text-[9px] font-black rounded px-1.5 py-0.5 uppercase tracking-wider mb-1">
                        <Icon name="calendar" className="w-2.5 h-2.5 inline-block align-[-1px]" /> {t('scan.today')} {todayALs[c.al_number]}
                      </span>
                    )}
                    <div className="font-semibold text-base break-words">{c.customer}</div>
                    {hasGDA(c) && (
                      <span data-gda-badge className="inline-block bg-teal-500 text-[#0a0f14] text-[9px] font-black rounded px-1.5 py-0.5 uppercase tracking-wider mt-1">
                        {t('gda.pending', { no: gdaByAL[c.al_number][0].gda_number, q: numText(gdaRoom(gdaByAL[c.al_number])) })}
                      </span>
                    )}
                  </div>
                  <span className="bg-emerald-500 text-[#0a0f14] text-[11px] font-bold rounded-md px-3 py-1 uppercase shrink-0">{t('scan.start')}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-400 mt-1.5">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-full border mr-1.5 text-[10px] tracking-widest ${
                      c.unique > collected ? 'text-amber-300 border-amber-400' : 'text-slate-400 border-[#1f2a38]'
                    }`}
                  >
                    {c.unique > collected ? t('scan.pendingIssueDO') : t('scan.pendingToScan')}
                  </span>
                  {collected > 0 && balance > 0
                    ? <>{t('scan.qty')} {numText(c.qty)} · Collected <b className="text-emerald-300">{numText(collected)}</b> · Balance <b className="text-amber-300">{numText(balance)}</b></>
                    : <>{t('scan.qty')} <b className="text-slate-200">{numText(c.qty)}</b> · {t('scan.scanned')} <b className="text-slate-200">{numText(c.unique)}</b></>
                  }
                  {c.over ? (
                    <>
                      {' '}
                      · {t('scan.over')} <b className="text-red-400">{c.over}</b>
                    </>
                  ) : null}
                  {c.al_number && !/^MANUAL-/i.test(c.al_number) ? ` · ${c.al_number}` : ''}
                </div>
                <div className="h-1 bg-[#0a0f14] rounded-full overflow-hidden mt-2">
                  <div className={`h-full ${st === 'over' ? 'bg-red-500' : st === 'done' ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: pct + '%' }} />
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Scanner view ──────────────────────────────────────
function Scanner({ consent, lastInfo, issuing, activeDOs, issuedQty, sealAllocs, point, pointCounts = [], queue = { open: 0, sending: 0 }, syncing = false, onSync, onReset, onRenamePoint, onScan, onBack, onIssueDO, gdas = [], onIssueGDA }) {
  const { t } = useLang();
  const [scanning, setScanning] = useState(false);
  const [statusKey, setStatusKey] = useState('ready');
  const [viewDO, setViewDO] = useState(null);
  const [viewConsents, setViewConsents] = useState(null); // null=not loaded, []=empty
  const [loadingConsents, setLoadingConsents] = useState(false);
  const qrRef = useRef(null);
  const trackRef = useRef(null);
  const camStateRef = useRef('idle');
  const cancelRef = useRef(false);

  // Hardware (Bluetooth/USB) barcode scanner support. These scanners act as a
  // keyboard: they "type" the whole code in a fast burst, usually ending with
  // Enter or Tab. Once one is detected we remember it (localStorage) and show
  // the scanner-linked panel instead of opening the camera.
  const [hwMode, setHwMode] = useState(() => {
    try { return localStorage.getItem('mjm_hw_scanner') === '1'; } catch (e) { return false; }
  });
  const hwModeRef = useRef(hwMode);
  hwModeRef.current = hwMode;
  /* THE SEAL THAT WILL NOT READ. A sticker gets wet, creased or printed
     short, and the conductor is standing at the lorry with it in his hand.
     Without this the only ways on are to wave it until the battery goes or
     to leave the order short, and a count that is short for a reason
     nobody wrote down is the one the office cannot settle later.

     It is a DIALOG rather than a prompt(): a prompt is dismissed out of
     habit, and a cancel that looks like a save is the one shape of wrong
     this screen must not have. It stays OPEN after each seal, because the
     reason a sticker is unreadable -- a wet roll, a bad print run -- is
     usually true of the next one too, and reopening it per seal is the
     work done twice. */
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSaid, setResetSaid] = useState(null);
  const [nameDraft, setNameDraft] = useState(null);
  /* Reset clears what this phone has NOT synced, so that is the figure the
     button offers -- not every seal it ever scanned. Unknown (the outbox
     could not be read) still lets it be pressed: the reset reads the outbox
     itself and says so if there is nothing. */
  const unsynced = queue ? queue.open : null;
  const sending = queue ? queue.sending : 0;
  /* What Reset can clear: this phone's own seals not yet on a DO, uploaded
     or not. */
  const myCount = (() => {
    if (!consent || !point) return 0;
    const onDO = new Set(sealsAlreadyOnDO(consent).map(barcodeKey));
    const pointOf = consent.pointOf || {};
    return (consent.seen || []).map(barcodeKey).filter((c) => c && pointOf[c] === point.id && !onDO.has(c)).length;
  })();
  /* What THIS phone's DO will carry: its own seals not yet on a DO, and the
     earlier ones that name no point. Never the other place's. */
  const myToIssue = point ? sealsMineForDO(consent, point.id).length : 0;
  const manyPoints = pointCounts.filter((p) => p.n > 0).length > 1;
  async function doReset(withEarlier) {
    if (resetBusy || !onReset) return;
    setResetBusy(true);
    setResetSaid(null);
    const r = await onReset(false);
    setResetBusy(false);
    if (r && r.ok) setResetOpen(false);
    else setResetSaid((r && r.msg) || null);
  }
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualSaid, setManualSaid] = useState(null);   // { ok, key, vars }
  const [manualCount, setManualCount] = useState(0);
  const manualInputRef = useRef(null);
  const wedgeRef = useRef({ chars: '', last: 0, timer: null });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  // issuedQty is THIS card's share of the AL's DOs, worked out by the
  // parent (cardIssued) -- never the AL total, which belongs to every
  // consent on the order at once.
  // No floor here — a consent whose whole qty is already issued (balance 0)
  // has nothing left to scan for, and used to show a phantom "0/1, 1
  // remaining" from Math.max(1, ...) that let scanning carry on past a
  // fully collected order. fullyCollected below is what actually turns the
  // scan controls off.
  /* An open GDA on the order is that many more to scan (see gda.js). */
  const gdaQty = gdaRoom(gdas);
  const sessionQty = Math.max(0, consent.qty - issuedQty) + gdaQty;
  const fullyCollected = sessionQty === 0;
  // When issuedQty > consent.unique the DO was issued before any scanning (e.g. via
  // the AI system). In that case every scan in this module counts toward the current
  // balance, so use consent.unique directly rather than subtracting issuedQty.
  /* WHAT IS SCANNED AND NOT YET ON A DO -- the figure set against the
     balance. Where the card knows which seals went out (`doSeals`) it is
     counted off that list, whatever else the DOs carried: BB0RS8 had 2,701
     collected, 1,231 of it on paper DOs with no scans, and the old sum read
     its 1,470 scanned seals (all on DOs) as 1,470 still to go. The older
     arithmetic stays only for a card with no list. */
  const sessionUnique = Array.isArray(consent.doSeals)
    ? sealsForNextDO(consent).length
    : issuedQty > consent.unique
      ? consent.unique
      : Math.max(0, consent.unique - issuedQty);
  const remain = Math.max(0, sessionQty - sessionUnique);
  const st = statusOf(consent);
  /* The seals the customer was given on the consent, so the conductor
     knows what to expect on the lorry -- and how many of them are in. */
  const ownSeals = allocationsOf(consent, sealAllocs);
  const ownSealQty = ownSeals.reduce((n, r) => n + rangeQty(r.start_no, r.end_no), 0);
  const inRangeCount = ownSeals.length
    ? (consent.seen || []).filter((c) => rangeHolding(c, ownSeals)).length
    : 0;
  const pct = sessionQty > 0 ? Math.min(100, (sessionUnique / sessionQty) * 100) : 0;
  const statusText = scanning
    ? st === 'over'
      ? t('scan.statusOver')
      : st === 'done'
      ? t('scan.statusDone')
      : t('scan.scanning')
    : t('scan.' + statusKey);

  // Open the DO detail modal and load the matching consent record.
  async function handleViewDO(d) {
    setViewDO(d);
    setViewConsents(null);
    const alNum = d.al_number || consent.al_number;
    if (!alNum || /^MANUAL-/i.test(alNum) || !navigator.onLine) {
      setViewConsents([]);
      return;
    }
    setLoadingConsents(true);
    try {
      const cs = await loadConsentsForAL(alNum);
      setViewConsents(cs);
    } catch (e) {
      setViewConsents([]);
    } finally {
      setLoadingConsents(false);
    }
  }

  function closeViewDO() {
    setViewDO(null);
    setViewConsents(null);
  }

  async function startCamera() {
    if (camStateRef.current !== 'idle') return;
    camStateRef.current = 'starting';
    cancelRef.current = false;
    ensureAudio();
    const config = {
      fps: 15,
      qrbox: (vw, vh) => ({
        width: Math.floor(Math.min(vw * 0.95, 460)),
        height: Math.floor(Math.min(vh * 0.7, 140)),
      }),
      aspectRatio: 2.2,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.CODE_93,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.ITF,
        Html5QrcodeSupportedFormats.CODABAR,
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.DATA_MATRIX,
      ],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    };

    /* html5-qrcode's own cameraIdOrConfig validation only accepts a
       deviceId string, or an object with EXACTLY ONE key -- facingMode or
       deviceId (createVideoConstraints in the library). `{facingMode:
       {ideal:'environment'}, ...adv}` carried THREE keys (facingMode,
       width, height) and `true` is neither a string nor an object, so
       both threw synchronously before ever touching the camera -- "Camera
       error: Invalid type of 'cameraIdOrConfig' = boolean" is the
       library's own validator refusing the LAST attempt in this list, not
       a real camera failure. Three of the four attempts never worked;
       only the two plain facingMode ones ever got as far as asking the
       OS for a camera, and whichever real error those hit (permission
       denied, no camera) was always masked by this one.

       The resolution hint belongs in `config.videoConstraints` instead --
       the library uses that in place of cameraIdOrConfig entirely when
       it is a valid MediaTrackConstraints object, so it can carry
       facingMode AND width/height together without hitting the
       one-key rule. And the real "try anything" last resort is
       `Html5Qrcode.getCameras()`, which asks the OS to list cameras
       rather than guessing a shape the library will accept. */
    const hdHint = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const attempts = [
      { cam: { facingMode: 'environment' }, videoConstraints: { facingMode: 'environment', ...hdHint } },
      { cam: { facingMode: 'environment' } },
      { cam: { facingMode: 'user' } },
    ];

    let started = false;
    let lastErr = null;
    for (const a of attempts) {
      const qr = new Html5Qrcode('reader', { verbose: false });
      try {
        const cfg = a.videoConstraints ? { ...config, videoConstraints: a.videoConstraints } : config;
        await qr.start(a.cam, cfg, onScan, () => {});
        qrRef.current = qr;
        started = true;
        break;
      } catch (e) {
        lastErr = e;
        try { await qr.clear(); } catch (_) { /* ignore */ }
      }
    }
    // Last resort: ask the OS what cameras exist at all, rather than
    // guessing facingMode values it may not recognise. A device whose
    // only camera answers to neither 'environment' nor 'user' still has
    // a device id this finds.
    if (!started) {
      try {
        const cams = await Html5Qrcode.getCameras();
        if (cams && cams.length) {
          const qr = new Html5Qrcode('reader', { verbose: false });
          try {
            await qr.start(cams[0].id, config, onScan, () => {});
            qrRef.current = qr;
            started = true;
          } catch (e) {
            lastErr = e;
            try { await qr.clear(); } catch (_) { /* ignore */ }
          }
        }
      } catch (e) {
        lastErr = lastErr || e;
      }
    }
    if (!started) {
      camStateRef.current = 'idle';
      throw lastErr || new Error('No camera available');
    }
    if (cancelRef.current) {
      try { await qrRef.current.stop(); await qrRef.current.clear(); } catch (_) { /* ignore */ }
      qrRef.current = null;
      camStateRef.current = 'idle';
      return;
    }

    try {
      const track = document.querySelector('#reader video')?.srcObject?.getVideoTracks?.()[0];
      trackRef.current = track || null;
      if (track?.applyConstraints) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    } catch (e) { /* optional */ }
    camStateRef.current = 'scanning';
    setScanning(true);
    setStatusKey('scanning');
  }

  async function refocus() {
    const track = trackRef.current;
    if (!track || !track.applyConstraints) return;
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      const modes = caps.focusMode || [];
      if (modes.includes('single-shot')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        setTimeout(() => {
          track.applyConstraints({ advanced: [{ focusMode: modes.includes('continuous') ? 'continuous' : 'single-shot' }] }).catch(() => {});
        }, 600);
      } else if (modes.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'manual' }] }).catch(() => {});
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
    } catch (e) { /* device doesn't support focus control */ }
  }

  async function stopCamera() {
    cancelRef.current = true;
    if (camStateRef.current === 'starting') return;
    if (camStateRef.current !== 'scanning') return;
    camStateRef.current = 'stopping';
    try {
      if (qrRef.current?.isScanning) {
        await qrRef.current.stop();
        await qrRef.current.clear();
      }
    } catch (e) { /* ignore */ }
    qrRef.current = null;
    camStateRef.current = 'idle';
    setScanning(false);
    setStatusKey('ready');
  }

  useEffect(() => {
    // Balance 0 — nothing left to scan for, so don't even open the camera.
    // See fullyCollected above and the camera panel's own conditional below.
    if (fullyCollected) { setStatusKey('ready'); return; }
    // A linked hardware scanner replaces the camera; the camera stays one tap
    // away via the "Use Camera Instead" button.
    if (hwModeRef.current) setStatusKey('hwLinked');
    else startCamera().catch(() => setStatusKey('ready'));
    return () => {
      cancelRef.current = true;
      if (qrRef.current?.isScanning) qrRef.current.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Covers the rarer case: the camera was already open when the balance hit
  // 0 out from under it (e.g. a DO for this same consent got issued from
  // another device mid-session) — stop scanning rather than let it keep
  // reading seals against an order that no longer has anything to collect.
  useEffect(() => {
    if (fullyCollected && scanning) stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullyCollected]);

  // Keyboard-wedge listener: catches the fast keystroke bursts a hardware
  // barcode scanner sends and routes them into the same recordScan flow as
  // camera reads. Also how a scanner is auto-detected the first time.
  useEffect(() => {
    function submitWedge(code) {
      ensureAudio();
      if (!hwModeRef.current) {
        try { localStorage.setItem('mjm_hw_scanner', '1'); } catch (e) { /* private mode */ }
        setHwMode(true);
        setStatusKey('hwLinked');
        stopCamera();
      }
      onScanRef.current(code);
    }
    function onKey(e) {
      const el = e.target;
      const tag = el && el.tagName;
      // Never swallow real typing into form fields (search box, DO modal...).
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable)) return;
      const b = wedgeRef.current;
      const now = Date.now();
      // Humans pause >250ms between keys; scanners blast the whole code.
      if (now - b.last > 250) b.chars = '';
      b.last = now;
      if (e.key === 'Enter' || e.key === 'Tab') {
        clearTimeout(b.timer);
        if (b.chars.length >= 3) {
          e.preventDefault();
          submitWedge(b.chars);
        }
        b.chars = '';
        return;
      }
      if (e.key.length === 1) {
        b.chars += e.key;
        clearTimeout(b.timer);
        // Scanners configured without an Enter suffix: flush after the burst.
        b.timer = setTimeout(() => {
          if (b.chars.length >= 6) submitWedge(b.chars);
          b.chars = '';
        }, 300);
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      clearTimeout(wedgeRef.current.timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Hands the typed seal to the ONE writer and prints back whatever it
     says. `sealDigits` only normalises what was typed -- a gun sends a
     stray space or newline and a thumb adds one too -- it does not judge
     it: whether the seal is this customer's, already counted, or spoken
     for by another lorry is recordScan's to answer, and it answers it the
     same way for a wave of the camera.

     The box is cleared only on a seal that went IN. A refused one stays in
     it, because a refusal is usually a typo and retyping seven digits to
     fix one of them is how the second typo happens. */
  function submitManual() {
    const code = sealDigits(manualCode);
    if (!code) {
      setManualSaid({ ok: false, key: 'scan.manualEmpty' });
      return;
    }
    /* A seal number is SIX digits, and a typed one has to be all six. The
       office asked for it outright: a seal keyed short or long is refused
       here, before it reaches recordScan, rather than saved as a different
       seal -- 3320 and 003320 are the same number, but a thumb that dropped
       a digit has keyed a seal nobody issued. The camera and the gun are
       untouched: what they read is what is printed on the sticker. */
    if (code.length !== MANUAL_SEAL_DIGITS) {
      setManualSaid({ ok: false, key: 'scan.manualSix', vars: { n: code.length } });
      return;
    }
    const said = onScanRef.current(code, { typed: true }) || { ok: false };
    setManualSaid(said);
    if (said.ok) {
      setManualCount((n) => n + 1);
      setManualCode('');
    }
    try { manualInputRef.current && manualInputRef.current.focus(); } catch (e) { /* ignore */ }
  }

  async function handleBack() {
    await stopCamera();
    onBack();
  }

  return (
    <div className="max-w-[560px] mx-auto px-4 py-5">
      <div className="flex items-center gap-2.5 mb-3">
        <button
          onClick={handleBack}
          title={t('common.back')}
          aria-label={t('common.back')}
          className="grid place-items-center bg-[#111821] border border-[#1f2a38] rounded-lg w-10 h-10 shrink-0"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </button>
        <div className="min-w-0">
          <h2 className="text-lg font-bold leading-tight break-words">{consent.customer}</h2>
          <div className="font-mono text-[11px] text-slate-400">
            {issuedQty > 0
              ? `${t('scan.qty')} ${numText(consent.qty)} · Collected ${numText(issuedQty)} · Balance ${numText((consent.qty - issuedQty))}`
              : `${t('scan.qty')} ${numText(consent.qty)}`}
            {consent.al_number && !/^MANUAL-/i.test(consent.al_number) ? ` · ${consent.al_number}` : ''}
          </div>
          {ownSeals.length > 0 && (
            <div className="font-mono text-[11px] text-sky-300 mt-0.5 break-words">
              {t('scan.sealRangesLine', { ranges: sealRangesText(ownSeals), n: numText(ownSealQty) })}
              {' · '}{t('scan.sealInRange', { x: numText(inRangeCount), y: numText(ownSealQty) })}
            </div>
          )}
        </div>
        <div className={`ml-auto font-mono text-[11px] tracking-wider ${st === 'over' ? 'text-red-400' : st === 'done' ? 'text-amber-300' : scanning ? 'text-emerald-400' : 'text-slate-400'}`}>
          {statusText}
        </div>
      </div>

      {fullyCollected ? (
        <div className="bg-[#0f1620] border border-emerald-600/40 rounded-2xl p-6 mb-3 flex flex-col items-center text-center gap-1.5">
          <Icon name="checkCircle" className="w-8 h-8 text-emerald-500" />
          <div className="font-mono text-sm font-bold text-emerald-400 uppercase tracking-wider">{t('scan.fullyCollected')}</div>
          <div className="font-mono text-[11px] text-slate-400">{t('scan.fullyCollectedHint')}</div>
        </div>
      ) : (
        <div className="bg-[#0f1620] border border-[#1f2a38] rounded-2xl p-3 mb-3">
          {/* #reader must stay mounted (html5-qrcode targets it by id), so it is
              hidden — not removed — while the hardware-scanner panel shows. */}
          <div
            id="reader"
            onClick={scanning ? refocus : undefined}
            className={`rounded-xl overflow-hidden bg-black min-h-[160px] cursor-pointer ${hwMode && !scanning ? 'hidden' : ''}`}
          />
          {hwMode && !scanning && (
            <div className="rounded-xl bg-[#0a0f14] border border-emerald-600/40 min-h-[160px] flex flex-col items-center justify-center gap-2.5 px-4 text-center">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <div className="font-mono text-sm font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5"><Icon name="refresh" className="w-3.5 h-3.5" /> {t('scan.hwTitle')}</div>
              <div className="font-mono text-[11px] text-slate-400">{t('scan.hwReady')}</div>
            </div>
          )}
          {scanning && (
            <div className="text-center text-[10px] font-mono text-slate-500 mt-1.5">{t('scan.focusHint')}</div>
          )}
          <div className="flex gap-2 mt-2.5">
            {hwMode && !scanning ? (
              <button
                onClick={() => {
                  setHwMode(false);
                  try { localStorage.removeItem('mjm_hw_scanner'); } catch (e) { /* ignore */ }
                  setTimeout(() => startCamera().catch((e) => { setStatusKey('error'); alert(t('scan.cameraError', { msg: e?.message || e })); }), 50);
                }}
                className="flex-1 bg-[#111821] border border-[#1f2a38] text-slate-200 font-mono font-bold text-xs uppercase tracking-wider rounded-lg py-3.5 flex items-center justify-center gap-1.5"
              >
                <Icon name="camera" className="w-3.5 h-3.5" /> {t('scan.hwUseCamera')}
              </button>
            ) : (
              <>
                <button
                  onClick={() => (scanning ? stopCamera() : startCamera().catch((e) => { setStatusKey('error'); alert(t('scan.cameraError', { msg: e?.message || e })); }))}
                  className="flex-1 bg-emerald-500 text-[#0a0f14] font-mono font-bold text-xs uppercase tracking-wider rounded-lg py-3.5"
                >
                  {scanning ? t('scan.stopCamera') : t('scan.startCamera')}
                </button>
                {scanning && (
                  <button
                    onClick={refocus}
                    className="shrink-0 bg-[#111821] border border-[#1f2a38] text-emerald-400 font-mono font-bold text-xs uppercase tracking-wider rounded-lg px-4 py-3.5"
                  >
                    <Icon name="search" className="w-3 h-3 inline-block align-[-2px]" /> {t('scan.refocus')}
                  </button>
                )}
              </>
            )}
          </div>
          {!hwMode && (
            <div className="text-center text-[10px] font-mono text-slate-500 mt-2">{t('scan.hwHint')}</div>
          )}
        </div>
      )}

      <div className={`bg-[#0f1620] border rounded-2xl px-5 py-4 text-center mb-3 ${st === 'over' ? 'border-red-500' : 'border-[#1f2a38]'}`}>
        <div className="font-mono text-[10px] tracking-[0.3em] text-slate-400 uppercase mb-1.5">{t('scan.sealsScanned')}</div>
        <div className={`font-mono text-[56px] font-extrabold leading-none ${st === 'over' ? 'text-red-500' : st === 'done' ? 'text-amber-400' : 'text-emerald-400'}`}>
          {numText(sessionUnique)}
          <span className="text-[22px] text-slate-500 ml-1">/{numText(sessionQty)}</span>
        </div>
        <div className="h-1.5 bg-[#0a0f14] rounded-full overflow-hidden mt-2.5 border border-[#1f2a38]">
          <div className={`h-full ${st === 'over' ? 'bg-red-500' : st === 'done' ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: pct + '%' }} />
        </div>
        {st === 'over' && (
          <div className="mt-3 bg-red-500/10 border border-red-500 text-red-400 rounded-lg p-3 font-mono text-xs">
            {t('scan.overBanner', { u: numText(sessionUnique), q: numText(sessionQty), e: numText((sessionUnique - sessionQty)) })}
          </div>
        )}
        <div className="grid mt-2.5">
          <div className="bg-[#0a0f14] border border-[#1f2a38] rounded-lg px-3 py-2 flex justify-between items-center">
            <span className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">{t('scan.remaining')}</span>
            <span className={`font-mono text-lg font-bold ${sessionUnique > sessionQty ? 'text-red-400' : 'text-slate-100'}`}>{numText(remain)}</span>
          </div>
        </div>
        <div className={`mt-2 font-mono text-xs break-all ${st === 'over' ? 'text-red-400' : 'text-slate-400'}`}>{t(lastInfo.key, lastInfo.vars)}</div>
      </div>

      {/* ONE ORDER, SEVERAL SCAN POINTS: how many each phone has taken.
          Always drawn, so the person at each place can see their own
          figure; the reset clears only this phone's part. */}
      <div className="bg-[#0f1620] border border-[#1f2a38] rounded-2xl p-4 mb-3" data-scan-points>
        <div className="flex justify-between items-center mb-2">
          <div className="font-mono text-[11px] tracking-[0.3em] text-slate-400 uppercase">{t('scan.pointsTitle')}</div>
          <button
            type="button"
            data-reset-open
            disabled={!myCount}
            onClick={() => { setResetSaid(null); setResetOpen(true); }}
            className="font-mono text-[11px] uppercase tracking-wider text-red-300 border border-red-700/60 disabled:opacity-40 rounded-lg px-3 py-1 hover:bg-red-600 hover:text-white transition-colors"
          >
            {t('scan.resetMine')}
          </button>
        </div>
        <div className="space-y-1.5">
          {pointCounts.map((p) => (
            <div key={p.id || 'none'} data-point={p.mine ? 'mine' : (p.id || 'none')}
              className={`flex justify-between items-center rounded-lg px-3 py-2 border ${p.mine ? 'border-emerald-700/60 bg-emerald-500/5' : 'border-[#1f2a38] bg-[#0a0f14]'}`}>
              {p.mine && nameDraft !== null ? (
                <form className="flex gap-2 flex-1 mr-2" onSubmit={(e) => { e.preventDefault(); onRenamePoint && onRenamePoint(nameDraft); setNameDraft(null); }}>
                  <input autoFocus value={nameDraft} maxLength={40} onChange={(e) => setNameDraft(e.target.value)}
                    aria-label={t('scan.pointRename')}
                    className="flex-1 min-w-0 bg-[#0b1118] border border-[#243244] rounded-lg px-2 py-1 font-mono text-xs text-slate-100" />
                  <button type="submit" className="font-mono text-[10px] uppercase text-emerald-400">OK</button>
                </form>
              ) : (
                <button type="button" disabled={!p.mine}
                  onClick={() => p.mine && setNameDraft(point ? point.name : '')}
                  title={p.mine ? t('scan.pointRename') : undefined}
                  className={`font-mono text-xs text-left truncate ${p.mine ? 'text-emerald-300 underline decoration-dotted' : 'text-slate-300'}`}>
                  {p.mine ? t('scan.pointMine', { name: p.name }) : p.id === NO_POINT ? t('scan.pointEarlier') : (p.name || t('scan.pointOther'))}
                </button>
              )}
              <span className={`font-mono text-sm font-bold ${p.mine ? 'text-emerald-400' : 'text-slate-100'}`}>{numText(p.n)}</span>
            </div>
          ))}
        </div>
        <div data-unsynced className={`mt-2 flex items-center justify-between gap-2 font-mono text-[11px] ${unsynced ? 'text-amber-300' : 'text-slate-500'}`}>
          <span>
            {unsynced === null ? '' : unsynced ? t('scan.unsyncedCount', { n: numText(unsynced) }) : sending ? '' : t('scan.allSynced')}
            {!!sending && <span className="block text-sky-300">{t('scan.sendingCount', { n: numText(sending) })}</span>}
          </span>
          {!!sending && onSync && (
            <button type="button" data-sync-here disabled={syncing} onClick={onSync}
              className="shrink-0 bg-emerald-500 text-[#0a0f14] font-bold uppercase tracking-wider rounded-lg px-3 py-1 disabled:opacity-60">
              {syncing ? t('scan.syncing') : '⟳ ' + t('scan.sync')}
            </button>
          )}
        </div>
        {manyPoints && (
          <div className="mt-2 font-mono text-[10px] text-slate-500 text-right">{t('scan.sealsScanned')}: {numText(consent.unique)}</div>
        )}
      </div>

      {resetOpen && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-end sm:items-center justify-center p-4" onClick={() => !resetBusy && setResetOpen(false)}>
          <div className="bg-[#0f1620] border border-red-700/60 rounded-3xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()} data-reset-dialog>
            <div className="font-mono text-[11px] tracking-[0.3em] text-red-300 uppercase mb-1">{t('scan.resetTitle')}</div>
            <div className="text-xs text-slate-400 mb-4">{t('scan.resetHint')}</div>
            {resetSaid && <div className="mb-3 font-mono text-xs text-red-400">{resetSaid}</div>}
            <div className="flex flex-col gap-2">
              <button type="button" data-reset-mine disabled={resetBusy || !myCount} onClick={() => doReset(false)}
                className="w-full bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-mono text-xs font-bold uppercase tracking-wider rounded-xl py-3">
                {t('scan.resetMineBtn', { n: numText(myCount) })}
              </button>
              <button type="button" disabled={resetBusy} onClick={() => setResetOpen(false)}
                className="w-full border border-[#243244] text-slate-300 font-mono text-xs uppercase tracking-wider rounded-xl py-3">
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-[#0f1620] border border-[#1f2a38] rounded-2xl p-5 mb-3">
        <div className="flex justify-between items-center mb-3">
          <div className="font-mono text-[11px] tracking-[0.3em] text-slate-400 uppercase">{t('scan.scanLog')}</div>
          <div className="flex items-center gap-3">
            <div className="font-mono text-[11px] text-emerald-400">{t('scan.entries', { n: numText(consent.scans.length) })}</div>
            {/* Off on a card with nothing left to collect, the same as the
                camera -- there is no seal to key against a finished order. */}
            <button
              type="button"
              disabled={fullyCollected}
              onClick={() => {
                setManualCode('');
                setManualSaid(null);
                setManualCount(0);
                setManualOpen(true);
              }}
              className="font-mono text-[11px] uppercase tracking-wider text-emerald-400 border border-emerald-700/60 disabled:opacity-40 rounded-lg px-3 py-1 hover:bg-emerald-600 hover:text-white transition-colors"
            >
              + {t('scan.manualAdd')}
            </button>
          </div>
        </div>
        <div className="max-h-[240px] overflow-y-auto font-mono text-xs">
          {consent.scans.length === 0 ? (
            <div className="text-center py-6 text-slate-500">{t('scan.noScans')}</div>
          ) : (
            // consent.scans is stored newest-first (each new scan is
            // prepended — see recordScan/pushScan). Capped at the 100 most
            // recent, then sorted by the CODE's own value ascending —
            // reversing scan order only undoes the prepend, it doesn't put
            // the seal numbers themselves in order, which is what
            // "ascending" actually means for a list of barcodes. Numeric
            // compare (not localeCompare's default) so "9" sorts before
            // "10" rather than after it; slice(0,100) already returns a
            // new array, so sort() here never mutates consent.scans.
            consent.scans.slice(0, 100)
              .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true, sensitivity: 'base' }))
              .map((s, i) => (
              <div key={i} className={`py-2 border-b border-[#1f2a38] last:border-0 ${s.elsewhere ? 'bg-red-500/10 -mx-2 px-2 rounded-lg' : ''}`}>
                <div className="flex justify-between items-center gap-2 text-slate-400">
                  <span className={`flex-1 break-all ${s.over || s.elsewhere ? 'text-red-400' : 'text-slate-200'}`}>{s.code}</span>
                  {s.over && <span className="text-[9px] text-red-400 tracking-widest uppercase">{t('scan.statusOver')}</span>}
                  <span className="text-[10px] shrink-0">{s.time}</span>
                </div>
                {s.elsewhere && (
                  <div className="text-[10px] text-red-400 mt-1">{t('scan.sealAlreadyWith', { who: s.elsewhere })}</div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {manualOpen && (
        <div
          className="fixed inset-0 bg-black/80 z-50 flex items-end sm:items-center justify-center p-4"
          onClick={() => setManualOpen(false)}
        >
          <div
            className="bg-[#0f1620] border border-[#1f2a38] rounded-3xl w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="font-mono text-[11px] tracking-[0.3em] text-slate-400 uppercase mb-1">
              {t('scan.manualTitle')}
            </div>
            <div className="text-xs text-slate-500 mb-4">{t('scan.manualHint')}</div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitManual();
              }}
            >
              {/* The wedge listener lets a real INPUT keep its own
                  keystrokes (see its onKey), so typing here is never
                  swallowed and Enter reaches this form. A Bluetooth gun
                  fired while this is open simply fills the box, which is
                  the sensible thing for it to do. */}
              <input
                ref={manualInputRef}
                value={manualCode}
                onChange={(e) => setManualCode(String(e.target.value).replace(/\D+/g, '').slice(0, MANUAL_SEAL_DIGITS))}
                inputMode="numeric"
                maxLength={MANUAL_SEAL_DIGITS}
                autoComplete="off"
                autoFocus
                placeholder={t('scan.manualPlaceholder')}
                className="w-full bg-[#0b1118] border border-[#243244] rounded-xl px-4 py-3 font-mono text-lg tracking-widest text-slate-100 placeholder:text-slate-600 focus:border-emerald-600 focus:outline-none"
              />

              {manualSaid && (
                <div className={`mt-3 font-mono text-xs break-all ${manualSaid.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                  {t(manualSaid.key, manualSaid.vars)}
                </div>
              )}

              <div className="flex gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="flex-1 border border-[#243244] text-slate-300 font-mono text-xs uppercase tracking-wider rounded-xl py-3"
                >
                  {manualCount > 0 ? t('scan.manualDone', { n: manualCount }) : t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={sealDigits(manualCode) == null || sealDigits(manualCode).length !== MANUAL_SEAL_DIGITS}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-mono text-xs font-bold uppercase tracking-wider rounded-xl py-3"
                >
                  {t('scan.manualAdd')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <button
        disabled={issuing || fullyCollected || myToIssue === 0 || (gdaQty > 0 && consent.qty - issuedQty <= 0)}
        title={myToIssue === 0 ? t('scan.scanBeforeDO') : undefined}
        onClick={async () => {
          await stopCamera();
          onIssueDO();
        }}
        className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-mono font-bold text-base uppercase tracking-wider rounded-xl py-4 mb-3 flex items-center justify-center gap-2"
      >
        <Icon name="clipboard" className="w-5 h-5" /> {issuing ? t('do.saving') : t('scan.issueDO')}
        {!issuing && myToIssue > 0 && <span>{t('scan.issueMine', { n: numText(myToIssue) })}</span>}
      </button>

      {gdas.length > 0 && (
        <button
          data-gda-issue
          disabled={issuing}
          onClick={async () => {
            await stopCamera();
            onIssueGDA();
          }}
          className="w-full bg-teal-700 hover:bg-teal-600 disabled:opacity-60 text-white font-mono font-bold text-sm uppercase tracking-wider rounded-xl py-3.5 mb-3 flex items-center justify-center gap-2"
        >
          <Icon name="pen" className="w-5 h-5" /> {t('gda.issue')} · {gdas[0].gda_number} ({numText(gdas[0].total_qty)})
        </button>
      )}

      {activeDOs.length > 0 && (
        <div className="bg-[#0f1620] border border-[#1f2a38] rounded-2xl p-4 mb-3">
          <div className="font-mono text-[11px] tracking-[0.3em] text-slate-400 uppercase mb-2">
            {t('scan.issuedDOs')}
          </div>
          <div className="space-y-1.5">
            {activeDOs.map((d) => (
              <div
                key={d.id}
                onClick={() => handleViewDO(d)}
                className="flex justify-between items-center gap-2 py-1.5 border-b border-[#1f2a38] last:border-0 cursor-pointer hover:bg-[#1a2332] rounded-lg px-1 -mx-1 transition-colors"
              >
                <span className="font-mono text-xs text-slate-200 flex-1 min-w-0 truncate">{d.do_number}</span>
                <span className="font-mono text-[10px] text-slate-400 shrink-0">{d.delivery_date || '—'}</span>
                <span className="font-mono text-[10px] text-emerald-400 shrink-0">{t('scan.qty')} {d.total_qty}</span>
                <span className="font-mono text-[9px] text-slate-500 shrink-0">›</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {viewDO && (
        <div
          className="fixed inset-0 bg-black/80 z-50 flex items-end sm:items-center justify-center p-4"
          onClick={closeViewDO}
        >
          <div
            className="bg-[#0f1620] border border-[#1f2a38] rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 bg-[#0f1620] border-b border-[#1f2a38] rounded-t-3xl px-5 pt-5 pb-4 flex justify-between items-start">
              <div>
                <div className="font-mono text-[9px] tracking-[0.3em] text-slate-400 uppercase mb-1">Issued DO</div>
                <div className="font-mono text-base font-extrabold text-white">{viewDO.do_number}</div>
                <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                  {viewDO.delivery_date || '—'}
                  <span className="text-emerald-400 font-bold ml-3">Total: {viewDO.total_qty}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    const plotMap = {};
                    doPlots.forEach((p) => { plotMap[p.plot_name] = p.nursery_name; });
                    wt.openWorkerTick(viewDO, plotMap);
                  }}
                  title={t('do.workersButtonTitle')}
                  className={`relative w-8 h-8 rounded-xl flex items-center justify-center font-bold ${
                    viewDO.worked_by_locked_at ? 'bg-[#1f2a38] text-slate-300 hover:text-white' : 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                  }`}
                >
                  <Icon name="worker" className="w-4 h-4" />
                  {!viewDO.worked_by_locked_at && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400" />
                  )}
                </button>
                <button
                  onClick={closeViewDO}
                  className="w-8 h-8 rounded-xl bg-[#1f2a38] text-slate-300 hover:text-white font-bold flex items-center justify-center shrink-0"
                >
                  <Icon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* DO items */}
              <div className="space-y-2">
                {[1, 2, 3, 4, 5]
                  .filter((n) => viewDO[`plot_${n}`] || viewDO[`breed_${n}`] || viewDO[`qty_${n}`])
                  .map((n) => (
                    <div key={n} className="bg-[#0a0f14] border border-[#1f2a38] rounded-xl px-3 py-2.5">
                      <div className="flex justify-between items-center">
                        <div className="font-mono text-xs">
                          {viewDO[`plot_${n}`] && <span className="text-slate-200">{viewDO[`plot_${n}`]}</span>}
                          {viewDO[`breed_${n}`] && <span className="text-slate-400 ml-2">· {viewDO[`breed_${n}`]}</span>}
                        </div>
                        <span className="font-mono text-sm font-bold text-emerald-400 ml-3">×{viewDO[`qty_${n}`]}</span>
                      </div>
                    </div>
                  ))}
              </div>
              {viewDO.remark && (
                <div className="font-mono text-[10px] text-slate-400">{viewDO.remark}</div>
              )}

              {/* Signed DO photo */}
              {viewDO.image_url && (
                <div>
                  <div className="font-mono text-[9px] tracking-[0.3em] text-slate-400 uppercase mb-2 flex items-center gap-1"><Icon name="document" className="w-3 h-3" /> Signed DO</div>
                  <a
                    href={viewDO.image_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-2xl overflow-hidden border border-[#1f2a38] hover:border-emerald-500 transition-colors"
                  >
                    <img
                      src={viewDO.image_url}
                      alt="Signed DO"
                      className="w-full object-contain"
                      style={{ maxHeight: '200px' }}
                    />
                    <div className="text-center font-mono text-[9px] text-slate-500 py-1.5">Tap to open full size</div>
                  </a>
                </div>
              )}

              {/* Signed consent */}
              <div>
                <div className="font-mono text-[9px] tracking-[0.3em] text-slate-400 uppercase mb-2 flex items-center gap-1"><Icon name="pen" className="w-3 h-3" /> Signed Consent</div>
                {loadingConsents || viewConsents === null ? (
                  <div className="font-mono text-[10px] text-slate-500 text-center py-3">Loading…</div>
                ) : viewConsents.length === 0 ? (
                  <div className="font-mono text-[10px] text-slate-500 text-center py-3">No consent record found</div>
                ) : (
                  viewConsents.map((c, i) => (
                    <div key={c.id || i} className="bg-[#0a0f14] border border-[#1f2a38] rounded-2xl p-3 mb-2">
                      <div className="flex justify-between items-start mb-2">
                        <div className="font-mono text-[9px] text-slate-400">
                          {c.created_at
                            ? new Date(c.created_at).toLocaleString('en-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                            : '—'}
                        </div>
                        <span className="font-mono text-[10px] font-bold text-emerald-400">{numText((c.consent_qty || 0))} seedlings</span>
                      </div>
                      {/* Sticker photo */}
                      {c.photo_url && (
                        <div className="mb-2">
                          <div className="font-mono text-[8px] text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-1"><Icon name="camera" className="w-2.5 h-2.5" /> Sticker Photo</div>
                          <a
                            href={c.photo_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block rounded-xl overflow-hidden border border-[#1f2a38] hover:border-blue-500 transition-colors"
                          >
                            <img
                              src={c.photo_url}
                              alt="Sticker photo"
                              className="w-full object-contain"
                              style={{ maxHeight: '140px' }}
                            />
                          </a>
                        </div>
                      )}
                      {/* Signature */}
                      {c.signature_data && (
                        <div>
                          <div className="font-mono text-[8px] text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-1"><Icon name="pen" className="w-2.5 h-2.5" /> Customer Signature</div>
                          <div className="bg-white rounded-xl p-2">
                            <img
                              src={c.signature_data}
                              alt="Customer Signature"
                              style={{ height: '52px', maxWidth: '100%', objectFit: 'contain' }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* A card's allocation rows written the way the DO prints seal runs. */
function sealRangesText(rows) {
  return formatSealRanges((rows || [])
    .slice()
    .sort((a, b) => Number(a.start_no) - Number(b.start_no))
    .map((r) => ({ start: r.start_code, end: r.end_code, qty: rangeQty(r.start_no, r.end_no) })));
}

/* ALs with a DO still waiting on this phone to be sent. Until it is, the
   server figure for that AL is short by it, so it must not pull a card's
   collected quantity DOWN (applyIssuedShares). */
function queuedDOALs() {
  try {
    return new Set((readDOQueue() || []).map((j) => j && j.payload && j.payload.al_number).filter(Boolean));
  } catch (_) {
    return new Set();
  }
}

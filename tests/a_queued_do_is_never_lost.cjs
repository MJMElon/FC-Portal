/* A QUEUED DO IS NEVER LOST IN SILENCE.
 *
 * DO-2MAYA301 (14 Dec, B5, 70) and the 16 Dec DO-GWVRZ106 (U3, 200) were
 * shared to the customer on WhatsApp and never reached the system: not the
 * DO, not its photo, not its signature, and no retry ever asked for them.
 * The phone had queued them (no line at the moment of Save) into
 * localStorage, five megabytes the whole app shares, WITH the photo and the
 * signature -- and writeDOQueue swallowed the refusal. The screen said
 * "saved offline" over a DO that existed nowhere.
 *
 * So: the write is checked; a full store sends the pictures to IndexedDB
 * and keeps the DO; where even the DO will not fit, the save THROWS and the
 * form stays open. The REAL functions are lifted out of the shipped file.
 *
 * Run: node tests/a_queued_do_is_never_lost.cjs
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failed = 0;
const fail = (m) => { console.log('FAIL  ' + m); failed++; };
const ok   = (m) => console.log('ok    ' + m);
const yes  = (v, m) => (v ? ok(m) : fail(m));
const is = (got, want, m) => {
  if (JSON.stringify(got) === JSON.stringify(want)) ok(m);
  else fail(m + '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want));
};

const SRC = fs.readFileSync(path.join(__dirname, '..', process.env.DATA_JS || 'src/modules/do/data.js'), 'utf8');
const grab = (decl, name) => {
  const at = SRC.indexOf(decl + name);
  if (at < 0) throw new Error(name + ' not found');
  const from = SRC.indexOf(')', at);
  let depth = 0;
  for (let j = SRC.indexOf('{', from); j < SRC.length; j++) {
    if (SRC[j] === '{') depth++;
    else if (SRC[j] === '}' && --depth === 0) return SRC.slice(at, j + 1).replace(/^export /, '');
  }
  throw new Error(name + ' not closed');
};
const tryGrab = (decl, name) => { try { return grab(decl, name); } catch (e) { return ''; } };
const tryLine = (re) => (SRC.match(re) || [''])[0];

/* localStorage with a QUOTA, the way a phone browser has one. */
function makeStorage(limit) {
  const store = {};
  const size = () => Object.values(store).reduce((n, v) => n + v.length, 0);
  return {
    store,
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      const was = store[k];
      store[k] = String(v);
      if (size() > limit) {
        if (was === undefined) delete store[k]; else store[k] = was;
        const e = new Error("Failed to execute 'setItem' on 'Storage': exceeded the quota.");
        e.name = 'QuotaExceededError';
        throw e;
      }
    },
  };
}

/* A small IndexedDB: open, one store, put / get / delete, async callbacks. */
function makeIDB(broken) {
  const dbs = {};
  return {
    dbs,
    open(name) {
      const req = {};
      setTimeout(() => {
        if (broken) { req.error = new Error('IndexedDB refused'); if (req.onerror) req.onerror(); return; }
        const isNew = !dbs[name];
        const db = dbs[name] || (dbs[name] = { stores: {} });
        req.result = {
          objectStoreNames: { contains: (n) => n in db.stores },
          createObjectStore: (n) => { db.stores[n] = new Map(); },
          transaction: (n) => {
            const t = {};
            const st = db.stores[n];
            t.objectStore = () => ({
              put: (v, k) => { st.set(k, v); return {}; },
              get: (k) => ({ result: st.get(k) }),
              delete: (k) => { st.delete(k); return {}; },
            });
            setTimeout(() => t.oncomplete && t.oncomplete(), 0);
            return t;
          },
        };
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      }, 0);
      return req;
    },
  };
}

function build({ limit, idbBroken, online }) {
  const state = { dos: [], uploads: [], nextId: 0 };
  const ls = makeStorage(limit);
  const idb = makeIDB(idbBroken);
  const supabase = {
    from(table) {
      const q = { table, op: 'select', filters: [] };
      const api = {
        select() { return api; }, order() { return api; }, limit() { return api; },
        insert(rows) { q.op = 'insert'; q.rows = rows; return api; },
        update(p) { q.op = 'update'; q.patch = p; return api; },
        eq(f, v) { q.filters.push([f, v]); return api; },
        ilike(f, v) { q.filters.push([f, v, 'ilike']); return api; },
        single() { q.single = true; return api; }, maybeSingle() { q.single = true; return api; },
        then(res, rej) {
          if (q.op === 'insert') {
            const rows = q.rows.map((r) => ({ id: ++state.nextId, ...r }));
            state.dos.push(...rows);
            return Promise.resolve({ data: q.single ? rows[0] : rows, error: null }).then(res, rej);
          }
          if (q.op === 'update') return Promise.resolve({ data: null, error: null }).then(res, rej);
          let rows = (table === 'shared_do_records' ? state.dos : []).filter((r) => q.filters.every(([f, v, k]) => k ? true : r[f] === v));
          return Promise.resolve({ data: q.single ? (rows[0] || null) : rows, error: null }).then(res, rej);
        },
      };
      return api;
    },
  };
  const ctx = {
    console, Date, JSON, Math, Object, Array, String, Number, Boolean, Promise, parseInt, Error, setTimeout,
    crypto: require('crypto').webcrypto,
    navigator: { onLine: online },
    localStorage: ls, indexedDB: idb, supabase,
    uploadDOPhoto: async (b64, al, n) => { state.uploads.push(['photo', n, b64.slice(0, 12)]); return 'url/photo/' + n; },
    uploadDOSignature: async (b64, al, n) => { state.uploads.push(['sig', n, b64.slice(0, 12)]); return 'url/sig/' + n; },
    attachDOToOrder: async () => true,
  };
  vm.createContext(ctx);
  vm.runInContext([
    SRC.match(/^const DO_QUEUE_KEY = .*$/m)[0],
    tryLine(/^let _doNoClientUid = .*$/m),
    tryLine(/^export const DO_QUEUE_FULL = .*$/m).replace(/^export /, ''),
    tryGrab('export function ', 'newDOPressId'),
    tryGrab('function ', '_namesClientUid'),
    tryGrab('async function ', '_doByPress'),
    tryGrab('export async function ', 'insertDORow'),
    grab('export async function ', 'generateDONumber'),
    grab('export async function ', 'saveDORecord'),
    grab('export async function ', 'persistDO'),
    grab('export function ', 'readDOQueue'),
    grab('function ', 'writeDOQueue'),
    grab('export function ', 'queueDO'),
    tryLine(/^const DO_IMG_DB = .*$/m),
    tryGrab('function ', '_imgTx'),
    tryLine(/^let _lastAside = .*$/m),
    tryGrab('function ', '_setAside'),
    tryGrab('async function ', '_takeAside'),
    tryGrab('function ', '_dropAside'),
    tryLine(/^const _qidOf = .*$/m),
    tryGrab('function ', '_dropFromQueue'),
    tryGrab('function ', '_noteQueueFailure'),
    tryGrab('async function ', '_doBySignature'),
    tryLine(/^let _flushing = .*$/m),
    tryGrab('async function ', '_flushDOQueueOnce'),
    grab('export function ', 'flushDOQueue'),
    ';globalThis.__api = { persistDO, flushDOQueue, readDOQueue, queueDO };',
  ].join('\n'), ctx);
  return { api: vm.runInContext('__api', ctx), state, ls, idb, ctx };
}

const AL = { id: 1, al_number: 'GWVRZ1', balance_quantity: 986, customer_name: 'LEE YOK JIN CONTRACTOR SDN BHD' };
const PHOTO = 'data:image/jpeg;base64,' + 'P'.repeat(300000);   // a DO photo, ~300 KB
const SIG = 'data:image/png;base64,' + 'S'.repeat(40000);
const payload = (uid) => ({
  do_number: 'DO-GWVRZ106', al_number: 'GWVRZ1', delivery_date: '2026-12-16', total_qty: 200,
  remark: 'LEE YOK JIN CONTRACTOR SDN BHD', status: 'Delivered', client_uid: uid,
  plot_1: 'U3', batch_1: '255', breed_1: 'IOI DxP HYBRID', qty_1: 200,
});
const filler = (ls, n) => { ls.store['palms_status_v8'] = 'x'.repeat(n); };

(async () => {
  console.log('1. Room for everything: queued as it always was');
  {
    const { api, ls } = build({ limit: 5_000_000, online: false });
    const r = await api.persistDO({ payload: payload('p1'), photoBase64: PHOTO, sigDataUrl: SIG, al: AL });
    yes(r.queued, 'the save is queued');
    const q = api.readDOQueue();
    is(q.length, 1, 'one DO waiting');
    yes(q[0] && q[0].photoBase64 === PHOTO && !q[0].imagesAside, 'with its photo kept beside it');
  }

  console.log('2. The office own case: storage nearly full of PALMS. The DO is KEPT, its pictures go to IndexedDB');
  {
    const { api, ls, idb, state, ctx } = build({ limit: 5_000_000, online: false });
    filler(ls, 4_800_000);
    let threw = null, r = null;
    try { r = await api.persistDO({ payload: payload('p2'), photoBase64: PHOTO, sigDataUrl: SIG, al: AL }); } catch (e) { threw = e; }
    yes(!threw, 'the save does not fail' + (threw ? ' → threw ' + threw.message : ''));
    const q = api.readDOQueue();
    is(q.length, 1, 'THE DO IS ON THE QUEUE (the previous build: gone, with "saved offline" on screen)');
    yes(q[0] && q[0].imagesAside === true && !q[0].photoBase64, 'without its pictures inline, which is what made it fit');
    const imgs = idb.dbs.mjm_do_images && idb.dbs.mjm_do_images.stores.img;
    yes(imgs && imgs.get(q[0] && q[0].qid) && imgs.get(q[0].qid).photoBase64 === PHOTO, 'the photo and signature are in IndexedDB under that DO');

    // the line comes back: the DO is sent WITH the pictures
    ctx.navigator.onLine = true;
    await api.flushDOQueue();
    is(state.dos.length, 1, 'the flush sends it');
    is(state.dos[0] && [state.dos[0].image_url, state.dos[0].signature_url], ['url/photo/DO-GWVRZ106', 'url/sig/DO-GWVRZ106'], 'with the photo and the signature taken from IndexedDB');
    is(api.readDOQueue().length, 0, 'and it leaves the queue');
    await new Promise((r) => setTimeout(r, 20));   // dropped in the background
    yes(imgs && !imgs.has(q[0] && q[0].qid), 'and its pictures leave IndexedDB');
  }

  console.log('3. IndexedDB refused as well: the DO is still sent, without the pictures');
  {
    const { api, ls, state, ctx } = build({ limit: 5_000_000, online: false, idbBroken: true });
    filler(ls, 4_800_000);
    await api.persistDO({ payload: payload('p3'), photoBase64: PHOTO, sigDataUrl: SIG, al: AL });
    const q = api.readDOQueue();
    is(q.length, 1, 'the DO is on the queue');
    yes(q[0] && q[0].imagesLost === true, 'marked as having lost its pictures');
    ctx.navigator.onLine = true;
    await api.flushDOQueue();
    is(state.dos.length, 1, 'and it still reaches the system');
  }

  console.log('4. Not even the DO fits: the save THROWS, so the form stays open');
  {
    const { api, ls } = build({ limit: 5_000_000, online: false });
    filler(ls, 4_999_990);
    let threw = null;
    try { await api.persistDO({ payload: payload('p4'), photoBase64: PHOTO, sigDataUrl: SIG, al: AL }); } catch (e) { threw = e; }
    yes(threw && threw.code === 'DO_QUEUE_FULL', 'refused by name, never "saved offline"' + (threw ? '' : ' → it said queued over a DO stored nowhere'));
    yes(threw && /NOT saved/.test(threw.message), 'and the message says the DO is NOT saved');
    is(api.readDOQueue().length, 0, 'nothing half-written');
  }

  console.log('5. Online: unchanged, straight in');
  {
    const { api, state } = build({ limit: 5_000_000, online: true });
    const r = await api.persistDO({ payload: payload('p5'), photoBase64: PHOTO, sigDataUrl: SIG, al: AL });
    yes(!r.queued && state.dos.length === 1, 'saved, nothing queued');
  }

  console.log('6. The WhatsApp text of a DO still waiting says its number may change');
  {
    const scan = fs.readFileSync(path.join(__dirname, '..', 'src/modules/scan/ScanModule.jsx'), 'utf8');
    yes(/queued: !!queued/.test(scan), 'the print job knows it was queued');
    yes(/if \(pp\.queued\) lines\.push\(/.test(scan), 'and the shared text says so');
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('HARNESS DIED: ' + (e && e.stack || e)); process.exit(1); });

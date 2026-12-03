/**
 * Where a walk in progress is kept on the phone, so a locked or reloaded page
 * cannot lose it.
 *
 * IndexedDB, not localStorage. A walk of two hours is a few thousand points, and
 * localStorage rewrote the whole of it on every fix, synchronously, on the page.
 * Here a fix APPENDS one point, and the small details of the walk (when it
 * started, how long it has been paused) are rewritten on their own. Night
 * Watchman saves each point the same way.
 *
 * Two stores in one database:
 *   meta    one record per walk: everything except the points
 *   points  one record per point, keyed by the walk and its position
 *
 * MIGRATION. A walk parked in localStorage by the previous version is read
 * once, written here, and only then removed from localStorage. A phone that
 * cannot use IndexedDB at all (some private windows) keeps the localStorage
 * copy as its store, so a walk is never refused for want of a database.
 *
 * Every write goes through one queue, in order, so a late write cannot put an
 * older walk back over a newer one.
 */
const DB_NAME = 'mjm-walks';
const DB_VERSION = 1;
const META = 'meta';
const POINTS = 'points';
const SEP = '\u0001';
const pad = (n) => String(n).padStart(10, '0');

let dbPromise = null;
let idbBroken = false;
/* How many points of each walk are already in IndexedDB, so a save writes only
   the ones after them. Reset when a walk gets shorter (a new walk under the
   same key). */
const saved = Object.create(null);
let queue = Promise.resolve();

function open() {
  if (idbBroken) return Promise.reject(new Error('no IndexedDB'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(POINTS)) db.createObjectStore(POINTS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  }).catch((e) => {
    idbBroken = true;
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

function tx(db, stores, mode, work) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out;
    try { out = work(t); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  });
}

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/* localStorage, the fallback and the place a walk came from before this. */
function lsGet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function lsSet(key, value) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch (e) { /* a walk that cannot be kept is still a walk */ }
}

/** Keep a walk: its details, and any points not yet kept. `rec` may be null to drop it. */
export function saveTrack(key, rec) {
  const job = queue.then(() => writeTrack(key, rec)).catch(() => {});
  queue = job;
  return job;
}

async function writeTrack(key, rec) {
  let db;
  try { db = await open(); } catch (e) {
    lsSet(key, rec);                      // no database here: keep it the old way
    return;
  }
  if (!rec) {
    delete saved[key];
    await tx(db, [META, POINTS], 'readwrite', (t) => {
      t.objectStore(META).delete(key);
      const range = IDBKeyRange.bound(key + SEP, key + SEP + '￿');
      t.objectStore(POINTS).delete(range);
    });
    return;
  }
  const points = Array.isArray(rec.points) ? rec.points : [];
  const { points: _drop, ...meta } = rec;
  let from = saved[key] || 0;
  if (points.length < from) {
    // A shorter walk under the same key is a new walk: start its points again.
    from = 0;
    await tx(db, [POINTS], 'readwrite', (t) => {
      t.objectStore(POINTS).delete(IDBKeyRange.bound(key + SEP, key + SEP + '￿'));
    });
  }
  await tx(db, [META, POINTS], 'readwrite', (t) => {
    t.objectStore(META).put(meta, key);
    const store = t.objectStore(POINTS);
    for (let i = from; i < points.length; i += 1) {
      store.put(points[i], key + SEP + pad(i));
    }
  });
  saved[key] = points.length;
}

/**
 * Read a walk back, or null. Points come back in the order they were kept.
 * A walk left in localStorage by the previous version is moved across here.
 */
export async function loadTrack(key) {
  let db;
  try { db = await open(); } catch (e) {
    return lsGet(key);
  }
  const meta = await req(db.transaction(META).objectStore(META).get(key));
  if (!meta) {
    const old = lsGet(key);
    if (!old) return null;
    await saveTrack(key, old);
    await queue;
    lsSet(key, null);                     // only after the copy is safely in IndexedDB
    return old;
  }
  const range = IDBKeyRange.bound(key + SEP, key + SEP + '￿');
  const points = await req(db.transaction(POINTS).objectStore(POINTS).getAll(range));
  saved[key] = points.length;
  return { ...meta, points };
}

/** Forget a walk completely. */
export function dropTrack(key) {
  return saveTrack(key, null).then(() => lsSet(key, null));
}

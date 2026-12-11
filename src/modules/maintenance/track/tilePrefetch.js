import { hasTile, putTile, tileKey } from '../../../lib/tileStore.js';
import { FALLBACK_SAT, GOOGLE_SAT, GOOGLE_SUBDOMAINS, MAX_ZOOM } from './tiles.js';

/**
 * The satellite picture of the nurseries, kept on the phone BEFORE it is needed.
 *
 * "Worker Portal 没有line就不能跑地图". With no signal the map opened, Start
 * recorded and the line was drawn, but the picture under it was BLANK: a tile
 * was only kept once somebody had looked at that ground with signal, and a
 * worker who opens the map for the first time standing in the plot has never
 * looked at anything. The walk was there; the nursery it was walked in was not.
 *
 * So while there IS signal, every tile of every site outline this phone may
 * see (lib/siteBoundary.js — a worker gets the nurseries inside his own
 * boundary, a Field Conductor all of them) is fetched and kept, zoom
 * MIN_PREFETCH_ZOOM to MAX_ZOOM, the outline's box plus a margin. A tile
 * already kept is not fetched again. It is about six hundred tiles for the
 * three main nurseries, well inside the 120 MB the tile store allows.
 *
 * Five things in it:
 *   - It runs only with signal, in the background, and NEVER throws: a picture
 *     that could not be fetched is a picture missing, not a broken screen.
 *   - It is asked at most once every PREFETCH_EVERY_MS per phone, so opening
 *     the list twenty times a morning is one pass, not twenty.
 *   - The same layer name and the same two sources as the map (tiles.js), so
 *     what it keeps is exactly what the map looks for.
 *   - It is loaded by a dynamic import, so the to-do list does not carry
 *     Leaflet: tiles.js pulls it in, and the map chunk is lazy for that reason.
 *   - `hasTile` does not touch a tile, so the whole estate does not jump to
 *     the top of the least-recently-used list.
 */
export const MIN_PREFETCH_ZOOM = 15;
export const PREFETCH_MARGIN_DEG = 0.0006;      // ~65 m round the outline
export const PREFETCH_EVERY_MS = 12 * 3600 * 1000;
const STAMP_KEY = 'mjm.tiles.prefetch.v1';
const LAYER = 'gsat';

function lngToX(lng, z) { return Math.floor(((lng + 180) / 360) * 2 ** z); }
function latToY(lat, z) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** The bbox of one outline, [minLng, minLat, maxLng, maxLat], from its own
    `bbox` or worked out of the GeoJSON. null if neither has a number in it. */
export function boundaryBox(b) {
  if (b && Array.isArray(b.bbox) && b.bbox.length === 4 && b.bbox.every((n) => Number.isFinite(Number(n)))) {
    return b.bbox.map(Number);
  }
  let box = null;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') {
      const [x, y] = c;
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
                : [x, y, x, y];
      return;
    }
    c.forEach(walk);
  };
  const g = b && b.geojson;
  const feats = g && g.type === 'FeatureCollection' ? g.features || []
              : g && g.type === 'Feature' ? [g] : g ? [{ geometry: g }] : [];
  feats.forEach((f) => walk(f && f.geometry && f.geometry.coordinates));
  return box;
}

/** Every tile [z, x, y] that covers these outlines, de-duplicated. */
export function tilesFor(boundaries, { minZoom = MIN_PREFETCH_ZOOM, maxZoom = MAX_ZOOM,
                                       margin = PREFETCH_MARGIN_DEG } = {}) {
  const seen = new Set();
  const out = [];
  (boundaries || []).forEach((b) => {
    const box = boundaryBox(b);
    if (!box) return;
    const [w, s, e, n] = [box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin];
    for (let z = minZoom; z <= maxZoom; z++) {
      const x0 = lngToX(w, z), x1 = lngToX(e, z);
      const y0 = latToY(n, z), y1 = latToY(s, z);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const k = `${z}/${x}/${y}`;
          if (!seen.has(k)) { seen.add(k); out.push([z, x, y]); }
        }
      }
    }
  });
  return out;
}

const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

async function fetchOne(z, x, y, env) {
  const f = env.fetch || ((u, o) => fetch(u, o));
  if (!env.fellBack) {
    const s = GOOGLE_SUBDOMAINS[(x + y) % GOOGLE_SUBDOMAINS.length];
    try {
      const r = await f(fill(GOOGLE_SAT, { s, z, x, y }), { mode: 'cors' });
      if (r && r.ok) return await r.blob();
      throw new Error('tile ' + (r && r.status));
    } catch (e) {
      if (env.isOffline && env.isOffline()) throw e;
      env.fellBack = true;
    }
  }
  const r = await f(fill(FALLBACK_SAT, { s: 'a', z, x, y }), { mode: 'cors' });
  if (!r || !r.ok) throw new Error('tile ' + (r && r.status));
  return await r.blob();
}

/**
 * Fetch and keep what is missing. Answers { wanted, kept, fetched, failed }.
 * `env` is for the test: fetch, has, put, isOffline, concurrency.
 */
export async function prefetchTiles(boundaries, env = {}) {
  const has = env.has || hasTile;
  const put = env.put || putTile;
  const isOffline = env.isOffline
    || (() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const tiles = tilesFor(boundaries, env);
  const res = { wanted: tiles.length, kept: 0, fetched: 0, failed: 0 };
  const state = { ...env, isOffline, fellBack: false };
  let i = 0;
  const worker = async () => {
    while (i < tiles.length) {
      if (isOffline()) return;                     // the line went: stop, keep what we have
      const [z, x, y] = tiles[i++];
      const key = tileKey(LAYER, z, x, y);
      try {
        if (await has(key)) { res.kept++; continue; }
        const blob = await fetchOne(z, x, y, state);
        await put(key, blob);
        res.fetched++;
      } catch (e) {
        res.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: env.concurrency || 4 }, worker));
  return res;
}

let running = null;

/**
 * The one call the screens make: with signal, at most once every
 * PREFETCH_EVERY_MS, in the background. Never throws, never blocks a screen.
 */
export function prefetchSiteTiles(loadBoundaries, env = {}) {
  try {
    if (running) return running;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);
    const now = (env.now || Date.now)();
    let last = 0;
    try { last = Number(localStorage.getItem(STAMP_KEY)) || 0; } catch (e) { /* */ }
    if (now - last < PREFETCH_EVERY_MS) return Promise.resolve(null);
    running = Promise.resolve()
      .then(() => loadBoundaries())
      .then((b) => prefetchTiles(b, env))
      .then((res) => {
        // A pass that fetched nothing because the line dropped is not a pass.
        if (res && res.wanted && res.failed < res.wanted / 2) {
          try { localStorage.setItem(STAMP_KEY, String(now)); } catch (e) { /* */ }
        }
        return res;
      })
      .catch(() => null)
      .finally(() => { running = null; });
    return running;
  } catch (e) {
    return Promise.resolve(null);
  }
}

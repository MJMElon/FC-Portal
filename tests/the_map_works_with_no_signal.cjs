/* "Worker Portal 没有line就不能跑地图". With no signal the map opened and
   Start recorded, but the picture under the line was grey: a satellite tile
   was only kept once somebody had looked at that ground WITH signal, and the
   map opened at zoom 5 over half of Malaysia until Find Me was pressed.

   1. track/tilePrefetch.js, driven with the tile store and fetch stubbed:
      every tile of the outline is asked for, kept ones are not fetched
      again, a refused Google falls back to Esri, a dropped line stops it,
      and the twelve-hour stamp.
   2. The wiring, read off the shipped files: the Worker Portal list and the
      FC map both call it, the list by a dynamic import (no Leaflet in the
      list), and the map goes to the phone's position on its first fix. */
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const esbuild = require(path.join(ROOT, 'node_modules', 'esbuild'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ', name); }
  else { fail++; console.log('  FAIL', name, extra !== undefined ? '-> ' + JSON.stringify(extra) : ''); }
}
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const FILE = path.join(ROOT, 'src/modules/maintenance/track/tilePrefetch.js');
const BNN = { nursery: 'BNN', bbox: [113.77761, 3.7369647, 113.7809224, 3.7397372] };

(async () => {
  console.log('1. the prefetch');
  if (!fs.existsSync(FILE)) {
    ok('track/tilePrefetch.js exists', false);
  } else {
    const built = await esbuild.build({
      entryPoints: [FILE], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
      plugins: [{ name: 'stubs', setup(b) {
        b.onResolve({ filter: /tileStore\.js$|\/tiles\.js$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ loader: 'js', contents: /tileStore/.test(a.path)
          ? 'export const tileKey=(l,z,x,y)=>`${l}/${z}/${x}/${y}`; export async function hasTile(){return false} export async function putTile(){}'
          : "export const GOOGLE_SAT='https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'; export const GOOGLE_SUBDOMAINS=['0','1','2','3']; export const FALLBACK_SAT='https://esri/tile/{z}/{y}/{x}'; export const MAX_ZOOM=19;" }));
      } }],
    });
    const m = {}; new Function('module', 'exports', 'require', built.outputFiles[0].text)(m, m.exports = {}, require);
    const P = m.exports;

    const tiles = P.tilesFor([BNN]);
    const zs = new Set(tiles.map((t) => t[0]));
    ok('every zoom from 15 to 19 is asked for', [15, 16, 17, 18, 19].every((z) => zs.has(z)) && zs.size === 5, [...zs]);
    // The tile the map draws at zoom 18 over the middle of BNN.
    const lat = 3.7383, lng = 113.7792, z = 18;
    const x = Math.floor(((lng + 180) / 360) * 2 ** z);
    const r = lat * Math.PI / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
    ok('the tile under the middle of BNN at the walking zoom is one of them', tiles.some((t) => t[0] === z && t[1] === x && t[2] === y));
    ok('about a hundred tiles for BNN, not thousands', tiles.length > 30 && tiles.length < 300, tiles.length);
    ok('an outline with only GeoJSON gives the same box', JSON.stringify(P.boundaryBox({ geojson: { type: 'Polygon',
      coordinates: [[[1, 2], [3, 2], [3, 4], [1, 4], [1, 2]]] } })) === '[1,2,3,4]');
    ok('an outline with nothing usable is skipped, not a throw', P.tilesFor([{}, null]).length === 0);

    const kept = new Set(), urls = [];
    const env = (over = {}) => ({
      concurrency: 2,
      has: async (k) => kept.has(k),
      put: async (k) => { kept.add(k); },
      fetch: async (u) => { urls.push(u); return { ok: true, blob: async () => 'b' }; },
      isOffline: () => false,
      ...over,
    });
    let res = await P.prefetchTiles([BNN], env());
    ok('every tile is fetched and kept the first time', res.fetched === tiles.length && kept.size === tiles.length, res);
    ok('from Google, as the map draws', urls.every((u) => /google\.com\/vt/.test(u)));
    urls.length = 0;
    res = await P.prefetchTiles([BNN], env());
    ok('a second pass fetches nothing already kept', res.fetched === 0 && res.kept === tiles.length && urls.length === 0, res);

    kept.clear(); urls.length = 0;
    res = await P.prefetchTiles([BNN], env({ fetch: async (u) => { urls.push(u);
      return /google/.test(u) ? { ok: false, status: 403 } : { ok: true, blob: async () => 'b' }; } }));
    ok('a Google refusal falls back to Esri and still keeps the tiles', res.fetched === tiles.length
      && urls.filter((u) => /google/.test(u)).length <= 2, { res, google: urls.filter((u) => /google/.test(u)).length });

    kept.clear(); let n = 0;
    res = await P.prefetchTiles([BNN], env({ isOffline: () => n > 5,
      fetch: async () => { n++; return { ok: true, blob: async () => 'b' }; } }));
    ok('a dropped line stops it, keeping what it had', res.fetched < tiles.length && kept.size === res.fetched, res);

    const store = {};
    global.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true, writable: true });
    kept.clear();
    let loads = 0;
    const load = async () => { loads++; return [BNN]; };
    res = await P.prefetchSiteTiles(load, env({ now: () => 1e12 }));
    ok('with signal it runs', res && res.fetched === tiles.length, res);
    res = await P.prefetchSiteTiles(load, env({ now: () => 1e12 + 3600e3 }));
    ok('an hour later it does not run again', res === null && loads === 1);
    res = await P.prefetchSiteTiles(load, env({ now: () => 1e12 + 13 * 3600e3 }));
    ok('after twelve hours it looks again', loads === 2 && res && res.kept === tiles.length, res);
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
    res = await P.prefetchSiteTiles(load, env({ now: () => 2e12 }));
    ok('with no signal it does nothing', res === null && loads === 2);
  }

  console.log('2. the wiring');
  const wt = strip(fs.readFileSync(path.join(ROOT, 'src/worker/WorkerTasks.jsx'), 'utf8'));
  ok('the Worker Portal list asks for the tiles', /prefetchSiteTiles\(/.test(wt));
  ok('by a dynamic import, so the list carries no Leaflet', /import\(['"][^'"]*tilePrefetch\.js['"]\)/.test(wt)
    && !/from ['"][^'"]*tilePrefetch\.js['"]/.test(wt));
  ok('only with signal and only for a worker who has the map', /if \(!mayGps \|\| !online\) return;/.test(wt));
  const tm = strip(fs.readFileSync(path.join(ROOT, 'src/modules/maintenance/track/TrackMap.jsx'), 'utf8'));
  ok('the FC map asks for them too', /prefetchSiteTiles\(loadSiteBoundaries\)/.test(tm));
  ok('the map goes to the phone on its first fix, once', /placed\.current = true;\s*map\.setView\(\[fix\.lat, fix\.lng\], WORK_ZOOM/.test(tm));
  const ts = strip(fs.readFileSync(path.join(ROOT, 'src/lib/tileStore.js'), 'utf8'));
  ok('the store answers "is it kept" without touching the tile', /export async function hasTile\(key\)[\s\S]*?s\.count\(key\)/.test(ts));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

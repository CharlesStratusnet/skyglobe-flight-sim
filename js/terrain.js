// Real terrain from AWS Terrarium tiles. One cache feeds both Cesium rendering and the physics ground sampler.
const ZMAX = 12, TS = 512;
const cache = new Map(); // key -> {h: Float32Array|null, p: Promise}
const URL = (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`;
let flatten = []; const aptH = new Map(); let GEO = 0;
export function setGeoOffset(v) { GEO = v; }
export function getGeoOffset() { return GEO; } // runway flatten rects: {cx,cy (merc 0..1), ux,uy, halfL, halfW, h}

function decode(img) {
  const c = new OffscreenCanvas(TS, TS), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, TS, TS).data, h = new Float32Array(TS * TS);
  for (let i = 0, j = 0; i < h.length; i++, j += 4) { const v = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768; h[i] = v < 0 ? 0 : v; }
  return h;
}
export function loadTile(z, x, y) {
  const n = 1 << z; x = ((x % n) + n) % n; if (y < 0 || y >= n) return Promise.resolve(null);
  const k = `${z}/${x}/${y}`; let e = cache.get(k);
  if (e) return e.p;
  e = { h: null };
  e.p = (async () => {
    for (let t = 0; t < 3; t++) {
      try { const r = await fetch(URL(z, x, y)); if (r.status === 404) { e.h = new Float32Array(TS * TS); return e.h; } if (!r.ok) throw 0; const b = await createImageBitmap(await r.blob()); e.h = decode(b); return e.h; }
      catch (_) { await new Promise(r => setTimeout(r, 400 * (t + 1))); }
    }
    e.h = new Float32Array(TS * TS); return e.h;
  })();
  cache.set(k, e);
  if (cache.size > 2500) { const it = cache.keys(); for (let i = 0; i < 400; i++) { const kk = it.next().value; if (!kk.startsWith('12/') || true) cache.delete(kk); } }
  return e.p;
}
const merc = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
export const RWY_LIFT = 0.6;
function onRunway(u, v) {
  for (const f of flatten) { const dx = (u - f.cx) * f.sx, dy = (v - f.cy) * f.sx;
    if (Math.abs(dx * f.ux + dy * f.uy) < f.halfL - 60 && Math.abs(-dx * f.uy + dy * f.ux) < f.halfW - 25) return true; }
  return false;
}
function applyFlatten(u, v, hv) {
  for (const f of flatten) {
    const dx = (u - f.cx) * f.sx, dy = (v - f.cy) * f.sx; // metres
    const a = Math.abs(dx * f.ux + dy * f.uy) - f.halfL, b = Math.abs(-dx * f.uy + dy * f.ux) - f.halfW;
    const d = Math.max(a, b, 0);
    if (a < 150 && b < 150) { const w = d <= 0 ? 1 : Math.max(0, 1 - d / 150); hv = hv + (f.h - hv) * (w * w * (3 - 2 * w)); }
  }
  return hv;
}
// physics sampler: synchronous; returns undefined if tile not loaded yet (and kicks load)
export function heightAt(lat, lon) {
  const [u, v] = merc(lat, lon), n = 1 << ZMAX, tx = Math.floor(u * n), ty = Math.floor(v * n);
  const e = cache.get(`${ZMAX}/${tx}/${ty}`);
  if (!e || !e.h) { loadTile(ZMAX, tx, ty); return undefined; }
  return applyFlatten(u, v, sampleIn(u, v, tx, ty, e.h)) + (flatten.length && onRunway(u, v) ? RWY_LIFT : 0) + GEO;
}
function sampleIn(u, v, tx, ty, h) {
  const n = 1 << ZMAX; let fx = (u * n - tx) * TS - 0.5, fy = (v * n - ty) * TS - 0.5;
  fx = Math.max(0, Math.min(TS - 1.001, fx)); fy = Math.max(0, Math.min(TS - 1.001, fy));
  const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * TS + x0;
  return (h[i] * (1 - ax) + h[i + 1] * ax) * (1 - ay) + (h[i + TS] * (1 - ax) + h[i + TS + 1] * ax) * ay;
}
export async function ensureArea(lat, lon, r = 1) {
  const [u, v] = merc(lat, lon), n = 1 << ZMAX, tx = Math.floor(u * n), ty = Math.floor(v * n), ps = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) ps.push(loadTile(ZMAX, tx + dx, ty + dy));
  await Promise.all(ps);
}
export async function heightAtAsync(lat, lon) { await ensureArea(lat, lon, 0); return heightAt(lat, lon); }
// runway flattening: compute elevation from DEM and register
export async function addRunwayFlatten(rw) {
  const key = rw.key; if (flatten.some(f => f.key === key)) return flatten.find(f => f.key === key).h;
  await ensureArea(rw.la1, rw.lo1, 0); await ensureArea(rw.la2, rw.lo2, 0); await ensureArea((rw.la1 + rw.la2) / 2, (rw.lo1 + rw.lo2) / 2, 0);
  const hs = []; for (let i = 0; i <= 8; i++) { const t = i / 8; hs.push(heightAt(rw.la1 + (rw.la2 - rw.la1) * t, rw.lo1 + (rw.lo2 - rw.lo1) * t)); }
  hs.sort((a, b) => a - b); const ap = rw.ap || (rw.apt && rw.apt[0]); let h = hs[4];
  if (ap) { if (aptH.has(ap)) h = aptH.get(ap); else aptH.set(ap, h); }
  const [u1, v1] = merc(rw.la1, rw.lo1), [u2, v2] = merc(rw.la2, rw.lo2);
  const sx = 40075016.686 * Math.cos(rw.la1 * Math.PI / 180); // metres per mercator unit at this lat
  const dx = (u2 - u1) * sx, dy = (v2 - v1) * sx, L = Math.hypot(dx, dy);
  flatten.push({ key, cx: (u1 + u2) / 2, cy: (v1 + v2) / 2, sx, ux: dx / L, uy: dy / L, halfL: L / 2 + 60, halfW: rw.wm / 2 + 25, h, la: (rw.la1 + rw.la2) / 2, lo: (rw.lo1 + rw.lo2) / 2 });
  if (flatten.length > 60) flatten.shift();
  return h;
}
export function makeTerrainProvider(Cesium) {
  const W = 33;
  return new Cesium.CustomHeightmapTerrainProvider({
    width: W, height: W, tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: 'Terrain: Mapterhorn (Copernicus GLO-30, SRTM, national LiDAR)',
    callback: async (x, y, level) => {
      const zs = Math.min(level, ZMAX), d = level - zs, sx = x >> d, sy = y >> d;
      const h = await loadTile(zs, sx, sy); const out = new Float32Array(W * W);
      if (!h) return out;
      const n = 1 << level, ns = 1 << zs;
      const useFlat = level >= 11 && flatten.length;
      for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
        const u = (x + i / (W - 1)) / n, v = (y + j / (W - 1)) / n;
        let fx = (u * ns - sx) * TS - 0.5, fy = (v * ns - sy) * TS - 0.5;
        fx = Math.max(0, Math.min(TS - 1.001, fx)); fy = Math.max(0, Math.min(TS - 1.001, fy));
        const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, k = y0 * TS + x0;
        let hv = (h[k] * (1 - ax) + h[k + 1] * ax) * (1 - ay) + (h[k + TS] * (1 - ax) + h[k + TS + 1] * ax) * ay;
        if (useFlat) hv = applyFlatten(u, v, hv);
        out[j * W + i] = hv + GEO;
      }
      return out;
    }
  });
}

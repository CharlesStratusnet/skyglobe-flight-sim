// Cesium world: imagery, terrain, lighting, airports/runways, OSM or Google 3D buildings, weather (clouds/rain/fog).
import { makeTerrainProvider, addRunwayFlatten, heightAt, ensureArea, RWY_LIFT } from './terrain.js?v=1796338438';
import { haversine, bearing, destPoint } from './geo.js?v=1796338438';
const C = window.Cesium;

export async function createViewer(el) {
  const viewer = new C.Viewer(el, {
    baseLayer: new C.ImageryLayer(new C.UrlTemplateImageryProvider({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maximumLevel: 19,
      credit: 'Imagery © Esri, Maxar, Earthstar Geographics' })),
    terrainProvider: makeTerrainProvider(C), animation: false, timeline: false, baseLayerPicker: false, geocoder: false,
    homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
    shadows: true, terrainShadows: C.ShadowMode.RECEIVE_ONLY, msaaSamples: 4, requestRenderMode: false,
  });
  const s = viewer.scene, g = s.globe;
  const night = viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
    url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', maximumLevel: 8, credit: 'NASA Black Marble' }));
  night.dayAlpha = 0; night.nightAlpha = 0.9; night.brightness = 1.6;
  g.enableLighting = true; g.dynamicAtmosphereLighting = true; g.dynamicAtmosphereLightingFromSun = true;
  g.showGroundAtmosphere = true; g.depthTestAgainstTerrain = true; g.maximumScreenSpaceError = 2; g.tileCacheSize = 600;
  g.preloadAncestors = true; g.preloadSiblings = true; g.loadingDescendantLimit = 30;
  s.fog.enabled = true; s.fog.density = 1.2e-4; s.fog.minimumBrightness = 0.08;
  s.highDynamicRange = true; s.postProcessStages.fxaa.enabled = true;
  s.skyAtmosphere.show = true; s.sun.show = true; s.moon.show = true;
  s.screenSpaceCameraController.enableInputs = false;
  s.camera.frustum.near = 0.2; s.camera.frustum.fov = C.Math.toRadians(65);
  s.logarithmicDepthBuffer = true;
  viewer.shadowMap.softShadows = true; viewer.shadowMap.size = 4096; viewer.shadowMap.maximumDistance = 1500; viewer.shadowMap.darkness = 0.35;
  viewer.clock.currentTime = C.JulianDate.now(); viewer.clock.shouldAnimate = true; viewer.clock.multiplier = 1;
  try { const bloom = s.postProcessStages.bloom; bloom.enabled = false; } catch (_) {}
  return viewer;
}

// ---------------- Airports & runways
export class Airports {
  constructor(viewer, list) { this.v = viewer; this.list = list; this.grid = new Map(); this.drawn = new Map();
    list.forEach((a, i) => { const k = `${Math.floor(a[4])},${Math.floor(a[5])}`; (this.grid.get(k) || this.grid.set(k, []).get(k)).push(i); });
    this.labels = viewer.scene.primitives.add(new C.LabelCollection()); this.lights = viewer.scene.primitives.add(new C.PointPrimitiveCollection()); }
  near(lat, lon, km) { const out = [], r = Math.ceil(km / 100) + 1;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const c = this.grid.get(`${Math.floor(lat) + dy},${Math.floor(lon) + dx}`); if (c) for (const i of c) { const a = this.list[i]; const d = haversine(lat, lon, a[4], a[5]); if (d < km * 1000) out.push({ a, d }); } }
    return out.sort((x, y) => x.d - y.d); }
  find(code) { code = code.toUpperCase(); return this.list.find(a => a[0] === code || a[1] === code); }
  search(q) { q = q.toLowerCase(); const r = []; for (const a of this.list) { if (a[0].toLowerCase() === q || (a[1] && a[1].toLowerCase() === q)) r.unshift(a); else if (a[2].toLowerCase().includes(q) || (a[7] || '').toLowerCase().includes(q)) r.push(a); if (r.length > 40) break; } return r; }
  runways(a) { return a[9].map(r => ({ key: a[0] + r[0], id1: r[0], la1: r[1], lo1: r[2], id2: r[3], la2: r[4], lo2: r[5], Lft: r[6], wm: Math.max(r[7], 60) * 0.3048, paved: r[8], lit: r[9], apt: a })); }
  async update(lat, lon) {
    const near = this.near(lat, lon, 45); const keep = new Set();
    for (const { a } of near.slice(0, 12)) { keep.add(a[0]); if (!this.drawn.has(a[0])) { this.drawn.set(a[0], 'pending'); this.draw(a).then(p => this.drawn.set(a[0], p)); } }
    for (const [k, p] of this.drawn) if (!keep.has(k) && p !== 'pending') { p.forEach(x => this.v.scene.primitives.remove(x)); this.drawn.delete(k); }
    if (!this._lbl || haversine(lat, lon, this._lbl[0], this._lbl[1]) > 20000) { this._lbl = [lat, lon]; this.labels.removeAll();
      for (const { a } of this.near(lat, lon, 150).slice(0, 60)) this.labels.add({ position: C.Cartesian3.fromDegrees(a[5], a[4], a[6] * 0.3048 + 60), text: `${a[0]}  ${a[2]}`,
        font: '600 13px Inter, system-ui, sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE,
        distanceDisplayCondition: new C.DistanceDisplayCondition(4000, 120000), scaleByDistance: new C.NearFarScalar(5000, 1, 100000, 0.6), disableDepthTestDistance: 1e5 }); }
  }
  async draw(a) {
    const prims = [];
    for (const rw of this.runways(a)) {
      const h = await addRunwayFlatten(rw);
      const rp = this.v.scene.primitives.add(runwayPrimitive(rw, h + RWY_LIFT)); rp.show = !window.sim?.buildings?.google; prims.push(rp);
      if (rw.lit || a[3] >= 2) this.addLights(rw, h + RWY_LIFT + 0.3);
    }
    // terrain tiles may have rendered before flattening: refresh nearby tiles
    return prims;
  }
  addLights(rw, h) {
    const L = haversine(rw.la1, rw.lo1, rw.la2, rw.lo2), brg = bearing(rw.la1, rw.lo1, rw.la2, rw.lo2), n = Math.floor(L / 60);
    const sc = new C.NearFarScalar(200, 1.4, 8000, 0.5);
    for (let i = 0; i <= n; i++) for (const side of [-1, 1]) { const c = destPoint(rw.la1, rw.lo1, brg, i * L / n); const p = destPoint(c[0], c[1], brg + 90 * side, rw.wm / 2 + 1.5);
      const end = i === 0 || i === n;
      this.lights.add({ position: C.Cartesian3.fromDegrees(p[1], p[0], h), pixelSize: 4, color: end ? (i === 0 ? C.Color.LIME : C.Color.RED) : (i > n - 10 ? C.Color.fromCssColorString('#ffd27a') : C.Color.fromCssColorString('#fff6e0')), scaleByDistance: sc, id: 'rwl' }); }
    // approach lights + PAPI for each end
    for (const [la, lo, b2] of [[rw.la1, rw.lo1, brg + 180], [rw.la2, rw.lo2, brg]]) {
      for (let k = 1; k <= 30; k++) { const c = destPoint(la, lo, b2, k * 30); this.lights.add({ position: C.Cartesian3.fromDegrees(c[1], c[0], h + 0.5), pixelSize: 5, color: C.Color.fromCssColorString('#fffbe8'), scaleByDistance: sc }); }
      const t = destPoint(la, lo, b2 + 180, 320);
      for (let k = 0; k < 4; k++) { const p = destPoint(t[0], t[1], b2 + 180 + 90 * (brg === b2 ? 1 : -1) * -1, rw.wm / 2 + 15 + k * 9);
        this.lights.add({ position: C.Cartesian3.fromDegrees(p[1], p[0], h + 0.8), pixelSize: 6, color: C.Color.WHITE, scaleByDistance: sc, id: { papi: k, la: t[0], lo: t[1], h } }); }
    }
  }
  updatePapi(cam) { // colour PAPI lights by observer elevation angle
    const n = this.lights.length; if (!n) return; const cp = C.Cartographic.fromCartesian(cam);
    for (let i = 0; i < n; i++) { const l = this.lights.get(i); const id = l.id; if (!id || id.papi === undefined) continue;
      const d = haversine(cp.latitude * 57.2958, cp.longitude * 57.2958, id.la, id.lo), ang = Math.atan2(cp.height - id.h, d) * 57.2958;
      const th = [3.5, 3.17, 2.83, 2.5][id.papi]; l.color = ang > th ? C.Color.WHITE : C.Color.RED; }
  }
  setNight(isNight) { this.lights.show = isNight && !window.sim?.buildings?.google; }
  setGoogle(on) { for (const p of this.drawn.values()) if (p !== 'pending') p.forEach(x => x.show = !on); }
}

function runwayTexture(rw, L) {
  const W = 256, H = Math.min(8192, Math.round(W * L / rw.wm)), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), m = W / rw.wm; // px per metre
  // asphalt with subtle noise + rubber in touchdown zones
  g.fillStyle = rw.paved ? '#3a3b3d' : '#6b6a55'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < H * 2; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.06})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  if (!rw.paved) return cv;
  for (const end of [0, 1]) { const gr = g.createLinearGradient(0, 0, 0, 900 * m * L / L); g.save(); if (end) { g.translate(W, H); g.rotate(Math.PI); }
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(15,15,15,${Math.random() * 0.25})`; const y = (300 + Math.random() * 600) * m * H / (L * m) * (L * m / H); g.fillRect(W * 0.3 + Math.random() * W * 0.4 - 10, (300 + Math.random() * 600) * (H / L), 20 + Math.random() * 30, 4 + Math.random() * 30); }
    g.restore(); }
  const ym = H / L; // px per metre along
  g.fillStyle = '#e9e9e4';
  // edge lines
  g.fillRect(1.0 * m, 0, 0.9 * m, H); g.fillRect(W - 1.9 * m, 0, 0.9 * m, H);
  // centreline 30m dash / 20m gap, 0.9m wide
  for (let y = 60 * ym; y < H - 60 * ym; y += 50 * ym) g.fillRect(W / 2 - 0.45 * m, y, 0.9 * m, 30 * ym);
  for (const end of [0, 1]) { g.save(); if (end) { g.translate(W, H); g.rotate(Math.PI); }
    const id = end ? rw.id2 : rw.id1;
    // threshold piano keys
    const nk = rw.wm > 55 ? 16 : rw.wm > 40 ? 12 : 8, kw = 1.8 * m, gap = (W - 6 * m) / nk;
    for (let k = 0; k < nk; k++) { const x = 3 * m + k * gap + (gap - kw) / 2; if (Math.abs(x + kw / 2 - W / 2) < gap * 0.6) continue; g.fillRect(x, 6 * ym, kw, 30 * ym); }
    // designator
    const txt = id.replace(/^0/, '') ; const num = txt.replace(/[LRC]/, ''), side = (txt.match(/[LRC]/) || [''])[0];
    g.save(); g.translate(W / 2, 42 * ym); g.scale(1, 9 * ym / (m * 1.0) * (m / ym) / 9 * 1); g.restore();
    const drawText = (t, y) => { g.save(); g.translate(W / 2, y); g.scale(1, ym / m); g.rotate(Math.PI); g.font = `bold ${9 * m}px Arial Narrow, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore(); };
    drawText(num.padStart(2, '0'), 54 * ym); if (side) drawText(side, 72 * ym);
    // aiming point (thick bars at 400m) and touchdown zone marks
    for (const s of [-1, 1]) { g.fillRect(W / 2 + s * 6 * m - (s < 0 ? 10 * m : 0), 400 * ym, 10 * m, 50 * ym);
      for (const [d, n] of [[150, 3], [300, 2], [550, 2], [700, 1], [850, 1]]) for (let j = 0; j < n; j++) g.fillRect(W / 2 + s * (6 + j * 2.6) * m - (s < 0 ? 1.8 * m : 0), d * ym, 1.8 * m, 22 * ym); }
    g.restore(); }
  return cv;
}
function runwayPrimitive(rw, h) {
  const L = haversine(rw.la1, rw.lo1, rw.la2, rw.lo2), brg = bearing(rw.la1, rw.lo1, rw.la2, rw.lo2), n = Math.max(2, Math.ceil(L / 80));
  const pos = [], st = [], nor = [], idx = [];
  for (let i = 0; i <= n; i++) { const c = destPoint(rw.la1, rw.lo1, brg, i * L / n);
    for (const s of [0, 1]) { const p = destPoint(c[0], c[1], brg + (s ? 90 : -90), rw.wm / 2); const cart = C.Cartesian3.fromDegrees(p[1], p[0], h);
      pos.push(cart.x, cart.y, cart.z); st.push(s, 1 - i / n); const up = C.Cartesian3.normalize(cart, new C.Cartesian3()); nor.push(up.x, up.y, up.z); }
    if (i < n) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }
  const geom = new C.Geometry({ attributes: {
      position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: new Float64Array(pos) }),
      normal: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array(nor) }),
      st: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(st) }) },
    indices: new Uint32Array(idx), primitiveType: C.PrimitiveType.TRIANGLES, boundingSphere: C.BoundingSphere.fromVertices(pos) });
  return new C.Primitive({ geometryInstances: new C.GeometryInstance({ geometry: geom }), asynchronous: false, shadows: C.ShadowMode.RECEIVE_ONLY,
    appearance: new C.MaterialAppearance({ material: C.Material.fromType('Image', { image: runwayTexture(rw, L).toDataURL('image/jpeg', 0.85) }), faceForward: true, closed: false }) });
}

// ---------------- 3D buildings: Google Photorealistic (with key) or OSM extrusions via Overpass
export class Buildings {
  constructor(viewer) { this.v = viewer; this.prims = []; this.last = null; this.busy = false; this.google = null; this.mode = 'osm'; }
  async enableGoogle(key) {
    try { const ts = await C.createGooglePhotorealistic3DTileset({ key }, { maximumScreenSpaceError: this.sse || 8, cacheBytes: 1.5e9, maximumCacheOverflowBytes: 1e9 });
      this.google = this.v.scene.primitives.add(ts); this.mode = 'google'; this.clearOsm(); this.v.scene.globe.show = true; return true; }
    catch (e) { console.warn('Google 3D tiles failed', e); return false; }
  }
  disableGoogle() { if (this.google) { this.v.scene.primitives.remove(this.google); this.google = null; } this.mode = 'osm'; this.last = null; }
  clearOsm() { this.prims.forEach(p => this.v.scene.primitives.remove(p)); this.prims = []; }
  async update(lat, lon, aglM) {
    if (this.mode !== 'osm' || this.busy) return;
    if (this.last && haversine(lat, lon, this.last[0], this.last[1]) < 2500) return;
    this.busy = true; this.last = [lat, lon];
    try {
      const d = 0.03, bb = `${lat - d},${lon - d / Math.cos(lat * Math.PI / 180)},${lat + d},${lon + d / Math.cos(lat * Math.PI / 180)}`;
      const q = `[out:json][timeout:25];(way["building"](${bb});way["building:part"](${bb}););out geom tags;`;
      const mirrors = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
      let js = null;
      for (const m of mirrors) { try { const r = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(q) }); if (r.ok) { js = await r.json(); break; } } catch (_) {} }
      if (!js) throw new Error('all overpass mirrors failed'); await ensureArea(lat, lon, 1);
      const inst = [];
      for (const w of js.elements) { if (!w.geometry || w.geometry.length < 4) continue; const t = w.tags || {};
        let H = parseFloat(t.height) || (parseFloat(t['building:levels']) || (t.building === 'house' || t.building === 'residential' ? 2 : 3)) * 3.3 + (t['roof:shape'] && t['roof:shape'] !== 'flat' ? 2 : 0);
        const minH = parseFloat(t.min_height) || (parseFloat(t['building:min_level']) || 0) * 3.3;
        if (t.building && !t['building:part'] && js.elements.length > 1 && t.height === undefined && t['building:levels'] === undefined && H < 8) H = 6 + Math.random() * 4;
        let la = 0, lo = 0; for (const p of w.geometry) { la += p.lat; lo += p.lon; } la /= w.geometry.length; lo /= w.geometry.length;
        const base = heightAt(la, lo); if (base === undefined) continue;
        const pts = C.Cartesian3.fromDegreesArray(w.geometry.flatMap(p => [p.lon, p.lat]));
        const hue = { commercial: [0.78, 0.78, 0.8], office: [0.62, 0.7, 0.78], industrial: [0.7, 0.68, 0.64], apartments: [0.86, 0.82, 0.76], house: [0.88, 0.8, 0.7], residential: [0.86, 0.8, 0.72] }[t.building] || [0.84, 0.82, 0.78];
        const col = t['building:colour'] ? C.Color.fromCssColorString(t['building:colour']) : new C.Color(hue[0] * (0.9 + Math.random() * 0.15), hue[1] * (0.9 + Math.random() * 0.15), hue[2] * (0.9 + Math.random() * 0.15), 1);
        try { inst.push(new C.GeometryInstance({ geometry: new C.PolygonGeometry({ polygonHierarchy: new C.PolygonHierarchy(pts), height: base + minH - (minH ? 0 : 3), extrudedHeight: base + H, vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT }),
          attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(col || C.Color.LIGHTGRAY) } })); } catch (_) {}
        if (inst.length > 12000) break; }
      if (this.mode !== 'osm') return;
      const p = new C.Primitive({ geometryInstances: inst, appearance: new C.PerInstanceColorAppearance({ translucent: false, closed: true }), shadows: C.ShadowMode.ENABLED, releaseGeometryInstances: true });
      this.v.scene.primitives.add(p); this.prims.push(p);
      if (this.prims.length > 4) this.v.scene.primitives.remove(this.prims.shift());
      this.count = inst.length;
    } catch (e) { console.warn('buildings', e); this.last = null; setTimeout(() => {}, 5000); }
    finally { this.busy = false; }
  }
}

// ---------------- Weather
export class Weather {
  constructor(viewer) { this.v = viewer; this.clouds = viewer.scene.primitives.add(new C.CloudCollection({ noiseDetail: 16 }));
    this.state = { windDir: 0, windKt: 0, gustKt: 0, cover: 0, low: 0, mid: 0, high: 0, base: 1500, precip: 0, snow: 0, vis: 30000, tempC: 15, qnh: 1013, live: true, code: 0 };
    this.rain = null; this.cloudCenter = null; }
  async fetchLive(lat, lon) {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,dew_point_2m,pressure_msl,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,rain,snowfall,weather_code&wind_speed_unit=kn`;
    try { const j = (await (await fetch(u)).json()).current; const s = this.state;
      Object.assign(s, { windDir: j.wind_direction_10m, windKt: j.wind_speed_10m, gustKt: j.wind_gusts_10m, cover: j.cloud_cover, low: j.cloud_cover_low, mid: j.cloud_cover_mid, high: j.cloud_cover_high,
        precip: j.rain + j.precipitation * 0.5, snow: j.snowfall, vis: j.visibility ?? 30000, tempC: j.temperature_2m, qnh: j.pressure_msl, code: j.weather_code,
        base: Math.max(300, 125 * (j.temperature_2m - j.dew_point_2m) / 1 * 1) });
      this.cloudCenter = null; return s; } catch (e) { console.warn('weather', e); return null; }
  }
  windNED() { const s = this.state, r = (s.windDir + 180) * Math.PI / 180, v = s.windKt / 1.943844; return [Math.cos(r) * v, Math.sin(r) * v, 0]; }
  turb() { const s = this.state; return Math.min(1.5, (Math.max(0, s.gustKt - s.windKt) / 10 + s.windKt / 40) + (s.code >= 95 ? 1 : 0)); }
  update(lat, lon, camPos) {
    const s = this.state, sc = this.v.scene;
    // fog from visibility
    sc.fog.density = Math.min(2.5e-3, Math.max(6e-5, 3.0 / Math.max(s.vis, 200) * 0.9));
    const dark = Math.min(1, s.cover / 100 * 0.6 + (s.precip > 0 ? 0.25 : 0));
    sc.skyAtmosphere.brightnessShift = -0.35 * dark; sc.skyAtmosphere.saturationShift = -0.5 * dark;
    sc.globe.atmosphereBrightnessShift = -0.2 * dark;
    if (!this.cloudCenter || haversine(lat, lon, this.cloudCenter[0], this.cloudCenter[1]) > 12000) this.spawnClouds(lat, lon);
    this.updatePrecip(camPos);
  }
  spawnClouds(lat, lon) {
    this.cloudCenter = [lat, lon]; this.clouds.removeAll(); const s = this.state;
    const layers = [[s.low, s.base, 1], [s.mid, 3500, 0.8], [s.high, 8500, 0.5]];
    let seed = Math.floor(lat * 1000) * 7 + Math.floor(lon * 1000); const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 + 1) % 1;
    for (const [cov, alt, scale] of layers) { const n = Math.round(cov * 2.2); for (let i = 0; i < n; i++) {
      const p = destPoint(lat, lon, rnd() * 360, Math.sqrt(rnd()) * 25000), sz = (600 + rnd() * 1400) * scale * (alt > 6000 ? 2 : 1);
      this.clouds.add({ position: C.Cartesian3.fromDegrees(p[1], p[0], alt + rnd() * 300), scale: new C.Cartesian2(sz * 1.8, sz * (alt > 6000 ? 0.25 : 0.8)),
        maximumSize: new C.Cartesian3(50, alt > 6000 ? 6 : 16 + rnd() * 10, 13), slice: alt > 6000 ? 0.12 : 0.36 + rnd() * 0.15, brightness: Math.max(0.55, 1 - s.cover / 250 - (s.precip > 0 ? 0.25 : 0)) }); } }
  }
  updatePrecip(camPos) {
    const s = this.state, want = s.precip > 0.05 || s.snow > 0.01; const sc = this.v.scene;
    if (!want) { if (this.rain) { sc.primitives.remove(this.rain); this.rain = null; } return; }
    const snow = s.snow > 0.01;
    if (!this.rain || this.rain._snow !== snow) { if (this.rain) sc.primitives.remove(this.rain);
      const cv = document.createElement('canvas'); cv.width = snow ? 16 : 4; cv.height = snow ? 16 : 32; const g = cv.getContext('2d');
      if (snow) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(8, 8, 6, 0, 7); g.fill(); } else { const gr = g.createLinearGradient(0, 0, 0, 32); gr.addColorStop(0, 'rgba(200,210,230,0)'); gr.addColorStop(1, 'rgba(200,210,230,0.6)'); g.fillStyle = gr; g.fillRect(1, 0, 2, 32); }
      const rate = Math.min(1, (s.precip + s.snow * 3) / 3);
      this.rain = sc.primitives.add(new C.ParticleSystem({ image: cv, imageSize: snow ? new C.Cartesian2(5, 5) : new C.Cartesian2(1.5, 14), emissionRate: 1500 * (0.3 + rate), lifetime: 16, minimumParticleLife: 1.5, maximumParticleLife: 2,
        emitter: new C.SphereEmitter(40), startScale: 1, endScale: 1, speed: snow ? 2 : 12,
        updateCallback: (p, dt) => { const g = C.Cartesian3.normalize(p.position, new C.Cartesian3()); C.Cartesian3.multiplyByScalar(g, snow ? -3 * dt : -40 * dt, g); C.Cartesian3.add(p.velocity, g, p.velocity); } }));
      this.rain._snow = snow; }
    if (camPos) this.rain.modelMatrix = C.Transforms.eastNorthUpToFixedFrame(camPos);
  }
}

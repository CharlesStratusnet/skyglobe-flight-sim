import { FLEET, byId } from './aircraft.js?v=1796339110';
import { Aircraft } from './physics.js?v=1796339110';
import { heightAt, ensureArea, heightAtAsync, addRunwayFlatten, makeTerrainProvider, RWY_LIFT, setGeoOffset, getGeoOffset } from './terrain.js?v=1796339110';
import { createViewer, Airports, Buildings, Weather } from './world.js?v=1796339110';
import { buildAircraft, LIVERIES, setCustomTail } from './models.js?v=1796339110';
import { drawHUD } from './hud.js?v=1796339110';
import { Audio } from './audio.js?v=1796339110';
import { haversine, bearing, destPoint, D2R, R2D, qrot, qmul, qnorm, scl, add, sub, dot, norm, cross, ecefToGeodetic } from './geo.js?v=1796339110';
const C = window.Cesium, $ = s => document.querySelector(s);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), angDiff = (a, b) => ((a - b + 540) % 360) - 180;

const airportsData = await (await fetch('airports.json')).json();
// pre-flatten Sydney-area runways before the globe streams any terrain
const _flatPre = new Set(['YSSY', 'YSBK']);
for (const code of _flatPre) { const a = airportsData.find(x => x[0] === code); if (a) await Promise.all(a[9].map(r => addRunwayFlatten({ ap: a[0], key: a[0] + r[0], la1: r[1], lo1: r[2], la2: r[4], lo2: r[5], wm: Math.max(r[7], 60) * 0.3048 }))); }
const viewer = await createViewer('globe');
const scene = viewer.scene, cam = scene.camera;
const airports = new Airports(viewer, airportsData), buildings = new Buildings(viewer), weather = new Weather(viewer), audio = new Audio();
let ac = null, model = null, modelSpec = null, view = 'chase', paused = false, lastT = performance.now(), muted = false;
const ap = { on: false, hdg: null, alt: null, spd: null, vs: 0, vsMode: false, at: false, mode: 'HDG', rwy: null };
const look = { yaw: 0, pitch: 0, dist: 1, orbitYaw: 160, orbitPitch: 12 };
const keys = new Set(); let fx = []; let lastTouch = null, crashShown = false;
const env = { ground: (la, lo) => heightAt(la, lo) ?? lastGround, wind: [0, 0, 0], turb: 0 }; let lastGround = 0;
window.sim = { get ac() { return ac; }, viewer, ap, weather, buildings, airports, keys, get look() { return look; }, setView: v => setView(v) };

// ---------- locations (Sydney focus + world)
const SYD = airports.find('YSSY');
const LOCS = [
  { id: 'yssy34l', name: 'Sydney (YSSY) — Rwy 34L, ready for takeoff', apt: 'YSSY', rwy: '34L' },
  { id: 'yssy16r', name: 'Sydney (YSSY) — Rwy 16R, ready for takeoff', apt: 'YSSY', rwy: '16R' },
  { id: 'yssy34r', name: 'Sydney (YSSY) — Rwy 34R', apt: 'YSSY', rwy: '34R' },
  { id: 'yssy25', name: 'Sydney (YSSY) — Rwy 25', apt: 'YSSY', rwy: '25' },
  { id: 'yssy07', name: 'Sydney (YSSY) — Rwy 07', apt: 'YSSY', rwy: '07' },
  { id: 'app16r', name: 'Final approach Rwy 16R — 10 nm, over the Harbour', apt: 'YSSY', rwy: '16R', final: 10 },
  { id: 'app34l', name: 'Final approach Rwy 34L — 8 nm, over Botany Bay', apt: 'YSSY', rwy: '34L', final: 8 },
  { id: 'harbour', name: 'Sydney Harbour Bridge & Opera House flyover (1,500 ft)', air: [-33.80, 151.235, 1500, 230, 220] },
  { id: 'cbd', name: 'Low pass over the CBD (1,200 ft)', air: [-33.905, 151.20, 1200, 0, 220] },
  { id: 'ysbk', name: 'Bankstown (YSBK) — Rwy 29C', apt: 'YSBK', rwy: '29C' },
  { id: 'bluemtns', name: 'Blue Mountains — Three Sisters (5,000 ft)', air: [-33.70, 150.40, 5000, 200, 230] },
];
// ---------- UI
const acSel = $('#acSel'), locSel = $('#locSel');
FLEET.forEach(a => acSel.add(new Option(a.name, a.id))); LIVERIES.forEach(l => $('#livSel').add(new Option(l.name, l.id)));
try { $('#livSel').value = localStorage.livery || 'qantas'; } catch (_) {}
function loadCustomTail(url) { const img = new Image(); img.onload = () => { setCustomTail(img); if (ac && model && $('#livSel').value === 'tmac') loadModel(ac.spec); }; img.src = url; }
try { if (localStorage.customTail) loadCustomTail(localStorage.customTail); } catch (_) {}
$('#tailPic').onchange = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader();
  r.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), k = 512 / Math.max(im.width, im.height); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.88); try { localStorage.customTail = url; } catch (_) {} $('#livSel').value = 'tmac'; try { localStorage.livery = 'tmac'; } catch (_) {} loadCustomTail(url); toast('Tail picture set on TMAC Airlines (saved on this device only)'); }; im.src = r.result; }; r.readAsDataURL(f); };
$('#tailPicClear').onclick = () => { try { delete localStorage.customTail; } catch (_) {} setCustomTail(null); if (ac && model) loadModel(ac.spec); toast('Tail picture removed'); };
$('#livSel').onchange = e => { try { localStorage.livery = e.target.value; } catch (_) {} if (ac && model) loadModel(ac.spec); }; LOCS.forEach(l => locSel.add(new Option(l.name, l.id)));
acSel.value = localStorage.acId || 'a320'; locSel.value = 'yssy34l';
$('#startBtn').onclick = () => { audio.start(); start(); };
$('#gkey').value = localStorage.gkey || '';
$('#gkeyBtn').onclick = async () => { const k = $('#gkey').value.trim(); localStorage.gkey = k; if (!k) { buildings.disableGoogle(); airports.setGoogle(false); setGeoOffset(0); toast('Google 3D off — using OpenStreetMap buildings'); return; }
  toast('Loading Google Photorealistic 3D…'); const ok = await buildings.enableGoogle(k); airports.setGoogle(ok); if (ok && ac) spawn(lastLoc()); toast(ok ? 'Google Photorealistic 3D enabled' : 'Google 3D failed — check key / Map Tiles API enabled'); };
function setGfx(v) { try { localStorage.gfx = v; } catch (_) {}
  const dpr = devicePixelRatio || 1, cfg = { med: [1, 10, 2048, 2], high: [Math.min(dpr, 1.5), 6, 4096, 1.6], ultra: [dpr, 3, 4096, 1.2] }[v] || [1, 10, 2048, 2];
  viewer.useBrowserRecommendedResolution = true; viewer.resolutionScale = cfg[0]; // CSS px x scale (dpr = full Retina)
  buildings.sse = cfg[1]; if (buildings.google) buildings.google.maximumScreenSpaceError = cfg[1];
  viewer.shadowMap.size = cfg[2]; scene.globe.maximumScreenSpaceError = cfg[3]; }
$('#gfx').value = (() => { try { return localStorage.gfx || 'high'; } catch (_) { return 'high'; } })(); if (/iPad|iPhone|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))) $('#gfx').value = localStorage.gfx || 'med';
setGfx($('#gfx').value); $('#gfx').onchange = e => setGfx(e.target.value);
$('#timeSel').onchange = e => setTime(e.target.value);
$('#wxSel').onchange = e => setWx(e.target.value);
$('#searchBox').onkeydown = e => { if (e.key !== 'Enter') return; const r = airports.search(e.target.value); const box = $('#searchRes'); box.innerHTML = '';
  r.slice(0, 25).forEach(a => { const d = document.createElement('div'); d.textContent = `${a[0]} ${a[1] ? '(' + a[1] + ') ' : ''}— ${a[2]}, ${a[7] || ''} ${a[8]}`;
    d.onclick = () => { box.innerHTML = ''; const rws = airports.runways(a); if (!rws.length) return; const rw = rws.sort((x, y) => y.Lft - x.Lft)[0]; spawn({ apt: a[0], rwy: rw.id1 }); }; box.appendChild(d); }); };
$('#menuBtn').onclick = () => togglePanel(); $('#resume').onclick = () => togglePanel(false);
function togglePanel(v) { const p = $('#panel'); const show = v ?? p.classList.contains('hidden'); p.classList.toggle('hidden', !show); paused = show && !!ac; }
function toast(t, ms = 3000) { const el = $('#toast'); el.textContent = t; el.style.opacity = 1; clearTimeout(el._t); el._t = setTimeout(() => el.style.opacity = 0, ms); }

function setTime(v) { const now = C.JulianDate.now();
  if (v === 'real') { viewer.clock.currentTime = now; return; }
  const lonH = (ac ? ac.lon * R2D : 151.2) / 15, d = new Date(); const hour = { dawn: 6.2, morning: 9, noon: 12.5, afternoon: 16, sunset: 18.9, night: 22 }[v];
  // Sydney local solar time -> UTC
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + (hour - lonH) * 3600e3;
  viewer.clock.currentTime = C.JulianDate.fromDate(new Date(utc)); }
async function setWx(v) { const s = weather.state;
  if (v === 'live') { s.live = true; const r = await weather.fetchLive(ac ? ac.lat * R2D : -33.94, ac ? ac.lon * R2D : 151.18); if (r) toast(`Live weather: wind ${Math.round(r.windDir)}°/${Math.round(r.windKt)}kt, cloud ${r.cover}%, vis ${(r.vis / 1000).toFixed(0)}km, ${r.tempC}°C`); }
  else { s.live = false; Object.assign(s, { clear: { windKt: 4, gustKt: 6, cover: 5, low: 5, mid: 0, high: 10, precip: 0, snow: 0, vis: 50000, code: 0 },
    scattered: { windKt: 10, gustKt: 15, cover: 40, low: 40, mid: 20, high: 30, precip: 0, snow: 0, vis: 30000, base: 900, code: 2 },
    overcast: { windKt: 14, gustKt: 22, cover: 95, low: 90, mid: 80, high: 50, precip: 0, snow: 0, vis: 12000, base: 600, code: 3 },
    rain: { windKt: 18, gustKt: 30, cover: 100, low: 100, mid: 90, high: 60, precip: 4, snow: 0, vis: 5000, base: 400, code: 63 },
    storm: { windKt: 28, gustKt: 45, cover: 100, low: 100, mid: 100, high: 100, precip: 12, snow: 0, vis: 2000, base: 300, code: 95 },
    fog: { windKt: 2, gustKt: 3, cover: 100, low: 100, mid: 0, high: 0, precip: 0, snow: 0, vis: 400, base: 60, code: 45 },
    snow: { windKt: 12, gustKt: 18, cover: 100, low: 100, mid: 60, high: 30, precip: 0, snow: 1.5, vis: 3000, base: 500, code: 73, tempC: -3 } }[v]); }
  if (v !== 'live' && $('#windDir').value) s.windDir = +$('#windDir').value;
  weather.cloudCenter = null; }

// ---------- spawning
async function spawn(loc) {
  if (mapMode) exitMap(true);
  const spec = byId(acSel.value); localStorage.acId = spec.id;
  $('#loading').classList.remove('hidden'); $('#loadTxt').textContent = 'Loading terrain & airport…';
  let lat, lon, alt, hdg, spd = 0, pitch = 0, onGround = true;
  if (loc.apt) {
    const a = airports.find(loc.apt); const rws = airports.runways(a);
    let rw = rws.find(r => r.id1 === loc.rwy || r.id2 === loc.rwy) || rws[0]; const fromEnd1 = rw.id1 === loc.rwy || (rw.id2 !== loc.rwy);
    const [la1, lo1, la2, lo2] = fromEnd1 ? [rw.la1, rw.lo1, rw.la2, rw.lo2] : [rw.la2, rw.lo2, rw.la1, rw.lo1];
    hdg = bearing(la1, lo1, la2, lo2); await ensureArea(la1, lo1, 1); const h = await addRunwayFlatten(rw);
    ap.rwy = { la: la1, lo: lo1, hdg, h: h + RWY_LIFT, id: loc.rwy, la2, lo2 };
    if (loc.final) { const d = loc.final * 1852, p = destPoint(la1, lo1, hdg + 180, d); lat = p[0]; lon = p[1]; alt = h + Math.tan(3 * D2R) * d + 15; spd = spec.Vref / 1.944 * 1.1; onGround = false; }
    else { const p = destPoint(la1, lo1, hdg, 200 + spec.model.L * 0.3); lat = p[0]; lon = p[1]; alt = h + RWY_LIFT; }
    if (!_flatPre.has(a[0])) { _flatPre.add(a[0]); viewer.terrainProvider = makeTerrainProvider(C); } // reload once so flattening is visible
  } else { [lat, lon, alt, hdg, spd] = loc.air; alt *= 0.3048; spd /= 1.944; onGround = false; await ensureArea(lat, lon, 1); const gh = heightAt(lat, lon) ?? 0; alt = loc.agl ? gh + alt : Math.max(alt, gh + 300); }
  // calibrate DEM (MSL) to Google 3D tiles (ellipsoid) height
  if (buildings.google) { $('#loadTxt').textContent = 'Aligning with Google 3D…'; const off = await calibrateGoogle(lat, lon); const d = off - getGeoOffset(); setGeoOffset(off); alt += d; if (ap.rwy) ap.rwy.h += d; if (Math.abs(d) > 1) viewer.terrainProvider = makeTerrainProvider(C); }
  ac = new Aircraft(spec);
  if (onGround) { ac.reset(lat, lon, alt, hdg, 0); ac.reset(lat, lon, alt + ac.gearHeight() - 0.06, hdg, 0, ac.groundPitch()); }
  else { ac.reset(lat, lon, alt, hdg, spd, 2); if (!spec.fixedGear && loc.final) { ac.ctl.gear = 1; ac.gearPos = 1; ac.ctl.flaps = spec.flaps.length - 1; ac.flap = 1; ac.ctl.thr = 0.55; ac.eng = 0.55; } }
  lastGround = heightAt(lat, lon) ?? 0;
  ap.on = false; ap.hdg = Math.round(hdg); ap.alt = Math.round(alt * 3.28 / 100) * 100 + (onGround ? 5000 : 0); ap.spd = null; ap.at = false; ap.mode = 'HDG';
  await loadModel(spec);
  clearFx(); crashShown = false; lastTouch = null; $('#crash').classList.add('hidden');
  if (weather.state.live) await setWx('live');
  airports.update(lat, lon); buildings.update(lat, lon, 0);
  // wait for terrain tiles to render nearby
  $('#loadTxt').textContent = 'Streaming imagery…';
  await new Promise(r => { const t0 = performance.now(); const f = () => { if (scene.globe.tilesLoaded || performance.now() - t0 > 7000) r(); else setTimeout(f, 200); }; setTimeout(f, 800); });
  $('#loading').classList.add('hidden'); togglePanel(false); paused = false; lastT = performance.now();
  toast(`${spec.name} — ${onGround ? 'Hold B / Space for brakes · P parking brake is ON — press P to release' : 'You have control'}`, 6000);
}
async function calibrateGoogle(lat, lon) {
  const prev = getGeoOffset(); setGeoOffset(0); const dem = heightAt(lat, lon) ?? 0; setGeoOffset(prev);
  cam.setView({ destination: C.Cartesian3.fromDegrees(lon, lat, dem + 400), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } });
  scene.globe.show = false;
  try { const res = await Promise.race([scene.sampleHeightMostDetailed([C.Cartographic.fromDegrees(lon, lat)], [model].filter(Boolean)), new Promise(r => setTimeout(() => r(null), 12000))]);
    const gh = res && res[0] && res[0].height; if (gh !== undefined && gh !== null && isFinite(gh) && Math.abs(gh - dem - prev) > 0.5 && Math.abs(gh - dem) < 110) { console.log('geoid offset', (gh - dem).toFixed(2)); return gh - dem; } } catch (e) { console.warn(e); }
  return prev;
}
function recalibrate(la, lo, rw) {
  const prev = getGeoOffset(); setGeoOffset(0); const dem = heightAt(la, lo); setGeoOffset(prev); if (dem === undefined) return;
  const excl = [model, ...debris.map(d => d.model)].filter(Boolean); scene.globe.show = false; const hs = [];
  try { for (const t of [0.3, 0.4, 0.5, 0.6, 0.7]) { const h = scene.sampleHeight(C.Cartographic.fromDegrees(rw.lo1 + (rw.lo2 - rw.lo1) * t, rw.la1 + (rw.la2 - rw.la1) * t), excl); if (h !== undefined) hs.push(h); } }
  finally { scene.globe.show = true; }
  if (hs.length < 3) return; hs.sort((a, b) => a - b); const h = hs[Math.floor(hs.length / 2)]; // median along the runway centreline
  if (hs[hs.length - 1] - hs[0] > 6) return; // inconsistent (tiles still loading)
  const off = h - dem; if (Math.abs(off) > 110 || Math.abs(off - prev) < 1.5) return;
  const d = off - prev; setGeoOffset(off); console.log('geoid recalibrated', off.toFixed(1));
  ac.pos = add(ac.pos, scl(norm(ac.pos), d)); if (ap.rwy) ap.rwy.h += d; viewer.terrainProvider = makeTerrainProvider(C);
}
async function start() { spawn(LOCS.find(l => l.id === locSel.value)); }
let modelUrl = null, modelInfo = null, lights = null, debris = [];
async function loadModel(spec) {
  if (model) { scene.primitives.remove(model); model = null; }
  clearDebris();
  const built = buildAircraft(spec, $('#livSel').value); modelUrl = built.url; modelInfo = built.info;
  model = await C.Model.fromGltfAsync({ url: modelUrl, shadows: C.ShadowMode.ENABLED, minimumPixelSize: 0, forwardAxis: C.Axis.X, upAxis: C.Axis.Y });
  scene.primitives.add(model); modelSpec = spec;
  if (!lights) lights = scene.primitives.add(new C.PointPrimitiveCollection({ blendOption: C.BlendOption.TRANSLUCENT }));
  lights.removeAll(); const L = modelInfo.lights, sc = new C.NearFarScalar(30, 1.6, 20000, 0.35);
  const mk = (key, col, size, p) => ({ key, p: p || L[key], prim: lights.add({ pixelSize: size, color: col, scaleByDistance: sc, show: false }) });
  modelInfo.lp = [mk('tipL', C.Color.fromCssColorString('#ff2a2a'), 7), mk('tipR', C.Color.fromCssColorString('#2aff5a'), 7), mk('tail', C.Color.WHITE, 6),
    mk('beaconT', C.Color.RED, 8), mk('beaconB', C.Color.RED, 8), mk('strL', C.Color.WHITE, 12, L.tipL), mk('strR', C.Color.WHITE, 12, L.tipR),
    mk('landL', C.Color.fromCssColorString('#fffbe6'), 14, L.landL || L.tipL), mk('landR', C.Color.fromCssColorString('#fffbe6'), 14, L.landR || L.tipR),
    ...(modelInfo.engines || []).map((e, i) => mk('ab' + i, C.Color.fromCssColorString('#ffb347').withAlpha(0.9), 22, e.p))];
}
// ---------- crash: break-apart debris, fireball, smoke column, splash
function clearFx() { fx.forEach(p => scene.primitives.remove(p)); fx = []; clearDebris(); }
function clearDebris() { debris.forEach(d => { scene.primitives.remove(d.model); if (d.fire) scene.primitives.remove(d.fire); }); debris = []; }
function puffImage() { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return cv; }
const PUFF = puffImage();
function particles(mm, o) { return scene.primitives.add(new C.ParticleSystem({ image: PUFF, modelMatrix: mm, lifetime: o.lifetime ?? 900, loop: o.loop ?? true, ...o,
  updateCallback: (p, dt) => { const up = C.Cartesian3.normalize(p.position, new C.Cartesian3()); C.Cartesian3.multiplyByScalar(up, (o.lift ?? 4) * dt, up); C.Cartesian3.add(p.velocity, up, p.velocity); C.Cartesian3.multiplyByScalar(p.velocity, 1 - (o.drag ?? 0.3) * dt, p.velocity); } })); }
function crashFx() {
  const P = ac.crashPos || ac.pos, pos = new C.Cartesian3(...P), mm = C.Transforms.eastNorthUpToFixedFrame(pos);
  const g = ecefToGeodetic(P), water = (heightAt(g[0] * R2D, g[1] * R2D) ?? 1) - getGeoOffset() < 0.6;
  const v = ac.crashVel || [0, 0, 0], spd = Math.hypot(...v), size = ac.spec.b;
  look.shake = Math.min(3, 0.6 + spd / 60);
  if (water) { // splash: tall white plume + spray ring
    fx.push(particles(mm, { startColor: C.Color.WHITE.withAlpha(0.95), endColor: C.Color.fromCssColorString('#cfe4ee').withAlpha(0), startScale: 2, endScale: 10, minimumParticleLife: 1.5, maximumParticleLife: 4, minimumSpeed: 10, maximumSpeed: 25 + spd * 0.3, imageSize: new C.Cartesian2(size * 0.4, size * 0.4), emissionRate: 0, bursts: [new C.ParticleBurst({ time: 0, minimum: 400, maximum: 600 })], emitter: new C.ConeEmitter(C.Math.toRadians(35)), lifetime: 5, loop: false, lift: -9.8, drag: 0.5 }));
  } else {
    fx.push(particles(mm, { startColor: C.Color.fromCssColorString('#fff2b0'), endColor: C.Color.fromCssColorString('#ff3000').withAlpha(0), startScale: 2, endScale: 7, minimumParticleLife: 0.6, maximumParticleLife: 1.8, minimumSpeed: 12, maximumSpeed: 40 + spd * 0.25, imageSize: new C.Cartesian2(size * 0.35, size * 0.35), emissionRate: 0, bursts: [new C.ParticleBurst({ time: 0, minimum: 500, maximum: 700 })], emitter: new C.SphereEmitter(size / 4), lifetime: 3, loop: false, lift: 6 }));
    // persistent black smoke column drifting with the wind
    fx.push(particles(mm, { startColor: C.Color.fromCssColorString('#2b2724').withAlpha(0.75), endColor: C.Color.fromCssColorString('#6f6a66').withAlpha(0), startScale: 3, endScale: 30, minimumParticleLife: 12, maximumParticleLife: 22, minimumSpeed: 6, maximumSpeed: 12, imageSize: new C.Cartesian2(size * 0.5, size * 0.5), emissionRate: 25, emitter: new C.CircleEmitter(size / 3), lift: 2, drag: 0.15 }));
  }
  // break into pieces: each piece is a copy of the aircraft showing one group of parts
  const s = ac.spec, M = s.model, centers = { front: [M.noseX - M.L * 0.2, 0, 0], rear: [M.noseX - M.L * 0.75, 0, -M.D * 0.3], wingL: [M.wingX - M.root * 0.3, -s.b * 0.28, M.wingZ ?? 0], wingR: [M.wingX - M.root * 0.3, s.b * 0.28, M.wingZ ?? 0] };
  const q0 = ac.crashQ || ac.q, gentle = spd < 25;
  for (const [grp, c] of Object.entries(centers)) {
    if (gentle && grp !== 'front') continue; // slow crash: the airframe stays in one piece
    const names = modelInfo.groups[grp]; if (!names?.length) continue;
    const pw = add(P, qrot(q0, c));
    const rnd = () => (Math.random() - 0.5);
    const up = norm(P), kick = gentle ? 0 : 0.25 + Math.random() * 0.3;
    const dv = add(scl([rnd(), rnd(), rnd()], spd * 0.25 * kick), scl(up, spd * 0.12 * kick + (water ? 0 : 3)));
    const d = { grp, names, c, p: pw, v: add(scl(v, gentle ? 0.4 : 0.55 + Math.random() * 0.2), dv), q: q0.slice(), w: gentle ? [0, 0, 0] : [rnd() * 3, rnd() * 3, rnd() * 3], model: null, water, settled: false };
    C.Model.fromGltfAsync({ url: modelUrl, shadows: C.ShadowMode.ENABLED, forwardAxis: C.Axis.X, upAxis: C.Axis.Y }).then(mdl => { d.model = scene.primitives.add(mdl);
      mdl.readyEvent.addEventListener(() => { for (const n of modelInfo.nodeNames) { const nd = mdl.getNode(n); if (nd) nd.show = names.includes(n); } }); });
    if (!water && (grp.startsWith('wing') || grp === 'front')) d.fire = particles(C.Matrix4.IDENTITY.clone(), { startColor: C.Color.fromCssColorString('#ffd36a').withAlpha(0.95), endColor: C.Color.fromCssColorString('#ff2a00').withAlpha(0), startScale: 1.5, endScale: 5, minimumParticleLife: 0.6, maximumParticleLife: 1.4, minimumSpeed: 2, maximumSpeed: 6, imageSize: new C.Cartesian2(size * 0.12, size * 0.12), emissionRate: 90, emitter: new C.SphereEmitter(size * 0.08), lift: 8 });
    debris.push(d);
  }
  if (model) model.show = false;
  audio.boom();
}
function updateDebris(dt) {
  for (const d of debris) {
    if (!d.settled) {
      d.v = add(d.v, scl(norm(d.p), -9.81 * dt)); d.v = scl(d.v, 1 - 0.08 * dt); d.p = add(d.p, scl(d.v, dt));
      const dq = qmul(d.q, [0, d.w[0], d.w[1], d.w[2]]); d.q = qnorm(d.q.map((x, i) => x + 0.5 * dq[i] * dt));
      const g = ecefToGeodetic(d.p), gh = heightAt(g[0] * R2D, g[1] * R2D) ?? lastGround, pen = gh + (d.water ? -1.5 : 0.6) - g[2];
      if (pen > 0) { const up = norm(d.p); d.p = add(d.p, scl(up, pen)); const vn = dot(d.v, up);
        if (vn < 0) d.v = sub(d.v, scl(up, vn * (d.water ? 1.0 : 1.35))); d.v = scl(d.v, d.water ? 0.9 : 0.82); d.w = scl(d.w, d.water ? 0.9 : 0.75);
        if (Math.hypot(...d.v) < 0.6) { d.settled = true; } }
    }
    if (d.model && d.model.ready) { const F = qrot(d.q, [1, 0, 0]), Lv = qrot(d.q, [0, -1, 0]), U = qrot(d.q, [0, 0, -1]), t = sub(d.p, qrot(d.q, d.c));
      d.model.modelMatrix = C.Matrix4.fromArray([F[0], F[1], F[2], 0, Lv[0], Lv[1], Lv[2], 0, U[0], U[1], U[2], 0, t[0], t[1], t[2], 1]); }
    if (d.fire) d.fire.modelMatrix = C.Transforms.eastNorthUpToFixedFrame(new C.Cartesian3(...d.p));
  }
}
// ---------- input
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return; const k = e.key.toLowerCase(); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab', '/', 'pageup', 'pagedown'].includes(k)) e.preventDefault(); if (e.repeat) return; keys.add(k); onKey(k, e); });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
function onKey(k, e) {
  if (k === 'escape') { if (mapMode) { if (ac) exitMap(); return; } return togglePanel(); }
  if (mapMode) return;
  if (!ac) return; const c = ac.ctl, s = ac.spec; audio.start();
  if (k === 'g' && !s.fixedGear) { if (ac.onGround && c.gear === 1) return toast('Gear lever locked — weight on wheels'); c.gear = c.gear ? 0 : 1; toast(c.gear ? 'Gear DOWN' : 'Gear UP'); }
  if (k === 'f') { c.flaps = Math.min(s.flaps.length - 1, c.flaps + 1); toast(`Flaps ${(s.flapLabels || s.flaps)[c.flaps]}`); }
  if (k === 'v') { c.flaps = Math.max(0, c.flaps - 1); toast(`Flaps ${(s.flapLabels || s.flaps)[c.flaps]}`); }
  if (k === 'p') { c.park = c.park ? 0 : 1; toast(c.park ? 'Parking brake SET' : 'Parking brake RELEASED'); }
  if (k === '/') { c.spoil = c.spoil ? 0 : 1; toast(c.spoil ? 'Speed brakes / spoilers EXTENDED' : 'Spoilers RETRACTED'); }
  if (k === 'c') { const vs = ['cockpit', 'chase', 'orbit', 'flyby']; setView(vs[(vs.indexOf(view) + 1) % vs.length]); }
  if (k === '1') setView('cockpit'); if (k === '2') setView('chase'); if (k === '3') setView('orbit'); if (k === '4') setView('flyby');
  if (k === 'z') { ap.on = !ap.on; if (ap.on) { ap.hdg = Math.round(ac.out.hdg); ap.alt = Math.max(Math.round(ac.out.alt / 100) * 100, ap.alt || 0); if (ac.out.onGround) ap.alt = Math.round((ac.out.alt + 3000) / 100) * 100; ap.mode = 'HDG'; } toast(ap.on ? `Autopilot ON — HDG ${ap.hdg} ALT ${ap.alt}` : 'Autopilot DISCONNECT'); if (!ap.on) audio.say('autopilot'); }
  if (k === 'x') { ap.at = !ap.at; ap.spd = ap.at ? Math.round(ac.out.ias) : null; toast(ap.at ? `Autothrottle SPD ${ap.spd}` : 'Autothrottle OFF'); }
  if (k === 'l') { if (!ap.rwy) return; ap.on = true; ap.mode = 'APPR'; ap.at = true; ap.spd = Math.round(s.Vref + 5); toast(`APPROACH armed — ILS ${ap.rwy.id}, SPD ${ap.spd}`); }
  if (k === 'h' && ap.on) { ap.hdg = Math.round(ac.out.hdg); }
  if (k === 'k') { ac.assist = !ac.assist; toast(ac.assist ? 'Flight assist ON (fly-by-wire rate command, auto-trim)' : 'Flight assist OFF — raw aerodynamics'); }
  if (k === 'r') { spawn(lastLoc()); }
  if (k === 'm') { muted = !muted; toast(muted ? 'Sound off' : 'Sound on'); }
  if (k === 'i') $('#help').classList.toggle('hidden');
  if (k === 'pause' || k === '`') { paused = !paused; toast(paused ? 'Paused' : 'Resumed'); }
  if (ap.on && ap.mode !== 'APPR') { if (k === 'pageup' && e.shiftKey) ap.alt += 1000; if (k === ']') ap.hdg = (ap.hdg + 5) % 360; if (k === '[') ap.hdg = (ap.hdg + 355) % 360; if (k === "'") ap.alt += 500; if (k === ';') ap.alt = Math.max(500, ap.alt - 500); }
  if (ap.at && (k === '.' || k === ',')) ap.spd += k === '.' ? 5 : -5;
}
let _lastLoc = null; function lastLoc() { return _lastLoc || LOCS.find(l => l.id === locSel.value); }
const _spawn = spawn; spawn = async (l) => { _lastLoc = l; return _spawn(l); };
function setView(v) { view = v; look.yaw = 0; look.pitch = 0; if (v === 'flyby') look.flyby = null; toast(`View: ${v}`); }
// mouse look / orbit
let drag = null; const cvs = scene.canvas;
cvs.addEventListener('mousedown', e => drag = [e.clientX, e.clientY]); addEventListener('mouseup', () => drag = null);
addEventListener('mousemove', e => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY];
  if (view === 'cockpit') { look.yaw = clamp(look.yaw + dx * 0.25, -170, 170); look.pitch = clamp(look.pitch - dy * 0.25, -80, 80); } else { look.orbitYaw += dx * 0.3; look.orbitPitch = clamp(look.orbitPitch + dy * 0.3, -80, 85); } });
cvs.addEventListener('dblclick', () => { look.yaw = 0; look.pitch = 0; });
cvs.addEventListener('wheel', e => { if (view === 'cockpit') { cam.frustum.fov = clamp(cam.frustum.fov + e.deltaY * 0.0008, 0.25, 1.6); } else look.dist = clamp(look.dist * (1 + e.deltaY * 0.001), 0.25, 30); e.preventDefault(); }, { passive: false });

// ---------- controls integration
const stick = { e: 0, a: 0, r: 0 };
function readControls(dt) {
  const c = ac.ctl, s = ac.spec, k = keys;
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
  const dz = v => Math.abs(v) < 0.08 ? 0 : v;
  const rate = 2.2, ret = 3.0;
  const tgt = (neg, pos) => (k.has(pos[0]) || k.has(pos[1]) ? 1 : 0) - (k.has(neg[0]) || k.has(neg[1]) ? 1 : 0);
  let te = tgt(['arrowdown', 's'], ['arrowup', 'w']) , ta = tgt(['arrowleft', 'a'], ['arrowright', 'd']), tr = tgt(['q', 'q'], ['e', 'e']);
  const mv = (cur, t) => t ? clamp(cur + t * rate * dt * (Math.sign(t) !== Math.sign(cur) ? 2 : 1), -1, 1) : cur * Math.max(0, 1 - ret * dt);
  stick.e = mv(stick.e, te); stick.a = mv(stick.a, ta); stick.r = mv(stick.r, tr);
  if (pad) { const ax = pad.axes; if (Math.abs(ax[1]) > 0.08 || Math.abs(ax[0]) > 0.08) { stick.e = dz(ax[1]) * -1 * -1; stick.a = dz(ax[0]); }
    if (ax.length > 2) stick.r = dz(ax[2]) || stick.r; const rt = pad.buttons[7]?.value || 0, lt = pad.buttons[6]?.value || 0; if (rt || lt) c.thr = clamp(c.thr + (rt - lt) * dt * 0.6, 0, 1); c.brake = pad.buttons[0]?.pressed ? 1 : c.brake; }
  // stick convention: up arrow / W = nose down (push), down arrow / S = nose up (pull). elev positive = nose down.
  if (!ap.on) { c.elev = stick.e; c.ail = stick.a; }
  c.rud = stick.r;
  if (k.has('shift') || k.has('pageup') || k.has('=') || k.has('+')) c.thr = clamp(c.thr + dt * 0.5, 0, 1);
  if (k.has('control') || k.has('pagedown') || k.has('-')) c.thr = clamp(c.thr - dt * 0.5, 0, 1);
  if (k.has('backspace')) c.thr = 0;
  c.brake = (k.has('b') || k.has(' ')) ? 1 : (pad?.buttons[0]?.pressed ? 1 : 0);
  c.rev = k.has('t') ? 1 : 0; if (c.rev) c.thr = Math.max(c.thr, 0.7);
  if (!ac.assist) { if (k.has('y')) c.trim = clamp(c.trim + dt * 0.12, -1, 1); if (k.has('n')) c.trim = clamp(c.trim - dt * 0.12, -1, 1); }
  // auto ground spoilers + autobrake-ish
  if (s.spoilers && ac.onGround && c.thr < 0.1 && ac.out.gs > 60 && !c.spoil && !ac.wasRolling) { c.spoil = 1; ac.autobrake = true; toast('Spoilers deployed · Autobrake MED'); }
  if (ac.onGround && ac.out.gs > 40) ac.wasRolling = ac.wasRolling || c.thr > 0.5; if (!ac.onGround) ac.wasRolling = false;
  if (ac.autobrake) { if (c.thr > 0.3 || ac.out.gs < 25 || !ac.onGround) ac.autobrake = false; else if (!c.brake) c.brake = 0.45; }
  if (ap.at && ap.spd !== null && !k.has('shift') && !k.has('control')) { const err = ap.spd - ac.out.ias; c.thr = clamp(c.thr + err * 0.06 * dt, 0.02, ac.spec.engines.ab ? 0.95 : 1); }
}
// ---------- autopilot (outer loops -> assisted inner loop)
function autopilot(dt) {
  if (!ap.on) return; const o = ac.out, c = ac.ctl; ac.assist = true;
  if (Math.abs(stick.e) > 0.6 || Math.abs(stick.a) > 0.6) { ap.on = false; toast('Autopilot disconnected by pilot input'); audio.say('autopilot'); return; }
  let hdgCmd = ap.hdg, vsCmd;
  if (ap.mode === 'APPR' && ap.rwy) { const r = ap.rwy; const dist = haversine(o.lat, o.lon, r.la, r.lo), brg = bearing(r.la, r.lo, o.lat, o.lon);
    const xte = Math.sin(angDiff(brg, r.hdg + 180) * D2R) * dist; // +ve right of centreline (looking along approach)
    const along = Math.cos(angDiff(brg, r.hdg + 180) * D2R) * dist;
    hdgCmd = r.hdg + clamp(xte * 0.03, -35, 35) * (along > 0 ? 1 : 0);
    ap.lat = Math.abs(xte) < 150 ? 'LOC*' : 'LOC'; const pathAlt = r.h + Math.tan(3 * D2R) * Math.max(along, 0) + 15, agl = o.agl;
    if (agl < 40 && along < 1500) { vsCmd = -Math.max(60, agl * 3); ap.vert = 'FLARE'; if (agl < 25) ap.spd = 0, c.thr = 0; }
    else { vsCmd = -Math.tan(3 * D2R) * o.gs / 1.944 * 196.85 + clamp((pathAlt - ac.alt) * 3.28 * 4, -800, 800); ap.vert = Math.abs(pathAlt - ac.alt) < 30 ? 'G/S*' : 'G/S'; }
    if (o.onGround) { ap.on = false; ap.at = false; c.thr = 0; c.rev = 0; toast('Touchdown — autopilot off. Brakes: Space, reverse: hold T'); return; }
    if (along < 300 && o.agl < 15) hdgCmd = r.hdg; }
  else vsCmd = ap.vsMode ? ap.vs : clamp((ap.alt - o.alt) * 4, -2200, 2500);
  const bankCmd = clamp(angDiff(hdgCmd, o.hdg) * 1.8, -25, 25);
  c.ail = clamp((bankCmd - o.roll) * 0.05, -0.6, 0.6);
  const fpaCmd = Math.atan2(vsCmd / 196.85, Math.max(o.gs / 1.944, 30)) * R2D;
  c.elev = clamp(-(fpaCmd - o.fpa) * 0.18, -0.5, 0.5);
}
// ---------- camera
const tmpM = new C.Matrix4();
function updateCamera(dt) {
  const q = ac.q, P = ac.pos, F = qrot(q, [1, 0, 0]), Rt = qrot(q, [0, 1, 0]), D = qrot(q, [0, 0, 1]), U = scl(D, -1);
  const upG = norm(P);
  if (view === 'cockpit') { const e = ac.spec.eye; let p = add(P, add(add(scl(F, e[0]), scl(Rt, e[1])), scl(D, e[2])));
    const cy = Math.cos(look.yaw * D2R), sy = Math.sin(look.yaw * D2R), cp = Math.cos(look.pitch * D2R), sp = Math.sin(look.pitch * D2R);
    let dir = add(add(scl(F, cy * cp), scl(Rt, sy * cp)), scl(U, sp)); let up = norm(cross(cross(dir, U), dir));
    // head shake from g / turbulence / ground roll
    const sh = (ac.onGround ? Math.min(ac.out.gs / 160, 1) * 0.004 : 0) + Math.abs((ac.nz || 1) - 1) * 0.0015 + (ac.stallFrac || 0) * 0.02 * (ac.onGround ? 0 : 1) + ac.spoil * Math.min(ac.out.ias / 250, 1) * 0.004; dir = norm(add(dir, [(Math.random() - .5) * sh, (Math.random() - .5) * sh, (Math.random() - .5) * sh]));
    cam.setView({ destination: new C.Cartesian3(...p), orientation: { direction: new C.Cartesian3(...dir), up: new C.Cartesian3(...up) } });
    if (model) model.show = false; return; }
  if (model) model.show = true; cam.frustum.fov = C.Math.toRadians(60);
  const size = Math.max(ac.spec.b, ac.spec.model.L);
  if (view === 'chase') { // spring-follow behind along velocity-ish heading
    const fH = norm(sub(F, scl(upG, dot(F, upG)))); const want = add(add(P, scl(fH, -size * 1.5 * look.dist)), scl(upG, size * 0.35 * look.dist));
    look.cpos = look.cpos ? add(look.cpos, scl(sub(want, look.cpos), Math.min(1, dt * 6))) : want;
    look.cpos = add(look.cpos, scl(ac.vel, 0)); const tgt = add(P, scl(upG, size * 0.1)); const dir = norm(sub(tgt, look.cpos));
    // keep camera at fixed offset relative to moving aircraft to avoid lag at high speed
    const rel = sub(look.cpos, P); look.cpos = add(P, rel);
    cam.setView({ destination: new C.Cartesian3(...look.cpos), orientation: { direction: new C.Cartesian3(...dir), up: new C.Cartesian3(...norm(cross(cross(dir, upG), dir))) } });
  } else if (view === 'orbit') { const g = ecefToGeodetic(P); const enu = C.Transforms.eastNorthUpToFixedFrame(new C.Cartesian3(...P));
    const yaw = (ac.out.hdg + look.orbitYaw) * D2R, pit = look.orbitPitch * D2R, r = size * 1.8 * look.dist;
    const off = new C.Cartesian3(Math.sin(yaw) * Math.cos(pit) * r, Math.cos(yaw) * Math.cos(pit) * r, Math.sin(pit) * r);
    let dest = C.Matrix4.multiplyByPoint(enu, off, new C.Cartesian3()); const dir = norm(sub(P, [dest.x, dest.y, dest.z]));
    cam.setView({ destination: dest, orientation: { direction: new C.Cartesian3(...dir), up: new C.Cartesian3(...norm(cross(cross(dir, upG), dir))) } });
  } else if (view === 'flyby') {
    if (!look.flyby || len3(sub(P, look.flyby)) > size * 40) { const ahead = add(P, scl(norm(ac.vel[0] ? ac.vel : F), Math.max(size * 12, len3(ac.vel) * 4))); look.flyby = add(add(ahead, scl(Rt, size * 1.5)), scl(upG, size * 0.3));
      const g = ecefToGeodetic(look.flyby); const gh = heightAt(g[0] * R2D, g[1] * R2D) ?? 0; if (g[2] < gh + 2) look.flyby = add(look.flyby, scl(upG, gh + 2 - g[2])); }
    const dir = norm(sub(P, look.flyby)); cam.setView({ destination: new C.Cartesian3(...look.flyby), orientation: { direction: new C.Cartesian3(...dir), up: new C.Cartesian3(...norm(cross(cross(dir, upG), dir))) } });
    cam.frustum.fov = clamp(Math.atan(size * 3 / len3(sub(P, look.flyby))), 0.08, 1.1);
  }
  if (look.shake > 0.01) { look.shake *= Math.exp(-dt * 1.2); const k = look.shake * 0.8; cam.move(new C.Cartesian3((Math.random() - .5) * k, (Math.random() - .5) * k, (Math.random() - .5) * k), 1); cam.position = C.Cartesian3.add(cam.position, new C.Cartesian3((Math.random() - .5) * k, (Math.random() - .5) * k, (Math.random() - .5) * k), new C.Cartesian3()); }
  // keep camera above ground
  const cg = C.Cartographic.fromCartesian(cam.position); const gh = heightAt(cg.latitude * R2D, cg.longitude * R2D);
  if (gh !== undefined && cg.height < gh + 1.5) { cg.height = gh + 1.5; cam.position = C.Cartographic.toCartesian(cg); }
}
const len3 = v => Math.hypot(v[0], v[1], v[2]);
// ---------- model pose
let propAng = 0;
const _T = new C.Matrix4(), _R = new C.Matrix3(), _Q = new C.Quaternion(), _ax = new C.Cartesian3();
function setHinge(name, ang) { const h = modelInfo.hinges[name]; if (!h) return; const nd = model.getNode(name); if (!nd) return;
  const o = h.o, a = h.axis; _ax.x = a[0]; _ax.y = -a[2]; _ax.z = a[1];
  C.Quaternion.fromAxisAngle(_ax, ang, _Q); C.Matrix3.fromQuaternion(_Q, _R);
  nd.matrix = C.Matrix4.fromRotationTranslation(_R, new C.Cartesian3(o[0], -o[2], o[1]), _T); }
function updateModel(dt) {
  if (!model || !model.ready || !modelInfo) return;
  if (ac.crashed) { updateDebris(dt); lights.show = false; return; }
  model.show = view !== 'cockpit'; lights.show = true;
  const F = qrot(ac.q, [1, 0, 0]), L = qrot(ac.q, [0, -1, 0]), U = qrot(ac.q, [0, 0, -1]), P = ac.pos;
  const m = model.modelMatrix; // FLU columns
  C.Matrix4.fromArray([F[0], F[1], F[2], 0, L[0], L[1], L[2], 0, U[0], U[1], U[2], 0, P[0], P[1], P[2], 1], 0, m); model.modelMatrix = m;
  const gn = model.getNode('gear'); if (gn) gn.show = ac.gearPos > 0.3;
  const sf = ac.surf || { de: 0, da: 0, dr: 0 }, s = ac.spec, d = D2R;
  const flapMax = s.cat === 'jet' ? 38 : 30;
  setHinge('flapR', ac.flap * flapMax * d); setHinge('flapL', ac.flap * flapMax * d);
  setHinge('ailR', -sf.da * 20 * d + ac.flap * 5 * d); setHinge('ailL', sf.da * 20 * d + ac.flap * 5 * d);
  setHinge('elevR', sf.de * 25 * d); setHinge('elevL', sf.de * 25 * d);
  setHinge('rudder', -sf.dr * 27 * d);
  const sp = ac.spoil * 45 * d; setHinge('spoilR', -(sp + Math.max(0, sf.da) * 25 * d)); setHinge('spoilL', -(sp + Math.max(0, -sf.da) * 25 * d));
  setHinge('elevonR', (sf.de * 18 - sf.da * 15) * d); setHinge('elevonL', (sf.de * 18 + sf.da * 15) * d);
  // lights
  const t = performance.now() / 1000, strobe = (t % 1.2) < 0.06 || ((t - 0.15) % 1.2 + 1.2) % 1.2 < 0.05, beacon = (t % 1.0) < 0.12;
  const landOn = ac.gearPos > 0.5 && ac.out.alt < 10000;
  for (const l of modelInfo.lp) { if (!l.p) { l.prim.show = false; continue; } const w = add(P, qrot(ac.q, l.p)); l.prim.position = new C.Cartesian3(w[0], w[1], w[2]);
    l.prim.show = l.key.startsWith('str') ? strobe : l.key.startsWith('beacon') ? beacon : l.key.startsWith('land') ? landOn : l.key.startsWith('ab') ? (ac.ab || (ac.spec.engines.ab && ac.eng > 0.9 && ac.ctl.thr > 0.96)) : true;
    if (l.key.startsWith('ab')) l.prim.pixelSize = 18 + Math.random() * 10; }
}
// ---------- main loop
let wxTimer = 0, slowTimer = 0, fpsAcc = 0, fpsN = 0;
scene.preUpdate.addEventListener(() => {
  const now = performance.now(); let dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { $('#fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }
  if (!ac || mapMode) return;
  if (!paused) {
    readControls(dt); autopilot(dt);
    env.wind = weather.windNED(); env.turb = weather.turb(); env.dT = (weather.state.tempC ?? 15) - 15;
    const gh = heightAt(ac.lat * R2D, ac.lon * R2D); if (gh !== undefined) lastGround = gh;
    const wasGround = ac.onGround;
    const snap = { pos: ac.pos.slice(), vel: ac.vel.slice(), q: ac.q.slice(), w: ac.w.slice() };
    for (const k of ['thr', 'elev', 'ail', 'rud']) if (!isFinite(ac.ctl[k])) ac.ctl[k] = 0;
    ac.step(dt, env);
    if (!ac.pos.every(isFinite) || !ac.q.every(isFinite)) { console.warn('physics NaN — restored'); Object.assign(ac, snap); ac.w = [0, 0, 0]; }
    if (ac.lastTouch && ac.lastTouch !== lastTouch?.src) { const vs = ac.lastTouch.vs; const a = Math.abs(vs);
      lastTouch = { src: ac.lastTouch, txt: `${Math.round(vs)} fpm  ${a < 120 ? 'BUTTER!' : a < 240 ? 'Smooth' : a < 400 ? 'Firm' : a < 600 ? 'Hard' : 'Very hard'}`, col: a < 240 ? '#3cff9a' : a < 400 ? '#fff' : '#ff6040' };
      toast(`Touchdown: ${lastTouch.txt}`, 5000); audio.thump(a / 400); }
    if (ac.crashed && !crashShown) { crashShown = true; crashFx(); $('#crashWhy').textContent = ac.crashed; $('#crash').classList.remove('hidden'); setView('orbit'); look.dist = 3; }
  }
  updateModel(dt); updateCamera(dt);
  drawHUD($('#hud'), ac.out, ac, ap, { wind: `${String(Math.round(weather.state.windDir)).padStart(3, '0')}°/${Math.round(weather.state.windKt)}kt${weather.state.gustKt > weather.state.windKt + 5 ? ' G' + Math.round(weather.state.gustKt) : ''}`,
    oat: `${Math.round(weather.state.tempC ?? 15)}°C  ${Math.round(weather.state.qnh ?? 1013)} hPa`, lastTouch });
  $('#hud').style.display = view === 'cockpit' || $('#hudAll').checked ? '' : 'none';
  try { audio.update(ac.out, ac, view, muted); } catch (e) { console.warn('audio', e); }
  slowTimer -= dt; if (slowTimer <= 0) { slowTimer = 1; const la = ac.lat * R2D, lo = ac.lon * R2D;
    { const ahead = destPoint(la, lo, ac.out.trk, Math.min(ac.out.gs * 0.514 * 60, 15000)); ensureArea(la, lo, 1); ensureArea(ahead[0], ahead[1], 1); }
    if (buildings.google && buildings.google.show && !ac.crashed) { const nr = airports.near(la, lo, 8)[0]; if (nr) { const rw = airports.runways(nr.a).sort((x, y) => y.Lft - x.Lft)[0]; if (rw) recalibrate((rw.la1 + rw.la2) / 2, (rw.lo1 + rw.lo2) / 2, rw); } }
    airports.update(la, lo); if ($('#bldg').checked) buildings.update(la, lo, ac.out.agl * 0.3048); else buildings.clearOsm();
    weather.update(la, lo, cam.position); airports.updatePapi(cam.position);
    const sunUp = isDay(); airports.setNight(!sunUp);
    $('#status').textContent = `${ac.spec.name} · ${la.toFixed(4)}, ${lo.toFixed(4)} · ${buildings.mode === 'google' ? 'Google 3D' : (buildings.count ? buildings.count.toLocaleString() + ' OSM buildings' : 'buildings loading…')}`; }
  wxTimer -= dt; if (wxTimer <= 0) { wxTimer = 600; if (weather.state.live) weather.fetchLive(ac.lat * R2D, ac.lon * R2D); }
  if (weather.rain) weather.rain.modelMatrix = C.Transforms.eastNorthUpToFixedFrame(cam.position);
});
function isDay() { const sp = C.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(viewer.clock.currentTime); const icrf = C.Transforms.computeIcrfToFixedMatrix(viewer.clock.currentTime); if (!icrf) return true;
  const sun = C.Matrix3.multiplyByVector(icrf, sp, new C.Cartesian3()); return C.Cartesian3.dot(C.Cartesian3.normalize(sun, sun), C.Cartesian3.normalize(new C.Cartesian3(...ac.pos), new C.Cartesian3())) > -0.05; }
// ---------- World map: spinnable globe with every airport; click to fly anywhere
let mapMode = false, dots = null, dotLabels = null, mapSaved = null;
function buildDots() {
  dots = scene.primitives.add(new C.PointPrimitiveCollection()); dotLabels = scene.primitives.add(new C.LabelCollection());
  const col = { 3: C.Color.fromCssColorString('#ff9a3c'), 2: C.Color.fromCssColorString('#ffe066'), 1: C.Color.fromCssColorString('#e8eef5') };
  for (const a of airportsData) { const t = a[3];
    dots.add({ id: { apt: a }, position: C.Cartesian3.fromDegrees(a[5], a[4], 0), pixelSize: t === 3 ? 8 : t === 2 ? 6 : 4, color: col[t], outlineColor: C.Color.BLACK.withAlpha(0.6), outlineWidth: 1,
      distanceDisplayCondition: new C.DistanceDisplayCondition(0, t === 3 ? 4e7 : t === 2 ? 4.5e6 : 9e5), disableDepthTestDistance: 0 });
    if (t === 3) dotLabels.add({ position: C.Cartesian3.fromDegrees(a[5], a[4], 0), text: (a[1] || a[0]) + ' ' + a[7], font: '600 12px system-ui', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE,
      pixelOffset: new C.Cartesian2(8, -8), horizontalOrigin: C.HorizontalOrigin.LEFT, distanceDisplayCondition: new C.DistanceDisplayCondition(0, 2.5e6) }); }
}
function enterMap() {
  if (mapMode) return; mapMode = true; document.body.classList.add('mapmode'); $('#mapUI').classList.remove('hidden'); $('#mapCard').classList.add('hidden');
  if (!dots) buildDots(); dots.show = dotLabels.show = true;
  mapSaved = { google: buildings.google?.show, fov: cam.frustum.fov };
  if (buildings.google) buildings.google.show = false; buildings.prims.forEach(p => p.show = false);
  if (model) model.show = false; if (lights) lights.show = false; airports.labels.show = false;
  cam.frustum.fov = C.Math.toRadians(60);
  const c = scene.screenSpaceCameraController; c.enableInputs = true; c.enableTilt = true; c.minimumZoomDistance = 2000;
  const la = ac ? ac.lat * R2D : -33.9, lo = ac ? ac.lon * R2D : 151.2;
  cam.flyTo({ destination: C.Cartesian3.fromDegrees(lo, la, 6.5e6), duration: 1.8 });
}
function exitMap(spawning) {
  mapMode = false; document.body.classList.remove('mapmode'); $('#mapUI').classList.add('hidden');
  if (dots) dots.show = dotLabels.show = false; airports.labels.show = true;
  if (buildings.google && mapSaved) buildings.google.show = true; buildings.prims.forEach(p => p.show = true);
  scene.screenSpaceCameraController.enableInputs = false; cam.frustum.fov = mapSaved?.fov ?? C.Math.toRadians(60);
  lastT = performance.now(); if (!spawning && ac) paused = false;
}
$('#mapBtn').onclick = () => { audio.start(); enterMap(); }; $('#mapBtn2').onclick = () => { audio.start(); togglePanel(false); enterMap(); };
$('#mapClose').onclick = () => { if (ac) exitMap(); else { exitMap(); togglePanel(true); } };
const pickHandler = new C.ScreenSpaceEventHandler(scene.canvas);
pickHandler.setInputAction(e => { if (!mapMode) return;
  const picked = scene.pick(e.position);
  if (picked && picked.id && picked.id.apt) return showAirportCard(picked.id.apt);
  const ray = cam.getPickRay(e.position), hit = scene.globe.pick(ray, scene) || cam.pickEllipsoid(e.position);
  if (!hit) return; const cg = C.Cartographic.fromCartesian(hit); showPlaceCard(cg.latitude * R2D, cg.longitude * R2D);
}, C.ScreenSpaceEventType.LEFT_CLICK);
function card(html) { const c = $('#mapCard'); c.innerHTML = html; c.classList.remove('hidden'); }
function showAirportCard(a) {
  const rws = airports.runways(a), elev = Math.round(a[6]);
  const kind = { 3: 'Major airport', 2: 'Regional airport', 1: 'Small airfield' }[a[3]];
  let h = `<h3>${a[2]}</h3><div class="meta">${a[0]}${a[1] ? ' / ' + a[1] : ''} · ${a[7] || ''} ${a[8]} · ${kind} · elev ${elev.toLocaleString()} ft</div>`;
  const spec = byId(acSel.value);
  h += `<div class="lbl">Aircraft</div><div class="meta" style="margin:2px 0 0">${spec.name} — change in Menu</div>`;
  if (!rws.length) h += '<div class="meta">No runway data for this airport.</div>';
  else { const ends = []; for (const r of rws) ends.push([r.id1, r.Lft, r.paved], [r.id2, r.Lft, r.paved]);
    h += '<div class="lbl">Take off from runway</div><div class="rw">' + ends.map(([id, L, p]) => `<button class="btn primary" data-go="rwy" data-r="${id}">${id} <span style="opacity:.7">${Math.round(L).toLocaleString()} ft${p ? '' : ' · grass/dirt'}</span></button>`).join('') + '</div>';
    h += '<div class="lbl">Start on final approach (10 nm)</div><div class="rw">' + ends.map(([id]) => `<button class="btn" data-go="app" data-r="${id}">${id}</button>`).join('') + '</div>';
    const longest = rws.reduce((m, r) => Math.max(m, r.Lft), 0);
    if (longest < 6000 && spec.cat === 'jet' && spec.mass > 50000) h += `<div class="meta" style="color:#ffb000;margin-top:8px">⚠ Longest runway is ${Math.round(longest).toLocaleString()} ft — short for a ${spec.name}.</div>`; }
  card(h);
  $('#mapCard').querySelectorAll('[data-go]').forEach(b => b.onclick = () => spawn(b.dataset.go === 'rwy' ? { apt: a[0], rwy: b.dataset.r } : { apt: a[0], rwy: b.dataset.r, final: 10 }));
  cam.flyTo({ destination: C.Cartesian3.fromDegrees(a[5], a[4] - 0.06, 9000), orientation: { heading: 0, pitch: C.Math.toRadians(-55), roll: 0 }, duration: 1.6 });
}
function showPlaceCard(la, lo) {
  const near = airports.near(la, lo, 120).slice(0, 3);
  let h = `<h3>${Math.abs(la).toFixed(3)}°${la < 0 ? 'S' : 'N'}, ${Math.abs(lo).toFixed(3)}°${lo < 0 ? 'W' : 'E'}</h3><div class="meta">Start in the air here, heading north</div>`;
  h += '<div class="rw">' + [[1500, 'Low · 1,500 ft'], [5000, '5,000 ft'], [12000, '12,000 ft'], [36000, 'Cruise · FL360']].map(([ft, t]) => `<button class="btn ${ft === 5000 ? 'primary' : ''}" data-ft="${ft}">${t}</button>`).join('') + '</div>';
  if (near.length) h += '<div class="lbl">Nearest airports</div>' + near.map(({ a, d }) => `<div class="rw"><button class="btn" data-apt="${a[0]}">${a[0]} · ${a[2]} <span style="opacity:.6">${(d / 1852).toFixed(0)} nm</span></button></div>`).join('');
  card(h);
  $('#mapCard').querySelectorAll('[data-ft]').forEach(b => b.onclick = () => { const ft = +b.dataset.ft, spec = byId(acSel.value);
    const kt = ft >= 30000 ? Math.min(spec.Vne * 1.6, 480) : Math.max(spec.Vref * 1.5, Math.min(250, spec.Vne * 0.8)); spawn({ air: [la, lo, ft, 0, kt], agl: ft < 20000 }); });
  $('#mapCard').querySelectorAll('[data-apt]').forEach(b => b.onclick = () => showAirportCard(airports.find(b.dataset.apt)));
}
$('#mapSearch').oninput = e => { const q = e.target.value.trim(), box = $('#mapRes'); box.innerHTML = ''; if (q.length < 2) return;
  airports.search(q).slice(0, 20).forEach(a => { const d = document.createElement('div'); d.textContent = `${a[0]}${a[1] ? ' (' + a[1] + ')' : ''} — ${a[2]}, ${a[7] || ''} ${a[8]}`; d.onclick = () => { box.innerHTML = ''; showAirportCard(a); }; box.appendChild(d); }); };
// initial view: Sydney from above
cam.setView({ destination: C.Cartesian3.fromDegrees(151.19, -33.99, 6000), orientation: { heading: C.Math.toRadians(10), pitch: C.Math.toRadians(-25), roll: 0 } });
$('#loading').classList.add('hidden');
weather.fetchLive(-33.94, 151.18);
{ let k = localStorage.gkey; if (!k) { try { k = (await import('../config.js?' + Date.now())).GOOGLE_KEY; } catch (_) {} }
  if (k) buildings.enableGoogle(k).then(ok => { airports.setGoogle(ok); toast(ok ? 'Google Photorealistic 3D enabled' : 'Google 3D failed — check the key and that Map Tiles API is enabled', 6000); if (ok) $('#bldg').checked = false; }); }

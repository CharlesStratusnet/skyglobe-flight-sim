// Procedural aircraft meshes -> glTF (data URI). Body frame FRD; glTF frame = (x, -z, y).
class Mesh { constructor() { this.parts = {}; }
  tri(mat, a, b, c) { (this.parts[mat] ||= []).push(a, b, c); }
  quad(mat, a, b, c, d) { this.tri(mat, a, b, c); this.tri(mat, a, c, d); } }
const lerp = (a, b, t) => a + (b - a) * t;
function loft(m, mat, secs, seg = 20, matFn) { // secs: [x, ry, rz, zc]
  for (let i = 0; i < secs.length - 1; i++) { const A = secs[i], B = secs[i + 1];
    for (let k = 0; k < seg; k++) { const t0 = k / seg * 2 * Math.PI, t1 = (k + 1) / seg * 2 * Math.PI;
      const P = (S, t) => [S[0], Math.sin(t) * S[1], S[3] - Math.cos(t) * S[2]];
      const mm = matFn ? matFn(i, k, seg, A, B) : mat;
      m.quad(mm, P(A, t0), P(B, t0), P(B, t1), P(A, t1)); } }
}
function wing(m, mat, o) { // o: x (LE root), y0, y1, z, root, tip, sweep(deg LE), dih(deg), th (rel), vertical, sign
  const prof = [[0, 0], [0.03, -0.5], [0.15, -0.95], [0.35, -1], [0.65, -0.7], [1, -0.05], [1, 0.05], [0.65, 0.35], [0.35, 0.5], [0.15, 0.45], [0.03, 0.3]];
  const span = o.y1 - o.y0, tw = Math.tan((o.sweep || 0) * Math.PI / 180), td = Math.tan((o.dih || 0) * Math.PI / 180);
  const sec = (s, ch) => { const yy = o.y0 + s * span, xle = o.x - s * span * tw, zz = o.z - s * span * td;
    return prof.map(([u, v]) => { const px = xle - u * ch, pz = zz + v * ch * (o.th || 0.12) * 0.5;
      return o.vertical ? [px, (v * ch * (o.th || 0.1)) * 0.5, o.z - yy] : [px, yy * (o.sign || 1), pz]; }); };
  const A = sec(0, o.root), B = sec(1, o.tip), n = prof.length, flip = (o.sign || 1) < 0 && !o.vertical;
  for (let k = 0; k < n; k++) { const k2 = (k + 1) % n;
    if (flip) m.quad(mat, A[k], A[k2], B[k2], B[k]); else m.quad(mat, A[k], B[k], B[k2], A[k2]); }
  for (let k = 1; k < n - 1; k++) { if (flip) { m.tri(mat, B[0], B[k + 1], B[k]); m.tri(mat, A[0], A[k], A[k + 1]); } else { m.tri(mat, B[0], B[k], B[k + 1]); m.tri(mat, A[0], A[k + 1], A[k]); } }
}
function cyl(m, mat, x0, x1, y, z, r0, r1, seg = 16) { loft(m, mat, [[x0, r0 * 0.6, r0 * 0.6, z], [x0 - 0.0001, r0, r0, z], [x1, r1, r1, z], [x1 - 0.0001, r1 * 0.5, r1 * 0.5, z]].map(s => s), seg);
  // shift y
  const arr = m.parts[mat]; for (let i = arr.length - seg * 3 * 6; i < arr.length; i++) arr[i] = [arr[i][0], arr[i][1] + y, arr[i][2]]; }
function box(m, mat, c, s) { const [x, y, z] = c, [a, b, d] = s.map(v => v / 2);
  const P = [[x + a, y - b, z - d], [x + a, y + b, z - d], [x + a, y + b, z + d], [x + a, y - b, z + d], [x - a, y - b, z - d], [x - a, y + b, z - d], [x - a, y + b, z + d], [x - a, y - b, z + d]];
  [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0], [3, 2, 6, 7]].forEach(f => m.quad(mat, P[f[0]], P[f[1]], P[f[2]], P[f[3]])); }

export function buildAircraft(spec) {
  const M = spec.model, body = new Mesh(), prop = new Mesh(), gear = new Mesh();
  const L = M.L, R = M.D / 2, nx = M.noseX, tx = nx - L;
  // fuselage profile
  const secs = []; const N = 26;
  for (let i = 0; i <= N; i++) { const t = i / N; const x = nx - t * L; let r;
    if (spec.id === 'concorde') r = t < 0.15 ? Math.pow(t / 0.15, 0.6) : t > 0.85 ? Math.max(0.15, 1 - (t - 0.85) / 0.15 * 0.8) : 1;
    else if (spec.cat === 'jet' && spec.id !== 'f16') r = t < 0.12 ? Math.sqrt(1 - (1 - t / 0.12) ** 2) : t > 0.72 ? 1 - Math.pow((t - 0.72) / 0.28, 1.6) * 0.8 : 1;
    else r = t < 0.1 ? 0.35 + 0.65 * Math.sqrt(t / 0.1) : t > 0.45 ? 1 - Math.pow((t - 0.45) / 0.55, 1.2) * 0.8 : 1;
    let zc = 0, rz = r * R; if (spec.cat === 'jet' && t > 0.72) zc = -(t - 0.72) / 0.28 * R * 0.55;
    if (M.hump && t > 0.06 && t < 0.38) { rz *= 1 + 0.35 * Math.sin((t - 0.06) / 0.32 * Math.PI); zc -= R * 0.3 * Math.sin((t - 0.06) / 0.32 * Math.PI); }
    secs.push([x, Math.max(r * R, 0.02), Math.max(rz, 0.02), zc]); }
  const win = spec.cat === 'jet' && spec.id !== 'f16';
  loft(body, 'paint', secs, 24, (i, k, seg, A) => {
    const t = i / N, ang = (k + 0.5) / seg; // ang 0 = bottom
    if (t < 0.09 && t > 0.03 && ang > 0.33 && ang < 0.67 && spec.id !== 'f16') return 'glass';
    if (win && t > 0.12 && t < 0.78 && (Math.abs(ang - 0.36) < 0.02 || Math.abs(ang - 0.64) < 0.02)) return 'glass';
    if (ang < 0.25 || ang > 0.75) return 'paint';
    if (t > 0.7) return 'stripe';
    return Math.abs(ang - 0.5) > 0.12 && Math.abs(ang - 0.5) < 0.16 ? 'stripe' : 'paint'; });
  if (M.canopy) loft(body, 'glass', [[nx - 1.8, 0.05, 0.05, -R], [nx - 2.4, 0.4, 0.45, -R], [nx - 4.2, 0.42, 0.45, -R], [nx - 5.6, 0.05, 0.05, -R * 0.9]], 14);
  if (!win && spec.id !== 'f16' && spec.cat !== 'glider') loft(body, 'glass', [[nx - L * 0.12, R * 0.9, R * 0.5, -R * 0.55], [nx - L * 0.2, R * 0.95, R * 0.55, -R * 0.6], [nx - L * 0.3, R * 0.9, R * 0.45, -R * 0.55]], 16);
  if (spec.cat === 'glider') loft(body, 'glass', [[nx - 0.6, 0.05, 0.05, -R * 0.5], [nx - 1.2, 0.32, 0.35, -R * 0.6], [nx - 2.8, 0.34, 0.35, -R * 0.6], [nx - 3.6, 0.05, 0.05, -R * 0.6]], 14);
  // wings
  const wx = M.wingX + M.root * 0.4, wz = M.hiWing ? -R * 0.95 : (M.wingZ || R * 0.5);
  if (M.delta) { for (const sg of [1, -1]) wing(body, 'paint', { x: nx - L * 0.38, y0: 0, y1: spec.b / 2, z: R * 0.4, root: 32, tip: 2, sweep: 58, dih: 0, th: 0.04, sign: sg }); }
  else for (const sg of [1, -1]) wing(body, 'paint', { x: wx, y0: R * 0.3, y1: spec.b / 2, z: wz, root: M.root, tip: M.tip, sweep: M.sweep, dih: M.dihedral, th: spec.cat === 'jet' ? 0.11 : 0.14, sign: sg });
  if (M.hiWing) for (const sg of [1, -1]) box(body, 'paint', [wx - 0.5, sg * spec.b * 0.17, -R * 0.2], [0.12, 0.06, R * 1.6]);
  // tail
  const htz = M.tTail ? -R - M.vh * 0.95 : (spec.cat === 'jet' ? -R * 0.2 : -R * 0.1);
  if (M.hspan) for (const sg of [1, -1]) wing(body, 'paint', { x: tx + M.hchord * 1.35 + (M.tTail ? -M.vh * 0.4 : 0), y0: 0.1, y1: M.hspan / 2, z: htz, root: M.hchord, tip: M.hchord * 0.55, sweep: M.sweep ? M.sweep + 5 : 5, dih: spec.cat === 'jet' ? 6 : 0, th: 0.1, sign: sg });
  wing(body, 'stripe', { x: tx + M.vh * 1.25 + (spec.id === 'concorde' ? 8 : 0), y0: R * 0.5, y1: M.vh + R * 0.5, z: 0, root: M.vh * 1.1 + (spec.id === 'concorde' ? 6 : 0), tip: M.vh * 0.5, sweep: M.sweep ? M.sweep + 10 : 30, vertical: true, th: 0.12 });
  // engines
  const engNodes = [];
  if (M.eng === 'podjet') for (const y of M.engY) for (const sg of [1, -1]) {
    const ex = wx - y * Math.tan((M.sweep || 0) * Math.PI / 180) + M.engL * 0.55, ez = wz + M.engD * 0.65 - y * Math.tan(M.dihedral * Math.PI / 180);
    cyl(body, 'metal', ex, ex - M.engL, sg * y, ez, M.engD / 2, M.engD * 0.36);
    box(body, 'paint', [ex - M.engL * 0.5, sg * y, ez - M.engD * 0.55], [M.engL * 0.7, 0.25, M.engD * 0.5]);
    loft(body, 'dark', [[ex + 0.01, 0.01, 0.01, ez], [ex + 0.0, M.engD * 0.46, M.engD * 0.46, ez]].map(s => s), 16); const a = body.parts.dark; for (let i = a.length - 16 * 6; i < a.length; i++) a[i] = [a[i][0], a[i][1] + sg * y, a[i][2]]; }
  if (M.eng === 'concorde') for (const sg of [1, -1]) { box(body, 'metal', [nx - L * 0.72, sg * 2.6, R + 0.7], [11, 2.8, 1.3]); }
  if (M.eng === 'internal') { box(body, 'metal', [nx - 6, 0, R * 0.9], [3, 1.0, 1.0]); cyl(body, 'dark', tx + 1.2, tx - 0.3, 0, 0, 0.55, 0.5); }
  if (M.eng === 'nose') { prop.x = nx + 0.15; prop.y = 0; prop.z = 0; }
  if (M.eng === 'wingprop') for (const y of M.engY) for (const sg of [1, -1]) {
    cyl(body, 'paint', wx + 2.6, wx - 2.0, sg * y, wz + (M.hiWing ? 0.25 : 0.15), 0.45, 0.25); engNodes.push([wx + 2.7, sg * y, wz + (M.hiWing ? 0.25 : 0.15)]); }
  // propeller (blades, local around origin; nodes positioned)
  const pR = (spec.engines.propD || 2) / 2;
  if (spec.engines.propD) { for (let i = 0; i < 3; i++) { const a = i * 2 * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a);
      const P = (r, w, d) => [d, r * ca - w * sa, r * sa + w * ca];
      prop.quad('prop', P(0.1, -0.06, 0.02), P(pR, -0.04, 0.0), P(pR, 0.04, 0.0), P(0.1, 0.07, -0.02));
      prop.quad('prop', P(0.1, 0.07, -0.02), P(pR, 0.04, 0.0), P(pR, -0.04, 0.0), P(0.1, -0.06, 0.02)); }
    loft(prop, 'spinner', [[0.35, 0.02, 0.02, 0], [0.2, 0.15, 0.15, 0], [-0.05, 0.2, 0.2, 0]], 12); }
  // gear
  for (const g of spec.gear) { if (spec.cat === 'glider' && Math.abs(g.p[1]) > 2) continue;
    const [x, y, z] = g.p, rw = spec.cat === 'jet' ? (spec.mass > 100000 ? 0.62 : 0.5) : 0.22;
    box(gear, 'metal', [x, y, (z - rw) / 2 + 0.1], [0.14, 0.14, Math.max(z - rw - 0.1, 0.1)]);
    const pairs = spec.cat === 'jet' && !g.steer ? [-0.4, 0.4] : [0];
    for (const dy of pairs) loft(gear, 'tire', [[x + rw, 0.06, 0.06, z - rw], [x + rw * 0.7, 0.13, rw * 0.7, z - rw], [x, 0.14, rw, z - rw], [x - rw * 0.7, 0.13, rw * 0.7, z - rw], [x - rw, 0.06, 0.06, z - rw]].map(s => [s[0], s[1], s[2], s[3]]), 12);
    // fix tire y positions
    const a = gear.parts.tire; const cnt = pairs.length * 4 * 12 * 6; for (let i = a.length - cnt, j = 0; i < a.length; i++, j++) { const dy = pairs[Math.floor(j / (4 * 12 * 6))]; a[i] = [a[i][0], a[i][1] + y + dy, a[i][2]]; } }
  const mats = { paint: [...M.color, 1], stripe: [...M.stripe, 1], glass: [0.08, 0.1, 0.14, 1], metal: [0.72, 0.73, 0.75, 1], dark: [0.12, 0.12, 0.13, 1], tire: [0.06, 0.06, 0.06, 1], prop: [0.1, 0.1, 0.1, 1], spinner: [...M.stripe, 1] };
  const props = M.eng === 'nose' ? [[nx + 0.15, 0, 0]] : engNodes;
  return toGltf({ body, gear, prop }, mats, props);
}

function toGltf(meshes, mats, propPos) {
  const matNames = Object.keys(mats), bufs = [], accessors = [], views = [], gltfMeshes = []; let off = 0;
  const pushBuf = (arr, target) => { const b = new Uint8Array(arr.buffer); bufs.push(b); const pad = (4 - b.length % 4) % 4; if (pad) bufs.push(new Uint8Array(pad));
    views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); off += b.length + pad; return views.length - 1; };
  const meshIdx = {};
  for (const [mname, mesh] of Object.entries(meshes)) {
    const prims = [];
    for (const [mat, pts] of Object.entries(mesh.parts)) { if (!pts.length) continue;
      const n = pts.length, P = new Float32Array(n * 3), Nn = new Float32Array(n * 3); const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (let i = 0; i < n; i += 3) { const g = [pts[i], pts[i + 1], pts[i + 2]].map(p => [p[0], -p[2], p[1]]);
        const u = [g[1][0] - g[0][0], g[1][1] - g[0][1], g[1][2] - g[0][2]], v = [g[2][0] - g[0][0], g[2][1] - g[0][1], g[2][2] - g[0][2]];
        let nr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...nr) || 1; nr = nr.map(c => -c / l);
        for (let j = 0; j < 3; j++) { for (let c = 0; c < 3; c++) { P[(i + j) * 3 + c] = g[j][c]; Nn[(i + j) * 3 + c] = nr[c]; mn[c] = Math.min(mn[c], g[j][c]); mx[c] = Math.max(mx[c], g[j][c]); } } }
      const pv = pushBuf(P, 34962), nv = pushBuf(Nn, 34962);
      accessors.push({ bufferView: pv, componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx }); const pa = accessors.length - 1;
      accessors.push({ bufferView: nv, componentType: 5126, count: n, type: 'VEC3' }); const na = accessors.length - 1;
      prims.push({ attributes: { POSITION: pa, NORMAL: na }, material: matNames.indexOf(mat) }); }
    if (prims.length) { gltfMeshes.push({ primitives: prims }); meshIdx[mname] = gltfMeshes.length - 1; }
  }
  const nodes = [{ name: 'root', children: [] }];
  const addNode = (nd) => { nodes.push(nd); nodes[0].children.push(nodes.length - 1); };
  addNode({ name: 'body', mesh: meshIdx.body });
  if (meshIdx.gear !== undefined) addNode({ name: 'gear', mesh: meshIdx.gear });
  if (meshIdx.prop !== undefined) propPos.forEach((p, i) => addNode({ name: 'prop' + i, mesh: meshIdx.prop, translation: [p[0], -p[2], p[1]] }));
  const total = new Uint8Array(off); let o = 0; for (const b of bufs) { total.set(b, o); o += b.length; }
  let bin = ''; for (let i = 0; i < total.length; i += 0x8000) bin += String.fromCharCode.apply(null, total.subarray(i, i + 0x8000));
  const gltf = { asset: { version: '2.0', generator: 'skyglobe' }, scene: 0, scenes: [{ nodes: [0] }], nodes, meshes: gltfMeshes, accessors, bufferViews: views,
    buffers: [{ byteLength: off, uri: 'data:application/octet-stream;base64,' + btoa(bin) }],
    materials: matNames.map(n => ({ name: n, pbrMetallicRoughness: { baseColorFactor: mats[n], metallicFactor: n === 'metal' ? 0.8 : n === 'glass' ? 0.3 : 0.15, roughnessFactor: n === 'glass' ? 0.1 : n === 'metal' ? 0.35 : 0.45 }, doubleSided: true })) };
  return URL.createObjectURL(new Blob([JSON.stringify(gltf)], { type: 'model/gltf+json' }));
}

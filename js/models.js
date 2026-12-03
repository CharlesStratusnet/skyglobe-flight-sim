// Procedural aircraft meshes -> glTF with animated control surfaces, smooth shading and break-apart groups.
// Geometry is authored in the body frame FRD (x fwd, y right, z down), metres, origin at CG.
// glTF frame = (x, -z, y); Cesium loads it with forwardAxis X, upAxis Y.
const D2R = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s], lerp3 = (a, b, t) => add(a, scl(sub(b, a), t));
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

class Builder {
  constructor() { this.nodes = {}; this.el = 0; }
  begin(ref) { this.el++; this.ref = ref || null; this.cur = []; return this; }
  tri(node, mat, a, b, c, uv) { const n = (this.nodes[node] ||= { origin: [0, 0, 0], prims: {} }); (n.prims[mat] ||= []).push({ a, b, c, el: this.el, uv }); this.cur.push([node, mat, n.prims[mat].length - 1]); }
  quad(node, mat, a, b, c, d, q) { this.tri(node, mat, a, b, c, q && [q[0], q[1], q[2]]); this.tri(node, mat, a, c, d, q && [q[0], q[2], q[3]]); }
  end() { // orient triangles of this element outward from its reference point (default: centroid)
    let ref = this.ref; if (!ref) { let s = [0, 0, 0], k = 0; for (const [n, m, i] of this.cur) { const t = this.nodes[n].prims[m][i]; s = add(s, add(t.a, add(t.b, t.c))); k += 3; } ref = scl(s, 1 / k); }
    for (const [n, m, i] of this.cur) { const t = this.nodes[n].prims[m][i]; const nr = cross(sub(t.b, t.a), sub(t.c, t.a)); const cen = scl(add(t.a, add(t.b, t.c)), 1 / 3);
      const r = typeof ref === 'function' ? ref(cen) : ref; if (dot(nr, sub(cen, r)) < 0) { const tmp = t.b; t.b = t.c; t.c = tmp; if (t.uv) { const u = t.uv[1]; t.uv[1] = t.uv[2]; t.uv[2] = u; } } }
  }
}
// NACA 4-digit symmetric half-thickness (fraction of chord)
const naca = (u, t) => 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
// generic lifting panel. rootLE/tipLE body points; chord runs along -x; thick = unit thickness direction ("up" side)
function panel(B, node, mat, o) {
  const { rootLE, tipLE, rootCh, tipCh, thick, th = 0.12, c0 = 0, c1 = 1, s0 = 0, s1 = 1, nU = 9, nS = 1, chordDir = [-1, 0, 0] } = o;
  B.begin(o.ref);
  const us = []; for (let i = 0; i <= nU; i++) us.push(c0 + (c1 - c0) * (0.5 - 0.5 * Math.cos(Math.PI * i / nU)));
  const uvU = us.concat(us.slice().reverse());
  const sec = s => { const le = lerp3(rootLE, tipLE, s), ch = rootCh + (tipCh - rootCh) * s, top = [], bot = [];
    for (const u of us) { const base = add(le, scl(chordDir, u * ch)), h = Math.max(naca(Math.min(u, 0.9999), th), 0.0015) * ch;
      top.push(add(base, scl(thick, h))); bot.push(add(base, scl(thick, -h))); }
    return top.concat(bot.reverse()); };
  let A = sec(s0), sa = s0; const n = A.length;
  for (let k = 1; k <= nS; k++) { const sb = s0 + (s1 - s0) * k / nS, Bs = sec(sb);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; B.quad(node, mat, A[i], Bs[i], Bs[j], A[j], [[uvU[i], sa], [uvU[i], sb], [uvU[j], sb], [uvU[j], sa]]); } A = Bs; sa = sb; }
  const capS = sec(s0), capE = A; for (let i = 1; i < n - 1; i++) { B.tri(node, mat, capS[0], capS[i], capS[i + 1]); B.tri(node, mat, capE[0], capE[i + 1], capE[i]); }
  B.end();
}
// lofted body of revolution with elliptic sections [x, ry, rz, zc, yc]
function loft(B, nodeFn, matFn, secs, seg = 28, ref) {
  B.begin(ref || (p => [p[0], secs[0][4] || 0, interpZ(secs, p[0])]));
  const P = (S, a) => [S[0], (S[4] || 0) + Math.sin(a) * S[1], S[3] + Math.cos(a) * S[2]]; // a=0 bottom
  for (let i = 0; i < secs.length - 1; i++) for (let k = 0; k < seg; k++) { const a0 = k / seg * 2 * Math.PI, a1 = (k + 1) / seg * 2 * Math.PI;
    const node = nodeFn(i), mat = matFn(i, (k + 0.5) / seg);
    const u0 = i / (secs.length - 1), u1 = (i + 1) / (secs.length - 1), v0 = k / seg, v1 = (k + 1) / seg;
    B.quad(node, mat, P(secs[i], a0), P(secs[i + 1], a0), P(secs[i + 1], a1), P(secs[i], a1), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); }
  B.end();
}
function interpZ(secs, x) { for (let i = 0; i < secs.length - 1; i++) { const a = secs[i], b = secs[i + 1]; if ((x <= a[0] && x >= b[0]) || (x >= a[0] && x <= b[0])) { const t = (x - a[0]) / ((b[0] - a[0]) || 1); return a[3] + (b[3] - a[3]) * t; } } return secs[0][3]; }
function box(B, node, mat, c, s) { const [x, y, z] = c, [a, b, d] = s.map(v => v / 2);
  const P = [[x + a, y - b, z - d], [x + a, y + b, z - d], [x + a, y + b, z + d], [x + a, y - b, z + d], [x - a, y - b, z - d], [x - a, y + b, z - d], [x - a, y + b, z + d], [x - a, y - b, z + d]];
  B.begin(c); [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0], [3, 2, 6, 7]].forEach(f => B.quad(node, mat, P[f[0]], P[f[1]], P[f[2]], P[f[3]])); B.end(); }
function disc(B, node, mat, c, r, seg = 24, axis = 'x') { B.begin(add(c, [-1, 0, 0])); for (let k = 0; k < seg; k++) { const a0 = k / seg * 2 * Math.PI, a1 = (k + 1) / seg * 2 * Math.PI;
  B.tri(node, mat, c, add(c, [0, Math.sin(a0) * r, Math.cos(a0) * r]), add(c, [0, Math.sin(a1) * r, Math.cos(a1) * r])); } B.end(); }

export function buildAircraft(spec, liveryId) {
  const LV = LIVERIES.find(l => l.id === liveryId) || LIVERIES[0];
  const M = spec.model, B = new Builder(), info = { hinges: {}, groups: {}, lights: {}, delta: !!M.delta };
  const L = M.L, R = M.D / 2, nx = M.noseX, tx = nx - L, fighter = spec.id === 'f35', conc = spec.id === 'concorde';
  // ---------------- fuselage
  const N = 60, secs = [];
  for (let i = 0; i <= N; i++) { const t = i / N, x = nx - t * L; let r, zc = 0, ry, rz;
    if (conc) { r = t < 0.22 ? Math.pow(t / 0.22, 0.75) : t > 0.86 ? 1 - (t - 0.86) / 0.14 * 0.75 : 1; ry = r * R * 0.95; rz = r * R * 1.08; zc = t < 0.22 ? R * 0.1 * (1 - t / 0.22) : 0; }
    else if (fighter) { r = t < 0.25 ? Math.pow(t / 0.25, 0.7) : t > 0.9 ? 1 - (t - 0.9) / 0.1 * 0.35 : 1; ry = r * R * (t > 0.2 && t < 0.85 ? 1.35 : 1.0); rz = r * R * 0.8; zc = t < 0.25 ? R * 0.15 * (1 - t / 0.25) : 0; }
    else { const nose = 0.105 * (M.hump ? 1.15 : 1), tail = M.dd ? 0.78 : 0.75;
      r = t < nose ? Math.pow(Math.sin(Math.min(1, t / nose) * Math.PI / 2), 0.62) : t > tail ? 1 - Math.pow((t - tail) / (1 - tail), 1.35) * 0.9 : 1;
      ry = Math.max(r, 0.02) * R; rz = Math.max(r, 0.02) * R * (M.dd ? 1.18 : 1.0);
      zc = t < nose ? R * 0.18 * Math.pow(1 - t / nose, 1.5) : t > tail ? -Math.pow((t - tail) / (1 - tail), 1.2) * R * 0.62 : 0;
      if (M.hump && t > 0.03 && t < 0.36) { const h = Math.sin(Math.min(1, (t - 0.03) / 0.33) * Math.PI) ** 0.6 * (t < 0.2 ? 1 : 1 - (t - 0.2) / 0.16 * 0.8); rz += R * 0.33 * h; zc -= R * 0.33 * h; } }
    secs.push([x, Math.max(ry ?? r * R, 0.03), Math.max(rz ?? r * R, 0.03), zc, 0]); }
  const split = Math.round(N * (fighter ? 0.4 : 0.42));
  const glassCockpit = (t, ang) => !fighter && t > 0.035 && t < 0.085 && ang > 0.62 && ang < 0.87 && !(Math.abs(ang - 0.75) < 0.006);
  const tex = !fighter && typeof document !== 'undefined';
  loft(B, i => i < split ? 'fuseF' : 'fuseR', (i, ang) => { const t = i / N; const side = Math.abs(ang - 0.5); // 0 bottom .. 0.5 top
      if (tex) return 'skin';
      if (glassCockpit(t, Math.abs(ang - 0.5) + 0.5) || glassCockpit(t, 1 - Math.abs(ang - 0.5) + 0)) return 'glass';
      if (side < 0.2 && !fighter && !conc) return 'belly';
      if (t > 0.78 && side > 0.3) return 'livery';
      if (!fighter && !conc && side > 0.27 && side < 0.29 && t > 0.1 && t < 0.78) return 'cheat';
      return 'paint'; }, secs, 48);
  // cockpit windscreen panes (raised slightly)
  const rAt = x => { for (let i = 0; i < N; i++) if (x <= secs[i][0] && x >= secs[i + 1][0]) { const a = secs[i], b = secs[i + 1], f = (x - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; } return [0.1, 0.1, 0]; };
  const onHull = (x, ang, off = 0.012) => { const [ry, rz, zc] = rAt(x); return [x, Math.sin(ang) * (ry + off), zc + Math.cos(ang) * (rz + off)]; };
  if (!fighter) { const x0 = nx - L * 0.045, x1 = nx - L * 0.083;
    const panes = conc ? [[-0.5, -0.12], [0.12, 0.5]] : [[-0.62, -0.38], [-0.34, -0.06], [0.06, 0.34], [0.38, 0.62]];
    for (const [a0, a1] of panes) { const A0 = Math.PI + a0, A1 = Math.PI + a1; B.begin([nx - L * 0.06, 0, rAt(nx - L * 0.06)[2]]);
      const zTop = 0.62, zBot = 0.82; // fraction of radius below top
      const P = (x, a, f) => { const [ry, rz, zc] = rAt(x); const ang = a; return [x, Math.sin(ang) * (ry + 0.02), zc - rz * (1 - f * 0.5) * Math.cos(Math.PI - ang) ]; };
      B.quad('fuseF', 'glass', P(x0, A0, 0.15), P(x0, A1, 0.15), P(x1, A1, -0.25), P(x1, A0, -0.25)); B.end(); } }
  // cabin windows
  const winRows = M.dd ? [[0.12, 0.74, 0.42], [0.14, 0.7, 0.88]] : M.hump ? [[0.12, 0.75, 0.42], [0.07, 0.27, 0.95]] : [[0.13, 0.76, conc ? 0.38 : 0.42]];
  if (!fighter && !tex) { const pitch = conc ? 0.55 : 0.533, ww = conc ? 0.16 : 0.24, wh = conc ? 0.2 : 0.34;
    const rows = M.dd ? [[0.12, 0.74, 0.42], [0.14, 0.7, 0.88]] : M.hump ? [[0.12, 0.75, 0.42], [0.07, 0.27, 0.95]] : [[0.13, 0.76, conc ? 0.38 : 0.42]];
    for (const [t0, t1, h] of rows) for (let x = nx - L * t0; x > nx - L * t1; x -= pitch) { if (Math.abs(x - (M.wingX + M.root * 0.3)) < 1.2 && !conc && Math.random() < 0) continue;
      for (const sgn of [1, -1]) { const ang = Math.PI / 2 + (Math.PI / 2) * (h - 0.5) * 1.15; const a = sgn > 0 ? Math.PI - ang : Math.PI + ang;
        const [ry, rz, zc] = rAt(x); const p = (dx, dz) => { const aa = a + dz / Math.max(rz, 0.1); return [x + dx, Math.sin(aa) * (ry + 0.015), zc + Math.cos(aa) * (rz + 0.015)]; };
        const node = x > secs[split][0] ? 'fuseF' : 'fuseR'; B.begin([x, 0, zc]); B.quad(node, 'window', p(ww / 2, -wh / 2), p(ww / 2, wh / 2), p(-ww / 2, wh / 2), p(-ww / 2, -wh / 2)); B.end(); } } }
  if (fighter) { loft(B, () => 'fuseF', () => 'canopy', [[nx - 1.6, 0.04, 0.04, -R * 0.75], [nx - 2.3, 0.42, 0.5, -R * 0.78], [nx - 3.8, 0.47, 0.52, -R * 0.8], [nx - 5.2, 0.3, 0.3, -R * 0.75], [nx - 6.0, 0.04, 0.04, -R * 0.72]], 20);
    for (const sg of [1, -1]) box(B, 'fuseF', 'paint', [nx - 6.2, sg * R * 1.25, R * 0.05], [3.6, 0.7, 1.0]);
    loft(B, () => 'fuseR', () => 'nozzle', [[tx + 0.9, 0.62, 0.62, 0], [tx - 0.4, 0.55, 0.55, 0], [tx - 0.41, 0.42, 0.42, 0]], 20); }
  // ---------------- wings
  const sw = Math.tan(M.sweep * D2R), dh = Math.tan(M.dihedral * D2R), wz = M.wingZ ?? R * 0.5, half = spec.b / 2;
  const yR = fighter ? R * 1.2 : conc ? R * 0.7 : R * 0.82;
  const wx = M.wingX + M.root * 0.42;
  for (const sg of [1, -1]) { const side = sg > 0 ? 'R' : 'L';
    if (M.delta) { // Concorde ogival delta: build as a series of spanwise strips with chord varying
      const stations = [0, 0.15, 0.35, 0.55, 0.75, 0.9, 1].map(s => { const y = yR + (half - yR) * s, ch = 32 * Math.pow(1 - s, 0.85) + 2.2, xle = nx - L * 0.3 - (Math.pow(s, 0.65)) * 22; return { y, ch, xle }; });
      for (let k = 0; k < stations.length - 1; k++) { const a = stations[k], b = stations[k + 1];
        panel(B, 'wing' + side, 'paint', { rootLE: [a.xle, sg * a.y, R * 0.45], tipLE: [b.xle, sg * b.y, R * 0.45], rootCh: a.ch, tipCh: b.ch, thick: [0, 0, -1], th: 0.035, c0: 0, c1: k > 0 ? 0.88 : 1 });
        if (k > 0) panel(B, 'elevon' + side, 'paint', { rootLE: [a.xle, sg * a.y, R * 0.45], tipLE: [b.xle, sg * b.y, R * 0.45], rootCh: a.ch, tipCh: b.ch, thick: [0, 0, -1], th: 0.035, c0: 0.88, c1: 1 }); }
      const h0 = [stations[1].xle - stations[1].ch * 0.88, sg * stations[1].y, R * 0.45], h1 = [stations[6].xle - stations[6].ch * 0.88, sg * stations[6].y, R * 0.45];
      info.hinges['elevon' + side] = { o: h0, axis: norm(sg > 0 ? sub(h1, h0) : sub(h0, h1)) }; B.nodes['elevon' + side] ||= { origin: h0, prims: {} }; B.nodes['elevon' + side].origin = h0;
      info.lights['tip' + side] = [stations[6].xle - 1, sg * half, R * 0.45];
      continue; }
    const rootLE = [wx, sg * yR, wz], tipLE = [wx - (half - yR) * sw, sg * half, wz - (half - yR) * dh];
    const W = { rootLE, tipLE, rootCh: M.root, tipCh: M.tip, thick: [0, 0, -1], th: fighter ? 0.05 : 0.13, nS: 3 };
    const fl = fighter ? [0.05, 0.45] : [0.06, 0.62], ai = fighter ? [0.5, 0.95] : [0.66, 0.93], cs = fighter ? 0.78 : 0.74;
    panel(B, 'wing' + side, tex ? 'wingtex' : 'paint', { ...W, c0: 0, c1: cs });
    for (const [s0, s1] of [[0, fl[0]], [fl[1], ai[0]], [ai[1], 1]]) panel(B, 'wing' + side, tex ? 'wingtex' : 'paint', { ...W, c0: cs, c1: 1, s0, s1, nS: 1 });
    panel(B, 'flap' + side, tex ? 'wingtex' : 'flapc', { ...W, c0: cs, c1: 1, s0: fl[0], s1: fl[1], nS: 2 });
    panel(B, 'ail' + side, tex ? 'wingtex' : 'flapc', { ...W, c0: cs, c1: 1, s0: ai[0], s1: ai[1], nS: 1 });
    const hp = (s) => { const le = lerp3(rootLE, tipLE, s), ch = M.root + (M.tip - M.root) * s; return add(le, [-cs * ch, 0, 0]); };
    for (const [nm, [s0, s1]] of [['flap', fl], ['ail', ai]]) { const a = hp(s0), b = hp(s1); info.hinges[nm + side] = { o: a, axis: norm(sg > 0 ? sub(b, a) : sub(a, b)) }; (B.nodes[nm + side] ||= { prims: {} }).origin = a; }
    // flap-track fairings (canoes) under the trailing edge
    if (!fighter && spec.cat === 'jet') for (const sf of [0.17, 0.33, 0.49, 0.64, 0.78].slice(0, spec.mass > 200000 ? 5 : 4)) { const hpnt = hp(sf), ch = M.root + (M.tip - M.root) * sf, rr = 0.16 + ch * 0.022;
      const x0 = hpnt[0] + ch * 0.12, x1 = hpnt[0] - ch * (1 - cs) - ch * 0.22, y = hpnt[1], z = hpnt[2] + rr * 0.9;
      loft(B, () => 'wing' + side, () => 'paint', [[x0, 0.02, 0.02, z - rr * 0.6, y], [x0 - (x0 - x1) * 0.12, rr * 0.8, rr * 0.9, z, y], [x0 - (x0 - x1) * 0.55, rr, rr * 1.15, z + rr * 0.15, y], [x1 + 0.3, rr * 0.45, rr * 0.55, z + rr * 0.2, y], [x1, 0.02, 0.02, z + rr * 0.1, y]], 12); }
    // spoilers (upper surface panels, hinge at front)
    if (spec.spoilers) { const s0 = 0.18, s1 = 0.6, c0 = 0.56, c1 = cs; B.begin(null);
      const pt = (s, c) => { const le = lerp3(rootLE, tipLE, s), ch = M.root + (M.tip - M.root) * s; return add(add(le, [-c * ch, 0, 0]), [0, 0, -naca(c, W.th) * ch - 0.01]); };
      B.quad('spoil' + side, 'flapc', pt(s0, c0), pt(s1, c0), pt(s1, c1), pt(s0, c1)); B.end();
      const a = pt(s0, c0), b = pt(s1, c0); info.hinges['spoil' + side] = { o: a, axis: norm(sg > 0 ? sub(b, a) : sub(a, b)) }; (B.nodes['spoil' + side] ||= { prims: {} }).origin = a; }
    // winglets
    const tipTE = add(tipLE, [-M.tip, 0, 0]);
    if (['b738', 'a320', 'b744'].includes(spec.id)) { const h = spec.id === 'b744' ? 1.9 : 2.4, cant = spec.id === 'b744' ? 30 : 12;
      const up = norm([0, sg * Math.sin(cant * D2R), -Math.cos(cant * D2R)]);
      panel(B, 'wing' + side, 'livery', { rootLE: tipLE, tipLE: add(add(tipLE, scl(up, h)), [-M.tip * 0.75, 0, 0]), rootCh: M.tip, tipCh: M.tip * 0.35, thick: norm([0, sg * Math.cos(cant * D2R), Math.sin(cant * D2R)]), th: 0.1 }); }
    if (spec.id === 'a388') for (const d of [1, -1]) panel(B, 'wing' + side, 'livery', { rootLE: add(tipLE, [0.3, 0, 0]), tipLE: add(tipLE, [-1.6, 0, -d * 1.2]), rootCh: M.tip * 0.9, tipCh: 0.6, thick: [0, sg, 0], th: 0.1 });
    info.lights['tip' + side] = add(tipLE, [-M.tip * 0.4, 0, 0]);
    info.lights['land' + side] = add(rootLE, [0.2, sg * 1.5, 0.3]);
    // ---------------- engines (pod jets)
    if (M.eng === 'podjet') for (const ey of M.engY) { const s = (ey - yR) / (half - yR), le = lerp3(rootLE, tipLE, s), ch = M.root + (M.tip - M.root) * s;
      const ex = le[0] + M.engL * 0.62 + (spec.id === 'b738' ? 0.4 : 0), ez = le[2] + M.engD * (spec.id === 'b738' ? 0.5 : 0.7), ey2 = sg * ey, r = M.engD / 2, Le = M.engL;
      const en = 'eng' + side + ey.toFixed(0);
      const flat = spec.id === 'b738' ? 0.88 : 1;
      loft(B, () => en, (i) => i <= 1 ? 'lip' : i >= 5 ? 'nozzle' : 'nacelle', [[ex + 0.02, r * 0.86, r * 0.86 * flat, ez, ey2], [ex, r * 0.98, r * 0.98 * flat, ez, ey2], [ex - Le * 0.12, r, r * flat, ez, ey2], [ex - Le * 0.45, r * 0.98, r * 0.98 * flat, ez, ey2], [ex - Le * 0.75, r * 0.85, r * 0.85, ez, ey2], [ex - Le * 0.82, r * 0.72, r * 0.72, ez, ey2], [ex - Le * 1.0, r * 0.55, r * 0.55, ez, ey2], [ex - Le * 1.0 - 0.01, r * 0.3, r * 0.3, ez, ey2]], 32, [ex - Le * 0.5, ey2, ez]);
      // fan face + spinner (recessed)
      disc(B, en, 'fanback', [ex - Le * 0.22, ey2, ez], r * 0.92, 32);
      { const fx = ex - Le * 0.1, nb = spec.mass > 200000 ? 22 : 18; B.begin([fx - 2, ey2, ez]);
        for (let k = 0; k < nb; k++) { const th = k / nb * Math.PI * 2, P = (rad, dth, dx) => [fx + dx, ey2 + Math.sin(th + dth) * rad, ez + Math.cos(th + dth) * rad];
          B.quad(en, 'fan', P(r * 0.22, -0.09, 0.06), P(r * 0.9, -0.05, 0.12), P(r * 0.9, 0.11, -0.1), P(r * 0.22, 0.13, -0.06)); }
        B.end(); }
      loft(B, () => en, () => 'spinner', [[ex - Le * 0.1 + r * 0.32, 0.01, 0.01, ez, ey2], [ex - Le * 0.1 + r * 0.12, r * 0.17, r * 0.17, ez, ey2], [ex - Le * 0.1, r * 0.22, r * 0.22, ez, ey2]], 16, [ex - Le, ey2, ez]);
      loft(B, () => en, () => 'nozzle', [[ex - Le * 1.0, r * 0.32, r * 0.32, ez, ey2], [ex - Le * 1.18, 0.05, 0.05, ez, ey2]], 16, [ex, ey2, ez]);
      // pylon
      B.begin([ex - Le * 0.4, ey2, (ez + le[2]) / 2]); const pt = [le[2] + 0.1, ez - r * 0.85], pw = 0.22;
      const P = (x, z, s2) => [x, ey2 + s2 * pw, z]; const xa = ex - Le * 0.15, xb = Math.min(le[0] - ch * 0.55, ex - Le * 0.95);
      for (const s2 of [1, -1]) B.quad(en, 'paint', P(xa, pt[1], s2), P(xb, pt[1], s2), P(xb, pt[0], s2), P(xa + 1.5, pt[0], s2));
      B.quad(en, 'paint', P(xa, pt[1], 1), P(xa + 1.5, pt[0], 1), P(xa + 1.5, pt[0], -1), P(xa, pt[1], -1)); B.end();
      (info.engines ||= []).push({ node: en, p: [ex - Le * 1.1, ey2, ez] }); }
  }
  if (M.eng === 'concorde') for (const sg of [1, -1]) { const side = sg > 0 ? 'R' : 'L', x0 = nx - L * 0.6;
    for (const dy of [1.0, 2.6]) loft(B, () => 'wing' + side, (i) => i >= 2 ? 'nozzle' : 'nacelle', [[x0 + 0.1, 0.55, 0.4, R * 1.05, sg * (dy + 1.0)], [x0, 0.62, 0.5, R * 1.1, sg * (dy + 1.0)], [x0 - 11, 0.62, 0.5, R * 1.1, sg * (dy + 1.0)], [x0 - 12.4, 0.5, 0.45, R * 1.1, sg * (dy + 1.0)]], 16);
    box(B, 'wing' + side, 'nacelle', [x0 - 5.6, sg * 2.8, R * 1.0], [11.5, 3.3, 0.9]);
    (info.engines ||= []).push({ node: 'wing' + side, p: [x0 - 12.6, sg * 2.8, R * 1.1] }); }
  if (fighter) (info.engines ||= []).push({ node: 'fuseR', p: [tx - 0.5, 0, 0] });
  if (!fighter && !conc) { const fx = M.wingX + M.root * 0.75, fl = M.root * 1.7, fz = R * 0.62;
    loft(B, () => 'fuseF', () => 'belly', [[fx + 0.01, 0.05, 0.05, fz], [fx - fl * 0.08, R * 0.55, R * 0.32, fz], [fx - fl * 0.3, R * 0.72, R * 0.42, fz], [fx - fl * 0.75, R * 0.66, R * 0.38, fz], [fx - fl, 0.05, 0.05, fz - R * 0.1]], 24); }
  // ---------------- tail
  const htz = conc ? 0 : (fighter ? 0 : -R * 0.15), hsw = Math.tan(((M.sweep || 0) + 4) * D2R);
  if (M.hspan) for (const sg of [1, -1]) { const side = sg > 0 ? 'R' : 'L', rx = tx + M.hchord * (fighter ? 1.0 : 2.0), ry = fighter ? R * 1.0 : rAt(rx)[0] * 0.7;
    const rootLE = [rx, sg * ry, htz], tipLE = [rx - (M.hspan / 2 - ry) * hsw, sg * M.hspan / 2, htz - (M.hspan / 2) * Math.tan((fighter ? 0 : 7) * D2R)];
    const T = { rootLE, tipLE, rootCh: M.hchord, tipCh: M.hchord * 0.38, thick: [0, 0, -1], th: 0.1 };
    panel(B, 'hstab', tex ? 'wingtex' : 'paint', { ...T, c0: 0, c1: fighter ? 1 : 0.7 });
    if (!fighter) { panel(B, 'elev' + side, tex ? 'wingtex' : 'flapc', { ...T, c0: 0.7, c1: 1, s0: 0.05, s1: 0.98 });
      const a = add(lerp3(rootLE, tipLE, 0.05), [-0.7 * (M.hchord + (M.hchord * 0.38 - M.hchord) * 0.05), 0, 0]), b = add(lerp3(rootLE, tipLE, 0.98), [-0.7 * (M.hchord + (M.hchord * 0.38 - M.hchord) * 0.98), 0, 0]);
      info.hinges['elev' + side] = { o: a, axis: norm(sg > 0 ? sub(b, a) : sub(a, b)) }; (B.nodes['elev' + side] ||= { prims: {} }).origin = a; }
    else { info.hinges['stab' + side] = null; } }
  // vertical fin + rudder
  const fins = M.twinTail ? [[1.15, 25], [-1.15, -25]] : [[0, 0]];
  for (const [fy, cant] of fins) { const fx = tx + M.vh * (conc ? 2.1 : fighter ? 1.1 : 1.35) + (conc ? 4 : 0), rootCh = M.vh * (conc ? 1.4 : fighter ? 1.0 : 1.15), tipCh = rootCh * (conc ? 0.25 : 0.4);
    const up = norm([0, Math.sin(cant * D2R), -Math.cos(cant * D2R)]), base = [fx, fy, -rAt(fx)[1] * 0.4 + rAt(fx)[2]];
    const vsw = Math.tan((conc ? 55 : fighter ? 35 : (M.sweep || 30) + 12) * D2R);
    const tip = add(add(base, scl(up, M.vh)), [-M.vh * vsw, 0, 0]);
    const thick = norm(cross(up, [1, 0, 0]));
    const Fv = { rootLE: base, tipLE: tip, rootCh, tipCh, thick, th: 0.11, nS: 2 };
    panel(B, 'fin', tex ? 'tailtex' : 'livery', { ...Fv, c0: 0, c1: fighter ? 1 : 0.7 });
    if (!fighter) { panel(B, 'rudder', tex ? 'tailtex' : 'livery', { ...Fv, c0: 0.7, c1: 1, s0: 0.03, s1: 0.97 });
      const a = add(lerp3(base, tip, 0.03), [-0.7 * (rootCh + (tipCh - rootCh) * 0.03), 0, 0]), b = add(lerp3(base, tip, 0.97), [-0.7 * (rootCh + (tipCh - rootCh) * 0.97), 0, 0]);
      info.hinges.rudder = { o: a, axis: norm(sub(b, a)) }; (B.nodes.rudder ||= { prims: {} }).origin = a; }
    info.lights.tail = add(tip, [-tipCh, 0, 0]); }
  info.lights.beaconT = [nx - L * 0.45, 0, rAt(nx - L * 0.45)[2] - rAt(nx - L * 0.45)[1] - 0.15];
  info.lights.beaconB = [nx - L * 0.45, 0, rAt(nx - L * 0.45)[2] + rAt(nx - L * 0.45)[1] * 1.0 + 0.15];
  // ---------------- landing gear
  for (const g of spec.gear) { const [x, y, z] = g.p, heavy = spec.mass > 200000, rw = fighter ? 0.33 : heavy ? 0.63 : 0.52, nose = !!g.steer;
    const strutTop = Math.min(z - rw, wz + 0.3), strutLen = Math.max(z - rw - strutTop, 0.2);
    box(B, 'gear', 'strut', [x, y, strutTop + strutLen / 2], [0.22, 0.22, strutLen]);
    const axles = nose ? [[0, [-0.32, 0.32]]] : heavy ? [[0.75, [-0.65, 0.65]], [-0.75, [-0.65, 0.65]]] : fighter ? [[0, [0]]] : [[0, [-0.45, 0.45]]];
    if (spec.id === 'a388' && !nose) axles.push([2.2, [-0.65, 0.65]]);
    for (const [dx, dys] of axles) { if (dx) box(B, 'gear', 'strut', [x, y, z - rw], [Math.abs(dx) * 2 + 0.3, 0.16, 0.16]);
      for (const dy of dys) { const c = [x + dx, y + dy, z - rw];
        wheel(B, c, rw, fighter ? 0.2 : 0.38); } } }
  // ---------------- groups for break-apart
  const has = n => !!B.nodes[n];
  const pick = arr => arr.filter(has);
  const engNames = side => Object.keys(B.nodes).filter(n => n.startsWith('eng' + side));
  info.groups = {
    front: pick(['fuseF']), rear: pick(['fuseR', 'hstab', 'elevL', 'elevR', 'fin', 'rudder']),
    wingL: pick(['wingL', 'flapL', 'ailL', 'spoilL', 'elevonL', ...engNames('L')]), wingR: pick(['wingR', 'flapR', 'ailR', 'spoilR', 'elevonR', ...engNames('R')]), gear: pick(['gear']) };
  info.nodeNames = Object.keys(B.nodes);
  const texData = tex ? { secs, N, winRows, split, lv: LV } : null;
  return { url: toGltf(B, spec, texData, LV), info };
}
// tyre: torus-ish cylinder with axle along y, hub discs on both sides
function wheel(B, c, r, w, seg = 22) {
  const prof = [[-w / 2, r * 0.62], [-w / 2, r * 0.92], [-w * 0.4, r], [w * 0.4, r], [w / 2, r * 0.92], [w / 2, r * 0.62]];
  B.begin(c);
  for (let k = 0; k < seg; k++) { const a0 = k / seg * 2 * Math.PI, a1 = (k + 1) / seg * 2 * Math.PI;
    const P = (pp, a) => [c[0] + Math.cos(a) * pp[1], c[1] + pp[0], c[2] + Math.sin(a) * pp[1]];
    for (let i = 0; i < prof.length - 1; i++) B.quad('gear', 'tire', P(prof[i], a0), P(prof[i + 1], a0), P(prof[i + 1], a1), P(prof[i], a1));
    for (const sy of [-w / 2, w / 2]) B.tri('gear', 'hub', [c[0], c[1] + sy * 0.9, c[2]], P([sy, r * 0.62], a0), P([sy, r * 0.62], a1)); }
  B.end();
}
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const MATS = (M, LV) => ({
  paint: [...M.color, 1, 0.1, 0.38], livery: LV ? [...hex(LV.tail[0] === '#ffffff' ? LV.tc : LV.tail[0]), 1, 0.15, 0.35] : [...M.stripe, 1, 0.15, 0.35], cheat: [...M.stripe, 1, 0.15, 0.35], belly: [0.72, 0.74, 0.77, 1, 0.25, 0.4],
  glass: [0.03, 0.05, 0.08, 1, 0.6, 0.08], window: [0.05, 0.07, 0.1, 1, 0.5, 0.12], canopy: [0.55, 0.42, 0.12, 1, 0.9, 0.05],
  flapc: [M.color[0] * 0.9, M.color[1] * 0.9, M.color[2] * 0.92, 1, 0.12, 0.4],
  nacelle: LV ? [...hex(LV.ec), 1, 0.3, 0.3] : [0.92, 0.92, 0.93, 1, 0.3, 0.3], lip: [0.82, 0.83, 0.86, 1, 0.95, 0.18], nozzle: [0.32, 0.31, 0.3, 1, 0.85, 0.42], fan: [0.34, 0.35, 0.38, 1, 0.95, 0.28], spinner: [0.25, 0.25, 0.27, 1, 0.9, 0.25],
  strut: [0.78, 0.79, 0.8, 1, 0.9, 0.3], tire: [0.05, 0.05, 0.05, 1, 0, 0.85], hub: [0.6, 0.6, 0.62, 1, 0.9, 0.3],
  skin: [1, 1, 1, 1, 0.04, 0.22], tailtex: [1, 1, 1, 1, 0.04, 0.22], wingtex: [1, 1, 1, 1, 0.12, 0.35], fanback: [0.04, 0.04, 0.05, 1, 0.3, 0.6],
});

// Fan-made airline liveries (not affiliated with any airline). Colours approximate each carrier's scheme; emblems are simplified.
export const LIVERIES = [
  { id: 'qantas', name: 'Qantas', title: 'QANTAS', tc: '#e40000', body: '#ffffff', belly: '#c9ccd1', cheat: null, tail: ['#e40000', '#e40000'], tstyle: 'solid', emblem: 'kangaroo', ec: '#f2f2f2' },
  { id: 'virgin', name: 'Virgin Australia', title: 'virgin australia', tc: '#8b1538', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#5b0f3a', '#c8102e'], tstyle: 'gradient', emblem: 'v', ec: '#5b0f3a', script: true },
  { id: 'jetstar', name: 'Jetstar', title: 'Jetstar', tc: '#ff5f00', body: '#f4f4f4', belly: '#bfc3c8', cheat: null, tail: ['#ff5f00', '#ff8a00'], tstyle: 'gradient', emblem: 'star', ec: '#ff5f00', script: true },
  { id: 'emirates', name: 'Emirates', title: 'Emirates', tc: '#d71a21', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#ffffff', '#ffffff'], tstyle: 'flagUAE', emblem: null, ec: '#ffffff', gold: true },
  { id: 'singapore', name: 'Singapore Airlines', title: 'SINGAPORE AIRLINES', tc: '#1d2e6b', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#1d2e6b', '#1d2e6b'], tstyle: 'solid', emblem: 'bird', emc: '#f0b323', ec: '#1d2e6b' },
  { id: 'qatar', name: 'Qatar Airways', title: 'QATAR AIRWAYS', tc: '#5c0632', body: '#ffffff', belly: '#c9ccd1', cheat: null, tail: ['#5c0632', '#5c0632'], tstyle: 'solid', emblem: 'oryx', ec: '#5c0632' },
  { id: 'ba', name: 'British Airways', title: 'BRITISH AIRWAYS', tc: '#0b1f4b', body: '#ffffff', belly: '#0b1f4b', cheat: null, tail: ['#0b1f4b', '#ffffff'], tstyle: 'chatham', emblem: null, ec: '#0b1f4b', swoosh: '#d40f2a' },
  { id: 'lufthansa', name: 'Lufthansa', title: 'Lufthansa', tc: '#05164d', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#05164d', '#05164d'], tstyle: 'solid', emblem: 'crane', ec: '#05164d' },
  { id: 'airfrance', name: 'Air France', title: 'AIRFRANCE', tc: '#002157', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#ffffff', '#ffffff'], tstyle: 'tricolourDiag', emblem: null, ec: '#ffffff' },
  { id: 'delta', name: 'Delta Air Lines', title: 'DELTA', tc: '#003366', body: '#ffffff', belly: '#003366', cheat: null, tail: ['#003366', '#003366'], tstyle: 'solid', emblem: 'widget', ec: '#003366' },
  { id: 'united', name: 'United Airlines', title: 'UNITED', tc: '#0033a0', body: '#ffffff', belly: '#0033a0', cheat: null, tail: ['#0033a0', '#0033a0'], tstyle: 'solid', emblem: 'globe', ec: '#0033a0' },
  { id: 'american', name: 'American Airlines', title: 'American', tc: '#0078d2', body: '#c9cdd2', belly: '#c9cdd2', cheat: null, tail: ['#ffffff', '#ffffff'], tstyle: 'flagUS', emblem: null, ec: '#c9cdd2' },
  { id: 'airnz', name: 'Air New Zealand', title: 'AIR NEW ZEALAND', tc: '#000000', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#000000', '#000000'], tstyle: 'solid', emblem: 'koru', ec: '#000000' },
  { id: 'cathay', name: 'Cathay Pacific', title: 'CATHAY PACIFIC', tc: '#006564', body: '#ffffff', belly: '#c9ccd1', cheat: '#006564', tail: ['#006564', '#006564'], tstyle: 'solid', emblem: 'brush', ec: '#006564' },
  { id: 'tmac', name: 'TMAC Airlines', title: 'TMAC AIRLINES', tc: '#0a6e3c', body: '#ffffff', belly: '#c9ccd1', cheat: '#0a6e3c', tail: ['#0a6e3c', '#15b8a6'], tstyle: 'gradient', emblem: 'custom', ec: '#0a6e3c' },
  { id: 'jal', name: 'Japan Airlines', title: 'JAPAN AIRLINES', tc: '#555555', body: '#ffffff', belly: '#ffffff', cheat: null, tail: ['#ffffff', '#ffffff'], tstyle: 'solid', emblem: 'tsuru', ec: '#ffffff' },
];

// custom tail picture chosen by the user on their own device (never uploaded)
let CUSTOM_TAIL = null;
export function setCustomTail(img) { CUSTOM_TAIL = img; }
// ---------------- livery textures
const css = c => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
function skinTexture(spec, T, LV) {
  const M = spec.model, L = M.L, W = 4096, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const conc = spec.id === 'concorde', st = LV.tc, secs = T.secs, N = T.N;
  const rzAt = t => secs[Math.min(N, Math.round(t * N))][2];
  // base: white upper, grey belly with soft edge
  g.fillStyle = LV.body; g.fillRect(0, 0, W, H);
  if (LV.belly && LV.belly !== LV.body) { const bw = LV.belly === '#c9ccd1' ? 0.2 : 0.24; g.fillStyle = LV.belly; g.fillRect(0, 0, W, bw * H); g.fillRect(0, (1 - bw) * H, W, bw * H);
    if (LV.swoosh) { g.fillStyle = LV.swoosh; g.fillRect(0, (bw - 0.008) * H, W, 0.008 * H); g.fillRect(0, (1 - bw) * H, W, 0.008 * H); } }
  // panel lines and lap joints
  g.strokeStyle = 'rgba(40,50,60,0.10)'; g.lineWidth = 1.2;
  for (let x = 0; x < L; x += 2.6) { const px = x / L * W; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, H); g.stroke(); }
  for (const v of [0.12, 0.36, 0.64, 0.88]) { g.beginPath(); g.moveTo(0, v * H); g.lineTo(W, v * H); g.stroke(); }
  // sweeping cheatline that rises toward the tail (both sides)
  const band = (side) => { g.beginPath(); const pts = [];
    for (let i = 0; i <= 80; i++) { const t = i / 80, rise = Math.pow(Math.max(0, (t - 0.55) / 0.45), 1.6); const c = 0.255 + rise * 0.2, w = 0.012 + rise * 0.06; pts.push([t * W, c, w]); }
    const Y = (c) => (side > 0 ? 0.5 - c : 0.5 + c) * H; // side>0 right (v<0.5)
    g.moveTo(pts[0][0], Y(pts[0][1] - pts[0][2])); for (const p of pts) g.lineTo(p[0], Y(p[1] - p[2])); for (const p of pts.slice().reverse()) g.lineTo(p[0], Y(p[1] + p[2])); g.closePath();
    g.fillStyle = LV.cheat || st; g.fill(); };
  if (LV.cheat) { const keep = st; band(1); band(-1); } if (!conc) {} else { g.fillStyle = st; g.fillRect(0, (0.5 - 0.19) * H, W, 0.006 * H); g.fillRect(0, (0.5 + 0.185) * H, W, 0.006 * H); }
  // cabin windows (painted) per row; v from the same angle formula as the geometry
  const pitch = conc ? 0.55 : 0.533, ww = conc ? 0.16 : 0.24, wh = conc ? 0.2 : 0.34;
  for (const [t0, t1, h] of T.winRows) for (let x = L * t0; x < L * t1; x += pitch) { const t = x / L, rz = rzAt(t);
    if (!conc && Math.abs(x - (M.noseX - (M.wingX + M.root * 0.2))) < 0.6) continue;
    const ang = Math.PI / 2 + (Math.PI / 2) * (h - 0.5) * 1.15;
    for (const a of [Math.PI - ang, Math.PI + ang]) { const v = a / (2 * Math.PI), pw = ww / L * W, ph = wh / rz / (2 * Math.PI) * H, px = t * W - pw / 2, py = v * H - ph / 2;
      g.fillStyle = '#1b2430'; g.beginPath(); g.roundRect ? g.roundRect(px, py, pw, ph, pw * 0.45) : g.rect(px, py, pw, ph); g.fill();
      g.fillStyle = 'rgba(160,190,220,0.25)'; g.fillRect(px + pw * 0.2, py + ph * 0.15, pw * 0.25, ph * 0.3); } }
  // passenger doors (outline + small window)
  const doorT = conc ? [0.16, 0.6] : M.dd || M.hump ? [0.11, 0.3, 0.52, 0.72] : spec.id === 'b77w' ? [0.1, 0.3, 0.55, 0.75] : [0.1, 0.77];
  for (const t of doorT) for (const side of [1, -1]) { const rz = rzAt(t), h = 0.42, ang = Math.PI / 2 + (Math.PI / 2) * (h - 0.5) * 1.15, a = side > 0 ? Math.PI - ang : Math.PI + ang;
    const v = a / (2 * Math.PI), pw = 1.0 / L * W, ph = 1.95 / rz / (2 * Math.PI) * H, px = t * W - pw / 2, py = v * H - ph * 0.42;
    g.strokeStyle = 'rgba(60,70,80,0.75)'; g.lineWidth = 2.5; g.beginPath(); g.roundRect ? g.roundRect(px, py, pw, ph, 10) : g.rect(px, py, pw, ph); g.stroke();
    g.fillStyle = '#1b2430'; g.fillRect(px + pw * 0.35, py + ph * 0.18, pw * 0.3, ph * 0.12); }
  // titles: metres -> px scale; right side drawn rotated 180deg so it reads correctly from outside
  const tt = conc ? 0.3 : 0.24, rz = rzAt(tt + 0.08), ppmU = W / L, ppmV = H / (2 * Math.PI * rz), txtH = conc ? 0.7 : Math.min(1.3, rz * 0.55);
  for (const side of [1, -1]) { const vC = side > 0 ? 0.5 - 0.135 : 0.5 + 0.135;
    g.save(); g.translate((tt + 0.1) * W, vC * H); g.scale(ppmU, ppmV); if (side > 0) g.rotate(Math.PI);
    g.font = LV.script ? `italic 700 ${txtH * 1.15}px Georgia, 'Times New Roman', serif` : `800 ${txtH}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = LV.gold ? '#b08d3c' : st; const tw = g.measureText(LV.title).width, maxW = L * 0.33; if (tw > maxW) g.scale(maxW / tw, 1); g.fillText(LV.title, 0, 0); g.restore(); }
  // subtle grime toward belly/tail
  const gr = g.createLinearGradient(0.6 * W, 0, W, 0); gr.addColorStop(0, 'rgba(60,60,60,0)'); gr.addColorStop(1, 'rgba(60,60,60,0.08)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  return cv.toDataURL('image/jpeg', 0.9);
}
function tailTexture(spec, LV) {
  const S = 512, cv = document.createElement('canvas'); cv.width = S; cv.height = S; const g = cv.getContext('2d');
  // texture u = chord (0 LE -> 1 TE) across x; v = span (0 root at top -> 1 tip at bottom)
  const [c1, c2] = LV.tail;
  if (LV.tstyle === 'gradient') { const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; } else g.fillStyle = c1;
  g.fillRect(0, 0, S, S);
  if (LV.tstyle === 'flagUAE') { const bands = ['#00732f', '#ffffff', '#000000']; g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 3; i++) { g.fillStyle = bands[i]; g.fillRect(S * 0.15, S * (0.08 + i * 0.12), S * 0.85, S * 0.12); } g.fillStyle = '#ff0000'; g.fillRect(0, S * 0.08, S * 0.15, S * 0.36); }
  if (LV.tstyle === 'flagUS') { for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#c8102e'; g.fillRect(S * (0.25 + i * 0.075), 0, S * 0.075, S); } g.fillStyle = '#0078d2'; g.fillRect(0, S * 0.4, S * 0.4, S * 0.6); }
  if (LV.tstyle === 'tricolourDiag') { g.save(); g.translate(S * 0.5, S * 0.5); g.rotate(-0.5); const cs = ['#002157', '#ffffff', '#ed2939']; for (let i = 0; i < 3; i++) { g.fillStyle = cs[i]; g.fillRect(-S + i * S * 0.14 + S * 0.25, -S, S * 0.1, S * 2); } g.restore(); }
  if (LV.tstyle === 'chatham') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S); g.save(); g.translate(S * 0.5, S * 0.5); g.rotate(0.35);
    const cs = ['#0b1f4b', '#ffffff', '#d40f2a', '#ffffff', '#0b1f4b']; for (let i = 0; i < 5; i++) { g.fillStyle = cs[i]; g.fillRect(-S, -S * 0.45 + i * S * 0.18, S * 2, S * 0.17); } g.restore(); }
  const cx = S * 0.45, cy = S * 0.55, r = S * 0.22, fg = LV.emc || '#ffffff'; g.fillStyle = fg; g.strokeStyle = fg; g.lineWidth = S * 0.025; g.lineCap = 'round';
  const E = LV.emblem;
  if (E === 'kangaroo') { g.save(); g.translate(cx, cy); g.scale(r / 100, r / 100); g.beginPath(); // stylised leaping kangaroo silhouette
    g.moveTo(-95, 55); g.quadraticCurveTo(-40, 20, -10, 25); g.quadraticCurveTo(10, -10, 40, -30); g.lineTo(55, -70); g.lineTo(62, -58); g.lineTo(60, -35); g.quadraticCurveTo(80, -30, 85, -15); g.lineTo(60, -12);
    g.quadraticCurveTo(50, 10, 30, 25); g.lineTo(55, 60); g.lineTo(40, 62); g.lineTo(10, 38); g.quadraticCurveTo(-30, 50, -95, 55); g.fill(); g.restore(); }
  else if (E === 'star') { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); g.fill(); }
  else if (E === 'bird') { g.beginPath(); g.moveTo(cx - r, cy + r * 0.3); g.quadraticCurveTo(cx - r * 0.2, cy - r * 0.2, cx + r * 0.2, cy - r); g.quadraticCurveTo(cx + r * 0.1, cy - r * 0.1, cx + r, cy - r * 0.1); g.quadraticCurveTo(cx + r * 0.1, cy + r * 0.1, cx - r, cy + r * 0.3); g.fill(); }
  else if (E === 'oryx') { g.beginPath(); g.ellipse(cx, cy + r * 0.2, r * 0.7, r * 0.35, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(cx + r * 0.5, cy); g.lineTo(cx + r * 0.75, cy - r * 0.35); g.lineTo(cx + r * 0.2, cy - r * 1.3); g.stroke();
    g.beginPath(); g.moveTo(cx + r * 0.75, cy - r * 0.35); g.lineTo(cx + r * 0.35, cy - r * 1.35); g.stroke(); for (const dx of [-0.5, -0.3, 0.3, 0.5]) { g.beginPath(); g.moveTo(cx + dx * r, cy + r * 0.4); g.lineTo(cx + dx * r, cy + r * 1.0); g.stroke(); } }
  else if (E === 'crane') { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(cx - r * 0.7, cy + r * 0.1); g.lineTo(cx + r * 0.1, cy - r * 0.15); g.lineTo(cx + r * 0.75, cy - r * 0.55); g.moveTo(cx + r * 0.1, cy - r * 0.15); g.lineTo(cx - r * 0.2, cy - r * 0.7); g.moveTo(cx + r * 0.1, cy - r * 0.15); g.lineTo(cx + r * 0.2, cy + r * 0.6); g.stroke(); }
  else if (E === 'widget') { g.fillStyle = '#e01933'; g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r * 0.95, cy + r * 0.7); g.lineTo(cx - r * 0.95, cy + r * 0.7); g.closePath(); g.fill(); g.fillStyle = '#9b1027'; g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r * 0.95, cy + r * 0.7); g.lineTo(cx, cy + r * 0.25); g.closePath(); g.fill(); }
  else if (E === 'globe') { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); for (const k of [0.45, 0.85]) { g.beginPath(); g.ellipse(cx, cy, r * k, r, 0, 0, Math.PI * 2); g.stroke(); } for (const k of [-0.5, 0, 0.5]) { const w = Math.sqrt(1 - k * k) * r; g.beginPath(); g.moveTo(cx - w, cy + k * r); g.lineTo(cx + w, cy + k * r); g.stroke(); } }
  else if (E === 'koru') { g.lineWidth = S * 0.04; g.beginPath(); for (let a = 0; a < Math.PI * 3.2; a += 0.05) { const rr = r * (1 - a / (Math.PI * 3.6)); g.lineTo(cx + Math.cos(a + 1.5) * rr, cy + Math.sin(a + 1.5) * rr); } g.stroke(); }
  else if (E === 'brush') { g.lineWidth = S * 0.05; g.beginPath(); g.moveTo(cx - r, cy + r * 0.4); g.quadraticCurveTo(cx, cy - r * 0.2, cx + r, cy - r * 0.6); g.stroke(); g.lineWidth = S * 0.03; g.beginPath(); g.moveTo(cx - r * 0.6, cy + r * 0.8); g.quadraticCurveTo(cx + r * 0.2, cy + r * 0.2, cx + r * 0.9, cy - r * 0.1); g.stroke(); }
  else if (E === 'tsuru') { g.fillStyle = '#c8102e'; g.beginPath(); g.arc(cx, cy, r * 1.05, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = S * 0.02; g.beginPath(); g.arc(cx, cy, r * 0.75, Math.PI * 0.8, Math.PI * 2.2); g.stroke(); g.beginPath(); g.arc(cx + r * 0.1, cy - r * 0.55, r * 0.15, 0, Math.PI * 2); g.stroke(); }
  else if (E === 'custom') { const rr = r * 1.35;
    if (CUSTOM_TAIL) { g.save(); g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.clip(); const iw = CUSTOM_TAIL.width, ih = CUSTOM_TAIL.height, sc = Math.max(2 * rr / iw, 2 * rr / ih);
      // texture v runs root->tip downward on the canvas, so flip vertically to show the picture upright on the fin
      g.translate(cx, cy); g.scale(1, -1); g.drawImage(CUSTOM_TAIL, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc); g.restore(); }
    else { g.font = `900 ${rr * 1.3}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.save(); g.translate(cx, cy); g.scale(1, -1); g.fillText('T', 0, 0); g.restore(); }
    g.lineWidth = S * 0.03; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.stroke(); }
  else if (E === 'v') { g.font = `italic 700 ${r * 1.6}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('V', cx, cy); }
  const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return cv.toDataURL('image/png');
}
function wingTexture(spec) {
  const W = 1024, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  // u = chord fraction (x, 0 = leading edge), v = span fraction (y, 0 = root)
  g.fillStyle = '#e4e7eb'; g.fillRect(0, 0, W, H);
  const le = g.createLinearGradient(0, 0, W * 0.1, 0); le.addColorStop(0, '#a9adb3'); le.addColorStop(0.7, '#c4c8cd'); le.addColorStop(1, '#e4e7eb'); g.fillStyle = le; g.fillRect(0, 0, W * 0.1, H);
  g.strokeStyle = 'rgba(70,80,90,0.22)'; g.lineWidth = 1.5;
  for (const u of [0.1, 0.18, 0.3, 0.45, 0.6, 0.74, 0.86]) { g.beginPath(); g.moveTo(u * W, 0); g.lineTo(u * W, H); g.stroke(); }
  for (let v = 0; v < 1; v += 1 / 14) { g.beginPath(); g.moveTo(W * 0.1, v * H); g.lineTo(W * 0.74, v * H); g.stroke(); }
  g.strokeStyle = 'rgba(70,80,90,0.12)'; for (let v = 0; v < 1; v += 1 / 42) { g.beginPath(); g.moveTo(W * 0.1, v * H); g.lineTo(W * 0.74, v * H); g.stroke(); }
  // walkway outline near the root + NO STEP stencils
  g.strokeStyle = 'rgba(25,25,25,0.75)'; g.lineWidth = 4; g.strokeRect(W * 0.28, H * 0.01, W * 0.3, H * 0.2);
  g.fillStyle = 'rgba(25,25,25,0.6)'; g.font = 'bold 22px Arial'; g.textAlign = 'center';
  for (const v of [0.35, 0.55, 0.75]) g.fillText('NO STEP', W * 0.5, v * H);
  // hinge line gap
  g.fillStyle = 'rgba(40,45,50,0.35)'; g.fillRect(W * 0.735, 0, 4, H);
  return cv.toDataURL('image/jpeg', 0.9);
}
function toGltf(B, spec, texData, LV) {
  const mats = MATS(spec.model, spec.id === 'f35' ? null : LV), matNames = Object.keys(mats);
  const images = [], textures = [], texOf = {};
  if (texData) { images.push({ uri: skinTexture(spec, texData, texData.lv) }, { uri: tailTexture(spec, texData.lv) }); textures.push({ source: 0, sampler: 0 }, { source: 1, sampler: 0 }); texOf.skin = 0; texOf.tailtex = 1; images.push({ uri: wingTexture(spec) }); textures.push({ source: 2, sampler: 0 }); texOf.wingtex = 2; }
  const bufs = [], accessors = [], views = [], meshes = []; let off = 0;
  const pushBuf = (arr, target) => { const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); bufs.push(b); const pad = (4 - b.length % 4) % 4; if (pad) bufs.push(new Uint8Array(pad));
    views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); off += b.length + pad; return views.length - 1; };
  const G = p => [p[0], -p[2], p[1]];
  const nodes = [{ name: 'root', children: [] }];
  for (const [name, nd] of Object.entries(B.nodes)) {
    const o = nd.origin || [0, 0, 0], prims = [];
    for (const [mat, tris] of Object.entries(nd.prims)) { if (!tris.length) continue;
      // smooth normals within an element (crease 42deg)
      const acc = new Map(), key = (p, el) => `${el}|${Math.round(p[0] * 500)}|${Math.round(p[1] * 500)}|${Math.round(p[2] * 500)}`;
      const fn = tris.map(t => norm(cross(sub(t.b, t.a), sub(t.c, t.a))));
      tris.forEach((t, i) => { for (const p of [t.a, t.b, t.c]) { const k = key(p, t.el); const v = acc.get(k); if (v) { v[0] += fn[i][0]; v[1] += fn[i][1]; v[2] += fn[i][2]; } else acc.set(k, fn[i].slice()); } });
      const n = tris.length * 3, P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      tris.forEach((t, i) => { [t.a, t.b, t.c].forEach((p, j) => { let nv = norm(acc.get(key(p, t.el))); if (dot(nv, fn[i]) < 0.74) nv = fn[i];
        const gp = G(sub(p, o)), gn = G(nv); const idx = (i * 3 + j) * 3;
        for (let c = 0; c < 3; c++) { P[idx + c] = gp[c]; Nn[idx + c] = gn[c]; mn[c] = Math.min(mn[c], gp[c]); mx[c] = Math.max(mx[c], gp[c]); } }); });
      const pv = pushBuf(P, 34962), nv = pushBuf(Nn, 34962);
      accessors.push({ bufferView: pv, componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx }); accessors.push({ bufferView: nv, componentType: 5126, count: n, type: 'VEC3' });
      const attrs = { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 };
      if (texOf[mat] !== undefined && tris[0].uv) { const UV = new Float32Array(n * 2); tris.forEach((t, i) => t.uv && t.uv.forEach((q, j) => { UV[(i * 3 + j) * 2] = q[0]; UV[(i * 3 + j) * 2 + 1] = q[1]; }));
        accessors.push({ bufferView: pushBuf(UV, 34962), componentType: 5126, count: n, type: 'VEC2' }); attrs.TEXCOORD_0 = accessors.length - 1; }
      prims.push({ attributes: attrs, material: matNames.indexOf(mat) }); }
    if (!prims.length) continue;
    meshes.push({ primitives: prims }); nodes.push({ name, mesh: meshes.length - 1, translation: G(o) }); nodes[0].children.push(nodes.length - 1);
  }
  const total = new Uint8Array(off); let p = 0; for (const b of bufs) { total.set(b, p); p += b.length; }
  let bin = ''; for (let i = 0; i < total.length; i += 0x8000) bin += String.fromCharCode.apply(null, total.subarray(i, i + 0x8000));
  const gltf = { asset: { version: '2.0', generator: 'skyglobe' }, scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, accessors, bufferViews: views,
    buffers: [{ byteLength: off, uri: 'data:application/octet-stream;base64,' + btoa(bin) }],
    materials: matNames.map(nm => { const m = mats[nm]; const pbr = { baseColorFactor: m.slice(0, 4), metallicFactor: m[4], roughnessFactor: m[5] }; if (texOf[nm] !== undefined) pbr.baseColorTexture = { index: texOf[nm] }; return { name: nm, pbrMetallicRoughness: pbr, doubleSided: true }; }) };
  if (images.length) { gltf.images = images; gltf.textures = textures; gltf.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 10497 }]; }
  return URL.createObjectURL(new Blob([JSON.stringify(gltf)], { type: 'model/gltf+json' }));
}

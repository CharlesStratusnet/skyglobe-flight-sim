// WGS84 + small vector/quaternion math. No Cesium dependency (node-testable).
export const A = 6378137.0, F = 1 / 298.257223563, E2 = F * (2 - F), B = A * (1 - F);
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export function geodeticToEcef(lat, lon, h) { // radians
  const sl = Math.sin(lat), cl = Math.cos(lat), N = A / Math.sqrt(1 - E2 * sl * sl);
  return [(N + h) * cl * Math.cos(lon), (N + h) * cl * Math.sin(lon), (N * (1 - E2) + h) * sl];
}
export function ecefToGeodetic(p) { // Bowring, returns [lat, lon, h] radians/m
  const [x, y, z] = p, ep2 = (A * A - B * B) / (B * B), r = Math.hypot(x, y);
  const th = Math.atan2(z * A, r * B), st = Math.sin(th), ct = Math.cos(th);
  const lat = Math.atan2(z + ep2 * B * st * st * st, r - E2 * A * ct * ct * ct);
  const sl = Math.sin(lat), N = A / Math.sqrt(1 - E2 * sl * sl);
  const h = Math.abs(lat) < 1.5 ? r / Math.cos(lat) - N : z / sl - N * (1 - E2);
  return [lat, Math.atan2(y, x), h];
}
// local frame unit vectors in ECEF: north, east, down
export function nedBasis(lat, lon) {
  const sl = Math.sin(lat), cl = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
  return { n: [-sl * co, -sl * so, cl], e: [-so, co, 0], d: [-cl * co, -cl * so, -sl] };
}
// quaternions [w,x,y,z]
export const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export function qrot(q, v) { // rotate v by q
  const [w, x, y, z] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2],
    iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
export const qconj = q => [q[0], -q[1], -q[2], -q[3]];
export function qFromMat(m) { // m = columns [c0,c1,c2] (body axes in world)
  const [c0, c1, c2] = m, m00 = c0[0], m11 = c1[1], m22 = c2[2], tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [0.25 * s, (c1[2] - c2[1]) / s, (c2[0] - c0[2]) / s, (c0[1] - c1[0]) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(c1[2] - c2[1]) / s, 0.25 * s, (c1[0] + c0[1]) / s, (c2[0] + c0[2]) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(c2[0] - c0[2]) / s, (c1[0] + c0[1]) / s, 0.25 * s, (c2[1] + c1[2]) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(c0[1] - c1[0]) / s, (c2[0] + c0[2]) / s, (c2[1] + c1[2]) / s, 0.25 * s]; }
  return qnorm(q);
}
// body (FRD) -> ECEF quaternion from heading/pitch/roll (rad) at lat/lon
export function qFromHPR(lat, lon, hdg, pit, rol) {
  const { n, e, d } = nedBasis(lat, lon);
  const ch = Math.cos(hdg), sh = Math.sin(hdg), cp = Math.cos(pit), sp = Math.sin(pit), cr = Math.cos(rol), sr = Math.sin(rol);
  // DCM body->NED columns
  const fx = [cp * ch, cp * sh, -sp];
  const rx = [-cr * sh + sr * sp * ch, cr * ch + sr * sp * sh, sr * cp];
  const dx = [sr * sh + cr * sp * ch, -sr * ch + cr * sp * sh, cr * cp];
  const toW = a => add(add(scl(n, a[0]), scl(e, a[1])), scl(d, a[2]));
  return qFromMat([toW(fx), toW(rx), toW(dx)]);
}
export function hprFromQ(q, lat, lon) {
  const { n, e, d } = nedBasis(lat, lon);
  const f = qrot(q, [1, 0, 0]), r = qrot(q, [0, 1, 0]);
  const fN = dot(f, n), fE = dot(f, e), fD = dot(f, d);
  const hdg = Math.atan2(fE, fN), pit = Math.asin(Math.max(-1, Math.min(1, -fD)));
  // roll: angle of right wing below horizon
  const rD = dot(r, d), dd = qrot(q, [0, 0, 1]), dD = dot(dd, d);
  const rol = Math.atan2(rD, dD);
  return [hdg, pit, rol];
}
export function haversine(la1, lo1, la2, lo2) { // deg -> m
  const p1 = la1 * D2R, p2 = la2 * D2R, dp = p2 - p1, dl = (lo2 - lo1) * D2R;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function bearing(la1, lo1, la2, lo2) {
  const p1 = la1 * D2R, p2 = la2 * D2R, dl = (lo2 - lo1) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * R2D + 360) % 360;
}
export function destPoint(la, lo, brg, dist) {
  const d = dist / 6371008.8, b = brg * D2R, p1 = la * D2R, l1 = lo * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 * R2D, ((l2 * R2D + 540) % 360) - 180];
}
// ISA atmosphere: returns {rho, T, p, a}
export function isa(h, dT = 0) {
  h = Math.max(-500, h);
  let T, p;
  if (h < 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.25588); }
  else if (h < 20000) { T = 216.65; p = 22632.1 * Math.exp(-0.000157688 * (h - 11000)); }
  else { T = 216.65 + 0.001 * (h - 20000); p = 5474.89 * Math.pow(T / 216.65, -34.1632); }
  T += dT;
  return { T, p, rho: p / (287.05 * T), a: Math.sqrt(1.4 * 287.05 * T) };
}

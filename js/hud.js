// Glass-cockpit PFD + engine/systems strip drawn on a canvas.
export function drawHUD(cv, o, ac, ap, extra) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const S = Math.max(0.5, Math.min(1, W / 1500, H / 1100)); g.scale(S, S); const Wv = W / S, Hv = H / S;
  const s = ac.spec, PW = 430, PH = 330, x0 = 16, y0 = Hv - PH - 16;
  // panel bg
  /* no panel background */ g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 3;
  // ---- attitude
  const cx = x0 + 215, cy = y0 + 150, R = 110;
  g.save(); g.beginPath(); rr(g, cx - R, cy - R, 2 * R, 2 * R, 8); g.clip();
  g.translate(cx, cy); g.rotate(-o.roll * Math.PI / 180); const ppd = 4.2; g.translate(0, o.pitch * ppd);
  g.fillStyle = 'rgba(47,116,200,0.28)'; g.fillRect(-400, -800, 800, 800); g.fillStyle = 'rgba(138,90,43,0.28)'; g.fillRect(-400, 0, 800, 800);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-400, 0); g.lineTo(400, 0); g.stroke();
  g.font = '11px ui-monospace,monospace'; g.textAlign = 'center';
  for (let p = -90; p <= 90; p += 2.5) { if (!p) continue; const y = -p * ppd, w = p % 10 === 0 ? 50 : p % 5 === 0 ? 26 : 12; g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke(); if (p % 10 === 0) { g.fillText(Math.abs(p), -w / 2 - 14, y + 4); g.fillText(Math.abs(p), w / 2 + 14, y + 4); } }
  g.restore();
  // flight path vector
  const fx = cx, fy = cy - (o.fpa - o.pitch) * 4.2;
  g.strokeStyle = '#3cff9a'; g.lineWidth = 2; g.beginPath(); g.arc(fx, fy, 6, 0, 7); g.moveTo(fx - 16, fy); g.lineTo(fx - 6, fy); g.moveTo(fx + 6, fy); g.lineTo(fx + 16, fy); g.moveTo(fx, fy - 6); g.lineTo(fx, fy - 12); g.stroke();
  // aircraft symbol
  g.strokeStyle = '#ffd400'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - 70, cy); g.lineTo(cx - 28, cy); g.lineTo(cx - 28, cy + 10); g.moveTo(cx + 70, cy); g.lineTo(cx + 28, cy); g.lineTo(cx + 28, cy + 10); g.stroke(); g.fillStyle = '#ffd400'; g.fillRect(cx - 3, cy - 3, 6, 6);
  // bank scale
  g.strokeStyle = '#fff'; g.lineWidth = 1.5; for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const a = (b - 90) * Math.PI / 180, r1 = R - 2, r2 = R - (b % 30 === 0 ? 14 : 8); g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g.stroke(); }
  g.save(); g.translate(cx, cy); g.rotate(-o.roll * Math.PI / 180); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -R + 14); g.lineTo(-7, -R + 26); g.lineTo(7, -R + 26); g.fill();
  g.fillStyle = Math.abs(o.beta) > 2 ? '#ffb000' : '#fff'; g.fillRect(-9 + o.beta * 3, -R + 28, 18, 4); g.restore();
  // ---- speed tape
  tape(g, x0 + 12, cy - 120, 62, 240, o.ias, 10, 4.0, false, s, o);
  // ---- alt tape
  tape(g, x0 + PW - 82, cy - 120, 70, 240, o.alt, 100, 0.4, true, s, o);
  // VSI
  const vx = x0 + PW - 8, vsC = Math.max(-6000, Math.min(6000, o.vs)); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(vx - 4, cy - 110, 10, 220);
  g.strokeStyle = '#3cff9a'; g.lineWidth = 3; g.beginPath(); g.moveTo(vx - 4, cy); g.lineTo(vx + 6, cy - Math.sign(vsC) * Math.sqrt(Math.abs(vsC) / 6000) * 105); g.stroke();
  // heading
  const hy = y0 + PH - 40; g.save(); g.beginPath(); g.rect(cx - 150, hy - 4, 300, 34); g.clip(); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(cx - 150, hy - 4, 300, 34);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.font = '12px ui-monospace,monospace';
  for (let h = Math.floor(o.hdg) - 40; h <= o.hdg + 40; h++) { if (h % 5) continue; const x = cx + (h - o.hdg) * 3.6; g.beginPath(); g.moveTo(x, hy); g.lineTo(x, hy + (h % 10 ? 5 : 9)); g.stroke();
    if (h % 10 === 0) { const hh = ((h % 360) + 360) % 360; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[hh] || String(hh / 10).padStart(2, '0'), x, hy + 22); } }
  if (ap.on && ap.hdg !== null) { const x = cx + angDiff(ap.hdg, o.hdg) * 3.6; g.fillStyle = '#ff4fd8'; g.fillRect(x - 5, hy, 10, 5); }
  const tx = cx + angDiff(o.trk, o.hdg) * 3.6; g.strokeStyle = '#3cff9a'; g.beginPath(); g.moveTo(tx, hy); g.lineTo(tx - 4, hy + 8); g.lineTo(tx + 4, hy + 8); g.closePath(); g.stroke();
  g.restore(); g.fillStyle = '#000'; g.fillRect(cx - 24, hy - 22, 48, 18); g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(cx - 24, hy - 22, 48, 18); g.fillStyle = '#fff'; g.font = 'bold 13px ui-monospace,monospace'; g.textAlign = 'center'; g.fillText(String(Math.round(o.hdg) % 360).padStart(3, '0'), cx, hy - 8);
  // FMA (autopilot annunciator)
  g.font = 'bold 12px ui-monospace,monospace'; g.textAlign = 'left';
  const fma = [ap.on ? 'AP1' : '', ap.on && ap.spd !== null ? `SPD ${ap.spd}` : (ap.at ? 'A/THR' : ''), ap.on ? (ap.mode === 'APPR' ? ap.lat || 'LOC' : `HDG ${String(Math.round(ap.hdg ?? 0)).padStart(3, '0')}`) : '', ap.on ? (ap.mode === 'APPR' ? ap.vert || 'G/S' : ap.vsMode ? `V/S ${ap.vs}` : `ALT ${ap.alt}`) : ''];
  fma.forEach((t, i) => { g.fillStyle = '#3cff9a'; g.fillText(t, x0 + 12 + i * 102, y0 + 18); });
  // warnings
  const warn = []; if (o.stall) warn.push('STALL'); if (o.agl < 2500 && o.vs < -2500 && !o.onGround) warn.push('PULL UP'); if (o.agl < 800 && o.gear < 0.9 && !s.fixedGear && !o.onGround && o.vs < 0) warn.push('TOO LOW GEAR');
  if (o.ias > s.Vne || (s.Mmo && o.mach > s.Mmo)) warn.push('OVERSPEED'); if (o.agl < 1000 && Math.abs(o.roll) > 35) warn.push('BANK ANGLE');
  if (warn.length && (performance.now() / 400 | 0) % 2) { g.fillStyle = '#ff2a2a'; g.font = 'bold 22px system-ui'; g.textAlign = 'center'; g.fillText(warn[0], cx, cy - 60); }
  // ---- systems strip (right)
  const sx = x0 + PW + 14; g.textAlign = 'left'; g.fillStyle = '#9fb3c8'; g.font = '11px system-ui'; let y = y0 + 22;
  const row = (k, v, col = '#fff') => { g.fillStyle = '#8fa2b6'; g.fillText(k, sx, y); g.fillStyle = col; g.font = 'bold 13px ui-monospace,monospace'; g.fillText(v, sx + 92, y); g.font = '11px system-ui'; y += 19; };
  const n1 = (o.eng * (s.cat === 'jet' ? 80 : 100) + (s.cat === 'jet' ? 20 : 0));
  row('THRUST', `${n1.toFixed(1)}% ${o.ab ? 'REHEAT' : ''}${ac.ctl.rev ? ' REV' : ''}`, o.ab ? '#ff8a00' : '#3cff9a');
  bar(g, sx, y - 10, 190, ac.ctl.thr); y += 8;
  row('FLAPS', (s.flapLabels || s.flaps)[ac.ctl.flaps] + (Math.abs(o.flap - ac.ctl.flaps / Math.max(1, s.flaps.length - 1)) > 0.01 ? ' ▸' : ''));
  row('GEAR', s.fixedGear ? 'FIXED' : o.gear > 0.99 ? 'DOWN ●●●' : o.gear < 0.01 ? 'UP' : 'TRANSIT', o.gear > 0.99 ? '#3cff9a' : o.gear < 0.01 ? '#fff' : '#ff4040');
  row('SPOILERS', o.spoil > 0.05 ? `${Math.round(o.spoil * 100)}%` : 'RET', o.spoil > 0.05 ? '#ffb000' : '#fff');
  row('BRAKES', ac.ctl.park ? 'PARK' : ac.ctl.brake > 0 ? 'ON' : 'OFF', ac.ctl.park ? '#ff4040' : '#fff');
  row('TRIM', (ac.ctl.trim * 100).toFixed(0) + (ac.assist ? ' (auto)' : ''));
  row('MACH / TAS', `M${o.mach.toFixed(3)}  ${Math.round(o.tas)}kt`);
  row('GS / G', `${Math.round(o.gs)}kt  ${o.nz.toFixed(2)}G`);
  row('AOA', `${o.alpha.toFixed(1)}°`, o.alpha > 12 ? '#ffb000' : '#fff');
  row('RADIO ALT', o.agl < 2500 ? `${Math.round(o.agl)} ft` : '----');
  row('FUEL', `${Math.round(o.fuel).toLocaleString()} kg`);
  row('WIND', extra.wind);
  row('OAT / QNH', extra.oat);
  if (extra.lastTouch) row('LAST TOUCHDOWN', extra.lastTouch.txt, extra.lastTouch.col);
}
function angDiff(a, b) { return ((a - b + 540) % 360) - 180; }
function bar(g, x, y, w, v) { g.fillStyle = '#223'; g.fillRect(x, y, w, 6); g.fillStyle = '#3cff9a'; g.fillRect(x, y, w * v, 6); }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tape(g, x, y, w, h, val, step, pxPer, right, s, o) {
  g.save(); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const cy = y + h / 2; g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.font = '12px ui-monospace,monospace'; g.textAlign = right ? 'left' : 'right'; g.lineWidth = 1.5;
  const range = h / 2 / pxPer, sub = step / 2;
  if (!right) { // speed bands
    const vs0 = s.Vref / 1.3, band = (a, b, col) => { g.fillStyle = col; g.fillRect(x + w - 6, cy - (b - val) * pxPer, 6, (b - a) * pxPer); };
    band(0, vs0 * 1.05, '#d22'); band(vs0 * 1.05, vs0 * 1.2, '#e8a000'); band(s.Vne, s.Vne + 200, '#d22'); g.fillStyle = '#fff'; }
  for (let v = Math.floor((val - range) / sub) * sub; v <= val + range; v += sub) { if (!right && v < 0) continue; const yy = cy - (v - val) * pxPer;
    g.beginPath(); if (right) { g.moveTo(x, yy); g.lineTo(x + (v % step ? 5 : 10), yy); } else { g.moveTo(x + w, yy); g.lineTo(x + w - (v % step ? 5 : 10), yy); } g.stroke();
    if (v % step === 0 && (right ? v % (step * 2) === 0 : true)) g.fillText(String(v), right ? x + 14 : x + w - 13, yy + 4); }
  g.restore();
  g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.fillRect(x - 2, cy - 13, w + 4, 26); g.strokeRect(x - 2, cy - 13, w + 4, 26);
  g.fillStyle = '#fff'; g.font = 'bold 15px ui-monospace,monospace'; g.textAlign = 'center'; g.fillText(right ? String(Math.round(val / 10) * 10) : String(Math.round(val)), x + w / 2, cy + 5);
  if (!right && Math.abs(o.mach) > 0.4) { g.font = '11px ui-monospace'; g.fillText('M' + o.mach.toFixed(2), x + w / 2, y + h + 14); }
}

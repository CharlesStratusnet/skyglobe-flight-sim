// 6-DOF flight dynamics. State in ECEF (doubles), attitude quaternion body(FRD)->ECEF.
import { geodeticToEcef, ecefToGeodetic, nedBasis, qmul, qnorm, qrot, qconj, qFromHPR, hprFromQ, isa,
  add, sub, scl, dot, cross, len, norm, D2R, R2D } from './geo.js?v=1796338438';

const G0 = 9.80665, RHO0 = 1.225, KT = 1.943844;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sig = x => 1 / (1 + Math.exp(-x));
const approach = (cur, tgt, rate, dt) => cur + clamp(tgt - cur, -rate * dt, rate * dt);

export class Aircraft {
  constructor(spec) { this.spec = spec; this.ctl = { elev: 0, ail: 0, rud: 0, thr: 0, flaps: 0, gear: 1, brake: 0, park: 1, spoil: 0, trim: 0, rev: 0, steer: 0 };
    this.assist = !!spec.fbw; this.rng = 1; }
  reset(latDeg, lonDeg, altM, hdgDeg, speedMs = 0, pitchDeg = 0) {
    const s = this.spec, lat = latDeg * D2R, lon = lonDeg * D2R;
    this.pos = geodeticToEcef(lat, lon, altM);
    this.q = qFromHPR(lat, lon, hdgDeg * D2R, pitchDeg * D2R, 0);
    this.vel = qrot(this.q, [speedMs, 0, 0]);
    this.w = [0, 0, 0];
    this.mass = s.mass + s.fuel * 0.6; this.fuel = s.fuel * 0.6;
    this.flap = 0; this.gearPos = speedMs > 30 && !s.fixedGear ? 0 : 1; this.ctl.gear = this.gearPos;
    this.eng = speedMs > 30 ? 0.8 : 0.0; this.engRunning = true; this.spoil = 0;
    this.crashed = null; this.time = 0; this.gust = [0, 0, 0]; this.gustT = 0; this.trimInt = 0; this.alphaPrev = 0;
    this.out = {}; this.touch = null; this.maxG = 1; this.gearLoad = [];
    if (speedMs > 30) { this.ctl.park = 0; this.ctl.thr = s.cat === 'jet' ? 0.75 : 0.75; }
    else { this.ctl.thr = 0; this.ctl.park = 1; }
    this.updateGeo();
    this.aero = { alpha: 0, beta: 0, V: speedMs, mach: 0, rho: 1.225 }; this.nz = 1; this.computeOutputs();
  }
  gearHeight() { const s = this.spec; let m = 0, xs = 0; for (const g of s.gear) m = Math.max(m, g.p[2]); return m; }
  // pitch angle when sitting on gear (taildraggers sit nose-up)
  groundPitch() { const g = this.spec.gear; const t = g.find(x => x.tailwheel); if (!t) return 0; const m = g[0]; return Math.atan2(m.p[2] - t.p[2], m.p[0] - t.p[0]) * R2D; }
  updateGeo() { const g = ecefToGeodetic(this.pos); this.lat = g[0]; this.lon = g[1]; this.alt = g[2]; this.ned = nedBasis(g[0], g[1]); }

  // env: { ground(latDeg,lonDeg)->m, wind:[n,e,d] m/s, turb:0..1, dT }
  step(dt, env) {
    if (this.crashed) return;
    const sub = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h, env);
    this.computeOutputs(env);
  }

  substep(dt, env) {
    const s = this.spec, c = this.ctl; this.time += dt;
    this.updateGeo();
    const { n, e, d } = this.ned, up = scl(d, -1);
    const atm = isa(this.alt, env.dT || 0), sigma = atm.rho / RHO0;
    // --- systems
    const nflap = s.flaps.length - 1; const flapTgt = nflap ? c.flaps / nflap : 0;
    this.flap = approach(this.flap, flapTgt, 0.12, dt);
    if (!s.fixedGear) this.gearPos = approach(this.gearPos, c.gear, 0.12, dt);
    this.spoil = approach(this.spoil, c.spoil, 1.5, dt);
    // engine
    let thrust = 0;
    const E = s.engines;
    const thrCmd = this.fuel > 0 && this.engRunning ? c.thr : 0;
    // --- air-relative velocity
    const windNED = env.wind || [0, 0, 0];
    this.gustT -= dt;
    if (this.gustT <= 0) { this.gustT = 0.25 + Math.random() * 0.5;
      const tu = (env.turb || 0) * (1.5 + 0.12 * len(windNED)) * clamp(1.4 - this.alt / 8000, 0.4, 1.4);
      this.gustTgt = [(Math.random() - .5) * tu, (Math.random() - .5) * tu, (Math.random() - .5) * tu * 0.7]; }
    if (this.gustTgt) for (let k = 0; k < 3; k++) this.gust[k] += (this.gustTgt[k] - this.gust[k]) * Math.min(1, dt * 2);
    // wind reduces near ground (log profile)
    const agl0 = this._agl ?? 1000, wf = clamp(Math.log(Math.max(agl0, 0.5) / 0.05) / Math.log(10 / 0.05), 0.2, 1.25);
    const wN = windNED[0] * wf + this.gust[0], wE = windNED[1] * wf + this.gust[1], wD = windNED[2] + this.gust[2];
    const windE = add(add(scl(n, wN), scl(e, wE)), scl(d, wD));
    const vAir = sub(this.vel, windE), qi = qconj(this.q);
    const vb = qrot(qi, vAir); // body
    const V = Math.max(len(vb), 0.01);
    const alpha = Math.atan2(vb[2], Math.max(Math.abs(vb[0]), 0.01) * Math.sign(vb[0] || 1));
    const beta = Math.asin(clamp(vb[1] / V, -1, 1));
    const mach = V / atm.a, qbar = 0.5 * atm.rho * V * V;
    if (E.n > 0) {
      if (s.cat === 'jet') {
        const ab = E.ab && thrCmd > 0.96; const tgt = thrCmd;
        this.eng = approach(this.eng, tgt, E.spool * (this.eng < 0.3 ? 0.5 : 1), dt);
        const lapse = Math.pow(sigma, 0.75) * (1 + 0.25 * mach * mach) ;
        let T = E.thrust * (0.05 + 0.95 * Math.pow(this.eng, 1.6)) * lapse;
        if (ab && this.eng > 0.95) T = E.ab * Math.pow(sigma, 0.7) * (1 + 0.6 * mach);
        this.ab = ab && this.eng > 0.95;
        if (c.rev && this.onGround) T *= -0.45;
        thrust = T; this.fuel -= (E.ab && this.ab ? 2.6 : 1) * s.burn * Math.abs(T) * dt;
      } else {
        this.eng = approach(this.eng, thrCmd, E.turbine ? 0.5 : 2.5, dt);
        const P = E.power * (E.turbine ? Math.min(1, sigma * 1.35) : Math.pow(sigma, 1.1)) * (0.04 + 0.96 * this.eng);
        const A = Math.PI * (E.propD / 2) ** 2 * (E.turbine ? 2 : 1);
        const T0 = 0.55 * Math.pow(P, 2 / 3) * Math.cbrt(2 * atm.rho * A);
        const Vx = Math.max(vb[0], 0);
        thrust = 1 / (1 / T0 + Vx / (0.82 * P));
        if (c.rev && this.onGround && E.turbine) thrust *= -0.4;
        this.fuel -= s.burn * (0.25 + 0.75 * this.eng) * dt;
      }
      if (this.fuel <= 0) { this.fuel = 0; }
    }
    this.thrust = thrust; this.mass = s.mass + Math.max(this.fuel, 0);
    // --- flight assist (model-inversion rate command)
    let de = c.elev, da = c.ail, dr = -c.rud;
    const Vn = Math.max(V, 15), p = this.w[0], qq = this.w[1], r = this.w[2];
    const ph = p * s.b / (2 * Vn), qh = qq * s.c / (2 * Vn), rh = r * s.b / (2 * Vn);
    // --- aerodynamic coefficients (controls zero)
    const f = this.flap, flapCL = s.flapCL * f;
    const brakes = s.flapName === 'Airbrakes';
    const CLmaxF = s.CLmax + (brakes ? 0 : 0.8 * flapCL);
    const aS = (CLmaxF - s.CL0 - (brakes ? 0 : flapCL)) / s.CLa;
    const aAbs = Math.abs(alpha);
    const fs = sig((aAbs - aS) / (1.6 * D2R)); this.stallFrac = fs;
    const mc = s.mach, wave = mach > mc.crit ? (mach < 1.05 ? 20 * Math.pow(mach - mc.crit, 3) * 0 + mc.rise * Math.pow((mach - mc.crit) / (1.05 - mc.crit), 2) : (mc.sup ?? mc.rise * 0.6) + (mc.rise - (mc.sup ?? mc.rise * 0.6)) * Math.exp(-(mach - 1.05) * 3)) : 0;
    const machCLa = mach < 0.9 ? 1 / Math.sqrt(1 - Math.min(mach, 0.85) ** 2 * 0.7) : (mach < 1.2 ? 1.25 : 1.25 * Math.sqrt(1.44 - 1) / Math.sqrt(mach * mach - 1));
    let CLatt = s.CL0 + (brakes ? 0 : flapCL) + s.CLa * machCLa * alpha + s.CLq * qh;
    const CLsep = 1.15 * Math.sin(2 * alpha) * (1 + 0.3 * f);
    let CL = (1 - fs) * CLatt + fs * CLsep;
    const spoilerFrac = this.spoil;
    CL *= 1 - 0.45 * spoilerFrac * (s.spoilers ? 1 : 0) - (brakes ? 0.15 * f : 0);
    const gearDrag = s.fixedGear ? 0 : 0.018 * this.gearPos * (s.cat === 'jet' ? 1 : 1.2);
    const hb = Math.max((this._agl ?? 1e4) + (s.gear[1]?.p[2] || 2) * 0.3, 0.5) / s.b; // height over span
    const ge = hb < 1.2 ? (16 * hb) ** 2 / (1 + (16 * hb) ** 2) : 1; this.groundEffect = 1 - ge;
    if (hb < 1.2) CL *= 1 + 0.12 * Math.max(0, 1 - hb / 1.2) ** 2;
    const CDi = s.k * (CLatt * (1 - fs)) ** 2 * ge;
    let CD = s.CD0 + CDi + s.flapCD * f * (brakes ? 1.4 : 1) + gearDrag + wave + 0.06 * spoilerFrac + 1.6 * Math.sin(aAbs) ** 2 * fs + 0.5 * Math.abs(Math.sin(beta)) ** 2;
    if (s.speedbrake) CD += 0.04 * spoilerFrac;
    let CY = s.CYb * beta;
    const Clp = s.Clp * (1 - 1.4 * fs);
    let Cl = s.Clb * beta + Clp * ph + s.Clr * rh * (1 + CL);
    let Cm = s.Cm0 + s.Cma * alpha - 0.05 * f * (s.cat === 'jet' ? 1 : 0.6) + s.Cmq * qh + s.Cmadot * ((alpha - this.alphaPrev) / dt) * s.c / (2 * Vn) - 0.3 * fs * Math.sign(alpha) * 0.3;
    this.alphaPrev = alpha;
    let Cn = s.Cnb * beta + s.Cnr * rh + s.Cnp * ph;
    // stall wing-drop asymmetry
    if (fs > 0.3) { Cl += (Math.sin(this.time * 1.7) * 0.6 + Math.sin(this.time * 4.3) * 0.4) * 0.03 * fs; }
    // prop torque / p-factor
    if (E.n === 1 && s.cat === 'prop') { const pf = thrust / (qbar * s.S + 300); Cn -= 0.004 * pf; Cl -= 0.002 * pf; }
    // dynamic pressure on controls including propwash
    let qc = qbar;
    if (s.cat !== 'jet' && E.n > 0) qc += 0.6 * Math.max(thrust, 0) / (Math.PI * (E.propD / 2) ** 2) * (E.n === 1 ? 1 : 0.3);
    const qS = qbar * s.S, qcS = Math.max(qc, 1) * s.S;
    if (this.assist) {
      const Iy = s.I[1], Ix = s.I[0], Iz = s.I[2];
      const gl = s.gLimit[1];
      // pitch: command pitch rate; neutral stick holds flight path (with gravity compensation in bank)
      const [hdg0, pit0, rol0] = hprFromQ(this.q, this.lat, this.lon);
      const gcomp = Math.cos(pit0) * (1 / Math.max(Math.cos(rol0), 0.35) - Math.cos(rol0)) * G0 / Math.max(V, 20);
      const maxQ = clamp(gl * G0 / Math.max(V, 30), 0.15, 0.45);
      let qcmd = c.elev * -maxQ + (Math.abs(rol0) < 1.2 ? gcomp * Math.sign(Math.cos(rol0)) : 0) + this.trimInt;
      if (Math.abs(c.elev) < 0.02 && !this.onGround) this.trimInt += (0 - qq) * 0; // hold
      // alpha protection
      const aMax = aS * 0.92; if (alpha > aMax - 2 * D2R) qcmd = Math.min(qcmd, (aMax - alpha) * 2);
      if (this.onGround && V < s.Vr / KT * 0.85) qcmd = c.elev * -0.15;
      const qdot = (qcmd - qq) * 4;
      const needM = Iy * qdot - (Iz - Ix) * p * r;
      const M0 = qS * s.c * Cm;
      de = clamp((needM - M0) / (qcS * s.c * s.Cmde) / (s.maxDe * D2R), -1, 1);
      // roll: rate command, attitude hold, bank limit 67
      let pcmd = c.ail * (s.cat === 'jet' && !s.gLimit[1] > 5 ? 0.25 : clamp(1.2 * s.Clda / 0.18, 0.2, 1.4));
      if (s.id === 'a320' || s.id === 'b738' || s.id === 'b744' || s.id === 'concorde') pcmd = c.ail * 0.26;
      if (Math.abs(c.ail) < 0.05) { if (this.rollHold === undefined) this.rollHold = Math.abs(rol0) < 6 * D2R ? 0 : rol0; pcmd = clamp((this.rollHold - rol0) * 1.5, -0.3, 0.3); } else this.rollHold = undefined;
      if (Math.abs(rol0) > 67 * D2R && Math.sign(c.ail) === Math.sign(rol0) && s.gLimit[1] < 5) pcmd = -(Math.abs(rol0) - 67 * D2R) * Math.sign(rol0);
      if (Math.abs(rol0) > 33 * D2R && Math.abs(c.ail) < 0.05 && s.gLimit[1] < 5) { this.rollHold = 33 * D2R * Math.sign(rol0); }
      if (this.onGround) pcmd = c.ail * 0.2;
      const pdot = (pcmd - p) * 5;
      const L0 = qS * s.b * Cl;
      da = clamp((Ix * pdot - L0) / (qcS * s.b * s.Clda) / (s.maxDa * D2R), -1, 1);
      // yaw damper / turn coordination
      if (!this.onGround) { const N0 = qS * s.b * Cn; const rdot = beta * 4 - r * 2.5; dr = clamp(-c.rud + ((Iz * rdot - N0) / (qcS * s.b * s.Cndr)) / (s.maxDr * D2R) * 0.5, -1, 1); }
    } else {
      de = clamp(de + c.trim, -1, 1);
    }
    this.surf = { de, da, dr };
    const dE = de * s.maxDe * D2R, dA = da * s.maxDa * D2R, dR = dr * s.maxDr * D2R;
    // control contributions use propwash qc
    const kq = qc / Math.max(qbar, 1e-3);
    CL += s.CLde * dE * Math.min(kq, 3) * 0.3;
    Cm += s.Cmde * dE * kq * (1 - 0.5 * fs);
    Cl += (s.Clda * dA) * Math.min(kq, 1.5) * (1 - 0.5 * fs) + s.Cldr * dR * kq;
    Cn += s.Cnda * dA + s.Cndr * dR * kq;
    CY += s.CYdr * dR * kq;
    // forces body
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    const Fb = [qS * (-CD * ca + CL * sa) + thrust, qS * CY, qS * (-CD * sa - CL * ca)];
    const Mb = [qS * s.b * Cl, qS * s.c * Cm, qS * s.b * Cn];
    // jet engine thrust line below CG adds slight nose-up
    if (s.cat === 'jet' && s.model.wingZ > 0.5) Mb[1] += thrust * 0.6;
    // --- ground contact
    let Fw = qrot(this.q, Fb); // world
    const grav = scl(up, -G0 * (6371000 / (6371000 + this.alt)) ** 2 * this.mass);
    Fw = add(Fw, grav);
    let Mg = [0, 0, 0];
    const latD = this.lat * R2D, lonD = this.lon * R2D;
    const gh = env.ground(latD, lonD);
    this.groundH = gh;
    const agl = this.alt - gh; this._agl = agl;
    this.onGround = false; this.gearLoad.length = 0;
    if (agl < 60) {
      // ground plane normal from samples ~3m apart
      const dl = 3 / 111320, gN = env.ground(latD + dl, lonD), gE = env.ground(latD, lonD + dl / Math.max(Math.cos(this.lat), 0.05));
      const nrmL = norm([-(gN - gh) / 3, -(gE - gh) / 3, 1]); // n,e,up components
      const nrm = add(add(scl(n, nrmL[0]), scl(e, nrmL[1])), scl(up, nrmL[2]));
      const g0p = sub(this.pos, scl(up, agl)); // ground point below CG
      const wW = qrot(this.q, this.w);
      const nG = s.gear.length, mgShare = this.mass * G0 / Math.min(nG, 3);
      const steerAng = (s.cat === 'jet' ? 0.5 : 0.55) * clamp(c.rud + (c.steer || 0), -1, 1) * clamp(1.2 - V / 40, 0.15, 1);
      const pts = s.gear;
      for (let gi = 0; gi < pts.length; gi++) {
        const g = pts[gi];
        const active = s.fixedGear || this.gearPos > 0.95;
        const pb = active ? g.p : [g.p[0], g.p[1], g.p[2] * 0.35];
        const rw = qrot(this.q, pb), pw = add(this.pos, rw);
        const pen = -dot(sub(pw, g0p), nrm);
        if (pen <= 0) { this.gearLoad.push(0); continue; }
        const vp = add(this.vel, cross(wW, rw)), vn = dot(vp, nrm);
        if (!active) { this.crash('Gear-up landing'); return; }
        if (vn < -(s.cat === 'jet' ? 4.2 : 3.6) ) { this.crash(`Hard landing (${(-vn * 196.85).toFixed(0)} fpm)`); return; }
        if (!this.touch && !this.wasOnGround) this.touch = { vs: vn * 196.85, t: this.time };
        const k = mgShare / 0.12 * (g.tailwheel ? 0.4 : 1), cdmp = 2 * 0.6 * Math.sqrt(k * this.mass / 3);
        let N = Math.max(0, k * Math.min(pen, 0.6) - cdmp * vn);
        if (pen > 0.6) N += k * 20 * (pen - 0.6);
        this.gearLoad.push(N);
        // wheel axes
        let fwd = qrot(this.q, [1, 0, 0]);
        if (g.steer) { const rgt = qrot(this.q, [0, 1, 0]); fwd = add(scl(fwd, Math.cos(steerAng)), scl(rgt, Math.sin(steerAng))); }
        fwd = norm(sub(fwd, scl(nrm, dot(fwd, nrm)))); const lat = cross(nrm, fwd);
        const vl = dot(vp, fwd), vs = dot(vp, lat);
        const brk = g.brake ? Math.max(c.brake, c.park) : 0;
        const mu = 0.02 + 0.65 * brk;
        const Fl = -mu * N * Math.tanh(vl / 0.3);
        const Fs = -0.85 * N * Math.tanh(vs / 0.25) * (g.tailwheel ? 0.6 : 1);
        const Fg = add(add(scl(nrm, N), scl(fwd, Fl)), scl(lat, Fs));
        Fw = add(Fw, Fg);
        Mg = add(Mg, cross(rw, Fg));
        this.onGround = true;
      }
      // crash points (nose, tail, wingtips)
      const L = s.model.L, b2 = s.b / 2;
      const mg = s.gear.find(g => g.brake) || s.gear[1], tsA = (s.tailStrike || (s.gear.some(g => g.tailwheel) ? 25 : 12)) * D2R;
      const tx = s.model.noseX - L, tz = mg.p[2] - (mg.p[0] - tx) * Math.tan(tsA);
      const crashPts = [[s.model.noseX, 0, s.model.D * 0.5], [tx, 0, tz], [0, b2, 0.1 - Math.tan((s.model.dihedral || 0) * D2R) * b2], [0, -b2, 0.1 - Math.tan((s.model.dihedral || 0) * D2R) * b2]];
      if (s.id !== 'glider') for (const pb of crashPts) { const pw = add(this.pos, qrot(this.q, pb)); if (-dot(sub(pw, g0p), nrm) > 0.05) { this.crash(agl > 3 ? 'Collided with terrain' : (pb[1] ? 'Wing strike' : (pb[0] > 0 ? 'Nose strike / prop strike' : 'Tail strike'))); return; } }
      if (agl < -2) { this.crash('Collided with terrain'); return; }
    }
    if (this.onGround && !this.wasOnGround && this.touch && this.time - this.touch.t < 0.05) this.lastTouch = this.touch;
    if (!this.onGround) this.touch = null;
    this.wasOnGround = this.onGround;
    // --- integrate
    const acc = scl(Fw, 1 / this.mass);
    this.accW = acc;
    this.vel = add(this.vel, scl(acc, dt));
    this.pos = add(this.pos, scl(this.vel, dt));
    const Mt = add(Mb, qrot(qi, Mg));
    const I = s.I, w = this.w;
    const Iw = [I[0] * w[0], I[1] * w[1], I[2] * w[2]], gyro = cross(w, Iw);
    this.w = [w[0] + (Mt[0] - gyro[0]) / I[0] * dt, w[1] + (Mt[1] - gyro[1]) / I[1] * dt, w[2] + (Mt[2] - gyro[2]) / I[2] * dt];
    if (this.onGround && V < 0.5 && c.park) { this.vel = scl(this.vel, 0.9); this.w = scl(this.w, 0.9); }
    const dq = qmul(this.q, [0, this.w[0], this.w[1], this.w[2]]);
    this.q = qnorm([this.q[0] + 0.5 * dq[0] * dt, this.q[1] + 0.5 * dq[1] * dt, this.q[2] + 0.5 * dq[2] * dt, this.q[3] + 0.5 * dq[3] * dt]);
    // load factor (body z specific force)
    const sf = qrot(qi, sub(Fw, grav));
    this.nz = -sf[2] / (this.mass * G0);
    this.aero = { alpha, beta, V, mach, qbar, rho: atm.rho, CL, CD, T: atm.T, p: atm.p };
    if (this.nz > s.gLimit[1] * 1.5 + 0.5 || this.nz < s.gLimit[0] * 1.5 - 0.5) this.crash(`Structural failure (${this.nz.toFixed(1)} G)`);
    if (Math.sqrt(sigma) * V * KT > s.Vne * 1.25 && (!s.Mmo || mach > s.Mmo * 1.08)) this.crash('Overspeed — structural failure');
  }
  crash(reason) { if (!this.crashed) { this.crashed = reason; this.crashVel = this.vel.slice(); this.crashW = this.w.slice(); this.crashPos = this.pos.slice(); this.crashQ = this.q.slice(); this.vel = [0, 0, 0]; this.w = [0, 0, 0]; } }
  computeOutputs(env) {
    this.updateGeo();
    const [hdg, pit, rol] = hprFromQ(this.q, this.lat, this.lon);
    const { n, e, d } = this.ned, a = this.aero || { alpha: 0, beta: 0, V: 0, mach: 0, rho: RHO0 };
    const vN = dot(this.vel, n), vE = dot(this.vel, e), vD = dot(this.vel, d);
    const o = this.out;
    o.hdg = (hdg * R2D + 360) % 360; o.pitch = pit * R2D; o.roll = rol * R2D;
    o.tas = a.V * KT; o.ias = a.V * Math.sqrt(a.rho / RHO0) * KT; o.gs = Math.hypot(vN, vE) * KT; o.mach = a.mach;
    o.trk = (Math.atan2(vE, vN) * R2D + 360) % 360; o.vs = -vD * 196.85; o.alt = this.alt * 3.28084;
    o.agl = (this.alt - (this.groundH ?? 0)) * 3.28084; o.alpha = a.alpha * R2D; o.beta = a.beta * R2D;
    o.nz = this.nz ?? 1; o.stall = (this.stallFrac || 0) > 0.5 && !this.onGround; o.fuel = this.fuel; o.thrust = this.thrust;
    o.lat = this.lat * R2D; o.lon = this.lon * R2D; o.onGround = this.onGround; o.eng = this.eng; o.ab = !!this.ab;
    o.flap = this.flap; o.gear = this.gearPos; o.spoil = this.spoil; o.fpa = Math.atan2(-vD, Math.hypot(vN, vE)) * R2D;
  }
}

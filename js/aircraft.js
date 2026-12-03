// Aircraft data. Body frame FRD (x fwd, y right, z down), metres, origin at CG.
// Aero derivatives are per-radian; values from published/textbook data where known, tuned for plausible handling.
const base = {
  CL0: 0.25, CLa: 5.0, CLde: 0.4, CLq: 4, CLmax: 1.55, alphaStall: 15, CD0: 0.03, k: 0.054, CDde: 0.0,
  CYb: -0.4, CYdr: 0.15, Clb: -0.09, Clp: -0.48, Clr: 0.10, Clda: 0.18, Cldr: 0.012,
  Cm0: 0.04, Cma: -1.0, Cmq: -12, Cmde: -1.2, Cmadot: -5, Cnb: 0.07, Cnr: -0.10, Cnp: -0.03, Cnda: -0.006, Cndr: -0.07,
  maxDe: 25, maxDa: 18, maxDr: 25, mach: { crit: 0.75, rise: 0.06 }, gLimit: [ -3.8, 6 ], Vne: 300,
};
const tri = (xn, xm, ym, z) => [
  { p: [xn, 0, z], k: 0, steer: true, brake: false }, { p: [xm, ym, z], k: 0, brake: true }, { p: [xm, -ym, z], k: 0, brake: true }];
const tail = (xm, ym, z, xt, zt) => [
  { p: [xm, ym, z], brake: true }, { p: [xm, -ym, z], brake: true }, { p: [xt, 0, zt], steer: true, tailwheel: true }];

export const FLEET = [
  { id: 'b738', name: 'Boeing 737-800', cat: 'jet', tailStrike: 11, mass: 62000, I: [2.3e6, 4.1e6, 6.1e6], S: 124.6, b: 35.8, c: 3.96,
    engines: { n: 2, thrust: 2 * 121e3, spool: 0.25 }, fuel: 18000, burn: 0.000017,
    CL0: 0.25, CLa: 5.5, CLmax: 1.45, alphaStall: 14, CD0: 0.0205, k: 0.043, Cma: -1.3, Cmq: -22, Cmde: -1.5, Clda: 0.12, Clp: -0.45, Cnb: 0.13, Cnr: -0.25, Cndr: -0.1,
    mach: { crit: 0.78, rise: 0.06 }, flaps: [0, 1, 5, 15, 30, 40], flapCL: 1.3, flapCD: 0.07,
    gear: tri(14.0, -1.3, 2.85, 2.9), eye: [17.4, -0.55, -0.95], Vr: 145, Vref: 140, Vne: 340, Mmo: 0.82, ceiling: 12500, gLimit: [-1, 2.5], spoilers: true, reverser: true,
    model: { L: 39.5, D: 3.76, wingX: 1.0, wingZ: 0.95, root: 7.3, tip: 1.3, sweep: 25, dihedral: 6, tailX: -17.0, hspan: 14.3, hchord: 3.4, vh: 6.0, eng: 'podjet', engY: [4.9], engD: 1.9, engL: 4.0, color: [0.97, 0.97, 0.98], stripe: [0.85, 0.1, 0.12], noseX: 18.5 } },
  { id: 'b744', name: 'Boeing 747-400', cat: 'jet', tailStrike: 11, mass: 290000, I: [24e6, 45e6, 67e6], S: 541, b: 64.4, c: 8.3,
    engines: { n: 4, thrust: 4 * 252e3, spool: 0.2 }, fuel: 150000, burn: 0.000016,
    CL0: 0.25, CLa: 5.5, CLmax: 1.5, alphaStall: 14, CD0: 0.019, k: 0.045, Cma: -1.4, Cmq: -24, Cmde: -1.4, Clda: 0.10, Clp: -0.42, Cnb: 0.15, Cnr: -0.28, Cndr: -0.1,
    mach: { crit: 0.84, rise: 0.06 }, flaps: [0, 1, 5, 10, 20, 25, 30], flapCL: 1.35, flapCD: 0.07,
    gear: tri(25.6, -2.0, 5.5, 4.6), eye: [31.5, -0.6, -6.6], Vr: 165, Vref: 150, Vne: 365, Mmo: 0.92, ceiling: 13700, gLimit: [-1, 2.5], spoilers: true, reverser: true,
    model: { L: 70.6, D: 6.5, wingX: 2.0, wingZ: 1.8, root: 14.8, tip: 4.0, sweep: 37.5, dihedral: 7, hump: true, tailX: -31, hspan: 22, hchord: 7, vh: 11, eng: 'podjet', engY: [11.8, 21.0], engD: 2.7, engL: 5.6, color: [0.97, 0.97, 0.98], stripe: [0.85, 0.1, 0.12], noseX: 33 } },
  { id: 'b77w', name: 'Boeing 777-300ER', cat: 'jet', tailStrike: 9.5, mass: 260000, I: [21e6, 50e6, 70e6], S: 436.8, b: 64.8, c: 7.9,
    engines: { n: 2, thrust: 2 * 513e3, spool: 0.18 }, fuel: 120000, burn: 0.000015,
    CL0: 0.25, CLa: 5.6, CLmax: 1.5, alphaStall: 14, CD0: 0.0185, k: 0.042, Cma: -1.4, Cmq: -25, Cmde: -1.4, Clda: 0.10, Clp: -0.42, Cnb: 0.15, Cnr: -0.28, Cndr: -0.11,
    mach: { crit: 0.84, rise: 0.06 }, flaps: [0, 1, 5, 15, 20, 25, 30], flapCL: 1.35, flapCD: 0.07,
    gear: tri(30.0, -2.0, 5.5, 4.4), eye: [34.5, -0.6, -1.9], Vr: 170, Vref: 150, Vne: 330, Mmo: 0.89, ceiling: 13100, gLimit: [-1, 2.5], fbw: true, spoilers: true, reverser: true,
    model: { L: 73.9, D: 6.2, wingX: 2.0, wingZ: 1.8, root: 14.0, tip: 3.0, sweep: 31.6, dihedral: 6, tailX: -32, hspan: 21.5, hchord: 6.5, vh: 10.5, eng: 'podjet', engY: [9.6], engD: 3.4, engL: 7.3, color: [0.97, 0.97, 0.98], stripe: [0.85, 0.1, 0.12], noseX: 36 } },
  { id: 'a320', name: 'Airbus A320neo', cat: 'jet', tailStrike: 11.5, mass: 64000, I: [2.4e6, 4.2e6, 6.3e6], S: 122.6, b: 35.8, c: 4.29,
    engines: { n: 2, thrust: 2 * 120e3, spool: 0.25 }, fuel: 18000, burn: 0.000016,
    CL0: 0.25, CLa: 5.6, CLmax: 1.45, alphaStall: 14, CD0: 0.0195, k: 0.041, Cma: -1.3, Cmq: -22, Cmde: -1.5, Clda: 0.12, Clp: -0.45, Cnb: 0.13, Cnr: -0.25, Cndr: -0.1,
    mach: { crit: 0.79, rise: 0.06 }, flaps: [0, 1, 2, 3, 4], flapLabels: ['UP', '1', '2', '3', 'FULL'], flapCL: 1.25, flapCD: 0.06,
    gear: tri(12.6, -1.4, 3.8, 3.4), eye: [16.8, -0.55, -1.1], Vr: 140, Vref: 135, Vne: 350, Mmo: 0.82, ceiling: 12000, fbw: true, gLimit: [-1, 2.5], spoilers: true, reverser: true,
    model: { L: 37.6, D: 3.95, wingX: 0.8, wingZ: 1.0, root: 7.0, tip: 1.6, sweep: 25, dihedral: 5, tailX: -16.5, hspan: 12.4, hchord: 3.6, vh: 6.0, eng: 'podjet', engY: [5.75], engD: 2.1, engL: 4.4, color: [0.97, 0.97, 0.98], stripe: [0.05, 0.25, 0.55], noseX: 17.5 } },
  { id: 'a388', name: 'Airbus A380-800', cat: 'jet', tailStrike: 11, mass: 480000, I: [45e6, 90e6, 130e6], S: 845, b: 79.75, c: 12.0,
    engines: { n: 4, thrust: 4 * 311e3, spool: 0.18 }, fuel: 200000, burn: 0.000015,
    CL0: 0.25, CLa: 5.4, CLmax: 1.5, alphaStall: 14, CD0: 0.019, k: 0.04, Cma: -1.4, Cmq: -26, Cmde: -1.4, Clda: 0.10, Clp: -0.42, Cnb: 0.15, Cnr: -0.3, Cndr: -0.1,
    mach: { crit: 0.85, rise: 0.06 }, flaps: [0, 1, 2, 3, 4], flapLabels: ['UP', '1', '2', '3', 'FULL'], flapCL: 1.3, flapCD: 0.065,
    gear: tri(28, -2.5, 6.0, 5.2), eye: [33, -0.6, -2.5], Vr: 160, Vref: 140, Vne: 340, Mmo: 0.89, ceiling: 13100, fbw: true, gLimit: [-1, 2.5], spoilers: true, reverser: true,
    model: { L: 72.7, D: 7.1, dd: true, wingX: 3.0, wingZ: 2.2, root: 17.5, tip: 4.0, sweep: 33.5, dihedral: 5.6, tailX: -33, hspan: 30.4, hchord: 8, vh: 12, eng: 'podjet', engY: [15.3, 25.8], engD: 3.0, engL: 6.0, color: [0.97, 0.97, 0.98], stripe: [0.85, 0.1, 0.12], noseX: 35 } },
  { id: 'f35', name: 'Lockheed Martin F-35A Lightning II', cat: 'jet', tailStrike: 15, mass: 17000, I: [26000, 160000, 180000], S: 42.7, b: 10.7, c: 4.6,
    engines: { n: 1, thrust: 125e3, ab: 191e3, spool: 0.6 }, fuel: 5000, burn: 0.000022,
    CL0: 0.05, CLa: 3.5, CLmax: 1.6, alphaStall: 30, CD0: 0.023, k: 0.13, Cma: -0.35, Cmq: -6, Cmde: -0.9, Cm0: 0, Clda: 0.12, Clp: -0.35, Cnb: 0.15, Cnr: -0.35, Cndr: -0.06,
    maxDe: 25, maxDa: 21, mach: { crit: 0.9, rise: 0.035, sup: 0.028 }, flaps: [0], flapCL: 0, flapCD: 0, fbw: true, gLimit: [-3, 9],
    gear: tri(5.0, -0.6, 1.6, 2.0), eye: [5.0, 0, -1.0], Vr: 150, Vref: 145, Vne: 700, Mmo: 1.6, ceiling: 15200, speedbrake: true,
    model: { L: 15.7, D: 1.7, wingX: -1.6, wingZ: 0.1, root: 6.0, tip: 1.6, sweep: 33, dihedral: 0, tailX: -6.0, hspan: 6.8, hchord: 2.2, vh: 2.6, eng: 'internal', canopy: true, twinTail: true, color: [0.42, 0.44, 0.46], stripe: [0.38, 0.4, 0.42], noseX: 8.0 } },
  { id: 'concorde', name: 'Concorde', cat: 'jet', tailStrike: 14, mass: 150000, I: [1.2e6, 18e6, 19e6], S: 358, b: 25.6, c: 27.7,
    engines: { n: 4, thrust: 4 * 140e3, ab: 4 * 169e3, spool: 0.25 }, fuel: 95000, burn: 0.00002,
    CL0: 0.0, CLa: 2.6, CLmax: 1.15, alphaStall: 24, CD0: 0.0135, k: 0.19, Cma: -0.2, Cmq: -2.5, Cmde: -0.3, Cm0: 0.0, Clda: 0.06, Clp: -0.25, Cnb: 0.10, Cnr: -0.2, Cndr: -0.05, Cmadot: -0.5,
    mach: { crit: 0.95, rise: 0.012, sup: 0.008 }, flaps: [0], flapCL: 0, flapCD: 0, fbw: false, gLimit: [-1, 2.5],
    gear: tri(18, -3.0, 3.85, 5.0), eye: [27.5, -0.5, -0.8], Vr: 195, Vref: 162, Vne: 530, Mmo: 2.04, ceiling: 18300,
    model: { L: 61.7, D: 2.9, wingX: -10, wingZ: 0.9, root: 27, tip: 1.5, sweep: 60, dihedral: 0, delta: true, tailX: -26, hspan: 0, hchord: 0, vh: 9, eng: 'concorde', color: [0.98, 0.98, 0.99], stripe: [0.05, 0.1, 0.35], noseX: 32 } },
];
for (let i = 0; i < FLEET.length; i++) {
  const a = { ...base, ...FLEET[i] };
  a.mach = { ...base.mach, ...(FLEET[i].mach || {}) };
  a.AR = a.b * a.b / a.S;
  FLEET[i] = a;
}
export const byId = id => FLEET.find(a => a.id === id) || FLEET[0];

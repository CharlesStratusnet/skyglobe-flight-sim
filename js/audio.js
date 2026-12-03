// Synthesised engine, wind, rolling, warnings + voice callouts.
export class Audio {
  constructor() { this.ctx = null; this.calls = new Set(); this.lastSpeak = 0; }
  start() { if (this.ctx) return; const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(); const out = this.out = c.createGain(); out.gain.value = 0.5; out.connect(c.destination);
    const noise = (() => { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
    const src = () => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    // jet whine (two oscillators) + roar (filtered noise)
    this.whine = c.createOscillator(); this.whine.type = 'sawtooth'; this.whineG = c.createGain(); this.whineG.gain.value = 0; const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 8;
    this.whine.connect(wf).connect(this.whineG).connect(out); this.whine.start(); this.wf = wf;
    this.roar = src(); this.roarF = c.createBiquadFilter(); this.roarF.type = 'lowpass'; this.roarG = c.createGain(); this.roarG.gain.value = 0; this.roar.connect(this.roarF).connect(this.roarG).connect(out);
    this.wind = src(); this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.Q.value = 0.6; this.windG = c.createGain(); this.windG.gain.value = 0; this.wind.connect(this.windF).connect(this.windG).connect(out);
    this.roll = src(); this.rollF = c.createBiquadFilter(); this.rollF.type = 'lowpass'; this.rollF.frequency.value = 180; this.rollG = c.createGain(); this.rollG.gain.value = 0; this.roll.connect(this.rollF).connect(this.rollG).connect(out);
    this.horn = c.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 420; this.hornG = c.createGain(); this.hornG.gain.value = 0; this.horn.connect(this.hornG).connect(out); this.horn.start(); }
  thump(v) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = 60; o.frequency.exponentialRampToValueAtTime(30, c.currentTime + 0.3); g.gain.value = Math.min(1, v); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4); o.connect(g).connect(this.out); o.start(); o.stop(c.currentTime + 0.5); }
  boom() { if (!this.ctx) return; const c = this.ctx, b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = c.createGain(); g.gain.value = 2.5; s.connect(f).connect(g).connect(this.out); s.start(); }
  say(t) { if (!window.speechSynthesis) return; const now = performance.now(); if (now - this.lastSpeak < 900) return; this.lastSpeak = now; const u = new SpeechSynthesisUtterance(t); u.rate = 1.15; u.pitch = 0.8; u.volume = 0.9; speechSynthesis.speak(u); }
  update(o, ac, view, muted) {
    if (!this.ctx) return; const t = this.ctx.currentTime, s = ac.spec, inside = view === 'cockpit';
    this.out.gain.setTargetAtTime(muted ? 0 : 0.6, t, 0.1);
    const e = ac.crashed ? 0 : o.eng, ab = o.ab ? 1 : 0;
    this.whine.frequency.setTargetAtTime(400 + e * 2600, t, 0.1); this.wf.frequency.setTargetAtTime(900 + e * 3400, t, 0.1);
    this.whineG.gain.setTargetAtTime((0.015 + 0.04 * e) * (inside ? 0.4 : 1), t, 0.1);
    this.roarF.frequency.setTargetAtTime(200 + e * 900 + ab * 800, t, 0.1); this.roarG.gain.setTargetAtTime((0.05 + 0.35 * e * e + ab * 0.5) * (inside ? 0.35 : 1), t, 0.1);
    const spd = Math.min(1, o.tas / 350); this.windF.frequency.setTargetAtTime(300 + spd * 1500, t, 0.2); this.windG.gain.setTargetAtTime(spd * spd * 0.25 * (inside ? 1 : 0.6), t, 0.2);
    this.rollG.gain.setTargetAtTime(o.onGround ? Math.min(0.5, o.gs / 120) : 0, t, 0.05);
    this.hornG.gain.setTargetAtTime(o.stall || (o.alpha > ac.spec.alphaStall * 0.9 && !o.onGround) ? 0.05 * ((t * 4 | 0) % 2) : 0, t, 0.01);
    // GPWS radio altitude callouts on descent
    if (!o.onGround && o.vs < -100) { for (const h of [2500, 1000, 500, 100, 50, 40, 30, 20, 10]) if (o.agl < h && o.agl > h - 60 && !this.calls.has(h)) { this.calls.add(h); this.say(h === 2500 ? 'twenty five hundred' : h >= 100 ? String(h) : String(h)); } }
    if (o.agl > 3000) this.calls.clear();
    if (!o.onGround && o.agl < 2000 && o.vs < -3000 && ((t * 1) | 0) % 2 === 0) this.say('pull up');
  }
}

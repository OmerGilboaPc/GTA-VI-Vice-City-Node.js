// Fully synthesized audio: procedural radio stations (synthwave, latin, hip-hop, lo-fi),
// engines (car / boat / heli / plane), sirens, guns, explosions, UI blips and ambience (waves, city, rain).
import { NAMES } from '../config/names.js';
import { clamp } from '../core/math.js';

const STATIONS = NAMES.radio;
// chord progressions (semitones from root) and tempo per station
const STYLE = {
  neon: { bpm: 104, root: 45, prog: [[0, 3, 7, 10], [-4, 0, 3, 7], [-2, 2, 5, 9], [-7, -3, 0, 3]], swing: 0, kick: [0, 8], snare: [4, 12], hat: 2, bassPat: [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0], wave: 'sawtooth', lead: 'square', arp: true },
  sol: { bpm: 96, root: 50, prog: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [5, 9, 12]], swing: 0, kick: [0, 7, 8, 15], snare: [3, 6, 11, 14], hat: 1, bassPat: [0, -1, -1, 7, 0, -1, 7, -1, 0, -1, -1, 7, 0, -1, 7, -1], wave: 'triangle', lead: 'triangle', arp: false, clave: true },
  block: { bpm: 86, root: 41, prog: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]], swing: 0.12, kick: [0, 3, 10], snare: [4, 12], hat: 1, bassPat: [0, -1, -1, 0, -1, -1, -1, -1, 0, -1, 3, -1, -1, -1, -1, -1], wave: 'sine', lead: 'square', arp: false, rolls: true },
  tide: { bpm: 78, root: 48, prog: [[0, 4, 7, 11], [-3, 0, 4, 7], [2, 5, 9, 12], [-5, -1, 2, 5]], swing: 0.18, kick: [0, 10], snare: [8], hat: 2, bassPat: [0, -1, -1, -1, -1, -1, 7, -1, 0, -1, -1, -1, 5, -1, -1, -1], wave: 'sine', lead: 'sine', arp: false, vinyl: true },
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Audio {
  constructor(game) {
    this.game = game;
    this.ctx = null;
    const s = JSON.parse(localStorage.getItem('pl.audio') || '{}');
    this.master = s.master ?? 0.8; this.radioVol = s.radio ?? 0.55; this.sfxVol = s.sfx ?? 0.9;
    this.station = 0; this.lastStation = 1;
    this.step = 0; this.nextT = 0; this.bar = 0; this.seed = 1;
    this.siren = null; this.engine = null;
  }

  // must be called from a user gesture
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = this.ctx = new C();
    this.out = ctx.createGain(); this.out.gain.value = this.master;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.out.connect(comp); comp.connect(ctx.destination);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = this.sfxVol; this.sfxBus.connect(this.out);
    this.radioBus = ctx.createGain(); this.radioBus.gain.value = 0; this.radioBus.connect(this.out);
    // radio "car speaker" filter
    this.radioLP = ctx.createBiquadFilter(); this.radioLP.type = 'lowpass'; this.radioLP.frequency.value = 9000;
    this.radioLP.connect(this.radioBus);
    this.radioIn = ctx.createGain(); this.radioIn.gain.value = 0.5; this.radioIn.connect(this.radioLP);
    // simple delay send for space
    this.delay = ctx.createDelay(1); this.delay.delayTime.value = 60 / 104 * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.28; const dl = ctx.createGain(); dl.gain.value = 0.22;
    this.delay.connect(fb); fb.connect(this.delay); this.delay.connect(dl); dl.connect(this.radioIn);
    // noise buffer
    const len = ctx.sampleRate * 2, nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = nb;
    this.buildEngine(); this.buildAmbience(); this.buildSiren();
    this.nextT = ctx.currentTime + 0.1;
  }

  setVolume(which, v) {
    if (which === 'master') { this.master = v; if (this.out) this.out.gain.value = v; }
    if (which === 'radio') this.radioVol = v;
    if (which === 'sfx') { this.sfxVol = v; if (this.sfxBus) this.sfxBus.gain.value = v; }
    localStorage.setItem('pl.audio', JSON.stringify({ master: this.master, radio: this.radioVol, sfx: this.sfxVol }));
  }

  noiseSrc(loop = false) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = loop; return s; }
  env(g, t, a, peak, dcy, sus = 0.0001) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(sus, 0.0001), t + a + dcy); }

  // distance attenuation for positional one-shots
  att(pos) {
    if (!pos) return 1;
    const c = this.game.camera.position, d = Math.hypot(pos.x - c.x, pos.y - c.y, pos.z - c.z);
    return clamp(1 / (1 + d * d / 900), 0, 1);
  }

  // ---------- one-shots ----------
  sfx(name, pos) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, a = this.att(pos);
    if (a < 0.01) return;
    const osc = (type, f0, f1, dur, vol, dest = this.sfxBus) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      this.env(g, t, 0.005, vol * a, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    };
    const nz = (f, q, dur, vol, type = 'lowpass', f1) => {
      const s = this.noiseSrc(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q; if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
      this.env(g, t, 0.004, vol * a, dur); s.connect(fl); fl.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
    };
    switch (name) {
      case 'explosion': nz(1200, 0.7, 2.2, 1.6, 'lowpass', 60); osc('sine', 90, 30, 1.2, 1.2); break;
      case 'punch': nz(900, 1, 0.12, 0.7); osc('sine', 140, 60, 0.1, 0.6); break;
      case 'swing': nz(2500, 2, 0.15, 0.15, 'bandpass', 800); break;
      case 'ping': osc('triangle', 2400 + Math.random() * 800, 1800, 0.15, 0.25); nz(4000, 3, 0.06, 0.3, 'highpass'); break;
      case 'empty': osc('square', 1800, 1500, 0.03, 0.15); break;
      case 'reload': nz(3000, 4, 0.05, 0.3, 'bandpass'); setTimeout(() => this.sfx('equip'), 600); break;
      case 'equip': nz(2200, 5, 0.06, 0.35, 'bandpass'); osc('square', 900, 700, 0.03, 0.1); break;
      case 'splash': nz(1800, 0.8, 0.8, 0.8, 'lowpass', 300); break;
      case 'crash': nz(2500, 0.6, 0.5, 1.2, 'lowpass', 200); osc('square', 120, 50, 0.25, 0.4); nz(5000, 4, 0.3, 0.3, 'highpass'); break;
      case 'horn': osc('sawtooth', 392, null, 0.35, 0.18); osc('sawtooth', 494, null, 0.35, 0.15); break;
      case 'cash': [1318, 1760, 2093].forEach((f, i) => setTimeout(() => this.blip(f, 0.12, 0.18, 'triangle'), i * 70)); break;
      case 'checkpoint': this.blip(880, 0.1, 0.2); setTimeout(() => this.blip(1320, 0.18, 0.2), 90); break;
      case 'wanted': this.blip(660, 0.12, 0.2, 'square'); setTimeout(() => this.blip(440, 0.2, 0.2, 'square'), 120); break;
      case 'busted': case 'wasted': osc('sawtooth', 220, 55, 1.6, 0.35); nz(400, 1, 1.5, 0.4, 'lowpass', 60); break;
      case 'pass': [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => this.blip(f, 0.35, 0.16, 'square'), i * 110)); break;
      case 'fail': [392, 330, 262].forEach((f, i) => setTimeout(() => this.blip(f, 0.4, 0.18, 'sawtooth'), i * 180)); break;
      case 'jump': osc('sine', 300, 900, 0.4, 0.2); break;
      case 'pickup': this.blip(1046, 0.08, 0.2, 'triangle'); setTimeout(() => this.blip(1568, 0.2, 0.2, 'triangle'), 80); break;
      case 'door': nz(600, 2, 0.12, 0.4, 'bandpass'); osc('sine', 90, 50, 0.08, 0.3); break;
      case 'bounce': osc('sine', 120, 70, 0.12, 0.6); break;
      case 'swish': nz(3000, 1, 0.3, 0.35, 'bandpass', 1500); break;
      case 'reel': for (let i = 0; i < 6; i++) setTimeout(() => this.blip(2600, 0.02, 0.06, 'square'), i * 40); break;
      case 'hit': osc('square', 220, 110, 0.08, 0.3); break;
      default: this.blip(1000, 0.05, 0.1);
    }
  }
  blip(f, dur = 0.08, vol = 0.15, type = 'sine') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = f; this.env(g, t, 0.005, vol, dur); o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  ui(kind) { const f = { select: 1200, back: 700, move: 900, buy: 1500, error: 220 }[kind] || 1000; this.blip(f, 0.05, 0.12, kind === 'error' ? 'square' : 'triangle'); }

  gun(id, pos) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, a = this.att(pos);
    const p = { pistol: [2200, 0.18, 0.9], smg: [2800, 0.1, 0.7], shotgun: [1200, 0.4, 1.4], rifle: [2000, 0.2, 1.0], launcher: [600, 0.6, 1.2] }[id] || [2000, 0.2, 0.9];
    const s = this.noiseSrc(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = 'lowpass'; fl.frequency.setValueAtTime(p[0] * 3, t); fl.frequency.exponentialRampToValueAtTime(300, t + p[1]);
    this.env(g, t, 0.002, p[2] * a, p[1]);
    s.connect(fl); fl.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + p[1] + 0.1);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    this.env(og, t, 0.002, 0.8 * a, 0.12); o.connect(og); og.connect(this.sfxBus); o.start(t); o.stop(t + 0.2);
  }

  // ---------- continuous layers ----------
  buildEngine() {
    const ctx = this.ctx;
    const e = this.engine = {};
    e.o1 = ctx.createOscillator(); e.o1.type = 'sawtooth';
    e.o2 = ctx.createOscillator(); e.o2.type = 'square';
    e.lp = ctx.createBiquadFilter(); e.lp.type = 'lowpass'; e.lp.frequency.value = 600; e.lp.Q.value = 2;
    e.g = ctx.createGain(); e.g.gain.value = 0;
    e.o1.connect(e.lp); e.o2.connect(e.lp); e.lp.connect(e.g); e.g.connect(this.sfxBus);
    // rotor / wind noise with LFO amplitude chop
    e.n = this.noiseSrc(true); e.nf = ctx.createBiquadFilter(); e.nf.type = 'bandpass'; e.nf.frequency.value = 400; e.nf.Q.value = 0.8;
    e.ng = ctx.createGain(); e.ng.gain.value = 0; e.chop = ctx.createGain(); e.chop.gain.value = 0.5;
    e.lfo = ctx.createOscillator(); e.lfo.frequency.value = 14; const lg = ctx.createGain(); lg.gain.value = 0.5; e.lfo.connect(lg); lg.connect(e.chop.gain);
    e.n.connect(e.nf); e.nf.connect(e.chop); e.chop.connect(e.ng); e.ng.connect(this.sfxBus);
    e.o1.start(); e.o2.start(); e.n.start(); e.lfo.start();
  }
  buildAmbience() {
    const ctx = this.ctx;
    const mk = (type, f, q) => { const s = this.noiseSrc(true), fl = ctx.createBiquadFilter(), g = ctx.createGain(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.sfxBus); s.start(0, Math.random() * 2); return { g, fl }; };
    this.amb = { waves: mk('lowpass', 500, 0.5), city: mk('lowpass', 220, 0.6), rain: mk('highpass', 1800, 0.3), wind: mk('bandpass', 700, 0.4) };
  }
  buildSiren() {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'square';
    const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.45;
    const lg = ctx.createGain(); lg.gain.value = 320; lfo.connect(lg); lg.connect(o.frequency); o.frequency.value = 980;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 2400;
    const g = ctx.createGain(); g.gain.value = 0;
    o.connect(fl); fl.connect(g); g.connect(this.sfxBus); o.start(); lfo.start();
    this.siren = { g, lfo };
  }

  // ---------- radio ----------
  nextStation(dir = 1) {
    this.station = (this.station + dir + STATIONS.length) % STATIONS.length;
    if (this.station) this.lastStation = this.station;
    const s = STATIONS[this.station];
    this.game.hud?.showRadio(s.name, s.genre);
    this.bar = Math.floor(Math.random() * 8); this.seed = Math.floor(Math.random() * 1000);
    if (this.station && STYLE[s.id] && this.delay) this.delay.delayTime.value = 60 / STYLE[s.id].bpm * 0.75;
    this.blip(1400, 0.03, 0.05, 'square');
  }
  hit(t, kind, vol = 1) {
    const ctx = this.ctx, dest = this.radioIn;
    if (kind === 'kick') {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      this.env(g, t, 0.002, 0.9 * vol, 0.3); o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.4);
    } else {
      const s = this.noiseSrc(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
      fl.type = kind === 'hat' ? 'highpass' : kind === 'clave' ? 'bandpass' : 'bandpass';
      fl.frequency.value = kind === 'hat' ? 7000 : kind === 'clave' ? 2500 : 1800; fl.Q.value = kind === 'clave' ? 12 : 0.8;
      const dur = kind === 'hat' ? 0.04 : kind === 'clave' ? 0.05 : 0.18;
      this.env(g, t, 0.002, (kind === 'hat' ? 0.18 : kind === 'clave' ? 0.6 : 0.5) * vol, dur); s.connect(fl); fl.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
    }
  }
  note(t, midi, dur, type, vol, cutoff = 3000, send = 0) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = mtof(midi); fl.type = 'lowpass'; fl.frequency.setValueAtTime(cutoff, t); fl.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.3), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); fl.connect(g); g.connect(this.radioIn); if (send) g.connect(this.delay);
    o.start(t); o.stop(t + dur + 0.05);
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  scheduleRadio() {
    const ctx = this.ctx, st = STATIONS[this.station];
    const S = STYLE[st?.id];
    if (!S) { this.nextT = ctx.currentTime + 0.1; return; }
    const sp = 60 / S.bpm / 4;
    while (this.nextT < ctx.currentTime + 0.25) {
      const i = this.step % 16, t = this.nextT + (i % 2 ? S.swing * sp : 0);
      const chord = S.prog[Math.floor(this.bar / 2) % S.prog.length], root = S.root + chord[0];
      const section = Math.floor(this.bar / 8) % 4; // intro / verse / chorus / break
      if (S.kick.includes(i) && section !== 3) this.hit(t, 'kick');
      if (S.snare.includes(i)) this.hit(t, 'snare', section === 0 ? 0.5 : 1);
      if (i % S.hat === 0) this.hit(t, 'hat', i % 4 === 2 ? 1 : 0.6);
      if (S.rolls && section === 2 && i >= 12) this.hit(t, 'hat', 0.5), this.hit(t + sp / 2, 'hat', 0.4);
      if (S.clave && [0, 3, 6, 10, 12].includes(i)) this.hit(t, 'clave', 0.7);
      const b = S.bassPat[i];
      if (b >= 0 && section !== 0) this.note(t, root - 12 + b, sp * (S.id === 'block' ? 3.5 : 1.6), S.id === 'block' ? 'sine' : 'sawtooth', S.id === 'block' ? 0.5 : 0.22, S.id === 'block' ? 400 : 900);
      if (i === 0 && this.bar % 2 === 0) for (const n of chord) this.note(t, S.root + 12 + n - chord[0] + chord[0], sp * 31, S.wave, 0.045, S.id === 'tide' ? 1200 : 2200, 1);
      if (S.arp && section >= 1 && i % 2 === 0) this.note(t, S.root + 24 + chord[(i / 2) % chord.length], sp * 1.8, 'square', 0.035, 3500, 1);
      // melody: pentatonic-ish random walk locked to chord tones on strong beats
      if (section === 2 || (section === 1 && this.bar % 2)) {
        if (i % 4 === 0 || this.rnd() < 0.25) {
          const tones = chord.concat(chord.map((x) => x + 12));
          const m = S.root + 24 + tones[Math.floor(this.rnd() * tones.length)];
          this.note(t, m, sp * (1 + Math.floor(this.rnd() * 3)), S.lead, 0.06, 2800, 1);
        }
      }
      if (S.vinyl && this.rnd() < 0.3) this.hit(t, 'hat', 0.12);
      this.nextT += sp; this.step++;
      if (this.step % 16 === 0) this.bar++;
    }
  }

  update(dt) {
    if (!this.ctx) return;
    const g = this.game, ctx = this.ctx, t = ctx.currentTime, P = g.player;
    const v = P.vehicle;
    // radio plays in vehicles (except kayaks)
    const radioOn = v && v.model !== 'kayak' && this.station > 0 && !g.paused;
    if (v && !this._wasIn) { if (this.station === 0 && this.lastStation && v.model !== 'kayak' && v.model !== 'cart') { this.station = this.lastStation; this.nextT = t + 0.05; this.game.hud?.showRadio(STATIONS[this.station].name, STATIONS[this.station].genre); } }
    this._wasIn = !!v;
    if (v && (v.type === 'car' || v.type === 'boat') && !g.ui?.blocking) { if (g.input.hit('KeyE')) this.nextStation(1); else if (g.input.hit('KeyQ')) this.nextStation(-1); }
    this.radioBus.gain.setTargetAtTime(radioOn ? this.radioVol * (this.ducked ? 0.3 : 1) : 0, t, 0.15);
    if (radioOn) this.scheduleRadio(); else this.nextT = t + 0.05;
    // engine
    const e = this.engine;
    if (v && v.engineOn && !v.destroyed) {
      const sp = v.speed, ty = v.type;
      if (ty === 'heli') {
        e.g.gain.setTargetAtTime(0.05, t, 0.1); e.ng.gain.setTargetAtTime(0.45 * (v.rotorSpeed || 0), t, 0.1); e.lfo.frequency.setTargetAtTime(6 + 12 * (v.rotorSpeed || 0), t, 0.2);
        e.o1.frequency.setTargetAtTime(70, t, 0.1); e.o2.frequency.setTargetAtTime(140, t, 0.1); e.nf.frequency.value = 350;
      } else {
        const gear = ty === 'car' ? sp / (v.spec.maxSpeed / 5) : sp / v.spec.maxSpeed;
        const rpm = ty === 'car' ? 0.25 + (gear % 1) * 0.65 + Math.min(1, Math.floor(gear)) * 0.08 + (v.ctrl.throttle > 0 ? 0.05 : 0) : 0.3 + gear * 0.7;
        const base = ty === 'boat' ? 45 : ty === 'plane' ? 80 : v.model === 'cart' ? 140 : 38;
        const f = base + rpm * (ty === 'plane' ? 120 : 160);
        e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
        e.lp.frequency.setTargetAtTime(400 + rpm * 1800 + (v.ctrl.throttle > 0 ? 600 : 0), t, 0.05);
        e.g.gain.setTargetAtTime(v.model === 'kayak' ? 0 : (0.07 + 0.08 * Math.abs(v.ctrl.throttle)) * (v.model === 'cart' ? 0.5 : 1), t, 0.08);
        e.ng.gain.setTargetAtTime(ty === 'boat' ? clamp(sp / 20, 0, 0.35) : ty === 'plane' ? 0.25 : clamp(sp / 80, 0, 0.12), t, 0.2);
        e.lfo.frequency.value = ty === 'plane' ? 40 : 3; e.nf.frequency.value = ty === 'boat' ? 900 : 600;
      }
    } else { e.g.gain.setTargetAtTime(0, t, 0.15); e.ng.gain.setTargetAtTime(0, t, 0.2); }
    // sirens: nearest active siren
    let sd = Infinity;
    for (const u of g.wanted?.units || []) if (u.sirenOn) sd = Math.min(sd, u.pos.distanceTo(g.camera.position));
    if (v?.sirenOn) sd = 3;
    this.siren.g.gain.setTargetAtTime(sd < 400 ? clamp(0.09 * 30 / (sd + 20), 0, 0.09) : 0, t, 0.2);
    // ambience
    const c = g.cameraRig.focus;
    let shore = 0;
    const w = g.world;
    for (const [ox, oz] of [[40, 0], [-40, 0], [0, 40], [0, -40]]) if (w.heightAt(c.x + ox, c.z + oz) < 0) shore += 0.25;
    const wet = g.weather?.rain || 0;
    this.amb.waves.g.gain.setTargetAtTime(shore * 0.12 * (0.7 + 0.3 * Math.sin(t * 0.4)), t, 0.4);
    this.amb.city.g.gain.setTargetAtTime((1 - shore) * 0.05, t, 0.5);
    this.amb.rain.g.gain.setTargetAtTime(wet * 0.12, t, 0.5);
    this.amb.wind.g.gain.setTargetAtTime(clamp((c.y - 40) / 300, 0, 0.12) + (g.weather?.wind || 0) * 0.05, t, 0.5);
  }
  duck(on) { this.ducked = on; }
}

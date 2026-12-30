import { Blep, Edge, Noise, pole, rail, SoftClip } from './dsp.ts';
import { MODULE, RATES, SCALES, STEPS } from './defs.ts';
import { TapeEcho } from './effects/echo.ts';
import { Phaser } from './effects/phaser.ts';
import { SpringReverb } from './effects/spring.ts';
import type { Master } from './master.ts';

const TAU = 2 * Math.PI, C4 = 261.6256;
/** Knobs are smoothed and slower sums are redone this often, in samples. */
export const SLOW = 16;

/** One module's insides. Reads volts from i, writes volts to o, once a sample. */
export abstract class Unit {
  /** Knob positions, smoothed. */
  readonly p: Float64Array; readonly goal: Float64Array;
  readonly i: Float64Array; readonly o: Float64Array;
  /** Which inputs have a cable in them. */
  readonly on: Uint8Array;
  /** Brightness, 0 to 1. Fades by itself. */
  readonly lit: Float32Array;
  /** The step a sequencer is on, or -1. */
  place = -1;
  protected readonly fs: number; protected readonly m: Master;
  private readonly at: Map<string, number>;
  constructor(type: string, fs: number, m: Master) {
    const d = MODULE.get(type)!;
    this.fs = fs; this.m = m;
    this.p = Float64Array.from(d.params, (x) => x.def); this.goal = this.p.slice();
    this.i = new Float64Array(d.ins.length); this.o = new Float64Array(d.outs.length); this.on = new Uint8Array(d.ins.length);
    this.lit = new Float32Array(d.lights.length);
    this.at = new Map(d.params.map((x, n) => [x.id, n]));
  }
  protected k(id: string): number { return this.at.get(id)!; }
  /** Called every SLOW samples, after the knobs have moved. */
  slow(): void {}
  abstract tick(): void;
}

/** Where a sequencer has got to: locked to the master clock, or pushed along by a cable. */
class Steps {
  /** Counts up for ever. */
  n = -1; edge = false;
  /** 0 to 1 through the step. */
  frac = 1;
  private clk = new Edge(); private rst = new Edge();
  private since = 0; private length = 6000; private from = 0; private pending = false;
  private m: Master;
  constructor(m: Master) { this.m = m; }
  tick(clkOn: number, clk: number, rst: number) {
    const reset = this.rst.tick(rst);
    this.edge = false;
    if (clkOn) {
      const hit = this.clk.tick(clk);
      this.since++;
      if (reset || this.m.fresh) this.pending = true;
      if (hit) {
        if (this.since < 480000) this.length = this.since;
        this.since = 0; this.n = this.pending ? 0 : this.n + 1; this.pending = false; this.edge = true;
      }
      this.frac = Math.min(1, this.since / this.length);
    } else {
      if (this.m.jumped) this.from = 0;
      if (reset) this.from = this.m.step + (this.m.edge ? 0 : 1);
      if (!this.m.running) { this.frac = 1; return; }
      const n = Math.max(0, this.m.step - this.from);
      this.edge = this.m.edge; this.n = n; this.frac = this.m.frac;
    }
  }
}

class Clock extends Unit {
  tick() {
    const m = this.m, o = this.o, b = m.beat + 1e-7, w = this.p[1];
    if (!m.running) { o.fill(0); return; }
    const r = RATES[Math.round(this.goal[0])].beats, any = b / r % 1 < w;
    o[0] = any ? 10 : 0; o[1] = 10; o[2] = b / 4 % 1 < w / 4 ? 10 : 0; o[3] = b % 1 < w ? 10 : 0; o[4] = b * 2 % 1 < w ? 10 : 0;
    o[5] = m.frac < w ? 10 : 0; // the sixteenths swing with everything else
    if (o[3]) this.lit[0] = 1;
  }
}

class Sequencer extends Unit {
  private s = new Steps(this.m); private rnd = new Noise(303);
  private at0 = 0; private note = 0; private pitch = 0; private slid = false; private glide = 1;
  private len = this.k('len'); private dir = this.k('dir'); private gate = this.k('gate'); private gl = this.k('glide'); private root = this.k('root');
  slow() { this.glide = 1 - Math.exp(-4 / (this.p[this.gl] * this.fs)); }
  tick() {
    const s = this.s, g = this.goal, i = this.i, o = this.o;
    s.tick(this.on[0], i[0], i[1]);
    const len = Math.round(g[this.len]);
    if (s.edge) {
      const n = s.n;
      const was = this.at0;
      switch (Math.round(g[this.dir])) {
        case 0: this.at0 = n % len; break;
        case 1: this.at0 = len - 1 - n % len; break;
        case 2: { const span = Math.max(1, 2 * len - 2), x = n % span; this.at0 = x < len ? x : span - x; break; }
        default: this.at0 = Math.floor((this.rnd.next() + 1) / 2 * 0.99999 * len);
      }
      this.slid = n > 0 && g[was * 4 + 1] > 0.5 && g[was * 4 + 3] > 0.5;
      if (g[this.at0 * 4 + 1] > 0.5) this.note = g[this.at0 * 4];
      else this.slid = false;
    }
    const a = this.at0 * 4, play = g[a + 1] > 0.5 && s.frac < 1;
    // A slid note is held right into the next one, so the envelope does not start again.
    const high = play && (s.frac < this.p[this.gate] || g[a + 3] > 0.5);
    const want = (this.note - 24 + Math.round(g[this.root])) / 12;
    this.pitch = this.slid ? this.pitch + (want - this.pitch) * this.glide : want;
    o[0] = this.pitch + i[2]; o[1] = high ? 10 : 0; o[2] = high && g[a + 2] > 0.5 ? 10 : 0;
    this.place = this.m.running || this.on[0] ? this.at0 : -1;
  }
}

class Triggers extends Unit {
  private s = new Steps(this.m); private at0 = 0; private len = this.k('len');
  tick() {
    const s = this.s, g = this.goal;
    s.tick(this.on[0], this.i[0], this.i[1]);
    if (s.edge) this.at0 = s.n % Math.round(g[this.len]);
    for (let r = 0; r < 4; r++) this.o[r] = s.frac < 0.5 && g[r * STEPS + this.at0] > 0.5 ? 10 : 0;
    this.place = this.m.running || this.on[0] ? this.at0 : -1;
  }
}

class Vco extends Unit {
  private ph = 0; private sub = false; private hi = true; private was = 0;
  private saw = new Blep(); private pul = new Blep(); private low = new Blep();
  private tune = 0;
  slow() { this.tune = Math.round(this.goal[0]) + this.p[1] / 12; }
  tick() {
    const p = this.p, i = this.i, o = this.o;
    const lin = this.goal[3] > 0.5, amt = p[2] * p[2];
    let f = C4 * Math.pow(2, this.tune + i[0] + (lin ? 0 : i[1] * amt));
    if (lin) f *= Math.max(0, 1 + i[1] * amt * 2);
    const dt = Math.min(f / this.fs, 0.45), pw = Math.min(0.97, Math.max(0.03, p[4] + i[2] * p[5] * 0.1));
    let ph = this.ph + dt;
    const wrap = (at: number, from: number) => { // the wave starts again, this long ago
      this.saw.jump(-2 * from, at);
      if (!this.hi) { this.hi = true; this.pul.jump(2, at); }
      this.low.jump(this.sub ? 2 : -2, at); this.sub = !this.sub;
    };
    if (ph >= 1) { ph -= 1; wrap(dt > 0 ? ph / dt : 0, 1); }
    if (this.hi && ph >= pw) { this.hi = false; this.pul.jump(-2, dt > 0 ? Math.min(1, (ph - pw) / dt) : 0); }
    if (this.on[3]) {
      const v = i[3], w = this.was;
      if (w <= 0 && v > 0) { const t = v / (v - w), at = ph - t * dt; ph = t * dt; wrap(t, at < 0 ? at + 1 : at); }
      this.was = v;
    }
    this.ph = ph;
    o[0] = 5 * Math.sin(TAU * ph); o[1] = 20 * Math.abs(ph - 0.5) - 5;
    o[2] = 5 * this.low.tick(this.sub ? -1 : 1);
    o[3] = 5 * this.saw.tick(2 * ph - 1); o[4] = 5 * this.pul.tick(this.hi ? 1 : -1);
  }
}

class NoiseUnit extends Unit {
  private a = new Noise(0x1234567 ^ (Math.random() * 1e9)); private e = new Edge();
  private b = new Float64Array(5); private held = 0; private r = 0; private crackle = 0; private slew = 1;
  slow() { this.slew = this.p[1] < 0.005 ? 1 : pole(200 * Math.pow(0.002, this.p[1]), this.fs); }
  tick() {
    const w = this.a.next(), b = this.b, o = this.o;
    b[0] = 0.99765 * b[0] + w * 0.0990460; b[1] = 0.963 * b[1] + w * 0.2965164; b[2] = 0.57 * b[2] + w * 1.0526913;
    this.r = this.r * 0.9985 + w * 0.06;
    if ((this.a.next() + 1) / 2 < this.p[0] / this.fs) this.crackle = (0.35 + 0.65 * Math.abs(this.a.next())) * (this.a.next() > 0 ? 9 : -9);
    this.crackle *= 0.9;
    const now = this.on[1] ? this.e.tick(this.i[1]) : this.m.edge;
    if (now) { this.held = this.on[0] ? this.i[0] : w * 5; this.lit[0] = 1; }
    o[0] += (this.held - o[0]) * this.slew;
    o[1] = w * 5; o[2] = (b[0] + b[1] + b[2] + w * 0.1848) * 1.1; o[3] = this.r * 6; o[4] = this.crackle;
  }
}

class Ladder extends Unit {
  private s = new Float64Array(4); private y = new Float64Array(5); private last = 0; private hp = 0; private hpk = pole(35, this.fs * 4);
  tick() {
    const p = this.p, i = this.i, x = i[3], res = p[1];
    const oct = i[0] * p[3] * 0.6 + i[1] * p[4] * 0.6 + i[2];
    const fc = Math.min(20000, Math.max(8, p[0] * Math.pow(2, oct))), gain = (0.12 + p[5] * p[5] * 1.6);
    const half = (this.last + x) / 2; this.last = x;
    this.o[0] = this.goal[2] > 0.5 ? this.diode(half, x, fc, res, gain) : this.transistor(half, x, fc, res, gain);
  }
  private transistor(a: number, b: number, fc: number, res: number, gain: number): number {
    const s = this.s, g = Math.tan(Math.PI * fc / (this.fs * 2)), G = g / (1 + g), h = 1 / (1 + g), k = res * 4.3;
    const fill = 1 + k * 0.45; // resonance thins out the bass, so give some of it back
    let out = 0;
    for (let n = 0; n < 2; n++) {
      const u0 = (n ? b : a) * gain * fill;
      const S = h * (s[0] * G * G * G + s[1] * G * G + s[2] * G + s[3]);
      let y = Math.tanh((u0 - k * S) / (1 + k * G * G * G * G));
      for (let q = 0; q < 4; q++) { const v = (y - s[q]) * G; y = v + s[q]; s[q] = y + v; }
      out = y;
    }
    return 5 * out / (0.55 + 0.45 * Math.min(1, gain * 2));
  }
  /** Each stage loads the one before it, which is what gives acid its rubbery tone. */
  private diode(a: number, b: number, fc: number, res: number, gain: number): number {
    const y = this.y, g = Math.min(0.32, fc * DIODE / (this.fs * 4)), k = res * 25;
    for (let n = 0; n < 4; n++) {
      const u0 = (n < 2 ? a : b) * gain * (1 + res * 2.2), fb = y[4] * k;
      this.hp += (fb - this.hp) * this.hpk; // the bass is kept out of the feedback, so it stays in the sound
      const u = Math.tanh(u0 - (fb - this.hp));
      y[1] += 2 * g * (u - y[1] + y[2]); y[2] += g * (y[1] - 2 * y[2] + y[3]); y[3] += g * (y[2] - 2 * y[3] + y[4]); y[4] += g * (y[3] - 2 * y[4]);
    }
    return 9 * y[4] / (0.55 + 0.45 * Math.min(1, gain * 2)) * (1 + res * 0.6);
  }
}
/** Puts the diode ladder's whistle at the frequency on the knob. */
const DIODE = 3.8;

class Svf extends Unit {
  private a = 0; private b = 0;
  tick() {
    const p = this.p, i = this.i, o = this.o;
    const fc = Math.min(20000, Math.max(8, p[0] * Math.pow(2, i[0] * p[2] * 0.6 + i[1] * p[3] * 0.6)));
    const g = Math.tan(Math.PI * Math.min(fc, this.fs * 0.45) / this.fs), r = 1 - p[1], k = 0.02 + 1.98 * r * r;
    const x = i[2], hp = (x - (g + k) * this.a - this.b) / (1 + g * (g + k)), v = g * hp, bp = v + this.a, w = g * bp, lp = w + this.b;
    this.a = rail(bp + v); this.b = rail(lp + w);
    o[0] = lp; o[1] = bp; o[2] = hp; o[3] = lp + hp;
  }
}

class Envelope extends Unit {
  private v = 0; private e = new Edge(); private rising = false; private hot = 0;
  private a = 1; private d = 1; private dh = 1; private r = 1;
  slow() {
    const c = (s: number, k: number) => 1 - Math.exp(-k / (s * this.fs));
    this.a = c(this.p[0], 1.6); this.d = c(this.p[1], 4.5); this.dh = c(Math.min(this.p[1], 0.05 + this.p[1] * 0.35), 4.5); this.r = c(this.p[3], 4.5);
  }
  tick() {
    const gate = this.i[0], accent = this.i[1] > 1.5;
    if (this.e.tick(gate)) { this.rising = true; this.hot = accent ? 1 : 0; }
    const top = this.hot ? 1.3 : 1;
    if (this.e.high) {
      if (this.rising) { this.v += (1.25 * top - this.v) * this.a; if (this.v >= top) { this.v = top; this.rising = false; } }
      else this.v += (this.p[2] - this.v) * (this.hot ? this.dh : this.d);
    } else { this.rising = false; this.v -= this.v * this.r; if (this.v < 1e-6) this.v = 0; }
    this.o[0] = this.v * 8; this.o[1] = -this.v * 8;
    if (this.v > this.lit[0]) this.lit[0] = Math.min(1, this.v);
  }
}

class Vca extends Unit {
  tick() {
    const g = Math.min(1.6, Math.max(0, this.p[0] + (this.i[0] * this.p[1] + this.i[1] * this.p[2]) / 8));
    this.o[0] = this.i[2] * g;
    if (g > this.lit[0]) this.lit[0] = Math.min(1, g);
  }
}

class Lfo extends Unit {
  private ph = 0; private e = new Edge(); private from = 0;
  tick() {
    const o = this.o, m = this.m;
    const hit = this.e.tick(this.i[1]);
    if (this.goal[2] > 0.5) {
      const r = RATES[Math.round(this.goal[1])].beats;
      if (m.jumped) this.from = 0;
      if (hit) this.from = m.beat;
      this.ph = Math.max(0, m.beat - this.from) / r % 1;
    } else {
      this.ph = hit ? 0 : (this.ph + Math.min(2000, this.p[0] * Math.pow(2, this.i[0])) / this.fs) % 1;
    }
    const x = this.ph;
    o[0] = 5 * Math.sin(TAU * x); o[1] = x < 0.25 ? 20 * x : x < 0.75 ? 10 - 20 * x : 20 * x - 20; o[2] = 5 - 10 * x; o[3] = x < 0.5 ? 5 : -5;
    if (o[1] > 0) this.lit[0] = Math.max(this.lit[0], o[1] / 5);
  }
}

class Mixer extends Unit {
  tick() {
    const i = this.i, p = this.p, x = i[0] * p[0] + i[1] * p[1] + i[2] * p[2] + i[3] * p[3];
    this.o[1] = rail(x); this.o[0] = -this.o[1];
    if (x > 8 || x < -8) this.lit[0] = 1;
  }
}

class Fold extends Unit {
  private last = 0; private z = 0;
  tick() {
    const f = Math.min(1, Math.max(0, this.p[0] + this.i[1] * this.p[2] * 0.1));
    const x = (this.i[2] / 5) * (0.7 + f * f * 11) + this.p[1] * (0.5 + f * 1.5) + this.i[0] * 0.2, a = Math.sin((x + this.last) * Math.PI / 4), b = Math.sin(x * Math.PI / 2);
    this.last = x;
    const y = (a + b) * 2.5;
    this.z += (y - this.z) * 0.0008; // folding off centre leaves a steady voltage behind
    this.o[0] = y - this.z;
  }
}

class Ring extends Unit {
  private ph = 0;
  tick() {
    this.ph = (this.ph + this.p[0] / this.fs) % 1;
    const a = this.i[0], b = this.on[1] ? this.i[1] : 5 * Math.sin(TAU * this.ph);
    this.o[0] = rail(a + (a * b / 5 - a) * this.p[1]);
  }
}

class Drive extends Unit {
  private c = new SoftClip(); private z = 0; private zdc = 0; private hold = 0; private n = 0; private lp = 1;
  slow() { this.lp = pole(this.p[2], this.fs); }
  tick() {
    const amt = this.p[0], x = this.i[0] / 5;
    let y: number;
    switch (Math.round(this.goal[1])) {
      case 0: { const g = 0.5 + amt * amt * 14; y = this.c.tick(x * g + 0.12 * amt) / Math.tanh(Math.min(1.2, 0.35 + g * 0.5)); break; }
      case 1: { const g = 2 + amt * amt * 220; y = Math.min(0.9, Math.max(-0.9, this.c.tick(x * g + 0.25 * amt) * 1.3)); break; }
      default: {
        this.n += Math.pow(2, -amt * 6.5);
        if (this.n >= 1) { this.n -= 1; const q = Math.pow(2, 11 - amt * 9.5); this.hold = Math.round(x * q) / q; }
        y = this.hold;
      }
    }
    this.zdc += (y - this.zdc) * 0.0008;
    this.z += (y - this.zdc - this.z) * this.lp;
    this.o[0] = this.z * 6 * this.p[3];
  }
}

class Attenuverter extends Unit {
  tick() { for (let n = 0; n < 3; n++) this.o[n] = (this.on[n] ? this.i[n] : 5) * this.p[n]; }
}

class Kick extends Unit {
  private e = new Edge(); private ph = 0; private amp = 0; private sweep = 0; private click = 0; private up = 1; private loud = 1; private c = new SoftClip();
  private kd = 0; private ks = 0;
  slow() { this.kd = Math.exp(-5 / (this.p[1] * this.fs)); this.ks = Math.exp(-1 / ((0.012 + 0.03 * (1 - this.p[2])) * this.fs)); }
  tick() {
    if (this.e.tick(this.i[0])) { this.ph = 0; this.amp = 1; this.sweep = 1; this.click = 1; this.up = 0; this.loud = this.i[1] > 1.5 ? 1.35 : 1; this.lit[0] = 1; }
    const p = this.p, f = p[0] * Math.pow(2, this.i[2] + this.sweep * (1 + p[2] * 3.2));
    this.ph += f / this.fs; if (this.ph > 1) this.ph -= 1;
    this.amp *= this.kd; this.sweep *= this.ks; this.click *= 0.985; this.up += (1 - this.up) * 0.08;
    const g = 1 + p[3] * p[3] * 14, x = (Math.sin(TAU * this.ph) * this.amp + this.click * p[2] * 0.25) * this.up * this.loud;
    this.o[0] = 6 * this.c.tick(x * g) / Math.tanh(Math.min(3, g)) * (this.amp > 1e-5 ? 1 : 0);
  }
}

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.9);
class Hats extends Unit {
  private c = new Edge(); private op = new Edge(); private ph = new Float64Array(6); private n = new Noise(808);
  private v = 0; private fast = true; private kc = 0; private ko = 0; private h1 = 0; private h2 = 0; private kh = 0.5; private loud = 1;
  slow() { this.kc = Math.exp(-5 / (this.p[2] * this.fs)); this.ko = Math.exp(-5 / (this.p[3] * this.fs)); this.kh = pole(3500 * Math.pow(3, this.p[0]), this.fs); }
  tick() {
    const c = this.c.tick(this.i[0]), op = this.op.tick(this.i[1]);
    if (c || op) { this.v = 1; this.fast = c; this.loud = this.i[2] > 1.5 ? 1.5 : 1; this.lit[0] = 1; }
    this.v *= this.fast ? this.kc : this.ko;
    if (this.v < 1e-5) { this.v = 0; this.o[0] = 0; return; }
    let x = 0; const up = Math.pow(2, this.p[0] - 0.5);
    for (let q = 0; q < 6; q++) { this.ph[q] = (this.ph[q] + METAL[q] * up / this.fs) % 1; x += this.ph[q] < 0.5 ? 1 : -1; }
    x = x / 3 * this.p[1] + this.n.next() * 1.5 * (1 - this.p[1]);
    this.h1 += (x - this.h1) * this.kh; x -= this.h1; this.h2 += (x - this.h2) * this.kh; x -= this.h2;
    this.o[0] = rail(x * 6 * this.v * this.loud);
  }
}

class Snare extends Unit {
  private e = new Edge(); private n = new Noise(909); private a = 0; private b = 0; private body = 0; private wires = 0; private sweep = 0; private loud = 1; private kb = 0; private kw = 0; private lo = 0; private hi = 0; private kl = 0; private kh = 0;
  slow() { const d = this.p[1] * this.fs; this.kb = Math.exp(-5 / (d * 0.7)); this.kw = Math.exp(-5 / d); this.kl = pole(500 + 1500 * this.p[3], this.fs); this.kh = pole(3000 * Math.pow(5, this.p[3]), this.fs); }
  tick() {
    if (this.e.tick(this.i[0])) { this.a = this.b = 0; this.body = this.wires = this.sweep = 1; this.loud = this.i[1] > 1.5 ? 1.4 : 1; this.lit[0] = 1; }
    if (this.wires < 1e-5) { this.o[0] = 0; return; }
    const f = this.p[0] * Math.pow(2, this.i[2] + this.sweep * 0.7) / this.fs, w = this.p[2];
    this.a = (this.a + f) % 1; this.b = (this.b + f * 1.62) % 1; this.body *= this.kb; this.wires *= this.kw; this.sweep *= 0.9975;
    const x = this.n.next(); this.lo += (x - this.lo) * this.kl; this.hi += (x - this.lo - this.hi) * this.kh;
    const y = (Math.sin(TAU * this.a) + 0.55 * Math.sin(TAU * this.b)) * this.body * (1 - w * 0.75) + this.hi * this.wires * w * 1.9;
    this.o[0] = 6 * Math.tanh(y * 1.1 * this.loud);
  }
}

class Clap extends Unit {
  private e = new Edge(); private n = new Noise(707); private t = 1e9; private v = 0; private a = 0; private b = 0; private fall = 0; private loud = 1; private g = 0;
  slow() { this.fall = Math.exp(-5 / (this.p[0] * this.fs)); this.g = Math.tan(Math.PI * this.p[1] / this.fs); }
  tick() {
    if (this.e.tick(this.i[0])) { this.t = 0; this.v = 1; this.loud = this.i[1] > 1.5 ? 1.4 : 1; this.lit[0] = 1; }
    const s = this.t++ / this.fs;
    if (s > 0.03) this.v *= this.fall;
    if (this.v < 1e-5) { this.v = 0; this.o[0] = 0; return; }
    // Three quick slaps, and then the room.
    const env = s < 0.03 ? Math.exp(-(s % 0.0101) * 260) : this.v, x = this.n.next() * env, g = this.g, k = 0.55;
    const hp = (x - (g + k) * this.a - this.b) / (1 + g * (g + k)), v = g * hp, bp = v + this.a, w = g * bp, lp = w + this.b; this.a = bp + v; this.b = lp + w;
    this.o[0] = 6 * Math.tanh((bp * 2.4 + hp * 0.25) * this.loud);
  }
}

class Tom extends Unit {
  private e = new Edge(); private n = new Noise(606); private ph = 0; private amp = 0; private sweep = 0; private hit = 0; private lp = 0; private loud = 1; private kd = 0; private ks = 0;
  slow() { this.kd = Math.exp(-5 / (this.p[1] * this.fs)); this.ks = Math.exp(-1 / ((0.02 + this.p[1] * 0.18) * this.fs)); }
  tick() {
    if (this.e.tick(this.i[0])) { this.ph = 0; this.amp = this.sweep = this.hit = 1; this.loud = this.i[1] > 1.5 ? 1.4 : 1; this.lit[0] = 1; }
    if (this.amp < 1e-5) { this.o[0] = 0; return; }
    const p = this.p; this.ph = (this.ph + Math.min(0.4, p[0] * Math.pow(2, this.i[2] + this.sweep * p[2] * 3.5) / this.fs)) % 1;
    this.amp *= this.kd; this.sweep *= this.ks; this.hit *= 0.9988; this.lp += (this.n.next() - this.lp) * 0.3;
    this.o[0] = 6 * Math.tanh((Math.sin(TAU * this.ph) * this.amp + this.lp * p[3] * (this.hit * 1.4 + this.amp * 0.25)) * 1.15 * this.loud);
  }
}

class Quantiser extends Unit {
  private e = new Edge(); private semi = NaN; private pulse = 0; private set = '';
  private notes: number[] = [];
  slow() {
    const scale = Math.round(this.goal[0]), root = Math.round(this.goal[1]), k = `${scale} ${root}`; if (k === this.set) return;
    this.set = k; this.notes = []; for (let o = -11; o <= 11; o++) for (const n of SCALES[scale].notes) this.notes.push(o * 12 + root + n); this.semi = NaN;
  }
  private nearest(x: number) { let a = 0, b = this.notes.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (this.notes[m] <= x) a = m; else b = m; } return x - this.notes[a] <= this.notes[b] - x ? this.notes[a] : this.notes[b]; }
  tick() {
    const hit = this.on[1] ? this.e.tick(this.i[1]) : true;
    if (hit || Number.isNaN(this.semi)) {
      const x = this.i[0] * this.p[2] * 12, n = this.nearest(x);
      // Halfway between two notes it stays where it is, instead of trembling.
      if (Number.isNaN(this.semi) || (n !== this.semi && (this.on[1] || Math.abs(x - this.semi) > Math.abs(x - n) + 0.2))) { this.semi = n; this.pulse = 0.01 * this.fs; this.lit[0] = 1; }
      else if (this.on[1] && hit) this.pulse = 0.01 * this.fs;
    }
    this.o[0] = this.semi / 12 + Math.round(this.goal[3]); this.o[1] = this.pulse > 0 ? 10 : 0; if (this.pulse > 0) this.pulse--;
  }
}

class Keys extends Unit {
  private v = 0; private slide = 1;
  slow() { this.slide = this.p[1] < 0.005 ? 1 : 1 - Math.exp(-4 / (this.p[1] * this.p[1] * 2 * this.fs)); }
  tick() {
    const k = this.m.keys; this.v += (k.note - this.v) * this.slide;
    this.o[0] = this.v + k.bend / 6 + Math.round(this.goal[0]); this.o[1] = k.on ? 10 : 0; this.o[2] = k.vel * 8; this.o[3] = k.mod * 8; if (k.on) this.lit[0] = 1;
  }
}

class Echo extends Unit {
  private e = new TapeEcho(this.fs); private first = true;
  slow() { this.e.tone(this.p[4]); }
  tick() {
    const p = this.p, i = this.i; let ms = p[0];
    if (this.goal[2] > 0.5) { ms = RATES[Math.round(this.goal[1])].beats * 60000 / this.m.bpm; while (ms > 2500) ms /= 2; }
    if (i[1]) ms *= Math.pow(2, -i[1]);
    ms = Math.min(2500, Math.max(3, ms)); if (this.first) { this.first = false; this.e.at(ms); }
    const x = i[2] / 5, wet = this.e.tick(x, ms, Math.min(1.25, Math.max(0, p[3] + i[0] * 0.1)), p[5]), a = Math.abs(wet);
    this.o[0] = wet * 5; this.o[1] = rail((x * Math.min(1, 2 - 2 * p[6]) + wet * Math.min(1, 2 * p[6])) * 5);
    if (a > this.lit[0]) this.lit[0] = Math.min(1, a);
  }
}

class Spring extends Unit {
  private r = new SpringReverb(this.fs); private e = new Edge(); private still = 1e9;
  slow() { this.r.set(this.p[0], this.p[1]); }
  tick() {
    const x = this.i[0] / 5, m = this.p[2], dry = x * Math.min(1, 2 - 2 * m) * 5, wet = Math.min(1, 2 * m) * 5;
    if (this.e.tick(this.i[1])) { this.r.kick(); this.still = 0; }
    // The springs are a lot of work, so they rest when nothing is moving.
    if (Math.abs(x) > 1e-5 || Math.abs(this.r.outL) > 1e-5) this.still = 0; else if (this.still++ > this.fs) { this.o[0] = this.o[1] = dry; return; }
    this.r.tick(x); this.o[0] = rail(dry + this.r.outL * wet); this.o[1] = rail(dry + this.r.outR * wet);
  }
}

class PhaserUnit extends Unit {
  private f = new Phaser(this.fs);
  tick() { const p = this.p, x = this.i[0] / 5; this.f.tick(x, x, Math.min(30, p[0] * Math.pow(2, this.i[1])), p[1], p[2], p[3]); this.o[0] = this.f.l * 5; this.o[1] = this.f.r * 5; }
}

export class Output extends Unit {
  L = 0; R = 0; peakL = 0; peakR = 0;
  private dl = 0; private dr = 0;
  tick() {
    const l = this.i[0], r = this.on[1] ? this.i[1] : l, g = this.p[0] * this.p[0] * 0.3;
    this.dl += (l - this.dl) * 0.0007; this.dr += (r - this.dr) * 0.0007;
    this.L = (l - this.dl) * g; this.R = (r - this.dr) * g;
    const a = Math.abs(this.L), b = Math.abs(this.R);
    if (a > this.peakL) this.peakL = a; if (b > this.peakR) this.peakR = b;
  }
}

const KINDS: Record<string, new (type: string, fs: number, m: Master) => Unit> = {
  clock: Clock, seq: Sequencer, trig: Triggers, vco: Vco, noise: NoiseUnit, ladder: Ladder, svf: Svf, env: Envelope, vca: Vca, lfo: Lfo,
  mix: Mixer, fold: Fold, ring: Ring, drive: Drive, att: Attenuverter, kick: Kick, hat: Hats, snare: Snare, clap: Clap, tom: Tom, quant: Quantiser, keys: Keys, echo: Echo, spring: Spring, phaser: PhaserUnit, out: Output,
};
export const makeUnit = (type: string, fs: number, m: Master): Unit => new KINDS[type](type, fs, m);

/** Repeatable noise. */
export class Noise {
  private s: number;
  constructor(seed = 0x2f6e2b1) { this.s = seed | 0 || 1; }
  /** From -1 to 1. */
  next(): number {
    let x = this.s;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.s = x;
    return x / 2147483648;
  }
}

/** Smoothing coefficient for a one-pole filter. */
export const pole = (hz: number, fs: number) => 1 - Math.exp(-2 * Math.PI * Math.min(hz, fs * 0.49) / fs);

/** Notices a gate or trigger going high. Has to fall well below before it can fire again. */
export class Edge {
  high = false;
  tick(v: number): boolean {
    if (this.high) { if (v < 0.5) this.high = false; return false; }
    if (v < 1.5) return false;
    return (this.high = true);
  }
}

/**
 * Rounds off a jump in a waveform so that it does not alias. Runs one sample late, because the
 * sample before the jump needs correcting too.
 */
export class Blep {
  private last = 0; private fix = 0;
  /** A jump of this height happened t samples ago, 0 to 1. Call before tick. */
  jump(height: number, t: number) { this.last += height / 2 * t * t; this.fix -= height / 2 * (1 - t) * (1 - t); }
  tick(x: number): number { const y = this.last; this.last = x + this.fix; this.fix = 0; return y; }
}

const logCosh = (x: number) => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; };

/** tanh saturation that averages between samples, so its overtones do not fold back as gritty false notes. */
export class SoftClip {
  private x = 0; private f = 0;
  tick(x: number): number {
    const f = logCosh(x), d = x - this.x;
    const y = Math.abs(d) > 1e-4 ? (f - this.f) / d : Math.tanh((x + this.x) * 0.5);
    this.x = x; this.f = f;
    return y;
  }
}

/** Clean up to 8 volts, then bends over towards 12, as a module on a 12 volt supply does. */
export function rail(x: number): number {
  const a = Math.abs(x);
  return a <= 8 ? x : Math.sign(x) * (8 + 4 * Math.tanh((a - 8) / 4));
}

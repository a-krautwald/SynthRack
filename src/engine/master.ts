/** The clock that everything in the rack can follow. Counts in quarter notes from when Run was pressed. */
export class Master {
  bpm = 130;
  /** 0 is straight, 1/3 is a triplet feel. */
  swing = 0;
  running = false;
  beat = 0;
  /** The current sixteenth, and how far into it we are. */
  step = 0; frac = 0;
  /** True for the one sample in which a sixteenth begins, or the clock starts. */
  edge = false; fresh = false;
  private starting = false;
  private inc: number;
  private fs: number;
  constructor(fs: number) { this.fs = fs; this.inc = 0; this.tempo(this.bpm); }

  tempo(bpm: number) { this.bpm = bpm; this.inc = bpm / 60 / this.fs; }
  run(on: boolean) {
    if (on && !this.running) this.starting = true;
    this.running = on;
  }
  tick() {
    this.edge = this.fresh = false;
    if (!this.running) return;
    if (this.starting) { this.starting = false; this.beat = 0; this.step = -1; this.fresh = true; } else this.beat += this.inc;
    // The tiny offset keeps rounding from putting a bar and its first sixteenth on different samples.
    const pair = this.beat * 2 + 1e-7, n = Math.floor(pair), p = (pair - n) * 2, long = 1 + this.swing;
    const step = n * 2 + (p < long ? 0 : 1);
    this.frac = p < long ? p / long : (p - long) / (2 - long);
    if (step !== this.step) { this.step = step; this.edge = true; }
  }
}

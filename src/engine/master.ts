/** The clock that everything in the rack can follow. Counts in quarter notes from the start of the song. */
export class Master {
  bpm = 130;
  /** 0 is straight, 1/3 is a triplet feel. */
  swing = 0;
  running = false;
  beat = 0;
  /** The part of the song that goes round, if any. */
  loop: { from: number; to: number } | null = null;
  /** The current sixteenth, and how far into it we are. */
  step = 0; frac = 0;
  /** True for the one sample in which a sixteenth begins, or the clock starts. */
  edge = false; fresh = false;
  /** True for the one sample after the song has gone somewhere other than straight on. */
  jumped = false;
  /** Where the loop was left, for the one sample in which it goes round, or -1. */
  wrapped = -1;
  /** What is being played on a MIDI keyboard. note: in octaves above C4. */
  readonly keys = { note: 0, on: false, vel: 0, bend: 0, mod: 0 };
  private starting = false; private moved = false;
  private inc: number;
  private fs: number;
  constructor(fs: number) { this.fs = fs; this.inc = 0; this.tempo(this.bpm); }

  tempo(bpm: number) { this.bpm = bpm; this.inc = bpm / 60 / this.fs; }
  run(on: boolean) {
    if (on && !this.running) { this.starting = true; const l = this.loop; if (l && (this.beat < l.from || this.beat >= l.to)) this.beat = l.from; }
    this.running = on;
  }
  seek(beat: number) { this.beat = Math.max(0, beat); this.moved = true; }
  tick() {
    this.edge = this.fresh = this.jumped = false; this.wrapped = -1;
    if (!this.running) return;
    if (this.starting) { this.starting = this.moved = false; this.step = -1; this.fresh = this.jumped = true; }
    else if (this.moved) { this.moved = false; this.step = -1; this.jumped = true; }
    else {
      const was = this.beat, l = this.loop; this.beat += this.inc;
      if (l && was < l.to && this.beat >= l.to - 1e-9) { this.wrapped = l.to; this.beat = l.from + Math.max(0, this.beat - l.to); this.step = -1; this.jumped = true; }
    }
    // The tiny offset keeps rounding from putting a bar and its first sixteenth on different samples.
    const pair = this.beat * 2 + 1e-7, n = Math.floor(pair), p = (pair - n) * 2, long = 1 + this.swing;
    const step = n * 2 + (p < long ? 0 : 1);
    this.frac = p < long ? p / long : (p - long) / (2 - long);
    if (step !== this.step) { this.step = step; this.edge = true; }
  }
}

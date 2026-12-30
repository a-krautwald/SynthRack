import { Rack, type Wiring } from './rack.ts';

// Minimal typings for the audio thread's global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type ToEngine =
  | { t: 'wire'; w: Wiring }
  | { t: 'set'; id: string; i: number; v: number }
  | { t: 'run'; on: boolean }
  | { t: 'tempo'; bpm: number; swing: number }
  | { t: 'tape'; on: boolean };
/** A stretch of the recording. */
export interface Reel { L: Float32Array; R: Float32Array; last: boolean }
export interface Report { beat: number; running: boolean; load?: number; lights: Record<string, number[]> }

class RackProcessor extends AudioWorkletProcessor {
  private r = new Rack(sampleRate);
  private blocks = 0; private busy = 0; private spare = new Float32Array(128);
  private reel: Reel | null = null; private at = 0;
  /** Sends off what is on the reel, and puts on a new one if there is more to come. */
  private wind(last: boolean) {
    if (this.reel) { const L = this.reel.L.slice(0, this.at), R = this.reel.R.slice(0, this.at); this.port.postMessage({ L, R, last } satisfies Reel, [L.buffer, R.buffer]); }
    this.reel = last ? null : { L: new Float32Array(4096), R: new Float32Array(4096), last: false }; this.at = 0;
  }
  constructor() {
    super();
    this.port.onmessage = (ev: MessageEvent<ToEngine>) => {
      const m = ev.data;
      switch (m.t) {
        case 'wire': this.r.wire(m.w); break;
        case 'set': this.r.set(m.id, m.i, m.v); break;
        case 'run': this.r.master.run(m.on); break;
        case 'tempo': this.r.master.tempo(m.bpm); this.r.master.swing = m.swing; break;
        case 'tape': if (m.on !== !!this.reel) this.wind(!m.on); break;
      }
    };
  }
  process(_in: Float32Array[][], out: Float32Array[][]): boolean {
    const [L, R] = out[0], t0 = Date.now();
    this.r.render(L, R ?? this.spare, L.length);
    if (this.reel) { this.reel.L.set(L, this.at); this.reel.R.set(R ?? L, this.at); this.at += L.length; if (this.at + L.length > 4096) this.wind(false); }
    this.busy += Date.now() - t0;
    if (++this.blocks % 8 === 0) {
      let load: number | undefined;
      if (this.blocks >= 376) { load = this.busy / (this.blocks * L.length / sampleRate * 1000); this.blocks = this.busy = 0; }
      this.port.postMessage({ beat: this.r.master.beat, running: this.r.master.running, load, lights: this.r.report() } satisfies Report);
    }
    return true;
  }
}
registerProcessor('synthrack', RackProcessor);

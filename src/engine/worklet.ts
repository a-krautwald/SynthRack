import type { Mode, Moves } from './automation.ts';
import { Rack, type Wiring } from './rack.ts';

// Minimal typings for the audio thread's global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type ToEngine =
  | { t: 'wire'; w: Wiring; all: boolean }
  | { t: 'set'; id: string; i: number; v: number }
  | { t: 'touch'; id: string; i: number; on: boolean; sticky: boolean }
  | { t: 'run'; on: boolean }
  | { t: 'seek'; beat: number }
  | { t: 'section'; from: number; to: number; loop: boolean; punch: boolean }
  | { t: 'rec'; on: boolean; mode: Mode; safe: string[] }
  | { t: 'lanes'; turn: number; lanes: [string, number, Moves][] }
  | { t: 'tempo'; bpm: number; swing: number }
  | { t: 'keys'; note: number; on: boolean; vel: number; bend: number; mod: number }
  | { t: 'tape'; on: boolean };
/** A stretch of the recording. */
export interface Reel { L: Float32Array; R: Float32Array; last: boolean }
export interface Report {
  beat: number; running: boolean; load?: number; lights: Record<string, number[]>;
  /** Controls moved by playback, and new plain settings: module, control, value. */
  moved: [string, number, number][]; rebased: [string, number, number][];
  writing: [string, number][]; recording: boolean;
  /** The last set of lanes that came in. What was done before it no longer counts. */
  turn: number;
  /** Finished passes, each with the lanes it changed. */
  passes: [string, number, Moves][][];
}

class RackProcessor extends AudioWorkletProcessor {
  private r = new Rack(sampleRate);
  private turn = 0; private blocks = 0;
  private forget() { const a = this.r.auto; a.rebased.clear(); a.passes.length = 0; }
  private busy = 0; private spare = new Float32Array(128);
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
        case 'wire': this.r.wire(m.w, m.all); break;
        case 'set': this.r.set(m.id, m.i, m.v); break;
        case 'run': this.r.run(m.on); break;
        case 'tempo': this.r.tempo(m.bpm, m.swing); break;
        case 'touch': this.r.touch(m.id, m.i, m.on, m.sticky); break;
        case 'seek': this.r.seek(m.beat); break;
        case 'section': this.r.section(m.from, m.to, m.loop, m.punch); break;
        case 'rec': this.r.auto.setRecording(m.on, m.mode, m.safe, this.r.master.beat); break;
        case 'lanes': this.r.lanes(m.lanes); this.turn = m.turn; this.forget(); break;
        case 'keys': { const k = this.r.master.keys; k.note = m.note; k.on = m.on; k.vel = m.vel; k.bend = m.bend; k.mod = m.mod; break; }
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
      const a = this.r.auto;
      this.port.postMessage({
        beat: this.r.master.beat, running: this.r.master.running, load, lights: this.r.report(), recording: a.recording, turn: this.turn,
        moved: Array.from(a.shown, (s) => [s.id, s.i, this.r.value(s)]), rebased: Array.from(a.rebased, (s) => [s.id, s.i, s.base]),
        writing: a.slots.filter((s) => s.write).map((s) => [s.id, s.i]), passes: a.passes.splice(0).map((p) => p.map((x) => [x.slot.id, x.slot.i, x.lane])),
      } satisfies Report);
      a.shown.clear(); a.rebased.clear();
    }
    return true;
  }
}
registerProcessor('synthrack', RackProcessor);

import workletUrl from '../engine/worklet.ts?worker&url';
import type { Reel, Report, ToEngine } from '../engine/worklet.ts';

import { Take } from './wav.ts';

/** A WAV file cannot hold more than 4 GB. This is about two hours. */
const LONGEST = 2 * 60 * 60;

/** Talks to the audio thread. */
export class Host {
  // A fixed rate, so a patch sounds the same on every computer.
  readonly ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  onReport: (r: Report) => void = () => {};
  powered = false;
  /** The recording under way, if any. */
  take: Take | null = null;
  /** A recording is finished, by hand or because it is as long as it can be. */
  onTake: (t: Take) => void = () => {};
  private node!: AudioWorkletNode;
  private gain = new GainNode(this.ctx, { gain: 0 });

  async start() {
    await this.ctx.audioWorklet.addModule(workletUrl);
    this.node = new AudioWorkletNode(this.ctx, 'synthrack', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.onmessage = (e: MessageEvent<Report | Reel>) => {
      const m = e.data; if (!('L' in m)) { this.onReport(m); return; }
      const t = this.take; if (!t) return;
      t.add(m.L, m.R);
      if (m.last) { this.take = null; this.onTake(t); } else if (t.seconds > LONGEST) this.send({ t: 'tape', on: false });
    };
    this.node.connect(this.gain).connect(this.ctx.destination);
  }
  send(m: ToEngine) { this.node.port.postMessage(m); }
  async record(on: boolean) {
    if (on === !!this.take) return;
    if (on) { this.take = new Take(this.ctx.sampleRate); if (!this.powered) await this.power(true); }
    this.send({ t: 'tape', on });
  }
  /** A modular makes sound all by itself, so it stays off until asked. */
  async power(on: boolean) {
    this.powered = on;
    if (on) await this.ctx.resume();
    const g = this.gain.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(this.powered ? 1 : 0, t, 0.015);
    if (!on) setTimeout(() => { if (!this.powered) void this.ctx.suspend(); }, 120);
  }
}

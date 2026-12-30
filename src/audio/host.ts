import workletUrl from '../engine/worklet.ts?worker&url';
import type { Report, ToEngine } from '../engine/worklet.ts';

/** Talks to the audio thread. */
export class Host {
  // A fixed rate, so a patch sounds the same on every computer.
  readonly ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  onReport: (r: Report) => void = () => {};
  powered = false;
  private node!: AudioWorkletNode;
  private gain = new GainNode(this.ctx, { gain: 0 });

  async start() {
    await this.ctx.audioWorklet.addModule(workletUrl);
    this.node = new AudioWorkletNode(this.ctx, 'synthrack', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.onmessage = (e: MessageEvent<Report>) => this.onReport(e.data);
    this.node.connect(this.gain).connect(this.ctx.destination);
  }
  send(m: ToEngine) { this.node.port.postMessage(m); }
  /** A modular makes sound all by itself, so it stays off until asked. */
  async power(on: boolean) {
    this.powered = on;
    if (on) await this.ctx.resume();
    const g = this.gain.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(this.powered ? 1 : 0, t, 0.015);
    if (!on) setTimeout(() => { if (!this.powered) void this.ctx.suspend(); }, 120);
  }
}

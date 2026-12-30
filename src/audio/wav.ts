/** Header for a 24-bit stereo WAV file of a known length. */
export function wavHeader(frames: number, rate: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(44), v = new DataView(b.buffer), s = (at: number, t: string) => { for (let i = 0; i < 4; i++) b[at + i] = t.charCodeAt(i); };
  const bytes = frames * 6;
  s(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true); s(36, 'data'); v.setUint32(40, bytes, true);
  return b;
}
export function pcm24(L: Float32Array, R: Float32Array): Uint8Array<ArrayBuffer> {
  const o = new Uint8Array(L.length * 6);
  for (let i = 0, p = 0; i < L.length; i++) for (const x of [L[i], R[i]]) { const v = Math.round(Math.max(-1, Math.min(1, x)) * 8388607); o[p++] = v; o[p++] = v >> 8; o[p++] = v >> 16; }
  return o;
}
/** Collects a recording piece by piece. Finished stretches become blobs, which the browser can move out of memory. */
export class Take {
  frames = 0;
  private done: Blob[] = []; private fresh: Uint8Array<ArrayBuffer>[] = [];
  readonly rate: number;
  constructor(rate: number) { this.rate = rate; }
  get seconds() { return this.frames / this.rate; }
  add(L: Float32Array, R: Float32Array) {
    this.frames += L.length; this.fresh.push(pcm24(L, R));
    if (this.fresh.length >= 256) { this.done.push(new Blob(this.fresh)); this.fresh = []; }
  }
  file(): Blob { return new Blob([wavHeader(this.frames, this.rate), ...this.done, ...this.fresh], { type: 'audio/wav' }); }
}

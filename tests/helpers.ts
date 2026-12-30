import { Rack } from '../src/engine/rack.ts';
import { MODULE } from '../src/engine/defs.ts';
export const FS = 48000;
export type Mod = [type: string, params?: Record<string, number>];
/** A small rack: modules a, b, c... and cables like "a.saw > b.in". */
export function rack(mods: Mod[], cables: string[] = []) {
  const r = new Rack(FS), id = (n: number) => String.fromCharCode(97 + n);
  const type = (x: string) => MODULE.get(mods[x.charCodeAt(0) - 97][0])!;
  r.wire({
    modules: mods.map(([t, p = {}], n) => ({ id: id(n), type: t, p: MODULE.get(t)!.params.map((q) => p[q.id] ?? q.def) })),
    cables: cables.map((c) => { const [[a, o], [b, i]] = c.split('>').map((s) => s.trim().split('.')); return [a, type(a).outs.findIndex((q) => q.id === o), b, type(b).ins.findIndex((q) => q.id === i)]; }),
  });
  return r;
}
/** Runs it and returns what comes out of one socket. */
export function probe(r: Rack, id: string, out: string, frames: number): Float64Array {
  const node = (r as unknown as { byId: Map<string, { type: string; unit: { o: Float64Array } }> }).byId.get(id)!, n = MODULE.get(node.type)!.outs.findIndex((q) => q.id === out);
  const x = new Float64Array(frames), L = new Float32Array(1), R = new Float32Array(1);
  for (let i = 0; i < frames; i++) { r.render(L, R, 1); x[i] = node.unit.o[n]; }
  return x;
}
export const peak = (x: ArrayLike<number>) => Array.from(x).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
export const rms = (x: ArrayLike<number>) => Math.sqrt(Array.from(x).reduce((a, b) => a + b * b, 0) / x.length);
/** Frequency by counting upward zero crossings. */
export function pitch(x: ArrayLike<number>): number {
  let first = -1, last = -1, n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] <= 0 && x[i] > 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (first < 0) first = t; else n++; last = t; }
  return n ? n * FS / (last - first) : 0;
}
/** Strength of one frequency. */
export function tone(x: ArrayLike<number>, hz: number): number {
  let a = 0, b = 0; const w = 2 * Math.PI * hz / FS;
  for (let i = 0; i < x.length; i++) { const h = 1 - Math.cos(2 * Math.PI * i / x.length); a += x[i] * h * Math.cos(w * i); b += x[i] * h * Math.sin(w * i); }
  return 2 * Math.hypot(a, b) / x.length;
}

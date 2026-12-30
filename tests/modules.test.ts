import assert from 'node:assert/strict';
import test from 'node:test';
import { SCALES } from '../src/engine/defs.ts';
import { FS, peak, pitch, probe, rack, rms, tone } from './helpers.ts';

const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} should be ${b}`);
const hit = (type: string, p: Record<string, number> = {}) => { const r = rack([['clock', { div: 0 }], [type, p]], ['a.any > b.trg']); r.tempo(120, 0); r.run(true); return probe(r, 'b', 'out', FS * 2); };

test('drums hit at once, are about as loud as each other, and end', () => {
  for (const t of ['kick', 'snare', 'clap', 'tom']) { const x = hit(t); assert.ok(peak(x.subarray(0, 2400)) > 3 && peak(x) < 8, `${t} peaks at ${peak(x)}`); assert.ok(peak(x.subarray(FS * 1.9)) < 0.01, `${t} rings on`); }
});
test('a tom follows pitch', () => { const r = rack([['clock', { div: 0 }], ['att', { k1: 0.2 }], ['tom', { tune: 100, dec: 2, bend: 0, skin: 0 }]], ['a.any > c.trg', 'b.o1 > c.cv']); r.run(true); near(pitch(probe(r, 'c', 'out', FS / 2)), 200, 1); });
test('the quantiser only gives notes of its scale, and holds still between two', () => {
  const r = rack([['lfo', { rate: 0.5 }], ['quant', { scale: 4, root: 2 }]], ['a.sin > b.in']), x = probe(r, 'b', 'cv', FS * 2);
  for (const v of new Set(x)) assert.ok(SCALES[4].notes.includes((Math.round(v * 12) - 2 + 1200) % 12) && Math.abs(v * 12 - Math.round(v * 12)) < 1e-9, String(v * 12));
  assert.ok(new Set(x).size > 40);
  const n = rack([['noise'], ['att', { k1: 1 / 120, k2: 0.001 }], ['mix', { l1: 1, l2: 1 }], ['quant', { scale: 0 }]], ['a.pink > b.i2', 'b.o1 > c.i1', 'b.o2 > c.i2', 'c.out > d.in']), y = probe(n, 'd', 'cv', FS); let jumps = 0; for (let i = 1; i < y.length; i++) if (y[i] !== y[i - 1]) jumps++; assert.ok(jumps <= 2, String(jumps));
});
test('the quantiser takes a note when told, and says so', () => {
  const r = rack([['clock'], ['noise'], ['quant', { range: 0.4 }]], ['b.white > c.in', 'a.s > c.trg']); r.tempo(120, 0); r.run(true);
  const x = probe(r, 'c', 'cv', FS), at: number[] = []; for (let i = 1; i < x.length; i++) if (x[i] !== x[i - 1]) at.push(i); assert.ok(at.length > 3 && at.length <= 8); for (const i of at) assert.ok(i % 6000 < 3, String(i));
});
test('MIDI notes come out as pitch, gate and velocity', () => { const r = rack([['keys', { oct: 1 }]]); Object.assign(r.master.keys, { note: 0.5, on: true, vel: 0.5, bend: 1 }); near(probe(r, 'a', 'cv', 100).at(-1)!, 1.5 + 1 / 6, 1e-9); assert.equal(probe(r, 'a', 'gate', 1)[0], 10); assert.equal(probe(r, 'a', 'vel', 1)[0], 4); });
test('the echo repeats on the beat, at any tempo', () => {
  for (const bpm of [120, 60]) { const r = rack([['clock', { div: 0 }], ['kick', { dec: 0.05 }], ['echo', { fb: 0, wow: 0, beat: 4 }]], ['a.any > b.trg', 'b.out > c.in']); r.tempo(bpm, 0); r.run(true); const x = probe(r, 'c', 'wet', FS * 1.3), beat = FS * 60 / bpm; assert.ok(peak(x.subarray(0, beat - 200)) < 0.01); assert.ok(peak(x.subarray(beat, beat + 2000)) > 1.5, `${bpm}: ${peak(x)}`); }
});
test('feedback over the top stays in range', () => { const r = rack([['vco'], ['echo', { fb: 1.2, time: 60, sync: 0, mix: 1 }]], ['a.saw > b.in']); const x = probe(r, 'b', 'out', FS * 6); assert.ok(peak(x) < 12 && rms(x.subarray(FS * 5)) > 1, String(peak(x))); });
test('the spring rings on, differs left and right, and falls silent', () => {
  const make = () => { const r = rack([['clock', { div: 0 }], ['spring', { mix: 1 }]], ['a.any > b.kick']); r.tempo(20, 0); r.run(true); return r; }, l = probe(make(), 'b', 'l', FS * 6), rr = probe(make(), 'b', 'r', FS * 6);
  assert.ok(rms(l.subarray(FS * 0.5, FS)) > 0.01, `tail ${rms(l.subarray(FS * 0.5, FS))}`); assert.ok(peak(l) < 12); assert.ok(l.some((v, i) => Math.abs(v - rr[i]) > 0.05)); assert.ok(rms(l.subarray(FS * 5)) < 0.01);
});
test('the phaser leaves notches that move', () => { const r = rack([['noise'], ['phaser', { rate: 1, depth: 1 }]], ['a.white > b.in']), x = probe(r, 'b', 'l', FS); const a = tone(x.subarray(0, 8000), 500), b = tone(x.subarray(24000, 32000), 500); assert.ok(a !== b && peak(x) < 14); });
test('effects leave a dry sound alone', () => { for (const t of ['echo', 'spring', 'phaser']) { const r = rack([['vco'], [t, { mix: 0 }]], ['a.sin > b.in']); near(peak(probe(r, 'b', t === 'echo' ? 'out' : 'l', FS / 2)), 5, 0.05); } });

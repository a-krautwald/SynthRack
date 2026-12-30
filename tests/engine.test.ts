import assert from 'node:assert/strict';
import test from 'node:test';
import { MODULES } from '../src/engine/defs.ts';
import { Rack } from '../src/engine/rack.ts';
import { FS, peak, pitch, probe, rack, rms, tone } from './helpers.ts';

const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} should be ${b} within ${tol}`);
const rises = (x: ArrayLike<number>) => { const r: number[] = []; for (let i = 0; i < x.length; i++) if (x[i] > 5 && !(i && x[i - 1] > 5)) r.push(i); return r; };

test('oscillators are in tune, and follow one volt per octave', () => {
  for (const w of ['sin', 'tri', 'saw', 'pul']) near(pitch(probe(rack([['vco']]), 'a', w, FS)), 261.63, 0.3, w);
  near(pitch(probe(rack([['vco']]), 'a', 'sub', FS)), 130.81, 0.3, 'sub');
  near(pitch(probe(rack([['att', { k1: 0.4 }], ['vco']], ['a.o1 > b.voct']), 'b', 'saw', FS)), 1046.5, 1.5, 'two volts up');
});
test('a high saw does not alias', () => {
  const x = probe(rack([['vco', { oct: 4, tune: 1.7 }]]), 'a', 'saw', FS), f = pitch(x);
  near(f, 261.6256 * 2 ** (4 + 1.7 / 12), 3);
  // The 9th and 10th harmonics lie above the top and would fold back to where the ear is keenest.
  for (const n of [9, 10]) assert.ok(tone(x, FS - n * f) < tone(x, f) * 0.02, `harmonic ${n} folds back at ${tone(x, FS - n * f) / tone(x, f)}`);
});
test('hard sync locks to the other oscillator', () => near(pitch(probe(rack([['vco'], ['vco', { tune: 7.3 }]], ['a.saw > b.sync']), 'b', 'saw', FS).map((v, i, a) => i ? Math.max(-1, Math.min(1, v - a[i - 1])) : 0)), 261.63 * Math.round(pitch(probe(rack([['vco'], ['vco', { tune: 7.3 }]], ['a.saw > b.sync']), 'b', 'saw', FS).map((v, i, a) => i ? Math.max(-1, Math.min(1, v - a[i - 1])) : 0)) / 261.63), 1));

test('the ladder filter cuts the top, and whistles in tune at full resonance', () => {
  const r = rack([['vco', { oct: 1 }], ['ladder', { cut: 200, res: 0, a1: 0, a2: 0 }]], ['a.saw > b.in']);
  probe(r, 'b', 'out', 4800); assert.ok(rms(probe(r, 'b', 'out', FS / 2)) < 0.6);
  const w = rack([['noise'], ['ladder', { cut: 1000, res: 1, a1: 0, a2: 0, drive: 0 }]], ['a.dust > b.in']);
  probe(w, 'b', 'out', FS); near(pitch(probe(w, 'b', 'out', FS)), 1000, 40);
});
for (const mode of [0, 1]) test(`filter mode ${mode} survives everything turned up`, () => {
  const x = probe(rack([['noise'], ['ladder', { cut: 18000, res: 1, mode, a1: 1, a2: 1, drive: 1 }]], ['a.white > b.in', 'a.white > b.cv1', 'a.red > b.cv2']), 'b', 'out', FS);
  assert.ok(x.every(Number.isFinite)); assert.ok(peak(x) < 20, String(peak(x)));
});

test('envelope opens, falls to sustain and lets go', () => {
  const r = rack([['clock', { div: 2, width: 0.5 }], ['env', { a: 0.01, d: 0.05, s: 0.5, r: 0.05 }]], ['a.any > b.gate']);
  r.master.tempo(120); r.master.run(true);
  const x = probe(r, 'b', 'out', FS * 2);
  near(peak(x.subarray(0, 960)), 8, 0.1, 'top'); near(x[FS * 0.9], 4, 0.05, 'sustain'); assert.ok(x[FS * 1.3] < 0.01, 'release');
});

test('the clock gives sixteenths at the right moments, with swing', () => {
  const r = rack([['clock']]); r.master.tempo(120); r.master.run(true);
  assert.deepEqual(rises(probe(r, 'a', 's', FS)).map((t) => Math.round(t / 100) * 100), [0, 6000, 12000, 18000, 24000, 30000, 36000, 42000]);
  const s = rack([['clock']]); s.master.tempo(120); s.master.swing = 1 / 3; s.master.run(true);
  assert.deepEqual(rises(probe(s, 'a', 's', FS / 2)).map((t) => Math.round(t / 10) * 10), [0, 8000, 12000, 20000]);
});
test('nothing drifts apart after five minutes', () => {
  const r = rack([['clock']]); r.master.tempo(133.7); r.master.run(true);
  const L = new Float32Array(128); for (let i = 0; i < FS * 300 / 128; i++) r.render(L, L, 128);
  near(r.master.beat, 300 * 133.7 / 60, 1e-3);
});
test('all pulses of a new bar arrive together', () => {
  for (const bpm of [120, 133, 174.3]) {
    const make = () => { const r = rack([['clock']]); r.master.tempo(bpm); r.master.run(true); return r; }, n = Math.ceil(FS * 60 / bpm * 9);
    const bar = rises(probe(make(), 'a', 'bar', n)), s = new Set(rises(probe(make(), 'a', 's', n)));
    assert.equal(bar.length, 3); for (const t of bar) assert.ok(s.has(t), `${bpm}: ${t}`);
  }
});

const steps = (p: Record<string, number>) => ({ ...Object.fromEntries(Array.from({ length: 16 }, (_, s) => [[`n${s}`, s], [`g${s}`, 1], [`a${s}`, 0], [`s${s}`, 0]]).flat()), ...p });
const notes = (x: Float64Array, n: number, len = 6000) => Array.from({ length: n }, (_, s) => Math.round(x[s * len + len / 2] * 12) + 24);
test('the sequencer plays its steps in every order', () => {
  const run = (p: Record<string, number>, n = 8) => { const r = rack([['seq', steps(p)]]); r.master.tempo(120); r.master.run(true); return notes(probe(r, 'a', 'cv', n * 6000), n); };
  assert.deepEqual(run({ len: 4 }), [0, 1, 2, 3, 0, 1, 2, 3]);
  assert.deepEqual(run({ len: 4, dir: 1 }), [3, 2, 1, 0, 3, 2, 1, 0]);
  assert.deepEqual(run({ len: 4, dir: 2 }), [0, 1, 2, 3, 2, 1, 0, 1]);
  assert.ok(run({ len: 4, dir: 3 }, 16).every((n) => n >= 0 && n < 4));
  assert.deepEqual(run({ len: 1, dir: 2 }, 3), [0, 0, 0]);
});
test('slide holds the gate and glides; a rest keeps the last note', () => {
  const r = rack([['seq', steps({ len: 4, s0: 1, n1: 12, g2: 0, glide: 0.06 })]]), q = rack([['seq', steps({ len: 4, s0: 1, n1: 12, g2: 0, glide: 0.06 })]]);
  for (const x of [r, q]) { x.master.tempo(120); x.master.run(true); }
  const g = probe(r, 'a', 'gate', 24000), cv = probe(q, 'a', 'cv', 24000);
  assert.deepEqual(rises(g).length, 2); assert.ok(g[5999] > 5 && g[6001] > 5);
  assert.ok(cv[6100] < -1.5 && cv[11000] > -1.01, 'glides'); near(cv[15000], -1, 0.01, 'rest');
});
test('a patched clock takes over, and reset starts from the first step', () => {
  const r = rack([['clock', { div: 6 }], ['seq', steps({})]], ['a.any > b.clk', 'a.bar > b.rst']); r.master.tempo(120); r.master.run(true);
  assert.deepEqual(notes(probe(r, 'b', 'cv', 12 * 12000), 12, 12000), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3]);
});
test('sequencer stays silent while the clock is stopped', () => {
  const r = rack([['seq']]); r.master.run(true); probe(r, 'a', 'gate', 100); r.master.run(false); assert.equal(peak(probe(r, 'a', 'gate', 4800)), 0);
});

test('every module stays within range with noise in every socket and random knobs', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const m of MODULES) for (let round = 0; round < 4; round++) {
    const r = rack([['noise', { dust: 2000 }], [m.type, Object.fromEntries(m.params.map((p) => { const v = round === 0 ? p.min : round === 1 ? p.max : p.min + rnd() * (p.max - p.min); return [p.id, p.whole ? Math.round(v) : v]; }))]], m.ins.map((i) => `a.${rnd() > 0.5 ? 'red' : 'white'} > b.${i.id}`));
    r.master.run(true);
    for (const o of m.outs) { const x = probe(r, 'b', o.id, 3000); assert.ok(x.every(Number.isFinite), `${m.type}.${o.id}`); assert.ok(peak(x) < 40, `${m.type}.${o.id} reaches ${peak(x)}`); }
  }
});
test('cables in a circle do not blow up', () => {
  const r = rack([['mix', { l1: 1.25, l2: 1.25 }], ['drive', { amt: 1 }], ['noise'], ['out']], ['a.out > a.i1', 'b.out > a.i2', 'c.white > a.i3', 'a.out > b.in', 'a.out > d.l']);
  const L = new Float32Array(FS), R = new Float32Array(FS); for (let i = 0; i < FS; i += 128) r.render(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, FS - i));
  assert.ok(L.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
});
test('rewiring keeps the modules that stay running', () => {
  const r = new Rack(FS), m = (id: string, type: string) => ({ id, type, p: MODULES.find((x) => x.type === type)!.params.map((q) => q.def) });
  r.wire({ modules: [m('a', 'lfo')], cables: [] }); probe(r, 'a', 'saw', 20000); const was = probe(r, 'a', 'saw', 1)[0];
  r.wire({ modules: [m('a', 'lfo'), m('b', 'vca')], cables: [['a', 0, 'b', 2]] }); near(probe(r, 'a', 'saw', 1)[0], was, 0.01);
});

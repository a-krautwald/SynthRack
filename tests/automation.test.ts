import assert from 'node:assert/strict';
import test from 'node:test';
import { clearRange, valueAt, type Moves } from '../src/engine/automation.ts';
import { MODULE } from '../src/engine/defs.ts';
import { FS, probe, rack } from './helpers.ts';

// At 120 beats a minute one beat is half a second. Module a is an attenuverter, whose first output is five volts times its knob.
const BEAT = FS / 2, K = 0;
const make = (bpm = 120) => { const r = rack([['att', { k1: 0.1 }], ['ladder'], ['seq']]); r.tempo(bpm, 0); return r; };
type R = ReturnType<typeof make>;
const go = (r: R, beats: number) => probe(r, 'a', 'o1', Math.round(beats * BEAT));
const slot = (r: R, id = 'a', i = K) => r.auto.slots.find((s) => s.id === id && s.i === i)!;
const lane = (r: R, id = 'a', i = K) => slot(r, id, i).lane;
const at = (r: R, beat: number) => valueAt(lane(r), slot(r).base, beat);
const near = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} should be ${b}`);
const rec = (r: R, mode: 'touch' | 'latch' | 'write', safe: string[] = []) => r.auto.setRecording(true, mode, safe, r.master.beat);
const lanes = (t: number[], v: number[]): [string, number, Moves][] => [['a', K, { t, v }]];

test('touch records while held, then glides back to what was there', () => {
  const r = make(); rec(r, 'touch'); r.run(true); go(r, 1); r.touch('a', K, true, false); r.set('a', K, 0.8); go(r, 1); r.touch('a', K, false, false); go(r, 2); r.run(false);
  near(at(r, 0.5), 0.1); near(at(r, 1.5), 0.8); near(at(r, 2.15), 0.45, 0.08); near(at(r, 3), 0.1); assert.equal(slot(r).base, 0.1); assert.equal(r.auto.passes.length, 1);
});
test('playback repeats what was recorded, at any tempo', () => {
  const r = make(); r.lanes(lanes([1, 2], [0.8, -0.4])); r.tempo(60, 0); r.run(true);
  const x = probe(r, 'a', 'o1', FS * 3); near(x[FS * 0.9], 0.5); near(x[FS * 1.5], 4); near(x[FS * 2.5], -2);
});
test('latch holds until stop, and keeps later moves it did not reach', () => {
  const r = make(); r.lanes(lanes([1, 6], [0.5, 0.9])); rec(r, 'latch'); r.run(true); go(r, 2); r.touch('a', K, true, false); r.set('a', K, -0.5); r.touch('a', K, false, false); go(r, 2); r.run(false);
  near(at(r, 1.5), 0.5); near(at(r, 3.5), -0.5); near(at(r, 5), 0.5); near(at(r, 6.5), 0.9);
});
test('write replaces everything on armed modules only', () => {
  const r = make(); r.lanes([...lanes([1, 2, 3], [0.5, 0.6, 0.7]), ['b', 0, { t: [1], v: [999] }]]); rec(r, 'write', ['b']); r.run(true); go(r, 4); r.run(false);
  for (const b of [1.5, 2.5, 3.9]) near(at(r, b), 0.1); near(at(r, 5), 0.7); assert.equal(lane(r, 'b').t.length, 1);
});
test('each time round the loop is a pass, and overdubs keep the first one', () => {
  const r = make(); r.section(0, 4, true, false); rec(r, 'touch'); r.run(true);
  go(r, 1); r.touch('a', K, true, false); r.set('a', K, 0.8); go(r, 0.5); r.touch('a', K, false, false); go(r, 3);
  assert.equal(r.auto.passes.length, 1); near(r.master.beat, 0.5, 0.01);
  r.touch('b', 1, true, false); r.set('b', 1, 0.9); go(r, 0.4); r.touch('b', 1, false, false); go(r, 3.4);
  assert.equal(r.auto.passes.length, 2); assert.deepEqual(r.auto.passes[1].map((x) => x.slot.id), ['b']); near(at(r, 1.3), 0.8);
});
test('holding a knob across the loop point records on both sides', () => {
  const r = make(); r.section(0, 4, true, false); rec(r, 'touch'); r.run(true); go(r, 3); r.touch('a', K, true, false); r.set('a', K, 0.7); go(r, 2); r.touch('a', K, false, false); go(r, 1); r.run(false);
  near(at(r, 3.5), 0.7); near(at(r, 0.5), 0.7); near(at(r, 2.5), 0.1);
});
test('write stops recording after one time round', () => { const r = make(); r.section(0, 2, true, false); rec(r, 'write'); r.run(true); go(r, 2.5); assert.equal(r.auto.recording, false); });
test('punch records only inside the section', () => {
  const r = make(); r.section(2, 3, false, true); rec(r, 'latch'); r.run(true); go(r, 1); r.touch('a', K, true, false); go(r, 1.5); r.set('a', K, 0.6); go(r, 1.5); r.run(false);
  near(at(r, 1.5), 0.1); near(at(r, 3.5), 0.1); near(at(r, 2.7), 0.6); assert.ok(lane(r).t[0] >= 2 && lane(r).t.at(-1)! <= 3.001, String(lane(r).t));
});
test('sequencer steps stay where they are put, and can change in mid song', () => {
  const g0 = MODULE.get('seq')!.params.findIndex((p) => p.id === 'g0'), r = make(); rec(r, 'touch'); r.run(true); go(r, 5); r.set('c', g0, 0); go(r, 3); r.run(false);
  assert.deepEqual(lane(r, 'c', g0).v, [0]); near(lane(r, 'c', g0).t[0], 5); assert.equal(slot(r, 'c', g0).base, 1);
});
test('without recording, turning a knob changes its plain setting only where no moves are in charge', () => {
  const r = make(); r.set('a', K, 0.3); assert.equal(slot(r).base, 0.3); r.lanes(lanes([2], [0.9]));
  r.set('a', K, 0.4); assert.equal(slot(r).base, 0.4); r.run(true); go(r, 3); r.set('a', K, -0.9); assert.equal(slot(r).base, 0.4); assert.equal(lane(r).t.length, 1);
});
test('jumping puts every control where it belongs', () => {
  const r = make(); r.lanes(lanes([2, 8], [0.9, -0.6])); r.seek(9); near(go(r, 0.2).at(-1)!, -3); r.seek(0); near(go(r, 0.2).at(-1)!, 0.5); r.run(true); r.seek(3); near(go(r, 0.2).at(-1)!, 4.5);
});
test('changing cables does not disturb a control that moves are holding', () => {
  const r = make(); r.lanes(lanes([1], [0.9])); r.run(true); go(r, 2);
  r.wire({ modules: r.auto.slots.filter((s) => s.i === 0).map((s) => { const type = { a: 'att', b: 'ladder', c: 'seq' }[s.id]!; return { id: s.id, type, p: r.auto.slots.filter((x) => x.id === s.id).map((x) => x.base) }; }), cables: [] });
  near(go(r, 0.2).at(-1)!, 4.5); assert.equal(lane(r).t.length, 1);
});
test('clearing a stretch leaves the rest as it was', () => {
  const m = { t: [1, 2, 3, 6], v: [0.1, 0.2, 0.3, 0.6] }, c = clearRange(m, 0, 1.5, 4);
  for (const [b, v] of [[0.5, 0], [1.2, 0.1], [3, 0.1], [4, 0.3], [7, 0.6]]) assert.equal(valueAt(c, 0, b), v); assert.equal(clearRange(m, 0, 4, 5), m); assert.deepEqual(clearRange(m, 0, 0, 6), { t: [6], v: [0.6] });
});
test('a loop is exactly as long as it says, and sequencers start it on the beat', () => {
  const r = rack([['clock']]); r.tempo(120, 0); r.section(4, 8, true, false); r.run(true); assert.equal(r.master.beat, 4);
  const x = probe(r, 'a', 's', BEAT * 12), rises: number[] = []; for (let i = 1; i < x.length; i++) if (x[i] > 5 && x[i - 1] < 5) rises.push(i);
  for (const [i, t] of rises.entries()) near(t, (i + 1) * 6000, 4);
});
test('random handling never breaks a lane', () => {
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const r = make(); r.section(1, 5, true, false); rec(r, 'touch'); r.run(true);
  for (let n = 0; n < 400; n++) {
    const x = rnd();
    if (x < 0.3) r.touch('a', K, rnd() > 0.5, rnd() > 0.8); else if (x < 0.6) r.set('a', K, rnd() * 2 - 1); else if (x < 0.65) r.seek(rnd() * 8); else if (x < 0.7) r.run(rnd() > 0.4);
    else if (x < 0.75) r.section(1, 5, rnd() > 0.3, rnd() > 0.5); else if (x < 0.8) rec(r, (['touch', 'latch', 'write'] as const)[Math.floor(rnd() * 3)]); else go(r, rnd() * 0.5);
    for (const s of r.auto.slots) for (let i = 0; i < s.lane.t.length; i++) assert.ok((i === 0 || s.lane.t[i] > s.lane.t[i - 1]) && Number.isFinite(s.lane.v[i]) && s.lane.t[i] >= 0, `step ${n}: ${s.lane.t}`);
  }
});

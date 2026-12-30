import assert from 'node:assert/strict';
import test from 'node:test';
import { id3, unpack } from '../src/audio/mp3.ts';
import { pcm24 } from '../src/audio/wav.ts';
import { MODULE } from '../src/engine/defs.ts';
import { guessStyle, Held, known, MidiMap, readMessage } from '../src/midi/midi.ts';

const msg = (...d: number[]) => readMessage('K', d)!, cc = (n: number, v: number) => msg(0xb0, n, v);
const desk = () => {
  const v: Record<string, number> = { 'ladder#1.res': 0.4, 'trig#1.a0': 0, 'ladder#1.mode': 0, 'vco#1.oct': 0 }, log: string[] = [];
  return { v, log, find: (t: string) => { const [a, , p] = t.split(/[#.]/); return t in v ? MODULE.get(a)!.params.find((x) => x.id === p) : undefined; }, get: (t: string) => v[t], set: (t: string, x: number) => { v[t] = x; log.push(`set ${t}`); }, brush: (t: string, x: number) => { v[t] = x; }, touch: (t: string, on: boolean) => { log.push(`${on ? 'hold' : 'let go'} ${t}`); }, act: (n: string) => { log.push(n); } };
};
test('messages are understood, and clock is ignored', () => { assert.equal(readMessage('K', [0xf8]), null); assert.equal(cc(7, 127).value, 1); assert.equal(msg(0x90, 60, 0).press, false); assert.equal(msg(0xe0, 0, 64).source.type, 'bend'); });
test('a knob waits until it reaches the control', () => {
  const d = desk(), m = new MidiMap(d); m.assign(cc(20, 0).source, 'ladder#1.res');
  assert.equal(m.handle(cc(20, 5)), 'ladder#1.res'); assert.equal(d.v['ladder#1.res'], 0.4); m.handle(cc(20, 60)); assert.ok(Math.abs(d.v['ladder#1.res'] - 60 / 127) < 1e-9);
  m.pickup = false; m.handle(cc(20, 127)); assert.equal(d.v['ladder#1.res'], 1);
});
test('pads switch steps, step through levers, and hold knobs open', () => {
  const d = desk(), m = new MidiMap(d); m.assign(msg(0x90, 36, 1).source, 'trig#1.a0'); m.handle(msg(0x90, 36, 99)); m.handle(msg(0x80, 36, 0)); assert.equal(d.v['trig#1.a0'], 1); m.handle(msg(0x90, 36, 99)); assert.equal(d.v['trig#1.a0'], 0);
  m.assign(msg(0x90, 37, 1).source, 'ladder#1.res'); m.handle(msg(0x90, 37, 99)); assert.equal(d.v['ladder#1.res'], 1); m.handle(msg(0x80, 37, 0)); assert.equal(d.v['ladder#1.res'], 0.4);
  m.assign(msg(0x90, 38, 1).source, 'do:run'); m.handle(msg(0x90, 38, 99)); assert.equal(d.log.at(-1), 'run');
});
test('a control that this rack does not have is left alone', () => { const d = desk(), m = new MidiMap(d); m.assign(cc(1, 0).source, 'ladder#2.res'); assert.equal(m.handle(cc(1, 9)), null); assert.equal(d.log.length, 0); });
test('mappings survive saving, and rubbish does not', () => {
  assert.ok(known('ladder#1.cut') && !known('ladder#1.nope') && !known('__proto__#1.x')); const m = new MidiMap(desk()); m.assign(cc(20, 0).source, 'ladder#1.cut', 'twos'); const n = new MidiMap(desk()); n.load(JSON.parse(JSON.stringify(m))); assert.deepEqual([...n.list], [...m.list]);
  n.load({ list: [{ source: { device: 'x', type: 'cc', channel: 0, number: 1 }, target: 'nope#1.x' }, null, 3] }); assert.equal(n.list.size, 0); assert.equal(guessStyle([1, 1, 1, 127, 127]), 'twos');
});
test('the last key still held is the one that sounds', () => { const h = new Held(); h.key(60, 1); h.key(64, 0.5); assert.equal(h.top!.n, 64); h.key(64, 0); assert.equal(h.top!.n, 60); assert.equal(h.key(99, 0), false); h.key(60, 0); assert.equal(h.top, null); });
test('sound goes from WAV to the MP3 maker unharmed', () => { const L = Float32Array.of(0, 0.5, -1, 1), R = Float32Array.of(-0.25, 1, 0.1, -0.7), [a, b] = unpack(pcm24(L, R)); L.forEach((x, i) => assert.ok(Math.abs(a[i] - x) < 1e-6 && Math.abs(b[i] - R[i]) < 1e-6)); assert.equal(String.fromCharCode(...id3('Ø', 120).slice(0, 3)), 'ID3'); });

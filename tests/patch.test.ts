import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { Take } from '../src/audio/wav.ts';
import { FACTORY } from '../src/patch/presets.ts';
import { brightness, HEIGHT, inkOn, MODULES, UNIT } from '../src/engine/defs.ts';
import { canon, cableKey, cleanParams, defOf, emptyPatch, free, nearest, parsePatch, WIDTH, wiring } from '../src/patch/patch.ts';
import { STARTERS } from '../src/patch/starters.ts';
import { Rack } from '../src/engine/rack.ts';

test('names are unique, and defaults are allowed values', () => {
  for (const m of MODULES) {
    for (const list of [m.params, m.ins, m.outs]) assert.equal(new Set(list.map((x) => x.id)).size, list.length, m.type);
    for (const p of m.params) { assert.ok(p.def >= p.min && p.def <= p.max, `${m.type}.${p.id}`); assert.ok(p.name, `${m.type}.${p.id} needs a name`); assert.ok(p.format(p.def)); }
  }
});
test('nothing on a panel overlaps or hangs over the edge', () => {
  const r = { knob: 20, small: 15, big: 32, slider: 11, pad: 10, switch: 14 };
  for (const m of MODULES) {
    const all = [...m.params.map((p) => ({ n: p.id, x: p.x, y: p.y, w: r[p.look], h: p.look === 'slider' ? 40 : r[p.look] })), ...[...m.ins, ...m.outs].map((k) => ({ n: `socket ${k.id}`, x: k.x, y: k.y, w: 15, h: 15 }))];
    for (const [i, a] of all.entries()) {
      assert.ok(a.x - a.w >= 4 && a.x + a.w <= m.w * UNIT - 4 && a.y + a.h <= HEIGHT - 12, `${m.type}: ${a.n} is over the edge`);
      for (const b of all.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= a.w + b.w - 1 || Math.abs(a.y - b.y) >= a.h + b.h + 2, `${m.type}: ${a.n} and ${b.n} overlap`);
    }
  }
});
for (const s of STARTERS) test(`starter ${s.name} is complete, and makes a sound`, () => {
  const p = s.make(), q = parsePatch(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(q, p);
  for (const m of p.modules) for (const k of Object.keys(m.params)) assert.ok(defOf(m).params.some((x) => x.id === k), `${m.type} has no ${k}`);
  const r = new Rack(48000), L = new Float32Array(96000), R = new Float32Array(96000); r.wire(wiring(p)); r.tempo(p.bpm, p.swing); r.run(true);
  for (let i = 0; i < L.length; i += 128) r.render(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i));
  if (p.modules.some((m) => m.type === 'keys')) { r.master.keys.on = true; for (let i = 0; i < L.length; i += 128) r.render(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i)); }
  const top = L.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  if (p.cables.length) assert.ok(top > 0.2 && top < 0.98, `peaks at ${top}`); else assert.equal(top, 0);
});
test('a damaged or hostile patch is cleaned up', () => {
  const p = emptyPatch();
  assert.throws(() => parsePatch(null)); assert.throws(() => parsePatch({ app: 'Other' })); assert.throws(() => parsePatch({ ...p, format: 99 }));
  const q = parsePatch({ ...p, bpm: 1e9, rows: 400, modules: [null, { id: 'm1', type: 'vco', row: 0, x: 0, params: { tune: 1e9, pw: 'x', __proto__: 3 } }, { id: 'm1', type: 'vca', row: 0, x: 40 }, { id: '<b>', type: 'vca', row: 0, x: 40 }, { id: 'm2', type: 'nope', row: 0, x: 0 }, { id: 'm3', type: 'vca', row: 0, x: 0 }],
    cables: [{ from: 'm1', out: 'saw', to: 'm3', in: 'in' }, { from: 'm1', out: 'tri', to: 'm3', in: 'in' }, { from: 'm1', out: 'zzz', to: 'm3', in: 'cv1' }, { from: 'm9', out: 'saw', to: 'm3', in: 'cv1' }, null] });
  assert.equal(q.bpm, 300); assert.equal(q.rows, 6); assert.deepEqual(q.modules.map((m) => [m.id, m.x]), [['m1', 0], ['m3', 12]]);
  assert.deepEqual(q.modules[0].params, { tune: 12 }); assert.deepEqual(q.cables.map(cableKey), ['m3.in']);
});
test('modules go to the nearest free place', () => {
  const ms = emptyPatch().modules;
  assert.ok(!free(ms, 1, WIDTH - 12, 8)); assert.equal(nearest(ms, 1, WIDTH, 8), WIDTH - 19); assert.equal(nearest(ms, 0, 500, 8), WIDTH - 8);
  assert.equal(nearest([{ id: 'm1', type: 'seq', row: 0, x: 0, params: {} }, { id: 'm2', type: 'seq', row: 0, x: 40, params: {} }], 0, 0, 40), null);
});
test('every module has a colour of its own, with lettering that stands out', () => {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }), q = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = q((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = q(0.2126 * r + 0.7152 * g + 0.0722 * b), z = q((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  for (const [i, m] of MODULES.entries()) {
    const a = brightness(m.colour), b = brightness(inkOn(m.colour)), contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(contrast >= 4.5, `${m.name}: lettering has a contrast of ${contrast.toFixed(1)}`);
    for (const n of MODULES.slice(i + 1)) { const p = lab(m.colour), q = lab(n.colour), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); assert.ok(d >= 15, `${m.name} and ${n.name} look alike: ${d.toFixed(1)}`); }
  }
});
test('there is a picture of every knob in use', () => {
  for (const m of MODULES) for (const p of m.params) if (['knob', 'small', 'big'].includes(p.look)) assert.ok(existsSync(`src/art/knobs/${p.look}-${p.colour ?? 'black'}.webp`), `${m.type}.${p.id}`);
});
test('every ready-made preset fits its module', () => {
  for (const [type, list] of Object.entries(FACTORY)) {
    const d = MODULES.find((m) => m.type === type)!; assert.equal(new Set(list.map((x) => x[0])).size, list.length);
    for (const [name, p] of list) assert.deepEqual({ ...p }, Object.fromEntries(Object.keys(p).map((k) => [k, cleanParams(d, p)[k]])), `${type}: ${name}`);
  }
});
test('the same patch gives the same text, in any order and with defaults spelled out', () => {
  const p = STARTERS[0].make(), q = STARTERS[0].make(); q.modules.reverse(); q.cables.reverse(); q.modules.find((m) => m.type === 'clock')!.params = { div: 5 };
  assert.equal(canon(q), canon(p)); assert.deepEqual(parsePatch(JSON.parse(canon(p))).cables.length, p.cables.length);
  q.modules[0].params.lvl = 0.123; assert.notEqual(canon(q), canon(p));
});
test('a recording becomes a proper WAV file', async () => {
  const t = new Take(48000), L = new Float32Array(4096).fill(0.5), R = new Float32Array(4096).fill(-2);
  for (let i = 0; i < 600; i++) t.add(L, R); t.add(L.slice(0, 10), R.slice(0, 10));
  const b = new DataView(await t.file().arrayBuffer()), n = 600 * 4096 + 10;
  assert.equal(b.byteLength, 44 + n * 6); assert.equal(b.getUint32(40, true), n * 6); assert.equal(b.getUint32(24, true), 48000); assert.equal(b.getUint16(34, true), 24);
  const s24 = (at: number) => (b.getUint8(at) | b.getUint8(at + 1) << 8 | b.getInt8(at + 2) << 16);
  assert.equal(s24(44), 4194304); assert.equal(s24(47), -8388607); assert.equal(s24(44 + (n - 1) * 6), 4194304);
});

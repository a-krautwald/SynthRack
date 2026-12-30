import { MODULE } from '../engine/defs.ts';
import { cleanParams, line } from './patch.ts';

type Settings = Record<string, number>;
const on = (track: string, steps: number[]): Settings => Object.fromEntries(steps.map((s) => [`${track}${s}`, 1]));
const every = (n: number, from = 0) => Array.from({ length: 16 }, (_, s) => s).filter((s) => s % n === from);

/** Ready-made settings for single modules. Controls that are not mentioned go to where a new module has them. */
export const FACTORY: Readonly<Record<string, readonly [name: string, settings: Settings][]>> = {
  seq: [
    ['Rolling', line('0! 0 12~ 0 3! 0~ 7 10! 0 12~ 0 . 7! 0 3~ 5')],
    ['Octaves', line('0! 12 0 12~ 0 . 12! 0 0 12 0~ 12 . 0 12! 24')],
    ['Hypnotic', { ...line('0! . 0 1~ 0 . 0 . 0! . 0 1~ 0 . 3 .'), gate: 0.35 }],
    ['Drone line', { ...line('0~ 0~ 0~ 0~ 0~ 0~ 0~ 0~ 5~ 5~ 5~ 5~ 3~ 3~ 3~ 3~'), glide: 0.25 }],
  ],
  trig: [
    ['Four to the floor', { ...on('a', every(4)), ...on('b', every(1)), ...on('c', every(4, 2)), ...on('d', [4, 12]) }],
    ['Broken', { ...on('a', [0, 3, 8, 10, 14]), ...on('b', every(2)), ...on('c', [2, 7, 11]), ...on('d', [4, 12, 15]) }],
    ['Hammering', { ...on('a', [0, 2, 4, 6, 8, 10, 12, 14, 15]), ...on('b', every(1)), ...on('c', every(4, 2)), ...on('d', [4, 12]) }],
  ],
  vco: [['Sub bass', { oct: -2 }], ['Thin and moving', { pw: 0.2, pwm: 0.6 }], ['Clang', { oct: 1, fm: 0.6, lin: 1 }]],
  ladder: [
    ['Acid squelch', { cut: 330, res: 0.8, mode: 1, a1: 0.5, a2: 0.22, drive: 0.35 }], ['Screaming acid', { cut: 700, res: 0.96, mode: 1, a1: 0.65, a2: 0.35, drive: 0.75 }],
    ['Deep and round', { cut: 180, res: 0.15, a1: 0.25, a2: 0.1, drive: 0.35 }], ['Sine whistle', { cut: 440, res: 1, a1: 0, a2: 0, drive: 0 }],
  ],
  svf: [['Hollow', { cut: 700, res: 0.75 }], ['Air', { cut: 5000, res: 0.15, a1: 0.2, a2: 0.1 }], ['Vowel', { cut: 950, res: 0.92, a1: 0.25, a2: 0.15 }]],
  env: [['Acid pluck', { d: 0.32, s: 0, r: 0.12 }], ['Stab', { a: 0.001, d: 0.15, s: 0, r: 0.15 }], ['Held', { d: 0.5, s: 0.8, r: 0.08 }], ['Slow swell', { a: 2.5, d: 3, s: 0.6, r: 4 }]],
  lfo: [['One bar', { sync: 1, beat: 2 }], ['Four bars', { sync: 1, beat: 0 }], ['Wobble', { sync: 1, beat: 7 }], ['Drift', { rate: 0.04 }], ['Growl', { rate: 38 }]],
  noise: [['Geiger counter', { dust: 5 }], ['Vinyl', { dust: 60 }], ['Slow wander', { slew: 0.9 }]],
  fold: [['Gentle', { fold: 0.15 }], ['Metal', { fold: 0.65, sym: 0.15 }], ['Shredder', { fold: 1, sym: 0.5, a: 1 }]],
  ring: [['Tremolo', { freq: 6, mix: 0.6 }], ['Robot', { freq: 55 }], ['Bells', { freq: 1370, mix: 0.8 }]],
  drive: [['Tape', { amt: 0.25, tone: 8000 }], ['Wall of fuzz', { amt: 0.8, mode: 1, tone: 5000, lvl: 0.55 }], ['Old sampler', { amt: 0.3, mode: 2, tone: 7000 }], ['Destroyed', { amt: 0.75, mode: 2, tone: 12000 }]],
  kick: [['Deep', { tune: 42, dec: 0.8, punch: 0.4, drive: 0.1 }], ['Hard', { tune: 48, dec: 0.45, punch: 0.75, drive: 0.75 }], ['Rumble', { tune: 36, dec: 1.8, punch: 0.5, drive: 0.55 }], ['Knock', { tune: 90, dec: 0.12, punch: 0.6, drive: 0.4 }]],
  hat: [['Crisp', { tone: 0.75, metal: 0.45, dc: 0.03, do: 0.22 }], ['Noise only', { tone: 0.5, metal: 0 }], ['Ride', { tone: 0.35, metal: 1, dc: 0.15, do: 1.4 }]],
  snare: [['Tight', { tune: 210, dec: 0.1, snap: 0.5 }], ['Noise burst', { snap: 1, dec: 0.45, tone: 0.8 }], ['Big and low', { tune: 130, dec: 0.45, snap: 0.55, tone: 0.3 }]],
  clap: [['Dry', { dec: 0.08 }], ['Big room', { dec: 0.7, tone: 900 }], ['Finger snap', { dec: 0.05, tone: 2600 }]],
  tom: [['Floor tom', { tune: 75, dec: 0.55, bend: 0.25 }], ['Conga', { tune: 260, dec: 0.18, bend: 0.08, skin: 0.1 }], ['Laser', { tune: 160, dec: 0.3, bend: 1, skin: 0 }], ['Blip', { tune: 900, dec: 0.06, bend: 0.05, skin: 0 }]],
  quant: [['Dark tune', { scale: 4, range: 0.3 }], ['Bass notes', { scale: 9, range: 0.25, oct: -2 }], ['Bleeps', { scale: 3, range: 0.6, oct: 1 }]],
  echo: [['Dub', { sync: 1, beat: 5, fb: 0.78, tone: 2600, wow: 0.5 }], ['Slapback', { sync: 0, time: 110, fb: 0.15, tone: 6000 }], ['Taking off', { sync: 1, beat: 6, fb: 1.1, tone: 3200, mix: 0.5 }], ['Tin can', { sync: 0, time: 30, fb: 0.85, wow: 0, mix: 0.5 }]],
  spring: [['Small amp', { dec: 0.3, tone: 0.7, mix: 0.25 }], ['Dub tank', { dec: 0.85, tone: 0.35, mix: 0.45 }], ['Only springs', { dec: 0.7, mix: 1 }]],
  phaser: [['Slow and deep', { rate: 0.06, depth: 1, fb: 0.75 }], ['Gentle', { rate: 0.3, depth: 0.5, fb: 0.2, mix: 0.7 }], ['Underwater', { rate: 3.2, depth: 0.45, fb: 0.6 }]],
  clock: [['Triplets', { div: 7 }], ['Every other bar', { div: 1 }]],
};

const KEEP = 'synthrack.presets';
type Shelf = Record<string, Record<string, Settings>>;
const plain = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The user's own presets, checked as they are read. */
function read(): Shelf {
  const out: Shelf = Object.create(null) as Shelf;
  let raw: unknown; try { raw = JSON.parse(localStorage.getItem(KEEP) ?? '{}'); } catch { return out; }
  if (!plain(raw)) return out;
  for (const [type, list] of Object.entries(raw)) {
    const d = MODULE.get(type); if (!d || !plain(list)) continue;
    out[type] = Object.create(null) as Record<string, Settings>;
    for (const [name, p] of Object.entries(list)) if (plain(p)) out[type][name] = cleanParams(d, p);
  }
  return out;
}
export const mine = (type: string): [string, Settings][] => Object.entries(read()[type] ?? {}).sort((a, b) => a[0].localeCompare(b[0]));
/** Throws when the browser has no room. */
export function keep(type: string, name: string, p: Settings) { const s = read(); (s[type] ??= Object.create(null) as Record<string, Settings>)[name] = p; localStorage.setItem(KEEP, JSON.stringify(s)); }
export function forget(type: string, name: string) { const s = read(); if (s[type]) delete s[type][name]; localStorage.setItem(KEEP, JSON.stringify(s)); }

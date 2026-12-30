import { emptyPatch, line, WIDTH, type Module, type Patch } from './patch.ts';
import { MODULE } from '../engine/defs.ts';

/** type, then controls that differ from the panel's own settings. A name before a colon tells two of a kind apart. */
type Row = [string, Record<string, number>?][];
const on = (track: string, steps: number[]) => Object.fromEntries(steps.map((s) => [`${track}${s}`, 1]));
/** cables: "name.out > name.in", one a line. */
function build(name: string, bpm: number, swing: number, rows: Row[], cables: string): Patch {
  const p: Patch = { ...emptyPatch(), name, bpm, swing, rows: Math.max(3, rows.length), modules: [], cables: [] }, ids = new Map<string, string>();
  rows.forEach((row, r) => {
    let x = 0;
    for (const [key, params = {}] of row) {
      const [nick, t] = key.includes(':') ? key.split(':') : [key, key], w = MODULE.get(t)!.w, id = `m${ids.size + 1}`;
      if (x + w > WIDTH) throw new Error(`${name}: row ${r + 1} is too full for ${key}`);
      ids.set(nick, id); p.modules.push({ id, type: t, row: r, x, params } satisfies Module); x += w;
    }
  });
  for (const l of cables.trim().split('\n')) {
    const [a, b] = l.split('>').map((s) => s.trim().split('.'));
    if (!ids.has(a[0]) || !ids.has(b[0])) throw new Error(`${name}: ${l}`);
    p.cables.push({ from: ids.get(a[0])!, out: a[1], to: ids.get(b[0])!, in: b[1] });
  }
  return p;
}

export const STARTERS: readonly { name: string; about: string; make: () => Patch }[] = [
  {
    name: 'Acid', about: 'One saw, a diode ladder and a square kick. Turn the red Cutoff knob',
    make: () => build('Acid', 134, 0, [
      [['seq', { ...line('0! 0 12~ 0 3! 0~ 7 10! 0 12~ 0 . 7! 0 3~ 5'), root: -12, gate: 0.55 }], ['trig', { ...on('a', [0, 4, 8, 12]), ...on('b', [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15]), ...on('c', [2, 6, 10, 14]) }], ['clock'], ['lfo', { sync: 1, beat: 0 }], ['att', { k1: 0.35 }]],
      [['vco'], ['ladder', { cut: 330, res: 0.8, mode: 1, a1: 0.5, a2: 0.22, drive: 0.35 }], ['fenv:env', { a: 0.002, d: 0.32, s: 0, r: 0.12 }], ['aenv:env', { a: 0.002, d: 1.2, s: 0.5, r: 0.02 }], ['vca', { a1: 0.8, a2: 0.2 }], ['drive', { amt: 0.3, tone: 9000, lvl: 0.55 }], ['kick', { tune: 48, dec: 0.4 }], ['hat', { tone: 0.6 }], ['mix', { l1: 0.75, l2: 0.95, l3: 0.6 }], ['out']],
    ], `
      seq.cv > vco.voct
      vco.saw > ladder.in
      seq.gate > fenv.gate
      seq.acc > fenv.vel
      seq.gate > aenv.gate
      fenv.out > ladder.cv1
      lfo.sin > ladder.cv2
      aenv.out > vca.cv1
      seq.acc > vca.cv2
      ladder.out > vca.in
      vca.out > drive.in
      drive.out > mix.i1
      kick.out > mix.i2
      hat.out > mix.i3
      trig.a > kick.trg
      trig.b > hat.c
      trig.c > hat.o
      mix.out > out.l`),
  },
  {
    name: 'Techno', about: 'A hard kick, a folded stab, and hats in triplet-leaning swing',
    make: () => build('Techno', 138, 0.08, [
      [['trig', { ...on('a', [0, 4, 8, 12]), ...on('b', [3, 6, 11, 14]), ...on('c', [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]), ...on('d', [2, 6, 10, 14]) }], ['lfo', { sync: 1, beat: 0 }], ['slow:lfo', { rate: 0.07 }], ['noise'], ['att', { k1: -0.6, k2: 0.25 }], ['clock']],
      [['one:vco', { oct: -1, pw: 0.4 }], ['two:vco', { oct: -1, tune: 7 }], ['mixo:mix', { l1: 0.8, l2: 0.7 }], ['fold', { fold: 0.22, a: 0.3 }], ['ladder', { cut: 420, res: 0.5, a1: 0.5, a2: 0.2, drive: 0.3 }], ['env', { a: 0.001, d: 0.22, s: 0, r: 0.18 }], ['vca', { a1: 0.9 }], ['ring', { freq: 311, mix: 0.25 }]],
      [['kick', { tune: 44, dec: 0.55, punch: 0.65, drive: 0.6 }], ['hat', { tone: 0.55, metal: 0.4, dc: 0.035, do: 0.22 }], ['mix', { l1: 1, l2: 0.6, l3: 0.55 }], ['drive', { amt: 0.18, tone: 14000, lvl: 0.7 }], ['out']],
    ], `
      one.saw > mixo.i1
      two.pul > mixo.i2
      mixo.out > fold.in
      slow.sin > fold.cv
      fold.out > ladder.in
      trig.b > env.gate
      env.out > ladder.cv1
      lfo.tri > ladder.cv2
      env.out > vca.cv1
      ladder.out > vca.in
      vca.out > ring.a
      ring.out > mix.i2
      kick.out > mix.i1
      hat.out > mix.i3
      trig.a > kick.trg
      trig.c > hat.c
      trig.d > hat.o
      mix.out > drive.in
      drive.out > out.l`),
  },
  {
    name: 'Noise machine', about: 'Two oscillators and a crusher feeding back on each other. Never the same twice, and plays without the clock',
    make: () => build('Noise machine', 90, 0, [
      [['one:vco', { oct: -2, fm: 0.55, lin: 1, tune: -3 }], ['two:vco', { oct: -1, fm: 0.45, tune: 4.3 }], ['ring', { freq: 73, mix: 0.7 }], ['fold', { fold: 0.45, sym: 0.2, a: 0.6 }], ['rand:noise', { slew: 0.75, dust: 7 }], ['step:lfo', { rate: 3.1 }], ['slow:lfo', { rate: 0.06 }], ['att', { k1: 0.3, k2: -0.4, k3: 0.1 }]],
      [['svf', { cut: 500, res: 0.75, a1: 0.5, a2: 0.4 }], ['drive', { amt: 0.55, mode: 2, tone: 7000 }], ['mix', { l1: 0.7, l2: 0.35, l3: 0.5, l4: 0 }], ['fb:ladder', { cut: 900, res: 0.6, a1: 0.5, a2: 0, drive: 0.5 }], ['out', { lvl: 0.5 }]],
    ], `
      one.sin > two.fm
      two.tri > one.fm
      one.saw > ring.a
      two.pul > ring.b
      ring.out > fold.in
      slow.sin > fold.cv
      step.sqr > rand.trg
      rand.sh > att.i1
      att.o1 > two.voct
      rand.sh > svf.cv1
      slow.tri > svf.cv2
      fold.out > mix.i1
      rand.dust > mix.i2
      drive.out > mix.i3
      mix.out > svf.in
      svf.bp > fb.in
      rand.sh > fb.cv1
      fb.out > drive.in
      svf.lp > out.l
      fb.out > out.r`),
  },
  {
    name: 'Warehouse', about: 'Acid through tape echo, with claps, toms and a dirty kick. Turn up Feedback on the echo',
    make: () => build('Warehouse', 140, 0, [
      [['seq', { ...line('0! 0~ 12 0 . 0! 3~ 0 0! . 10 0~ 12! 0 7~ 3'), root: -12, gate: 0.45 }], ['trig', { ...on('a', [0, 4, 8, 12]), ...on('b', [2, 6, 10, 14]), ...on('c', [4, 12]), ...on('d', [3, 7, 10, 15]) }], ['lfo', { sync: 1, beat: 0 }], ['att', { k1: 0.5 }]],
      [['vco'], ['ladder', { cut: 420, res: 0.88, mode: 1, a1: 0.55, a2: 0.28, drive: 0.5 }], ['fenv:env', { a: 0.001, d: 0.24, s: 0, r: 0.1 }], ['aenv:env', { a: 0.001, d: 0.8, s: 0.4, r: 0.03 }], ['vca', { a1: 0.8, a2: 0.2 }], ['drive', { amt: 0.45, tone: 8000, lvl: 0.5 }], ['echo', { beat: 5, fb: 0.45, tone: 3200, mix: 0.3 }], ['out']],
      [['kick', { tune: 46, dec: 0.5, punch: 0.6, drive: 0.65 }], ['hat', { tone: 0.6, metal: 0.4, do: 0.2 }], ['clap', { dec: 0.3 }], ['tom', { tune: 95, dec: 0.22, bend: 0.4 }], ['drums:mix', { l1: 0.9, l2: 0.45, l3: 0.5, l4: 0.4 }], ['all:mix', { l1: 0.9, l2: 0.65 }]],
    ], `
      seq.cv > vco.voct
      vco.saw > ladder.in
      seq.gate > fenv.gate
      seq.acc > fenv.vel
      seq.gate > aenv.gate
      fenv.out > ladder.cv1
      lfo.tri > ladder.cv2
      aenv.out > vca.cv1
      seq.acc > vca.cv2
      ladder.out > vca.in
      vca.out > drive.in
      drive.out > echo.in
      echo.out > all.i2
      trig.a > kick.trg
      trig.b > hat.o
      trig.c > clap.trg
      trig.d > tom.trg
      kick.out > drums.i1
      hat.out > drums.i2
      clap.out > drums.i3
      tom.out > drums.i4
      drums.out > all.i1
      all.out > out.l`),
  },
  {
    name: 'Dub chords', about: 'A minor chord stab lost in tape echo and springs. Turn Cutoff, slowly',
    make: () => build('Dub chords', 122, 0.06, [
      [['trig', { ...on('a', [0, 4, 8, 12]), ...on('b', [3, 10]), ...on('c', [2, 6, 10, 14]), ...on('d', [4, 12]) }], ['slow:lfo', { rate: 0.05 }]],
      [['one:vco', { tune: 0, oct: -1 }], ['two:vco', { tune: 3, oct: -1 }], ['three:vco', { tune: 7, oct: -1 }], ['chord:mix', { l1: 0.6, l2: 0.55, l3: 0.55, l4: 0 }], ['ladder', { cut: 520, res: 0.35, a1: 0.35, a2: 0.18, drive: 0.15 }], ['env', { a: 0.004, d: 0.26, s: 0, r: 0.2 }], ['vca', { a1: 0.9 }], ['phaser', { rate: 0.08, mix: 0.6 }]],
      [['kick', { tune: 44, dec: 0.5, punch: 0.35, drive: 0.1 }], ['hat', { tone: 0.45, metal: 0.25, do: 0.16 }], ['snare', { tune: 170, dec: 0.12, snap: 0.85, tone: 0.35 }], ['echo', { beat: 5, fb: 0.72, tone: 2400, wow: 0.5, mix: 0.48 }], ['spring', { dec: 0.75, tone: 0.4, mix: 0.35 }], ['left:mix', { l1: 0.95, l2: 0.35, l3: 0.3, l4: 0.85 }], ['right:mix', { l1: 0.95, l2: 0.35, l3: 0.3, l4: 0.85 }], ['out']],
    ], `
      one.saw > chord.i1
      two.saw > chord.i2
      three.saw > chord.i3
      chord.out > ladder.in
      trig.b > env.gate
      env.out > ladder.cv1
      slow.sin > ladder.cv2
      env.out > vca.cv1
      ladder.out > vca.in
      vca.out > phaser.in
      phaser.l > echo.in
      echo.out > spring.in
      trig.a > kick.trg
      trig.c > hat.o
      trig.d > snare.trg
      kick.out > left.i1
      hat.out > left.i2
      snare.out > left.i3
      spring.l > left.i4
      kick.out > right.i1
      hat.out > right.i2
      snare.out > right.i3
      spring.r > right.i4
      left.out > out.l
      right.out > out.r`),
  },
  {
    name: 'Plays itself', about: 'Random voltages through a quantiser make a tune that never ends. Try other scales',
    make: () => build('Plays itself', 108, 0, [
      [['clock', { div: 6 }], ['noise', { slew: 0 }], ['quant', { scale: 3, root: 9, range: 0.22, oct: -1 }], ['low:quant', { scale: 9, root: 9, range: 0.12, oct: -3 }], ['slow:lfo', { rate: 0.03 }], ['wob:lfo', { rate: 0.11 }], ['fast:env', { a: 0.002, d: 0.35, s: 0, r: 0.3 }], ['long:env', { a: 0.8, d: 2.5, s: 0.4, r: 2 }]],
      [['vco', { pwm: 0.6 }], ['bass:vco'], ['svf', { cut: 900, res: 0.45, a1: 0.35, a2: 0.35 }], ['deep:ladder', { cut: 260, res: 0.2, a1: 0.25, a2: 0 }], ['vca', { a1: 0.8 }], ['swell:vca', { a1: 0.8 }], ['tom', { tune: 320, dec: 0.09, bend: 0.1, skin: 0.4 }], ['mix', { l1: 0.75, l2: 0.8, l3: 0.18, l4: 0 }]],
      [['echo', { beat: 5, fb: 0.6, tone: 3600, mix: 0.4 }], ['spring', { dec: 0.8, tone: 0.55, mix: 0.4 }], ['out']],
    ], `
      clock.any > noise.trg
      noise.sh > quant.in
      clock.any > quant.trg
      quant.cv > vco.voct
      quant.trg > fast.gate
      wob.tri > vco.pwm
      vco.pul > svf.in
      fast.out > svf.cv1
      slow.sin > svf.cv2
      svf.lp > vca.in
      fast.out > vca.cv1
      noise.sh > low.in
      clock.bar > low.trg
      low.cv > bass.voct
      clock.bar > long.gate
      bass.tri > deep.in
      long.out > deep.cv1
      deep.out > swell.in
      long.out > swell.cv1
      clock.e > tom.trg
      vca.out > mix.i1
      swell.out > mix.i2
      tom.out > mix.i3
      mix.out > echo.in
      echo.out > spring.in
      spring.l > out.l
      spring.r > out.r`),
  },
  {
    name: 'MIDI lead', about: 'A lead to play from a MIDI keyboard. The wheel opens the filter',
    make: () => build('MIDI lead', 128, 0, [
      [['keys', { glide: 0.12 }], ['one:vco', { oct: -1 }], ['two:vco', { oct: -1, tune: 0.08, pw: 0.35 }], ['mix', { l1: 0.7, l2: 0.6 }], ['ladder', { cut: 700, res: 0.45, a1: 0.45, a2: 0.4, drive: 0.35 }], ['env', { a: 0.004, d: 0.6, s: 0.45, r: 0.25 }], ['vca', { a1: 0.9 }], ['echo', { beat: 6, fb: 0.35, mix: 0.25 }], ['out']],
      [['spring', { mix: 0.25 }]],
    ], `
      keys.cv > one.voct
      keys.cv > two.voct
      one.saw > mix.i1
      two.pul > mix.i2
      mix.out > ladder.in
      keys.gate > env.gate
      env.out > ladder.cv1
      keys.mod > ladder.cv2
      env.out > vca.cv1
      ladder.out > vca.in
      vca.out > echo.in
      echo.out > spring.in
      spring.l > out.l
      spring.r > out.r`),
  },
  { name: 'Empty rack', about: 'Only an output. Start from nothing', make: emptyPatch },
];

import { MODULE } from './defs.ts';
import { Automation, kindOf, NO_MOVES, type Moves, type Slot } from './automation.ts';
import { Master } from './master.ts';
import { makeUnit, Output, SLOW, type Unit } from './units.ts';

/** What the engine needs to know about a patch. */
export interface Wiring {
  /** p: plain settings. */
  modules: { id: string; type: string; p: number[] }[];
  /** From module, output number; to module, input number. */
  cables: [string, number, string, number][];
}
interface Node { id: string; type: string; unit: Unit; from: { o: Float64Array; n: number; i: number }[] }

/** The whole rack: runs every module once a sample, in the order the signal flows. */
export class Rack {
  readonly master: Master;
  readonly auto: Automation;
  private nodes: Node[] = [];
  private byId = new Map<string, Node>();
  private outs: Output[] = [];
  private count = 0;
  private fs: number;
  constructor(fs: number) { this.fs = fs; this.master = new Master(fs); this.auto = new Automation((s, v) => { this.byId.get(s.id)!.unit.goal[s.i] = v; }, (s) => this.byId.get(s.id)!.unit.goal[s.i]); }

  /** Modules that stay keep sounding: only what is different changes. all: put every control at its plain setting too. */
  wire(w: Wiring, all = false) {
    const next = new Map<string, Node>(), slots: Slot[] = [], old = new Map(this.auto.slots.map((s) => [`${s.id}.${s.i}`, s]));
    for (const m of w.modules) {
      const def = MODULE.get(m.type);
      if (!def) continue;
      let n = this.byId.get(m.id); const stays = n?.type === m.type;
      if (!n || !stays) {
        n = { id: m.id, type: m.type, unit: makeUnit(m.type, this.fs, this.master), from: [] };
        n.unit.p.set(m.p); n.unit.goal.set(m.p);
      }
      if (all) n.unit.goal.set(m.p);
      def.params.forEach((d, i) => { const was = stays ? old.get(`${m.id}.${i}`) : undefined; if (was) { was.base = m.p[i]; slots.push(was); } else slots.push({ id: m.id, i, kind: kindOf(d), base: m.p[i], lane: NO_MOVES, next: 0, held: false, write: null }); });
      n.from = []; n.unit.i.fill(0); n.unit.on.fill(0);
      next.set(m.id, n);
    }
    const feeds = new Map<Node, Node[]>();
    for (const [a, out, b, inp] of w.cables) {
      const src = next.get(a), dst = next.get(b);
      if (!src || !dst || out >= src.unit.o.length || inp >= dst.unit.i.length) continue;
      dst.from.push({ o: src.unit.o, n: out, i: inp }); dst.unit.on[inp] = 1;
      feeds.set(dst, [...(feeds.get(dst) ?? []), src]);
    }
    // Sources before what they feed. Where cables go in a circle, one of them is a sample late.
    const order: Node[] = [], seen = new Set<Node>();
    const visit = (n: Node) => { if (seen.has(n)) return; seen.add(n); feeds.get(n)?.forEach(visit); order.push(n); };
    next.forEach(visit);
    this.byId = next; this.nodes = order; this.auto.slots = slots; this.slots = new Map(slots.map((s) => [`${s.id}.${s.i}`, s]));
    this.outs = order.map((n) => n.unit).filter((u) => u instanceof Output);
    if (all) this.auto.look(this.master.beat);
    for (const n of order) n.unit.slow();
  }
  private slots = new Map<string, Slot>();
  set(id: string, i: number, v: number) { const s = this.slots.get(`${id}.${i}`); if (s) this.auto.set(s, v, this.master.beat); }
  value(s: Slot): number { return this.byId.get(s.id)?.unit.goal[s.i] ?? s.base; }
  touch(id: string, i: number, on: boolean, sticky: boolean) { const s = this.slots.get(`${id}.${i}`); if (s) this.auto.touch(s, on, this.master.beat, sticky); }
  run(on: boolean) {
    const m = this.master; if (on === m.running) return;
    if (on) { m.run(true); this.auto.start(m.beat); } else { this.auto.stop(m.beat); m.run(false); }
  }
  tempo(bpm: number, swing: number) { this.master.tempo(bpm); this.master.swing = swing; this.auto.glide = 0.15 * bpm / 60; }
  /** While the clock runs, it lands on the same part of the beat, so the groove carries on. */
  seek(beat: number) { const m = this.master, was = m.beat; m.seek(m.running ? Math.floor(beat) + was % 1 : beat); if (m.running) this.auto.jump(was, m.beat, false); else this.auto.look(m.beat); }
  section(from: number, to: number, loop: boolean, punch: boolean) {
    const s = to > from ? { from, to } : null;
    this.master.loop = loop ? s : null; this.auto.setPunch(punch ? s : null, this.master.beat);
  }
  /** Every lane there is. Controls that are not mentioned have none. */
  lanes(list: [string, number, Moves][]) { const m = new Map(list.map(([id, i, l]) => [`${id}.${i}`, l])); for (const [k, s] of this.slots) this.auto.setLane(s, m.get(k) ?? NO_MOVES, this.master.beat); }

  render(L: Float32Array, R: Float32Array, frames: number) {
    const { nodes, master, outs } = this;
    for (let s = 0; s < frames; s++) {
      if (this.count++ % SLOW === 0) {
        this.auto.tick(master.beat);
        for (const { unit: u } of nodes) {
          for (let q = 0; q < u.p.length; q++) { const d = u.goal[q] - u.p[q]; if (d !== 0) u.p[q] = Math.abs(d) < 1e-6 * Math.abs(u.goal[q]) + 1e-9 ? u.goal[q] : u.p[q] + d * 0.08; }
          u.slow();
        }
      }
      master.tick();
      if (master.wrapped >= 0) this.auto.jump(master.wrapped, master.beat, true);
      for (const { unit: u, from } of nodes) {
        for (let c = 0; c < from.length; c++) { const f = from[c]; u.i[f.i] = f.o[f.n]; }
        u.tick();
      }
      let l = 0, r = 0;
      for (const o of outs) { l += o.L; r += o.R; }
      L[s] = Math.tanh(l); R[s] = Math.tanh(r);
    }
    this.guard();
  }
  /** Feedback patches can run away. No voltage may leave the range of a real rack, or stop being a number. */
  private guard() {
    for (const n of this.nodes) {
      const o = n.unit.o;
      for (let q = 0; q < o.length; q++) if (!Number.isFinite(o[q])) { this.renew(n); break; } else if (o[q] > 20) o[q] = 20; else if (o[q] < -20) o[q] = -20;
    }
  }
  private renew(n: Node) {
    const u = makeUnit(n.type, this.fs, this.master), old = n.unit;
    u.p.set(old.goal); u.goal.set(old.goal); u.on.set(old.on); u.slow();
    for (const x of this.nodes) for (const f of x.from) if (f.o === old.o) f.o = u.o;
    n.unit = u;
    this.outs = this.nodes.map((x) => x.unit).filter((x) => x instanceof Output);
  }

  /** Step position and lights of every module, then fades the lights. */
  report(): Record<string, number[]> {
    const r: Record<string, number[]> = {};
    for (const { id, unit: u } of this.nodes) {
      if (u instanceof Output) { r[id] = [-1, u.peakL, u.peakR]; u.peakL = u.peakR = 0; continue; }
      if (!u.lit.length) continue;
      r[id] = [u.place, ...u.lit];
      for (let q = 0; q < u.lit.length; q++) u.lit[q] = u.lit[q] < 0.02 ? 0 : u.lit[q] * 0.6;
    }
    return r;
  }
}

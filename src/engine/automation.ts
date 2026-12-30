/**
 * Recorded moves. Each control has a lane: "at this beat, go to this value", and holds there until the next.
 * Before its first move a control stays at its plain setting. Counted in beats, so moves follow the tempo.
 * Lanes are never changed in place, which makes undo a matter of putting the old ones back.
 */
export interface Moves { readonly t: readonly number[]; readonly v: readonly number[] }
export type Mode = 'touch' | 'latch' | 'write';
export const NO_MOVES: Moves = { t: [], v: [] };

/** dial: glides back when let go. step: a knob with whole positions, which jumps back. switch: stays where it is put. */
export type Kind = 'dial' | 'step' | 'switch';
export const kindOf = (p: { look: string; whole?: boolean }): Kind => p.look === 'pad' || p.look === 'switch' ? 'switch' : p.whole ? 'step' : 'dial';

const first = (t: readonly number[], ok: (x: number) => boolean) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (ok(t[m])) b = m; else a = m + 1; } return a; };
const from = (t: readonly number[], pos: number) => first(t, (x) => x >= pos);
const after = (t: readonly number[], pos: number) => first(t, (x) => x > pos);
export function valueAt(m: Moves, base: number, pos: number): number { const i = after(m.t, pos); return i ? m.v[i - 1] : base; }
/** Later entries at the same time win, and moves that change nothing are dropped. */
export function tidy(t: readonly number[], v: readonly number[], base: number): Moves {
  const T: number[] = [], V: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === t[i + 1] || v[i] === (V.length ? V[V.length - 1] : base)) continue;
    T.push(t[i]); V.push(v[i]);
  }
  return { t: T, v: V };
}
/** Remove the moves between two points; whatever came after carries on as it was. */
export function clearRange(m: Moves, base: number, start: number, end: number): Moves {
  const a = from(m.t, start), b = from(m.t, end);
  if (a === b) return m;
  const back = m.t[b] === end ? [] : [end];
  return tidy([...m.t.slice(0, a), ...back, ...m.t.slice(b)], [...m.v.slice(0, a), ...back.map(() => valueAt(m, base, end)), ...m.v.slice(b)], base);
}
const same = (a: Moves, b: Moves) => a === b || (a.t.length === b.t.length && a.t.every((x, i) => x === b.t[i] && a.v[i] === b.v[i]));

interface Write { from: number; t: number[]; v: number[]; last: number; sticky: boolean; glideAt: number; glideFrom: number }
export interface Slot {
  readonly id: string; readonly i: number; readonly kind: Kind;
  /** The plain setting. */
  base: number;
  lane: Moves; next: number; held: boolean; write: Write | null;
}
/** One time through: the lanes that came out different. */
export type Pass = { slot: Slot; lane: Moves }[];

export class Automation {
  slots: Slot[] = [];
  /** Moved by playback, and plain settings changed, since the interface last asked. */
  readonly shown = new Set<Slot>(); readonly rebased = new Set<Slot>();
  readonly passes: Pass[] = [];
  recording = false; mode: Mode = 'touch'; playing = false;
  /** Modules that do not record. */
  private safe = new Set<string>();
  private punch: { from: number; to: number } | null = null;
  private last = 0;
  private before = new Map<Slot, Moves>();
  private put: (s: Slot, v: number) => void; private now: (s: Slot) => number;
  /** How long a let-go knob takes to glide home, in beats. */
  glide = 0.3;
  constructor(put: (s: Slot, v: number) => void, now: (s: Slot) => number) { this.put = put; this.now = now; }

  private can(s: Slot, pos: number) { return this.recording && this.playing && !this.safe.has(s.id) && (!this.punch || (pos >= this.punch.from && pos < this.punch.to)); }
  private show(s: Slot, v: number) { this.put(s, v); this.shown.add(s); }
  /** Puts every control with moves where it belongs at this point. */
  look(pos: number) { for (const s of this.slots) { s.next = after(s.lane.t, pos); if (s.lane.t.length && !s.held) this.show(s, valueAt(s.lane, s.base, pos)); } }
  start(pos: number) { this.playing = true; this.last = pos; this.look(pos); this.enter(pos); }
  /** Recording has just become possible: pick up what is being held, or everything in Write. */
  private enter(pos: number) { for (const s of this.slots) if ((s.held || this.mode === 'write') && this.can(s, pos)) this.begin(s, pos, false); }
  stop(pos: number) { this.endAll(pos, false); this.close(); this.playing = false; }
  /** The song has jumped. Each time round a loop is a pass of its own. */
  jump(end: number, to: number, looped: boolean) {
    this.endAll(end, looped); this.close();
    if (looped && this.mode === 'write') this.recording = false; // or it would wipe what was just written
    this.start(to);
  }

  tick(pos: number) {
    if (!this.playing) return;
    if (this.punch) { const { from: a, to: b } = this.punch; if (this.last < b && pos >= b) this.endAll(b, true); else if (this.last < a && pos >= a) this.enter(pos); }
    this.last = pos;
    for (const s of this.slots) {
      const t = s.lane.t;
      if (s.next < t.length && t[s.next] <= pos) { while (s.next < t.length && t[s.next] <= pos) s.next++; if (!s.write && !s.held) this.show(s, s.lane.v[s.next - 1]); }
      const w = s.write;
      if (!w || w.glideAt < 0) continue;
      const k = (pos - w.glideAt) / this.glide;
      if (k >= 1) this.end(s, pos, true);
      else { const v = w.glideFrom + (valueAt(s.lane, s.base, pos) - w.glideFrom) * k; this.note(w, pos, v); this.show(s, v); }
    }
  }

  /** The user moved a control. */
  set(s: Slot, v: number, pos: number) {
    this.put(s, v);
    const w = s.write ?? (this.can(s, pos) ? this.begin(s, pos, s.kind === 'switch') : null);
    if (w) { w.glideAt = -1; this.note(w, pos, v); return; }
    // Not recording: this is the control's plain setting, unless recorded moves are in charge here.
    if (!s.lane.t.length || pos < s.lane.t[0]) { s.base = v; this.rebased.add(s); }
  }
  /** The user took hold of a control or let go. sticky: stays where it is put, even in Touch. */
  touch(s: Slot, on: boolean, pos: number, sticky = false) {
    s.held = on;
    if (on) { const w = s.write ?? (this.can(s, pos) ? this.begin(s, pos, sticky) : null); if (w) { w.glideAt = -1; w.sticky ||= sticky; } return; }
    const w = s.write;
    if (w) {
      if (this.mode !== 'touch' || w.sticky) return;
      if (s.kind === 'dial') { w.glideAt = pos; w.glideFrom = w.last; } else this.end(s, pos, true);
    } else if (this.playing && s.lane.t.length) this.show(s, valueAt(s.lane, s.base, pos));
  }

  private begin(s: Slot, pos: number, sticky: boolean): Write {
    if (s.write) return s.write;
    const last = this.now(s), w: Write = { from: pos, t: [pos], v: [last], last, sticky, glideAt: -1, glideFrom: 0 };
    return (s.write = w);
  }
  private note(w: Write, pos: number, v: number) {
    // Finer or closer together than this cannot be heard, and only fills up the patch.
    pos = Math.max(w.t[w.t.length - 1], Math.floor(pos * 1e4) / 1e4); w.last = v; v = Number(v.toPrecision(5));
    if (w.t.length > 1 && pos - w.t[w.t.length - 1] < 0.01) w.v[w.v.length - 1] = v; else { w.t.push(pos); w.v.push(v); }
  }
  /**
   * Fold a write into its lane. Afterwards the older moves carry on. If there were none later on,
   * the new value holds to the end, unless `back` insists on returning.
   */
  private end(s: Slot, pos: number, back: boolean) {
    const w = s.write!, old = s.lane; s.write = null;
    const a = from(old.t, w.from), b = Math.max(a, from(old.t, pos)), under = valueAt(old, s.base, pos);
    const t = [...old.t.slice(0, a), ...w.t], v = [...old.v.slice(0, a), ...w.v];
    const home = back || old.t.length > a + (old.t[a] === w.from ? 1 : 0) || (this.mode === 'touch' && !w.sticky);
    if (home && old.t[b] !== pos) { t.push(pos); v.push(under); }
    const m = tidy([...t, ...old.t.slice(b)], [...v, ...old.v.slice(b)], s.base);
    if (!same(m, old)) { if (!this.before.has(s)) this.before.set(s, old); s.lane = m; }
    s.next = after(s.lane.t, pos);
    if (home && !s.held) this.show(s, under);
  }
  private endAll(pos: number, back: boolean) { for (const s of this.slots) if (s.write) this.end(s, pos, back); }
  private close() {
    const p = [...this.before].filter(([s, m]) => !same(m, s.lane) && this.slots.includes(s)).map(([slot]) => ({ slot, lane: slot.lane }));
    this.before.clear(); if (p.length) this.passes.push(p);
  }

  setRecording(on: boolean, mode: Mode, safe: Iterable<string>, pos: number) {
    if (mode !== this.mode) this.endAll(pos, false);
    this.mode = mode; this.recording = on; this.safe = new Set(safe);
    for (const s of this.slots) if (s.write && !this.can(s, pos)) this.end(s, pos, false);
    if (!on) this.close();
    if (this.playing) this.enter(pos);
  }
  setPunch(p: { from: number; to: number } | null, pos: number) {
    this.punch = p; this.last = pos;
    for (const s of this.slots) if (s.write && !this.can(s, pos)) this.end(s, pos, false);
    if (this.playing) this.enter(pos);
  }
  /** Undo, clearing and opening a patch. Whatever was being written is let go of. */
  setLane(s: Slot, m: Moves, pos: number) {
    if (!s.write && same(m, s.lane)) return;
    s.write = null; this.before.delete(s); s.lane = m; s.next = after(m.t, pos);
    this.show(s, valueAt(m, s.base, pos));
  }
}

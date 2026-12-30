import type { Host } from '../audio/host.ts';
import { clearRange, valueAt, type Mode, type Moves } from '../engine/automation.ts';
import type { Report } from '../engine/worklet.ts';
import { HEIGHT, UNIT, cableKey, defOf, free, lanesOf, moveKey, nearest, parsePatch, valueOf, wiring, MAX_ROWS, type Cable, type Module, type Patch } from './patch.ts';
import { MAX_MODULES, MODULE } from '../engine/defs.ts';
export { HEIGHT, UNIT };

const KEEP = 'synthrack.patch', ORIGIN = 'synthrack.origin';
/** All steps back together may take up this many characters. Long recordings are big. */
const ROOM = 3e7;
/** One step back or forward. whole: another patch altogether was loaded. */
interface Step { s: string; whole: boolean }

/** The patch on the screen, and the single route by which any of it changes. */
export class Store {
  patch: Patch;
  /** The name under which this patch is saved in the browser, if it came from there or went there. */
  origin: string | null = null;
  /** Modules, cables, rows or tempo changed. */
  onShape: () => void = () => {};
  /** Recording of moves went on or off, or something is being written that was not before. */
  onRec: () => void = () => {};
  beat = 0; running = false;
  recording = false; mode: Mode = 'touch'; punch = false;
  /** Modules that do not record. */
  readonly safe = new Set<string>();
  /** Controls being written, by module and control. */
  writing = new Set<string>();
  /** Where controls are now, when that is not their plain setting. */
  private live = new Map<string, number>();
  /** Controls in the hand, and those for which only the audio thread knows whether they were recorded. */
  private held = new Set<string>(); private open = new Set<string>();
  private brushes = new Map<string, ReturnType<typeof setTimeout>>(); private settle: ReturnType<typeof setTimeout> | undefined;
  private turn = 0; private heard = false;
  onSaveError: () => void = () => {};
  private host: Host;
  private past: Step[] = []; private future: Step[] = [];
  private now: string;
  private watchers = new Map<string, (v: number) => void>();
  private saving: ReturnType<typeof setTimeout> | undefined;

  constructor(host: Host, fresh: () => Patch) {
    this.host = host;
    let p: Patch | null = null;
    try { const t = localStorage.getItem(KEEP); if (t) p = parsePatch(JSON.parse(t)); this.origin = localStorage.getItem(ORIGIN) || null; } catch { /* start fresh */ }
    this.patch = p ?? fresh();
    this.now = JSON.stringify(this.patch);
    addEventListener('pagehide', () => this.save());
  }

  // ---- Controls
  module(id: string): Module | undefined { return this.patch.modules.find((m) => m.id === id); }
  /** Where a control is now. */
  get(id: string, param: string): number { const m = this.module(id); return m ? this.live.get(moveKey(id, param)) ?? valueOf(m, param) : 0; }
  values(id: string): Record<string, number> { return Object.fromEntries(defOf(this.module(id)!).params.map((d) => [d.id, this.get(id, d.id)])); }
  set(id: string, param: string, v: number) {
    const m = this.module(id); if (!m) return;
    const i = defOf(m).params.findIndex((p) => p.id === param), d = defOf(m).params[i];
    const x = Math.min(d.max, Math.max(d.min, d.whole ? Math.round(v) : v));
    const k = moveKey(id, param), lane = this.patch.moves[k];
    this.live.set(k, x);
    if (this.recording && this.running) this.open.add(k);
    // Turning a control changes its plain setting, unless recorded moves are in charge here.
    else { this.open.delete(k); if (!lane || this.beat < lane.t[0]) m.params[param] = x; }
    this.host.send({ t: 'set', id, i, v: x });
    this.watchers.get(k)?.(x);
  }
  /** Taking hold of a control, or letting go. */
  touch(id: string, param: string, on: boolean, sticky = false) {
    const m = this.module(id), k = moveKey(id, param); if (on) this.held.add(k); else this.held.delete(k);
    if (m) this.host.send({ t: 'touch', id, i: defOf(m).params.findIndex((p) => p.id === param), on, sticky });
  }
  /** A turn of the wheel or a key: held until it has been quiet for a moment. */
  brush(id: string, param: string, v: number) {
    const k = moveKey(id, param), was = this.brushes.get(k);
    if (was) clearTimeout(was); else this.touch(id, param, true);
    this.set(id, param, v);
    this.brushes.set(k, setTimeout(() => { this.brushes.delete(k); this.touch(id, param, false); this.done(); }, 450));
  }
  /** Put somewhere, to stay there. */
  put(id: string, param: string, v: number) { this.touch(id, param, true, true); this.set(id, param, v); this.touch(id, param, false); }
  /** A control is let go of. While recording, the audio thread first tells whether that was a move or a new setting. */
  done() { if (this.open.size) this.soon(); else this.commit(); }
  private soon() { clearTimeout(this.settle); this.settle = setTimeout(() => this.commit(), 250); }
  watch(id: string, param: string, f: (v: number) => void) { this.watchers.set(`${id}.${param}`, f); f(this.get(id, param)); }
  tempo(bpm: number, swing: number) {
    this.patch.bpm = Math.min(300, Math.max(20, Math.round(bpm * 10) / 10)); this.patch.swing = Math.min(0.6, Math.max(0, swing));
    this.host.send({ t: 'tempo', bpm: this.patch.bpm, swing: this.patch.swing }); this.onShape();
  }

  // ---- The song and its moves
  seek(beat: number) { this.beat = Math.max(0, beat); this.host.send({ t: 'seek', beat: this.beat }); if (!this.running) this.look(); }
  /** Where every control with moves belongs at this point. */
  private look() { for (const [k, l] of Object.entries(this.patch.moves)) { const [id, param] = k.split('.'), v = valueAt(l, valueOf(this.module(id)!, param), this.beat); this.live.set(k, v); this.watchers.get(k)?.(v); } }
  /** Marking a part of the song is not something to undo. */
  mark(section: Patch['section'], loop = this.patch.loop, punch = this.punch) {
    this.commit(); this.patch.section = section; this.patch.loop = loop; this.punch = punch; this.now = JSON.stringify(this.patch);
    this.sendSection(); this.later(); this.onShape();
  }
  private sendSection() { const s = this.patch.section; this.host.send({ t: 'section', from: s?.from ?? 0, to: s?.to ?? 0, loop: this.patch.loop, punch: this.punch }); }
  record(on: boolean, mode = this.mode) { this.recording = on; this.mode = mode; this.heard = false; this.sendRec(); }
  arm(id: string, on: boolean) { if (on) this.safe.delete(id); else this.safe.add(id); this.sendRec(); }
  /** Everything, or nothing but one module, or nothing at all. */
  armAll(on: boolean, but?: string) { this.safe.clear(); if (!on) for (const m of this.patch.modules) if (m.id !== but) this.safe.add(m.id); this.sendRec(); }
  private sendRec() { this.host.send({ t: 'rec', on: this.recording, mode: this.mode, safe: [...this.safe] }); this.onRec(); }
  private sendLanes() { this.host.send({ t: 'lanes', turn: ++this.turn, lanes: lanesOf(this.patch) }); }
  /** Clears one control, or everything on the armed modules, in the marked part or everywhere. Says how many controls it touched. */
  clear(only?: string, everywhere = false): number {
    this.commit(); const p = this.patch, s = everywhere ? null : p.section, moves: Patch['moves'] = {}; let n = 0;
    for (const [k, l] of Object.entries(p.moves)) {
      const [id, param] = k.split('.'); let m: Moves | null = l;
      if (only ? only === k : !this.safe.has(id)) { m = s ? clearRange(l, valueOf(this.module(id)!, param), s.from, s.to) : null; if (m !== l) { n++; this.live.delete(k); this.watchers.get(k)?.(this.get(id, param)); } }
      if (m?.t.length) moves[k] = m;
    }
    if (n) { p.moves = moves; this.sendLanes(); this.look(); this.commit(); }
    return n;
  }
  /** News from the audio thread. False if it is still about the rack as it was before. */
  hear(r: Report): boolean {
    this.beat = r.beat; this.running = r.running;
    if (r.turn !== this.turn) return false;
    const name = (id: string, i: number) => { const m = this.module(id), d = m && defOf(m).params[i]; return d ? moveKey(id, d.id) : null; };
    for (const [id, i, v] of r.moved) { const k = name(id, i); if (k && !this.held.has(k)) { this.live.set(k, v); this.watchers.get(k)?.(v); } }
    for (const [id, i, v] of r.rebased) { const k = name(id, i); if (k && this.open.has(k)) { this.module(id)!.params[k.split('.')[1]] = v; this.soon(); } }
    for (const pass of r.passes) {
      this.commit();
      for (const [id, i, l] of pass) { const k = name(id, i); if (!k) continue; if (l.t.length) this.patch.moves[k] = l; else delete this.patch.moves[k]; }
      this.commit();
    }
    const w = new Set(r.writing.map(([id, i]) => name(id, i)!)), stopped = this.heard && this.recording && !r.recording;
    if (r.recording) this.heard = true;
    if (stopped) this.recording = false;
    if (stopped || w.size !== this.writing.size || [...w].some((k) => !this.writing.has(k))) { this.writing = w; this.onRec(); }
    return true;
  }

  // ---- Modules
  add(type: string, row: number, x: number): Module | null {
    const p = this.patch, w = MODULE.get(type)!.w;
    if (p.modules.length >= MAX_MODULES) return null;
    const at = nearest(p.modules, row, x, w); if (at === null) return null;
    const m: Module = { id: `m${1 + Math.max(0, ...p.modules.map((o) => +o.id.slice(1)))}`, type, row, x: at, params: {} };
    p.modules.push(m); this.reshape(); return m;
  }
  move(id: string, row: number, x: number) {
    const m = this.module(id); if (!m || !free(this.patch.modules, row, x, defOf(m).w, id)) return;
    m.row = row; m.x = x; this.reshape();
  }
  remove(id: string) {
    const p = this.patch; this.commit(); this.safe.delete(id);
    for (const k of Object.keys(p.moves)) if (k.startsWith(`${id}.`)) delete p.moves[k];
    for (const k of this.live.keys()) if (k.startsWith(`${id}.`)) this.live.delete(k);
    p.modules = p.modules.filter((m) => m.id !== id); p.cables = p.cables.filter((c) => c.from !== id && c.to !== id);
    this.reshape();
  }
  addRow() { if (this.patch.rows < MAX_ROWS) { this.patch.rows++; this.reshape(); } }
  dropRow() { const p = this.patch; if (p.rows > 1 && !p.modules.some((m) => m.row === p.rows - 1)) { p.rows--; this.reshape(); } }

  // ---- Cables
  /** An input takes one cable, so a new one replaces what was there. */
  connect(c: Cable) { this.patch.cables = [...this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)), c]; this.reshape(); }
  /** Out of its socket but still in the hand: not something to undo yet. */
  lift(c: Cable) { this.patch.cables = this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)); this.host.send({ t: 'wire', w: wiring(this.patch), all: false }); this.onShape(); }
  unplug(c: Cable) { this.patch.cables = this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)); this.reshape(); }

  /** Puts a set of values on a module. The rest of its controls go to where a new one has them. */
  apply(id: string, params: Record<string, number>) { const m = this.module(id); if (!m) return; for (const d of defOf(m).params) this.put(id, d.id, params[d.id] ?? d.def); this.done(); }
  rename(name: string) { this.patch.name = name; this.commit(); }

  // ---- Whole patches and undo
  load(p: Patch, origin: string | null = null) { this.commit(); this.safe.clear(); this.punch = false; this.record(false); this.origin = origin; this.patch = p; this.seek(0); this.spread(); this.commit(true); }
  private reshape() { this.host.send({ t: 'wire', w: wiring(this.patch), all: false }); this.onShape(); this.commit(); }
  /** Tell everyone about everything. */
  spread() {
    this.live.clear(); this.open.clear();
    this.host.send({ t: 'wire', w: wiring(this.patch), all: true }); this.sendLanes(); this.sendSection();
    this.host.send({ t: 'tempo', bpm: this.patch.bpm, swing: this.patch.swing });
    for (const k of this.watchers.keys()) if (!this.module(k.split('.')[0])) this.watchers.delete(k);
    this.onShape();
    for (const [k, f] of this.watchers) { const [id, param] = k.split('.'); if (defOf(this.module(id)!).params.some((q) => q.id === param)) f(this.get(id, param)); }
    this.look();
  }
  /** A gesture is finished: from here it can be undone. */
  commit(whole = false) {
    clearTimeout(this.settle);
    const s = JSON.stringify(this.patch);
    if (s === this.now) return;
    this.past.push({ s: this.now, whole }); let size = 0, n = this.past.length; while (n > 0 && this.past.length - n < 200 && (size += this.past[n - 1].s.length) < ROOM) n--; this.past.splice(0, n);
    this.future = []; this.now = s; this.later(); this.onShape();
  }
  private step(from: Step[], to: Step[]) {
    this.commit();
    const f = from.pop(); if (!f) return;
    to.push({ s: this.now, whole: f.whole });
    const p = JSON.parse(f.s) as Patch; if (!f.whole) { p.section = this.patch.section; p.loop = this.patch.loop; }
    this.patch = p; this.now = JSON.stringify(p); this.spread(); this.later();
  }
  undo() { this.commit(); this.step(this.past, this.future); }
  redo() { this.step(this.future, this.past); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  private later() { clearTimeout(this.saving); this.saving = setTimeout(() => this.save(), 500); }
  private save() { try { localStorage.setItem(KEEP, JSON.stringify(this.patch)); localStorage.setItem(ORIGIN, this.origin ?? ''); } catch { this.onSaveError(); } }
}

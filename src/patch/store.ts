import type { Host } from '../audio/host.ts';
import { HEIGHT, UNIT, cableKey, defOf, free, nearest, parsePatch, valueOf, wiring, MAX_ROWS, type Cable, type Module, type Patch } from './patch.ts';
import { MAX_MODULES, MODULE } from '../engine/defs.ts';
export { HEIGHT, UNIT };

const KEEP = 'synthrack.patch', ORIGIN = 'synthrack.origin';

/** The patch on the screen, and the single route by which any of it changes. */
export class Store {
  patch: Patch;
  /** The name under which this patch is saved in the browser, if it came from there or went there. */
  origin: string | null = null;
  /** Modules, cables, rows or tempo changed. */
  onShape: () => void = () => {};
  onSaveError: () => void = () => {};
  private host: Host;
  private past: string[] = []; private future: string[] = [];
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
  get(id: string, param: string): number { const m = this.module(id); return m ? valueOf(m, param) : 0; }
  set(id: string, param: string, v: number) {
    const m = this.module(id); if (!m) return;
    const i = defOf(m).params.findIndex((p) => p.id === param), d = defOf(m).params[i];
    const x = Math.min(d.max, Math.max(d.min, d.whole ? Math.round(v) : v));
    m.params[param] = x;
    this.host.send({ t: 'set', id, i, v: x });
    this.watchers.get(`${id}.${param}`)?.(x);
  }
  watch(id: string, param: string, f: (v: number) => void) { this.watchers.set(`${id}.${param}`, f); f(this.get(id, param)); }
  tempo(bpm: number, swing: number) {
    this.patch.bpm = Math.min(300, Math.max(20, Math.round(bpm * 10) / 10)); this.patch.swing = Math.min(0.6, Math.max(0, swing));
    this.host.send({ t: 'tempo', bpm: this.patch.bpm, swing: this.patch.swing }); this.onShape();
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
    const p = this.patch;
    p.modules = p.modules.filter((m) => m.id !== id); p.cables = p.cables.filter((c) => c.from !== id && c.to !== id);
    this.reshape();
  }
  addRow() { if (this.patch.rows < MAX_ROWS) { this.patch.rows++; this.reshape(); } }
  dropRow() { const p = this.patch; if (p.rows > 1 && !p.modules.some((m) => m.row === p.rows - 1)) { p.rows--; this.reshape(); } }

  // ---- Cables
  /** An input takes one cable, so a new one replaces what was there. */
  connect(c: Cable) { this.patch.cables = [...this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)), c]; this.reshape(); }
  /** Out of its socket but still in the hand: not something to undo yet. */
  lift(c: Cable) { this.patch.cables = this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)); this.host.send({ t: 'wire', w: wiring(this.patch) }); this.onShape(); }
  unplug(c: Cable) { this.patch.cables = this.patch.cables.filter((o) => cableKey(o) !== cableKey(c)); this.reshape(); }

  /** Puts a set of values on a module. The rest of its controls go to where a new one has them. */
  apply(id: string, params: Record<string, number>) { const m = this.module(id); if (!m) return; for (const d of defOf(m).params) this.set(id, d.id, params[d.id] ?? d.def); this.commit(); }
  rename(name: string) { this.patch.name = name; this.commit(); }

  // ---- Whole patches and undo
  load(p: Patch, origin: string | null = null) { this.origin = origin; this.patch = p; this.spread(); this.commit(); }
  private reshape() { this.host.send({ t: 'wire', w: wiring(this.patch) }); this.onShape(); this.commit(); }
  /** Tell everyone about everything. */
  spread() {
    this.host.send({ t: 'wire', w: wiring(this.patch) });
    this.host.send({ t: 'tempo', bpm: this.patch.bpm, swing: this.patch.swing });
    for (const k of this.watchers.keys()) if (!this.module(k.split('.')[0])) this.watchers.delete(k);
    this.onShape();
    for (const [k, f] of this.watchers) { const [id, param] = k.split('.'); if (defOf(this.module(id)!).params.some((q) => q.id === param)) f(this.get(id, param)); }
  }
  /** A gesture is finished: from here it can be undone. */
  commit() {
    const s = JSON.stringify(this.patch);
    if (s === this.now) return;
    this.past.push(this.now); if (this.past.length > 200) this.past.shift();
    this.future = []; this.now = s; this.later(); this.onShape();
  }
  private step(from: string[], to: string[]) {
    this.commit();
    const s = from.pop(); if (s === undefined) return;
    to.push(this.now); this.now = s; this.patch = JSON.parse(s) as Patch; this.spread(); this.later();
  }
  undo() { this.commit(); this.step(this.past, this.future); }
  redo() { this.step(this.future, this.past); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  private later() { clearTimeout(this.saving); this.saving = setTimeout(() => this.save(), 500); }
  private save() { try { localStorage.setItem(KEEP, JSON.stringify(this.patch)); localStorage.setItem(ORIGIN, this.origin ?? ''); } catch { this.onSaveError(); } }
}

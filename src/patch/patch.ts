import { HEIGHT, MAX_MODULES, MODULE, UNIT, type JackDef, type ModuleDef } from '../engine/defs.ts';
import type { Wiring } from '../engine/rack.ts';

export { HEIGHT, UNIT };
/** A rack is this many units wide and has at most this many rows. */
export const WIDTH = 104, MAX_ROWS = 6;
export const FORMAT = 1;

export interface Module { id: string; type: string; row: number; x: number; params: Record<string, number> }
export interface Cable { from: string; out: string; to: string; in: string }
/** Everything about a rack, as it is saved. Controls and sockets go by name, so older patches survive new modules. */
export interface Patch {
  app: 'SynthRack'; format: number; name: string;
  bpm: number; swing: number; rows: number;
  modules: Module[]; cables: Cable[];
}
export const emptyPatch = (): Patch => ({ app: 'SynthRack', format: FORMAT, name: 'Empty rack', bpm: 130, swing: 0, rows: 3, modules: [{ id: 'm1', type: 'out', row: 1, x: WIDTH - MODULE.get('out')!.w, params: {} }], cables: [] });

export const defOf = (m: { type: string }): ModuleDef => MODULE.get(m.type)!;
export const valueOf = (m: Module, id: string): number => m.params[id] ?? defOf(m).params.find((p) => p.id === id)!.def;
export const cableKey = (c: Cable) => `${c.to}.${c.in}`;

const num = (x: unknown, lo: number, hi: number, or: number) => typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : or;

/** Is there room for a module here? */
export function free(ms: readonly Module[], row: number, x: number, w: number, but?: string): boolean {
  return x >= 0 && x + w <= WIDTH && ms.every((m) => m.id === but || m.row !== row || x >= m.x + defOf(m).w || x + w <= m.x);
}
/** The free place nearest to where someone wants to put a module, or null if the row is full. */
export function nearest(ms: readonly Module[], row: number, x: number, w: number, but?: string): number | null {
  const at = Math.round(Math.min(WIDTH - w, Math.max(0, x)));
  for (let d = 0; d <= WIDTH; d++) for (const s of [at - d, at + d]) if (free(ms, row, s, w, but)) return s;
  return null;
}

/** Notes in semitones above C2, for the acid sequencer; a dot rests. A trailing ! is an accent and ~ slides into the next step. */
export function line(notes: string): Record<string, number> {
  const p: Record<string, number> = {};
  notes.trim().split(/\s+/).forEach((t, s) => {
    const rest = t === '.';
    p[`g${s}`] = rest ? 0 : 1; p[`a${s}`] = t.includes('!') ? 1 : 0; p[`s${s}`] = t.includes('~') ? 1 : 0; p[`n${s}`] = rest ? 0 : parseInt(t, 10);
  });
  return p;
}
/** Keeps the controls a module has, inside their range. */
export function cleanParams(d: ModuleDef, raw: Record<string, unknown> | undefined): Record<string, number> {
  const params: Record<string, number> = {};
  for (const q of d.params) { const v = raw?.[q.id]; if (typeof v === 'number') params[q.id] = num(q.whole ? Math.round(v) : v, q.min, q.max, q.def); }
  return params;
}
/** The same patch always gives the same text, however it was made. */
export function canon(p: Patch): string {
  const q = parsePatch(p);
  for (const m of q.modules) for (const d of defOf(m).params) if (m.params[d.id] === d.def) delete m.params[d.id];
  q.modules.sort((a, b) => +a.id.slice(1) - +b.id.slice(1)); q.cables.sort((a, b) => cableKey(a) < cableKey(b) ? -1 : 1);
  return JSON.stringify(q);
}
/** Checks a patch from outside. Modules, controls and cables that this version does not know are left out. */
export function parsePatch(raw: unknown): Patch {
  const p = raw as Partial<Patch> | null;
  if (!p || p.app !== 'SynthRack') throw new Error('This is not a SynthRack patch.');
  if (typeof p.format !== 'number' || p.format > FORMAT) throw new Error('This patch was made with a newer SynthRack. Reload the page to get the latest version.');
  const rows = Math.round(num(p.rows, 1, MAX_ROWS, 3)), modules: Module[] = [], cables: Cable[] = [];
  for (const m of Array.isArray(p.modules) ? p.modules : []) {
    const d = MODULE.get(m?.type);
    if (!d || typeof m.id !== 'string' || !/^m\d{1,9}$/.test(m.id) || modules.length >= MAX_MODULES || modules.some((o) => o.id === m.id)) continue;
    const row = Math.round(num(m.row, 0, rows - 1, 0)), x = nearest(modules, row, num(m.x, 0, WIDTH, 0), d.w);
    if (x === null) continue;
    modules.push({ id: m.id, type: m.type, row, x, params: cleanParams(d, m.params) });
  }
  const has = (id: unknown, jack: unknown, side: 'ins' | 'outs') => { const m = modules.find((o) => o.id === id); return !!m && defOf(m)[side].some((q: JackDef) => q.id === jack); };
  for (const c of Array.isArray(p.cables) ? p.cables : []) {
    if (!has(c?.from, c?.out, 'outs') || !has(c.to, c.in, 'ins') || cables.some((o) => cableKey(o) === cableKey(c))) continue;
    cables.push({ from: c.from, out: c.out, to: c.to, in: c.in });
  }
  return { app: 'SynthRack', format: FORMAT, name: String(p.name ?? 'Untitled').slice(0, 100), bpm: num(p.bpm, 20, 300, 130), swing: num(p.swing, 0, 0.6, 0), rows, modules, cables };
}

export function wiring(p: Patch): Wiring {
  const type = new Map(p.modules.map((m) => [m.id, defOf(m)]));
  return {
    modules: p.modules.map((m) => ({ id: m.id, type: m.type, p: defOf(m).params.map((q) => m.params[q.id] ?? q.def) })),
    cables: p.cables.map((c) => [c.from, type.get(c.from)!.outs.findIndex((q) => q.id === c.out), c.to, type.get(c.to)!.ins.findIndex((q) => q.id === c.in)]),
  };
}

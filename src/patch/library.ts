import { canon, parsePatch, type Patch } from './patch.ts';

const KEEP = 'synthrack.saved';
/** Patches saved in this browser. Each is stored as text and only checked when it is opened, so one bad one spoils nothing else. */
function read(): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  try { const raw: unknown = JSON.parse(localStorage.getItem(KEEP) ?? '{}'); if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v; } catch { /* nothing saved */ }
  return out;
}
export const names = (): string[] => Object.keys(read()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
export const has = (name: string): boolean => name in read();
export const fetchPatch = (name: string): Patch => parsePatch(JSON.parse(read()[name]));
/** Throws when the browser has no room. */
export function keepPatch(p: Patch) { const s = read(); s[p.name] = canon(p); localStorage.setItem(KEEP, JSON.stringify(s)); }
export function forgetPatch(name: string) { const s = read(); delete s[name]; localStorage.setItem(KEEP, JSON.stringify(s)); }
/** Is the patch on the screen the same as the one saved under its name? */
export const isKept = (p: Patch): boolean => read()[p.name] === canon(p);
export const toFile = (p: Patch): string => JSON.stringify(JSON.parse(canon(p)), null, 1);

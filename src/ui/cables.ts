import type { Signal } from '../engine/defs.ts';
import { cableKey, defOf, UNIT, type Cable } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import { tip } from './dom.ts';
import { CHEEK, ROW, TOP } from './sizes.ts';

const SHADES: Record<Signal, string[]> = { audio: ['#c2301f', '#d8532a', '#a8233a'], cv: ['#3a7fb5', '#2f62a3', '#4a9fb0'], gate: ['#e0a92e', '#c98a1c', '#d9c04a'] };
type Pt = { x: number; y: number };
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, at: Record<string, string | number> = {}) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, String(at[k])); return e; };

/** What is in the hand: one end is plugged in, the other follows the pointer. */
interface Hand { mod: string; jack: string; side: 'in' | 'out'; colour: string; moved: boolean; x: number; y: number; group: SVGGElement; over: HTMLElement | null; was: Cable | null }

export class Cables {
  readonly node = svg('svg', { class: 'cables', 'aria-hidden': 'true' }) as SVGSVGElement;
  private store: Store; private rack: HTMLElement; private toRack: (e: { clientX: number; clientY: number }) => Pt;
  private drawn = new Map<string, { g: SVGGElement; d: string }>();
  private hand: Hand | null = null;
  constructor(store: Store, rack: HTMLElement, toRack: (e: { clientX: number; clientY: number }) => Pt) {
    this.store = store; this.rack = rack; this.toRack = toRack;
    rack.addEventListener('pointerdown', (e) => {
      const j = (e.target as Element).closest<HTMLElement>('.jack');
      if (this.hand) { e.stopPropagation(); e.preventDefault(); this.follow(e); this.drop(); return; } // second click of click-and-click
      if (!j || e.button) return;
      e.preventDefault(); e.stopPropagation(); j.focus({ preventScroll: true }); this.pick(j, e);
    }, { capture: true });
    addEventListener('pointermove', (e) => { if (this.hand) this.follow(e); });
    addEventListener('pointerup', () => { if (this.hand?.moved) this.drop(); });
    addEventListener('pointercancel', () => this.cancel());
    rack.addEventListener('keydown', (e) => {
      const j = (e.target as Element).closest<HTMLElement>('.jack'); if (!j) return;
      if (e.key === 'Enter') { e.preventDefault(); if (this.hand) { this.hand.over = this.fits(j) ? j : null; this.drop(); } else this.pick(j); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); const c = this.at(j).at(-1); if (c) this.store.unplug(c); }
    });
    for (const ev of ['pointerover', 'focusin'] as const) rack.addEventListener(ev, (e) => {
      const j = (e.target as Element).closest<HTMLElement>('.jack'); if (!j || this.hand) return;
      if (ev === 'focusin' && !j.matches(':focus-visible')) return;
      this.light(j);
    });
    for (const ev of ['pointerout', 'focusout'] as const) rack.addEventListener(ev, (e) => { if ((e.target as Element).closest('.jack') && !this.hand) this.light(null); });
  }

  /** Where a socket is, in the rack's own pixels. */
  private spot(mod: string, jack: string, side: 'in' | 'out'): Pt {
    const m = this.store.module(mod)!, j = defOf(m)[side === 'in' ? 'ins' : 'outs'].find((q) => q.id === jack)!;
    return { x: CHEEK + m.x * UNIT + j.x, y: TOP + m.row * ROW + j.y };
  }
  private kind(mod: string, jack: string): Signal { return defOf(this.store.module(mod)!).outs.find((q) => q.id === jack)!.kind; }
  private colour(c: { from: string; out: string; to?: string }): string { const s = SHADES[this.kind(c.from, c.out)]; return s[(+c.from.slice(1) + (c.to ? +c.to.slice(1) : 0) + c.out.length) % s.length]; }
  private at(j: HTMLElement): Cable[] { const { mod, jack, side } = j.dataset; return this.store.patch.cables.filter((c) => side === 'in' ? c.to === mod && c.in === jack : c.from === mod && c.out === jack); }

  private light(j: HTMLElement | null) {
    const mine = new Set(j ? this.at(j).map(cableKey) : []);
    this.node.classList.toggle('some', mine.size > 0);
    for (const [k, v] of this.drawn) v.g.classList.toggle('mine', mine.has(k));
    if (!j) { tip(null); return; }
    const other = j.dataset.side === 'in' ? this.at(j).map((c) => `from ${defOf(this.store.module(c.from)!).name}`) : this.at(j).map((c) => `to ${defOf(this.store.module(c.to)!).name}`);
    tip(j, `${j.dataset.name} ${j.dataset.side === 'in' ? 'input' : 'output'}${other.length ? `, ${[...new Set(other)].join(', ')}` : ''}`);
  }

  private pick(j: HTMLElement, e?: PointerEvent) {
    const { mod, jack, side } = j.dataset as { mod: string; jack: string; side: 'in' | 'out' }, held = side === 'in' ? this.at(j)[0] : undefined;
    this.light(null);
    const p = this.spot(mod, jack, side), group = svg('g', { class: 'held' }) as SVGGElement;
    // Pulling at a full input takes that end out, and leaves the other where it is.
    this.hand = held
      ? { mod: held.from, jack: held.out, side: 'out', colour: this.colour(held), moved: false, x: p.x, y: p.y, group, over: null, was: held }
      : { mod, jack, side, colour: side === 'out' ? this.colour({ from: mod, out: jack }) : '#8d8f8c', moved: false, x: p.x, y: p.y, group, over: null, was: null };
    if (held) this.store.lift(held);
    this.node.append(group); this.rack.classList.add('patching'); this.rack.dataset.want = this.hand.side === 'out' ? 'in' : 'out';
    if (e) this.start = { x: e.clientX, y: e.clientY };
    this.draw();
  }
  private start = { x: 0, y: 0 };
  private fits(j: HTMLElement | null): j is HTMLElement { return !!j && !!this.hand && j.dataset.side !== this.hand.side; }
  private follow(e: PointerEvent) {
    const h = this.hand!;
    if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > 6) h.moved = true;
    const p = this.toRack(e); h.x = p.x; h.y = p.y;
    // Close is close enough: the plug jumps to the nearest socket that fits.
    let best: HTMLElement | null = null, near = 22;
    for (const j of this.rack.querySelectorAll<HTMLElement>(`.jack.${h.side === 'out' ? 'in' : 'out'}`)) {
      const q = this.spot(j.dataset.mod!, j.dataset.jack!, j.dataset.side as 'in' | 'out'), d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < near) { near = d; best = j; }
    }
    if (best !== h.over) { h.over?.classList.remove('over'); best?.classList.add('over'); h.over = best; if (best) tip(best, `${best.dataset.name} ${best.dataset.side === 'in' ? 'input' : 'output'}`); else tip(null); }
    if (best) { const q = this.spot(best.dataset.mod!, best.dataset.jack!, best.dataset.side as 'in' | 'out'); h.x = q.x; h.y = q.y; }
    this.draw();
  }
  private drop() {
    const h = this.hand!, j = h.over; this.clear();
    if (!j) { this.store.commit(); return; }
    this.store.connect(h.side === 'out' ? { from: h.mod, out: h.jack, to: j.dataset.mod!, in: j.dataset.jack! } : { from: j.dataset.mod!, out: j.dataset.jack!, to: h.mod, in: h.jack });
  }
  private clear() { const h = this.hand; if (!h) return; h.over?.classList.remove('over'); h.group.remove(); this.hand = null; this.rack.classList.remove('patching'); delete this.rack.dataset.want; tip(null); }
  /** Puts the hand back as it was: a plug that was pulled out goes in again. */
  cancel() { const was = this.hand?.was; this.clear(); if (was) this.store.connect(was); }
  private draw() {
    const h = this.hand!, a = this.spot(h.mod, h.jack, h.side);
    this.fill(h.group, a, { x: h.x, y: h.y }, h.colour, 1);
  }

  private fill(g: SVGGElement, a: Pt, b: Pt, colour: string, slack: number) {
    const far = Math.hypot(a.x - b.x, a.y - b.y), sag = Math.min(150, 26 + far * 0.2 * slack), dx = (b.x - a.x) * 0.18, lean = 34 * Math.max(0, 1 - Math.abs(b.x - a.x) / 60); // straight above one another, a cable bows to the side
    const d = `M${a.x} ${a.y} C${a.x + dx + lean} ${a.y + sag} ${b.x - dx + lean} ${b.y + sag} ${b.x} ${b.y}`;
    g.replaceChildren(svg('path', { d, class: 'shade' }), svg('path', { d, class: 'rim' }), svg('path', { d, class: 'wire', stroke: colour }), svg('path', { d, class: 'shine' }),
      ...[a, b].flatMap((p) => [svg('circle', { cx: p.x, cy: p.y, r: 9.5, class: 'plug' }), svg('circle', { cx: p.x, cy: p.y, r: 6, fill: colour }), svg('circle', { cx: p.x - 1.5, cy: p.y - 2, r: 2.2, class: 'glint' })]));
  }
  sync() {
    if (this.hand && !this.store.module(this.hand.mod)) this.clear();
    const gone = new Set(this.drawn.keys());
    for (const c of this.store.patch.cables) {
      const k = cableKey(c), a = this.spot(c.from, c.out, 'out'), b = this.spot(c.to, c.in, 'in'), colour = this.colour(c), d = JSON.stringify([a, b, colour]);
      gone.delete(k);
      let was = this.drawn.get(k);
      if (!was) { was = { g: svg('g') as SVGGElement, d: '' }; this.node.append(was.g); this.drawn.set(k, was); }
      if (was.d !== d) { was.d = d; this.fill(was.g, a, b, colour, 0.75 + ((+c.from.slice(1) * 7 + +c.to.slice(1) * 13) % 10) / 14); }
    }
    for (const k of gone) { this.drawn.get(k)!.g.remove(); this.drawn.delete(k); }
    const used = new Set(this.store.patch.cables.flatMap((c) => [`${c.from}.out.${c.out}`, `${c.to}.in.${c.in}`]));
    for (const j of this.rack.querySelectorAll<HTMLElement>('.jack')) j.classList.toggle('used', used.has(`${j.dataset.mod}.${j.dataset.side}.${j.dataset.jack}`));
  }
}

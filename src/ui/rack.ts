import { MODULE, MODULES } from '../engine/defs.ts';
import { defOf, HEIGHT, MAX_ROWS, nearest, UNIT, WIDTH } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import { paint } from './art.ts';
import { Cables } from './cables.ts';
import { button, covered, el, place, tip } from './dom.ts';
import { panel, type Panel } from './panel.ts';
import { CHEEK, FOOT, FULL, LID, RAIL, ROW, TOP } from './sizes.ts';

/** The cabinet, the modules in it, and the shelf they come from. */
export class RackView {
  readonly node = el('div', 'fit'); readonly shelf = el('div', 'shelf');
  readonly cables: Cables;
  private store: Store; private box = el('main', 'cabinet'); private bay = el('div', 'bay'); private ghost = el('div', 'ghost');
  private panels = new Map<string, Panel>(); private rows = 0; private zoom = 1;
  private more = button('Add a row', '', 'small'); private less = button('Remove empty row', '', 'small');
  say: (t: string) => void = () => {};

  constructor(store: Store) {
    this.store = store;
    this.cables = new Cables(store, this.box, (e) => this.toRack(e));
    this.ghost.hidden = true;
    const base = el('div', 'base'); base.append(this.more, this.less);
    this.box.append(this.bay, this.ghost, this.cables.node, base); this.node.append(this.box);
    this.box.style.width = `${FULL}px`;
    this.more.addEventListener('click', () => store.addRow()); this.less.addEventListener('click', () => store.dropRow());
    this.box.addEventListener('click', (e) => { const id = (e.target as Element).closest<HTMLElement>('[data-remove]')?.dataset.remove; if (id) this.takeOut(id); });
    this.box.addEventListener('pointerdown', (e) => {
      const n = (e.target as Element).closest<HTMLElement>('.mod');
      if (!n || e.button || (e.target as Element).closest('button, [role=slider]')) return;
      const r = n.getBoundingClientRect(); n.focus({ preventScroll: true });
      this.drag(e, store.module(n.dataset.id!)!.type, (e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom, n);
    });
    this.box.addEventListener('keydown', (e) => {
      const n = e.target as HTMLElement; if (!n.classList.contains('mod')) return;
      const m = store.module(n.dataset.id!)!, w = defOf(m).w;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.takeOut(m.id); return; }
      const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!go || !e.ctrlKey) return;
      e.preventDefault();
      if (go[1]) { const row = m.row + go[1]; if (row >= 0 && row < store.patch.rows) { const x = nearest(store.patch.modules, row, m.x, w); if (x !== null) store.move(m.id, row, x); } } else {
        // Step to the next place it fits, over the top of a neighbour if need be.
        for (let x = m.x + go[0]; x >= 0 && x + w <= WIDTH; x += go[0]) if (nearest(store.patch.modules, m.row, x, w, m.id) === x) { store.move(m.id, m.row, x); break; }
      }
    });
    this.stock();
    addEventListener('resize', () => this.fit()); this.fit();
  }

  private fit() {
    const room = document.documentElement.clientWidth - 24;
    this.zoom = Math.min(1.4, Math.max(0.62, room / FULL)); this.box.style.setProperty('zoom', String(this.zoom));
    this.node.style.minWidth = `${FULL * this.zoom}px`;
  }
  private toRack(e: { clientX: number; clientY: number }) { const r = this.box.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.zoom, y: (e.clientY - r.top) / this.zoom }; }
  private takeOut(id: string) { const name = defOf(this.store.module(id)!).name; tip(null); this.store.remove(id); this.say(`${name} is back on the shelf. Ctrl Z puts it back as it was`); }

  private stock() {
    this.shelf.append(el('h2', '', 'Shelf'));
    const list = el('div', 'stock'); this.shelf.append(list);
    for (const f of ['time', 'voice', 'shape', 'noise', 'drum', 'space'] as const) for (const d of MODULES.filter((m) => m.family === f)) {
      const b = el('button', 'item'); b.type = 'button'; paint(b, d); b.append(el('i'), el('span', '', d.name)); list.append(b);
      b.addEventListener('pointerenter', (e) => { if (!e.buttons) tip(b, d.blurb); }); b.addEventListener('pointerleave', () => tip(null));
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) tip(b, d.blurb); }); b.addEventListener('blur', () => tip(null));
      b.addEventListener('pointerdown', (e) => { if (!e.button) { e.preventDefault(); b.focus({ preventScroll: true }); this.drag(e, d.type, d.w * UNIT / 2, 40, null, () => this.addAnywhere(d.type)); } });
      b.addEventListener('click', (e) => { if (e.detail === 0) this.addAnywhere(d.type); }); // from the keyboard
    }
  }
  /** Into the first gap, looking at the rows on screen first. */
  private addAnywhere(type: string) {
    const top = this.box.getBoundingClientRect().top, rows = Array.from({ length: this.store.patch.rows }, (_, r) => r);
    const seen = (r: number) => { const y = top + (TOP + r * ROW + HEIGHT / 2) * this.zoom; return y > covered() + 10 && y < this.shelf.getBoundingClientRect().top - 20 ? 0 : 1; };
    for (const r of rows.sort((a, b) => seen(a) - seen(b) || a - b)) { const m = this.store.add(type, r, 0); if (m) { this.panels.get(m.id)!.node.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); this.say(`${defOf(m).name} added to row ${r + 1}`); return; } }
    this.say(this.store.patch.rows < MAX_ROWS ? 'No row has room for it. Add a row at the foot of the cabinet' : 'The cabinet is full');
  }

  /** Carries a module: an existing one, or a new one from the shelf. */
  private drag(down: PointerEvent, type: string, gx: number, gy: number, from: HTMLElement | null, click: () => void = () => {}) {
    const w = MODULE.get(type)!.w, id = from?.dataset.id, stop = new AbortController(), o = { signal: stop.signal };
    let moving = false, to: { row: number; x: number } | null = null, shelf = false, carry: HTMLElement | null = null;
    const end = () => { stop.abort(); this.ghost.hidden = true; carry?.remove(); from?.classList.remove('lifted'); this.shelf.classList.remove('open'); document.body.classList.remove('carrying'); };
    addEventListener('pointermove', (e) => {
      if (!moving) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
        moving = true; tip(null); document.body.classList.add('carrying');
        if (from) { carry = from.cloneNode(true) as HTMLElement; from.classList.add('lifted'); } else { carry = el('section', 'mod'); paint(carry, MODULE.get(type)!); carry.append(el('h2', '', MODULE.get(type)!.name)); carry.style.width = `${w * UNIT}px`; carry.style.height = `${HEIGHT}px`; }
        carry.classList.add('carry'); carry.style.setProperty('zoom', String(this.zoom)); document.body.append(carry);
      }
      place(carry!, e.clientX / this.zoom - gx, e.clientY / this.zoom - gy);
      const s = this.shelf.getBoundingClientRect(); shelf = e.clientY > s.top; this.shelf.classList.toggle('open', shelf && !!from);
      const p = this.toRack(e), row = Math.floor((p.y - gy + HEIGHT / 2 - TOP + RAIL) / ROW), inside = !shelf && row >= 0 && row < this.store.patch.rows && p.x > -40 && p.x < FULL + 40;
      const x = inside ? nearest(this.store.patch.modules, row, (p.x - gx - CHEEK) / UNIT, w, id) : null;
      to = x === null ? null : { row, x };
      this.ghost.hidden = !to;
      if (to) { place(this.ghost, CHEEK + to.x * UNIT, TOP + to.row * ROW); this.ghost.style.width = `${w * UNIT}px`; this.ghost.style.height = `${HEIGHT}px`; }
      if (e.clientY < covered() + 14) scrollBy(0, -14); else if (e.clientY > s.top - 40 && !shelf) scrollBy(0, 14);
    }, o);
    addEventListener('pointerup', () => {
      end();
      if (!moving) { click(); return; }
      if (from && shelf) this.takeOut(id!); else if (to && id) this.store.move(id, to.row, to.x); else if (to) this.store.add(type, to.row, to.x);
    }, o);
    addEventListener('pointercancel', end, o);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); end(); } }, { ...o, capture: true });
  }

  sync() {
    const p = this.store.patch;
    if (this.rows !== p.rows) {
      this.rows = p.rows; this.box.style.height = `${LID + p.rows * ROW + FOOT}px`;
      this.bay.querySelectorAll('.row').forEach((r) => r.remove());
      for (let r = 0; r < p.rows; r++) { const n = place(el('div', 'row'), CHEEK, LID + r * ROW); n.style.width = `${WIDTH * UNIT}px`; n.style.height = `${ROW}px`; this.bay.prepend(n); }
    }
    this.more.disabled = p.rows >= MAX_ROWS; this.less.disabled = p.rows <= 1 || p.modules.some((m) => m.row === p.rows - 1);
    const live = new Map(p.modules.map((m) => [m.id, m]));
    for (const [id, v] of this.panels) if (live.get(id)?.type !== v.type) { v.node.remove(); this.panels.delete(id); }
    for (const m of p.modules) {
      let v = this.panels.get(m.id);
      if (!v) { v = panel(this.store, m); this.panels.set(m.id, v); this.bay.append(v.node); }
      place(v.node, CHEEK + m.x * UNIT, TOP + m.row * ROW);
    }
    this.cables.sync(); this.marks();
  }
  /** Which modules record, and which controls have moves. */
  marks() { this.panels.forEach((p) => p.marks()); }
  reveal(id: string, param: string) { const c = this.panels.get(id)?.node.querySelector<HTMLElement>(`[data-param="${param}"]`); c?.scrollIntoView({ block: 'center', behavior: 'smooth' }); (c?.querySelector<HTMLElement>('.dial') ?? c)?.focus({ preventScroll: true }); }
  lights(r: Record<string, number[]>) { for (const id in r) this.panels.get(id)?.show(r[id]); }
  tick() { this.panels.forEach((p) => p.tick()); }
}

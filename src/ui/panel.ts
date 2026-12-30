import { STEPS, type JackDef } from '../engine/defs.ts';
import { defOf, HEIGHT, moveKey, UNIT, type Module } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import { drawing, paint } from './art.ts';
import { control, vu } from './controls.ts';
import { button, el, place, tip } from './dom.ts';

export interface Panel { node: HTMLElement; type: string; show: (r: number[]) => void; tick: () => void; marks: () => void }

/** A line that sounds like acid: a minor scale, mostly the root, with jumps of an octave. */
export function acidLine(store: Store, id: string) {
  const pick = <T>(x: T[]) => x[Math.floor(Math.random() * x.length)], odds = (p: number) => Math.random() < p ? 1 : 0;
  const few = [0, pick([1, 3]), pick([5, 7]), pick([7, 8, 10])];
  for (let s = 0; s < STEPS; s++) {
    store.put(id, `n${s}`, (odds(0.5) ? 0 : pick(few)) + pick([0, 0, 0, 12, 12, 24].slice(0, odds(0.15) ? 6 : 5)));
    store.put(id, `g${s}`, s === 0 ? 1 : odds(0.76)); store.put(id, `a${s}`, odds(0.28)); store.put(id, `s${s}`, odds(0.26));
  }
  store.done();
}
const wipe = (rows: string) => (store: Store, id: string) => { for (const r of rows) for (let s = 0; s < STEPS; s++) store.put(id, `${r}${s}`, 0); store.done(); };
const ACTIONS: Record<string, [string, number, number, (s: Store, id: string) => void][]> = {
  seq: [['New line', 312, 276, acidLine], ['Clear', 384, 276, wipe('gas')]],
  trig: [['Clear', 224, 290, wipe('abcd')]],
};

export function panel(store: Store, m: Module): Panel {
  const d = defOf(m), node = el('section', 'mod'), meters: ReturnType<typeof vu>[] = [];
  node.dataset.id = m.id; node.dataset.type = m.type; node.tabIndex = 0; node.setAttribute('aria-label', d.name);
  node.style.width = `${d.w * UNIT}px`; node.style.height = `${HEIGHT}px`;
  node.style.setProperty('--worn', `${-(+m.id.slice(1) * 173) % 1200}px`);
  paint(node, d); node.append(drawing(d));
  node.append(el('h2', d.name.length * 10 >= d.w * UNIT ? 'tight' : '', d.name));
  for (const s of d.w > 14 ? ['a', 'b', 'c', 'd'] : ['a', 'd']) node.append(el('i', `screw ${s}`));
  const cross = el('button', 'cross', '×'); cross.type = 'button'; cross.setAttribute('aria-label', `Take out ${d.name}`); cross.dataset.remove = m.id; node.append(cross);
  if (d.params.length && m.type !== 'out') { const list = el('button', 'cross list', '≡'); list.type = 'button'; list.setAttribute('aria-label', `Presets for ${d.name}`); list.dataset.presets = m.id; node.append(list); }

  const arm = el('button', 'arm'); arm.type = 'button'; arm.append(el('i'));
  if (d.params.length) {
    node.append(place(arm, d.w * UNIT / 2, HEIGHT - 11));
    arm.addEventListener('pointerdown', (e) => e.stopPropagation());
    arm.addEventListener('click', (e) => { if (e.shiftKey) store.armAll(false, m.id); else store.arm(m.id, store.safe.has(m.id)); });
    arm.addEventListener('pointerenter', () => tip(arm, `${store.safe.has(m.id) ? 'Does not record moves' : 'Records moves'}. Shift-click for only this one`)); arm.addEventListener('pointerleave', () => tip(null));
  }
  const bits: HTMLElement[] = [];
  for (const t of d.texts) node.append(place(el('span', `print ${t.small ? 'fine' : ''}`, t.text), t.x, t.y));
  for (const l of d.lights) { const i = place(el('i', 'lamp'), l.x, l.y); node.append(i); bits.push(i); }
  for (const p of d.params) node.append(place(control(store, m.id, p), p.x, p.y));
  const jack = (j: JackDef, side: 'in' | 'out') => {
    const b = place(el('button', `jack ${side} ${j.kind}`), j.x, j.y) as HTMLButtonElement; b.type = 'button';
    b.dataset.mod = m.id; b.dataset.jack = j.id; b.dataset.side = side; b.dataset.name = j.name;
    b.setAttribute('aria-label', `${j.name}, ${side === 'in' ? 'input' : 'output'} of ${d.name}`);
    b.append(el('i', 'hole')); if (j.label) b.append(el('span', 'lab', j.label));
    node.append(b);
  };
  d.ins.forEach((j) => jack(j, 'in')); d.outs.forEach((j) => jack(j, 'out'));
  for (const [text, x, y, f] of ACTIONS[m.type] ?? []) {
    const b = place(button(text, '', 'act'), x, y); b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.addEventListener('click', () => f(store, m.id)); node.append(b);
  }
  if (m.type === 'out') for (const [n, x] of [['L', 45], ['R', 120]] as const) { const v = vu(n); meters.push(v); node.append(place(v.node, x, 84)); }

  // The step lamps run along the top; the pads under the lit one light up with it.
  const steps = m.type === 'seq' || m.type === 'trig' ? Array.from({ length: STEPS }, (_, s) => Array.from(node.querySelectorAll<HTMLElement>('[data-param]')).filter((c) => new RegExp(`^[a-gns]${s}$`).test(c.dataset.param!))) : null;
  const controls = Array.from(node.querySelectorAll<HTMLElement>('[data-param]'), (c) => [moveKey(m.id, c.dataset.param!), c] as const);
  let at = -1;
  return {
    node, type: m.type,
    show: (r) => {
      if (meters.length) { meters[0].feed(r[1]); meters[1].feed(r[2]); return; }
      if (steps) {
        if (r[0] === at) return;
        if (at >= 0) { bits[at].style.opacity = '0'; steps[at].forEach((c) => c.classList.remove('now')); }
        at = r[0]; if (at >= 0) { bits[at].style.opacity = '1'; steps[at].forEach((c) => c.classList.add('now')); }
        return;
      }
      bits.forEach((b, i) => { b.style.opacity = r[i + 1].toFixed(2); });
    },
    tick: () => meters.forEach((v) => v.tick()),
    marks: () => {
      const on = !store.safe.has(m.id); arm.classList.toggle('on', on); arm.setAttribute('aria-pressed', String(on)); arm.setAttribute('aria-label', `Record moves of ${d.name}`);
      for (const [k, c] of controls) { c.classList.toggle('moves-on', k in store.patch.moves); c.classList.toggle('writing', store.writing.has(k)); }
    },
  };
}

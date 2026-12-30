import type { ParamDef } from '../engine/defs.ts';
import type { Store } from '../patch/store.ts';
import { clamp01, el, tip } from './dom.ts';

/** The rendered knobs: strips of a few frames that cover the turning of one flute. See scripts/knobs.py. */
const STRIPS = import.meta.glob<string>('../art/knobs/*.webp', { eager: true, query: '?url', import: 'default' });
const FLUTES: Record<string, number> = { big: 20, knob: 16, small: 12 }, FRAMES = 8;

/** Drag, wheel, arrow keys, and double-click to reset: the same for every knob and slider. */
function turning(store: Store, id: string, d: ParamDef, body: HTMLElement, travel: number, draw: (n: number) => void) {
  const toN = (v: number) => d.log ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min);
  const toV = (n: number) => d.log ? d.min * Math.pow(d.max / d.min, clamp01(n)) : d.min + clamp01(n) * (d.max - d.min);
  const get = () => store.get(id, d.id), say = () => tip(body, `${d.name}: ${d.format(get())}`);
  body.tabIndex = 0;
  for (const [k, v] of [['role', 'slider'], ['aria-label', d.name], ['aria-valuemin', d.min], ['aria-valuemax', d.max]] as const) body.setAttribute(k, String(v));
  store.watch(id, d.id, (v) => { draw(toN(v)); body.setAttribute('aria-valuenow', String(+v.toFixed(3))); body.setAttribute('aria-valuetext', d.format(v)); });
  let n = 0, y = 0, held = false, later: ReturnType<typeof setTimeout> | undefined;
  body.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation(); body.setPointerCapture(e.pointerId); body.focus({ preventScroll: true });
    n = toN(get()); y = e.clientY; held = true; body.classList.add('held'); say();
  });
  body.addEventListener('pointermove', (e) => {
    if (!held) return;
    n = Math.min(1.05, Math.max(-0.05, n + (y - e.clientY) / travel * (e.shiftKey ? 0.15 : 1))); y = e.clientY;
    store.set(id, d.id, toV(n)); say();
  });
  body.addEventListener('lostpointercapture', () => { held = false; body.classList.remove('held'); store.commit(); if (!body.matches(':hover')) tip(null); });
  body.addEventListener('dblclick', () => { store.set(id, d.id, d.def); store.commit(); say(); });
  body.addEventListener('pointerenter', (e) => { if (!e.buttons) say(); });
  body.addEventListener('pointerleave', () => { if (!held) tip(null); });
  body.addEventListener('focus', () => { if (body.matches(':focus-visible')) say(); });
  body.addEventListener('blur', () => tip(null));
  const nudge = (dir: number, fine: boolean) => {
    store.set(id, d.id, d.whole ? get() + dir : toV(toN(get()) + dir * (fine ? 0.005 : 0.03))); say();
    clearTimeout(later); later = setTimeout(() => store.commit(), 500);
  };
  let wheel = 0;
  body.addEventListener('wheel', (e) => {
    // Only a knob that is in use takes the wheel, or scrolling past would turn whatever is under the pointer.
    if (document.activeElement !== body) return;
    e.preventDefault(); wheel += e.deltaY || e.deltaX;
    if (Math.abs(wheel) >= (d.whole ? 60 : 20)) { nudge(wheel > 0 ? -1 : 1, e.shiftKey); wheel = 0; }
  }, { passive: false });
  body.addEventListener('keydown', (e) => {
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (dir) { nudge(dir, e.shiftKey); e.preventDefault(); }
  });
}

function knob(store: Store, id: string, d: ParamDef): HTMLElement {
  const w = el('div', `ctl knob ${d.look}`), dial = el('div', 'dial'), cap = el('div', 'cap'), mark = el('div', 'mark'), one = 360 / FLUTES[d.look], colour = d.colour ?? 'black';
  cap.style.backgroundImage = `url(${STRIPS[`../art/knobs/${d.look}-${colour}.webp`]})`;
  if (colour === 'cream') w.classList.add('pale');
  dial.append(el('div', 'ring'), cap, mark);
  w.append(dial, el('span', 'lab', d.label));
  let was = -1;
  turning(store, id, d, dial, d.whole ? 110 : 190, (n) => {
    const turn = -140 + 280 * n; mark.style.rotate = `${turn}deg`;
    // The body only shows how far its flutes have moved, so the light on it never turns. The line runs along a ridge.
    const frame = Math.round((((turn + one / 2) % one + one) % one) / one * FRAMES) % FRAMES;
    if (frame !== was) { was = frame; cap.style.backgroundPosition = `${frame / (FRAMES - 1) * 100}% 0`; }
  });
  return w;
}
function slider(store: Store, id: string, d: ParamDef): HTMLElement {
  const w = el('div', 'ctl slider'), cap = el('div', 'fcap');
  w.append(el('div', 'slot'), cap);
  turning(store, id, d, w, 110, (n) => { cap.style.bottom = `${n * 64}px`; });
  return w;
}

/** Draw across a row of pads to set them all the same. */
let painting: { row: string; id: string; v: number } | null = null;
addEventListener('pointerup', () => { painting = null; });
function pad(store: Store, id: string, d: ParamDef): HTMLElement {
  const b = el('button', `ctl pad ${d.colour}`), row = d.id[0], step = parseInt(d.id.slice(1), 10); b.type = 'button';
  if (step % 4 === 0) b.classList.add('beat');
  b.setAttribute('aria-label', d.name);
  store.watch(id, d.id, (v) => { b.classList.toggle('on', v > 0.5); b.setAttribute('aria-pressed', String(v > 0.5)); });
  const put = (v: number) => store.set(id, d.id, v);
  b.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.stopPropagation(); if (b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId);
    painting = { row, id, v: store.get(id, d.id) > 0.5 ? 0 : 1 }; put(painting.v);
    addEventListener('pointerup', () => store.commit(), { once: true });
  });
  b.addEventListener('pointerenter', () => { if (painting?.row === row && painting.id === id) put(painting.v); });
  b.addEventListener('click', (e) => { if (e.detail === 0) { put(store.get(id, d.id) > 0.5 ? 0 : 1); store.commit(); } }); // from the keyboard
  return b;
}
/** A lever that clicks through a few named positions. */
function lever(store: Store, id: string, d: ParamDef): HTMLElement {
  const b = el('button', 'ctl switch'), bat = el('i', 'bat'), read = el('span', 'read'), n = d.opts!.length; b.type = 'button';
  b.append(el('span', 'nut'), bat, read);
  store.watch(id, d.id, (v) => { bat.style.setProperty('--at', String(v / (n - 1) * 2 - 1)); read.textContent = d.opts![Math.round(v)]; b.setAttribute('aria-label', `${d.name}: ${d.opts![Math.round(v)]}`); });
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', (e) => { store.set(id, d.id, (store.get(id, d.id) + (e.shiftKey ? n - 1 : 1)) % n); store.commit(); });
  return b;
}

export function control(store: Store, id: string, d: ParamDef): HTMLElement {
  const c = d.look === 'pad' ? pad(store, id, d) : d.look === 'slider' ? slider(store, id, d) : d.look === 'switch' ? lever(store, id, d) : knob(store, id, d);
  c.dataset.param = d.id;
  return c;
}

/** Needle meter: feed it peaks, and call tick once a frame. */
export function vu(name: string): { node: HTMLElement; feed: (peak: number) => void; tick: () => void } {
  const node = el('div', 'vu');
  node.setAttribute('role', 'img'); node.setAttribute('aria-label', `${name} level`);
  const rad = (deg: number) => deg * Math.PI / 180;
  node.innerHTML = `<svg viewBox="0 0 100 56" aria-hidden="true"><path d="M12 36 A54 54 0 0 1 70 22.5"/><path class="hot" d="M70 22.5 A54 54 0 0 1 88 36"/>${[-44, -20, -2, 8, 22, 44].map((d) => { const a = rad(d); return `<line x1="${50 + 55 * Math.sin(a)}" y1="${74 - 55 * Math.cos(a)}" x2="${50 + 62 * Math.sin(a)}" y2="${74 - 62 * Math.cos(a)}"/>`; }).join('')}<text x="50" y="50">${name}</text><line class="needle" x1="50" y1="74" x2="50" y2="17"/></svg>`;
  const needle = node.querySelector('.needle')!;
  let level = 0, shown = 0, was = '';
  return {
    node,
    feed: (p) => { level = Math.max(level, p); },
    tick: () => {
      shown += (level - shown) * (level > shown ? 0.3 : 0.1); level *= 0.88;
      const deg = -46 + 92 * clamp01(Math.pow(10, (20 * Math.log10(shown + 1e-5) + 3) / 40) / 1.19), turn = deg.toFixed(1);
      if (turn !== was) { was = turn; needle.setAttribute('transform', `rotate(${turn} 50 74)`); }
    },
  };
}

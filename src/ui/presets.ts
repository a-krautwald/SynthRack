import { FACTORY, forget, keep, mine } from '../patch/presets.ts';
import { defOf } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import { button, el, tip } from './dom.ts';
import { entry } from './library.ts';

/** The list of settings for one module, opened from the corner of its panel. */
export class Presets {
  private box = el('div', 'menu presets'); private store: Store; private say: (t: string) => void;
  constructor(store: Store, say: (t: string) => void) {
    this.store = store; this.say = say; this.box.popover = 'auto'; document.body.append(this.box);
    document.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-presets]'); if (b) this.open(b.dataset.presets!, b); });
  }
  private open(id: string, at: HTMLElement) {
    tip(null); this.fill(id); this.box.showPopover();
    const r = at.getBoundingClientRect(), h = this.box.offsetHeight, w = this.box.offsetWidth;
    this.box.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`; this.box.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, r.bottom + 4))}px`;
  }
  private fill(id: string) {
    const m = this.store.module(id)!, d = defOf(m), own = mine(m.type);
    const use = (name: string, p: Record<string, number>) => () => { this.box.hidePopover(); this.store.apply(id, p); this.say(`${d.name} is set to ${name}. Ctrl Z brings back what you had`); };
    this.box.replaceChildren(el('h3', '', `${d.name} presets`), entry('As new', '', use('how it was new', {})));
    for (const [n, p] of FACTORY[m.type] ?? []) this.box.append(entry(n, '', use(n, p)));
    if (own.length) this.box.append(el('h3', '', 'Your own'));
    for (const [n, p] of own) this.box.append(entry(n, '', use(n, p), () => { forget(m.type, n); this.fill(id); }));
    const f = el('form', 'acts'), name = el('input', 'text'), go = button('Save', '', 'small'); go.type = 'submit';
    name.type = 'text'; name.maxLength = 60; name.placeholder = 'Name for these settings'; name.setAttribute('aria-label', 'Name for these settings'); f.append(name, go);
    f.addEventListener('submit', (e) => {
      e.preventDefault(); const n = name.value.trim(); if (!n) { name.focus(); return; }
      try { keep(m.type, n, this.store.values(id)); this.fill(id); this.say(`${n} is saved, for every ${d.name.toLowerCase()} in this browser`); } catch { this.say('The browser has no room for more presets'); }
    });
    this.box.append(f);
  }
}

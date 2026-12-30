import { parsePatch } from '../patch/patch.ts';
import { fetchPatch, forgetPatch, has, isKept, keepPatch, names, toFile } from '../patch/library.ts';
import { STARTERS } from '../patch/starters.ts';
import type { Store } from '../patch/store.ts';
import { button, el } from './dom.ts';

const two = (n: number) => String(n).padStart(2, '0');
/** A name that every system accepts, with the date after it: Acid_301226. */
export function fileName(name: string, time = false): string {
  const d = new Date(), safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '') || 'SynthRack';
  return `${safe}_${two(d.getDate())}${two(d.getMonth() + 1)}${two(d.getFullYear() % 100)}${time ? `_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}` : ''}`;
}
export function download(b: Blob, name: string) {
  const a = el('a'), url = URL.createObjectURL(b); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** One line in a list, with a cross that asks once more before it deletes. */
export function entry(name: string, about: string, open: () => void, drop?: () => void): HTMLElement {
  const row = el('div', 'entry'), b = el('button', 'pick'); b.type = 'button'; b.append(el('b', '', name)); if (about) b.append(el('span', '', about));
  b.addEventListener('click', open); row.append(b);
  if (drop) {
    const x = el('button', 'drop', '×'); x.type = 'button'; x.setAttribute('aria-label', `Delete ${name}`);
    const calm = () => { x.textContent = '×'; x.classList.remove('sure'); };
    x.addEventListener('click', () => { if (x.classList.contains('sure')) drop(); else { x.textContent = 'Delete?'; x.classList.add('sure'); } });
    x.addEventListener('blur', calm); row.append(x);
  }
  return row;
}

/** Opening and saving whole patches. */
export class Library {
  readonly pick = button('', '', 'proj'); readonly save = button('Save', 'Ctrl S');
  private menu = el('div', 'menu'); private title = this.pick.firstElementChild!; private file = el('input');
  private dlg = el('dialog'); private name = el('input'); private note = el('p', 'fine'); private keepIt = button('Save in this browser', '', 'go');
  private store: Store; private say: (t: string) => void;
  constructor(store: Store, say: (t: string) => void) {
    this.store = store; this.say = say;
    this.pick.append(el('i', 'caret')); this.menu.popover = 'auto'; this.menu.id = 'patches'; this.pick.setAttribute('popovertarget', 'patches');
    this.menu.addEventListener('beforetoggle', (e) => { if ((e as ToggleEvent).newState !== 'open') return; this.list(); const r = this.pick.getBoundingClientRect(); this.menu.style.top = `${r.bottom + 4}px`; this.menu.style.left = `${Math.max(8, r.right - 400)}px`; });
    this.file.type = 'file'; this.file.accept = '.synthrack,.json'; this.file.hidden = true;
    this.file.addEventListener('change', () => { const f = this.file.files?.[0]; this.file.value = ''; if (f) void this.read(f); });
    this.build();
    document.body.append(this.menu, this.file, this.dlg);
    this.save.addEventListener('click', () => this.quick());
    // A file dropped anywhere opens, and never replaces the page.
    addEventListener('dragover', (e) => e.preventDefault());
    addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void this.read(f); });
  }

  private list() {
    const s = this.store, shut = () => this.menu.hidePopover(), saved = names();
    this.menu.replaceChildren(el('h3', '', 'Start from'));
    for (const t of STARTERS) this.menu.append(entry(t.name, t.about, () => { shut(); s.load(t.make()); this.say(`${t.name} is loaded. Ctrl Z brings back what you had`); }));
    this.menu.append(el('h3', '', 'Saved in this browser'));
    if (!saved.length) this.menu.append(el('p', 'fine', 'Nothing yet. Press Save to keep a patch here'));
    for (const n of saved) this.menu.append(entry(n, '', () => {
      shut();
      try { s.load(fetchPatch(n), n); this.say(`${n} is loaded. Ctrl Z brings back what you had`); } catch { this.say(`${n} is damaged and would not open`); }
    }, () => { forgetPatch(n); if (s.origin === n) s.origin = null; this.list(); this.show(); this.say(`${n} is deleted from this browser`); }));
    const acts = el('div', 'acts'), open = button('Open a file', 'Ctrl O', 'small'), as = button('Save as', '', 'small');
    open.addEventListener('click', () => { shut(); this.browse(); }); as.addEventListener('click', () => { shut(); this.ask(); });
    acts.append(open, as); this.menu.append(acts);
  }
  private build() {
    const box = el('form', 'dlg narrow'), acts = el('div', 'acts'), cancel = button('Cancel', 'Esc'), down = button('Download as a file'), l = el('label', 'line');
    this.name.type = 'text'; this.name.maxLength = 80; this.name.className = 'text'; l.append(el('span', '', 'Name'), this.name); this.keepIt.type = 'submit';
    acts.append(cancel, down, this.keepIt); box.append(el('h2', '', 'Save this patch'), l, this.note, acts); this.dlg.append(box);
    cancel.addEventListener('click', () => this.dlg.close());
    this.name.addEventListener('input', () => this.check());
    const named = () => { const n = this.name.value.trim(); if (!n) { this.name.focus(); return false; } this.dlg.close(); this.store.rename(n); return true; };
    box.addEventListener('submit', (e) => { e.preventDefault(); if (named()) this.keep(); });
    down.addEventListener('click', () => { if (!named()) return; const f = `${fileName(this.store.patch.name)}.synthrack`; download(new Blob([toFile(this.store.patch)], { type: 'application/json' }), f); this.say(`${f} is in your downloads`); });
  }
  private check() {
    const there = has(this.name.value.trim());
    this.keepIt.firstElementChild!.textContent = there ? 'Replace' : 'Save in this browser';
    this.note.textContent = there ? 'There is already a patch with this name in this browser. Saving replaces it.' : 'In this browser it is in the list at the top right. A file you can back up, or open on another computer.';
  }
  ask() {
    const n = this.store.patch.name, starter = STARTERS.some((s) => s.name === n);
    this.name.value = starter ? n === 'Empty rack' ? 'New patch' : `My ${n.toLowerCase()}` : n; this.check(); this.dlg.showModal(); this.name.select();
  }
  /** Straight to where it was saved before, or ask where. */
  quick() { if (this.store.origin && this.store.origin === this.store.patch.name && has(this.store.origin)) this.keep(); else this.ask(); }
  private keep() {
    const n = this.store.patch.name;
    try { keepPatch(this.store.patch); this.store.origin = n; this.say(`${n} is saved in this browser`); } catch { this.say('The browser has no room for it. Download it as a file instead'); }
    this.show();
  }
  browse() { this.file.click(); }
  private async read(f: File) {
    try {
      if (f.size > 5e6) throw new Error('This file is too big to be a patch.');
      let raw: unknown; try { raw = JSON.parse(await f.text()); } catch { throw new Error('This is not a SynthRack patch.'); }
      this.store.load(parsePatch(raw)); this.say(`${this.store.patch.name} is loaded from ${f.name}. Ctrl Z brings back what you had`);
    } catch (e) { this.say(e instanceof Error ? e.message : 'The file would not open.'); }
  }
  /** The name, and a dot while there is something that is not saved. */
  show() {
    const p = this.store.patch, open = this.store.origin === p.name && !isKept(p);
    this.title.textContent = p.name; this.pick.classList.toggle('open', open); this.pick.title = open ? 'Changed since it was saved' : '';
  }
}

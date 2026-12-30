import { defOf, nth, titleOf, type Module } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import type { ToEngine } from '../engine/worklet.ts';
import { MODULE } from '../engine/defs.ts';
import { guessStyle, Held, keyOf, MidiMap, readMessage, sourceName, STYLES, type Source, type Style, type Surface } from '../midi/midi.ts';
import { button, el } from './dom.ts';

export interface Action { node: HTMLElement; name: string; run: () => void }
const KEEP = 'synthrack.midi';

/** Connects controllers and keyboards, and runs the mapping mode: click a control, then move something. */
export class Midi {
  readonly toggle = button('MIDI', 'B', 'small midi');
  private node = el('section', 'mapping'); private layer = el('div', 'maplayer'); private fixed = el('div', 'maplayer still');
  private who = el('p', 'fine'); private rows = el('div', 'maprows'); private pick = el('input'); private wipe = button('Clear all', '', 'small');
  private access: MIDIAccess | null = null; private asked = false; private active = false; private picked: string | null = null;
  private raws: number[] = []; private heard: Source | null = null; private heardAt = 0; private flash = 0;
  private map: MidiMap; private tiles = new Map<string, HTMLButtonElement>();
  private held = new Held(); private bend = 0; private wheel = 0; private last = { note: 0, vel: 0 };
  private store: Store; private send: (m: ToEngine) => void; private actions: Record<string, Action>; private say: (t: string) => void;

  constructor(store: Store, send: (m: ToEngine) => void, actions: Record<string, Action>, say: (t: string) => void) {
    this.store = store; this.send = send; this.actions = actions; this.say = say;
    const at = (t: string): [string, string] | null => { const m = this.module(t); return m ? [m.id, t.split('.')[1]] : null; }, on = (t: string, f: (id: string, param: string) => void) => { const a = at(t); if (a) f(...a); };
    const desk: Surface = {
      find: (t) => { const a = at(t); return a ? defOf(store.module(a[0])!).params.find((p) => p.id === a[1]) : undefined; },
      get: (t) => { const a = at(t); return a ? store.get(...a) : 0; },
      set: (t, v, held) => on(t, (id, p) => { store.set(id, p, v); if (!held) store.done(); }),
      brush: (t, v) => on(t, (id, p) => store.brush(id, p, v)),
      touch: (t, down) => on(t, (id, p) => { store.touch(id, p, down); if (!down) store.done(); }),
      act: (n) => actions[n]?.run(),
    };
    this.map = new MidiMap(desk);
    const lamp = el('i', 'mlamp'), head = el('div', 'maphead'), done = button('Done', 'Esc', 'small'), tick = el('label', 'tick');
    this.toggle.prepend(lamp); this.toggle.setAttribute('aria-pressed', 'false');
    this.pick.type = 'checkbox'; this.pick.checked = true; tick.append(this.pick, 'Pick up: wait until a knob reaches the control');
    head.append(el('h2', '', 'MIDI mapping'), this.wipe, done); this.node.append(head, this.who, tick, this.rows);
    this.node.hidden = this.layer.hidden = this.fixed.hidden = true; this.node.setAttribute('aria-label', 'MIDI mapping'); document.body.append(this.layer, this.fixed, this.node);
    this.toggle.addEventListener('click', () => void this.setActive(!this.active)); done.addEventListener('click', () => void this.setActive(false));
    this.pick.addEventListener('change', () => { this.map.pickup = this.pick.checked; this.pick.blur(); this.save(); });
    this.wipe.addEventListener('click', () => { this.map.list.clear(); this.save(); this.paint(); this.say('All MIDI mappings are cleared'); });
    addEventListener('resize', () => requestAnimationFrame(() => this.lay()));
    addEventListener('keydown', (e) => {
      if (!this.active || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') void this.setActive(false);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.picked) { this.map.remove(this.picked); this.save(); this.paint(); this.say(`${this.label(this.picked)} is no longer mapped`); } else return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    void this.wake();
  }
  /** Come back connected if MIDI was in use last time. */
  private async wake() {
    try {
      const o = JSON.parse(localStorage.getItem(KEEP) ?? 'null') as { enabled?: boolean } | null; if (!o) return;
      this.map.load(o); this.pick.checked = this.map.pickup;
      if (o.enabled && (await navigator.permissions.query({ name: 'midi' as PermissionName })).state === 'granted') await this.connect(true);
    } catch { /* first visit, or no storage */ }
  }
  private save() { try { localStorage.setItem(KEEP, JSON.stringify({ enabled: !!this.access, ...this.map.toJSON() })); } catch { /* no room */ } }

  // ---- What a mapping points at
  private module(t: string): Module | undefined { const [, type, n] = /^(\w+)#(\d+)\./.exec(t) ?? []; return this.store.patch.modules.find((m) => m.type === type && nth(this.store.patch, m) === +n); }
  private label(t: string): string {
    if (t.startsWith('do:')) return this.actions[t.slice(3)]?.name ?? t;
    const [type, n, param] = t.split(/[#.]/), d = MODULE.get(type)!, m = this.module(t);
    return `${m ? titleOf(this.store.patch, m) : `${d.name} ${n}`}: ${d.params.find((p) => p.id === param)!.name}`;
  }

  // ---- Mapping mode: a transparent button over every control
  private lay() {
    if (!this.active) return;
    this.tiles.clear(); this.layer.replaceChildren(); this.fixed.replaceChildren();
    const add = (target: string, over: Element, still: boolean) => {
      const r = over.getBoundingClientRect(); if (!r.width) return;
      const b = el('button', 'maptile'), g = still ? 0 : 1; b.type = 'button';
      Object.assign(b.style, { left: `${r.left + scrollX * g - 2}px`, top: `${r.top + scrollY * g - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px`, borderRadius: over.classList.contains('dial') ? '50%' : '3px' });
      b.addEventListener('click', () => this.choose(target)); this.tiles.set(target, b); (still ? this.fixed : this.layer).append(b);
    };
    for (const m of this.store.patch.modules) for (const c of document.querySelectorAll(`.bay .mod[data-id="${m.id}"] [data-param]`)) add(`${m.type}#${nth(this.store.patch, m)}.${(c as HTMLElement).dataset.param}`, c.querySelector('.dial') ?? c, false);
    for (const [k, a] of Object.entries(this.actions)) add(`do:${k}`, a.node, true);
    this.paint();
  }
  private paint() {
    for (const [t, b] of this.tiles) {
      const m = this.map.forTarget(t); b.classList.toggle('has', !!m); b.classList.toggle('sel', t === this.picked);
      b.textContent = t === this.picked && !m ? '?' : m ? (m.source.type === 'cc' ? String(m.source.number) : m.source.type === 'note' ? `N${m.source.number}` : 'PB') : '';
      b.title = `${this.label(t)}${m ? `, mapped to ${sourceName(m.source)}` : ''}`; b.setAttribute('aria-label', b.title);
    }
    this.rows.replaceChildren(...[...this.map.list.values()].map((m) => {
      const r = el('div', 'maprow'), x = button('Clear', '', 'small'), kind = el('select', 'text'), name = el('button', 'name', this.label(m.target)); name.type = 'button'; name.addEventListener('click', () => this.choose(m.target));
      for (const [v, t] of STYLES) kind.add(new Option(t, v)); kind.value = m.style; kind.disabled = m.source.type !== 'cc'; kind.setAttribute('aria-label', `Type of control for ${this.label(m.target)}`);
      kind.addEventListener('change', () => { m.style = kind.value as Style; this.save(); kind.blur(); });
      x.setAttribute('aria-label', `Clear ${this.label(m.target)}`); x.addEventListener('click', () => { this.map.remove(m.target); this.save(); this.paint(); });
      r.classList.toggle('sel', m.target === this.picked); r.append(name, el('span', '', sourceName(m.source)), kind, x); r.title = m.source.device; return r;
    }));
    this.wipe.disabled = !this.map.list.size;
  }
  private choose(t: string) { this.picked = t; this.raws = []; this.heard = null; this.paint(); (document.activeElement as HTMLElement | null)?.blur(); this.say(`${this.label(t)}: now turn a knob, move a fader or press a pad on your controller`); }
  private devices(): number {
    const names = this.access ? [...this.access.inputs.values()].filter((i) => i.state === 'connected').map((i) => i.name ?? 'Controller') : [];
    this.who.textContent = names.length ? `Connected: ${names.join(', ')}` : 'No controller found. Plug one in and it appears here by itself.'; return names.length;
  }

  // ---- Messages
  private input(name: string, data: ArrayLike<number>) {
    const msg = readMessage(name, data); if (!msg) return;
    this.toggle.classList.add('hears'); clearTimeout(this.flash); this.flash = window.setTimeout(() => this.toggle.classList.remove('hears'), 90);
    if (this.active && this.picked) { this.learn(msg); return; }
    const m = this.map.list.get(keyOf(msg.source));
    if (!m) { this.play(msg); return; }
    const wait = this.map.handle(msg);
    if (wait) this.say(`${this.label(wait)}: keep turning until the knob reaches the control`);
    const t = this.active && this.tiles.get(m.target); if (t) { t.classList.add('hit'); setTimeout(() => t.classList.remove('hit'), 150); }
  }
  private learn(msg: NonNullable<ReturnType<typeof readMessage>>) {
    const to = this.picked!, now = performance.now(), mine = this.heard && keyOf(this.heard) === keyOf(msg.source);
    if (!mine && ((this.heard && now - this.heardAt < 700) || (msg.source.type === 'note' && !msg.press))) return; // a jittery neighbour, or a pad being let go
    if (!mine) { this.heard = msg.source; this.raws = []; }
    this.heardAt = now; if (this.raws.length < 24) this.raws.push(msg.raw);
    const style = msg.source.type === 'cc' ? guessStyle(this.raws) : 'absolute', old = this.map.forTarget(to);
    if (old && keyOf(old.source) === keyOf(msg.source) && old.style === style) return;
    const lost = this.map.list.get(keyOf(msg.source)); this.map.assign(msg.source, to, style); this.save(); this.paint();
    this.say(`${this.label(to)} is now on ${sourceName(msg.source)}.${lost && lost.target !== to ? ` It was on ${this.label(lost.target)} before.` : ''} Click the next control, or press Esc when done`);
  }
  /** Whatever is not mapped goes to the MIDI notes module. */
  private play(msg: NonNullable<ReturnType<typeof readMessage>>) {
    const s = msg.source;
    if (s.type === 'note') { if (!this.held.key(s.number, msg.press ? msg.value : 0)) return; } else if (s.type === 'bend') this.bend = Math.abs(msg.value - 0.5) < 0.001 ? 0 : msg.value * 2 - 1; else if (s.number === 1) this.wheel = msg.value; else return;
    const k = this.held.top; if (k) this.last = { note: (k.n - 60) / 12, vel: k.vel };
    this.send({ t: 'keys', ...this.last, on: !!k, bend: this.bend, mod: this.wheel });
  }

  async connect(quiet = false): Promise<boolean> {
    if (this.access) return true; this.asked = true;
    if (!('requestMIDIAccess' in navigator)) { if (!quiet) this.say('This browser has no MIDI. Use desktop Chrome or Edge'); return false; }
    try { this.access = await navigator.requestMIDIAccess({ sysex: false }); } catch { if (!quiet) this.say('Chrome was not allowed to use MIDI. Click the icon to the left of the address, allow MIDI devices, and try again'); return false; }
    const hook = () => { for (const i of this.access!.inputs.values()) i.onmidimessage = (e) => { if (e.data) this.input(i.name ?? 'Controller', e.data); }; this.devices(); };
    this.access.onstatechange = (e) => { hook(); const p = e.port; if (p?.type === 'input') this.say(`${p.name ?? 'Controller'} is ${p.state === 'connected' ? 'connected' : 'unplugged'}`); };
    hook(); this.save(); return true;
  }
  flip() { void this.setActive(!this.active); }
  private async setActive(on: boolean) {
    if (on && !await this.connect()) return;
    this.active = on; this.picked = null; this.layer.hidden = this.fixed.hidden = this.node.hidden = !on;
    this.toggle.classList.toggle('on', on); this.toggle.setAttribute('aria-pressed', String(on));
    if (on) { const n = this.devices(); this.lay(); this.say(n ? 'Click a control, then move something on your controller' : 'No controller found yet. Plug one in, then click a control'); } else { this.layer.replaceChildren(); this.fixed.replaceChildren(); this.tiles.clear(); this.say('Your controller is live'); }
  }
  /** The rack has changed. A MIDI notes module needs a connection. */
  refresh() { if (this.active) requestAnimationFrame(() => this.lay()); if (!this.asked && this.store.patch.modules.some((m) => m.type === 'keys')) void this.connect(); }
}

import type { Mode } from '../engine/automation.ts';
import { defOf, movesOf, valueOf, type Module } from '../patch/patch.ts';
import type { Store } from '../patch/store.ts';
import { button, clamp01, el, tip } from './dom.ts';
import { entry } from './library.ts';

const MODES: [Mode, string, string][] = [
  ['touch', 'Touch', 'Records while you hold a knob. Let go and it glides back to what was there'],
  ['latch', 'Latch', 'Records from the first touch until you stop, or the loop comes round'],
  ['write', 'Write', 'Records every armed module for one time round, over whatever was there'],
];
const FONT = "'Barlow Condensed', sans-serif", RULER = 20, BAR = 4;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** A panel's colour, light enough to read on black. */
const bright = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), k = Math.max(0, 1 - Math.max(...c) / 235); return `rgb(${c.map((x) => Math.round(x + (245 - x) * k)).join()})`; };

/** The song: bars, a section to loop or punch into, and the recorded moves of every module in its own colour. */
export class Deck {
  readonly node = el('section', 'deck');
  say: (t: string) => void = () => {};
  /** Puts a control in view. */
  reveal: (id: string, param: string) => void = () => {};
  private store: Store;
  private time = el('div', 'time'); private page = el('canvas'); private head = el('i', 'head'); private red = el('i', 'redzone');
  private rec = button('Record moves', 'P', 'rec moves'); private loop = button('Loop', 'L', 'lit'); private punch = button('Punch', 'O', 'lit hot');
  private from = button('Section start', 'N'); private to = button('Section end', 'M'); private wipe = button('Clear all moves'); private arms = button('Arm all');
  private pick = button('', '', 'proj few'); private menu = el('div', 'menu'); private modes = new Map<Mode, HTMLButtonElement>();
  private bars = 16; private since = -1; private stale = true;

  constructor(store: Store) {
    this.store = store; const s = store;
    this.node.setAttribute('aria-label', 'Song and recorded moves');
    this.time.tabIndex = 0; this.time.setAttribute('role', 'slider'); this.time.setAttribute('aria-label', 'Position in the song'); this.time.setAttribute('aria-valuemin', '1');
    this.time.append(this.page, this.red, this.head);
    const home = button('To start', 'Home'), row = el('div', 'line'), group = el('div', 'group'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'How moves are recorded');
    for (const [m, name, about] of MODES) {
      const b = button(name, '', 'lit'); this.modes.set(m, b); group.append(b);
      b.addEventListener('click', () => { s.record(s.recording, m); this.say(about); });
      b.addEventListener('pointerenter', () => tip(b, about)); b.addEventListener('pointerleave', () => tip(null));
    }
    this.pick.append(el('i', 'caret')); this.menu.popover = 'auto'; this.menu.id = 'lanes'; this.pick.setAttribute('popovertarget', 'lanes');
    this.menu.addEventListener('beforetoggle', (e) => { if ((e as ToggleEvent).newState !== 'open') return; this.list(); const r = this.pick.getBoundingClientRect(); this.menu.style.top = `${r.bottom + 4}px`; this.menu.style.left = `${Math.max(8, Math.min(innerWidth - 408, r.left))}px`; });
    row.append(home, this.rec, group, this.arms, el('span', 'gap'), this.from, this.to, this.loop, this.punch, el('span', 'gap'), this.pick, this.wipe);
    this.node.append(this.time, row); document.body.append(this.menu);
    home.addEventListener('click', () => this.home()); this.rec.addEventListener('click', () => this.toggleRec());
    this.from.addEventListener('click', () => this.mark('from')); this.to.addEventListener('click', () => this.mark('to'));
    this.loop.addEventListener('click', () => this.toggleLoop()); this.punch.addEventListener('click', () => this.togglePunch());
    this.arms.addEventListener('click', () => s.armAll(s.safe.size > 0));
    this.wipe.addEventListener('click', () => {
      const part = !!s.patch.section, n = s.clear();
      this.say(n ? `Cleared the moves of ${plural(n, 'control')}${part ? ' in the section' : ''}. Ctrl Z brings them back` : s.safe.size ? 'The armed modules have no moves there' : 'There are no moves there');
    });
    this.pointing(); new ResizeObserver(() => { this.stale = true; }).observe(this.time);
    void document.fonts.ready.then(() => { this.stale = true; });
  }

  // ---- What the buttons and keys do
  home() { this.store.seek(0); }
  toggleRec() {
    const s = this.store, on = !s.recording; s.record(on);
    this.say(!on ? 'Moves are no longer recorded' : s.patch.modules.every((m) => s.safe.has(m.id)) ? 'No module is armed. Press the round button at the foot of a panel' : s.running ? 'Recording moves. Turn something' : 'Ready. Press Run, and turn something');
  }
  /** The start or the end of the section, at the nearest beat. */
  mark(side: 'from' | 'to') {
    const s = this.store, b = Math.round(s.beat), was = s.patch.section; let from = was?.from ?? Math.max(0, b - 16), to = was?.to ?? b + 16;
    if (side === 'from') { from = b; if (to <= from) to = from + 16; } else { to = Math.max(1, b); if (from >= to) from = Math.max(0, to - 16); }
    s.mark({ from, to });
  }
  /** Without a section, the four bars around the playhead. */
  private some() { const a = Math.floor(this.store.beat / 16 + 1e-6) * 16; return this.store.patch.section ?? { from: a, to: a + 16 }; }
  toggleLoop() { const p = this.store.patch, on = !(p.section && p.loop); this.store.mark(this.some(), on); }
  togglePunch() { const s = this.store, on = !(s.patch.section && s.punch); s.mark(this.some(), s.patch.loop && !!s.patch.section, on); this.say(on ? 'Moves are only recorded inside the section' : 'Moves are recorded everywhere'); }

  private pointing() {
    const t = this.time, s = this.store, at = (e: MouseEvent) => { const r = t.getBoundingClientRect(); return clamp01((e.clientX - r.left) / r.width) * this.bars * BAR; };
    let down = -1, x0 = 0, drag = false;
    t.addEventListener('pointerdown', (e) => { if (e.button) return; t.setPointerCapture(e.pointerId); down = at(e); x0 = e.clientX; drag = false; });
    t.addEventListener('pointermove', (e) => {
      if (down < 0 || (!drag && Math.abs(e.clientX - x0) < 6)) return;
      drag = true; const g = e.shiftKey ? 1 : BAR, x = at(e), from = Math.floor(Math.min(down, x) / g) * g, to = Math.ceil(Math.max(down, x) / g) * g, q = s.patch.section;
      if (to > from && (q?.from !== from || q.to !== to)) s.mark({ from, to });
    });
    t.addEventListener('lostpointercapture', () => { if (down >= 0 && !drag) s.seek(Math.floor(down)); down = -1; });
    t.addEventListener('dblclick', () => s.mark(null));
    t.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return;
      e.preventDefault(); const g = e.shiftKey ? 1 : BAR; s.seek(Math.max(0, ((d > 0 ? Math.floor(s.beat / g + 1e-6) : Math.ceil(s.beat / g - 1e-6)) + d) * g));
    });
  }

  // ---- Moves in words
  /** Two of the same module are told apart by a number, counted from the top left. */
  private name(m: Module) {
    const all = this.store.patch.modules.filter((o) => o.type === m.type).sort((a, b) => a.row - b.row || a.x - b.x), n = defOf(m).name;
    return all.length > 1 ? `${n} ${1 + all.indexOf(m)}` : n;
  }
  private list() {
    const s = this.store, keys = Object.keys(s.patch.moves); this.menu.replaceChildren(el('h3', '', 'Recorded moves'));
    if (!keys.length) this.menu.append(el('p', 'fine', 'Nothing yet. Press Record moves, then Run, and turn a knob'));
    for (const m of s.patch.modules) for (const d of defOf(m).params) {
      const l = movesOf(s.patch, m.id, d.id), k = `${m.id}.${d.id}`; if (!l.t.length) continue;
      const a = 1 + Math.floor(l.t[0] / BAR), b = 1 + Math.floor(l.t[l.t.length - 1] / BAR), name = `${this.name(m)}: ${d.name}`;
      const e = entry(name, a === b ? `Bar ${a}` : `Bars ${a} to ${b}`, () => { this.menu.hidePopover(); this.reveal(m.id, d.id); }, () => { s.clear(k, true); this.list(); this.say(`The moves of ${name} are cleared. Ctrl Z brings them back`); });
      e.style.setProperty('--c', bright(defOf(m).colour)); e.classList.add('lane'); this.menu.append(e);
    }
  }

  // ---- Drawing
  show() {
    const s = this.store, p = s.patch, n = Object.keys(p.moves).length, light = (b: HTMLElement, on: boolean) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
    light(this.rec, s.recording); this.modes.forEach((b, m) => light(b, s.mode === m));
    light(this.loop, !!p.section && p.loop); light(this.punch, !!p.section && s.punch);
    this.pick.firstElementChild!.textContent = n ? `${plural(n, 'control')} with moves` : 'No moves yet';
    this.wipe.disabled = !n; this.wipe.firstElementChild!.textContent = p.section ? 'Clear in section' : 'Clear all moves';
    this.arms.firstElementChild!.textContent = s.safe.size ? 'Arm all' : 'Arm none';
    this.stale = true;
  }
  private span() {
    const p = this.store.patch; let end = Math.max(this.store.beat, p.section?.to ?? 0); for (const l of Object.values(p.moves)) end = Math.max(end, l.t[l.t.length - 1]);
    return Math.max(16, Math.ceil((end + 0.01) / 64) * 16);
  }
  private print() {
    const c = this.page, w = this.time.clientWidth, h = this.time.clientHeight, k = devicePixelRatio || 1, g = c.getContext('2d')!, p = this.store.patch; if (!w) return;
    c.width = Math.round(w * k); c.height = Math.round(h * k); g.scale(k, k);
    const X = (b: number) => b / (this.bars * BAR) * w, bar = X(BAR); let every = 1; while (bar * every < 34) every *= 2;
    for (let n = 0; n < this.bars; n += 2) { g.fillStyle = '#ffffff0b'; g.fillRect(X(n * BAR), 0, bar, h); }
    if (p.section) {
      const a = X(p.section.from), b = X(p.section.to), hot = this.store.punch;
      g.fillStyle = hot ? '#b3261e66' : p.loop ? '#d98e1f4d' : '#ffffff24'; g.fillRect(a, 0, b - a, h); g.fillStyle = hot ? '#ff9a8f' : '#f0a93a'; g.fillRect(a, 0, 2, h); g.fillRect(b - 2, 0, 2, h);
    }
    g.textBaseline = 'middle'; g.font = `700 15px ${FONT}`;
    for (let b = 0; b < this.bars * BAR; b++) {
      const one = b % BAR === 0, x = X(b);
      if (one && (b / BAR) % every === 0) { g.fillStyle = '#e9dfc480'; g.fillRect(x, 0, 1, h); g.fillStyle = '#e9dfc4'; g.fillText(String(b / BAR + 1), x + 5, RULER / 2 + 1); } else if (one ? bar >= 6 : bar >= 40) { g.fillStyle = '#ffffff1f'; g.fillRect(x, one ? RULER - 8 : RULER - 4, 1, h); }
    }
    // One lane for each module that has moves, all its controls on top of each other.
    const rows = p.modules.filter((m) => defOf(m).params.some((d) => movesOf(p, m.id, d.id).t.length)).sort((a, b) => a.row - b.row || a.x - b.x), tall = (h - RULER) / Math.max(1, rows.length);
    rows.forEach((m, r) => {
      const y0 = RULER + r * tall, gap = Math.min(3, tall * 0.15); g.strokeStyle = bright(defOf(m).colour); g.lineWidth = tall > 14 ? 1.6 : 1.2; g.lineJoin = 'round';
      for (const d of defOf(m).params) {
        const l = movesOf(p, m.id, d.id); if (!l.t.length) continue;
        const Y = (v: number) => y0 + tall - gap - (tall - gap * 2) * (d.log ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min));
        let y = Y(valueOf(m, d.id)), last = -9; g.beginPath(); g.moveTo(0, y);
        for (let i = 0; i < l.t.length; i++) { const x = X(l.t[i]); if (x - last < 0.5 && i < l.t.length - 1) { y = Y(l.v[i]); continue; } g.lineTo(x, y); y = Y(l.v[i]); g.lineTo(x, y); last = x; }
        g.lineTo(w, y); g.stroke();
      }
    });
  }
  /** Once a frame. */
  tick() {
    if (this.node.hidden) return;
    const s = this.store, bars = this.span(), w = this.time.clientWidth, X = (b: number) => b / (this.bars * BAR) * w;
    if (bars !== this.bars) { this.bars = bars; this.stale = true; }
    if (this.stale) { this.stale = false; this.print(); this.time.setAttribute('aria-valuemax', String(this.bars)); }
    this.head.style.transform = `translateX(${X(s.beat).toFixed(1)}px)`; this.head.classList.toggle('hot', s.recording);
    if (s.writing.size) { if (this.since < 0 || s.beat < this.since) this.since = s.beat; this.red.style.transform = `translateX(${X(this.since).toFixed(1)}px)`; this.red.style.width = `${X(s.beat - this.since).toFixed(1)}px`; } else this.since = -1;
    this.red.hidden = this.since < 0;
    const now = `${1 + Math.floor(s.beat / BAR + 1e-6)}`; if (this.time.getAttribute('aria-valuenow') !== now) { this.time.setAttribute('aria-valuenow', now); this.time.setAttribute('aria-valuetext', `Bar ${now}`); }
  }
}

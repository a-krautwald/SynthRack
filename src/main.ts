import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/national-park/600.css';
import '@fontsource/national-park/800.css';
import './style.css';
import { Host } from './audio/host.ts';
import { STARTERS } from './patch/starters.ts';
import { Store } from './patch/store.ts';
import { button, el, mountTip } from './ui/dom.ts';
import { download, fileName, Library } from './ui/library.ts';
import { Presets } from './ui/presets.ts';
import { RackView } from './ui/rack.ts';

declare const __VERSION__: string;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function open() {
  const app = document.getElementById('app')!, host = new Host();
  await host.start();
  const store = new Store(host, STARTERS[0].make), view = new RackView(store);
  mountTip();

  // ---- The strip along the top
  const top = el('header', 'strip'), power = button('Power', 'P', 'power'), run = button('Run', 'Space', 'play');
  const bpm = el('input', 'tempo'), tap = button('Tap', 'T'), swing = el('input', 'swing'), swingRead = el('output');
  bpm.type = 'number'; bpm.min = '20'; bpm.max = '300'; bpm.step = '1'; bpm.setAttribute('aria-label', 'Beats per minute');
  swing.type = 'range'; swing.min = '0'; swing.max = '0.6'; swing.step = '0.01'; swing.setAttribute('aria-label', 'Swing');
  const lcd = el('div', 'lcd'), where = el('b', '', '1.1'), beats = el('div', 'beats'), lamps = [0, 1, 2, 3].map(() => el('i')); beats.append(...lamps);
  lcd.append(where, beats);
  const lab = (text: string, ...c: HTMLElement[]) => { const l = el('label', 'field'); l.append(el('span', '', text), ...c); return l; };
  const rec = button('Record', 'R', 'rec'), undo = button('Undo', 'Ctrl Z'), redo = button('Redo', 'Ctrl Y'), fade = button('Fade cables', 'C'), help = button('Help', '?');
  const library = new Library(store, (t) => say(t));
  top.append(el('h1', 'plate', 'SynthRack'), power, run, rec, lcd, lab('BPM', bpm), tap, lab('Swing', swing, swingRead), el('span', 'gap'), library.pick, library.save, undo, redo, fade, help);

  const foot = el('footer', 'foot'), status = el('span', 'status', 'Switch on the power, then press Run'), load = el('span', 'load');
  status.setAttribute('role', 'status');
  const legend = el('span', 'legend'); for (const [c, t] of [['audio', 'Sound'], ['cv', 'Voltages'], ['gate', 'Pulses']]) { const i = el('span', c, t); legend.append(i); }
  foot.append(status, legend, load, el('span', 'ver', `Version ${__VERSION__}`));
  app.append(top, view.node, foot, view.shelf);
  const say = (t: string) => { status.textContent = t; }; view.say = say; new Presets(store, say);

  // ---- Keeping up with the patch
  const shape = () => {
    const p = store.patch;
    view.sync(); library.show();
    if (document.activeElement !== bpm) bpm.value = String(p.bpm);
    swing.value = String(p.swing); swingRead.textContent = `${Math.round(p.swing * 100)}%`;
    undo.disabled = !store.canUndo; redo.disabled = !store.canRedo;
  };
  store.onShape = shape; store.onSaveError = () => say('This browser would not keep the patch. It will be gone when you close the page');
  store.spread();

  // ---- Sound
  let running = false;
  const setPower = async (on: boolean, quiet = false) => { if (!on && host.take) { finish(); return; } power.classList.toggle('on', on); power.setAttribute('aria-pressed', String(on)); if (!on) setRun(false); await host.power(on); if (!quiet) say(on ? 'On' : 'Off'); };
  const setRun = (on: boolean) => { running = on; run.classList.toggle('on', on); run.firstElementChild!.textContent = on ? 'Stop' : 'Run'; host.send({ t: 'run', on }); if (on && !host.powered) void setPower(true); };
  // Switching off ends a recording first: the sound engine has to be awake to hand over the last of it.
  let off = false; const finish = () => { off = true; void host.record(false); };
  const setRec = async (on: boolean) => { await host.record(on); rec.classList.toggle('on', !!host.take); rec.setAttribute('aria-pressed', String(!!host.take)); if (on) { power.classList.add('on'); power.setAttribute('aria-pressed', 'true'); say(running ? 'Recording' : 'Recording. Press Run to start the clock'); } };
  host.onTake = (t) => {
    rec.classList.remove('on'); rec.setAttribute('aria-pressed', 'false'); rec.firstElementChild!.textContent = 'Record';
    const f = `${fileName(store.patch.name, true)}.wav`; download(t.file(), f); say(`${f} is in your downloads, ${clock(t.seconds)} long`);
    if (off) { off = false; void setPower(false, true); }
  };
  rec.addEventListener('click', () => void setRec(!host.take));
  addEventListener('beforeunload', (e) => { if (host.take) e.preventDefault(); });
  power.addEventListener('click', () => void setPower(!host.powered)); run.addEventListener('click', () => setRun(!running));
  bpm.addEventListener('input', () => { const v = bpm.valueAsNumber; if (v >= 20 && v <= 300) store.tempo(v, store.patch.swing); });
  bpm.addEventListener('change', () => { bpm.value = String(store.patch.bpm); store.commit(); });
  swing.addEventListener('input', () => store.tempo(store.patch.bpm, swing.valueAsNumber)); swing.addEventListener('change', () => store.commit());
  let taps: number[] = [];
  const doTap = () => {
    const now = performance.now(); if (now - (taps.at(-1) ?? 0) > 2000) taps = [];
    taps = [...taps, now].slice(-6);
    if (taps.length > 2) { store.tempo(Math.round(60000 * (taps.length - 1) / (now - taps[0])), store.patch.swing); store.commit(); }
  };
  tap.addEventListener('click', doTap);
  undo.addEventListener('click', () => store.undo()); redo.addEventListener('click', () => store.redo());
  const doFade = () => fade.classList.toggle('on', view.cables.node.classList.toggle('faint')); fade.addEventListener('click', doFade);

  // ---- Help
  const sheet = el('dialog'), box = el('div', 'dlg'), shut = button('Close', 'Esc'); shut.addEventListener('click', () => sheet.close());
  const list = (h: string, rows: [string, string][]) => { const s = el('section'), dl = el('dl'); for (const [a, b] of rows) dl.append(el('dt', '', a), el('dd', '', b)); s.append(el('h3', '', h), dl); return s; };
  const cols = el('div', 'cols');
  cols.append(list('Patching', [['Drag', 'From one socket to another. Outputs have a filled plate behind their name'], ['Pull', 'A plug out of an input, and drop it anywhere to unplug'], ['Click', 'A socket, then another, does the same'], ['Any to any', 'Colours are only a guide: every output fits every input']]),
    list('Modules', [['Shelf', 'Click a module to add it, or drag it into place'], ['Drag', 'A module by its panel to move it'], ['Take out', 'With the cross in the corner, Delete, or by dragging it to the shelf'], ['Presets', 'Behind the button in the top left corner of a module'], ['Ctrl and arrows', 'Move the selected module']]),
    list('Knobs', [['Drag', 'Up and down. Hold Shift for fine control'], ['Double-click', 'Back to where it began'], ['Wheel, arrows', 'Turn the knob you last touched'], ['Step buttons', 'Draw across a row to set many']]),
    list('Keys', [['Space', 'Run or stop the clock'], ['P', 'Power'], ['R', 'Record the sound, and stop'], ['T', 'Tap the tempo'], ['C', 'Fade the cables'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Ctrl S, Ctrl O', 'Save, or open a file'], ['Esc', 'Drop the cable in your hand']]));
  box.append(el('h2', '', 'How it works'), cols, shut); sheet.append(box); app.append(sheet);
  help.addEventListener('click', () => sheet.showModal());

  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (document.querySelector('dialog[open]') || (t instanceof HTMLInputElement && t.type !== 'range' && !(t === bpm && e.key === 'Enter'))) return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) store.redo(); else store.undo(); }
      if (k === 's') { e.preventDefault(); if (e.shiftKey) library.ask(); else library.quick(); }
      if (k === 'o') { e.preventDefault(); library.browse(); }
      return;
    }
    if (e.altKey) return;
    if (e.key === 'Escape') { view.cables.cancel(); return; }
    if (e.repeat) { if (e.key === ' ') e.preventDefault(); return; }
    switch (e.key.toLowerCase()) {
      case ' ': e.preventDefault(); setRun(!running); break;
      case 'p': void setPower(!host.powered); break;
      case 'r': void setRec(!host.take); break;
      case 't': doTap(); break;
      case 'c': doFade(); break;
      case '?': sheet.showModal(); break;
      case 'enter': if (t === bpm) bpm.blur(); break;
    }
  });
  // A focused button would answer the space bar as well.
  addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });

  // ---- Lights
  let beat = 0, dirty = false;
  host.onReport = (r) => {
    beat = r.beat; running = r.running; dirty = true; view.lights(r.lights);
    if (r.load !== undefined) { load.textContent = `Audio load ${Math.round(r.load * 100)}%`; load.classList.toggle('high', r.load > 0.7); }
  };
  const frame = () => {
    if (dirty) {
      dirty = false; const b = Math.floor(beat + 1e-6);
      where.textContent = `${1 + Math.floor(b / 4)}.${1 + b % 4}`; lamps.forEach((l, i) => l.classList.toggle('on', running && i === b % 4));
    }
    if (host.take) { const t = clock(host.take.seconds); if (rec.firstElementChild!.textContent !== t) rec.firstElementChild!.textContent = t; }
    view.tick(); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
open().catch((e: unknown) => { document.getElementById('app')!.replaceChildren(el('p', 'fail', `SynthRack could not start. It needs an up-to-date Chrome. ${e instanceof Error ? e.message : ''}`)); });

import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/national-park/600.css';
import '@fontsource/national-park/800.css';
import './style.css';
import { Host } from './audio/host.ts';
import type { Answer, Order } from './audio/mp3.worker.ts';
import Mp3 from './audio/mp3.worker.ts?worker';
import { STARTERS } from './patch/starters.ts';
import { Store } from './patch/store.ts';
import { Deck } from './ui/deck.ts';
import { button, el, mountTip } from './ui/dom.ts';
import { download, fileName, Library } from './ui/library.ts';
import { Midi } from './ui/midi.ts';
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
  const top = el('header', 'strip'), power = button('Power', '', 'power'), run = button('Run', 'Space', 'play');
  const bpm = el('input', 'tempo'), tap = button('Tap', 'T'), swing = el('input', 'swing'), swingRead = el('output');
  bpm.type = 'number'; bpm.min = '20'; bpm.max = '300'; bpm.step = '1'; bpm.setAttribute('aria-label', 'Beats per minute');
  swing.type = 'range'; swing.min = '0'; swing.max = '0.6'; swing.step = '0.01'; swing.setAttribute('aria-label', 'Swing');
  const lcd = el('div', 'lcd'), where = el('b', '', '1.1'), beats = el('div', 'beats'), lamps = [0, 1, 2, 3].map(() => el('i')); beats.append(...lamps);
  lcd.append(where, beats);
  const lab = (text: string, ...c: HTMLElement[]) => { const l = el('label', 'field'); l.append(el('span', '', text), ...c); return l; };
  const rec = button('Record', 'R', 'rec'), song = button('Moves', 'A'), undo = button('Undo', 'Ctrl Z'), redo = button('Redo', 'Ctrl Y'), hide = button('Hide cables', 'C'), help = button('Help', '?');
  const library = new Library(store, (t) => say(t));
  top.append(el('h1', 'plate', 'SynthRack'), power, run, rec, lcd, lab('BPM', bpm), tap, lab('Swing', swing, swingRead), song, el('span', 'gap'), library.pick, library.save, undo, redo, hide, help);

  const foot = el('footer', 'foot'), status = el('span', 'status', 'Switch on the power, then press Run'), load = el('span', 'load');
  status.setAttribute('role', 'status');
  const legend = el('span', 'legend'); for (const [c, t] of [['audio', 'Sound'], ['cv', 'Voltages'], ['gate', 'Pulses']]) { const i = el('span', c, t); legend.append(i); }
  const mp3 = button('MP3 too', '', 'small'); mp3.hidden = true;
  foot.append(status, mp3, legend, load, el('span', 'ver', `Version ${__VERSION__}`));
  const deck = new Deck(store), over = el('div', 'head-room'); over.append(top, deck.node);
  new ResizeObserver(() => document.documentElement.style.setProperty('--covered', `${over.offsetHeight + 8}px`)).observe(over);
  app.append(over, view.node, view.shelf); view.shelf.prepend(foot);
  const say = (t: string) => { status.textContent = t; }; view.say = deck.say = say; deck.reveal = (id, param) => view.reveal(id, param); new Presets(store, say);

  // ---- Keeping up with the patch
  let more = () => {};
  const shape = () => {
    const p = store.patch;
    view.sync(); library.show(); deck.show();
    if (document.activeElement !== bpm) bpm.value = String(p.bpm);
    swing.value = String(p.swing); swingRead.textContent = `${Math.round(p.swing * 100)}%`;
    more(); undo.disabled = !store.canUndo; redo.disabled = !store.canRedo;
  };
  store.onShape = shape;
  let recorded = false;
  store.onRec = () => { view.marks(); deck.show(); if (recorded && !store.recording && store.mode === 'write' && running) say('One time round is written. Press Record moves to write another'); recorded = store.recording; };
  const HIDE = 'synthrack.song', showSong = (on: boolean) => { deck.node.hidden = !on; document.body.classList.toggle('plain', !on); song.classList.toggle('on', on); song.setAttribute('aria-pressed', String(on)); if (!on && store.recording) store.record(false); try { localStorage.setItem(HIDE, on ? '' : 'hidden'); } catch { /* it will just come back */ } };
  let kept: string | null = null; try { kept = localStorage.getItem(HIDE); } catch { /* shown */ }
  showSong(kept !== 'hidden'); song.addEventListener('click', () => showSong(!!deck.node.hidden));
  const doMoves = () => { if (deck.node.hidden) showSong(true); deck.toggleRec(); }; store.onSaveError = () => say('This browser would not keep the patch. It will be gone when you close the page');
  store.spread();

  // ---- Sound
  let running = false;
  const setPower = async (on: boolean, quiet = false) => { if (!on && host.take) { finish(); return; } power.classList.toggle('on', on); power.setAttribute('aria-pressed', String(on)); if (!on) setRun(false); await host.power(on); if (!quiet) say(on ? 'On' : 'Off'); };
  const setRun = (on: boolean) => { running = on; run.classList.toggle('on', on); run.firstElementChild!.textContent = on ? 'Stop' : 'Run'; host.send({ t: 'run', on }); if (on && !host.powered) void setPower(true); };
  // Switching off ends a recording first: the sound engine has to be awake to hand over the last of it.
  let off = false; const finish = () => { off = true; void host.record(false); };
  const setRec = async (on: boolean) => { await host.record(on); rec.classList.toggle('on', !!host.take); rec.setAttribute('aria-pressed', String(!!host.take)); if (on) { power.classList.add('on'); power.setAttribute('aria-pressed', 'true'); say(running ? 'Recording' : 'Recording. Press Run to start the clock'); } };
  // The last recording can be had as MP3 as well.
  let tape: { file: Blob; name: string; title: string } | null = null;
  mp3.addEventListener('click', () => {
    if (!tape) return; const { file, name, title } = tape, w = new Mp3(), end = () => { w.terminate(); mp3.disabled = false; }; mp3.disabled = true; say('Making the MP3');
    w.onmessage = (e: MessageEvent<Answer>) => { const m = e.data; if ('done' in m) { say(`Making the MP3: ${Math.round(m.done * 100)}%`); return; } end(); if ('blob' in m) { download(m.blob, `${name}.mp3`); say(`${name}.mp3 is in your downloads`); } else say(`The MP3 could not be made. ${m.error}`); };
    w.onerror = () => { end(); say('The MP3 could not be made'); };
    w.postMessage({ wav: file, rate: host.ctx.sampleRate, title, bpm: store.patch.bpm } satisfies Order);
  });
  host.onTake = (t) => {
    rec.classList.remove('on'); rec.setAttribute('aria-pressed', 'false'); rec.firstElementChild!.textContent = 'Record';
    const f = `${fileName(store.patch.name, true)}.wav`; tape = { file: t.file(), name: f.slice(0, -4), title: store.patch.name }; download(tape.file, f); mp3.hidden = false; say(`${f} is in your downloads, ${clock(t.seconds)} long`);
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
  const doHide = () => { const on = view.cables.node.classList.toggle('hidden'); hide.classList.toggle('on', on); hide.setAttribute('aria-pressed', String(on)); say(on ? 'The cables are hidden, and still connected' : 'The cables are back'); }; hide.addEventListener('click', doHide);

  const midi = new Midi(store, (m) => host.send(m), {
    run: { node: run, name: 'Run', run: () => setRun(!running) }, record: { node: rec, name: 'Record', run: () => void setRec(!host.take) }, tap: { node: tap, name: 'Tap', run: doTap },
    moves: { node: deck.rec, name: 'Record moves', run: () => doMoves() }, start: { node: deck.start, name: 'To start', run: () => deck.home() }, loop: { node: deck.loop, name: 'Loop', run: () => deck.toggleLoop() },
  }, say);
  legend.after(midi.toggle); more = () => midi.refresh(); more();

  // ---- Help
  const sheet = el('dialog'), box = el('div', 'dlg'), shut = button('Close', 'Esc'); shut.addEventListener('click', () => sheet.close());
  const list = (h: string, rows: [string, string][]) => { const s = el('section'), dl = el('dl'); for (const [a, b] of rows) dl.append(el('dt', '', a), el('dd', '', b)); s.append(el('h3', '', h), dl); return s; };
  const cols = el('div', 'cols');
  cols.append(list('Patching', [['Drag', 'From one socket to another. Outputs have a filled plate behind their name'], ['Pull', 'A plug out of an input, and drop it anywhere to unplug'], ['Click', 'A socket, then another, does the same'], ['Any to any', 'Colours are only a guide: every output fits every input']]),
    list('Modules', [['Shelf', 'Click a module to add it, or drag it into place'], ['Drag', 'A module by its panel to move it'], ['Take out', 'With the cross in the corner, Delete, or by dragging it to the shelf'], ['Presets', 'Behind the button in the top left corner of a module'], ['Ctrl and arrows', 'Move the selected module']]),
    list('Knobs', [['Drag', 'Up and down. Hold Shift for fine control'], ['Double-click', 'Back to where it began'], ['Wheel, arrows', 'Turn the knob you last touched'], ['Step buttons', 'Draw across a row to set many']]),
    list('Recording moves', [['Record moves', 'Then Run, and turn things. P does the same'], ['Touch', 'A knob glides back when you let go'], ['Latch', 'It keeps going until you stop or the loop comes round'], ['Write', 'Everything, for one time round'], ['Round button', 'At the foot of a panel: whether the module records. Shift-click for only that one'], ['Green dot', 'This control has moves. Turn it while recording to go over them']]),
    list('The song', [['Click', 'Jump to a place'], ['Drag', 'Mark a section. Hold Shift for beats, double-click to clear it'], ['N, M', 'Section start and end, where you are'], ['L, O', 'Loop the section, or punch: record only inside it'], ['Home', 'Back to the start']]),
    list('Keys', [['Space', 'Run or stop the clock'], ['R', 'Record the sound, and stop'], ['A', 'Show or hide the song'], ['T', 'Tap the tempo'], ['C', 'Hide or show the cables'], ['B', 'Map knobs to a MIDI controller'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Ctrl S, Ctrl O', 'Save, or open a file'], ['Esc', 'Drop the cable in your hand']]));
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
      case 'p': doMoves(); break;
      case 'a': showSong(!!deck.node.hidden); break;
      case 'home': e.preventDefault(); deck.home(); break;
      case 'n': deck.mark('from'); break;
      case 'm': deck.mark('to'); break;
      case 'l': deck.toggleLoop(); break;
      case 'o': deck.togglePunch(); break;
      case 'r': void setRec(!host.take); break;
      case 't': doTap(); break;
      case 'b': midi.flip(); break;
      case 'c': doHide(); break;
      case '?': sheet.showModal(); break;
      case 'enter': if (t === bpm) bpm.blur(); break;
    }
  });
  // A focused button would answer the space bar as well.
  addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });

  // ---- Lights
  let dirty = false, was = '';
  host.onReport = (r) => {
    const current = store.hear(r); running = r.running; dirty = true; if (current) view.lights(r.lights);
    if (r.load !== undefined) { load.textContent = `Audio load ${Math.round(r.load * 100)}%`; load.classList.toggle('high', r.load > 0.7); }
  };
  const frame = () => {
    const b = Math.floor(store.beat + 1e-6), t = `${1 + Math.floor(b / 4)}.${1 + b % 4}`;
    if (dirty || t !== was) {
      dirty = false; was = t; where.textContent = t; lamps.forEach((l, i) => l.classList.toggle('on', running && i === b % 4));
    }
    if (host.take) { const t = clock(host.take.seconds); if (rec.firstElementChild!.textContent !== t) rec.firstElementChild!.textContent = t; }
    view.tick(); deck.tick(); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
open().catch((e: unknown) => { document.getElementById('app')!.replaceChildren(el('p', 'fail', `SynthRack could not start. It needs an up-to-date Chrome. ${e instanceof Error ? e.message : ''}`)); });

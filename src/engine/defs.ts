// Every module, described once: what it is called, what is on its panel, and where. The engine, the
// panels, patches and (later) automation all address controls and sockets by these ids.

/** audio, cv (slow voltages and pitch) or gate (on/off pulses). Any output fits any input; this only colours the cable. */
export type Signal = 'audio' | 'cv' | 'gate';
/** knob, small, big: rotary. slider: short vertical. pad: lit push button. switch: a few named positions. */
export type Look = 'knob' | 'small' | 'big' | 'slider' | 'pad' | 'switch';
export type Family = 'time' | 'voice' | 'shape' | 'noise' | 'drum' | 'space';

export interface ParamDef {
  id: string; label: string;
  /** Spoken and tooltip name. */
  name: string;
  min: number; max: number; def: number;
  look: Look; x: number; y: number;
  log?: boolean;
  /** Names for each whole-number position. */
  opts?: readonly string[];
  /** Only stops at whole numbers. */
  whole?: boolean;
  format: (v: number) => string;
  colour?: Colour;
}
export type Colour = 'red' | 'amber' | 'blue' | 'cream' | 'black';
export interface JackDef { id: string; label: string; name: string; kind: Signal; x: number; y: number }
export interface LightDef { x: number; y: number }
export interface TextDef { x: number; y: number; text: string; small?: boolean }
export interface ModuleDef {
  type: string; name: string; family: Family; blurb: string;
  /** The enamel on its panel. No two are alike, so that a module can be found by colour. */
  colour: string;
  /** Width in rack units. */
  w: number;
  params: readonly ParamDef[]; ins: readonly JackDef[]; outs: readonly JackDef[];
  lights: readonly LightDef[]; texts: readonly TextDef[];
}

/** Pixels per rack unit across, and the height of a row. */
export const UNIT = 15, HEIGHT = 360;
export const STEPS = 16;
export const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
const hz = (v: number) => v < 1 ? `${(1 / v).toFixed(1)} s` : v < 100 ? `${v.toFixed(1)} Hz` : v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`;
const ms = (v: number) => v < 1 ? `${v * 1000 < 10 ? (v * 1000).toFixed(1) : Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`;
const semis = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} semitones`;
const onOff = (v: number) => v > 0.5 ? 'on' : 'off';
/** Sequencer notes count from C2. */
export const noteName = (semi: number) => `${NOTES[((semi % 12) + 12) % 12]}${2 + Math.floor(semi / 12)}`;

type Extra = Partial<Pick<ParamDef, 'log' | 'opts' | 'whole' | 'colour' | 'name'>>;
const p = (id: string, label: string, look: Look, x: number, y: number, min: number, max: number, def: number, format: (v: number) => string, extra: Extra = {}): ParamDef => ({ id, label, name: label, look, x, y, min, max, def, format, ...extra });
const sw = (id: string, label: string, x: number, y: number, opts: readonly string[], def = 0, name = label): ParamDef => ({ id, label, name, look: 'switch', x, y, min: 0, max: opts.length - 1, def, whole: true, opts, format: (v) => opts[Math.round(v)] });
const j = (id: string, label: string, kind: Signal, x: number, y: number, name = label): JackDef => ({ id, label, name, kind, x, y });
/** The two rows of sockets at the foot of a panel. Outputs sit on the lower one. */
const IN = 262, OUT = 318;

const seqParams: ParamDef[] = [], seqLights: LightDef[] = [], seqTexts: TextDef[] = [];
const COL = 27, SX = 164; // where the sixteen columns of the sequencers start, and how far apart they are
for (let s = 0; s < STEPS; s++) {
  const x = SX + s * COL, first = [0, 0, 12, 0, 3, 0, 0, 10, 0, 12, 0, 0, 7, 0, 3, 5][s];
  seqParams.push(
    p(`n${s}`, '', 'slider', x, 100, 0, 36, first, (v) => noteName(Math.round(v)), { whole: true, name: `Step ${s + 1} note` }),
    p(`g${s}`, '', 'pad', x, 178, 0, 1, [1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1][s], onOff, { name: `Step ${s + 1} play`, colour: 'cream' }),
    p(`a${s}`, '', 'pad', x, 206, 0, 1, [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0][s], onOff, { name: `Step ${s + 1} accent`, colour: 'red' }),
    p(`s${s}`, '', 'pad', x, 234, 0, 1, [0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0][s], onOff, { name: `Step ${s + 1} slide`, colour: 'blue' }),
  );
  seqLights.push({ x, y: 48 });
}
for (const [y, text] of [[178, 'Play'], [206, 'Accent'], [234, 'Slide']] as const) seqTexts.push({ x: SX - 38, y, text, small: true });

const trigParams: ParamDef[] = [], trigLights: LightDef[] = [], trigTexts: TextDef[] = [];
const TX = 60, TRACKS = ['A', 'B', 'C', 'D'];
TRACKS.forEach((t, r) => {
  for (let s = 0; s < STEPS; s++) trigParams.push(p(`${t.toLowerCase()}${s}`, '', 'pad', TX + s * COL, 80 + r * 44, 0, 1, 0, onOff, { name: `Track ${t} step ${s + 1}`, colour: (['red', 'cream', 'amber', 'blue'] as const)[r] }));
  trigTexts.push({ x: 28, y: 80 + r * 44, text: t });
});
for (let s = 0; s < STEPS; s++) trigLights.push({ x: TX + s * COL, y: 48 });

const lampRow = (xs: number[], y: number): LightDef[] => xs.map((x) => ({ x, y }));

/** Scales of the quantiser, in semitones above the key. */
export const SCALES: readonly { name: string; notes: readonly number[] }[] = [
  { name: 'Every note', notes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, { name: 'Minor', notes: [0, 2, 3, 5, 7, 8, 10] }, { name: 'Major', notes: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Minor pentatonic', notes: [0, 3, 5, 7, 10] }, { name: 'Phrygian', notes: [0, 1, 3, 5, 7, 8, 10] }, { name: 'Dorian', notes: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Harmonic minor', notes: [0, 2, 3, 5, 7, 8, 11] }, { name: 'Whole tone', notes: [0, 2, 4, 6, 8, 10] }, { name: 'Minor chord', notes: [0, 3, 7] }, { name: 'Fifths', notes: [0, 7] }, { name: 'Octaves', notes: [0] },
];

export const MODULES: readonly ModuleDef[] = [
  {
    type: 'clock', name: 'Clock', colour: '#b9b7ae', family: 'time', w: 8, blurb: 'Pulses from the master tempo, for anything you want to patch in time',
    params: [
      p('div', 'Any', 'knob', 60, 82, 0, 9, 5, (v) => RATES[Math.round(v)].name, { whole: true, name: 'Rate of the Any output' }),
      p('width', 'Width', 'small', 60, 144, 0.05, 0.95, 0.5, pct, { name: 'Pulse width' }),
    ],
    ins: [],
    outs: [j('any', 'Any', 'gate', 32, 212), j('run', 'Run', 'gate', 88, 212, 'High while running'), j('bar', 'Bar', 'gate', 32, 265), j('q', '1/4', 'gate', 88, 265), j('e', '1/8', 'gate', 32, OUT), j('s', '1/16', 'gate', 88, OUT)],
    lights: lampRow([60], 46), texts: [],
  },
  {
    type: 'seq', name: 'Acid sequencer', colour: '#dcb43a', family: 'time', w: 40, blurb: 'Sixteen steps of notes with accent and slide. Follows the master clock until you patch another one in',
    params: [
      ...seqParams,
      p('len', 'Steps', 'knob', 44, 82, 1, 16, 16, (v) => String(Math.round(v)), { whole: true, name: 'Number of steps' }),
      sw('dir', 'Order', 44, 152, ['Forward', 'Reverse', 'Ping-pong', 'Random']),
      p('gate', 'Gate', 'small', 28, 218, 0.05, 1, 0.5, pct, { name: 'Gate length' }),
      p('glide', 'Glide', 'small', 74, 218, 0.005, 0.3, 0.06, ms, { log: true, name: 'Slide time' }),
      p('root', 'Transpose', 'small', 172, 292, -24, 24, 0, (v) => `${v > 0 ? '+' : ''}${Math.round(v)} semitones`, { whole: true }),
    ],
    ins: [j('clk', 'Clock', 'gate', 32, OUT), j('rst', 'Reset', 'gate', 80, OUT), j('cv', 'Pitch in', 'cv', 232, OUT, 'Transpose by a voltage')],
    outs: [j('cv', 'Pitch', 'cv', 462, OUT), j('gate', 'Gate', 'gate', 514, OUT), j('acc', 'Accent', 'gate', 566, OUT)],
    lights: seqLights, texts: seqTexts,
  },
  {
    type: 'trig', name: 'Trigger sequencer', colour: '#cf6b2e', family: 'time', w: 33, blurb: 'Four tracks of sixteen on/off steps, for drums and envelopes',
    params: [...trigParams, p('len', 'Steps', 'knob', 158, 288, 1, 16, 16, (v) => String(Math.round(v)), { whole: true, name: 'Number of steps' })],
    ins: [j('clk', 'Clock', 'gate', 38, OUT), j('rst', 'Reset', 'gate', 90, OUT)],
    outs: TRACKS.map((t, r) => j(t.toLowerCase(), t, 'gate', 294 + r * 54, OUT, `Track ${t}`)),
    lights: trigLights, texts: trigTexts,
  },
  {
    type: 'vco', name: 'Oscillator', colour: '#23426a', family: 'voice', w: 12, blurb: 'Five waves at once, with sync, pulse width and two kinds of frequency modulation',
    params: [
      p('oct', 'Octave', 'knob', 40, 74, -4, 4, 0, (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, { whole: true, colour: 'cream' }),
      p('tune', 'Tune', 'big', 118, 84, -12, 12, 0, semis, { colour: 'black' }),
      p('fm', 'FM', 'small', 30, 154, 0, 1, 0, pct, { name: 'FM amount' }),
      sw('lin', 'FM type', 78, 154, ['Pitch', 'Linear']),
      p('pw', 'Width', 'small', 124, 154, 0.03, 0.97, 0.5, pct, { name: 'Pulse width' }),
      p('pwm', 'PWM', 'small', 158, 154, 0, 1, 0, pct, { name: 'Pulse width modulation' }),
    ],
    ins: [j('voct', '1V/oct', 'cv', 26, 222, 'Pitch, one volt per octave'), j('fm', 'FM', 'cv', 69, 222), j('pwm', 'PWM', 'cv', 112, 222, 'Pulse width'), j('sync', 'Sync', 'audio', 155, 222, 'Hard sync')],
    outs: [j('sin', 'Sine', 'audio', 40, 275), j('tri', 'Tri', 'audio', 90, 275, 'Triangle'), j('sub', 'Sub', 'audio', 140, 275, 'Square, an octave down'), j('saw', 'Saw', 'audio', 62, OUT), j('pul', 'Pulse', 'audio', 118, OUT)],
    lights: [], texts: [],
  },
  {
    type: 'noise', name: 'Noise', colour: '#5a5f2e', family: 'noise', w: 9, blurb: 'Four colours of noise, and a sample and hold for random voltages',
    params: [
      p('dust', 'Crackle', 'knob', 40, 76, 0.5, 2000, 12, (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} a second`, { log: true, name: 'Crackle density' }),
      p('slew', 'Slew', 'knob', 95, 76, 0, 1, 0, pct, { name: 'Smoothing of the sample and hold' }),
    ],
    ins: [j('in', 'Sample', 'audio', 28, 146, 'What to sample. White noise if empty'), j('trg', 'Hold', 'gate', 68, 146, 'When to sample. Sixteenths if empty')],
    outs: [j('sh', 'S+H', 'cv', 108, 146, 'Sample and hold'), j('white', 'White', 'audio', 40, 232), j('pink', 'Pink', 'audio', 95, 232), j('red', 'Red', 'audio', 40, 304), j('dust', 'Crackle', 'audio', 95, 304)],
    lights: lampRow([108], 112), texts: [],
  },
  {
    type: 'ladder', name: 'Ladder filter', colour: '#292a2d', family: 'voice', w: 12, blurb: 'The squelch. A transistor ladder, or the diode one from acid boxes. The transistor one plays as a sine at full resonance',
    params: [
      p('cut', 'Cutoff', 'big', 58, 86, 20, 18000, 600, hz, { log: true, colour: 'red' }),
      p('res', 'Resonance', 'knob', 134, 74, 0, 1, 0.4, pct, { colour: 'black' }),
      sw('mode', 'Ladder', 134, 142, ['Transistor', 'Diode']),
      p('a1', 'CV 1', 'small', 34, 170, -1, 1, 0.4, signed, { name: 'CV 1 amount' }), p('a2', 'CV 2', 'small', 84, 170, -1, 1, 0.3, signed, { name: 'CV 2 amount' }),
      p('drive', 'Drive', 'small', 134, 210, 0, 1, 0.2, pct),
    ],
    ins: [j('cv1', 'CV 1', 'cv', 34, 236), j('cv2', 'CV 2', 'cv', 84, 236), j('voct', '1V/oct', 'cv', 34, 304, 'Cutoff follows pitch'), j('in', 'In', 'audio', 84, 304)],
    outs: [j('out', 'Out', 'audio', 142, 304)], lights: [], texts: [],
  },
  {
    type: 'svf', name: 'Multimode filter', colour: '#1c6765', family: 'voice', w: 10, blurb: 'Low, band and high pass and notch, all at the same time',
    params: [
      p('cut', 'Cutoff', 'big', 54, 84, 20, 18000, 900, hz, { log: true, colour: 'blue' }),
      p('res', 'Reso', 'knob', 118, 76, 0, 1, 0.3, pct, { colour: 'black', name: 'Resonance' }),
      p('a1', 'CV 1', 'small', 34, 156, -1, 1, 0.4, signed, { name: 'CV 1 amount' }), p('a2', 'CV 2', 'small', 75, 156, -1, 1, 0.3, signed, { name: 'CV 2 amount' }),
    ],
    ins: [j('cv1', 'CV 1', 'cv', 34, 220), j('cv2', 'CV 2', 'cv', 75, 220), j('in', 'In', 'audio', 116, 220)],
    outs: [j('lp', 'Low', 'audio', 45, 272, 'Low pass'), j('bp', 'Band', 'audio', 105, 272, 'Band pass'), j('hp', 'High', 'audio', 45, OUT, 'High pass'), j('br', 'Notch', 'audio', 105, OUT)],
    lights: [], texts: [],
  },
  {
    type: 'env', name: 'Envelope', colour: '#e0d2a6', family: 'shape', w: 8, blurb: 'Attack, decay, sustain and release, for shaping notes',
    params: [
      p('a', 'Attack', 'knob', 34, 76, 0.001, 8, 0.002, ms, { log: true }), p('d', 'Decay', 'knob', 86, 76, 0.005, 12, 0.3, ms, { log: true }),
      p('s', 'Sustain', 'knob', 34, 146, 0, 1, 0, pct), p('r', 'Release', 'knob', 86, 146, 0.005, 12, 0.1, ms, { log: true }),
    ],
    ins: [j('gate', 'Gate', 'gate', 34, IN - 46), j('vel', 'Accent', 'gate', 86, IN - 46, 'Makes this note stronger and shorter')],
    outs: [j('out', 'Out', 'cv', 34, 300), j('inv', 'Inverse', 'cv', 86, 300, 'Upside down')], lights: lampRow([60], 244), texts: [],
  },
  {
    type: 'vca', name: 'VCA', colour: '#8dab84', family: 'shape', w: 8, blurb: 'A volume control worked by voltages',
    params: [
      p('lvl', 'Level', 'big', 60, 82, 0, 1, 0, pct, { colour: 'cream', name: 'Level with nothing patched' }),
      p('a1', 'CV 1', 'small', 34, 156, 0, 1, 1, pct, { name: 'CV 1 amount' }), p('a2', 'CV 2', 'small', 86, 156, 0, 1, 0.4, pct, { name: 'CV 2 amount' }),
    ],
    ins: [j('cv1', 'CV 1', 'cv', 34, 220), j('cv2', 'CV 2', 'cv', 86, 220), j('in', 'In', 'audio', 34, 300)],
    outs: [j('out', 'Out', 'audio', 86, 300)], lights: lampRow([60], 258), texts: [],
  },
  {
    type: 'lfo', name: 'LFO', colour: '#86b4c6', family: 'time', w: 9, blurb: 'Slow waves for movement, free or locked to the tempo',
    params: [
      p('rate', 'Rate', 'big', 46, 84, 0.02, 60, 0.5, hz, { log: true, colour: 'cream' }),
      p('beat', 'Beats', 'knob', 106, 76, 0, 9, 3, (v) => RATES[Math.round(v)].name, { whole: true, name: 'Rate when locked to the tempo' }),
      sw('sync', 'Follow', 106, 146, ['Rate', 'Tempo']),
    ],
    ins: [j('cv', 'Rate', 'cv', 30, 176, 'Rate, one volt per octave'), j('rst', 'Reset', 'gate', 30, 232)],
    outs: [j('sin', 'Sine', 'cv', 94, 218), j('tri', 'Tri', 'cv', 94, 268, 'Triangle'), j('saw', 'Saw', 'cv', 40, OUT), j('sqr', 'Square', 'cv', 94, OUT)], lights: lampRow([68], 46), texts: [],
  },
  {
    type: 'mix', name: 'Mixer', colour: '#53606e', family: 'shape', w: 9, blurb: 'Adds four signals together, sound or voltages',
    params: [1, 2, 3, 4].map((n) => p(`l${n}`, '', 'knob', 98, 30 + n * 50, 0, 1.25, 0.8, pct, { name: `Channel ${n} level`, colour: 'cream' })),
    ins: [1, 2, 3, 4].map((n) => j(`i${n}`, '', 'audio', 34, 30 + n * 50, `Channel ${n}`)),
    outs: [j('inv', 'Inverse', 'audio', 40, 304, 'Upside down'), j('out', 'Out', 'audio', 95, 304)], lights: lampRow([68], 272), texts: [1, 2, 3, 4].map((n) => ({ x: 63, y: 30 + n * 50, text: String(n), small: true })),
  },
  {
    type: 'fold', name: 'Wavefolder', colour: '#642f5b', family: 'noise', w: 8, blurb: 'Folds a wave back on itself. Feed it something plain and turn it up',
    params: [
      p('fold', 'Fold', 'big', 60, 82, 0, 1, 0.3, pct, { colour: 'red' }),
      p('sym', 'Tilt', 'small', 34, 156, -1, 1, 0, signed, { name: 'Symmetry' }), p('a', 'CV', 'small', 86, 156, -1, 1, 0.5, signed, { name: 'CV amount' }),
    ],
    ins: [j('sym', 'Tilt', 'cv', 34, 220, 'Symmetry'), j('cv', 'Fold', 'cv', 86, 220, 'Fold amount'), j('in', 'In', 'audio', 34, 300)], outs: [j('out', 'Out', 'audio', 86, 300)], lights: [], texts: [],
  },
  {
    type: 'ring', name: 'Ring mod', colour: '#74531f', family: 'noise', w: 7, blurb: 'Multiplies two sounds into bells and metal. Has its own sine if B is empty',
    params: [p('freq', 'Carrier', 'knob', 52, 78, 0.5, 6000, 180, hz, { log: true, name: 'Carrier frequency', colour: 'blue' }), p('mix', 'Mix', 'knob', 52, 148, 0, 1, 1, pct)],
    ins: [j('a', 'A', 'audio', 30, 222), j('b', 'B', 'audio', 75, 222, 'B, instead of the carrier')], outs: [j('out', 'Out', 'audio', 52, 300)], lights: [], texts: [],
  },
  {
    type: 'drive', name: 'Drive', colour: '#84261f', family: 'noise', w: 8, blurb: 'Warm tape, square fuzz, or a crusher that throws away bits and samples',
    params: [
      p('amt', 'Drive', 'big', 60, 82, 0, 1, 0.35, pct, { colour: 'amber' }),
      sw('mode', 'Dirt', 60, 152, ['Warm', 'Fuzz', 'Crush']),
      p('tone', 'Tone', 'small', 34, 212, 200, 16000, 9000, hz, { log: true }), p('lvl', 'Level', 'small', 86, 212, 0, 1, 0.7, pct),
    ],
    ins: [j('in', 'In', 'audio', 34, 300)], outs: [j('out', 'Out', 'audio', 86, 300)], lights: [], texts: [],
  },
  {
    type: 'att', name: 'Attenuverter', colour: '#a996bf', family: 'shape', w: 8, blurb: 'Turns voltages down or upside down. With nothing patched in it gives a steady voltage',
    params: [1, 2, 3].map((n) => p(`k${n}`, '', 'knob', 60, -10 + n * 88, -1, 1, 0, signed, { name: `Amount ${n}`, colour: 'black' })),
    ins: [1, 2, 3].map((n) => j(`i${n}`, 'In', 'cv', 30, 32 + n * 88, `Input ${n}. Five volts if empty`)), outs: [1, 2, 3].map((n) => j(`o${n}`, 'Out', 'cv', 90, 32 + n * 88, `Output ${n}`)), lights: [], texts: [],
  },
  {
    type: 'kick', name: 'Kick', colour: '#d98f8d', family: 'drum', w: 9, blurb: 'A techno kick drum, from a soft thud to a distorted slam',
    params: [
      p('tune', 'Tune', 'knob', 36, 76, 28, 110, 46, hz, { log: true }), p('dec', 'Decay', 'knob', 98, 76, 0.05, 3, 0.45, ms, { log: true }),
      p('punch', 'Punch', 'knob', 36, 146, 0, 1, 0.55, pct), p('drive', 'Drive', 'knob', 98, 146, 0, 1, 0.3, pct, { colour: 'red' }),
    ],
    ins: [j('trg', 'Trigger', 'gate', 36, 224), j('acc', 'Accent', 'gate', 98, 224), j('cv', 'Tune', 'cv', 36, 300, 'Tune, one volt per octave')], outs: [j('out', 'Out', 'audio', 98, 300)], lights: lampRow([68], 252), texts: [],
  },
  {
    type: 'hat', name: 'Hats', colour: '#e6e6e2', family: 'drum', w: 9, blurb: 'Closed and open hi-hats. Closed cuts off open',
    params: [
      p('tone', 'Tone', 'knob', 36, 76, 0, 1, 0.5, pct), p('metal', 'Metal', 'knob', 98, 76, 0, 1, 0.6, pct, { name: 'Metal or noise' }),
      p('dc', 'Closed', 'knob', 36, 146, 0.01, 0.3, 0.04, ms, { log: true, name: 'Closed decay' }), p('do', 'Open', 'knob', 98, 146, 0.05, 2, 0.3, ms, { log: true, name: 'Open decay' }),
    ],
    ins: [j('c', 'Closed', 'gate', 36, 224), j('o', 'Open', 'gate', 98, 224), j('acc', 'Accent', 'gate', 36, 300)], outs: [j('out', 'Out', 'audio', 98, 300)], lights: lampRow([68], 252), texts: [],
  },
  {
    type: 'snare', name: 'Snare', colour: '#d9a9c4', family: 'drum', w: 9, blurb: 'A drum skin and rattling wires, from a tight tap to a burst of noise',
    params: [
      p('tune', 'Tune', 'knob', 36, 76, 90, 420, 185, hz, { log: true }), p('dec', 'Decay', 'knob', 98, 76, 0.04, 1.2, 0.2, ms, { log: true }),
      p('snap', 'Wires', 'knob', 36, 146, 0, 1, 0.6, pct, { name: 'Drum or wires' }), p('tone', 'Tone', 'knob', 98, 146, 0, 1, 0.5, pct),
    ],
    ins: [j('trg', 'Trigger', 'gate', 36, 224), j('acc', 'Accent', 'gate', 98, 224), j('cv', 'Tune', 'cv', 36, 300, 'Tune, one volt per octave')], outs: [j('out', 'Out', 'audio', 98, 300)], lights: lampRow([68], 252), texts: [],
  },
  {
    type: 'clap', name: 'Clap', colour: '#f2a36b', family: 'drum', w: 7, blurb: 'Many hands, not quite together, in a small room',
    params: [p('dec', 'Decay', 'knob', 52, 78, 0.04, 1.5, 0.22, ms, { log: true }), p('tone', 'Tone', 'knob', 52, 148, 400, 4000, 1150, hz, { log: true })],
    ins: [j('trg', 'Trigger', 'gate', 30, 222), j('acc', 'Accent', 'gate', 75, 222)], outs: [j('out', 'Out', 'audio', 52, 300)], lights: lampRow([52], 252), texts: [],
  },
  {
    type: 'tom', name: 'Tom', colour: '#3f3a78', family: 'drum', w: 9, blurb: 'Toms, congas and laser zaps. Patch a pitch into Tune to play it',
    params: [
      p('tune', 'Tune', 'knob', 36, 76, 40, 1200, 120, hz, { log: true }), p('dec', 'Decay', 'knob', 98, 76, 0.03, 2, 0.28, ms, { log: true }),
      p('bend', 'Bend', 'knob', 36, 146, 0, 1, 0.3, pct, { name: 'Pitch drop', colour: 'blue' }), p('skin', 'Skin', 'knob', 98, 146, 0, 1, 0.25, pct, { name: 'Noise of the skin' }),
    ],
    ins: [j('trg', 'Trigger', 'gate', 36, 224), j('acc', 'Accent', 'gate', 98, 224), j('cv', 'Tune', 'cv', 36, 300, 'Tune, one volt per octave')], outs: [j('out', 'Out', 'audio', 98, 300)], lights: lampRow([68], 252), texts: [],
  },
  {
    type: 'quant', name: 'Quantiser', colour: '#4fa39a', family: 'time', w: 9, blurb: 'Moves any voltage to the nearest note of a scale. Random voltages become tunes',
    params: [
      p('scale', 'Scale', 'knob', 36, 80, 0, SCALES.length - 1, 1, (v) => SCALES[Math.round(v)].name, { whole: true, colour: 'cream' }), p('root', 'Key', 'knob', 98, 80, 0, 11, 0, (v) => NOTES[Math.round(v)], { whole: true, colour: 'cream' }),
      p('range', 'Range', 'knob', 36, 152, 0, 1, 1, pct, { name: 'How much of the voltage counts' }), p('oct', 'Octave', 'knob', 98, 152, -3, 3, 0, (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, { whole: true }),
    ],
    ins: [j('in', 'In', 'cv', 36, 232), j('trg', 'Hold', 'gate', 98, 232, 'When to take a new note. All the time if empty')], outs: [j('cv', 'Pitch', 'cv', 36, 304), j('trg', 'New', 'gate', 98, 304, 'A pulse at every new note')], lights: lampRow([68], 268), texts: [],
  },
  {
    type: 'keys', name: 'MIDI notes', colour: '#4b63b8', family: 'time', w: 8, blurb: 'Play the rack from a MIDI keyboard',
    params: [p('oct', 'Octave', 'knob', 60, 80, -4, 4, 0, (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, { whole: true, colour: 'cream' }), p('glide', 'Glide', 'small', 60, 146, 0, 1, 0, pct)],
    ins: [], outs: [j('cv', 'Pitch', 'cv', 34, 226), j('gate', 'Gate', 'gate', 86, 226), j('vel', 'Velocity', 'cv', 34, 300, 'How hard the key was struck'), j('mod', 'Mod', 'cv', 86, 300, 'Modulation wheel')], lights: lampRow([60], 46), texts: [],
  },
  {
    type: 'echo', name: 'Tape echo', colour: '#2a6a38', family: 'space', w: 12, blurb: 'Repeats on worn tape. Above 100% feedback it takes off by itself',
    params: [
      p('time', 'Time', 'big', 50, 84, 30, 1500, 420, (v) => `${Math.round(v)} ms`, { log: true, colour: 'cream' }), p('beat', 'Beats', 'knob', 130, 76, 3, 9, 5, (v) => RATES[Math.round(v)].name, { whole: true, name: 'Time when locked to the tempo' }),
      sw('sync', 'Follow', 134, 142, ['Time', 'Tempo'], 1), p('fb', 'Feedback', 'knob', 42, 160, 0, 1.2, 0.5, pct, { colour: 'red' }), p('tone', 'Tone', 'small', 90, 170, 800, 10000, 4500, hz, { log: true }),
      p('wow', 'Wow', 'small', 90, 217, 0, 1, 0.3, pct, { name: 'Wow and flutter' }), p('mix', 'Mix', 'small', 140, 217, 0, 1, 0.35, pct, { name: 'Dry or echo' }),
    ],
    ins: [j('fb', 'Feed', 'cv', 38, 252, 'Feedback'), j('time', 'Time', 'cv', 90, 282, 'Time, one volt per octave'), j('in', 'In', 'audio', 38, OUT)], outs: [j('wet', 'Echo', 'audio', 90, 330, 'Only the echo'), j('out', 'Out', 'audio', 142, OUT)], lights: lampRow([142], 270), texts: [],
  },
  {
    type: 'spring', name: 'Spring reverb', colour: '#c9c06a', family: 'space', w: 10, blurb: 'Three springs in a tank. Send a pulse into Kick to thump it',
    params: [p('dec', 'Decay', 'big', 50, 86, 0, 1, 0.55, pct, { colour: 'cream' }), p('tone', 'Tone', 'knob', 114, 76, 0, 1, 0.6, pct), p('mix', 'Mix', 'knob', 114, 146, 0, 1, 0.35, pct, { name: 'Dry or reverb' })],
    ins: [j('in', 'In', 'audio', 40, 256), j('kick', 'Kick', 'gate', 110, 256, 'Thumps the tank')], outs: [j('l', 'Left', 'audio', 40, OUT), j('r', 'Right', 'audio', 110, OUT)], lights: [], texts: [],
  },
  {
    type: 'phaser', name: 'Phaser', colour: '#84489b', family: 'space', w: 9, blurb: 'A slow sweep through six stages, a little different on each side',
    params: [p('rate', 'Rate', 'big', 46, 84, 0.03, 6, 0.2, hz, { log: true, colour: 'blue' }), p('depth', 'Depth', 'knob', 106, 76, 0, 1, 0.8, pct), p('fb', 'Feedback', 'knob', 102, 148, 0, 0.92, 0.55, pct), p('mix', 'Mix', 'knob', 38, 156, 0, 1, 1, pct, { name: 'Dry or phased' })],
    ins: [j('in', 'In', 'audio', 36, 244), j('cv', 'Rate', 'cv', 100, 244, 'Rate, one volt per octave')], outs: [j('l', 'Left', 'audio', 36, OUT), j('r', 'Right', 'audio', 100, OUT)], lights: [], texts: [],
  },
  {
    type: 'out', name: 'Output', colour: '#42291b', family: 'shape', w: 11, blurb: 'To your speakers. Without this you hear nothing',
    params: [p('lvl', 'Volume', 'big', 82, 204, 0, 1, 0.6, pct, { colour: 'red' })],
    ins: [j('l', 'Left', 'audio', 48, 300, 'Left, or both sides if Right is empty'), j('r', 'Right', 'audio', 116, 300)], outs: [], lights: [], texts: [],
  },
];

/** Clock rates in quarter notes. */
export const RATES: readonly { name: string; beats: number }[] = [
  { name: '4 bars', beats: 16 }, { name: '2 bars', beats: 8 }, { name: '1 bar', beats: 4 }, { name: '1/2', beats: 2 }, { name: '1/4', beats: 1 },
  { name: '1/8 dotted', beats: 0.75 }, { name: '1/8', beats: 0.5 }, { name: '1/8 triplet', beats: 1 / 3 }, { name: '1/16', beats: 0.25 }, { name: '1/32', beats: 0.125 },
];

/** Red, green and blue as light, from 0 to 1. */
const light = (hex: string) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const brightness = (hex: string) => { const [r, g, b] = light(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Lettering is dark on light panels and light on dark ones. */
export const DARK_INK = '#17191b', LIGHT_INK = '#f3eee0';
export const inkOn = (hex: string) => brightness(hex) > 0.2 ? DARK_INK : LIGHT_INK;

export const MODULE = new Map(MODULES.map((m) => [m.type, m]));
export const MAX_MODULES = 64;

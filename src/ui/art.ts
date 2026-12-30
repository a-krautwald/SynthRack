import { DARK_INK, HEIGHT, inkOn, LIGHT_INK, UNIT, type ModuleDef } from '../engine/defs.ts';
import { Noise } from '../engine/dsp.ts';

/** Puts a module's own colour on something: its panel, or its place on the shelf. */
export function paint(e: HTMLElement, d: ModuleDef) {
  const ink = inkOn(d.colour);
  e.classList.toggle('bright', ink === DARK_INK);
  for (const [k, v] of [['--base', d.colour], ['--print', ink], ['--plate', ink], ['--plateink', ink === DARK_INK ? LIGHT_INK : DARK_INK]]) e.style.setProperty(k, v);
}

const f = (n: number) => n.toFixed(1);
const wave = (from: number, to: number, y: (t: number) => number) => { let d = ''; for (let i = 0; i <= 60; i++) d += `${i ? 'L' : 'M'}${f(from + (to - from) * i / 60)} ${f(y(i / 60))}`; return `<path d="${d}"/>`; };
const rings = (x: number, y: number, rs: number[]) => rs.map((r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
const faint = (s: string) => `<g class="faint">${s}</g>`;
const specks = () => { const n = new Noise(77), r = () => (n.next() + 1) / 2; let s = ''; for (let i = 0; i < 150; i++) s += `<circle cx="${f(6 + r() * 123)}" cy="${f(350 - r() ** 2 * 300)}" r="${f(0.6 + r() * 1.5)}"/>`; return `<g class="solid">${s}</g>`; };
const clockFace = Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6, q = i % 3 ? 46 : 40; return `M${f(60 + q * Math.sin(a))} ${f(110 - q * Math.cos(a))}L${f(60 + 52 * Math.sin(a))} ${f(110 - 52 * Math.cos(a))}`; }).join('');

/** What is printed on each panel. The faint ones lie behind the controls. */
const DRAWINGS: Record<string, string> = {
  // The face of acid house
  seq: '<circle cx="112" cy="92" r="23"/><g class="solid"><ellipse cx="104.500" cy="85" rx="3" ry="6"/><ellipse cx="119.500" cy="85" rx="3" ry="6"/></g><path d="M97.500 97 Q112 117 126.500 97 M95.500 95.500 L99.500 98.500 M128.500 95.500 L124.500 98.500"/>',
  trig: '<path class="solid" d="M206 262 L190 292 L201 292 L195 316 L215 284 L203 284 L212 262 Z"/>',
  clock: faint(`${rings(60, 110, [56])}<path d="${clockFace}"/>`),
  lfo: faint(wave(0, 135, (t) => 154 + 30 * Math.sin(t * Math.PI * 4)) + wave(0, 135, (t) => 154 + 18 * Math.sin(t * Math.PI * 4))),
  vco: faint(rings(118, 84, [44, 56, 70, 86, 104])),
  ladder: faint(`<path d="M42 360 L66 34 M102 360 L112 34 ${Array.from({ length: 11 }, (_, i) => { const t = (i + 0.5) / 11, y = 360 - 326 * t; return `M${f(42 + 24 * t)} ${f(y)}L${f(102 + 10 * t)} ${f(y)}`; }).join('')}"/>`),
  svf: faint(`<path d="M0 190 H62 C82 190 84 130 92 130 C102 130 104 214 150 246"/><path d="M0 246 C46 214 52 130 60 130 C68 130 72 190 92 190 H150"/>`),
  env: faint('<path d="M8 186 L34 50 L56 118 H86 L112 186 Z"/>'),
  vca: faint('<path d="M18 48 L18 268 L108 158 Z"/>'),
  mix: faint(`${[1, 2, 3, 4].map((n) => `<path d="M34 ${30 + n * 50} H126"/>`).join('')}<path d="M126 80 V304 H95 M106 298 L96 304 L106 310"/>`),
  att: faint([1, 2, 3].map((n) => { const y = 32 + n * 88; return `<path d="M30 ${y} C30 ${y - 66} 90 ${y - 66} 90 ${y} M84 ${y - 26} L90 ${y - 16} L96 ${y - 26}"/>`; }).join('')),
  noise: faint(specks()),
  fold: faint(`<path d="M0 262 L20 180 L32 222 L48 130 L60 176 L72 130 L88 222 L100 180 L120 262"/><path d="M0 282 L20 200 L32 242 L48 150 L60 196 L72 150 L88 242 L100 200 L120 282"/>`),
  ring: faint(rings(38, 266, [30, 25]) + rings(67, 266, [30, 25])),
  drive: faint('<path d="M60 268 C18 262 14 214 38 178 C40 196 50 200 52 192 C44 150 66 128 74 104 C76 140 108 172 106 214 C105 246 90 264 60 268 Z M60 262 C42 254 44 230 60 212 C62 226 80 232 76 248 C74 256 68 261 60 262 Z"/>'),
  kick: faint(rings(68, 112, [22, 40, 58, 63]) + '<path d="M22 168 L10 196 M114 168 L126 196"/>'),
  hat: faint('<path d="M8 176 C40 160 96 160 128 176 C96 184 40 184 8 176 Z M8 196 C40 186 96 186 128 196 C96 212 40 212 8 196 Z M68 40 V164 M68 211 V345 M68 330 L40 350 M68 330 L96 350"/>'),
  out: '<path class="solid" d="M66 134 h8 l10 -9 v28 l-10 -9 h-8 Z"/><path d="M90 132 Q95 139 90 146 M96 127 Q105 139 96 151"/>',
};
export function drawing(d: ModuleDef): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'drawing'); s.setAttribute('width', String(d.w * UNIT)); s.setAttribute('height', String(HEIGHT)); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = DRAWINGS[d.type] ?? '';
  return s;
}

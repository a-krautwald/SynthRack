export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export function button(text: string, key = '', cls = ''): HTMLButtonElement {
  const b = el('button', `btn ${cls}`); b.type = 'button';
  b.append(el('span', '', text));
  if (key) b.append(el('kbd', '', key));
  return b;
}
export const place = (e: HTMLElement, x: number, y: number) => { e.style.left = `${x}px`; e.style.top = `${y}px`; return e; };

/** How much of the window the strips along the top cover. */
export const covered = () => document.querySelector('.head-room')?.getBoundingClientRect().height ?? 0;

/** One small label that follows whatever the pointer or the keyboard is on. */
const tipBox = el('div', 'tip'); tipBox.hidden = true;
export const mountTip = () => document.body.append(tipBox);
export function tip(at: Element | null, text = '') {
  tipBox.hidden = !at; if (!at) return;
  tipBox.textContent = text;
  const r = at.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  tipBox.style.left = `${Math.min(innerWidth - w - 4, Math.max(4, r.left + r.width / 2 - w / 2))}px`;
  tipBox.style.top = `${r.top - h - 7 < 4 ? r.bottom + 7 : r.top - h - 7}px`;
}

/** The label at the start of an MP3 file. */
export function id3(title: string, bpm: number): Uint8Array<ArrayBuffer> {
  const utf16 = (t: string) => { const b = new Uint8Array(2 + t.length * 2), v = new DataView(b.buffer); b[0] = 0xff; b[1] = 0xfe; for (let i = 0; i < t.length; i++) v.setUint16(2 + i * 2, t.charCodeAt(i), true); return b; };
  const ascii = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
  const frame = (id: string, ...body: Uint8Array[]) => {
    const n = body.reduce((s, x) => s + x.length, 0), b = new Uint8Array(10 + n); b.set(ascii(id)); new DataView(b.buffer).setUint32(4, n);
    let at = 10; for (const x of body) { b.set(x, at); at += x.length; } return b;
  };
  const text = (id: string, t?: string) => t ? [frame(id, Uint8Array.of(1), utf16(t))] : [];
  const f = [...text('TIT2', title), ...text('TBPM', String(Math.round(bpm))), ...text('TSSE', 'SynthRack, LAME')];
  const size = f.reduce((s, x) => s + x.length, 0), out = new Uint8Array(10 + size);
  out.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  let at = 10; for (const x of f) { out.set(x, at); at += x.length; }
  return out;
}

/** Stretches of our own 24-bit WAV, back to numbers. */
export function unpack(b: Uint8Array): [Float32Array, Float32Array] {
  const n = Math.floor(b.length / 6), L = new Float32Array(n), R = new Float32Array(n);
  const at = (i: number) => ((b[i] | b[i + 1] << 8 | b[i + 2] << 16) << 8 >> 8) / 8388607;
  for (let i = 0; i < n; i++) { L[i] = at(i * 6); R[i] = at(i * 6 + 3); }
  return [L, R];
}

import { createMp3Encoder } from 'wasm-media-encoders';
import { id3, unpack } from './mp3.ts';

export interface Order { wav: Blob; rate: number; title: string; bpm: number }
export type Answer = { done: number } | { blob: Blob } | { error: string };
const post = (m: Answer) => (self as unknown as { postMessage(m: Answer): void }).postMessage(m);
/** One second at a time, so that a long recording never has to fit in memory. */
self.onmessage = async (e: MessageEvent<Order>) => {
  try {
    const { wav, rate, title, bpm } = e.data, mp3 = await createMp3Encoder(), parts: BlobPart[] = [id3(title, bpm)], piece = rate * 6;
    mp3.configure({ sampleRate: rate as 48000, channels: 2, bitrate: 320 });
    for (let at = 44, n = 0; at < wav.size; at += piece, n++) { parts.push(mp3.encode(unpack(new Uint8Array(await wav.slice(at, at + piece).arrayBuffer()))).slice()); if (n % 5 === 0) post({ done: at / wav.size }); }
    parts.push(mp3.finalize().slice()); post({ blob: new Blob(parts, { type: 'audio/mpeg' }) });
  } catch (x) { post({ error: x instanceof Error ? x.message : String(x) }); }
};

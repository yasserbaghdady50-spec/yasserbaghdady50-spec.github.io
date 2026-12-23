// File formats: WAV (also above 4 GB), MP3 tags with chapters, ZIP.
import { Mp3Encoder } from '../../vendor/lamejs.js';
const te = new TextEncoder();
const view = (n) => { const u = new Uint8Array(n); return [u, new DataView(u.buffer)]; };
const str = (u, p, s) => { for (let i = 0; i < s.length; i++) u[p + i] = s.charCodeAt(i); };

export function wavHeader(rate, bits, samples) {
  const data = samples * bits / 8, big = data > 0xffffff00, [u, d] = view(big ? 80 : 44); let p = 12;
  str(u, 0, big ? 'RF64' : 'RIFF'); d.setUint32(4, big ? 0xffffffff : data + 36, true); str(u, 8, 'WAVE');
  if (big) { str(u, 12, 'ds64'); d.setUint32(16, 28, true); d.setBigUint64(20, BigInt(data + 72), true); d.setBigUint64(28, BigInt(data), true); d.setBigUint64(36, BigInt(samples), true); p = 48; }
  str(u, p, 'fmt '); d.setUint32(p + 4, 16, true); d.setUint16(p + 8, 1, true); d.setUint16(p + 10, 1, true); d.setUint32(p + 12, rate, true); d.setUint32(p + 16, rate * bits / 8, true); d.setUint16(p + 20, bits / 8, true); d.setUint16(p + 22, bits, true);
  str(u, p + 24, 'data'); d.setUint32(p + 28, big ? 0xffffffff : data, true); return u.subarray(0, p + 32);
}
export function pcmBytes(f, bits) {
  if (bits === 24) { const u = new Uint8Array(f.length * 3); for (let i = 0, p = 0; i < f.length; i++) { const v = Math.max(-8388608, Math.min(8388607, Math.round(f[i] * 8388607))); u[p++] = v; u[p++] = v >> 8; u[p++] = v >> 16; } return u; }
  const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = f[i] * 32767; o[i] = Math.max(-32768, Math.min(32767, Math.round(v ? v + Math.random() - Math.random() : 0))); } return new Uint8Array(o.buffer);
}
export class Mp3 {
  constructor(kbps = 192, rate = 48000) { this.e = new Mp3Encoder(1, rate, kbps); this.rest = new Int16Array(0); this.k = kbps; }
  push(f) { const p = new Int16Array(pcmBytes(f, 16).buffer), x = new Int16Array(this.rest.length + p.length); x.set(this.rest); x.set(p, this.rest.length); const out = []; let i = 0; for (; i + 1152 <= x.length; i += 1152) { const b = this.e.encodeBuffer(x.subarray(i, i + 1152)); if (b.length) out.push(new Uint8Array(b)); } this.rest = x.slice(i); return join(out); }
  flush() { const out = []; if (this.rest.length) { const x = new Int16Array(1152); x.set(this.rest); const b = this.e.encodeBuffer(x); if (b.length) out.push(new Uint8Array(b)); } const b = this.e.flush(); if (b.length) out.push(new Uint8Array(b)); return join(out); }
}
export function join(a) { let n = 0; for (const x of a) n += x.length; const u = new Uint8Array(n); n = 0; for (const x of a) { u.set(x, n); n += x.length; } return u; }

/** ID3v2.3 tag. chapters: [{title, s, e}] in seconds. */
export function id3(t) {
  const u16 = (s) => { const u = new Uint8Array(2 + s.length * 2); u[0] = 255; u[1] = 254; for (let i = 0; i < s.length; i++) { u[2 + i * 2] = s.charCodeAt(i); u[3 + i * 2] = s.charCodeAt(i) >> 8; } return u; };
  const frame = (id, b) => { const [u, d] = view(10 + b.length); str(u, 0, id); d.setUint32(4, b.length); u.set(b, 10); return u; }, text = (id, s) => frame(id, join([new Uint8Array([1]), u16(String(s))])), f = [];
  if (t.title) f.push(text('TIT2', t.title)); if (t.artist) { f.push(text('TPE1', t.artist)); f.push(text('TPE2', t.artist)); } if (t.album) f.push(text('TALB', t.album)); if (t.track) f.push(text('TRCK', t.track)); if (t.year) f.push(text('TYER', t.year)); f.push(text('TCON', 'القرآن الكريم')); f.push(text('TLAN', 'ara'));
  if (t.chapters) {
    const ids = t.chapters.map((_, i) => 'c' + i); f.push(frame('CTOC', join([te.encode('toc\0'), new Uint8Array([3, Math.min(255, ids.length)]), ...ids.slice(0, 255).map((i) => te.encode(i + '\0'))])));
    t.chapters.slice(0, 255).forEach((c, i) => { const [u, d] = view(16); d.setUint32(0, Math.round(c.s * 1000)); d.setUint32(4, Math.round(c.e * 1000)); d.setUint32(8, 0xffffffff); d.setUint32(12, 0xffffffff); f.push(frame('CHAP', join([te.encode(ids[i] + '\0'), u, text('TIT2', c.title)]))); });
  }
  const b = join(f), n = b.length, h = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]); return join([h, b]);
}

const CT = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CT[i] = c >>> 0; }
export const crc32 = (u, c = 0) => { c = ~c >>> 0; for (let i = 0; i < u.length; i++) c = CT[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** ZIP without packing (sound is already small). Files are written one after another, so memory stays low. */
export class Zip {
  constructor(write) { this.w = write; this.p = 0; this.dir = []; }
  async add(name, parts) { // parts: array of Uint8Array or Blob
    const nm = te.encode(name); let crc = 0, size = 0; const bufs = [];
    for (const x of parts) { const u = x instanceof Uint8Array ? x : new Uint8Array(await x.arrayBuffer()); crc = crc32(u, crc); size += u.length; bufs.push(u); }
    if (this.p + size > 0xfff00000) throw new Error('zip-too-big');
    const [h, d] = view(30 + nm.length); d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true); d.setUint16(6, 0x800, true); d.setUint16(12, 0x5c97, true); d.setUint32(14, crc, true); d.setUint32(18, size, true); d.setUint32(22, size, true); d.setUint16(26, nm.length, true); h.set(nm, 30);
    this.dir.push({ nm, crc, size, at: this.p }); await this.w(h); this.p += h.length; for (const u of bufs) { await this.w(u); this.p += u.length; }
  }
  async end() { const at = this.p; for (const f of this.dir) { const [h, d] = view(46 + f.nm.length); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x5c97, true); d.setUint32(16, f.crc, true); d.setUint32(20, f.size, true); d.setUint32(24, f.size, true); d.setUint16(28, f.nm.length, true); d.setUint32(42, f.at, true); h.set(f.nm, 46); await this.w(h); this.p += h.length; } const [e, d] = view(22); d.setUint32(0, 0x06054b50, true); d.setUint16(8, this.dir.length, true); d.setUint16(10, this.dir.length, true); d.setUint32(12, this.p - at, true); d.setUint32(16, at, true); await this.w(e); }
}
/** Read a ZIP made by this tool: gives {name, blob} one by one. */
export async function unzip(blob) {
  const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer()); let i = tail.length - 22; while (i >= 0 && !(tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6)) i--; if (i < 0) throw new Error('not a zip');
  const d = new DataView(tail.buffer, i), n = d.getUint16(10, true), size = d.getUint32(12, true), at = d.getUint32(16, true), c = new Uint8Array(await blob.slice(at, at + size).arrayBuffer()), v = new DataView(c.buffer), td = new TextDecoder(), out = []; let p = 0;
  for (let k = 0; k < n; k++) { const len = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), o = v.getUint32(p + 42, true), m = v.getUint16(p + 10, true), name = td.decode(c.subarray(p + 46, p + 46 + nl)); const lh = new DataView(await blob.slice(o, o + 30).arrayBuffer()), s = o + 30 + lh.getUint16(26, true) + lh.getUint16(28, true); if (m === 0 && !name.includes('..')) out.push({ name, blob: blob.slice(s, s + len) }); p += 46 + nl + xl + cl; }
  return out;
}

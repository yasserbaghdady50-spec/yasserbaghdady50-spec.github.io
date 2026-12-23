// Lossless audio (FLAC) for one channel, written for this tool.
// Every frame stands alone and carries its own check sum, so a recording that is cut
// at any moment (closed tab, empty battery) can still be read up to the last saved second.

const CRC8 = new Uint8Array(256), CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let a = i, b = i << 8;
  for (let j = 0; j < 8; j++) { a = a & 0x80 ? (a << 1) ^ 0x07 : a << 1; b = b & 0x8000 ? (b << 1) ^ 0x8005 : b << 1; }
  CRC8[i] = a & 255; CRC16[i] = b & 0xffff;
}
const crc8 = (u, a, b) => { let c = 0; for (let i = a; i < b; i++) c = CRC8[c ^ u[i]]; return c; };
const crc16 = (u, a, b) => { let c = 0; for (let i = a; i < b; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ u[i]]; return c; };

class Bits {
  constructor(n) { this.u = new Uint8Array(n); this.p = 0; this.acc = 0; this.n = 0; }
  put(v, bits) { // bits <= 32
    if (bits > 16) { this.put(v >>> 16, bits - 16); v &= 0xffff; bits = 16; }
    if (!bits) return;
    this.acc = (this.acc << bits) | (v & ((1 << bits) - 1)); this.n += bits;
    while (this.n >= 8) { this.n -= 8; this.u[this.p++] = this.acc >>> this.n; }
    this.acc &= (1 << this.n) - 1;
  }
  unary(q) { while (q >= 16) { this.put(0, 16); q -= 16; } this.put(1, q + 1); }
  align() { if (this.n) this.put(0, 8 - this.n); }
}

const RATE = { 48000: 10, 44100: 9, 32000: 8, 24000: 7, 22050: 6, 16000: 5, 96000: 11 };

function utf8num(w, v) { // up to 36 bits, FLAC style
  if (v < 0x80) return w.put(v, 8);
  let n = v < 0x800 ? 2 : v < 0x10000 ? 3 : v < 0x200000 ? 4 : v < 0x4000000 ? 5 : v < 0x80000000 ? 6 : 7;
  const part = []; let x = v;
  for (let i = 1; i < n; i++) { part.unshift(0x80 | (x % 64)); x = Math.floor(x / 64); }
  w.put(n === 7 ? 0xfe : ((0xff << (8 - n)) & 0xff) | x, 8);
  for (const b of part) w.put(b, 8);
}

/** Encode Int32 samples (already inside the chosen bit depth) as one frame. */
export function encodeFrame(x, first, rate, bits) {
  const n = x.length, w = new Bits(n * 4 + 64);
  w.put(0xfff9, 16); w.put(7, 4); w.put(RATE[rate] || 0, 4); w.put(0, 4); w.put(bits === 24 ? 6 : 4, 3); w.put(0, 1);
  utf8num(w, first); w.put(n - 1, 16); w.align();
  w.put(crc8(w.u, 0, w.p), 8);
  const head = w.p;

  let same = true; for (let i = 1; i < n; i++) if (x[i] !== x[0]) { same = false; break; }
  if (same) { w.put(0, 8); w.put(x[0] & (bits === 24 ? 0xffffff : 0xffff), bits); } else {
    // choose the best of the five fixed predictors
    let best = 0, sum = [0, 0, 0, 0, 0], a = 0, b = 0, c = 0, d = 0;
    for (let i = 0; i < n; i++) {
      const e0 = x[i], e1 = e0 - a, e2 = e1 - b, e3 = e2 - c, e4 = e3 - d; a = e0; b = e1; c = e2; d = e3;
      if (i >= 4) { sum[0] += Math.abs(e0); sum[1] += Math.abs(e1); sum[2] += Math.abs(e2); sum[3] += Math.abs(e3); sum[4] += Math.abs(e4); }
    }
    if (n <= 4) best = 0; else for (let o = 1; o < 5; o++) if (sum[o] < sum[best]) best = o;
    const r = new Uint32Array(n);
    for (let i = best; i < n; i++) {
      let e;
      switch (best) {
        case 0: e = x[i]; break;
        case 1: e = x[i] - x[i - 1]; break;
        case 2: e = x[i] - 2 * x[i - 1] + x[i - 2]; break;
        case 3: e = x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]; break;
        default: e = x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
      }
      r[i] = e >= 0 ? e * 2 : -e * 2 - 1;
    }
    let po = 0; while (po < 5 && !(n & ((1 << (po + 1)) - 1)) && (n >> (po + 1)) > 32) po++;
    const parts = 1 << po, len = n >> po, ks = new Uint8Array(parts); let cost = 0, big = false;
    for (let p = 0; p < parts; p++) {
      const s = p ? p * len : best, e = (p + 1) * len; let t = 0; for (let i = s; i < e; i++) t += r[i];
      const m = t / Math.max(1, e - s); let k = m < 1 ? 0 : Math.min(30, Math.floor(Math.log2(m)));
      let bk = k, bc = Infinity;
      for (let q = Math.max(0, k - 1); q <= Math.min(30, k + 1); q++) { let g = (e - s) * (q + 1); const dv = 2 ** q; for (let i = s; i < e; i++) g += Math.floor(r[i] / dv); if (g < bc) { bc = g; bk = q; } }
      ks[p] = bk; cost += bc; if (bk > 14) big = true;
    }
    if (cost + best * bits + 64 >= n * bits) { w.put(2, 8); for (let i = 0; i < n; i++) w.put(x[i] & (bits === 24 ? 0xffffff : 0xffff), bits); } else {
      w.put((8 | best) << 1, 8);
      for (let i = 0; i < best; i++) w.put(x[i] & (bits === 24 ? 0xffffff : 0xffff), bits);
      w.put(big ? 1 : 0, 2); w.put(po, 4);
      for (let p = 0; p < parts; p++) {
        const k = ks[p], s = p ? p * len : best, e = (p + 1) * len; w.put(k, big ? 5 : 4);
        for (let i = s; i < e; i++) { const v = r[i]; w.unary(k ? v >>> k : v); if (k) w.put(k === 32 ? v : v & (2 ** k - 1), k); }
      }
    }
  }
  w.align(); void head;
  const c = crc16(w.u, 0, w.p); w.put(c, 16);
  return w.u.slice(0, w.p);
}

class Reader {
  constructor(u, p) { this.u = u; this.p = p; this.b = 0; }
  bit() { const v = (this.u[this.p] >> (7 - this.b)) & 1; if (++this.b === 8) { this.b = 0; this.p++; } return v; }
  get(n) { let v = 0; while (n > 0) { const free = 8 - this.b, t = Math.min(free, n); v = v * (1 << t) + ((this.u[this.p] >> (free - t)) & ((1 << t) - 1)); this.b += t; if (this.b === 8) { this.b = 0; this.p++; } n -= t; } return v; }
  sget(n) { const v = this.get(n), h = 2 ** (n - 1); return v >= h ? v - 2 * h : v; }
  unary() {
    let q = 0;
    for (;;) {
      if (this.p >= this.u.length) throw new Error('flac: short data');
      const rest = (this.u[this.p] << this.b) & 0xff;
      if (rest) { const z = Math.clz32(rest) - 24; q += z; this.b += z + 1; if (this.b >= 8) { this.b -= 8; this.p++; } return q; }
      q += 8 - this.b; this.b = 0; this.p++;
    }
  }
  align() { if (this.b) { this.b = 0; this.p++; } }
}

/** Decode one frame at offset p. Throws when the check sum is wrong. */
export function decodeFrame(u, p) {
  const r = new Reader(u, p);
  if (r.get(16) !== 0xfff9) throw new Error('flac: no frame here');
  r.get(4); r.get(4); r.get(4); const bits = r.get(3) === 6 ? 24 : 16; r.get(1);
  let b = r.get(8), first = b;
  if (b & 0x80) { let n = 0; while (b & (0x80 >> n)) n++; first = n === 7 ? 0 : b & (0x7f >> n); for (let i = 1; i < n; i++) first = first * 64 + (r.get(8) & 63); }
  const n = r.get(16) + 1; r.get(8);
  const x = new Int32Array(n), type = r.get(8) >> 1;
  if (type === 0) x.fill(r.sget(bits));
  else if (type === 1) for (let i = 0; i < n; i++) x[i] = r.sget(bits);
  else {
    const o = type & 7; for (let i = 0; i < o; i++) x[i] = r.sget(bits);
    const big = r.get(2), po = r.get(4), len = n >> po;
    for (let q = 0; q < 1 << po; q++) {
      const k = r.get(big ? 5 : 4), e = (q + 1) * len;
      for (let i = q ? q * len : o; i < e; i++) { const v = r.unary() * 2 ** k + (k ? r.get(k) : 0); x[i] = v % 2 ? -(v + 1) / 2 : v / 2; }
    }
    if (o === 1) for (let i = 1; i < n; i++) x[i] += x[i - 1];
    else if (o === 2) for (let i = 2; i < n; i++) x[i] += 2 * x[i - 1] - x[i - 2];
    else if (o === 3) for (let i = 3; i < n; i++) x[i] += 3 * x[i - 1] - 3 * x[i - 2] + x[i - 3];
    else if (o === 4) for (let i = 4; i < n; i++) x[i] += 4 * x[i - 1] - 6 * x[i - 2] + 4 * x[i - 3] - x[i - 4];
  }
  r.align(); const end = r.p;
  if (crc16(u, p, end) !== ((u[end] << 8) | u[end + 1])) throw new Error('flac: check sum');
  return { x, first, bits, next: end + 2 };
}

const BLOCK = 4096;
/** Float samples to integers of the chosen depth, with light dither at 16 bit. */
export function quantize(f, bits) {
  const m = bits === 24 ? 8388607 : 32767, x = new Int32Array(f.length), dither = bits === 16;
  for (let i = 0; i < f.length; i++) { let v = f[i]; v = v !== v ? 0 : v * m; if (dither && v !== 0) v += Math.random() - Math.random(); x[i] = Math.max(-m - 1, Math.min(m, Math.round(v))); }
  return x;
}
export function dequantize(x, bits) { const m = 1 / (bits === 24 ? 8388607 : 32767), f = new Float32Array(x.length); for (let i = 0; i < x.length; i++) f[i] = x[i] * m; return f; }

/** Encode a piece (any length) into frames, checking each one by decoding it again. */
export function encodeChunk(x, first, rate, bits) {
  const out = []; let size = 0;
  for (let i = 0; i < x.length; i += BLOCK) {
    const part = x.subarray(i, Math.min(x.length, i + BLOCK)), f = encodeFrame(part, first + i, rate, bits), back = decodeFrame(f, 0);
    for (let j = 0; j < part.length; j++) if (back.x[j] !== part[j]) throw new Error('flac: self check failed');
    out.push(f); size += f.length;
  }
  const u = new Uint8Array(size); let p = 0; for (const f of out) { u.set(f, p); p += f.length; } return u;
}
export function decodeChunk(u) {
  const parts = []; let p = 0, n = 0, bits = 16, first = 0;
  while (p < u.length) { const f = decodeFrame(u, p); if (!parts.length) { bits = f.bits; first = f.first; } parts.push(f.x); n += f.x.length; p = f.next; }
  const x = new Int32Array(n); p = 0; for (const a of parts) { x.set(a, p); p += a.length; } return { x, bits, first };
}

/** File header so that saved frames become a normal .flac file. */
export function flacHeader(rate, bits, total) {
  const w = new Bits(64); for (const c of 'fLaC') w.put(c.charCodeAt(0), 8);
  w.put(0x80, 8); w.put(34, 24); w.put(16, 16); w.put(BLOCK, 16); w.put(0, 24); w.put(0, 24);
  w.put(rate, 20); w.put(0, 3); w.put(bits - 1, 5); w.put(Math.floor(total / 2 ** 32), 4); w.put(total >>> 0, 32);
  for (let i = 0; i < 4; i++) w.put(0, 32);
  return w.u.slice(0, w.p);
}
/** Read a .flac file made by this tool. */
export function parseFlac(u) {
  if (u[0] !== 0x66 || u[1] !== 0x4c || u[2] !== 0x61 || u[3] !== 0x43) throw new Error('not a flac file');
  let p = 4, last = 0, rate = 48000, bits = 16;
  while (!last) { last = u[p] & 0x80; const t = u[p] & 127, n = (u[p + 1] << 16) | (u[p + 2] << 8) | u[p + 3]; p += 4; if (t === 0) { rate = (u[p + 10] << 12) | (u[p + 11] << 4) | (u[p + 12] >> 4); bits = (((u[p + 12] & 1) << 4) | (u[p + 13] >> 4)) + 1; } p += n; }
  return { rate, bits, body: u.subarray(p) };
}
export { BLOCK };

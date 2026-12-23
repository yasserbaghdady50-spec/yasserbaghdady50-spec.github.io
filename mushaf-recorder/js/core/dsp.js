// Sound tools: cleaning, loudness, limiter, room sound, sample rate change, pitch.
// All of them only edit the reciter's own recording. Nothing here makes a voice.

export const db = (p) => 10 * Math.log10(p + 1e-12);
export const amp = (d) => 10 ** (d / 20);

export class FFT {
  constructor(n) {
    this.n = n; this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2); this.r = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos(2 * Math.PI * i / n); this.s[i] = Math.sin(2 * Math.PI * i / n); }
    for (let i = 0, b = Math.log2(n); i < n; i++) { let v = 0; for (let j = 0; j < b; j++) v |= ((i >> j) & 1) << (b - 1 - j); this.r[i] = v >>> 0; }
  }
  run(re, im) {
    const { n, c, s, r } = this;
    for (let i = 0; i < n; i++) { const j = r[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let h = 1; h < n; h *= 2) {
      const st = n / (2 * h);
      for (let k = 0; k < h; k++) {
        const wr = c[k * st], wi = -s[k * st];
        for (let i = k; i < n; i += 2 * h) { const j = i + h, a = re[j] * wr - im[j] * wi, b = re[j] * wi + im[j] * wr; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; }
      }
    }
  }
}

/** Real signal version: half the work. spec() fills re/im with bands 0..N/2, back() returns the signal in x. */
export class RFFT {
  constructor(n) { this.n = n; this.h = n / 2; this.f = new FFT(this.h); this.a = new Float64Array(this.h); this.b = new Float64Array(this.h); this.c = new Float64Array(this.h + 1); this.s = new Float64Array(this.h + 1); for (let i = 0; i <= this.h; i++) { this.c[i] = Math.cos(2 * Math.PI * i / n); this.s[i] = Math.sin(2 * Math.PI * i / n); } }
  spec(x, re, im) {
    const { h, a, b, c, s } = this; for (let i = 0; i < h; i++) { a[i] = x[2 * i]; b[i] = x[2 * i + 1]; } this.f.run(a, b);
    for (let k = 0; k <= h; k++) { const i = k === h ? 0 : k, j = k ? h - k : 0, er = (a[i] + a[j]) / 2, ei = (b[i] - b[j]) / 2, or = (b[i] + b[j]) / 2, oi = (a[j] - a[i]) / 2; re[k] = er + or * c[k] + oi * s[k]; im[k] = ei + oi * c[k] - or * s[k]; }
  }
  back(re, im, x) {
    const { h, a, b, c, s } = this;
    for (let k = 0; k < h; k++) { const j = h - k, er = (re[k] + re[j]) / 2, ei = (im[k] - im[j]) / 2, dr = (re[k] - re[j]) / 2, di = (im[k] + im[j]) / 2, or = dr * c[k] - di * s[k], oi = dr * s[k] + di * c[k]; a[k] = er - oi; b[k] = -(ei + or); }
    this.f.run(a, b); for (let i = 0; i < h; i++) { x[2 * i] = a[i] / h; x[2 * i + 1] = -b[i] / h; }
  }
}

export class Biquad {
  constructor(b0, b1, b2, a1, a2) { Object.assign(this, { b0, b1, b2, a1, a2, x: 0, y: 0 }); }
  static make(type, f, rate, q = Math.SQRT1_2, gain = 0) {
    const w = 2 * Math.PI * Math.min(f, rate * 0.45) / rate, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = 10 ** (gain / 40); let b, a;
    if (type === 'hp') { b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
    else if (type === 'lp') { b = [(1 - c) / 2, 1 - c, (1 - c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
    else if (type === 'peak') { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
    else { const t = 2 * Math.sqrt(A) * al, h = type === 'hishelf' ? 1 : -1; b = [A * ((A + 1) + h * (A - 1) * c + t), -2 * h * A * ((A - 1) + h * (A + 1) * c), A * ((A + 1) + h * (A - 1) * c - t)]; a = [(A + 1) - h * (A - 1) * c + t, 2 * h * ((A - 1) - h * (A + 1) * c), (A + 1) - h * (A - 1) * c - t]; }
    return new Biquad(b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]);
  }
  run(x) { let { x: z1, y: z2 } = this; const { b0, b1, b2, a1, a2 } = this; for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; x[i] = o; } this.x = z1; this.y = z2; return x; }
}

/** Loudness by ITU-R BS.1770 (one channel, 48 kHz input), with both gates. */
export class Loudness {
  constructor() { this.f = [new Biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585), new Biquad(1, -2, 1, -1.99004745483398, 0.99007225036621)]; this.e = []; this.a = 0; this.n = 0; this.pk = 0; }
  push(x) {
    const y = Float32Array.from(x); for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > this.pk) this.pk = v; }
    this.f[0].run(y); this.f[1].run(y);
    for (let i = 0; i < y.length; i++) { this.a += y[i] * y[i]; if (++this.n === 4800) { this.e.push(this.a / 4800); this.a = 0; this.n = 0; } }
  }
  get blocks() { const o = []; for (let i = 3; i < this.e.length; i++) o.push((this.e[i] + this.e[i - 1] + this.e[i - 2] + this.e[i - 3]) / 4); return o; }
  static gate(b) {
    const L = (z) => -0.691 + 10 * Math.log10(z + 1e-15), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    let g = b.filter((z) => L(z) > -70); if (!g.length) return -Infinity;
    const t = L(mean(g)) - 10; g = g.filter((z) => L(z) > t); return L(mean(g));
  }
  get lufs() { const b = this.blocks; return b.length ? Loudness.gate(b) : (this.e.length ? -0.691 + db(this.e.reduce((s, v) => s + v, 0) / this.e.length) : -Infinity); }
}

function e1(x) { // exponential integral, good to 1e-6
  if (x <= 1) return -Math.log(x) - 0.57721566 + x * (0.99999193 - x * (0.24991055 - x * (0.05519968 - x * (0.00976004 - x * 0.00107857))));
  return Math.exp(-x) / x * (x * x + 2.334733 * x + 0.250621) / (x * x + 3.330657 * x + 1.681534);
}
const GX = new Float32Array(121 * 121); // gain table over (xi, gamma) in dB, -30..+30 with 0.5 dB steps
for (let i = 0; i < 121; i++) for (let j = 0; j < 121; j++) { const xi = 10 ** ((i / 2 - 30) / 10), g = 10 ** ((j / 2 - 30) / 10), v = Math.max(1e-6, xi / (1 + xi) * g); GX[i * 121 + j] = Math.min(1, xi / (1 + xi) * Math.exp(0.5 * e1(v))); }

export const NFFT = 2048, HOP = 512, NB = NFFT / 2 + 1;
const WIN = new Float32Array(NFFT); for (let i = 0; i < NFFT; i++) WIN[i] = Math.sin(Math.PI * (i + 0.5) / NFFT);

/** Noise picture from quiet pieces. Returns the mean power per band, or null when there is nothing to learn from. */
export function noiseProfile(pieces) {
  const f = new RFFT(NFFT), y = new Float64Array(NFFT), re = new Float64Array(NB), im = new Float64Array(NB), frames = [];
  for (const x of pieces) for (let p = 0; p + NFFT <= x.length && frames.length < 6000; p += HOP) {
    let e = 0; for (let i = 0; i < NFFT; i++) { y[i] = x[p + i] * WIN[i]; e += x[p + i] ** 2; }
    if (db(e / NFFT) < -88) continue; // digital silence teaches nothing
    f.spec(y, re, im); const m = new Float32Array(NB); for (let k = 0; k < NB; k++) m[k] = re[k] * re[k] + im[k] * im[k]; frames.push({ e, m });
  }
  if (frames.length < 6) return null;
  frames.sort((a, b) => a.e - b.e); const use = frames.slice(0, Math.max(6, Math.floor(frames.length * 0.8))), P = new Float32Array(NB);
  for (const { m } of use) for (let k = 0; k < NB; k++) P[k] += m[k] / use.length;
  const S = P.slice(); for (let k = 1; k < NB - 1; k++) S[k] = Math.max(P[k], (P[k - 1] + P[k] + P[k + 1]) / 3);
  return S;
}

/** Noise removal in short windows. It lowers the noise by at most `depth` dB and leaves strong voice untouched. */
export class Denoiser {
  constructor(profile, depth = 14) { this.p = profile; this.min = amp(-depth); this.f = new RFFT(NFFT); this.in = new Float32Array(NFFT); this.fill = NFFT - HOP; this.ola = new Float64Array(NFFT); this.old = new Float32Array(NB).fill(1); this.y = new Float64Array(NFFT); this.re = new Float64Array(NB); this.im = new Float64Array(NB); this.g = new Float32Array(NB); this.skip = NFFT - HOP; this.got = 0; this.sent = 0; }
  _frame() {
    const { y, re, im, old, g, p, ola, min } = this, L = 4.342944819;
    for (let i = 0; i < NFFT; i++) y[i] = this.in[i] * WIN[i]; this.f.spec(y, re, im);
    for (let k = 0; k < NB; k++) {
      let gm = (re[k] * re[k] + im[k] * im[k]) / (p[k] * 1.25 + 1e-12); if (gm > 1000) gm = 1000;
      let xi = 0.96 * old[k] + (gm > 1 ? 0.04 * (gm - 1) : 0); if (xi < 0.0032) xi = 0.0032;
      let i = (L * Math.log(xi) + 30) * 2 + 0.5 | 0, j = (L * Math.log(gm + 1e-12) + 30) * 2 + 0.5 | 0; i = i < 0 ? 0 : i > 120 ? 120 : i; j = j < 0 ? 0 : j > 120 ? 120 : j;
      const v = GX[i * 121 + j]; old[k] = v * v * gm; g[k] = v;
    }
    let a = g[0]; for (let k = 0; k < NB; k++) { const n = k + 1 < NB ? g[k + 1] : g[k]; let s = k > 40 ? 0.25 * a + 0.5 * g[k] + 0.25 * n : g[k]; if (s < min) s = min; a = g[k]; re[k] *= s; im[k] *= s; }
    this.f.back(re, im, y); for (let i = 0; i < NFFT; i++) ola[i] += y[i] * WIN[i] * 0.5;
  }
  push(x) {
    const out = new Float32Array(x.length + HOP); let o = 0;
    for (let i = 0; i < x.length;) {
      const n = Math.min(NFFT - this.fill, x.length - i); this.in.set(x.subarray(i, i + n), this.fill); this.fill += n; i += n;
      if (this.fill === NFFT) { this._frame(); const { ola } = this; if (this.skip > 0) this.skip -= HOP; else { for (let k = 0; k < HOP; k++) out[o + k] = ola[k]; o += HOP; } ola.copyWithin(0, HOP); ola.fill(0, NFFT - HOP); this.in.copyWithin(0, HOP); this.fill = NFFT - HOP; }
    }
    this.got += x.length; this.sent += o; return out.subarray(0, o);
  }
  flush() { const need = this.got - this.sent, t = this.push(new Float32Array(NFFT * 2)); return t.subarray(0, Math.max(0, need)); }
}

/** Any sample rate to 48 kHz, in pieces. */
export class Resampler {
  constructor(from, to = 48000) { this.r = from / to; this.T = 32; this.P = 512; this.buf = new Float32Array(this.T); this.pos = this.T; const c = Math.min(1, to / from) * 0.97, n = this.T * this.P; this.h = new Float32Array(n + this.P + 1); for (let i = 0; i <= n; i++) { const t = i / this.P - this.T / 2, w = 0.42 + 0.5 * Math.cos(2 * Math.PI * t / this.T) + 0.08 * Math.cos(4 * Math.PI * t / this.T); this.h[i] = (t ? Math.sin(Math.PI * t * c) / (Math.PI * t) : c) * w; } }
  push(x) {
    if (this.r === 1) return x;
    const b = new Float32Array(this.buf.length + x.length); b.set(this.buf); b.set(x, this.buf.length); const { T, P, h, r } = this, out = []; let p = this.pos;
    while (p + T / 2 < b.length) { const i = Math.floor(p), f = p - i; let s = 0; for (let k = 0; k < T; k++) { const u = (k + 1 - f) * P, q = u | 0, m = u - q; s += b[i - T / 2 + 1 + k] * (h[q] + (h[q + 1] - h[q]) * m); } out.push(s); p += r; }
    const cut = Math.max(0, Math.floor(p) - T / 2); this.buf = b.slice(cut); this.pos = p - cut; return Float32Array.from(out);
  }
  flush() { return this.r === 1 ? new Float32Array(0) : this.push(new Float32Array(this.T / 2)); }
}

/** Peak limiter that looks 5 ms ahead and also watches the curve between the samples. */
export class Limiter {
  constructor(ceil = -1.5) { this.c = amp(ceil); this.L = 240; this.d = new Float32Array(this.L); this.q = []; this.g = 1; this.i = 0; this.h = new Float32Array(3); this.n = 0; this.hit = 0; }
  push(x) {
    const { L, d, c, q } = this, o = new Float32Array(x.length), rel = 1 - Math.exp(-1 / (0.12 * 48000)), att = 1 - Math.exp(-4 / L);
    for (let i = 0; i < x.length; i++) {
      const v = x[i], [a, b, e] = this.h; let p = Math.abs(v);
      if (p > c * 0.7 || Math.abs(e) > c * 0.7) { const m = (9 * (b + e) - (a + v)) / 16; p = Math.max(p, Math.abs(m) * 1.02); } this.h[0] = b; this.h[1] = e; this.h[2] = v;
      const need = p > c ? c / p : 1; while (q.length && q[q.length - 1][1] >= need) q.pop(); q.push([this.n, need]); while (q[0][0] < this.n - L - 2) q.shift();
      const t = q[0][1]; this.g += (t - this.g) * (t < this.g ? att : rel); if (t < 1) this.hit++;
      const y = d[this.i] * this.g; o[i] = Math.max(-c, Math.min(c, y)); d[this.i] = v; this.i = (this.i + 1) % L; this.n++;
    }
    return o;
  }
  flush() { return this.push(new Float32Array(this.L)); }
}

/** A light room. Eight delays that feed each other, darker as they fade. */
export class Reverb {
  constructor(o) { const s = o.size, D = [1423, 1777, 1999, 2311, 2633, 2939, 3259, 3547].map((v) => Math.round(v * s) | 1); this.b = D.map((n) => new Float32Array(n)); this.p = new Uint32Array(8); this.g = D.map((n) => 10 ** (-3 * n / (o.time * 48000))); this.lp = new Float32Array(8); this.dm = o.damp; this.w = o.wet; this.pre = new Float32Array(Math.round(o.pre * 48)); this.pi = 0; this.hp = Biquad.make('hp', 220, 48000); this.tail = Math.round(o.time * 48000 * 0.8); }
  push(x) {
    const o = new Float32Array(x.length), v = new Float32Array(8), { b, p, g, lp, dm, w, pre } = this;
    for (let i = 0; i < x.length; i++) {
      const u = pre[this.pi]; pre[this.pi] = x[i]; this.pi = (this.pi + 1) % pre.length; let s = 0, y = 0;
      for (let k = 0; k < 8; k++) { const z = b[k][p[k]]; lp[k] += (z - lp[k]) * dm; v[k] = lp[k] * g[k]; s += v[k]; y += k & 1 ? -z : z; }
      s *= 0.25; for (let k = 0; k < 8; k++) { b[k][p[k]] = u + v[k] - s + 1e-20; if (++p[k] === b[k].length) p[k] = 0; } o[i] = y * 0.35;
    }
    this.hp.run(o); for (let i = 0; i < x.length; i++) o[i] = x[i] + o[i] * w; return o;
  }
  flush() { return this.push(new Float32Array(this.tail)); }
}
export const ROOMS = { none: null, room: { size: 0.45, time: 0.7, damp: 0.45, wet: 0.16, pre: 12 }, mosque: { size: 1.1, time: 1.7, damp: 0.38, wet: 0.17, pre: 28 }, grand: { size: 1.6, time: 2.8, damp: 0.33, wet: 0.2, pre: 45 } };

/** Pitch of a short piece (about 50 ms) in Hz, or 0 when there is no clear tone. */
export function pitch(x, rate) {
  const D = Math.max(1, Math.round(rate / 8000)), n = Math.floor(x.length / D), y = new Float32Array(n), r = rate / D;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < D; j++) s += x[i * D + j]; y[i] = s / D; }
  let m = 0; for (const v of y) m += v / n; for (let i = 0; i < n; i++) y[i] -= m;
  const lo = Math.floor(r / 520), hi = Math.min(Math.ceil(r / 70), n >> 1), c = new Float32Array(hi + 2); let top = 0;
  for (let l = lo; l <= hi; l++) { let a = 0, b = 0; for (let i = 0; i < n - hi; i++) { a += y[i] * y[i + l]; b += y[i] * y[i] + y[i + l] * y[i + l]; } c[l] = b > 1e-7 ? 2 * a / b : 0; if (c[l] > top) top = c[l]; }
  if (top < 0.6) return 0;
  for (let l = lo + 1; l < hi; l++) if (c[l] > top * 0.9 && c[l] >= c[l - 1] && c[l] >= c[l + 1]) { const d = c[l - 1] - 2 * c[l] + c[l + 1]; return r / (l + (d ? 0.5 * (c[l - 1] - c[l + 1]) / d : 0)); }
  return 0;
}

/** Sound level each 10 ms as bytes: level = -byte/2 dB. Second array is the peak, for drawing. */
export function envelope(x, rate) { const h = Math.round(rate / 100), n = Math.ceil(x.length / h), e = new Uint8Array(n), p = new Uint8Array(n); for (let i = 0; i < n; i++) { let s = 0, m = 0; const a = i * h, b = Math.min(x.length, a + h); for (let j = a; j < b; j++) { const v = x[j]; s += v * v; const w = v < 0 ? -v : v; if (w > m) m = w; } e[i] = Math.min(255, Math.max(0, Math.round(-2 * db(s / (b - a))))); p[i] = Math.min(255, Math.round(m * 255)); } return { e, p }; }

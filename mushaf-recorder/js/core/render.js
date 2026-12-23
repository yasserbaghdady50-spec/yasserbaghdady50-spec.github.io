// Turns the chosen pieces of the recordings into the finished sound of a surah.
// The original recordings are never changed.
import { Biquad, Denoiser, Limiter, Loudness, Resampler, Reverb, ROOMS, amp, noiseProfile } from './dsp.js';

export const RATE = 48000;
export const CLEAN = { off: 0, light: 8, medium: 14, strong: 21 };
export const TONES = { natural: [], warm: [['loshelf', 180, 1.5], ['hishelf', 6000, -1]], clear: [['peak', 280, -1.5, 0.9], ['peak', 3200, 1.8, 0.8]] };
export const DEFAULTS = { clean: 'medium', room: 'none', tone: 'natural', level: -19, ceil: -1.5, gapMin: 0.55, gapMax: 2.2, joinGap: 0.9 };

/** Put neighbouring verses of the same recording into runs, so that nothing is cut where no cut is needed. */
export function plan(segs, o) {
  const runs = [];
  for (const s of segs) {
    const r = runs[runs.length - 1], gap = r && r.take === s.take ? s.in - r.out : -1;
    if (r && gap >= -0.02 && gap <= o.gapMax) { r.segs.push(s); r.out = Math.max(r.out, s.out); } else runs.push({ take: s.take, in: s.in, out: s.out, segs: [s], natural: gap > o.gapMax });
  }
  return runs;
}

/**
 * segs: [{a, take, in, out}] seconds. src: { info(take) -> {rate, len}, read(take, from, to) -> Float32Array, quiet(take, at) -> [Float32Array] at 48 kHz source rate }.
 * onPcm gets finished 48 kHz pieces. Returns the verse times inside the finished sound.
 */
export async function render(segs, src, opt, onPcm, onStep = () => {}) {
  const o = { ...DEFAULTS, ...opt }, runs = plan(segs, o), depth = CLEAN[o.clean] || 0, meter = new Map(), CH = 2;
  const total = runs.reduce((s, r) => s + r.out - r.in, 0) || 1; let done = 0;
  const chain = async function* (r, pre, post, pass) {
    const inf = await src.info(r.take), a = Math.max(0, r.in - pre), b = Math.min(inf.len, r.out + post), rs = new Resampler(inf.rate), hp = [Biquad.make('hp', 65, RATE, 0.541), Biquad.make('hp', 65, RATE, 1.307)];
    for (let t = a; t < b - 1e-6; t += CH) { const x = Float32Array.from(rs.push(await src.read(r.take, t, Math.min(b, t + CH)))); hp[0].run(x); hp[1].run(x); done += Math.min(CH, b - t); onStep(Math.min(1, done / total / 2)); if (x.length) yield x; }
    const x = rs.flush(); if (x.length) yield x; void pass;
  };
  // first pass: how loud is each recording
  for (const r of runs) { let m = meter.get(r.take); if (!m) { m = { l: new Loudness(), d: 0 }; meter.set(r.take, m); } m.d += r.out - r.in; for await (const x of chain(r, 0, 0, 1)) m.l.push(x); }
  const all = []; for (const m of meter.values()) all.push(...m.l.blocks); const ref = all.length ? Loudness.gate(all) : -30, gain = new Map();
  for (const [t, m] of meter) { let L = m.l.lufs; if (!isFinite(L)) L = ref; if (m.d < 8 && isFinite(ref)) L = 0.85 * L + 0.15 * ref; gain.set(t, Math.max(-20, Math.min(32, o.level - L))); }

  const lim = new Limiter(o.ceil), rev = ROOMS[o.room] ? new Reverb(ROOMS[o.room]) : null, tone = (TONES[o.tone] || []).map((v) => Biquad.make(v[0], v[1], RATE, v[3] || 0.707, v[2])), times = []; let pos = 0, delay = lim.L / RATE;
  const send = async (x) => { let y = Float32Array.from(x); for (const f of tone) f.run(y); if (rev) y = rev.push(y); y = lim.push(y); if (delay > 0) { const n = Math.min(y.length, Math.round(delay * RATE)); y = y.subarray(n); delay -= n / RATE; } await onPcm(y); pos += x.length; };
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], pre = 0.14, post = 0.32, inf = await src.info(r.take), a = Math.max(0, r.in - pre), b = Math.min(inf.len, r.out + post), len = Math.round((b - a) * RATE), g = amp(gain.get(r.take));
    if (i) { const pause = Math.max(0, (r.natural ? o.gapMax * 0.7 : o.joinGap) - post - pre); await send(new Float32Array(Math.round(pause * RATE))); } else await send(new Float32Array(Math.round(0.25 * RATE)));
    const start = pos / RATE; for (const s of r.segs) times.push({ a: s.a, s: start + s.in - a, e: start + s.out - a });
    let dn = null; if (depth) { const p = noiseProfile(await src.quiet(r.take, (r.in + r.out) / 2)); if (p) dn = new Denoiser(p, depth); }
    let n = 0; const fi = Math.round(0.02 * RATE), fo = Math.round(0.15 * RATE);
    const out = async (x) => { if (n >= len) return; const y = Float32Array.from(x.subarray(0, Math.min(x.length, len - n))); for (let k = 0; k < y.length; k++) { const p = n + k; let v = g; if (p < fi) v *= p / fi; if (p > len - fo) v *= Math.max(0, (len - p) / fo) ** 1.5; y[k] *= v; } n += y.length; await send(y); };
    for await (const x of chain(r, pre, post, 2)) await out(dn ? dn.push(x) : x);
    if (dn) await out(dn.flush()); if (n < len) await send(new Float32Array(len - n));
  }
  await send(new Float32Array(Math.round(0.3 * RATE))); if (rev) { let y = lim.push(rev.flush()); await onPcm(y); pos += y.length; } await onPcm(lim.flush()); onStep(1);
  return { times, length: pos / RATE, ref, gains: [...gain], limited: lim.hit / RATE };
}

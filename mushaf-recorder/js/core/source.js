// Reads saved recordings back, a little at a time, so that a two hour surah does not fill the memory.
import * as DB from './db.js';
import { decodeChunk, dequantize } from './flac.js';
import { levels, pauses } from './segment.js';

export function source() {
  const cache = new Map(), meta = new Map(), quiets = new Map();
  const info = async (id) => { let m = meta.get(id); if (!m) { const t = await DB.get('takes', id); if (!t) throw new Error('take missing: ' + id); const list = await DB.keys('chunks', DB.chunkRange(id)); m = { t, rate: t.rate, count: list.length, starts: [], len: 0 }; meta.set(id, m); if (t.samples && t.size) m.len = t.samples / t.rate; else { let n = 0; for (let i = 0; i < list.length; i++) { const c = await DB.get('chunks', [id, i]); if (!c) break; n = c.start + c.len; } m.len = n / t.rate; } m.size = t.size; } return m; };
  const chunk = async (id, n) => {
    const k = id + ':' + n; let c = cache.get(k); if (c) { cache.delete(k); cache.set(k, c); return c; }
    const r = await DB.get('chunks', [id, n]); if (!r) return null; let f;
    try { const d = decodeChunk(new Uint8Array(r.data)); f = dequantize(d.x, d.bits); } catch { f = new Float32Array(r.len); } // a damaged second becomes silence instead of stopping everything
    c = { start: r.start, f }; cache.set(k, c); if (cache.size > 12) cache.delete(cache.keys().next().value); return c;
  };
  const find = async (id, s) => { // chunks can differ in length after a pause, so search
    const m = await info(id); let a = 0, b = m.count - 1; const guess = Math.min(b, Math.floor(s / 49152)); let g = await chunk(id, guess); if (g && s >= g.start && s < g.start + g.f.length) return guess;
    while (a <= b) { const k = (a + b) >> 1; g = await chunk(id, k); if (!g) return -1; if (s < g.start) b = k - 1; else if (s >= g.start + g.f.length) a = k + 1; else return k; } return -1;
  };
  const read = async (id, from, to) => {
    const m = await info(id), a = Math.max(0, Math.round(from * m.rate)), b = Math.min(Math.round(m.len * m.rate), Math.round(to * m.rate)), out = new Float32Array(Math.max(0, b - a)); if (!out.length) return out;
    let k = await find(id, a); while (k >= 0 && k < m.count) { const c = await chunk(id, k++); if (!c || c.start >= b) break; const s = Math.max(a, c.start), e = Math.min(b, c.start + c.f.length); if (e > s) out.set(c.f.subarray(s - c.start, e - c.start), s - a); } return out;
  };
  const env = async (id) => { const m = await info(id); if (m.env) return m.env; const h = Math.round(m.rate / 100), e = new Uint8Array(Math.ceil(m.len * 100) + 1).fill(255), p = new Uint8Array(e.length); for (let i = 0; i < m.count; i += 200) for (const c of await DB.all('chunks', DB.chunkRange(id, i, i + 199))) { const o = Math.round(c.start / h); e.set(c.e.subarray(0, e.length - o), o); p.set(c.p.subarray(0, p.length - o), o); } m.env = { e, p }; return m.env; };
  const quiet = async (id, at) => {
    const key = id + ':' + Math.floor(at / 300); if (quiets.has(key)) return quiets.get(key);
    const m = await info(id), { e } = await env(id), lv = levels(e); let g = pauses(e, lv.line, 18).map((v) => ({ a: v.s / 100 + 0.05, b: v.e / 100 - 0.05 })).filter((v) => v.b - v.a > 0.06); if (e.length && g.length < 2) { const w = []; for (let i = 0; i + 12 < e.length; i += 6) { let s = 0; for (let k = 0; k < 12; k++) s += -e[i + k] / 2; if (s / 12 > -88) w.push([s / 12, i]); } w.sort((x, y) => x[0] - y[0]); if (w.length > 20 && w[0][0] < lv.voice - 14) g = g.concat(w.slice(0, 6).map(([, i]) => ({ a: i / 100, b: i / 100 + 0.12 }))); }
    g.sort((x, y) => Math.abs((x.a + x.b) / 2 - at) - Math.abs((y.a + y.b) / 2 - at)); const out = []; let t = 0; for (const v of g) { const b = Math.min(v.b, v.a + 2); const x = await read(id, v.a, b); if (m.rate !== 48000) { out.push(stretch(x, m.rate)); } else out.push(x); t += b - v.a; if (t > 12) break; } quiets.set(key, out); return out;
  };
  return { info, read, env, quiet, forget: (id) => { meta.delete(id); for (const k of [...cache.keys()]) if (k.startsWith(id + ':')) cache.delete(k); } };
}
const stretch = (x, r) => { const n = Math.floor(x.length * 48000 / r), o = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * r / 48000, k = p | 0, f = p - k; o[i] = x[k] + ((x[k + 1] ?? x[k]) - x[k]) * f; } return o; };

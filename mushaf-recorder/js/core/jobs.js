// Work done after a recording: finding verses, checking quality, making the final files.
import * as DB from './db.js';
import { source } from './source.js';
import { levels, alignBest, align, findEnd, weight, ISTIADHA, AMEEN_W } from './segment.js';
import { render, RATE } from './render.js';
import { Mp3, wavHeader, pcmBytes, id3, join, Zip } from './files.js';
import { Loudness } from './dsp.js';

export const HEAD = -1, BISM = 0, TAIL = 1000;
export const wOf = (q, s, a) => a === HEAD ? weight(ISTIADHA) : a === BISM ? weight(q.surahs[s - 1].bism) : a >= TAIL ? AMEEN_W + (s === 1 ? 0 : 5) : weight(q.surahs[s - 1].ayahs[a - 1]);
/** The reading list of a surah, in order. */
export const items = (q, s, o = {}) => { const S = q.surahs[s - 1], l = []; if (o.head) l.push(HEAD); if (S.bism) l.push(BISM); for (let a = 1; a <= S.ayahs.length; a++) l.push(a); if (o.tail) l.push(TAIL); return l.map((a) => ({ a, w: wOf(q, s, a) })); };

export function check(e, p, s, w, lv, pace, drops = []) {
  const a = Math.floor(s.in * 100), b = Math.min(e.length, Math.ceil(s.out * 100)), f = []; let act = 0, clip = 0, sum = 0; for (let i = a; i < b; i++) { if (-e[i] / 2 >= lv.line) { act++; sum += -e[i] / 2; } if (p[i] >= 253) clip++; }
  const mean = act ? sum / act : -99, r = act / 100 / (w * pace); if (clip) f.push('clip'); if (mean < -42) f.push('low'); if (mean - lv.noise < 15) f.push('noisy'); if (s.a !== HEAD && s.a < TAIL) { if (r < 0.55) f.push('short'); else if (r > 2.1) f.push('long'); } if (drops.some((d) => d >= s.in && d <= s.out)) f.push('drop'); if (s.sure != null && s.sure < 0.55) f.push('unsure'); return f;
}

/** Cut one recording into verses and save the result. `last` is the index of the last verse that was read. */
export async function split(q, id, last, src = source()) {
  const t = await DB.get('takes', id), { e, p } = await src.env(id), lv = levels(e), r = t.rate, F = (x) => Math.round(x / r * 100), free = last == null && t.mode === 'surah' && !t.ev.some((v) => v.by === 'tap' || v.k === 'back' || v.k === 'redo'); last = last ?? t.end ?? t.i0;
  const its = t.items.map((a, i) => ({ a, i, w: wOf(q, t.s, a) })).slice(t.i0, last + 1), pins = [], skip = []; let go = 0; const goAt = [F(0)];
  for (const v of t.ev) { if (v.k === 'go') { go = F(v.t); goAt.push(go); if (v.by === 'tap') { const k = pins.findIndex((z) => z.a === t.items[v.i]); if (k >= 0) pins.splice(k, 1); pins.push({ a: t.items[v.i], f: go }); } } else if (v.k === 'back') { goAt.pop(); go = goAt[goAt.length - 1] || 0; for (let k = pins.length - 1; k >= 0; k--) if (t.items.indexOf(pins[k].a) > v.i) pins.splice(k, 1); } else if (v.k === 'redo') { const f = F(v.t); skip.push({ s: go, e: f }); const a = t.items[v.i], k = pins.findIndex((z) => z.a === a); if (k >= 0) pins.splice(k, 1); if (v.i > t.i0) pins.push({ a, f }); go = f; goAt[goAt.length - 1] = f; } }
  const tapped = pins.length > 0, core = its.filter((v) => tapped || (v.a !== HEAD && v.a < TAIL)), heads = tapped ? [] : its.filter((v) => v.a === HEAD), tails = tapped ? [] : its.filter((v) => v.a >= TAIL);
  let res = null, end = last; if (free && t.items.length - t.i0 > 1) { res = findEnd(e, t.items.slice(t.i0).map((a) => ({ a, w: wOf(q, t.s, a), rare: a >= TAIL && t.s !== 1 ? 1.5 : 0 })), last - t.i0, await DB.kv.get('pace')); if (res) { end = t.items.indexOf(res[res.length - 1].a); if (end !== t.end) await DB.put('takes', { ...t, end }); } }
  if (!res && core.length) res = its.length === 1 ? align(e, its, [], skip) : alignBest(e, core, heads, tails, pins, skip); else if (!res) res = align(e, its, [], skip); let rough = false;
  if (!res) { // not enough pauses: share the time by verse length, and ask for a check
    rough = true; let act = 0; const A = []; for (let i = 0; i < e.length; i++) { if (-e[i] / 2 >= lv.line && !skip.some((k) => i >= k.s && i < k.e)) act++; A.push(act); } if (act < 15) return { segs: [], rough, silent: true }; const W = its.reduce((s, v) => s + v.w, 0); let c = 0; res = its.map((v) => { const s = A.findIndex((x) => x > c / W * act); c += v.w; let z = A.findIndex((x) => x >= Math.min(act, c / W * act)); if (z < 0) z = A.length - 1; return { a: v.a, s, e: z, sure: 0.2 }; }); res.pace = act / W;
  }
  const pace = (res.pace || 21) / 100, drops = t.ev.filter((v) => v.k === 'drop').map((v) => v.t / r), segs = []; const ref = (await DB.kv.get('pace')) || pace;
  for (const s of res) { const g = { s: t.s, a: s.a, take: id, in: s.s / 100, out: s.e / 100, sure: +s.sure.toFixed(2), at: Date.now(), ok: false }; g.q = check(e, p, g, wOf(q, t.s, s.a), lv, segs.length + res.length > 2 ? pace : ref, drops); const old = await DB.get('segs', [g.s, g.a]); g.hist = old ? [{ take: old.take, in: old.in, out: old.out, at: old.at }, ...(old.hist || [])].filter((h, i, l) => l.findIndex((z) => z.take === h.take && z.in === h.in) === i && !(h.take === id)).slice(0, 12) : []; segs.push(g); }
  await DB.putMany('segs', segs); if (res.length > 2 && !rough) await DB.kv.set('pace', +(ref * 0.7 + pace * 0.3).toFixed(4));
  const m = t.ev.filter((v) => v.k === 'mark'); for (const v of m) { const at = v.t / r, h = segs.find((z) => at <= z.out + 0.3) || segs[segs.length - 1]; const key = `${id}-${v.t}`; if (h && !(await DB.get('marks', key))) await DB.put('marks', { id: key, take: id, t: at, s: t.s, a: h.a, done: false, at: Date.now() }); }
  return { segs, rough, lv, end };
}

export const segsOf = async (s, o = {}) => (await DB.all('segs', DB.segRange(s))).filter((g) => !g.gone && !(g.a === HEAD && o.head === false) && !(g.a >= TAIL && o.tail === false)).sort((x, y) => x.a - y.a);
export const sign = (g, o) => { const t = JSON.stringify([g.map((x) => [x.a, x.take, x.in, x.out]), o.clean, o.room, o.tone, o.level, o.gapMax, o.kbps, o.head !== false, o.tail !== false]); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + t.length.toString(36); };
const pack = (parts, type) => new Blob(parts, { type });

/** Finished sound of one surah as MP3, kept on the device for listening, sharing and the whole Mushaf file. */
export async function finish(q, s, opt, step, src = source()) {
  const g = await segsOf(s, opt); if (!g.length) throw new Error('empty'); const m = new Mp3(opt.kbps || 192), parts = []; let hold = [], n = 0; const L = new Loudness();
  const R = await render(g, src, opt, async (x) => { L.push(x); const b = m.push(x); if (b.length) { hold.push(b); n += b.length; if (n > 4e6) { parts.push(pack(hold, 'audio/mpeg')); hold = []; n = 0; } } }, step);
  hold.push(m.flush()); parts.push(pack(hold, 'audio/mpeg')); const mp3 = pack(parts, 'audio/mpeg'), row = { s, mp3, kbps: opt.kbps || 192, times: R.times.map((t) => [t.a, +t.s.toFixed(3), +t.e.toFixed(3)]), length: +R.length.toFixed(3), sig: sign(g, opt), at: Date.now(), lufs: +L.lufs.toFixed(1), full: g.filter((x) => x.a > 0 && x.a < TAIL).length === q.surahs[s - 1].ayahs.length };
  await DB.put('finals', row); return row;
}
/** WAV of one surah. */
export async function wav(s, opt, step, bits = 24, src = source()) { const g = await segsOf(s, opt), parts = []; if (!g.length) throw new Error('empty'); let n = 0; await render(g, src, opt, async (x) => { parts.push(pack([pcmBytes(x, bits)])); n += x.length; }, step); return pack([wavHeader(RATE, bits, n), ...parts], 'audio/wav'); }
/** A few verses only, for listening before the final save. */
export async function preview(g, opt, src = source()) { const o = []; const R = await render(g, src, opt, async (x) => { o.push(Float32Array.from(x)); }); const n = o.reduce((s, v) => s + v.length, 0), y = new Float32Array(n); let p = 0; for (const v of o) { y.set(v, p); p += v.length; } return { pcm: y, times: R.times }; }

const pad = (n) => String(n).padStart(3, '0');
export const nameOf = (q, s) => `${pad(s)} سورة ${q.surahs[s - 1].name}`;
export const tagOf = (q, f, who) => id3({ title: `سورة ${q.surahs[f.s - 1].name}`, artist: who, album: 'المصحف المرتل', track: `${f.s}/114`, year: new Date(f.at).getFullYear(), chapters: f.times.filter((t) => t[0] > 0 && t[0] < TAIL).slice(0, 255).map(([a, s, e]) => ({ title: `الآية ${a}`, s, e })) });
export const mp3File = (q, f, who) => pack([tagOf(q, f, who), f.mp3], 'audio/mpeg');

/** One file for everything recorded so far, with a chapter for each surah. sink: { write(Uint8Array|Blob) } */
export async function whole(q, opt, who, kind, sink, step, src = source()) {
  const list = []; for (let s = 1; s <= 114; s++) { const g = await segsOf(s, opt); if (g.length) list.push({ s, g }); } if (!list.length) throw new Error('empty'); const chapters = []; let t = 0;
  if (kind === 'mp3') {
    const fs = []; for (const [i, { s, g }] of list.entries()) { let f = await DB.get('finals', s); if (!f || f.sig !== sign(g, opt)) f = await finish(q, s, opt, (x) => step((i + x) / list.length, s), src); const len = f.mp3.size / (f.kbps * 125); chapters.push({ title: `سورة ${q.surahs[s - 1].name}`, s: t, e: t + len }); t += len; fs.push(f); step((i + 1) / list.length, s); }
    await sink.write(id3({ title: list.length === 114 ? 'المصحف كاملا' : 'ما تم تسجيله من المصحف', artist: who, album: 'المصحف المرتل', year: new Date().getFullYear(), chapters })); for (const f of fs) await sink.write(f.mp3);
  } else {
    const bits = 16, H = wavHeader(RATE, bits, 1), secs = list.reduce((a, v) => a + v.g.reduce((b, z) => b + z.out - z.in + 3, 0) + 5, 0), big = secs * RATE * bits / 8 > 4.2e9, head = big ? wavHeader(RATE, bits, 2 ** 32) : H; await sink.write(head); let n = 0;
    for (const [i, { s, g }] of list.entries()) { const a = n; await render(g, src, opt, async (x) => { n += x.length; await sink.write(pcmBytes(x, bits)); }, (x) => step((i + x) / list.length, s)); const gap = new Float32Array(RATE * 1.5); n += gap.length; await sink.write(pcmBytes(gap, bits)); chapters.push({ title: q.surahs[s - 1].name, s: a / RATE, e: n / RATE }); }
    let fix = wavHeader(RATE, bits, n); if (big && fix.length !== head.length) { fix = wavHeader(RATE, bits, 2 ** 32); const d = new DataView(fix.buffer, fix.byteOffset), data = n * bits / 8; d.setBigUint64(20, BigInt(data + 72), true); d.setBigUint64(28, BigInt(data), true); d.setBigUint64(36, BigInt(n), true); } await sink.patch(fix);
  }
  return { chapters, count: list.length };
}
/** One MP3 for each verse, packed together. */
export async function verses(q, s, opt, who, sink, step, src = source()) { const g = (await segsOf(s, opt)).filter((x) => x.a > 0 && x.a < TAIL), z = new Zip((u) => sink.write(u)); for (const [i, v] of g.entries()) { const { pcm } = await preview([v], opt, src), m = new Mp3(opt.kbps || 192); await z.add(`${pad(s)}${pad(v.a)}.mp3`, [id3({ title: `سورة ${q.surahs[s - 1].name}، الآية ${v.a}`, artist: who, album: 'المصحف المرتل' }), m.push(pcm), m.flush()]); step((i + 1) / g.length); } await z.end(); return g.length; }

/** Folder for a listening site: sounds, times and page data. */
export async function site(q, list, opt, who, pages, sink, step, src = source()) {
  const z = new Zip((u) => sink.write(u)), man = { reciter: who, updated: new Date().toISOString().slice(0, 10), surahs: [] };
  for (const [i, s] of list.entries()) { const g = await segsOf(s, opt); let f = await DB.get('finals', s); if (!f || f.sig !== sign(g, opt)) f = await finish(q, s, opt, (x) => step((i + x) / list.length), src); await z.add(`listen/audio/${pad(s)}.mp3`, [mp3File(q, f, who)]); man.surahs.push({ n: s, file: `audio/${pad(s)}.mp3`, length: f.length, times: f.times }); step((i + 1) / list.length); }
  const te = new TextEncoder(); await z.add('listen/manifest.json', [te.encode(JSON.stringify(man))]); for (const [n, u] of Object.entries(pages)) await z.add(n, [u]); await z.end(); return man;
}

/** Numbers for the progress screens. Work is measured by verse length, so a long verse counts for more. */
export async function stats(q) {
  const out = { per: new Map(), ayat: 0, w: 0, W: 0, sec: 0, ok: 0, days: {}, flags: 0 }; if (!q._w) q._w = q.surahs.map((s) => s.ayahs.map(weight)); for (const l of q._w) for (const w of l) out.W += w;
  for (const g of await DB.all('segs')) { if (g.gone) continue; let r = out.per.get(g.s); if (!r) out.per.set(g.s, r = { n: 0, ok: 0, w: 0, sec: 0, flags: 0, set: new Set() }); r.sec += g.out - g.in; out.sec += g.out - g.in; if (g.a < 1 || g.a >= TAIL) continue; const w = q._w[g.s - 1][g.a - 1]; r.n++; r.set.add(g.a); r.w += w; out.ayat++; out.w += w; if (g.ok) { r.ok++; out.ok++; } if (g.q && g.q.length) { r.flags++; out.flags++; } const d = new Date(g.at), k = `${d.getFullYear()}-${pad(d.getMonth() + 1).slice(1)}-${pad(d.getDate()).slice(1)}`; (out.days[k] ||= { n: 0, w: 0, sec: 0 }); out.days[k].n++; out.days[k].w += w; out.days[k].sec += g.out - g.in; } return out;
}
export { join };

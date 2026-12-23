// Cleaning, cutting and exporting, away from the screen thread.
import * as J from '../core/jobs.js'; import * as Y from '../core/sync.js'; import { source } from '../core/source.js'; import * as DB from '../core/db.js';
let Q = null; const src = source(); const quran = async () => Q || (Q = await (await fetch(new URL('../../data/mushaf.json', import.meta.url))).json());
const blobSink = () => { const p = []; let hold = [], n = 0; return { async write(u) { if (u instanceof Blob) { if (hold.length) p.push(new Blob(hold)); hold = []; n = 0; p.push(u); } else { hold.push(u.slice()); n += u.length; if (n > 8e6 || !p.length) { p.push(new Blob(hold)); hold = []; n = 0; } } }, async patch(u) { p[0] = new Blob([u]); }, done(type) { p.push(new Blob(hold)); return new Blob(p, { type }); } }; };
const fileSink = async (h) => { const w = await h.createWritable(); return { async write(u) { await w.write(u); }, async patch(u) { await w.seek(0); await w.write(u); }, async done() { await w.close(); return null; } }; };
const T = {
  split: async (d) => { src.forget(d.id); return J.split(await quran(), d.id, d.last, src); },
  raw: async (d) => { const x = await src.read(d.take, d.from, d.to), m = await src.info(d.take); return { x, rate: m.rate, len: m.len }; },
  env: async (d) => { const { e, p } = await src.env(d.take); return { e: e.slice(), p: p.slice() }; },
  preview: (d) => J.preview(d.segs, d.opt, src),
  finish: async (d, s) => J.finish(await quran(), d.s, d.opt, s, src),
  wav: (d, s) => J.wav(d.s, d.opt, s, d.bits || 24, src),
  file: async (d) => J.mp3File(await quran(), await DB.get('finals', d.s), d.who),
  whole: async (d, s) => { const k = d.handle ? await fileSink(d.handle) : blobSink(), r = await J.whole(await quran(), d.opt, d.who, d.kind, k, s, src); return { ...r, blob: await k.done(d.kind === 'mp3' ? 'audio/mpeg' : 'audio/wav') }; },
  verses: async (d, s) => { const k = blobSink(), n = await J.verses(await quran(), d.s, d.opt, d.who, k, s, src); return { n, blob: k.done('application/zip') }; },
  site: async (d, s) => { const k = blobSink(), m = await J.site(await quran(), d.list, d.opt, d.who, d.pages, k, s, src); return { n: m.surahs.length, blob: k.done('application/zip') }; },
  backup: async (d, s) => { const k = d.handle ? await fileSink(d.handle) : blobSink(), r = await Y.backup(k, { dev: d.dev, fresh: d.fresh, max: d.max, step: s }); return { ...r, blob: await k.done('application/zip') }; },
  restore: (d, s) => Y.restore(d.file, s),
  stats: async () => J.stats(await quran()),
};
self.onmessage = async (e) => { const { t, d, id } = e.data; let last = 0; const step = (p, x) => { const n = performance.now(); if (n - last > 120 || p === 1) { last = n; postMessage({ id, p, x }); } }; try { postMessage({ id, v: await T[t](d || {}, step) }); } catch (x) { postMessage({ id, err: String((x && x.message) || x) }); } };

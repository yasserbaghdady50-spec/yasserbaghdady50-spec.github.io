// Backup and moving between devices. One simple set of files, the same for a folder, for Google Drive and for a backup file:
//   take-ID.flac + take-ID.json  one recording, never changed after it is written
//   state-DEVICE.json            which piece is used for each verse, marks and settings of that device
//   مصحف - 001 ....mp3           finished surahs, ready to play
import * as DB from './db.js';
import { envelope } from './dsp.js';
import { decodeFrame, dequantize, encodeChunk, flacHeader, parseFlac } from './flac.js';
import { PIECE } from './recorder.js';
import { mp3File, nameOf } from './jobs.js';
import { unzip } from './files.js';

export async function takeFile(t) { const p = []; for (let i = 0; ; i += 100) { const c = await DB.all('chunks', DB.chunkRange(t.id, i, i + 99)); if (!c.length) break; p.push(new Blob(c.map((x) => x.data))); } return new Blob([flacHeader(t.rate, t.bits, t.samples), ...p], { type: 'audio/flac' }); }
export async function importTake(meta, blob) {
  const have = await DB.get('takes', meta.id); if (have && have.state === 'done') return false; const f = parseFlac(new Uint8Array(await blob.arrayBuffer())), u = f.body; let p = 0, n = 0, start = 0, hold = [], len = 0;
  const flush = async () => { if (!len) return; const x = new Int32Array(len); let o = 0; for (const h of hold) { x.set(h, o); o += h.length; } const d = encodeChunk(x, start, f.rate, f.bits), { e, p: pk } = envelope(dequantize(x, f.bits), f.rate); await DB.put('chunks', { take: meta.id, n: n++, start, len, data: d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength), e, p: pk }); start += len; hold = []; len = 0; };
  while (p < u.length) { const fr = decodeFrame(u, p); hold.push(fr.x); len += fr.x.length; p = fr.next; if (len >= PIECE || fr.x.length < 4096) await flush(); } await flush();
  if (meta.samples && start !== meta.samples) throw new Error('short file'); await DB.put('takes', { ...meta, state: 'done' }); return true;
}
const state = async (dev) => ({ v: 1, dev, at: Date.now(), segs: await DB.all('segs'), marks: await DB.all('marks'), pace: await DB.kv.get('pace') });
export async function merge(st) { // newest choice wins, the older one stays in the history of the verse
  let n = 0; for (const g of st.segs || []) { const o = await DB.get('segs', [g.s, g.a]); if (!o || g.at > o.at) { if (o && (o.take !== g.take || o.in !== g.in)) g.hist = [{ take: o.take, in: o.in, out: o.out, at: o.at }, ...(g.hist || [])].filter((h, i, l) => l.findIndex((z) => z.take === h.take && z.in === h.in) === i).slice(0, 12); await DB.put('segs', g); n++; } }
  for (const m of st.marks || []) { const o = await DB.get('marks', m.id); if (!o || m.at > o.at) await DB.put('marks', m); } return n;
}
/** b: { list() -> [{name,size,at}], put(name, blob), get(name) -> Blob } */
export async function sync(b, o) {
  const step = o.step || (() => {}), r = { up: 0, down: 0, merged: 0, wait: 0 }, far = new Map((await b.list()).map((f) => [f.name, f])), takes = (await DB.all('takes')).filter((t) => t.state === 'done' && !t.gone && t.samples);
  const todo = takes.filter((t) => !far.has(`take-${t.id}.json`)); for (const [i, t] of todo.entries()) { step({ k: 'up', i, n: todo.length }); if (o.stop && o.stop()) return { ...r, wait: todo.length - i }; await b.put(`take-${t.id}.flac`, await takeFile(t)); await b.put(`take-${t.id}.json`, new Blob([JSON.stringify(t)], { type: 'application/json' })); if (!t.safe) await DB.put('takes', { ...(await DB.get('takes', t.id)), safe: Date.now() }); r.up++; }
  const seen = (await DB.kv.get('seen')) || {}; for (const [name, f] of far) { const m = /^state-(.+)\.json$/.exec(name); if (!m || m[1] === o.dev || seen[name] === `${f.at}-${f.size}`) continue; try { r.merged += await merge(JSON.parse(await (await b.get(name)).text())); seen[name] = `${f.at}-${f.size}`; } catch { r.bad = (r.bad || 0) + 1; } } await DB.kv.set('seen', seen);
  const need = new Set(); for (const g of await DB.all('segs')) need.add(g.take); const mine = new Map((await DB.all('takes')).map((t) => [t.id, t])); const miss = [...need].filter((id) => !(mine.get(id) && (mine.get(id).state === 'done')) && far.has(`take-${id}.json`)); for (const [i, id] of miss.entries()) { step({ k: 'down', i, n: miss.length }); if (o.stop && o.stop()) break; await importTake(JSON.parse(await (await b.get(`take-${id}.json`)).text()), await b.get(`take-${id}.flac`)); r.down++; }
  await b.put(`state-${o.dev}.json`, new Blob([JSON.stringify(await state(o.dev))], { type: 'application/json' }));
  if (o.finals) { const done = (await DB.kv.get('sentFinals')) || {}; for (const f of await DB.all('finals')) { if (!f.full) continue; const nm = `مصحف - ${nameOf(o.q, f.s)}.mp3`; if (done[f.s] === f.sig + (o.where || '') && far.has(nm)) continue; await b.put(nm, mp3File(o.q, f, o.who)); done[f.s] = f.sig + (o.where || ''); } await DB.kv.set('sentFinals', done); }
  await DB.kv.set('lastSync', { at: Date.now(), where: o.where || '', ...r }); return r;
}

/** A folder on the computer. When it is a folder that Google Drive or another cloud program watches, the cloud copy is made by that program. */
export const folder = (h) => ({ async list() { const o = []; for await (const [name, f] of h.entries()) if (f.kind === 'file' && !name.endsWith('.crswap')) { const x = await f.getFile(); o.push({ name, size: x.size, at: x.lastModified }); } return o; }, async put(n, b) { const w = await (await h.getFileHandle(n, { create: true })).createWritable(); await w.write(b); await w.close(); }, async get(n) { return (await h.getFileHandle(n)).getFile(); } });

/** Google Drive, straight from the page. The person's own client ID is needed once. The page can only see files that it made itself. */
export function drive(token, f = fetch) {
  const A = 'https://www.googleapis.com', H = () => ({ Authorization: 'Bearer ' + token() }); let dir = null, ids = new Map();
  const ask = async (u, o = {}) => { for (let k = 0; ; k++) { let r; try { r = await f(u, { ...o, headers: { ...H(), ...(o.headers || {}) } }); } catch (e) { if (k < 3) { await new Promise((s) => setTimeout(s, 800 * 2 ** k)); continue; } throw new Error('offline'); } if (r.status === 401) throw new Error('auth'); if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rate/i.test(await r.clone().text()))) && k < 4) { await new Promise((s) => setTimeout(s, 1000 * 2 ** k)); continue; } if (r.status === 403) throw new Error(/storageQuota/i.test(await r.clone().text()) ? 'drive-full' : 'denied'); return r; } };
  const home = async () => { if (dir) return dir; const q = encodeURIComponent("name='Mushaf Recorder' and mimeType='application/vnd.google-apps.folder' and trashed=false"), r = await (await ask(`${A}/drive/v3/files?q=${q}&fields=files(id)`)).json(); if (r.files && r.files[0]) return (dir = r.files[0].id); const c = await (await ask(`${A}/drive/v3/files`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Mushaf Recorder', mimeType: 'application/vnd.google-apps.folder' }) })).json(); return (dir = c.id); };
  return {
    async list() { const d = await home(), out = []; let p = ''; ids = new Map(); do { const r = await (await ask(`${A}/drive/v3/files?q=${encodeURIComponent(`'${d}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name,size,modifiedTime)&pageSize=1000${p ? '&pageToken=' + p : ''}`)).json(); for (const x of r.files || []) { ids.set(x.name, x.id); out.push({ name: x.name, size: +x.size, at: x.modifiedTime }); } p = r.nextPageToken; } while (p); return out; },
    async put(name, b) {
      const d = await home(), id = ids.get(name), s = await ask(`${A}/upload/drive/v3/files${id ? '/' + id : ''}?uploadType=resumable&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': b.type || 'application/octet-stream' }, body: JSON.stringify(id ? {} : { name, parents: [d] }) }); if (!s.ok) throw new Error('upload'); const url = s.headers.get('location'), C = 8 * 1048576; let p = 0;
      do { const e = Math.min(b.size, p + C); let r; try { r = await f(url, { method: 'PUT', headers: { 'Content-Range': b.size ? `bytes ${p}-${e - 1}/${b.size}` : 'bytes */0' }, body: b.slice(p, e) }); } catch { r = null; } if (r && (r.status === 200 || r.status === 201)) { ids.set(name, (await r.json()).id); return; } if (r && r.status === 308) { const g = r.headers.get('range'); p = g ? +g.split('-')[1] + 1 : 0; continue; } // ask how much arrived, then go on from there
        let ok = false; for (let k = 0; k < 4 && !ok; k++) { await new Promise((z) => setTimeout(z, 1000 * 2 ** k)); try { const q = await f(url, { method: 'PUT', headers: { 'Content-Range': `bytes */${b.size}` } }); if (q.status === 308) { const g = q.headers.get('range'); p = g ? +g.split('-')[1] + 1 : 0; ok = true; } else if (q.ok) { ids.set(name, (await q.json()).id); return; } } catch { /* try again */ } } if (!ok) throw new Error('offline'); } while (p < b.size || !b.size);
    },
    async get(name) { const r = await ask(`${A}/drive/v3/files/${ids.get(name)}?alt=media`); if (!r.ok) throw new Error('download'); return r.blob(); },
  };
}
/** Backup in one file (or only what is new since the last one), and reading it back. */
export async function backup(sink, o = {}) { const { Zip } = await import('./files.js'), z = new Zip((u) => sink.write(u)); let n = 0; const list = (await DB.all('takes')).filter((t) => t.state === 'done' && !t.gone && t.samples && !(o.fresh && t.packed)); for (const [i, t] of list.entries()) { if (o.max && z.p > o.max) break; await z.add(`take-${t.id}.flac`, [await takeFile(t)]); await z.add(`take-${t.id}.json`, [new Blob([JSON.stringify(t)])]); n++; o.step && o.step((i + 1) / list.length); } await z.add(`state-${o.dev}.json`, [new Blob([JSON.stringify(await state(o.dev))])]); await z.end(); return { n, left: list.length - n, ids: list.slice(0, n).map((t) => t.id) }; }
export async function restore(blob, step = () => {}) { const f = await unzip(blob), m = new Map(f.map((x) => [x.name, x.blob])), r = { down: 0, merged: 0, bad: 0 }; let i = 0; for (const [n, b] of m) { step(++i / m.size); const k = /^take-(.+)\.json$/.exec(n); if (k && m.has(`take-${k[1]}.flac`)) try { if (await importTake(JSON.parse(await b.text()), m.get(`take-${k[1]}.flac`))) r.down++; } catch { r.bad++; } } for (const [n, b] of m) if (/^state-/.test(n)) r.merged += await merge(JSON.parse(await b.text())); if (!r.down && !r.merged && !m.size) throw new Error('nothing'); return r; }

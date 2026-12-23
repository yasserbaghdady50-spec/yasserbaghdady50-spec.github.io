// Everything is kept on the device in IndexedDB. Recordings are only ever added; a new try never writes over an old one.
const NAME = 'mushaf-recorder', V = 1; let P = null;
export function open(name = NAME) {
  P ||= new Promise((ok, no) => {
    const r = indexedDB.open(name, V);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('takes', { keyPath: 'id' }); d.createObjectStore('chunks', { keyPath: ['take', 'n'] }); d.createObjectStore('segs', { keyPath: ['s', 'a'] }); d.createObjectStore('marks', { keyPath: 'id' }); d.createObjectStore('finals', { keyPath: 's' }); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); P = null; }; r.result.onclose = () => { P = null; }; ok(r.result); }; r.onerror = () => { P = null; no(r.error); }; r.onblocked = () => {};
  });
  return P;
}
const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (s, m, f, strict) => { const d = await open(), t = strict ? d.transaction(s, m, { durability: 'strict' }) : d.transaction(s, m), out = f(t); return new Promise((ok, no) => { let v; Promise.resolve(out).then((x) => { v = x; }, no); t.oncomplete = () => ok(v); t.onabort = t.onerror = () => no(t.error || new Error('db')); }); };
export const get = (s, k) => tx(s, 'readonly', (t) => wait(t.objectStore(s).get(k)));
export const all = (s, q) => tx(s, 'readonly', (t) => wait(t.objectStore(s).getAll(q)));
export const keys = (s, q) => tx(s, 'readonly', (t) => wait(t.objectStore(s).getAllKeys(q)));
export const put = (s, v, k) => tx(s, 'readwrite', (t) => { t.objectStore(s).put(v, k); }, s === 'chunks' || s === 'takes' || s === 'segs');
export const putMany = (s, a) => tx(s, 'readwrite', (t) => { for (const v of a) t.objectStore(s).put(v); }, true);
export const del = (s, k) => tx(s, 'readwrite', (t) => { t.objectStore(s).delete(k); });
export const kv = { get: (k) => get('kv', k), set: (k, v) => put('kv', v, k) };
export const chunkRange = (id, a = 0, b = Infinity) => IDBKeyRange.bound([id, a], [id, b]);
export const segRange = (s) => IDBKeyRange.bound([s, -9], [s, 9999]);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const _reset = () => { P = null; };

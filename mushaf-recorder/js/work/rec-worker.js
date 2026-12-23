// Saves the recording away from the screen thread.
import { Recorder, recover } from '../core/recorder.js';
let r = null, port = null, seen = null, early = false;
const tell = (t, d) => postMessage({ t, d });
// The sound thread says "end" after its last piece. Stop and pause wait for it, so the last word is never cut.
const last = () => { if (early) { early = false; return Promise.resolve(); } return Promise.race([new Promise((k) => { seen = k; }), new Promise((k) => setTimeout(k, 600))]); };
const sound = (m) => { if (!m.data.end) return r && r.push(m.data.x, m.data.f); if (seen) { seen(); seen = null; } else early = true; };
// Only one open tab may record. A second tab must not touch a recording that is still running in the first one.
let free = null; const locks = self.navigator && self.navigator.locks;
const hold = () => !locks ? Promise.resolve(true) : new Promise((ok) => { locks.request('mushaf-rec', { ifAvailable: true }, (l) => { if (!l) return ok(false); ok(true); return new Promise((k) => { free = k; }); }); });
const drop = () => { if (free) free(); free = null; };
const DO = {
  port: (d) => { port = d; port.onmessage = sound; },
  start: async (d) => { early = false; if (!(await hold())) throw new Error('busy'); try { r = await new Recorder(d, tell).begin(); } catch (e) { drop(); throw e; } return true; },
  stop: async () => { if (!r.paused) await last(); const k = r; try { return await k.stop(); } finally { r = null; drop(); } },
  pause: async () => { await last(); if (r) r.pause(); },
  resume: () => { early = false; r && r.resume(); },
  recover: async () => { if (!(await hold())) return []; try { return await recover(); } finally { drop(); } },
  step: () => r && r.step('tap'), back: () => r && r.back(), redo: () => r && r.redo(), mark: () => r && r.mark(),
};
self.onmessage = async (e) => { const { t, d, id } = e.data; try { const v = await DO[t](d); if (id) postMessage({ id, v }); } catch (x) { if (id) postMessage({ id, err: String((x && x.message) || x) }); } };

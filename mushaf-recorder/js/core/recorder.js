// The heart of the tool: takes sound from the microphone, saves it every second, watches its quality,
// and follows the verses while the reciter reads.
import * as DB from './db.js';
import { envelope, db, pitch } from './dsp.js';
import { encodeChunk, quantize } from './flac.js';

export const PIECE = 49152; // about one second at 48 kHz
const BLK = 2400;
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

export class Recorder {
  /** o: {id, s, mode, items:[{a,w}], i, rate, bits, auto, pace, dry, dev, ref} emit(type, data) */
  constructor(o, emit) {
    this.o = o; this.emit = emit; this.take = { id: o.id, s: o.s, mode: o.mode, items: o.items.map((v) => v.a), i0: o.i, rate: o.rate, bits: o.bits, at: Date.now(), dev: o.dev, state: 'rec', ev: [{ t: 0, k: 'go', i: o.i, by: 'start' }] };
    this.i = o.i; this.n = 0; this.pos = 0; this.buf = new Float32Array(PIECE); this.fill = 0; this.q = Promise.resolve(); this.paused = false; this.bytes = 0; this.closed = false;
    this.blk = new Float32Array(BLK); this.bf = 0; this.pace = o.pace || 0.21; this.voiced = 0; this.gap = 0; this.speech = 0; this.auto = !!o.auto; this.floor = []; this.vs = []; this.noise = -90; this.voice = -60; this.clips = 0; this.hist = new Uint32Array(200); this.f0 = []; this.bands = [0, 0, 0]; this.lp1 = 0; this.lp2 = 0; this.state = 'wait'; this.hold = 0; this.lastFrame = -1; this.drops = 0; this.tic = 0;
  }
  async begin() { if (!this.o.dry) await DB.put('takes', this.take); return this; }
  get time() { return this.pos / this.o.rate; }

  push(x, frame) {
    if (this.closed || this.paused) { this.lastFrame = -1; return; }
    if (this.lastFrame >= 0 && frame - this.lastFrame > 512) { this.drops++; this.event('drop', { ms: Math.round((frame - this.lastFrame) / this.o.rate * 1000) }); this.emit('drop', { t: this.time }); }
    this.lastFrame = frame + x.length;
    for (let i = 0; i < x.length;) { const n = Math.min(PIECE - this.fill, x.length - i); this.buf.set(x.subarray(i, i + n), this.fill); this.fill += n; i += n; if (this.fill === PIECE) this.save(); }
    for (let i = 0; i < x.length;) { const n = Math.min(BLK - this.bf, x.length - i); this.blk.set(x.subarray(i, i + n), this.bf); this.bf += n; i += n; this.pos += n; if (this.bf === BLK) { this.bf = 0; this.look(this.blk); } }
  }
  save(last = false) {
    if (!this.fill || (this.fill < 64 && !last)) return; const f = this.buf.slice(0, this.fill), n = this.n++, start = this.saved || 0; this.saved = start + this.fill; this.fill = 0; if (this.o.dry) return;
    const { e, p } = envelope(f, this.o.rate), data = encodeChunk(quantize(f, this.o.bits), start, this.o.rate, this.o.bits); this.bytes += data.length;
    const row = { take: this.o.id, n, start, len: f.length, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), e, p };
    this.q = this.q.then(() => DB.put('chunks', row)).then(() => { this.emit('saved', { t: this.saved / this.o.rate, bytes: this.bytes }); }).catch(async (err) => {
      try { await DB.put('chunks', row); } catch { this.lost = (this.lost || 0) + 1; this.emit('full', { name: err && err.name }); this.closed = true; }
    });
  }
  event(k, d = {}) { this.take.ev.push({ t: this.pos, k, ...d }); if (!this.o.dry) this.q = this.q.then(() => DB.put('takes', this.take)).catch(() => {}); }

  look(x) {
    const r = this.o.rate, dt = BLK / r; let s = 0, m = 0, run = 0, c = 0, z0 = 0, z1 = 0, z2 = 0; for (let i = 0; i < BLK; i++) { const v = x[i], a = Math.abs(v); s += v * v; if (a > m) m = a; if (a > 0.985) { if (++run >= 3) c = 1; } else run = 0; this.lp1 += (v - this.lp1) * 0.04; this.lp2 += (v - this.lp2) * 0.35; z0 += this.lp1 ** 2; z1 += (this.lp2 - this.lp1) ** 2; z2 += (v - this.lp2) ** 2; }
    const L = db(s / BLK); this.clips += c; if (L > -100) { this.floor.push(L); if (this.floor.length > 160) this.floor.shift(); } this.tic++;
    if (this.floor.length > 12 && this.tic % 4 === 0) { const q = this.floor.slice().sort((a, b) => a - b); this.noise = q[Math.floor(q.length * 0.06)]; }
    const line = Math.max(this.noise + 7, Math.min(this.voice - 13, this.noise + (this.voice - this.noise) * 0.45), -62), on = L > line && this.floor.length > 3; let f = 0;
    if (on) { this.hist[Math.max(0, Math.min(199, Math.round(-2 * L)))]++; this.vs.push(L); if (this.vs.length > 120) this.vs.shift(); if (this.vs.length > 8) this.voice = med(this.vs); f = pitch(x, r); if (f) this.f0.push(f); if (this.f0.length > 4000) this.f0.shift(); this.bands[0] += z0; this.bands[1] += z1; this.bands[2] += z2; }
    // follow the verses
    if (on) {
      if (this.auto && this.pend) { this.pend = false; this.step('auto'); }
      this.voiced += dt; this.speech += dt; this.gap = 0;
    } else { this.gap += dt; const it = this.o.items[this.i]; if (this.auto && it && this.i < this.o.items.length - 1 && this.gap >= 0.4 && this.voiced >= it.w * this.pace * 0.8) this.pend = true; }
    this.judge(m, on, c, dt);
    this.emit('meter', { L, peak: m, on, f, t: this.time, noise: this.noise, voice: this.voice, state: this.state, i: this.i, part: Math.min(1, this.voiced / Math.max(0.5, (this.o.items[this.i] || { w: 1 }).w * this.pace)) });
  }
  judge(m, on, c, dt) {
    let s = null; if (c || m > 0.97) s = 'clip'; else if (this.time > 2 && this.floor.length > 30 && this.noise > -44) s = 'noisy'; else if (this.speech > 1.5 && on) s = m > 0.8 ? 'high' : this.voice < -40 ? 'low' : this.voice - this.noise < 16 ? 'noisy' : 'good'; else if (this.speech < 0.3 && this.time > 4) s = this.noise < -88 ? 'mute' : 'wait'; if (!s) return;
    const rank = { clip: 0.05, high: 0.3, mute: 0.5, low: 1.2, noisy: 2, wait: 0.5, good: 1.2 }; if (s === this.state) { this.want = null; this.hold = 0; if (s === 'clip') this.stay = 2.5; return; }
    if (this.stay > 0) { this.stay -= dt; if (s === 'good') return; } if (this.want !== s) { this.want = s; this.hold = 0; } this.hold += dt; if (this.hold >= rank[s]) { this.state = s; this.hold = 0; if (s === 'clip') this.stay = 2.5; this.emit('state', { state: s }); }
  }
  step(by) { // on to the next verse
    if (this.i >= this.o.items.length - 1) return false; const it = this.o.items[this.i]; if (this.voiced > 1) { const p = Math.max(0.05, Math.min(0.9, this.voiced / it.w)); this.pace = by === 'tap' || Math.abs(Math.log(p / this.pace)) < 0.5 ? this.pace * 0.6 + p * 0.4 : this.pace; }
    if (by === 'tap') this.auto = false; this.i++; this.voiced = 0; this.pend = false; this.event('go', { i: this.i, by }); this.emit('verse', { i: this.i, by }); return true;
  }
  back() { if (this.i <= this.o.i) return; this.i--; this.voiced = 0; this.pend = false; this.auto = false; for (let k = this.take.ev.length - 1; k > 0; k--) if (this.take.ev[k].k === 'go') { this.take.ev.splice(k, 1); break; } this.event('back', { i: this.i }); this.emit('verse', { i: this.i, by: 'back' }); }
  redo() { this.voiced = 0; this.pend = false; this.event('redo', { i: this.i }); this.emit('redo', { i: this.i }); }
  mark() { const m = { t: this.time, i: this.i }; this.event('mark', { i: this.i }); this.emit('mark', m); return m; }
  pause() { if (this.paused) return; this.save(); this.paused = true; this.event('pause'); this.emit('paused', {}); }
  resume() { this.paused = false; this.lastFrame = -1; this.gap = 0; this.emit('resumed', {}); }
  print() { let c = 0, k = 0; const all = this.hist.reduce((s, v) => s + v, 0); while (k < 199 && (c += this.hist[k]) < all / 2) k++; const usual = all ? -k / 2 : this.voice; const e = this.bands[1] || 1e-12; return { voice: usual, noise: +this.noise.toFixed(1), low: +(db(this.bands[0]) - db(e)).toFixed(1), high: +(db(this.bands[2]) - db(e)).toFixed(1), f0: Math.round(med(this.f0)), clips: this.clips, speech: +this.speech.toFixed(1), drops: this.drops }; }
  async stop() { this.save(true); this.closed = true; await this.q; const it = this.o.items[this.i]; Object.assign(this.take, { state: 'done', samples: this.saved || 0, size: this.bytes, end: this.i > this.o.i && this.voiced < Math.min(1.2, it.w * this.pace * 0.35) ? this.i - 1 : this.i, print: this.print(), pace: this.pace }); if (!this.o.dry) await DB.put('takes', this.take); return this.take; }
}

/** After a crash or a closed tab: finish every recording that was left open. Nothing is thrown away. */
export async function recover() {
  const out = []; for (const t of await DB.all('takes')) if (t.state === 'rec') {
    const k = await DB.keys('chunks', DB.chunkRange(t.id)); if (!k.length) { t.state = 'empty'; await DB.put('takes', t); continue; }
    let n = 0, size = 0, i = 0; for (; i < k.length; i++) { const c = await DB.get('chunks', [t.id, i]); if (!c) break; n = c.start + c.len; size += c.data.byteLength; }
    const go = t.ev.filter((e) => e.k === 'go' || e.k === 'back').pop(); Object.assign(t, { state: 'done', samples: n, size, end: go ? go.i : t.i0, saved: 'recovered' }); await DB.put('takes', t); out.push(t);
  } return out;
}

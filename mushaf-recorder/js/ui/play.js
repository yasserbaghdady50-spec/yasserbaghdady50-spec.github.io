// Plays saved pieces right after recording, one after another with no wait.
let ctx = null, job = 0, on = [], cur = null;
export const playing = () => cur;
export function stop() { job++; on.forEach((n) => { try { n.stop(); } catch { /* ended */ } }); on = []; const c = cur; cur = null; if (c && c.end) c.end(false); }
const ac = async () => { ctx ||= new (window.AudioContext)(); if (ctx.state !== 'running') await ctx.resume(); return ctx; };
const put = (c, x, rate, at, g) => { const b = c.createBuffer(1, Math.max(1, x.length), rate); b.copyToChannel(x, 0); const s = c.createBufferSource(), v = c.createGain(); v.gain.value = g; s.buffer = b; s.connect(v); v.connect(c.destination); s.start(at); on.push(s); if (on.length > 12) on.shift(); return at + x.length / rate; };
/** segs: [{a, take, in, out, g}] g = listening gain. o.at(seg) is called when a verse begins. */
export async function segs(list, jobs, o = {}) {
  stop(); const me = ++job, c = await ac(); let at = c.currentTime + 0.08; const marks = []; cur = { end: o.end, list }; const tick = () => { if (me !== job) return; while (marks.length && c.currentTime >= marks[0][0]) { const [, s] = marks.shift(); o.at && o.at(s); } setTimeout(tick, 60); }; tick();
  for (const s of list) { let t = Math.max(0, s.in - (o.pre ?? 0.1)); const e = s.out + 0.25; marks.push([at, s]); while (t < e - 0.01) { const b = Math.min(e, t + 5), r = await jobs('raw', { take: s.take, from: t, to: b }); if (me !== job) return false; if (!r.x.length) break; at = put(c, r.x, r.rate, Math.max(at, c.currentTime + 0.02), s.g || 1); t = b; while (at - c.currentTime > 6) { await new Promise((z) => setTimeout(z, 200)); if (me !== job) return false; } } at += o.gap ?? 0.15; }
  while (c.currentTime < at) { await new Promise((z) => setTimeout(z, 80)); if (me !== job) return false; } cur = null; o.end && o.end(true); return true;
}
export async function pcm(x, rate, o = {}) { stop(); const me = ++job, c = await ac(), at = c.currentTime + 0.05; cur = { end: o.end }; const e = put(c, x, rate, at, 1); while (c.currentTime < e) { await new Promise((z) => setTimeout(z, 60)); if (me !== job) return false; o.time && o.time(c.currentTime - at); } cur = null; o.end && o.end(true); return true; }

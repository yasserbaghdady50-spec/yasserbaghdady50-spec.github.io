// Runs on the sound thread. It only copies the microphone sound and hands it over, so nothing on screen can make it stutter.
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.b = new Float32Array(2048); this.n = 0; this.port.onmessage = (e) => { const d = e.data; if (d.port) this.out = d.port; else if (d.on !== undefined) { if (!d.on) { this.send(); this.out && this.out.postMessage({ end: 1 }); } this.on = d.on; } }; }
  send() { if (this.n && this.out) { const x = this.b.slice(0, this.n); this.out.postMessage({ x, f: this.f }, [x.buffer]); } this.n = 0; }
  process(inp) {
    const c = inp[0]; if (!this.on || !c || !c[0]) return true; const a = c[0], z = c[1]; let q = a; if (z && !this.pick) { let s = 0, t = 0; for (let i = 0; i < a.length; i++) { s += a[i] * a[i]; t += z[i] * z[i]; } this.sa = (this.sa || 0) + s; this.sz = (this.sz || 0) + t; if (this.sz > this.sa * 4 && this.sz > 1e-3) this.pick = 1; } if (this.pick && z) q = z; // some microphones speak only on the second channel
    if (!this.n) this.f = currentFrame; this.b.set(q, this.n); this.n += q.length; if (this.n + 128 > 2048) this.send(); return true;
  }
}
registerProcessor('capture', Capture);

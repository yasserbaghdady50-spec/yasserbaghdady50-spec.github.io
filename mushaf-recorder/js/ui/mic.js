// The microphone. The phone's own filters are switched off so that the recitation stays natural.
import { worker } from './kit.js';
export const mic = { stream: null, ctx: null, node: null, rec: null, on: () => {}, live: false };
const W = () => mic.rec || (mic.rec = worker(new URL('../work/rec-worker.js', import.meta.url), (t, d) => mic.on(t, d)));
export const recoverAll = () => W()('recover');

export async function open(device) {
  if (mic.stream && mic.stream.active && mic.device === device && mic.ctx.state !== 'closed') { if (mic.ctx.state !== 'running') await mic.ctx.resume(); return mic; } close();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.AudioWorkletNode) throw new Error('unsupported');
  const c = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 }, sampleSize: { ideal: 24 } }; if (device) c.deviceId = { ideal: device };
  const s = await navigator.mediaDevices.getUserMedia({ audio: c }), tr = s.getAudioTracks()[0], AC = window.AudioContext; let ctx, src;
  try { ctx = new AC({ sampleRate: 48000, latencyHint: 'playback' }); src = ctx.createMediaStreamSource(s); } catch { if (ctx) ctx.close(); ctx = new AC({ latencyHint: 'playback' }); src = ctx.createMediaStreamSource(s); }
  await ctx.audioWorklet.addModule(new URL('../work/capture.js', import.meta.url)); const node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 1, channelCountMode: 'max' }), mute = ctx.createGain(); mute.gain.value = 0; src.connect(node); node.connect(mute); mute.connect(ctx.destination); if (ctx.state !== 'running') await ctx.resume();
  const ch = new MessageChannel(); node.port.postMessage({ port: ch.port1 }, [ch.port1]); W().send('port', ch.port2, [ch.port2]);
  Object.assign(mic, { stream: s, ctx, node, device, rate: ctx.sampleRate, set: tr.getSettings ? tr.getSettings() : {}, name: tr.label });
  tr.onended = () => mic.live && mic.on('lost', { why: 'ended' }); tr.onmute = () => mic.live && mic.on('lost', { why: 'muted' }); ctx.onstatechange = () => { if (mic.live && ctx.state !== 'running' && ctx.state !== 'closed') mic.on('lost', { why: ctx.state }); }; return mic;
}
export function close() { if (mic.stream) mic.stream.getTracks().forEach((t) => { t.onended = t.onmute = null; t.stop(); }); if (mic.ctx) { mic.ctx.onstatechange = null; mic.ctx.close().catch(() => {}); } mic.stream = mic.ctx = mic.node = null; mic.live = false; }
let lock = null; const awake = async (on) => { try { if (on && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); else if (lock) { await lock.release(); lock = null; } } catch { /* not allowed now */ } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mic.live) awake(true); });
export async function start(o) { await W()('start', { ...o, rate: mic.rate }); mic.live = true; mic.node.port.postMessage({ on: true }); awake(true); }
export async function stop() { mic.live = false; if (mic.node) mic.node.port.postMessage({ on: false }); awake(false); return W()('stop'); }
export async function pause() { mic.live = false; if (mic.node) mic.node.port.postMessage({ on: false }); return W()('pause'); }
export async function resume(device) { if (!mic.stream || !mic.stream.active || !mic.ctx || mic.ctx.state === 'closed') await open(device); else if (mic.ctx.state !== 'running') await mic.ctx.resume(); W().send('resume'); mic.live = true; mic.node.port.postMessage({ on: true }); awake(true); }
export const cmd = (t) => W().send(t);
export const devices = async () => (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices ? (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId) : []);

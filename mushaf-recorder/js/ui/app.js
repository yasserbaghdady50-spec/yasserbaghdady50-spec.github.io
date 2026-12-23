// The one main screen: the verses in the middle, one big button at the bottom.
import { h, btn, icon, ar, clock, toast, worker } from './kit.js';
import * as M from './mic.js'; import * as P from './play.js';
import * as DB from '../core/db.js'; import { items, segsOf, HEAD, BISM, TAIL } from '../core/jobs.js'; import { ISTIADHA } from '../core/segment.js';

const $ = (i) => document.getElementById(i);
export const FLAG = { clip: 'الصوت عالي وفيه تشويه', low: 'الصوت واطي', noisy: 'فيه دوشة', short: 'أقصر من المعتاد، اتأكد إنها كاملة', long: 'أطول من المعتاد', drop: 'حصل تقطيع في الصوت', unsure: 'اتأكد من أول وآخر الآية' };
const SAY = { wait: 'سامعك، ابدأ القراءة', good: 'الصوت ممتاز', low: 'صوتك واطي، قرّب من المايك', high: 'صوتك عالي، ابعد شوية', clip: 'عالي جدا وبيتشوّه، ابعد عن المايك', noisy: 'فيه دوشة حواليك', mute: 'المايك مش بيوصّل صوت' };
export const DEF = { mode: 'surah', head: true, tail: true, auto: true, pre: true, fs: 1, theme: '', edition: '1441', bits: 'auto', who: '', device: '', wird: 20, remind: '', clean: 'medium', room: 'none', tone: 'natural', level: -19, gapMax: 2.2, kbps: 192 };
export const S = { q: null, set: { ...DEF }, s: 1, i: 0, list: [], segs: new Map(), phase: 'open', m: null };
export const jobs = worker(new URL('../work/job-worker.js', import.meta.url));
export const opts = () => { const { clean, room, tone, level, gapMax, kbps, head, tail } = S.set; return { clean, room, tone, level, gapMax, kbps, head, tail }; };
export const saveSet = async (o) => { Object.assign(S.set, o); await DB.kv.set('set', S.set); look(); };
const look = () => { const r = document.documentElement; if (S.set.theme) r.dataset.theme = S.set.theme; else delete r.dataset.theme; r.style.setProperty('--fs', S.set.fs); try { S.set.theme ? localStorage.setItem('mr-theme', S.set.theme) : localStorage.removeItem('mr-theme'); } catch { /* private */ } };
export const textOf = (s, a) => a === HEAD ? ISTIADHA : a === BISM ? S.q.surahs[s - 1].bism : a >= TAIL ? (s === 1 ? 'آمِين' : 'صَدَقَ اللَّهُ الْعَظِيمُ') : S.q.surahs[s - 1].ayahs[a - 1];
export const nameA = (a) => a === HEAD ? 'الاستعاذة' : a === BISM ? 'البسملة' : a >= TAIL ? 'الختام' : `الآية ${ar(a)}`;
const firstId = () => { if (!S.q._f) { let n = 0; S.q._f = S.q.surahs.map((s) => { const v = n; n += s.ayahs.length; return v; }); } return S.q._f; };
const pages = () => S.q[S.set.edition === '1405' ? 'pages1405' : 'pages1441'];
const under = (l, id) => { let a = 0, b = l.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (l[m] <= id) a = m; else b = m - 1; } return a + 1; };
export const pageOf = (s, a) => under(pages(), firstId()[s - 1] + Math.max(1, Math.min(a, S.q.surahs[s - 1].ayahs.length)) - 1); export const juzOf = (s, a) => under(S.q.juz, firstId()[s - 1] + Math.max(1, Math.min(a, S.q.surahs[s - 1].ayahs.length)) - 1);
export const fromId = (id) => { const f = firstId(), s = under(f, id); return { s, a: id - f[s - 1] + 1 }; }; export const pageStart = (p) => fromId(pages()[p - 1]); export const juzStart = (j) => fromId(S.q.juz[j - 1]);

// ---------- the verses ----------
export async function go(s, a) {
  if (S.phase === 'rec' || S.phase === 'paused') return toast('اقفل التسجيل الأول'); P.stop(); S.s = s; S.list = items(S.q, s, { head: S.set.head, tail: S.set.tail }); await load();
  let i = a != null ? S.list.findIndex((v) => v.a === a) : S.list.findIndex((v) => !S.segs.has(v.a) && v.a >= BISM && v.a < TAIL); if (a == null && i >= 0 && S.list[i].a <= 1 && !S.segs.size) i = 0; S.i = Math.max(0, i); draw(); here(); DB.kv.set('at', { s, a: S.list[S.i].a });
}
export const load = async () => { S.segs = new Map((await segsOf(S.s)).map((g) => [g.a, g])); };
export function draw() {
  const t = $('text'), f = document.createDocumentFragment(); let pg = 0; 
  S.list.forEach((v, i) => { if (v.a >= 1 && v.a < TAIL) { const p = pageOf(S.s, v.a); if (p !== pg) { f.append(h('div.pg', { text: `صفحة ${ar(p)}` })); pg = p; } } const e = h('button.v', { type: 'button', onclick: () => pick(i) }); if (v.a === HEAD || v.a >= TAIL) e.classList.add('open'); e.append(textOf(S.s, v.a)); if (v.a > 0 && v.a < TAIL) e.append(' ', h('i', { text: '\u06dd' + ar(v.a) })); f.append(e); }); t.textContent = ''; t.append(f); S.els = [...t.querySelectorAll('.v')]; S.els.forEach((_, i) => dress(i)); keys();
}
function dress(i) { const e = S.els[i]; if (!e) return; const g = S.segs.get(S.list[i].a), on = i === S.i, rec = S.phase === 'rec' || S.phase === 'paused'; e.classList.toggle('has', !!g || (rec && i >= S.from && i < S.i)); e.classList.toggle('on', on); on ? e.setAttribute('aria-current', 'true') : e.removeAttribute('aria-current'); e.querySelectorAll('small,u').forEach((x) => x.remove()); if (on && rec) e.append(h('u')); else if (g) { const bad = g.q && g.q.length && !g.ok; e.append(h('small', {}, h('span.' + (bad ? 'warn' : 'ok'), {}, icon(bad ? 'flag' : 'ok')), h('span', { text: g.ok ? 'معتمدة' : bad ? FLAG[g.q[0]] : 'متسجلة' }))); } }
export function here(smooth) { const e = S.els[S.i]; if (e) e.scrollIntoView({ block: 'center', behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'auto' }); head(); }
function head() { const v = S.list[S.i], n = S.q.surahs[S.s - 1].ayahs.length, a = Math.max(1, Math.min(v.a, n)); $('sName').textContent = 'سورة ' + S.q.surahs[S.s - 1].name; $('sPos').textContent = `${nameA(v.a)}${v.a > 0 && v.a < TAIL ? ` من ${ar(n)}` : ''} · جزء ${ar(juzOf(S.s, a))} · صفحة ${ar(pageOf(S.s, a))}`; let d = 0; for (const k of S.segs.keys()) if (k > 0 && k < TAIL) d++; const p = Math.round(d / n * 100); $('thread').firstChild.style.width = p + '%'; $('thread').setAttribute('aria-valuenow', p); }
export function pick(i, quiet) { if (S.phase === 'rec' || S.phase === 'paused') return; const o = S.i; S.i = i; dress(o); dress(i); head(); if (!quiet) { P.stop(); here(true); } keys(); DB.kv.set('at', { s: S.s, a: S.list[i].a }); }
export const refresh = async () => { await load(); S.els.forEach((_, i) => dress(i)); head(); keys(); };

// ---------- the bottom part ----------
export function say(text, k = '', strong) { const e = $('say'), key = text + k + (strong ? 1 : 0); if (say.k === key) return; say.k = key; e.className = 'say ' + k; e.textContent = ''; if (k) e.append(h('span.dot')); e.append(h('span', { text })); if (strong) e.append(h('b', { id: 'clock', text: '' })); }
export function keys() {
  const k = $('keys'), ph = S.phase, v = S.list[S.i]; k.textContent = ''; if (!v) return; const w = $('wave'); w.hidden = !(ph === 'rec' || ph === 'paused');
  if (ph === 'rec' && S.mode === 'surah') k.append(h('div.row', {}, btn('الآية التالية', next, { c: 'nxt', i: 'next', off: S.i >= S.list.length - 1 })), h('div.row', {}, btn('غلطت، أعيدها', redo, { c: 'side', i: 'again' }), btn('علّم هنا', mark, { c: 'side', i: 'flag' }), btn('وقفة', pause, { c: 'side', i: 'pause' }), btn('خلصت', stop, { c: 'side', i: 'stop' })));
  else if (ph === 'rec') k.append(h('div.row', {}, btn('خلصت الآية', stop, { c: 'rec', i: 'stop' })), h('div.row', {}, btn('غلطت، من الأول', redo, { c: 'side', i: 'again' }), btn('خلصت، واللي بعدها', () => stop(true), { c: 'side', i: 'next', off: S.i >= S.list.length - 1 })));
  else if (ph === 'paused') k.append(h('div.row', {}, btn('كمّل التسجيل', resume, { c: 'rec', i: 'mic' })), h('div.row', {}, btn('خلصت، احفظ', stop, { i: 'ok' })));
  else if (ph === 'busy' || ph === 'pre') k.append(h('div.row', {}, btn(ph === 'pre' ? 'ابدأ على طول' : 'لحظة…', () => { if (S.skip) S.skip(); }, { off: ph === 'busy' })));
  else {
    const g = S.segs.get(v.a), play = P.playing();
    k.append(h('div.seg', { role: 'group', 'aria-label': 'طريقة التسجيل' }, btn('سورة متصلة', () => mode('surah'), { pressed: S.set.mode === 'surah' }), btn('آية آية', () => mode('ayah'), { pressed: S.set.mode === 'ayah' })));
    k.append(h('div.row.end', {}, btn(play ? 'وقّف' : 'اسمع', play ? () => P.stop() : () => listen(), { c: 'side', i: play ? 'stop' : 'play', off: !play && !g }), btn(g && S.set.mode === 'ayah' ? 'سجّلها تاني' : 'سجّل', start, { c: 'rec.wide', i: 'mic', aria: `سجّل من ${nameA(v.a)}` }), btn('مراجعة', () => open('review'), { c: 'side', i: 'list', off: !S.segs.size })));
    const done = !S.list.some((x) => x.a >= BISM && x.a < TAIL && !S.segs.has(x.a)); if (done && S.set.mode === 'surah') k.append(h('div.row', {}, btn('راجع وصدّر', () => open('review')), S.s < 114 ? btn(`سورة ${S.q.surahs[S.s].name}`, () => go(S.s + 1), { i: 'next' }) : null)); if (!play && done && S.set.mode === 'surah') say('السورة كاملة، ما شاء الله', 'good'); else if (!play) say(S.set.mode === 'surah' ? `التسجيل هيبدأ من ${nameA(v.a)}` : g ? `${nameA(v.a)} متسجلة، تقدر تسجلها تاني والقديم محفوظ` : `هتسجّل ${nameA(v.a)} لوحدها`);
  }
}
const mode = (m) => { S.set.mode = m; saveSet({ mode: m }); keys(); };
const HIST = new Float32Array(96).fill(-80); let hp = 0, cv = null;
function wave(L, state) {
  HIST[hp++ % 96] = L; const w = $('wave'); if (!w.getContext || w.hidden) return; if (!cv || cv.w !== w.clientWidth) { const r = Math.min(2, devicePixelRatio || 1); w.width = Math.max(1, w.clientWidth * r); w.height = Math.max(1, w.clientHeight * r); cv = { c: w.getContext('2d'), w: w.clientWidth, r }; }
  if (!cv.c) return;
  const c = cv.c, W = w.width, H = w.height, st = getComputedStyle(document.documentElement), col = state === 'good' || state === 'wait' ? st.getPropertyValue('--teal') : state === 'clip' || state === 'mute' ? st.getPropertyValue('--rec') : st.getPropertyValue('--warn'); c.clearRect(0, 0, W, H); const n = 96, b = W / n; c.fillStyle = col; for (let i = 0; i < n; i++) { const v = HIST[(hp + i) % 96], q = Math.max(0.04, Math.min(1, (v + 62) / 54)); c.globalAlpha = 0.35 + 0.65 * i / n; const x = W - (i + 1) * b; c.fillRect(x + b * 0.2, (H - H * q) / 2, b * 0.6, H * q); } c.globalAlpha = 1;
}

// ---------- recording ----------
const dev = async () => { let d = await DB.kv.get('dev'); if (!d) { d = DB.uid(); await DB.kv.set('dev', d); } return d; }; export { dev };
async function bits() { if (S.set.bits !== 'auto') return +S.set.bits; try { const e = await navigator.storage.estimate(); return e.quota - e.usage > 12e9 ? 24 : 16; } catch { return 16; } }
const MIC = { NotAllowedError: 'المتصفح مانع المايك. افتح إعدادات الموقع من جنب العنوان واسمح بالمايك.', NotFoundError: 'مفيش مايك متوصل بالجهاز.', NotReadableError: 'المايك مشغول في برنامج تاني، اقفله وجرّب.', unsupported: 'المتصفح ده قديم على التسجيل. استخدم كروم (Chrome) أو سفاري (Safari) بآخر تحديث.' };
export const micError = (e) => toast(MIC[e.name] || MIC[e.message] || 'المايك ما اشتغلش. جرّب تاني.', { ms: 8000, k: 'bad' });
export async function start() {
  if (S.phase !== 'idle') return; P.stop(); S.phase = 'busy'; keys(); try { await M.open(S.set.device); } catch (e) { S.phase = 'idle'; keys(); return micError(e); }
  if (!S.asked) { S.asked = 1; try { await navigator.storage.persist(); } catch { /* not offered */ } }
  S.mode = S.set.mode; S.from = S.i; const prev = S.list[S.i - 1] && S.segs.get(S.list[S.i - 1].a);
  if (S.set.pre && prev) { S.phase = 'pre'; keys(); say('اسمع آخر الآية اللي قبلها، والتسجيل هيبدأ بعدها'); const a = { ...prev, in: Math.max(prev.in, prev.out - 3.5), g: await boost(prev) }; await new Promise((ok) => { S.skip = () => { P.stop(); ok(); }; P.segs([a], jobs, { end: ok, pre: 0 }).catch(ok); }); S.skip = null; if (S.phase !== 'pre') return; }
  const id = DB.uid(), last = S.mode === 'ayah' ? S.list.slice(0, S.i + 1) : S.list; HIST.fill(-80); S.warn = 0;
  try { await M.start({ id, s: S.s, mode: S.mode, items: last, i: S.i, bits: await bits(), auto: S.mode === 'surah' && S.set.auto, pace: await DB.kv.get('pace'), dev: await dev() }); } catch (e) { S.phase = 'idle'; keys(); if (e.message === 'busy') return toast('الأداة بتسجل في صفحة تانية مفتوحة. اقفلها الأول.', { ms: 8000 }); return toast('ما قدرتش أبدأ الحفظ. اتأكد إن فيه مساحة فاضية على الجهاز.', { ms: 8000 }); }
  S.phase = 'rec'; S.take = id; S.t = 0; say(SAY.wait, 'wait', true); keys(); dress(S.i); here(true); media(true);
}
export async function boost(g) { try { const { e } = await jobs('env', { take: g.take }), a = Math.floor(g.in * 100), b = Math.ceil(g.out * 100), v = []; for (let i = a; i < b; i++) v.push(-e[i] / 2); v.sort((x, y) => y - x); return Math.min(12, Math.max(0.5, 10 ** ((-17 - v[Math.floor(v.length * 0.3)]) / 20))); } catch { return 1; } }
export async function stop(more) {
  if (S.phase !== 'rec' && S.phase !== 'paused') return; more = more === true; S.phase = 'busy'; keys(); say('بيتحفظ…'); media(false); let t; try { t = await M.stop(); } catch { S.phase = 'idle'; keys(); return toast('حصلت مشكلة في الحفظ. اقفل الصفحة وافتحها، واللي اتسجل هيرجع لوحده.', { ms: 9000 }); }
  S.phase = 'idle'; if (!t.samples || t.print.speech < 0.4) { S.i = S.from; await refresh(); here(); return toast('ما سمعتش قراءة في التسجيل ده.'); }
  let r; try { r = await jobs('split', { id: t.id }); } catch { await refresh(); return toast('التسجيل محفوظ، بس تقسيم الآيات ما كملش. افتح المراجعة وجرّب تاني.', { ms: 8000 }); } if (r.end != null) t.end = r.end; await load(); clearTimeout(S.off); if (S.mode === 'ayah') S.off = setTimeout(() => S.phase === 'idle' && M.close(), 45000); else M.close();
  if (S.mode === 'ayah') { const g = r.segs[0], n = S.i; if (g && g.q.length) toast(FLAG[g.q[0]], { act: 'اسمعها', on: () => { pick(n); listen(true); } }); else toast('اتحفظت', { act: 'اسمعها', on: () => { pick(n); listen(true); } }); if (S.i < S.list.length - 1) S.i++; await refresh(); here(true); if (more) return start(); }
  else { const gap = S.list.findIndex((v, k) => k > t.end && v.a >= BISM && v.a < TAIL && !S.segs.has(v.a)); S.i = gap >= 0 ? gap : Math.max(0, Math.min(t.end, S.list.length - 1)); await refresh(); here(true); open('result', { t, r }); }
  hook('saved');
}
export const next = () => { if (S.phase === 'rec' && S.mode === 'surah') M.cmd('step'); }, redo = () => { if (S.phase === 'rec') M.cmd('redo'); }, mark = () => { if (S.phase === 'rec') M.cmd('mark'); };
export async function pause(auto) { if (S.phase !== 'rec') return; S.phase = 'paused'; keys(); await M.pause(); say(auto === 'lost' ? 'التسجيل وقف لوحده، وكل اللي فات محفوظ' : 'واقف مؤقتا، وكل اللي فات محفوظ', '', true); clockNow(); }
export async function resume() { if (S.phase !== 'paused') return; try { await M.resume(S.set.device); } catch (e) { return micError(e); } S.phase = 'rec'; say(SAY.wait, 'wait', true); keys(); }
const clockNow = () => { const c = $('clock'); if (c) c.textContent = clock(S.t); };
M.mic.on = (t, d) => {
  if (S.test) return S.test(t, d);
  if (t === 'meter') { if (S.phase !== 'rec') return; S.m = d; S.t = d.t; wave(d.L, d.state); clockNow(); const e = S.els[S.i]; if (e) e.style.setProperty('--p', d.part.toFixed(2)); }
  else if (t === 'state') { if (S.phase === 'rec') { say(SAY[d.state], d.state, true); clockNow(); if (navigator.vibrate && (d.state === 'clip' || d.state === 'mute')) navigator.vibrate(120); } }
  else if (t === 'verse') { const o = S.i; S.i = d.i; dress(o); dress(S.i); here(true); const b = document.querySelector('.nxt'); if (b) b.disabled = S.i >= S.list.length - 1; }
  else if (t === 'redo') { toast('تمام، اقرأ الآية من أولها. المحاولة اللي فاتت مش هتظهر.'); const e = S.els[S.i]; if (e) e.style.setProperty('--p', 0); } else if (t === 'mark') toast(`علّمت عند ${clock(d.t)}`);
  else if (t === 'drop') { if (!S.warn++) toast('الجهاز اتأخر وحصل تقطيع بسيط. اقفل البرامج التانية.'); } else if (t === 'full') { say('المساحة خلصت. اللي فات محفوظ.', 'full'); stop(); toast('مساحة الجهاز خلصت. فضّي مساحة أو خد نسخة احتياطية.', { ms: 12000 }); }
  else if (t === 'lost') pause('lost');
};
function media(on) { if (!('mediaSession' in navigator)) return; const m = navigator.mediaSession; try { m.setActionHandler('nexttrack', on ? next : null); m.setActionHandler('previoustrack', on ? redo : null); m.setActionHandler('pause', on ? () => pause() : null); m.setActionHandler('play', on ? () => resume() : null); } catch { /* old */ } }
export async function listen(one) { const l = S.list.slice(S.i, one ? S.i + 1 : undefined).map((v) => S.segs.get(v.a)), seg = []; for (const g of l) { if (!g) break; seg.push({ ...g }); } if (!seg.length) return; const B = new Map(); for (const g of seg) { if (!B.has(g.take)) B.set(g.take, await boost(g)); g.g = B.get(g.take); } P.segs(seg, jobs, { at: (g) => { const i = S.list.findIndex((v) => v.a === g.a); if (i >= 0) { pick(i, true); here(true); say(`بتسمع ${nameA(g.a)}`); } }, end: () => keys() }).catch(() => toast('ما قدرتش أشغّل الصوت.')); keys(); say(`بتسمع ${nameA(seg[0].a)}`); }

// ---------- keyboard, remote pedals ----------
document.addEventListener('keydown', (e) => { if (e.target.closest && (e.target.closest('dialog') || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))) return; const k = e.key, rec = S.phase === 'rec'; let u = 1; if (k === ' ') { if (rec) pause(); else if (S.phase === 'paused') resume(); else if (S.phase === 'idle') start(); else u = 0; } else if (rec && (k === 'ArrowLeft' || k === 'PageDown' || k === 'Enter' || k === 'ArrowDown')) S.mode === 'surah' ? next() : stop(true); else if (rec && (k === 'ArrowRight' || k === 'PageUp' || k === 'Backspace')) redo(); else if (rec && (k === 'm' || k === 'م')) mark(); else if (k === 'Escape' && (rec || S.phase === 'paused')) stop(); else if (S.phase === 'idle' && (k === 'ArrowDown' || k === 'ArrowLeft')) pick(Math.min(S.list.length - 1, S.i + 1)); else if (S.phase === 'idle' && (k === 'ArrowUp' || k === 'ArrowRight')) pick(Math.max(0, S.i - 1)); else u = 0; if (u) e.preventDefault(); });
addEventListener('beforeunload', (e) => { if (S.phase === 'rec' || S.phase === 'paused') { e.preventDefault(); e.returnValue = ''; } }); document.addEventListener('visibilitychange', () => { if (document.hidden && S.phase === 'idle') M.close(); });

let sheets = null; export const open = async (n, d) => { sheets ||= await import('./sheets.js'); return sheets[n](d); };
const hooks = {}; export const onHook = (k, f) => { hooks[k] = f; }; const hook = (k) => hooks[k] && hooks[k]();

export async function boot() {
  $('more').append(icon('more')); $('where').onclick = () => S.phase === 'idle' && open('index'); $('more').onclick = () => S.phase === 'idle' && open('menu');
  Object.assign(S.set, (await DB.kv.get('set').catch(() => null)) || {}); look(); S.q = await (await fetch(new URL('../../data/mushaf.json', import.meta.url))).json(); S.phase = 'idle'; const at = await DB.kv.get('at'); await go(at ? at.s : 1, at ? at.a : null);
  const back = await M.recoverAll().catch(() => []); if (back.length) { for (const t of back) await jobs('split', { id: t.id }).catch(() => {}); await refresh(); const t = back[back.length - 1]; toast(`رجّعت تسجيل ما كانش اتقفل: سورة ${S.q.surahs[t.s - 1].name}، ${clock(t.samples / t.rate)}`, { act: 'افتحه', on: () => go(t.s, t.items[t.i0]), ms: 15000 }); }
  if (!(await DB.kv.get('seenGuide'))) { DB.kv.set('seenGuide', 1); open('welcome'); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); open('later').catch(() => {}); return S;
}
if (!window.__test) boot().catch((e) => { console.error(e); $('text').textContent = ''; $('text').append(h('p.load', { text: 'المتصفح مانع الحفظ على الجهاز. افتح الصفحة في نافذة عادية مش خاصة، أو حدّث المتصفح.' })); });

// Finds where each verse starts and ends inside one long recording.
// It looks at the pauses in the voice and at how long each verse should take,
// and picks the set of pauses that fits the whole surah best.

const LONG = { '\u0653': 3, '\u0670': 0.9, '\u0651': 0.9, '\u06e5': 0.9, '\u06e6': 0.9, '\u06e2': 0.8, '\u06ed': 0.8, '\u064b': 0.6, '\u064c': 0.6, '\u064d': 0.6 };
const NAMES = { 'ا': 3, 'ل': 6.5, 'م': 6.5, 'ص': 6.5, 'ر': 2.5, 'ك': 6.5, 'ه': 2.5, 'ي': 2.5, 'ى': 2.5, 'ع': 6, 'ط': 2.5, 'س': 6.5, 'ح': 2.5, 'ق': 6.5, 'ن': 6.5 };
/** Expected length of a verse in small time units, from its letters and signs. */
export function weight(t) {
  let w = 1.5;
  for (const word of t.split(' ')) {
    if (/^[\u06d6-\u06db\u06de\u06e9]$/.test(word)) { w += 0.6; continue; }
    const base = word.replace(/[^\u0621-\u064a\u0671]/g, '');
    if (/\u0653/.test(word) && !/[\u064e\u064f\u0650\u0652]/.test(word) && base.length <= 5) { for (const c of base) w += NAMES[c] || 2; continue; }
    for (let i = 0; i < word.length; i++) { const c = word[i]; if (c >= '\u0621' && c <= '\u064a' && c !== '\u0640') w += /[اوىي]/.test(c) && !/[\u064e-\u0652]/.test(word[i + 1] || '') && word[i + 1] !== '\u06df' ? 1.2 : 1; else if (LONG[c]) w += LONG[c]; }
  }
  return w;
}
export const ISTIADHA = 'أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ';
export const AMEEN_W = 9;

const pct = (a, p) => { const s = Array.from(a).sort((x, y) => x - y); return s[Math.max(0, Math.min(s.length - 1, Math.floor(p * s.length)))]; };

/** Levels of a recording: noise, voice, and the line between them. `e` holds bytes, level = -byte/2 dB. */
export function levels(e) { const h = new Uint32Array(256); let n = 0; for (const b of e) if (b < 176) { h[b]++; n++; } if (n < 20) return { noise: -90, voice: -60, line: -70 }; const at = (p) => { let c = 0; for (let b = 175; b >= 0; b--) { c += h[b]; if (c > p * n) return -b / 2; } return 0; }, noise = at(0.05), voice = at(0.75); return { noise, voice, line: Math.max(noise + 5, Math.min(voice - 13, noise + (voice - noise) * 0.4)) }; }

/** Quiet places of at least `min` frames of 10 ms. */
export function pauses(e, line, min = 22) {
  const out = []; let s = -1, loud = 0;
  for (let i = 0; i <= e.length; i++) {
    const q = i < e.length && -e[i] / 2 < line;
    if (q) { if (s < 0) s = i; loud = 0; } else if (s >= 0) { loud++; if (loud >= 4 || i >= e.length) { const t = i - loud + 1; if (t - s >= min) out.push({ s, e: Math.min(t, e.length) }); s = -1; loud = 0; } }
  }
  return out;
}

/**
 * e: level bytes for the whole take. items: [{a, w}] in reading order. pins: [{i, f}] = item i starts at frame f (the reciter tapped).
 * skip: [{s,e}] places to ignore (wrong tries). Returns [{a, s, e, sure}] in frames, or null when it cannot be done.
 */
export function align(e, items, pins = [], skip = []) {
  const lv = levels(e), bad = (i) => skip.some((k) => i >= k.s && i < k.e), act = new Float64Array(e.length + 1);
  for (let i = 0; i < e.length; i++) act[i + 1] = act[i] + (-e[i] / 2 >= lv.line && !bad(i) ? 1 : 0);
  let gap = pauses(e, lv.line).filter((g) => !skip.some((k) => g.s >= k.s - 2 && g.e <= k.e + 2)); if (act[e.length] < 20) return null;
  const first = gap.length && gap[0].s <= 3 ? gap.shift().e : Math.max(0, e.findIndex((b, i) => -b / 2 >= lv.line && !bad(i)));
  let end = e.length; if (gap.length && gap[gap.length - 1].e >= e.length - 3) end = gap.pop().s;
  for (const k of skip) { let g = gap.find((v) => v.e >= k.s - 5 && v.s <= k.e + 5); if (!g) { g = { s: k.s, e: k.e }; gap.push(g); } else { g.s = Math.min(g.s, k.s); g.e = Math.max(g.e, k.e); } }
  gap.sort((x, y) => x.s - y.s); gap = gap.reduce((l, g) => { const q = l[l.length - 1]; if (q && g.s <= q.e + 3) q.e = Math.max(q.e, g.e); else l.push(g); return l; }, []);
  for (const p of pins) if (p.i > 0) { let g = gap.find((v) => p.f >= v.s - 45 && p.f <= v.e + 45); if (!g) { g = { s: p.f, e: p.f }; gap.push(g); } g.pin = p.i; }
  gap.sort((a, b) => a.s - b.s); const N = items.length, M = gap.length, G = gap.map((g) => Math.min(140, g.e - g.s)), med = pct(G, 0.5) || 40, spare = G.reduce((t, g) => t + Math.max(0, 1.1 * Math.log((g + 8) / (med + 8))), 0);
  if (N === 1) { const o = [{ a: items[0].a, s: first, e: end, sure: 1 }]; o.cost = spare + M * 0.25; o.pace = (act[end] - act[first]) / items[0].w; o.lv = lv; return o; }
  if (M < N - 1) return null;
  const W = items.reduce((s, v) => s + v.w, 0), total = act[end] - act[first], pace = total / W, pinAt = new Map(pins.map((p) => [p.i, p]));
  const pos = [act[first], ...gap.map((g) => act[g.s]), act[end]];
  const bonus = (k) => -1.1 * Math.log((G[k] + 8) / (med + 8)), cost = (d, w) => { if (d < 8) return 60; const x = Math.log(d / (w * pace)); return x * x * 7; };
  // best[j]: item i ends at gap j
  let prev = new Float64Array(M + 2).fill(Infinity), back = []; prev[0] = 0; let cum = 0;
  for (let i = 0; i < N; i++) {
    const cur = new Float64Array(M + 2).fill(Infinity), bk = new Int32Array(M + 2).fill(-1); cum += items[i].w; const goal = act[first] + cum * pace, slack = Math.max(2500, total * 0.18);
    const lastItem = i === N - 1, from = lastItem ? M + 1 : i + 1, to = lastItem ? M + 1 : M - (N - 2 - i), pin = pinAt.get(i + 1);
    for (let j = from; j <= to; j++) {
      if (!lastItem && Math.abs(pos[j] - goal) > slack && !(gap[j - 1].pin)) continue;
      if (pin && !(gap[j - 1] && gap[j - 1].pin === i + 1)) continue; if (!pin && !lastItem && gap[j - 1].pin) continue;
      for (let k = j - 1; k >= i; k--) { if (prev[k] === Infinity) continue; const d = pos[j] - pos[k]; if (d > items[i].w * pace * 5 + 600) break; const c = prev[k] + cost(d, items[i].w) + (lastItem || pin ? 0 : bonus(j - 1)); if (c < cur[j]) { cur[j] = c; bk[j] = k; } }
    }
    back.push(bk); prev = cur;
  }
  if (prev[M + 1] === Infinity) return null;
  const ends = []; let j = M + 1; for (let i = N - 1; i >= 0; i--) { ends[i] = j; j = back[i][j]; }
  const out = []; let s = first; for (let i = 0; i < N; i++) { const g = ends[i] <= M ? gap[ends[i] - 1] : null, f = g ? g.s : end, x = Math.abs(Math.log(Math.max(1, act[f] - act[s]) / (items[i].w * pace))); out.push({ a: items[i].a, s, e: f, sure: Math.max(0, Math.min(1, 1.25 - x)) }); if (g) s = g.e; }
  out.cost = (prev[M + 1] + spare) / N; out.pace = pace; out.lv = lv; return out;
}

/** Try with and without the opening words and the closing word, keep the best fit. */
export function alignBest(e, core, heads = [], tails = [], pins = [], skip = []) {
  let best = null;
  const H = [[]]; for (const h of heads) for (const x of H.slice()) H.push([...x, h]);
  for (const h of H) for (const t of [[], ...tails.map((v) => [v])]) { const its = [...h, ...core, ...t], r = align(e, its, pins.map((p) => ({ i: its.findIndex((v) => v.a === p.a), f: p.f })).filter((p) => p.i >= 0), skip); if (!r) continue; r.cost += t.reduce((s, v) => s + (v.rare || 0), 0) / its.length; if (!best || r.cost < best.cost - 1e-9) best = r; }
  return best;
}

/** When the reciter did not tap: find on which verse the recording ended. `guess` is what the live follower thought, `ref` is the reciter's usual pace. */
export function findEnd(e, list, guess, ref) {
  const heads = list.filter((v) => v.a < 0), first = list.filter((v) => v.a === 0), core = list.filter((v) => v.a > 0 && v.a < 1000), tail = list.filter((v) => v.a >= 1000), N = core.length;
  const lv = levels(e); let act = 0; for (const b of e) if (-b / 2 >= lv.line) act++; const near = (pace) => { let w = first.reduce((t, v) => t + v.w, 0), n = 0; while (n < N && w + core[n].w * 0.5 < act / 100 / pace) w += core[n++].w; return Math.max(1, n); };
  const g = guess >= list.length - 1 ? N : Math.max(1, core.findIndex((v) => v.a === list[guess].a) + 1), done = new Map(); let best = null;
  const attempt = (n) => { n = Math.max(1, Math.min(N, Math.round(n))); if (done.has(n)) return; const r = alignBest(e, [...first, ...core.slice(0, n)], heads, n === N ? tail : [], [], []); done.set(n, 1); if (!r) return; const p = r.pace / 100, d = ref ? Math.log(p / ref) / 0.12 : Math.log(p / 0.22) / 0.4; r.n = n; r.score = r.cost * (ref ? r.length : Math.sqrt(r.length)) + d * d * 0.5; if (!best || r.score < best.score) best = r; };
  // look widely first, then closely around the best places
  attempt(N); for (const c of [g, near(ref || 0.22)]) for (let d = -3; d <= 3; d++) attempt(c + d); if (!ref) for (const p of [0.13, 0.16, 0.19, 0.25, 0.29, 0.34, 0.4]) { const c = near(p); attempt(c - 1); attempt(c); attempt(c + 1); } for (let k = 0; k < 4 && best; k++) { const c = best.n; for (let d = -4; d <= 4; d++) attempt(c + d); if (best.n === c) break; }
  return best;
}

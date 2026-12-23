// Listening page. Works in three ways: one stand-alone file (window.LISTEN), a published folder (manifest.json), or inside the recorder.
(() => {
  const $ = (i) => document.getElementById(i), au = $('au'), ar = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const mm = (t) => { t = Math.max(0, Math.floor(t || 0)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
  const OPEN = 'أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ', AMEEN = 'آمِين', SADAQ = 'صَدَقَ اللَّهُ الْعَظِيمُ';
  let D, cur = null, idx = -1, rep = false, sleep = 0; const SP = [1, 0.75, 1.25, 1.5]; let sp = 0;
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const theme = (t) => { document.documentElement.dataset.theme = t; store.set('mr-theme', t); };
  if (store.get('mr-theme')) document.documentElement.dataset.theme = store.get('mr-theme');
  $('theme').onclick = () => { const d = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'); theme(d === 'dark' ? 'light' : 'dark'); };

  function show(n, a, play) {
    const s = D.surahs.find((x) => x.n === n) || D.surahs[0]; if (!s) return; cur = s; idx = -1; const m = $('main'); m.textContent = '';
    m.append(el('h1', '', 'سورة ' + s.name), el('p', 'by', D.reciter ? 'بصوت ' + D.reciter : ''));
    const t = el('div', 'text'); s.times.forEach(([ay], i) => {
      const e = el('span', 'ay' + (ay === -1 ? ' open' : ay === 0 ? ' bism' : ay >= 1000 ? ' close' : '')); e.dataset.i = i; e.textContent = ay === -1 ? OPEN : ay === 0 ? s.bism : ay >= 1000 ? (s.n === 1 ? AMEEN : SADAQ) : s.ayahs[ay - 1];
      if (ay > 0 && ay < 1000) e.append(' ', el('i', '', '\u06dd' + ar(ay))); e.onclick = () => { seek(i); go(true); }; t.append(e, ' ');
    }); m.append(t);
    const p = el('p', 'note'); p.append('نص القرآن: ', Object.assign(el('a', '', 'مشروع تنزيل'), { href: 'https://tanzil.net', target: '_blank', rel: 'noopener' }), '، رواية حفص عن عاصم. ', D.local ? '' : 'التلاوة تسجيل بشري حقيقي.'); m.append(p);
    const b = $('beads'); b.textContent = ''; const total = s.length || s.times[s.times.length - 1][2]; if (s.times.length < 90) s.times.forEach(([, x, y], i) => { const q = el('span'); q.style.flexGrow = Math.max(0.2, (s.times[i + 1] ? s.times[i + 1][1] : total) - x); q.append(el('b')); b.append(q); void y; }); else { const q = el('span'); q.append(el('b')); b.append(q); }
    b.setAttribute('aria-valuemax', Math.round(total)); $('len').textContent = mm(total); $('dock').hidden = false; document.title = `سورة ${s.name}${D.reciter ? ' | ' + D.reciter : ''}`;
    au.src = s.src; au.playbackRate = SP[sp]; const at = a != null ? s.times.findIndex((x) => x[0] === a) : -1; if (at > 0) { au.addEventListener('loadedmetadata', () => { seek(at); if (play) go(true); }, { once: true }); } else if (play) go(true); mark(0);
    if ('mediaSession' in navigator && window.MediaMetadata) { navigator.mediaSession.metadata = new MediaMetadata({ title: 'سورة ' + s.name, artist: D.reciter || '', album: 'المصحف المرتل' }); const h = { play: () => go(true), pause: () => go(false), previoustrack: () => step(-1), nexttrack: () => step(1) }; for (const k in h) try { navigator.mediaSession.setActionHandler(k, h[k]); } catch { /* old browser */ } }
  }
  const at = (t) => { let i = 0; cur.times.forEach(([, s], k) => { if (t >= s - 0.12) i = k; }); return i; };
  const seek = (i) => { au.currentTime = Math.max(0, cur.times[i][1] - 0.05); mark(au.currentTime); };
  const step = (d) => { const i = Math.max(0, Math.min(cur.times.length - 1, at(au.currentTime) + d)); seek(i); };
  const go = (p) => { if (p) { const r = au.play(); if (r) r.catch(() => {}); } else au.pause(); };
  function mark(t) {
    if (!cur) return; const i = at(t); $('now').textContent = mm(t); const total = cur.length || au.duration || 1, b = $('beads'); b.setAttribute('aria-valuenow', Math.round(t)); b.setAttribute('aria-valuetext', mm(t));
    if (b.children.length > 1) cur.times.forEach(([, s], k) => { const e = cur.times[k + 1] ? cur.times[k + 1][1] : total; b.children[k].firstChild.style.width = Math.max(0, Math.min(1, (t - s) / (e - s))) * 100 + '%'; }); else if (b.firstChild) b.firstChild.firstChild.style.width = Math.min(1, t / total) * 100 + '%';
    if (i !== idx) { if (rep && idx >= 0 && i === idx + 1 && !au.paused) { au.currentTime = Math.max(0, cur.times[idx][1] - 0.05); return; } idx = i; document.querySelectorAll('.ay').forEach((e, k) => { e.classList.toggle('on', k === i); if (k === i) { e.setAttribute('aria-current', 'true'); const r = e.getBoundingClientRect(); if (!au.paused && (r.top < 60 || r.bottom > innerHeight - 190)) e.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } else e.removeAttribute('aria-current'); }); }
    if (sleep && Date.now() > sleep) { go(false); sleep = 0; $('slp').setAttribute('aria-pressed', 'false'); $('slp').textContent = 'مؤقت النوم'; }
  }
  au.ontimeupdate = () => mark(au.currentTime); const ic = () => { $('ico').setAttribute('d', au.paused ? 'M7 4v16l13-8z' : 'M6 4h4v16H6zM14 4h4v16h-4z'); $('go').setAttribute('aria-label', au.paused ? 'تشغيل' : 'إيقاف مؤقت'); }; au.onplay = au.onpause = ic;
  au.onended = () => { ic(); const k = D.surahs.indexOf(cur); if (rep) { seek(idx); go(true); } else if (D.surahs[k + 1]) show(D.surahs[k + 1].n, null, true); };
  $('go').onclick = () => go(au.paused); $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
  $('rep').onclick = () => { rep = !rep; $('rep').setAttribute('aria-pressed', rep); }; $('spd').onclick = () => { sp = (sp + 1) % SP.length; au.playbackRate = SP[sp]; $('spd').textContent = 'السرعة ' + ar(SP[sp]).replace('.', '٫'); };
  $('slp').onclick = () => { const o = [0, 10, 20, 30, 60], c = +$('slp').dataset.m || 0, m = o[(o.indexOf(c) + 1) % o.length]; $('slp').dataset.m = m; sleep = m ? Date.now() + m * 6e4 : 0; $('slp').textContent = m ? `يقف بعد ${ar(m)} دقيقة` : 'مؤقت النوم'; $('slp').setAttribute('aria-pressed', !!m); };
  $('shr').onclick = async () => { const ay = cur.times[Math.max(0, idx)][0], u = D.single ? '' : location.href.split('#')[0] + `#${cur.n}:${ay > 0 && ay < 1000 ? ay : 1}`, d = { title: 'سورة ' + cur.name, text: `سورة ${cur.name}${D.reciter ? ' بصوت ' + D.reciter : ''}` }; if (u) d.url = u; if (D.single && D.file) { const f = D.file(); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], ...d }); } catch { /* closed */ } return; } } try { if (navigator.share) await navigator.share(d); else { await navigator.clipboard.writeText(u || d.text); $('shr').textContent = 'اتنسخ'; setTimeout(() => { $('shr').textContent = 'مشاركة'; }, 1500); } } catch { /* closed */ } };
  const bd = $('beads'), jump = (e) => { const r = bd.getBoundingClientRect(), f = Math.max(0, Math.min(1, (r.right - e.clientX) / r.width)); let t = f * (cur.length || au.duration || 0); if (bd.children.length > 1) for (let i = 0; i < bd.children.length; i++) { const q = bd.children[i].getBoundingClientRect(); if (e.clientX >= q.left - 2) { const s = cur.times[i][1], n = cur.times[i + 1] ? cur.times[i + 1][1] : cur.length; t = s + (n - s) * Math.max(0, Math.min(1, (q.right - e.clientX) / q.width)); break; } } au.currentTime = t; mark(t); }; let dn = false;
  bd.onpointerdown = (e) => { dn = true; bd.setPointerCapture && bd.setPointerCapture(e.pointerId); jump(e); }; bd.onpointermove = (e) => dn && jump(e); bd.onpointerup = bd.onpointercancel = () => { dn = false; };
  bd.onkeydown = (e) => { const k = { ArrowLeft: 5, ArrowRight: -5, ArrowUp: 5, ArrowDown: -5 }[e.key]; if (k) { au.currentTime = Math.max(0, au.currentTime + k); mark(au.currentTime); e.preventDefault(); } };
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/BUTTON|INPUT/.test(e.target.tagName)) { e.preventDefault(); go(au.paused); } });
  $('index').onclick = () => { const l = $('list'), w = el('div'); l.textContent = ''; const h = el('div', 'row'), x = el('button', 'x', 'إغلاق'); x.onclick = () => { l.hidden = true; $('index').focus(); }; h.append(el('h2', '', 'السور المسجلة'), x); w.append(h); D.surahs.forEach((s) => { const b = el('button'); b.append(el('span', '', `${ar(s.n)}. ${s.name}`), el('span', 'num time', mm(s.length))); b.onclick = () => { l.hidden = true; show(s.n, null, true); }; w.append(b); }); l.append(w); l.hidden = false; x.focus(); };

  const start = (d) => { D = d; if (!D.surahs.length) { $('main').append(el('div', 'empty', D.empty || 'لسه مفيش تلاوات منشورة هنا.')); $('index').hidden = true; return; } $('index').hidden = D.surahs.length < 2; const h = /#(\d+)(?::(\d+))?/.exec(location.hash); show(h ? +h[1] : D.surahs[0].n, h && h[2] ? +h[2] : null); };
  window.__listen = { start, show, seek, get state() { return { cur, idx }; } };
  if (window.LISTEN) start(window.LISTEN);
  else if (/[?&]local/.test(location.search) && window.indexedDB) import('./local.js').then((m) => m.load()).then(start).catch(() => start({ surahs: [], empty: 'افتح الصفحة دي من جوه المسجّل بعد ما تجهّز أول سورة.' }));
  else fetch('manifest.json').then((r) => r.json()).then(async (m) => { const q = m.surahs.length ? await (await fetch('../data/mushaf.json')).json() : null; start({ reciter: m.reciter, surahs: m.surahs.map((s) => ({ ...s, name: q.surahs[s.n - 1].name, ayahs: q.surahs[s.n - 1].ayahs, bism: q.surahs[s.n - 1].bism, src: s.file })) }); }).catch(() => start({ surahs: [] }));
})();

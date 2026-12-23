// One stand-alone page with the voice, the verses and the fonts inside it. It opens anywhere, even with no internet.
export function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
const safe = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
export const FONTS = ['amiri-quran', 'reem-kufi', 'plex-400', 'plex-600', 'plex-la-400', 'plex-la-600'];
/** files: {html, base, css, js, fonts: {name: Uint8Array}}. surah: {n, name, ayahs, bism, times, length}. */
export function singlePage(files, surah, reciter, mp3) {
  let base = files.base; for (const f of FONTS) base = base.replace(`url(../fonts/${f}.woff2)`, `url(data:font/woff2;base64,${b64(files.fonts[f])})`);
  const name = `سورة ${surah.name}.html`;
  const boot = `<script>(()=>{const b=atob(document.getElementById("snd").textContent),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);const L=${safe({ reciter, single: true, surahs: [surah] })};L.surahs[0].src=URL.createObjectURL(new Blob([u],{type:"audio/mpeg"}));L.file=((h)=>()=>new File([h],${safe(name)},{type:"text/html"}))("<!doctype html>"+document.documentElement.outerHTML);window.LISTEN=L})()</script>`;
  return files.html.replace(/<link rel="icon"[^>]*>\n?/, '').replace(/<link rel="stylesheet" href="\.\.\/css\/base\.css">\n?/, () => `<style>${base}</style>\n`).replace(/<link rel="stylesheet" href="listen\.css">\n?/, () => `<style>${files.css}</style>\n`)
    .replace(/<script src="listen\.js"><\/script>/, () => `<script type="text/plain" id="snd">${b64(mp3)}</script>\n${boot}\n<script>${files.js.replace(/<\/script/g, '<\\/script')}</script>`);
}

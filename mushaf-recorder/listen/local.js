// Shows the finished surahs that are kept on this device.
import * as DB from '../js/core/db.js';
export async function load() { const q = await (await fetch('../data/mushaf.json')).json(), f = await DB.all('finals'), set = (await DB.kv.get('set')) || {}; return { reciter: set.who || '', local: true, empty: 'لسه مفيش سورة جاهزة. افتح المسجّل واختار تنقية وتصدير.', surahs: f.map((x) => { const s = q.surahs[x.s - 1]; return { n: x.s, name: s.name, ayahs: s.ayahs, bism: s.bism, times: x.times, length: x.length, src: URL.createObjectURL(x.mp3) }; }) }; }

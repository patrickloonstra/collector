/* Collector: verzamel, orden en vind beeldreferenties terug. Alles staat lokaal in IndexedDB. */
(() => {
'use strict';
// In de Mac-app is de titelbalk weg; de bovenrand van het venster is dan de plek om het venster te verslepen.
if (window.collectorApp && window.collectorApp.platform === 'darwin') document.documentElement.dataset.shell = 'mac';

// ---------- Hulpjes ----------
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
function toast(msg, ms = 2600) {
  const t = h('div', { class: 'toast', text: msg });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), ms);
}
// ---------- Ongedaan maken (⌘Z): wat je weggooit, zet ⌘Z terug op dezelfde plek ----------
const undoStack = [];
const MOD = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';
/** Onthoudt wat er naar de prullenbak ging, en waar het op de wand lag. Roep aan vóór het weggooien. */
function rememberTrash(its) {
  if (!its.length) return;
  const ids = new Set(its.map(i => i.id));
  const tile = [...document.querySelectorAll('.wtile')].find(t => ids.has(t.dataset.id) && t.getClientRects().length), r = tile && tile.getBoundingClientRect();
  undoStack.push({ ids: [...ids], at: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null });
  if (undoStack.length > 30) undoStack.shift();
}
const trashedMsg = n => (n === 1 ? 'Naar de prullenbak' : n + ' items naar de prullenbak') + ' · ' + MOD + 'Z zet terug';
async function undoTrash() {
  const last = undoStack.pop();
  if (!last) return toast('Er is niets om ongedaan te maken');
  const its = last.ids.map(id => state.items.find(i => i.id === id)).filter(i => i && i.trashed);
  if (!its.length) return undoTrash(); // al teruggezet via de prullenbak: dan de stap daarvoor
  for (const it of its) { delete it.trashed; await DB.put('items', it); }
  dupIndex();
  toast(its.length === 1 ? 'Teruggezet' : its.length + ' items teruggezet');
  wall.at = last.at; renderAll(); welcome(its);
}
/** Fouten gaan in de app naar het logboek, zodat ze terug te vinden zijn. */
function logError(text) {
  console.warn(text);
  if (document.documentElement.dataset.store === 'http') fetch('api/log', { method: 'POST', headers: { 'X-Collector': '1' }, body: String(text).slice(0, 4000) }).catch(() => {});
}
addEventListener('error', e => logError('Fout in de interface: ' + (e.error && e.error.stack || e.message)));
addEventListener('unhandledrejection', e => logError('Fout in de interface: ' + (e.reason && e.reason.stack || e.reason)));
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
// ---------- Geluid: kleine, zachte geluidjes, in de app zelf gemaakt (geen bestanden). Uit te zetten in Instellingen. ----------
const sfx = (() => {
  let ac = null, last = {};
  const ctx = () => { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); } if (ac.state === 'suspended') ac.resume().catch(() => {}); return ac; };
  // één toon: frequentie (of glijdend van f naar f2), duur, volume, golfvorm
  const tone = (a, t, f, f2, dur, vol, type = 'sine') => {
    const o = a.createOscillator(), g = a.createGain(); o.type = type;
    o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  };
  const noise = (a, t, dur, vol, freq) => {
    const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); src.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    g.gain.value = vol; src.connect(f).connect(g).connect(a.destination); src.start(t);
  };
  // Bewust heel zacht en rond: alleen zuivere tonen (sinus), geen ruis of scherpe golfvormen.
  const play = {
    add: (a, t) => { tone(a, t, 660, 0, 0.12, 0.014); tone(a, t + 0.06, 990, 0, 0.16, 0.009); },     // zacht omhoog: er komt iets bij
    remove: (a, t) => { tone(a, t, 520, 90, 0.24, 0.016); tone(a, t + 0.22, 1600, 0, 0.03, 0.004); }, // zakt weg, met een klein tikje: de beeldbuis gaat uit
    collect: (a, t) => { tone(a, t, 700, 1050, 0.1, 0.01); },                                          // licht omhoog: in de bak
    like: (a, t) => { tone(a, t, 1175, 0, 0.35, 0.01); tone(a, t + 0.05, 1760, 0, 0.4, 0.006); },     // belletje in de verte
    pop: (a, t) => { tone(a, t, 420, 160, 0.07, 0.012); },
    empty: (a, t, n = 8) => { for (let i = 0; i < n; i++) tone(a, t + i * 0.06, 380 + Math.random() * 200, 140, 0.07, 0.01); },
  };
  return (kind, n) => {
    if (state.sound === false || !play[kind]) return;
    const now = performance.now(); if (now - (last[kind] || 0) < 60) return; last[kind] = now; // geen stapel geluid bij veel tegelijk
    try { const a = ctx(); if (a) play[kind](a, a.currentTime + 0.01, n); } catch (e) { /* geen geluid: dan niet */ }
  };
})();
function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fmtDate = ts => new Date(ts).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB';
function domainOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
function isUrl(s) { return /^https?:\/\/\S+$/i.test(s.trim()); }

// ---------- Opslag ----------
const IdbDB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('collector', 3);
      r.onupgradeneeded = () => {
        const d = r.result, mk = (s, o) => { if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, o); };
        for (const s of ['libs', 'items', 'spaces', 'cols']) mk(s, { keyPath: 'id' });
        for (const s of ['thumbs', 'fulls', 'meta', 'embs']) mk(s);
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  req(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => res(r ? r.result : undefined);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
  all(s) { return this.req(s, 'readonly', o => o.getAll()); },
  async entries(s) {
    const t = this.db.transaction(s, 'readonly'), o = t.objectStore(s), k = o.getAllKeys(), v = o.getAll();
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
    return k.result.map((key, i) => [key, v.result[i]]);
  },
  get(s, k) { return this.req(s, 'readonly', o => o.get(k)); },
  put(s, v, k) { return this.req(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k)); },
  del(s, k) { return this.req(s, 'readwrite', o => o.delete(k)); },
};

/** In de Mac-app: dezelfde opslaglaag, maar dan naar de bibliotheekmap op schijf via de lokale server. */
const HttpDB = {
  http: true, info: null,
  blob: s => s === 'thumbs' || s === 'fulls' || s === 'embs',
  async call(method, url, body, headers) {
    const r = await fetch('api/' + url, { method, body, headers: { 'X-Collector': '1', ...(headers || {}) } });
    if (!r.ok) { let why = ''; try { why = (await r.json()).error || ''; } catch (e) { /* geen uitleg */ } throw new Error(why || 'fout ' + r.status); }
    return r;
  },
  async open() { this.info = await (await this.call('GET', 'info')).json(); },
  async all(s) { return (await this.call('GET', 'store/' + s)).json(); },
  async entries() {
    const o = await (await this.call('GET', 'embeddings')).json();
    return Object.entries(o).map(([id, b64]) => [id, new Float32Array(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer)]);
  },
  async get(s, k) {
    if (s === 'meta') return (await this.call('GET', 'meta/' + encodeURIComponent(k))).json();
    if (this.blob(s)) { const r = await fetch('api/blob/' + s + '/' + encodeURIComponent(k)); return r.ok ? r.blob() : undefined; }
    return (await this.call('GET', 'store/' + s + '/' + encodeURIComponent(k))).json();
  },
  async put(s, v, k, opt) {
    if (s === 'meta') return this.call('PUT', 'meta/' + encodeURIComponent(k), JSON.stringify(v));
    if (this.blob(s)) {
      const body = v instanceof Blob ? v : new Blob([v]);
      const head = { 'Content-Type': (v instanceof Blob && v.type) || 'application/octet-stream' };
      if (opt && opt.name) head['X-Name'] = encodeURIComponent(opt.name);
      return this.call('PUT', 'blob/' + s + '/' + encodeURIComponent(k), body, head);
    }
    return this.call('PUT', 'store/' + s + '/' + encodeURIComponent(v.id), JSON.stringify(v));
  },
  async del(s, k) { return this.call('DELETE', (this.blob(s) ? 'blob/' : 'store/') + s + '/' + encodeURIComponent(k)); },
};
/** Alleen voor de losse demo: alles in het geheugen, voor als de browser geen opslag geeft (bijvoorbeeld een bestand dat je dubbelklikt in Safari). */
const MemDB = {
  mem: true, keyed: new Set(['libs', 'items', 'spaces', 'cols']), s: {},
  st(n) { return this.s[n] || (this.s[n] = new Map()); },
  async open() {},
  async all(n) { return [...this.st(n).values()]; },
  async entries(n) { return [...this.st(n).entries()]; },
  async get(n, k) { return this.st(n).get(k); },
  async put(n, v, k) { this.st(n).set(this.keyed.has(n) ? v.id : k, v); },
  async del(n, k) { this.st(n).delete(k); },
};
let DB = document.documentElement.dataset.store === 'http' ? HttpDB : IdbDB;

const state = {
  libs: [], items: [], spaces: [], cols: [],
  libId: null,
  view: { kind: 'all' },      // all | bookmarks | unsorted | trash | tag | col | collections | space (= canvas van een collectie)
  sort: 'new',
  q: '', color: null,
  selected: new Set(),
  size: 200, gap: 1, radius: 0,
  display: 'wall',   // wall (Ontdek) of grid (Raster)
  bak: [],           // verzamelbak: ids die je met C hebt opgepakt
  tagsOpen: false,
  when: '',          // tijdfilter in de zijbalk: '' (altijd), 'week', 'maand' of 'jaar'
};
/** Tijdfilter: hoe ver terug, in milliseconden. */
const WHEN = { week: ['Afgelopen week', 7 * 864e5], maand: ['Afgelopen maand', 30 * 864e5], jaar: ['Afgelopen jaar', 365 * 864e5] };
const inWhen = (i, w = state.when) => !w || !WHEN[w] || Date.now() - (i.created || 0) <= WHEN[w][1];
const urls = { thumb: new Map(), full: new Map() };
function blobUrl(kind, id) {
  const m = urls[kind];
  if (!m.has(id)) m.set(id, DB.get(kind === 'thumb' ? 'thumbs' : 'fulls', id).then(b => b ? URL.createObjectURL(b) : ''));
  return m.get(id);
}
function dropUrls(id) {
  for (const m of [urls.thumb, urls.full]) { const p = m.get(id); if (p) p.then(u => u && URL.revokeObjectURL(u)); m.delete(id); }
}
const saveMeta = () => DB.put('meta', { libId: state.libId, size3: state.size, gap: state.gap, radius: state.radius, bak: state.bak, tagsOpen: state.tagsOpen, sort: state.sort, ai: AI.on, modeKeys: state.modeKeys, sound: state.sound !== false }, 'settings');
const libItems = () => state.items.filter(i => i.lib === state.libId && !i.trashed);
const trashItems = () => state.items.filter(i => i.lib === state.libId && i.trashed);
const libCols = () => state.cols.filter(c => c.lib === state.libId);
const colItems = id => libItems().filter(i => (i.cols || []).includes(id));
const curCols = () => state.view.kind === 'col' || state.view.kind === 'space' ? [state.view.id] : [];
const hasSource = i => i.type === 'link' || isUrl(i.source || '');
const visual = it => it.type === 'image' || !!it.remote;
const allTags = it => [...(it.tags || []), ...(it.auto || [])];

// ---------- Kleur ----------
const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgbOf = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
function dist(a, b) { // "redmean": goedkope benadering van waargenomen kleurverschil
  const rm = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}
function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let hh = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh = (hh * 60 + 360) % 360;
  }
  return [hh, s, l];
}
function colorName(rgb) {
  const [hh, s, l] = hsl(rgb);
  if (l < 0.13) return 'zwart';
  if (l > 0.9 && s < 0.25) return 'wit';
  if (s < 0.13) return 'grijs';
  if (hh >= 18 && hh < 62 && s < 0.4 && l > 0.68) return 'beige';
  if (hh >= 10 && hh < 48 && l < 0.38) return 'bruin';
  if (hh < 14 || hh >= 345) return 'rood';
  if (hh < 42) return 'oranje';
  if (hh < 68) return 'geel';
  if (hh < 165) return 'groen';
  if (hh < 195) return 'turquoise';
  if (hh < 248) return 'blauw';
  if (hh < 292) return 'paars';
  return 'roze';
}
function paletteOf(data) {
  const bins = new Map(); let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = [0, 0, 0, 0]);
    bin[0] += r; bin[1] += g; bin[2] += b; bin[3]++; n++;
  }
  if (!n) return [];
  const sorted = [...bins.values()].map(b => ({ rgb: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], c: b[3] })).sort((a, b) => b.c - a.c);
  const picked = [];
  for (const s of sorted) {
    const near = picked.find(p => dist(p.rgb, s.rgb) < 70);
    if (near) near.c += s.c;
    else if (picked.length < 6) picked.push({ rgb: s.rgb, c: s.c });
  }
  return picked.sort((a, b) => b.c - a.c).map(p => ({ hex: hex(...p.rgb), pct: Math.round(p.c / n * 100) })).filter(p => p.pct >= 2);
}
function autoTags({ palette, w, h: hh, mime, name }) {
  const t = [];
  for (const p of palette) { if (p.pct < 14) continue; const nm = colorName(rgbOf(p.hex)); if (!t.includes(nm)) t.push(nm); if (t.length >= 3) break; }
  if (palette.length) {
    const tot = palette.reduce((a, p) => a + p.pct, 0) || 1;
    const lum = palette.reduce((a, p) => a + hsl(rgbOf(p.hex))[2] * p.pct, 0) / tot;
    const sat = palette.reduce((a, p) => a + hsl(rgbOf(p.hex))[1] * p.pct, 0) / tot;
    if (lum < 0.28) t.push('donker'); else if (lum > 0.78) t.push('licht');
    if (sat < 0.1) t.push('zwart-wit'); else if (sat > 0.6) t.push('kleurrijk');
  }
  if (w && hh) t.push(w / hh > 1.15 ? 'liggend' : w / hh < 0.87 ? 'staand' : 'vierkant');
  if (/gif/.test(mime || '')) t.push('gif');
  if (/svg/.test(mime || '')) t.push('vector');
  if (/^(screenshot|schermafbeelding|cleanshot)/i.test(name || '')) t.push('screenshot');
  return t;
}

// ---------- Beeld analyseren ----------
async function loadBitmap(blob) {
  try { return await createImageBitmap(blob); } catch { /* bv. SVG in sommige browsers */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Geen afbeelding')); img.src = url; });
    if (!img.naturalWidth) { img.width = 800; img.height = 600; }
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function analyse(blob) {
  const bmp = await loadBitmap(blob);
  const w = bmp.width || bmp.naturalWidth, hh = bmp.height || bmp.naturalHeight;
  const sc = Math.min(1, 720 / w, 1800 / hh);
  const c = h('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(hh * sc));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const thumb = await new Promise(res => c.toBlob(b => res(b), 'image/webp', 0.82));
  const s = h('canvas'); s.width = s.height = 48;
  const sx = s.getContext('2d', { willReadFrequently: true });
  sx.drawImage(bmp, 0, 0, 48, 48);
  const palette = paletteOf(sx.getImageData(0, 0, 48, 48).data);
  const ph = lookHash(bmp);
  if (bmp.close) bmp.close();
  return { w, h: hh, thumb: thumb || blob, palette, ph };
}

// ---------- Dubbele beelden herkennen ----------
/** Vingerafdruk van het bestand zelf: twee keer precies hetzelfde bestand geeft dezelfde uitkomst. */
async function fileHash(blob) {
  try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join(''); }
  catch (e) { return ''; }
}
/** Vingerafdruk van wat er te zien is (64 bits): hetzelfde beeld in een andere maat of een ander bestandstype lijkt hierop. */
function lookHash(src) {
  try {
    const mid = h('canvas'); mid.width = mid.height = 64;
    const mx = mid.getContext('2d'); mx.imageSmoothingQuality = 'high'; mx.fillStyle = '#fff'; mx.fillRect(0, 0, 64, 64); mx.drawImage(src, 0, 0, 64, 64);
    const c = h('canvas'); c.width = 9; c.height = 8;
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(mid, 0, 0, 9, 8);
    const d = x.getImageData(0, 0, 9, 8).data, lum = i => d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    let out = '';
    for (let r = 0; r < 8; r++) { let byte = 0; for (let k = 0; k < 8; k++) byte = (byte << 1) | (lum(r * 9 + k) > lum(r * 9 + k + 1) ? 1 : 0); out += byte.toString(16).padStart(2, '0'); }
    return out;
  } catch (e) { return ''; }
}
const bits32 = n => { n -= (n >>> 1) & 0x55555555; n = (n & 0x33333333) + ((n >>> 2) & 0x33333333); return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
let dupMemo = { key: null, groups: [] }, keepers = new Set();
/** Groepen van beelden die dubbel zijn: precies hetzelfde bestand, of hetzelfde beeld in een andere maat. Het beste beeld staat vooraan. */
function dupGroups() {
  const its = libItems().filter(i => i.type === 'image' && (i.hash || i.ph));
  const key = state.libId + '|' + its.map(i => i.id + (i.hash ? 'h' : '') + (i.ph ? 'p' : '')).join();
  if (dupMemo.key === key) return dupMemo.groups;
  const root = its.map((_, i) => i), find = i => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, join = (a, b) => { root[find(a)] = find(b); };
  const seen = new Map();
  its.forEach((it, i) => { if (!it.hash) return; if (seen.has(it.hash)) join(i, seen.get(it.hash)); else seen.set(it.hash, i); });
  // Op het oog: bijna dezelfde vingerafdruk én dezelfde verhouding. Egale beelden doen niet mee, die lijken te snel op elkaar.
  const look = its.map((it, i) => { if (!it.ph || !it.w) return null; const hi = parseInt(it.ph.slice(0, 8), 16), lo = parseInt(it.ph.slice(8), 16), n = bits32(hi) + bits32(lo); return n < 10 || n > 54 ? null : { i, hi, lo, ar: it.w / it.h }; }).filter(Boolean);
  for (let a = 0; a < look.length; a++) for (let b = a + 1; b < look.length; b++) {
    const p = look[a], q = look[b];
    if (bits32((p.hi ^ q.hi) >>> 0) + bits32((p.lo ^ q.lo) >>> 0) <= 2 && Math.abs(p.ar - q.ar) / p.ar < 0.03) join(p.i, q.i);
  }
  const sets = new Map();
  its.forEach((it, i) => { const r = find(i); if (!sets.has(r)) sets.set(r, []); sets.get(r).push(it); });
  const worth = it => (it.w || 0) * (it.h || 0);
  const groups = [...sets.values()].filter(g => g.length > 1).map(g => ({ items: g.sort((a, b) => worth(b) - worth(a) || (b.size || 0) - (a.size || 0) || a.created - b.created), exact: g.every(i => i.hash && i.hash === g[0].hash) }));
  groups.sort((a, b) => b.items[0].created - a.items[0].created);
  keepers = new Set(groups.map(g => g.items[0].id));
  dupMemo = { key, groups };
  return groups;
}
/** Geeft beelden die nog geen vingerafdruk hebben er een, rustig op de achtergrond. Daarna weet de zijbalk of er dubbele zijn. */
let dupBusy = false;
async function dupIndex() {
  if (dupBusy || DEMO) return; dupBusy = true;
  try {
    const todo = libItems().filter(i => i.type === 'image' && (!i.hash || !i.ph)); let n = 0;
    for (const it of todo) {
      if (it.trashed) continue;
      try {
        if (!it.hash) it.hash = DB.http ? (await (await DB.call('GET', 'hash/' + encodeURIComponent(it.id))).json()).hash : await fileHash(await DB.get('fulls', it.id));
        if (!it.ph) { const tb = await DB.get('thumbs', it.id); if (tb) { const bmp = await loadBitmap(tb); it.ph = lookHash(bmp); if (bmp.close) bmp.close(); } }
        if (it.hash || it.ph) await DB.put('items', it);
      } catch (e) { /* dit beeld slaan we over; de rest gaat door */ }
      if (++n % 150 === 0) { renderSide(); await new Promise(r => setTimeout(r, 30)); }
    }
    if (n) renderSide();
  } finally { dupBusy = false; }
}
function warnIcon() {
  const s = h('span', { class: 'warn', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><path d="M8 2.2 14.3 13H1.7Z"/><path d="M8 6.4v3.2"/><path d="M8 11.3v.1"/></svg>';
  return s;
}
/** Houdt per groep het beste beeld; tags, collecties, hartje, titel, notitie en bron van de andere gaan mee. De rest gaat naar de prullenbak. */
async function cleanDups() {
  const groups = dupGroups(), n = groups.reduce((t, g) => t + g.items.length - 1, 0);
  if (!n) return;
  const loose = groups.filter(g => !g.exact).length;
  if (!await dialog({ title: 'Dubbele opruimen?', text: (n === 1 ? '1 beeld gaat' : n + ' beelden gaan') + ' naar de prullenbak. Per groep blijft het grootste beeld staan, met alle tags en collecties van de andere.' + (loose ? ' In ' + (loose === 1 ? '1 groep' : loose + ' groepen') + ' is het hetzelfde beeld in een andere maat: kijk die even na.' : '') + ' Je haalt ze altijd terug uit de prullenbak.', ok: 'Opruimen' })) return;
  rememberTrash(groups.flatMap(g => g.items.slice(1)));
  for (const g of groups) {
    const [keep, ...rest] = g.items;
    for (const o of rest) {
      keep.tags = [...new Set([...(keep.tags || []), ...(o.tags || [])])]; keep.cols = [...new Set([...(keep.cols || []), ...(o.cols || [])])];
      keep.liked = keep.liked || o.liked; keep.title = keep.title || o.title; keep.note = keep.note || o.note; keep.source = keep.source || o.source;
      o.trashed = Date.now(); await DB.put('items', o);
    }
    await DB.put('items', keep);
  }
  state.selected.clear(); toast(nItems(n) + ' naar de prullenbak'); setView({ kind: 'all' });
}

// ---------- Toevoegen ----------
let askedPersist = false;
async function addImage(blob, meta = {}) {
  // Staat precies dit bestand er al, dan komt het er niet nog eens bij. Sleep je het in een collectie, dan gaat het bestaande beeld daarheen.
  const hash = await fileHash(blob);
  if (hash && !meta.adopt) {
    const twin = libItems().find(i => i.hash === hash);
    if (twin) {
      const add = curCols().filter(c => !(twin.cols || []).includes(c));
      if (add.length) { twin.cols = [...(twin.cols || []), ...add]; await DB.put('items', twin); }
      throw Object.assign(new Error('dit beeld staat al in je bibliotheek'), { kind: 'dup', twin });
    }
  }
  let info;
  try { info = await analyse(blob); } catch (e) { throw Object.assign(new Error('kan dit beeld niet lezen'), { kind: 'decode' }); }
  const item = {
    id: uid(), lib: state.libId, type: 'image',
    title: meta.title || '', note: meta.note || '', source: meta.source || '',
    cols: meta.cols || curCols(), tags: meta.tags || [], auto: autoTags({ palette: info.palette, w: info.w, h: info.h, mime: blob.type, name: meta.name }),
    palette: info.palette, w: info.w, h: info.h, mime: blob.type, size: blob.size, created: Date.now(),
  };
  if (meta.maker) item.maker = String(meta.maker).slice(0, 200);
  if (hash) item.hash = hash;
  if (info.ph) item.ph = info.ph;
  if (item.source) { const d = domainOf(item.source); if (d) item.auto.push(d); }
  if (meta.adopt) await DB.call('POST', 'adopt', JSON.stringify({ id: item.id, name: meta.adopt }), { 'Content-Type': 'application/json' });
  else await DB.put('fulls', blob, item.id, { name: meta.name || item.title });
  await DB.put('thumbs', info.thumb, item.id);
  await DB.put('items', item);
  state.items.unshift(item);
  if (!askedPersist && navigator.storage && navigator.storage.persist) { askedPersist = true; navigator.storage.persist().catch(() => {}); }
  return item;
}
async function addLink(url, remoteImage, meta = {}) {
  const d = domainOf(meta.page || url);
  const item = {
    id: uid(), lib: state.libId, type: 'link', url, remote: remoteImage ? url : '',
    title: meta.title || '', note: '', source: meta.page || url, cols: curCols(), tags: [], auto: [remoteImage ? 'afbeelding' : 'link', d].filter(Boolean),
    palette: [], created: Date.now(),
  };
  await DB.put('items', item);
  state.items.unshift(item);
  return item;
}
/** Hexcodes in geplakte tekst: "#F5A800", "f5a800, #fe6100" of één per regel. Alleen als er verder niets in staat. */
function hexList(text) {
  const parts = String(text || '').trim().split(/[\s,;|]+/).filter(Boolean);
  if (!parts.length || parts.length > 24) return null;
  const out = [];
  for (const raw of parts) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
    if (!m || (!raw.startsWith('#') && !/[a-f]/i.test(m[1]) && parts.length === 1 && m[1].length === 3)) return null; // "123" is gewoon een getal
    const x = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
    out.push('#' + x.toUpperCase());
  }
  return out;
}
const colorPalette = cs => cs.map(c => ({ hex: c.toLowerCase(), pct: Math.round(100 / cs.length) }));
/** Een kleur of een kleurcombinatie als kaart. */
async function addColor(colors) {
  const item = { id: uid(), lib: state.libId, type: 'color', colors, title: '', note: '', source: '', cols: curCols(), tags: [], auto: ['kleur'], palette: colorPalette(colors), created: Date.now() };
  await DB.put('items', item); state.items.unshift(item);
  return item;
}
async function addNote(text) {
  const item = { id: uid(), lib: state.libId, type: 'note', text: String(text).slice(0, 20000), title: '', note: '', source: '', cols: curCols(), tags: [], auto: ['notitie'], palette: [], created: Date.now() };
  await DB.put('items', item); state.items.unshift(item);
  return item;
}
/** Een beeld van internet via de motor (die mag elke site ophalen, de pagina zelf niet). */
async function linkBlob(url) {
  const r = await DB.call('POST', 'linkimage', JSON.stringify({ url }), { 'Content-Type': 'application/json' });
  return r.blob();
}
/** Een pagina wordt een kaart: titel, beschrijving, voorbeeldbeeld, site en icoon. */
async function addRichLink(url, info, meta = {}) {
  const item = await addLink(url, false, { title: meta.title || info.title, page: meta.page });
  if (info.description) item.desc = info.description;
  if (info.site) item.site = info.site;
  if (info.icon) item.icon = info.icon;
  if (info.color) item.color = info.color;
  if (info.image) {
    try {
      const a = await analyse(await linkBlob(info.image));
      await DB.put('thumbs', a.thumb, item.id);
      item.preview = true; item.palette = a.palette;
    } catch (e) { logError('Voorbeeldbeeld van ' + url + ' niet opgehaald: ' + e.message); }
  }
  await DB.put('items', item);
  return item;
}
async function addUrl(url, meta = {}) {
  url = url.trim();
  const looksImage = /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(url) || url.startsWith('data:image/');
  if (DB.http && isUrl(url)) {
    let info = null;
    const slow = setTimeout(() => toast('Link ophalen…'), 700);
    try { info = await (await DB.call('POST', 'linkinfo', JSON.stringify({ url }), { 'Content-Type': 'application/json' })).json(); }
    catch (e) { logError('Link ophalen mislukt: ' + url + ' (' + e.message + ')'); }
    try {
      if (info && info.kind === 'image') {
        try { return await addImage(await linkBlob(info.url), { source: meta.page || url, title: meta.title }); }
        catch (e) { logError('Beeld van ' + url + ' niet opgehaald: ' + e.message); }
      }
      if (info && info.kind === 'page') return await addRichLink(url, info, meta);
    } finally { clearTimeout(slow); }
    return addLink(url, looksImage || meta.image, meta);
  }
  try {
    const r = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
    const b = await r.blob();
    if (r.ok && b.type.startsWith('image/')) return await addImage(b, { source: meta.page || (url.startsWith('data:') ? '' : url), title: meta.title });
  } catch { /* andere site staat ophalen niet toe: dan bewaren we de link */ }
  if (url.startsWith('data:')) throw new Error('Kon de afbeelding niet lezen');
  return addLink(url, looksImage || meta.image, meta);
}
/** Bestanden die Collector (nog) niet kan toevoegen: zeg welke, en wanneer het wel kan. */
function tellUnsupported(files) {
  if (!files.length) return;
  const kind = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(f.name || '') ? 'video' : /pdf/.test(f.type) || /\.pdf$/i.test(f.name || '') ? 'pdf' : 'anders';
  const kinds = new Set(files.map(kind)), name = files[0].name || 'Dit bestand';
  const why = kinds.size === 1 && kinds.has('video') ? 'video kan Collector nog niet bewaren; dat komt in een volgende versie' : kinds.size === 1 && kinds.has('pdf') ? 'Collector bewaart beelden, nog geen PDF\'s' : 'Collector bewaart alleen beelden (JPG, PNG, WebP, GIF, HEIC)';
  toast(files.length === 1 ? name + ' is niet toegevoegd: ' + why + '.' : files.length + ' bestanden zijn niet toegevoegd: ' + why + '.', 7000);
  logError('Niet ondersteund, overgeslagen: ' + files.map(f => (f.name || '?') + ' (' + (f.type || 'onbekend type') + ')').join(', '));
}
async function addFiles(files, extra, onStep) {
  const all = [...files], imgs = all.filter(f => f.type.startsWith('image/'));
  tellUnsupported(all.filter(f => !f.type.startsWith('image/')));
  const out = []; let dups = 0, i = 0;
  for (const f of imgs) {
    if (onStep) onStep(++i, imgs.length);
    try { out.push(await addImage(f, { name: f.name, title: (f.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/^image$/i, ''), ...extra })); }
    catch (e) {
      if (e.kind === 'dup') { dups++; continue; }
      const name = f.name || 'bestand';
      toast(e.kind === 'decode' ? name + ': dit bestandstype kan Collector nog niet openen' : name + ' bewaren mislukt: ' + e.message, 6000);
      logError('Toevoegen mislukt: ' + name + ' (' + (f.type || 'onbekend type') + ', ' + f.size + ' bytes): ' + (e.stack || e.message));
    }
  }
  if (dups) { toast(dups === 1 ? '1 beeld stond al in je bibliotheek en is overgeslagen' : dups + ' beelden stonden al in je bibliotheek en zijn overgeslagen', 6000); if (!out.length) renderAll(); }
  return out;
}
/** Verwerkt een drop of plakactie. Geeft de nieuwe items terug. */
/** Een map (met submappen) die je erin sleept: alle bestanden erin, en de naam van de map. */
async function readDropped(dt) {
  const entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return null;
  const files = [], dirs = [];
  const walk = async e => {
    if (e.isFile) { if (!/^\./.test(e.name)) files.push(await new Promise((ok, no) => e.file(ok, no))); return; }
    if (!e.isDirectory) return;
    const rd = e.createReader();
    for (;;) { const batch = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!batch.length) break; for (const c of batch) await walk(c); }
  };
  for (const e of entries) { if (e.isDirectory) dirs.push(e.name); await walk(e); }
  return { files, dirs };
}
/** Een hele map toevoegen: alle beelden erin (ook uit submappen), samen in een collectie met de naam van de map. */
async function addFolder(files, name) {
  const all = [...files], imgs = all.filter(f => f.type.startsWith('image/')), rest = all.length - imgs.length;
  if (!imgs.length) { toast((name ? 'In "' + name + '"' : 'In deze map') + ' staan geen beelden die Collector kan bewaren.', 6000); return []; }
  let col = null;
  if (name && !state.view.id) {
    col = libCols().find(c => c.name === name);
    if (!col) { col = { id: uid(), lib: state.libId, name, created: Date.now() }; await DB.put('cols', col); state.cols.push(col); }
  }
  const t = progress('Map binnenhalen');
  const out = await addFiles(imgs, col ? { cols: [col.id] } : {}, (i, n) => t.set(i + ' van ' + n + ' beelden'));
  t.done();
  toast(out.length + (out.length === 1 ? ' beeld' : ' beelden') + (col ? ' in de collectie "' + col.name + '"' : ' toegevoegd') + (rest ? '. ' + rest + (rest === 1 ? ' ander bestand' : ' andere bestanden') + ' (geen beeld) overgeslagen.' : '.'), 6000);
  return out;
}
/** Een melding die blijft staan zolang iets bezig is, met de voortgang erin. */
function progress(label) {
  const el = h('div', { class: 'toast blijft', text: label + '…' }); $('#toasts').append(el);
  return { set: txt => { el.textContent = label + ': ' + txt; }, done: () => el.remove() };
}
async function ingest(dt) {
  const out = [];
  const folder = dt.items && dt.items.length ? await readDropped(dt).catch(() => null) : null;
  if (folder) { out.push(...await addFolder(folder.files, folder.dirs.length === 1 ? folder.dirs[0] : '')); out.quiet = true; return out; } // addFolder meldt zelf al wat er gebeurde
  if (dt.files && dt.files.length) out.push(...await addFiles(dt.files));
  if (!out.length) {
    const html = dt.getData && dt.getData('text/html');
    const uri = dt.getData && (dt.getData('text/uri-list') || dt.getData('text/plain'));
    let url = '';
    if (html) { const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html); if (m) url = m[1].replace(/&amp;/g, '&'); }
    if (!url && uri) url = uri.split(/\r?\n/).find(l => l && !l.startsWith('#')) || '';
    if (url && (isUrl(url) || url.startsWith('data:image/'))) {
      try { out.push(await addUrl(url)); } catch (e) { toast(e.message); }
    }
  }
  return out;
}
function afterAdd(items, at, quiet) {
  dupIndex();
  if (!items.length) return;
  sfx('add');
  if (!quiet) toast(items.length === 1 ? 'Toegevoegd' : items.length + ' items toegevoegd');
  wall.at = at || null; // de wand legt nieuwe beelden waar je ze losliet, anders midden in beeld
  renderAll();
  welcome(items);
  aiIndex();
}
/** Een nieuw beeld komt er als een rimpeling in te liggen. Op de wand ligt het al waar je het losliet; in het raster scrollen we ernaartoe. */
function welcome(items) {
  if (state.view.kind === 'space') return;
  const ids = [...new Set(items.map(it => it.id))], last = ids[ids.length - 1];
  const done = () => { for (const id of ids.slice(-6)) ripple(id, { arrive: true }); }; // bij een hele stapel alleen de laatste paar
  if (wall.on) { requestAnimationFrame(() => requestAnimationFrame(done)); return; }
  const card = document.querySelector('#grid .card[data-id="' + last + '"]');
  if (!card) return;
  card.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
  setTimeout(done, calm.matches ? 0 : 420);
}
async function screenshot() {
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true }); }
  catch { return; }
  try {
    const v = h('video'); v.srcObject = stream; v.muted = true; await v.play();
    await new Promise(r => setTimeout(r, 350));
    const c = h('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const it = await addImage(blob, { title: 'Schermafbeelding ' + new Date().toLocaleString('nl-NL'), tags: ['screenshot'] });
    afterAdd([it]);
  } finally { stream.getTracks().forEach(t => t.stop()); }
}

// ---------- Voorbeelden ----------
/** Voorbeelden uit open museumcollecties (rechtenvrij): Rijksmuseum, Art Institute of Chicago, Cleveland Museum of Art.
 *  De lijst staat in voorbeelden-musea.json; de beelden worden bij het laden opgehaald. Zonder internet: getekende voorbeelden. */
async function addMuseumSamples() {
  let list = [];
  try { list = Array.isArray(window.COLLECTOR_MUSEA) ? window.COLLECTOR_MUSEA : await (await fetch('voorbeelden-musea.json')).json(); } catch (e) { return addSamples(); }
  // Zonder de motor (webversie, losse demo) kan de pagina alleen musea gebruiken die ophalen vanuit een pagina toestaan.
  if (!DB.http) list = list.filter(w => !/^https:\/\/openaccess-cdn\.clevelandart\.org/.test(w.beeld)); // de losse demo heeft ze er zelf in (data:)
  const t = progress('Voorbeelden uit musea'), out = []; let n = 0;
  const haal = async w => DB.http ? (await DB.call('POST', 'museum', JSON.stringify({ url: w.beeld }), { 'Content-Type': 'application/json' })).blob() : (await fetch(w.beeld, { mode: 'cors' })).blob();
  const queue = [...list];
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let w; (w = queue.shift());) {
      try {
        const blob = await haal(w); if (!blob.type.startsWith('image/')) continue;
        out.push(await addImage(blob, { title: w.titel, maker: w.maker, name: (w.maker + ' ' + w.titel).replace(/[^\p{L}\p{N} ]+/gu, '').slice(0, 80), source: w.bron, note: w.jaar + ' · ' + w.museum + ' · rechtenvrij (publiek domein)', tags: ['voorbeeld'] }));
      } catch (e) { if (e && e.kind !== 'dup') logError('Voorbeeld ophalen mislukt: ' + w.bron + ': ' + (e.message || e)); }
      t.set(++n + ' van ' + list.length);
    }
  }));
  t.done();
  if (!out.length) return addSamples();
  afterAdd(out, null, true);
  toast(out.length + ' werken uit het Rijksmuseum, het Art Institute of Chicago en het Cleveland Museum of Art. Weggooien kan altijd.', 7000);
}
async function addSamples() {
  const specs = [
    ['Zonsondergang', 900, 1200, ['#ff7a3d', '#ffd166', '#7b2d5b']],
    ['Diepzee', 1200, 800, ['#0b2545', '#13a4b4', '#8de4d5']],
    ['Mos', 1000, 1000, ['#2f4f2f', '#8fbf5a', '#e8f0c2']],
    ['Inkt', 800, 1100, ['#111111', '#555555', '#f4f4f4']],
    ['Kersenbloesem', 1200, 900, ['#ffd6e0', '#ff8fab', '#fff6f0']],
    ['Terracotta', 900, 900, ['#b5532a', '#e8b98a', '#3a2418']],
    ['Lavendel', 800, 1200, ['#5e3fbf', '#c9b6ff', '#f3eefe']],
    ['Signaal', 1400, 800, ['#ffe600', '#111111', '#ff2e2e']],
  ];
  const out = [];
  for (const [name, w, hh, cols] of specs) {
    const c = h('canvas'); c.width = w; c.height = hh;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, w * 0.3, hh);
    g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
    x.fillStyle = g; x.fillRect(0, 0, w, hh);
    x.fillStyle = cols[2];
    x.beginPath(); x.arc(w * 0.68, hh * 0.36, Math.min(w, hh) * 0.24, 0, 7); x.fill();
    x.fillStyle = cols[0]; x.globalAlpha = 0.85;
    x.fillRect(w * 0.1, hh * 0.62, w * 0.42, hh * 0.26);
    x.globalAlpha = 1;
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    out.push(await addImage(blob, { title: name, tags: ['voorbeeld'] }));
  }
  afterAdd(out);
}

// ---------- Filteren ----------
const shuffleKeys = new Map();
const shuffleKey = id => { if (!shuffleKeys.has(id)) shuffleKeys.set(id, Math.random()); return shuffleKeys.get(id); };
function sortItems(a) {
  const key = i => { const p = i.palette && i.palette[0]; if (!p) return 1000; const c = hsl(rgbOf(p.hex)); return c[1] < 0.13 ? 500 + c[2] * 100 : c[0]; };
  a = a.slice();
  if (state.sort === 'old') a.sort((x, y) => x.created - y.created);
  else if (state.sort === 'title') a.sort((x, y) => (x.title || '\uffff').localeCompare(y.title || '\uffff', 'nl'));
  else if (state.sort === 'color') a.sort((x, y) => key(x) - key(y));
  else if (state.sort === 'shuffle') a.sort((x, y) => shuffleKey(x.id) - shuffleKey(y.id));
  else a.sort((x, y) => y.created - x.created);
  return a;
}
function visibleItems() {
  const v = state.view;
  if (v.kind === 'dups') return dupGroups().flatMap(g => g.items);
  let a = v.kind === 'trash' ? trashItems() : libItems();
  if (v.kind === 'unsorted') a = a.filter(i => !(i.cols || []).length);
  else if (v.kind === 'bookmarks') a = a.filter(hasSource);
  else if (v.kind === 'liked') a = a.filter(i => i.liked);
  else if (v.kind === 'tag') a = a.filter(i => allTags(i).includes(v.tag));
  else if (v.kind === 'col') a = a.filter(i => (i.cols || []).includes(v.id));
  if (state.soort && v.kind !== 'trash') a = a.filter(i => allTags(i).includes(state.soort));
  if (state.when && v.kind !== 'trash') a = a.filter(i => inWhen(i));
  const toks = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  let ranked = false;
  if (toks.length) {
    const lit = new Set(a.filter(i => {
      const hay = [i.title, i.maker, i.desc, i.site, i.note, i.text, i.source, i.url, ...allTags(i), ...(i.cols || []).map(id => (state.cols.find(c => c.id === id) || {}).name), ...(i.palette || []).map(p => p.hex)].join(' ').toLowerCase();
      return toks.every(t => hay.includes(t));
    }));
    if (AI.on && AI.qEmb && AI.qText === state.q) { // AI: wat er op het beeld te zien is
      // Score ten opzichte van hoe sterk een beeld op willekeurige tekst reageert; dat maakt de grens bruikbaar.
      const sc = a.map(i => { const e = AI.embs.get(i.id); return [i, e ? dot(AI.qEmb, e) - aiBase(i.id, e) : -1]; });
      AI.scores = new Map(sc.map(x => [x[0].id, x[1]]));
      const top = Math.max(0, ...sc.map(x => x[1]));
      a = sc.filter(x => lit.has(x[0]) || (x[1] >= AI_MIN && x[1] >= top - AI_BAND)).sort((x, y) => (lit.has(y[0]) - lit.has(x[0])) || y[1] - x[1]).map(x => x[0]);
      ranked = true;
    } else a = a.filter(i => lit.has(i));
  }
  if (!state.color) return ranked ? a : sortItems(a);
  const c = rgbOf(state.color);
  return a.map(i => {
    let best = Infinity;
    for (const p of i.palette || []) if (p.pct >= 4) best = Math.min(best, dist(c, rgbOf(p.hex)) - Math.min(p.pct, 40) * 0.6);
    return [i, best];
  }).filter(x => x[1] < 115).sort((x, y) => x[1] - y[1]).map(x => x[0]);
}
/** Beelden met een vergelijkbaar kleurpalet. */
function similar(it, n = 6) {
  const e = AI.on && AI.embs.get(it.id);
  if (e) return libItems().filter(o => o.id !== it.id && AI.embs.has(o.id)).map(o => [o, dot(e, AI.embs.get(o.id))]).sort((x, y) => y[1] - x[1]).slice(0, n).map(x => x[0]);
  if (!it.palette || !it.palette.length) return [];
  const a = it.palette.slice(0, 4).map(p => [rgbOf(p.hex), p.pct]);
  return libItems().filter(o => o.id !== it.id && o.palette && o.palette.length).map(o => {
    const b = o.palette.map(p => rgbOf(p.hex));
    let sc = 0, tot = 0;
    for (const [rgb, pct] of a) { let best = 1e9; for (const q of b) best = Math.min(best, dist(rgb, q)); sc += best * pct; tot += pct; }
    return [o, sc / tot];
  }).filter(x => x[1] < 150).sort((x, y) => x[1] - y[1]).slice(0, n).map(x => x[0]);
}
function tagCounts() {
  const m = new Map();
  for (const i of libItems()) {
    for (const t of i.tags || []) { const e = m.get(t) || { n: 0, user: false }; e.n++; e.user = true; m.set(t, e); }
    for (const t of i.auto || []) { const e = m.get(t) || { n: 0, user: false }; e.n++; m.set(t, e); }
  }
  return [...m.entries()].sort((a, b) => (b[1].user - a[1].user) || b[1].n - a[1].n || a[0].localeCompare(b[0]));
}

// ---------- Menu en dialoog ----------
function openMenu(anchor, entries) {
  const m = $('#menu'); m.classList.remove('big'); m.replaceChildren();
  for (const e of entries) {
    if (e === '-') m.append(h('hr'));
    else if (e.head) m.append(h('div', { class: 'mhead', text: e.head }));
    else m.append(h('button', { type: 'button', class: (e.on ? 'on ' : '') + (e.danger ? 'danger' : ''), onclick: () => { closeMenu(); e.run(); } }, e.label));
  }
  m.hidden = false;
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = clamp(r.left, 8, innerWidth - mw - 8) + 'px';
  m.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 6) : r.bottom + 6) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', menuAway, { once: true }), 0);
}
function menuAway(e) { if ($('#menu').contains(e.target)) document.addEventListener('pointerdown', menuAway, { once: true }); else closeMenu(); }
function closeMenu() { $('#menu').hidden = true; $('#menu').classList.remove('big'); }

function dialog({ title, text, value, ok = 'Opslaan', danger, placeholder }) {
  return new Promise(res => {
    const d = $('#dlg');
    const input = value !== undefined ? h('input', { type: 'text', value, placeholder: placeholder || '' }) : null;
    const done = v => { d.close(); res(v); };
    const form = h('form', { method: 'dialog', onsubmit: e => { e.preventDefault(); done(input ? input.value.trim() : true); } },
      h('h3', { text: title }), text && h('p', { text }), input,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', onclick: () => done(null) }, 'Annuleren'),
        h('button', { type: 'submit', class: 'btn primary' }, ok)));
    d.replaceChildren(form);
    d.oncancel = () => res(null);
    d.showModal();
    if (input) { input.focus(); input.select(); }
  });
}

// ---------- Zijbalk ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Voert een schermwissel uit met een zachte overgang, waar de browser dat kan. */
function smooth(fn) {
  if (document.startViewTransition && !calm.matches && !document.hidden) { try { const t = document.startViewTransition(fn); const stil = () => {}; t.ready.catch(stil); t.finished.catch(stil); t.updateCallbackDone.catch(stil); return; } catch (e) { /* dan zonder overgang */ } }
  fn();
}
function setView(v) {
  state.view = v; state.selected.clear();
  $('#side').classList.remove('open');
  smooth(renderAll);
}
function renderSide() {
  const lib = state.libs.find(l => l.id === state.libId);
  const items = libItems();
  const v = state.view;
  const item = (label, count, view, cur, extra) => h('button', { type: 'button', class: 'nav-item', 'data-drop': view.kind === 'col' || view.kind === 'space' ? 'col:' + view.id : null, 'aria-current': cur ? 'true' : null, onclick: () => setView(view) }, extra, h('span', { class: 'label', text: label }), count != null && h('span', { class: 'count', text: count }));
  const nav = $('#nav'); nav.replaceChildren(
    item('Alles', items.length, { kind: 'all' }, v.kind === 'all'),
    item('Bladwijzers', items.filter(hasSource).length, { kind: 'bookmarks' }, v.kind === 'bookmarks'),
    item('Inbox', items.filter(i => !(i.cols || []).length).length, { kind: 'unsorted' }, v.kind === 'unsorted'),
    item('Favorieten', items.filter(i => i.liked).length, { kind: 'liked' }, v.kind === 'liked'),
    item('Prullenbak', trashItems().length, { kind: 'trash' }, v.kind === 'trash'),
    ...(dupGroups().length ? [item('Dubbele beelden', dupGroups().reduce((t, g) => t + g.items.length - 1, 0), { kind: 'dups' }, v.kind === 'dups', warnIcon())] : []),
    h('h2', null, 'Wanneer'),
    ...Object.entries(WHEN).map(([k, [label]]) => h('button', { type: 'button', class: 'nav-item when', 'data-when': k, 'aria-pressed': state.when === k ? 'true' : 'false', onclick: () => { state.when = state.when === k ? '' : k; renderAll(); } },
      h('span', { class: 'label', text: label }), h('span', { class: 'count', text: items.filter(i => inWhen(i, k)).length }))),
    ...sideColors(items),
    h('h2', null, 'Collecties', h('button', { type: 'button', title: 'Nieuwe collectie', 'aria-label': 'Nieuwe collectie', onclick: async () => { const c = await newCol(); if (c) setView({ kind: 'col', id: c.id }); } }, '+')),
    ...(libCols().length ? libCols().map(c => colRow(c, (v.kind === 'col' || v.kind === 'space') && v.id === c.id)) : [h('div', { class: 'nav-empty', text: 'Groepeer beelden per onderwerp, als raster of op een vrij canvas.' })]),
  );

  const tags = tagCounts();
  nav.append(h('h2', { class: 'fold' }, h('button', { type: 'button', class: 'foldbtn', 'aria-expanded': state.tagsOpen ? 'true' : 'false', onclick: () => { state.tagsOpen = !state.tagsOpen; saveMeta(); renderSide(); } }, 'Tags', h('span', { class: 'foldn', text: tags.length || '' }))));
  if (state.tagsOpen || v.kind === 'tag') {
    if (!tags.length) nav.append(h('div', { class: 'nav-empty', text: 'Tags verschijnen zodra je iets toevoegt.' }));
    for (const [t, e] of tags) nav.append(item(t, e.n, { kind: 'tag', tag: t }, v.kind === 'tag' && v.tag === t, !e.user && h('span', { class: 'auto-dot', title: 'Automatische tag' })));
  }

  const bytes = a => a.reduce((t, i) => t + (i.size || 0), 0), tr = trashItems();
  $('#storage').replaceChildren(h('span', { text: nItems(items.length) + ' · ' + fmtSize(bytes(items)) + (DB.http ? ' in je map' : ' in deze browser') }));
  if (tr.length) $('#storage').append(h('button', { type: 'button', class: 'btn-text', title: 'Maakt ' + fmtSize(bytes(tr)) + ' vrij', onclick: emptyTrash }, 'Prullenbak legen (' + fmtSize(bytes(tr)) + ')'));
}
/** Een collectie in de zijbalk: de laatste beelden erbij, zodat je ziet wat erin zit. */
function colRow(c, cur, onclick) {
  const its = colItems(c.id), strip = h('span', { class: 'colstrip' });
  for (const it of its.filter(visual).slice(0, 3)) strip.append(thumbEl(it));
  if (!strip.children.length) strip.append(h('span', { class: 'colstrip-empty' }));
  return h('button', { type: 'button', class: 'nav-item colrow', 'data-drop': 'col:' + c.id, 'aria-current': cur ? 'true' : null, onclick: onclick || (() => setView(colView(c))) },
    strip, h('span', { class: 'label', text: c.name }), h('span', { class: 'count', text: its.length }));
}
/** Zoeken op kleur in de zijbalk: de kleuren die het meest in je eigen beelden voorkomen, gedempt tot je er een kiest. */
function sideColors(items) {
  const cols = sharePalette(items, 7);
  if (state.color && !cols.includes(state.color)) cols.push(state.color);
  if (cols.length < 3) return [];
  return [h('h2', null, 'Kleur'), h('div', { class: 'side-colors' + (state.color ? ' picking' : '') }, cols.map(c => h('button', {
    type: 'button', class: 'swatch', style: { background: c }, title: colorName(rgbOf(c)), 'aria-label': 'Zoek op kleur: ' + colorName(rgbOf(c)),
    'aria-pressed': state.color === c ? 'true' : 'false', onclick: () => setColor(state.color === c ? null : c) })))];
}
function setColor(c) {
  state.color = c;
  if (['space', 'collections'].includes(state.view.kind)) state.view = { kind: 'all' };
  renderAll();
}
function libMenu() {
  const lib = state.libs.find(l => l.id === state.libId);
  openMenu($('#btnSettings'), [
    { head: 'Bibliotheken' },
    ...state.libs.map(l => ({ label: l.name, on: l.id === state.libId, run: () => { state.libId = l.id; saveMeta(); setView({ kind: 'all' }); } })),
    '-',
    { label: 'Nieuwe bibliotheek', run: async () => {
      const name = await dialog({ title: 'Nieuwe bibliotheek', value: '', placeholder: 'Bijv. Huisstijl klant X', ok: 'Maken' });
      if (!name) return;
      const l = { id: uid(), name, created: Date.now() };
      await DB.put('libs', l); state.libs.push(l); state.libId = l.id; saveMeta(); setView({ kind: 'all' });
    } },
    { label: 'Naam wijzigen', run: async () => {
      const name = await dialog({ title: 'Naam wijzigen', value: lib.name });
      if (!name) return;
      lib.name = name; await DB.put('libs', lib); renderAll();
    } },
    state.libs.length > 1 && { label: 'Bibliotheek verwijderen', danger: true, run: async () => {
      const n = libItems().length;
      if (!await dialog({ title: '"' + lib.name + '" verwijderen?', text: n + ' items en ' + libCols().length + ' collecties verdwijnen. Dit kun je niet terugdraaien.', ok: 'Verwijderen' })) return;
      for (const i of state.items.filter(x => x.lib === lib.id)) await purgeItem(i);
      for (const c of libCols()) await DB.del('cols', c.id);
      state.cols = state.cols.filter(c => c.lib !== lib.id);
      await DB.del('libs', lib.id);
      state.libs = state.libs.filter(l => l.id !== lib.id);
      state.libId = state.libs[0].id; saveMeta(); setView({ kind: 'all' });
    } },
  ].filter(Boolean));
}

// ---------- Raster ----------
const inkt = hex => { const n = parseInt(hex.slice(1), 16), l = (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255; return l > 0.6 ? 'rgba(0,0,0,.72)' : 'rgba(255,255,255,.9)'; };
function colorCard(it) {
  const cs = it.colors || [];
  return h('div', { class: 'linkcard colorcard' + (cs.length > 1 ? ' multi' : '') }, cs.map(c => h('div', { class: 'cc-band', style: { background: c, color: inkt(c) } }, h('span', { text: c }))));
}
function linkCard(it) {
  if (it.type === 'color') return colorCard(it);
  if (it.type === 'note') return h('div', { class: 'linkcard notecard' }, h('div', { class: 'notetext', text: it.text || '' }));
  const dom = domainOf(it.url) || it.url, rich = it.preview || it.desc || it.icon;
  if (!rich) return h('div', { class: 'linkcard' },
    h('div', null, h('div', { class: 'dom', text: it.title || dom }), h('div', { class: 'ttl', text: it.url })));
  const card = h('div', { class: 'linkcard rich' + (it.preview ? ' has-img' : '') });
  if (it.preview) {
    const img = h('img', { class: 'lc-img', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    img.onerror = () => { img.remove(); card.classList.remove('has-img'); };
    blobUrl('thumb', it.id).then(u => { if (u) img.src = u; else img.onerror(); });
    card.append(img);
  }
  card.append(h('div', { class: 'lc-body' },
    h('div', { class: 'lc-site' }, it.icon ? h('img', { class: 'lc-icon', src: it.icon, alt: '', draggable: 'false' }) : null, h('span', { text: it.site || dom })),
    h('div', { class: 'lc-title', text: it.title || dom }),
    it.desc ? h('div', { class: 'lc-desc', text: it.desc }) : null));
  return card;
}
function thumbEl(it) {
  if ((it.type === 'link' && !it.remote) || it.type === 'color' || it.type === 'note') return linkCard(it);
  const img = h('img', { alt: it.title || '', loading: 'lazy', decoding: 'async', draggable: 'false' });
  if (it.remote) { img.referrerPolicy = 'no-referrer'; img.src = it.remote; }
  else {
    blobUrl('thumb', it.id).then(u => { if (!img.dataset.gif) img.src = u; });
    // Een GIF speelt gewoon af: eerst de stilstaande miniatuur, dan het echte bestand (niet bij "minder beweging").
    if (isGif(it) && !calm.matches) blobUrl('full', it.id).then(u => { if (u) { img.dataset.gif = '1'; img.src = u; } });
  }
  return img;
}
const isGif = it => it.type === 'image' && /gif/i.test(it.mime || '');
let lastVisible = [];
function stackCard(name, sub, items, onclick) {
  const stack = h('span', { class: 'stack' });
  items.slice(0, 4).forEach((it, i) => {
    const el = it.type === 'image' || it.remote || it.type === 'color' ? thumbEl(it) : h('span', { class: 'stack-link', text: domainOf(it.url) || 'link' });
    el.classList.add('s' + i); stack.append(el);
  });
  return h('button', { type: 'button', class: 'ccard', onclick }, stack, h('span', { class: 'ccard-name', text: name }), h('span', { class: 'ccard-count', text: sub }));
}
const nItems = n => n + (n === 1 ? ' item' : ' items');
const colView = c => ({ kind: c.view === 'grid' ? 'col' : 'space', id: c.id }); // een collectie opent standaard als canvas
const colCard = c => { const its = colItems(c.id); return stackCard(c.name, nItems(its.length), its, () => setView(colView(c))); };
/** Schakelaar Raster | Canvas bovenin een collectie. */
function viewToggle(c, cur) {
  const go = kind => { if (kind === cur) return; c.view = kind === 'space' ? 'canvas' : 'grid'; DB.put('cols', c); setView({ kind, id: c.id }); };
  return h('div', { class: 'vt', role: 'group', 'aria-label': 'Weergave van de collectie' },
    h('button', { type: 'button', 'aria-pressed': cur === 'col' ? 'true' : 'false', onclick: () => go('col') }, 'Timeline'),
    h('button', { type: 'button', 'aria-pressed': cur === 'space' ? 'true' : 'false', onclick: () => go('space') }, 'Canvas'));
}
async function deleteCol(col) {
  if (!await dialog({ title: '"' + col.name + '" verwijderen?', text: 'De beelden blijven in je bibliotheek staan. Notities op het canvas verdwijnen.', ok: 'Verwijderen' })) return;
  for (const it of state.items) if ((it.cols || []).includes(col.id)) { it.cols = it.cols.filter(x => x !== col.id); await DB.put('items', it); }
  await DB.del('cols', col.id); state.cols = state.cols.filter(c => c.id !== col.id);
  if (sp.space === col) sp.space = null;
  setView({ kind: 'collections' });
}
function dayLabel(ts) {
  const d = new Date(ts), now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days === 0) return 'Vandaag'; if (days === 1) return 'Gisteren';
  const t = d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function renderGrid() {
  const v = state.view;
  const overview = v.kind === 'collections';
  const list = lastVisible = overview ? [] : visibleItems();
  const grid = $('#grid'); grid.replaceChildren();
  grid.style.setProperty('--col', state.size + 'px');
  $('#viewLibrary').classList.toggle('selecting', state.selected.size > 0 || v.kind === 'trash');
  // Gesorteerd op datum: een kopje per dag, met een knop om die dag in één keer te selecteren.
  const byDay = new Map(), dayOf = it => new Date(it.created).toDateString();
  if ((state.sort === 'new' || state.sort === 'old') && !state.color && !state.q && !overview) for (const it of list) { const k = dayOf(it); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it.id); }
  let day = null;
  for (const it of list) {
    if (byDay.size && dayOf(it) !== day) {
      day = dayOf(it); const ids = byDay.get(day);
      grid.append(h('div', { class: 'grp' }, h('strong', { text: dayLabel(it.created) }), h('span', { text: nItems(ids.length) }),
        v.kind !== 'trash' && h('button', { type: 'button', class: 'btn-text', onclick: () => { const all = ids.every(i => state.selected.has(i)); ids.forEach(i => all ? state.selected.delete(i) : state.selected.add(i)); renderGrid(); } }, ids.every(i => state.selected.has(i)) ? 'Deselecteer' : 'Selecteer')));
    }
    const card = h('button', { type: 'button', draggable: v.kind === 'trash' ? null : 'true', class: 'card' + (state.selected.has(it.id) ? ' sel' : ''), 'data-id': it.id, 'aria-label': it.title || (it.type === 'link' ? it.url : 'Afbeelding') });
    if (it.type === 'image' || it.remote) {
      const ph = h('span', { class: 'ph' }, thumbEl(it));
      ph.style.aspectRatio = it.w ? it.w + ' / ' + it.h : '4 / 3';
      card.append(ph);
    } else card.append(linkCard(it));
    card.append(h('span', { class: 'check' }), h('span', { class: 'cap', text: it.title || domainOf(it.source || '') || '' }));
    if (v.kind === 'dups') card.append(h('span', { class: 'dupmark' + (keepers.has(it.id) ? ' keep' : ''), text: keepers.has(it.id) ? 'blijft' : 'dubbel' }));
    if (v.kind !== 'trash') card.append(h('span', { class: 'heart' + (it.liked ? ' on' : ''), title: 'Favoriet (⌥-klik)', text: '♥' }));
    if (AI.scores && AI.scores.has(it.id)) card.dataset.score = AI.scores.get(it.id).toFixed(3);
    grid.append(card);
  }
  // Ontdek (drijvende wand) of Raster
  const useWall = state.display === 'wall' && !overview && v.kind !== 'trash' && v.kind !== 'dups' && list.length >= WALL_MIN && !state.selected.size;
  $('#gridWrap').hidden = useWall; $('#wall').hidden = !useWall;
  if (useWall) {
    // Zoeken op de wand: 'filter' laat alleen de treffers over; 'magneet' trekt ze naar het midden en laat de rest vervaagd aan de rand;
    // 'licht' laat alles liggen en dimt wat niet past.
    let show = list; wall.match = null;
    if (state.q && tune.search !== 'filter') {
      const q = state.q; state.q = ''; const all = visibleItems(); state.q = q;
      const hit = new Set(list.map(i => i.id)); wall.match = hit;
      show = tune.search === 'magneet' ? [...list, ...all.filter(i => !hit.has(i.id))] : all;
    }
    $('#wall').dataset.search = tune.search;
    wallShow(show);
  } else wallStop();
  grid.querySelectorAll('.card').forEach((c, i) => { if (i < 36) c.style.setProperty('--i', i); });
  // Tabbladen onderin
  const mode = v.kind === 'collections' ? 'collections' : useWall ? 'wall' : 'library';
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-pressed', b.dataset.mode === mode ? 'true' : 'false');
  // Kop en actieve filters
  const f = $('#filters'), col = v.kind === 'col' && state.cols.find(c => c.id === v.id);
  if (v.kind === 'col' && !col) return setView({ kind: 'collections' });
  if (v.kind === 'dups' && !list.length) return setView({ kind: 'all' });
  const title = { tag: '#' + v.tag, bookmarks: 'Bladwijzers', unsorted: 'Inbox', liked: 'Favorieten', trash: 'Prullenbak', dups: 'Dubbele beelden', collections: 'Collecties', col: col && col.name }[v.kind] || 'Alles';
  const count = v.kind === 'collections' ? libCols().length + (libCols().length === 1 ? ' collectie' : ' collecties') : nItems(list.length);
  f.replaceChildren(h('h1', { text: title }), h('span', { class: 'n', text: count }));
  if (col) f.append(viewToggle(col, 'col'));
  if (state.color && !overview) f.append(h('span', { class: 'chip' }, h('i', { style: { background: state.color } }), 'Kleur ' + state.color, h('button', { type: 'button', 'aria-label': 'Kleurfilter wissen', onclick: () => setColor(null) }, '×')));
  if (state.soort && !overview && v.kind !== 'trash' && v.kind !== 'dups') f.append(h('span', { class: 'chip' }, state.soort[0].toUpperCase() + state.soort.slice(1), h('button', { type: 'button', 'aria-label': 'Soort wissen', onclick: () => { state.soort = ''; renderAll(); } }, '×')));
  if (state.when && !overview && v.kind !== 'trash' && v.kind !== 'dups') f.append(h('span', { class: 'chip' }, WHEN[state.when][0], h('button', { type: 'button', 'aria-label': 'Tijdfilter wissen', onclick: () => { state.when = ''; renderAll(); } }, '×')));
  if (state.q && !overview) f.append(h('span', { class: 'chip' }, '"' + state.q + '"', h('button', { type: 'button', 'aria-label': 'Zoekterm wissen', onclick: () => { state.q = ''; $('#q').value = ''; renderGrid(); } }, '×')));
  const act = (label, run, cls) => f.append(h('button', { type: 'button', class: 'btn small ' + (cls || ''), onclick: run }, label));
  if (col) act('Exporteer als PDF', () => exportColPdf(col));
  if (col) act('Delen', () => openShare(col));
  if (col) act('Meer', e => openMenu(e.currentTarget, [
    { label: 'Naam wijzigen', run: async () => { const name = await dialog({ title: 'Naam wijzigen', value: col.name }); if (name) { col.name = name; await DB.put('cols', col); renderAll(); } } },
    { label: 'Collectie verwijderen', danger: true, run: () => deleteCol(col) }]));
  if (v.kind === 'trash' && list.length) act('Prullenbak legen', emptyTrash, 'danger');
  if (v.kind === 'dups') { f.append(h('span', { class: 'dupnote', text: 'Per groep blijft het grootste beeld staan; tags, collecties en hartjes gaan mee.' })); act('Dubbele opruimen', cleanDups); }
  if (v.kind === 'collections') act('Nieuwe collectie', async () => { const c = await newCol(); if (c) setView({ kind: 'col', id: c.id }); });

  // Subtabs, sorteren en grootte
  const tabs = $('#tabs'); tabs.replaceChildren();
  if (['all', 'bookmarks', 'unsorted', 'trash'].includes(v.kind))
    for (const [k, label] of [['all', 'Alles'], ['bookmarks', 'Bladwijzers'], ['unsorted', 'Inbox'], ['trash', 'Prullenbak']])
      tabs.append(h('button', { type: 'button', class: 'tab', 'aria-pressed': v.kind === k ? 'true' : 'false', onclick: () => setView({ kind: k }) }, label));
  $('#subtools').hidden = overview;

  // Uitgelichte collecties (in "Alles") en de overzichten
  const feat = $('#featured'); feat.replaceChildren(); feat.className = 'featured' + (overview ? ' wall' : '');
  if (v.kind === 'all' && !state.q && !state.color) feat.append(...libCols().map(colCard));
  if (v.kind === 'collections') feat.append(...libCols().map(colCard));
  feat.hidden = !feat.children.length;

  const empty = $('#empty');
  const say = (ttl, txt, ...btns) => { empty.hidden = false; empty.replaceChildren(h('h2', { text: ttl }), h('p', null, txt), h('div', { class: 'row' }, btns)); };
  const btn = (label, run, primary) => h('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), onclick: run }, label);
  empty.hidden = true;
  if (overview) {
    if (v.kind === 'collections' && !libCols().length) say('Nog geen collecties', 'Een collectie is een groep beelden rond één onderwerp, zoals "Typografie" of "Moodboard najaar". Bekijk hem als raster, of leg de beelden vrij neer op een canvas met notities erbij. Een beeld kan in meerdere collecties zitten.', btn('Nieuwe collectie', async () => { const c = await newCol(); if (c) setView({ kind: 'col', id: c.id }); }, true));
  } else if (!list.length) {
    if (v.kind === 'trash') say('De prullenbak is leeg', 'Wat je verwijdert blijft hier staan tot je de prullenbak leegt.');
    else if (v.kind === 'col' && !state.q && !state.color) say('Deze collectie is nog leeg', 'Sleep of plak hier beelden, of selecteer ze in je bibliotheek en kies "Naar collectie".', btn('Bestanden kiezen', () => $('#file').click(), true), btn('Naar bibliotheek', () => setView({ kind: 'all' })));
    else if (!libItems().length) {
      empty.hidden = false;
      empty.replaceChildren(h('div', { class: 'start' },
        h('h2', { text: 'Sleep je beelden hierheen' }),
        h('div', { class: 'row' }, btn('Map kiezen', () => $('#folder').click(), true), btn('Bestanden kiezen', () => $('#file').click()), btn('Voorbeelden uit musea', addMuseumSamples))));
    } else say('Niets gevonden', 'Geen items die bij dit filter passen.', btn('Filters wissen', () => { state.q = ''; state.color = null; $('#q').value = ''; setView({ kind: 'all' }); }));
  }
  renderSelbar();
  measureWave();
  renderBak();
}
function renderSelbar() {
  const bar = $('#selbar'), n = state.selected.size;
  bar.hidden = !n;
  if (!n) return;
  const b = (label, run) => h('button', { type: 'button', onclick: run }, label);
  const sel = () => [...state.selected].map(id => state.items.find(i => i.id === id)).filter(Boolean);
  const done = msg => { state.selected.clear(); if (msg) toast(msg); renderAll(); };
  bar.replaceChildren(h('strong', { text: n + ' geselecteerd' }));
  if (state.view.kind === 'trash') bar.append(
    b('Terugzetten', async () => { for (const it of sel()) { delete it.trashed; await DB.put('items', it); } done('Teruggezet'); }),
    b('Definitief verwijderen', bulkDelete));
  else bar.append(...[
    b('Tag toevoegen', bulkTag),
    b('Naar collectie', e => colMenu(e.currentTarget, [...state.selected])),
    state.view.kind === 'col' && b('Uit collectie halen', async () => { const id = state.view.id; for (const it of sel()) { it.cols = (it.cols || []).filter(x => x !== id); await DB.put('items', it); } done('Uit de collectie gehaald'); }),
    b('Verwijderen', bulkDelete)].filter(Boolean));
  bar.append(b('Klaar', () => done()));
}
async function newCol() {
  const name = await dialog({ title: 'Nieuwe collectie', value: '', placeholder: 'Bijv. Typografie', ok: 'Maken' });
  if (!name) return null;
  const c = { id: uid(), lib: state.libId, name, created: Date.now() };
  await DB.put('cols', c); state.cols.push(c);
  return c;
}
function colMenu(anchor, ids) {
  const put = async c => {
    for (const id of ids) { const it = state.items.find(i => i.id === id); if (it && !(it.cols || []).includes(c.id)) { it.cols = [...(it.cols || []), c.id]; await DB.put('items', it); } }
    state.selected.clear(); toast((ids.length === 1 ? 'Item' : ids.length + ' items') + ' in "' + c.name + '" gezet');
    if (detailId != null) { renderSide(); openDetail(detailId); } else renderAll();
    colPulse(c);
  };
  openMenu(anchor, [{ head: 'Naar collectie' }, ...libCols().map(c => ({ label: c.name, run: () => put(c) })), libCols().length ? '-' : null,
    { label: 'Nieuwe collectie', run: async () => { const c = await newCol(); if (c) put(c); } }].filter(Boolean));
}
async function bulkTag() {
  const t = await dialog({ title: 'Tag toevoegen', value: '', placeholder: 'Bijv. typografie', ok: 'Toevoegen' });
  if (!t) return;
  const tag = t.toLowerCase();
  for (const id of state.selected) {
    const it = state.items.find(i => i.id === id);
    if (it && !it.tags.includes(tag)) { it.tags.push(tag); it.auto = (it.auto || []).filter(a => a !== tag); await DB.put('items', it); }
  }
  state.selected.clear(); toast('Tag "' + tag + '" toegevoegd'); renderAll();
}
async function bulkDelete() {
  const n = state.selected.size, its = [...state.selected].map(id => state.items.find(i => i.id === id)).filter(Boolean);
  if (state.view.kind === 'trash') {
    if (!await dialog({ title: nItems(n) + ' definitief verwijderen?', text: 'Dit kun je niet terugdraaien.', ok: 'Verwijderen' })) return;
    for (const it of its) await purgeItem(it);
  } else {
    rememberTrash(its);
    for (const it of its) { it.trashed = Date.now(); await DB.put('items', it); }
    toast(trashedMsg(n));
  }
  state.selected.clear(); renderAll();
}
async function emptyTrash() {
  const its = trashItems();
  if (!await dialog({ title: 'Prullenbak legen?', text: nItems(its.length) + ' verdwijnen definitief, ook uit je collecties.', ok: 'Legen' })) return;
  await popAway([...document.querySelectorAll('#grid .card, .wtile')].filter(el => its.some(i => i.id === el.dataset.id)));
  for (const it of its) await purgeItem(it);
  state.selected.clear(); renderAll();
}
/** Naar de prullenbak. Terugzetten kan daar. */
async function removeItem(it) {
  rememberTrash([it]);
  it.trashed = Date.now(); await DB.put('items', it);
  toast(trashedMsg(1)); renderAll();
}
async function purgeItem(it) {
  await DB.del('items', it.id); await DB.del('thumbs', it.id); await DB.del('fulls', it.id); await DB.del('embs', it.id);
  AI.embs.delete(it.id); dropUrls(it.id);
  state.items = state.items.filter(i => i.id !== it.id);
  for (const c of state.cols) {
    if (!c.nodes) continue;
    const before = c.nodes.length;
    c.nodes = c.nodes.filter(n => n.item !== it.id);
    if (c.nodes.length !== before) await DB.put('cols', c);
  }
}
// ---------- Detail ----------
let detailId = null;
let infoMin = false;
/** Opent een beeld. Met mode 'canvas' verschijnt alleen het zwevende infovenster, zodat je op het canvas kunt doorwerken. */
function openDetail(id, mode) {
  const it = state.items.find(i => i.id === id);
  if (!it) return;
  const onCanvas = mode === 'canvas';
  if (!onCanvas) { detailId = id; sink(id); }
  const save = debounce(() => DB.put('items', it), 300);
  const box = onCanvas ? $('#spInfo') : $('#detail');
  const idx = onCanvas ? -1 : lastVisible.findIndex(i => i.id === id);
  const shut = onCanvas ? () => { sp.infoId = null; box.replaceChildren(); } : closeDetail;
  const go = d => { const n = lastVisible[idx + d]; if (n) openDetail(n.id); };

  let stage;
  if (it.type === 'image') { stage = h('img', { alt: it.title || '' }); blobUrl('thumb', it.id).then(u => { if (!stage.src) stage.src = u; }); blobUrl('full', it.id).then(u => { if (u) stage.src = u; }); }
  else if (it.remote) { stage = h('img', { alt: '', src: it.remote }); stage.referrerPolicy = 'no-referrer'; }
  else if (it.type === 'note') stage = h('textarea', { class: 'notestage', 'aria-label': 'Notitie', oninput: e => { it.text = e.target.value; save(); } }, it.text || '');
  else stage = linkCard(it);

  const tagbox = h('div', { class: 'tagbox' });
  const drawTags = () => {
    const wrap = h('div', { class: 'tags' });
    for (const t of it.tags) wrap.append(h('span', { class: 'chip' }, t, h('button', { type: 'button', 'aria-label': 'Tag ' + t + ' verwijderen', onclick: () => { it.tags = it.tags.filter(x => x !== t); save(); drawTags(); } }, '×')));
    for (const t of it.auto || []) wrap.append(h('span', { class: 'chip auto', title: 'Automatische tag' }, t, h('button', { type: 'button', 'aria-label': 'Tag ' + t + ' verwijderen', onclick: () => { it.auto = it.auto.filter(x => x !== t); save(); drawTags(); } }, '×')));
    const inp = h('input', { type: 'text', placeholder: 'Tag toevoegen', list: 'taglist', 'aria-label': 'Tag toevoegen' });
    const commit = () => {
      const parts = inp.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (!parts.length) return;
      for (const p of parts) if (!it.tags.includes(p)) { it.tags.push(p); it.auto = (it.auto || []).filter(a => a !== p); }
      save(); drawTags(); tagbox.querySelector('input').focus();
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
      else if (e.key === 'Backspace' && !inp.value && it.tags.length) { it.tags.pop(); save(); drawTags(); tagbox.querySelector('input').focus(); }
    });
    inp.addEventListener('change', commit);
    wrap.append(inp);
    tagbox.replaceChildren(wrap, h('datalist', { id: 'taglist' }, tagCounts().map(([t]) => h('option', { value: t }))));
  };
  drawTags();

  const pal = it.palette && it.palette.length ? h('div', { class: 'field' },
    h('div', { class: 'palette' }, it.palette.map(p => h('button', { type: 'button', 'data-hex': p.hex, 'aria-label': 'Zoek op ' + p.hex, style: { background: p.hex, flex: p.pct + ' 0 0' }, onclick: () => { shut(); setColor(p.hex); } }))),
    h('div', { class: 'hexes' }, it.palette.map(p => h('button', { type: 'button', title: 'Kopieer', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(p.hex).then(() => toast(p.hex + ' gekopieerd'), () => toast(p.hex)); } }, p.hex)))) : null;

  const colField = h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Collecties' }), h('div', { class: 'tags' },
    (it.cols || []).map(id => { const c = state.cols.find(x => x.id === id); return c && h('span', { class: 'chip' }, c.name, h('button', { type: 'button', 'aria-label': 'Uit ' + c.name + ' halen', onclick: async () => { it.cols = it.cols.filter(x => x !== id); await DB.put('items', it); if (onCanvas) return renderAll(); renderSide(); openDetail(it.id); } }, '×')); }),
    h('button', { type: 'button', class: 'chip add', onclick: e => colMenu(e.currentTarget, [it.id]) }, '+ Collectie')));
  const sim = similar(it);
  const simField = sim.length ? h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Vergelijkbaar' }), h('div', { class: 'simrow' }, sim.map(o => h('button', { type: 'button', title: o.title || 'Openen', 'aria-label': 'Open ' + (o.title || 'vergelijkbaar beeld'), onclick: () => openDetail(o.id) }, thumbEl(o))))) : null;
  const meta = h('dl', { class: 'metalist' });
  const row = (k, v) => v && meta.append(h('dt', { text: k }), h('dd', null, v));
  if (it.w) row('Formaat', it.w + ' × ' + it.h + ' px');
  if (it.size) row('Grootte', fmtSize(it.size));
  row('Toegevoegd', fmtDate(it.created));

  const panel = h('div', { class: 'detail-panel' + (infoMin ? ' min' : '') },
      h('div', { class: 'detail-head' },
        h('span', { class: 'pos', text: idx > -1 ? (idx + 1) + ' van ' + lastVisible.length : '' }),
        h('span', { class: 'ttl', text: it.title || (it.type === 'note' ? 'Notitie' : it.type === 'link' ? domainOf(it.url) : it.type === 'color' ? ((it.colors || []).length > 1 ? 'Kleurcombinatie' : 'Kleur') : 'Beeld') }),
        h('button', { type: 'button', class: 'icon-btn like' + (it.liked ? ' on' : ''), 'data-id': it.id, title: 'Love (L)', 'aria-label': 'Love', 'aria-pressed': it.liked ? 'true' : 'false', onclick: () => toggleLike(it.id) }, '♥'),
        h('button', { type: 'button', class: 'icon-btn', title: 'In- of uitklappen', 'aria-label': 'Infovenster in- of uitklappen', onclick: () => { infoMin = !infoMin; panel.classList.toggle('min', infoMin); } }, '–'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Sluiten', onclick: shut }, '×')),
      h('div', { class: 'field' }, h('input', { type: 'text', class: 'title-input', value: it.title || '', placeholder: 'Titel', 'aria-label': 'Titel', oninput: e => { it.title = e.target.value; save(); } })),
      pal,
      colField,
      h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Tags' }), tagbox),
      h('div', { class: 'field' }, h('label', { for: 'dNote', text: 'Notitie' }), h('textarea', { id: 'dNote', placeholder: 'Waarom bewaar je dit?', oninput: e => { it.note = e.target.value; save(); } }, it.note || '')),
      it.type === 'color' && h('div', { class: 'field' }, h('label', { for: 'dColors', text: 'Kleuren' }), h('input', { id: 'dColors', type: 'text', value: (it.colors || []).join(' '), placeholder: '#F5A800 #FE6100', onchange: async e => { const cs = hexList(e.target.value); if (!cs) return toast('Dat zijn geen hexcodes'); it.colors = cs; it.palette = colorPalette(cs); await DB.put('items', it); renderAll(); openDetail(it.id); } })),
      it.type !== 'note' && it.type !== 'color' && h('div', { class: 'field' }, h('label', { for: 'dMaker', text: 'Maker' }), h('input', { id: 'dMaker', type: 'text', value: it.maker || '', placeholder: 'Wie heeft het gemaakt?', oninput: e => { const v = e.target.value.trim(); if (v) it.maker = v; else delete it.maker; save(); } })),
      h('div', { class: 'field' }, h('label', { for: 'dSrc', text: 'Bron' }), h('input', { id: 'dSrc', type: 'url', value: it.source || '', placeholder: 'https://', oninput: e => { it.source = e.target.value.trim(); if (it.type === 'link') it.url = it.source; save(); } })),
      simField,
      meta,
      h('div', { class: 'detail-actions' },
        isUrl(it.source || '') && h('a', { class: 'btn', href: it.source, target: '_blank', rel: 'noopener noreferrer', style: { display: 'inline-flex', alignItems: 'center', textDecoration: 'none' } }, 'Bron openen'),
        it.type === 'image' && h('button', { type: 'button', class: 'btn', onclick: async () => { const b = await DB.get('fulls', it.id); download(b, (it.title || 'collector-' + it.id) + '.' + ((b.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg'))); } }, 'Downloaden'),
        onCanvas && h('button', { type: 'button', class: 'btn', onclick: () => openDetail(it.id) }, 'Groot bekijken'),
        h('button', { type: 'button', class: 'btn danger', onclick: () => { shut(); removeItem(it); } }, 'Verwijderen')));
  if (onCanvas) { sp.infoId = it.id; box.replaceChildren(panel); return; }
  box.replaceChildren(
    h('div', { class: 'detail-stage', onclick: e => { if (e.target === e.currentTarget) closeDetail(); } }, stage,
      idx > 0 && h('button', { type: 'button', class: 'detail-nav prev', 'aria-label': 'Vorige', onclick: () => go(-1) }, '‹'),
      idx > -1 && idx < lastVisible.length - 1 && h('button', { type: 'button', class: 'detail-nav next', 'aria-label': 'Volgende', onclick: () => go(1) }, '›')),
    panel);
  box.hidden = false;
}
function closeDetail() {
  if (detailId == null) return;
  detailId = null; unsink(); $('#detail').hidden = true; $('#detail').replaceChildren();
  renderAll();
}

// ---------- AI: visueel zoeken en tags, volledig in de browser ----------
const AI = { on: false, m: null, base: new Map(), loading: null, embs: new Map(), qEmb: null, qText: '', status: '', indexing: false, labels: null };
const AI_MODEL = 'Xenova/clip-vit-base-patch32', AI_MIN = 0.0125, AI_BAND = 0.03;
const AI_LABELS = [['typography', 'typografie'], ['a logo', 'logo'], ['a poster', 'poster'], ['a website screenshot', 'website'], ['a mobile app interface', 'app'], ['an illustration', 'illustratie'], ['a photograph', 'fotografie'], ['product packaging', 'verpakking'], ['architecture', 'architectuur'], ['an interior', 'interieur'], ['fashion', 'mode'], ['a portrait of a person', 'portret'], ['a landscape', 'landschap'], ['a pattern', 'patroon'], ['a 3D render', '3d'], ['icons', 'iconen'], ['a book cover', 'boekomslag'], ['a magazine layout', 'editorial'], ['food', 'eten'], ['a car', 'auto'], ['an animal', 'dier'], ['a chart or diagram', 'diagram'], ['a painting', 'schilderij'], ['a pencil sketch', 'schets'], ['abstract shapes', 'abstract'], ['a product photo', 'product']];
function aiBase(id, e) {
  if (!AI.base.has(id)) AI.base.set(id, AI.labels ? AI.labels.reduce((t, l) => t + dot(e, l), 0) / AI.labels.length : 0);
  return AI.base.get(id);
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const unit = v => { const n = Math.sqrt(dot(v, v)) || 1, o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[i] / n; return o; };
function aiStatus(t) { AI.status = t; renderAi(); }
function renderAi() {
  $('#busy').textContent = AI.status || '';
  const el = $('#ai'); if (!el) return;
  const n = libItems().filter(i => AI.embs.has(i.id)).length;
  el.replaceChildren(h('span', { text: AI.status || (AI.on ? 'AI-zoeken aan · ' + n + (n === 1 ? ' beeld' : ' beelden') + ' geïndexeerd' : 'AI-zoeken uit') }),
    h('button', { type: 'button', class: 'btn-text', onclick: () => AI.on ? aiDisable() : aiAsk() }, AI.on ? 'Uitzetten' : 'Aanzetten'));
  $('#q').placeholder = AI.on && AI.m ? 'Zoek op wat je ziet (Engels werkt het best), titel of tag' : 'Zoek op titel, tag, notitie of bron';
}
async function aiAsk() {
  if (!await dialog({ title: 'AI-zoeken aanzetten?', text: 'Collector haalt één keer een beeldmodel op (ongeveer 155 MB, van Hugging Face) en bewaart het in je browser. Daarna zoek je op wat er op een beeld staat en krijgt elk beeld extra tags. Het model draait op je eigen apparaat: je beelden worden nergens heen gestuurd.', ok: 'Aanzetten' })) return;
  aiEnable();
}
function aiDisable() { AI.on = false; AI.qEmb = null; saveMeta(); aiStatus(''); renderAll(); }
async function aiEnable() {
  AI.on = true; saveMeta(); aiStatus('Model laden');
  try { await aiLoad(); aiStatus(''); await aiIndex(); renderAll(); }
  catch (e) { console.error(e); AI.on = false; AI.loading = null; saveMeta(); aiStatus(''); toast('AI-model laden is mislukt. Probeer het later opnieuw.'); }
}
function aiLoad() {
  if (AI.loading) return AI.loading;
  return AI.loading = (async () => {
    const T = await import(new URL('vendor/transformers.min.js', location.href).href);
    T.env.allowLocalModels = false;
    T.env.backends.onnx.wasm.wasmPaths = new URL('vendor/', location.href).href;
    T.env.backends.onnx.wasm.numThreads = 1;
    const prog = {}, cb = p => { if (p.status === 'progress' && /onnx$/.test(p.file)) { prog[p.file] = [p.loaded, p.total]; const v = Object.values(prog); aiStatus('Model laden ' + Math.round(v.reduce((a, x) => a + x[0], 0) / Math.max(1, v.reduce((a, x) => a + x[1], 0)) * 100) + '%'); } };
    const [tok, tm, proc, vm] = await Promise.all([
      T.AutoTokenizer.from_pretrained(AI_MODEL), T.CLIPTextModelWithProjection.from_pretrained(AI_MODEL, { quantized: true, progress_callback: cb }),
      T.AutoProcessor.from_pretrained(AI_MODEL), T.CLIPVisionModelWithProjection.from_pretrained(AI_MODEL, { quantized: true, progress_callback: cb })]);
    AI.m = { T, tok, tm, proc, vm };
  })();
}
async function embedText(texts) {
  const { tok, tm } = AI.m;
  const { text_embeds } = await tm(tok(texts, { padding: true, truncation: true }));
  const d = text_embeds.dims[1], out = [];
  for (let i = 0; i < texts.length; i++) out.push(unit(text_embeds.data.slice(i * d, (i + 1) * d)));
  return out;
}
async function embedImage(blob) {
  const { T, proc, vm } = AI.m;
  const { image_embeds } = await vm(await proc(await T.RawImage.fromBlob(blob)));
  return unit(image_embeds.data);
}
/** Indexeert beelden die nog geen vingerafdruk hebben en zet er AI-tags op. */
async function aiIndex() {
  if (!AI.on || AI.indexing) return;
  AI.indexing = true;
  try {
    await aiLoad();
    if (!AI.labels) AI.labels = await embedText(AI_LABELS.map(l => 'a picture of ' + l[0]));
    const todo = state.items.filter(i => i.type === 'image' && !AI.embs.has(i.id));
    let k = 0;
    for (const it of todo) {
      if (!AI.on) break;
      aiStatus('Indexeren ' + (++k) + ' van ' + todo.length);
      try {
        const blob = await DB.get('thumbs', it.id); if (!blob) continue;
        const e = await embedImage(blob);
        AI.embs.set(it.id, e); await DB.put('embs', e, it.id);
        if (!it.aiTagged) {
          const logits = AI.labels.map(l => 100 * dot(e, l)), mx = Math.max(...logits), ex = logits.map(v => Math.exp(v - mx)), sum = ex.reduce((a, b) => a + b, 0);
          const best = ex.map((v, i) => [v / sum, AI_LABELS[i][1]]).sort((a, b) => b[0] - a[0]).filter(x => x[0] >= 0.3).slice(0, 2);
          for (const [, tag] of best) if (!allTags(it).includes(tag)) (it.auto = it.auto || []).push(tag);
          it.aiTagged = true; await DB.put('items', it);
        }
      } catch (err) { console.warn('Indexeren mislukt', it.id, err); }
      await new Promise(r => setTimeout(r, 0));
    }
    if (todo.length) renderAll();
  } finally { AI.indexing = false; aiStatus(''); }
}
const aiQuery = debounce(async () => {
  const q = state.q;
  if (!AI.on || !AI.m || !q) return;
  try { const [e] = await embedText([q]); if (state.q === q) { AI.qEmb = e; AI.qText = q; renderGrid(); } } catch (e) { console.warn(e); }
}, 250);

// ---------- Paneel (breed dialoogvenster) ----------
function openPanel(title, sub, body, actions = []) {
  const d = $('#dlg'), close = () => { d.classList.remove('wide'); d.close(); };
  d.classList.add('wide');
  d.replaceChildren(h('h3', { text: title }), sub && h('p', { text: sub }), body,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: close }, 'Sluiten'), actions));
  d.oncancel = () => d.classList.remove('wide');
  d.showModal();
  return close;
}

// ---------- Vastleggen vanuit de browser (bladwijzerknop) ----------
function bookmarkletHref() {
  const base = location.origin + location.pathname;
  const code = "(()=>{const s=[...document.images].filter(i=>i.naturalWidth>=300&&i.naturalHeight>=200).map(i=>({u:(i.currentSrc||i.src).replace(/([?&]name=)\\w+/,'$1large'),a:i.naturalWidth*i.naturalHeight})).filter(x=>/^https?:/.test(x.u)).sort((a,b)=>b.a-a.a).map(x=>x.u);const p=new URLSearchParams();p.set('src',location.href);p.set('title',document.title);[...new Set(s)].slice(0,12).forEach(x=>p.append('add',x));window.open(" + JSON.stringify(base) + "+'?'+p,'_blank')})()";
  return 'javascript:' + encodeURIComponent(code);
}
/** De koppeling met een AI-assistent is nog niet openbaar: de instelling verschijnt pas na "mcp" in het snelmenu, of als ze al aan staat. */
let assistantShown = false;
/** Wat de assistent nodig heeft om Collector te vinden: het programma, het script en de omgeving. */
function assistantConfig() {
  const m = (DB.info || {}).mcp || {}, env = { ELECTRON_RUN_AS_NODE: '1', ...(location.port && location.port !== '4317' ? { COLLECTOR_URL: location.origin + '/' } : {}) };
  const q = t => /^[\w@%+=:,./-]+$/.test(t) ? t : "'" + t.replace(/'/g, "'\\''") + "'";
  return { json: JSON.stringify({ mcpServers: { collector: { command: m.command, args: [m.script], env } } }, null, 2),
    shell: 'claude mcp add collector ' + Object.entries(env).map(([k, v]) => '--env ' + k + '=' + q(v)).join(' ') + ' -- ' + q(m.command || '') + ' ' + q(m.script || '') };
}
const ASSISTANT_ASKS = [
  'Bouw deze pagina in de sfeer van mijn collectie Najaar.',
  'Bekijk wat nog in geen collectie zit en stel een indeling voor.',
  'De klant wil rustig, warm en ambachtelijk. Zoek wat past en maak er een collectie van.',
  'Ik had ooit een poster met een grote paarse cirkel. Waar is die?',
  'Geef alle beelden zonder titel een korte titel en twee tags.',
  'Maak een lijst van alle bronnen in mijn collectie Typografie.',
];
function openAssistantHelp() {
  const cfg = assistantConfig(), said = h('p', { class: 'extalt' });
  const copy = (label, what, textOut) => h('button', { type: 'button', class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(textOut); said.textContent = what + ' gekopieerd.'; } catch (e) { said.textContent = 'Kopiëren lukte niet.'; } } }, label);
  const step = (n, ...t) => h('li', null, h('b', { text: n + ' ' }), t);
  openPanel('Je assistent aansluiten', 'Je doet dit één keer per programma. Daarna kan je assistent in je bibliotheek kijken zolang Collector open staat. Of hij ook mag ordenen kies je in Instellingen.',
    h('div', { class: 'extbox' },
      h('div', { class: 'extcols' },
        h('div', null, h('h4', { text: 'Claude (de app op je Mac)' }), h('ol', null,
          step('1.', copy('Kopieer de instelling', 'Instelling', cfg.json)),
          step('2.', 'Open in Claude: Instellingen > Ontwikkelaar > Config bewerken.'),
          step('3.', 'Plak de tekst in het bestand dat opent en bewaar het. Staat er al iets in, zet dan alleen het stuk "collector" bij de andere onder "mcpServers".'),
          step('4.', 'Sluit Claude helemaal af en open het opnieuw.'))),
        h('div', null, h('h4', { text: 'Claude Code en Cursor' }), h('ol', null,
          step('Claude Code:', copy('Kopieer de opdracht', 'Opdracht', cfg.shell), ' en plak hem in de Terminal.'),
          step('Cursor:', copy('Kopieer de instelling', 'Instelling', cfg.json), ' en plak hem in het bestand .cursor/mcp.json in je thuismap.')),
          h('p', { text: 'Zet je ordenen later aan of uit, start je assistent dan opnieuw. Anders ziet hij de wijziging niet.' }))),
      said,
      h('div', { class: 'asks' }, h('h4', { text: 'Wat je daarna kunt vragen' }), h('ul', null, ASSISTANT_ASKS.map(t => h('li', { text: t }))))));
}
function openCaptureHelp() {
  const a = h('a', { class: 'btn bml', href: bookmarkletHref(), onclick: e => { e.preventDefault(); toast('Sleep deze knop naar je bladwijzerbalk'); } }, '+ Collector');
  const step = (n, t) => h('li', null, h('b', { text: n + ' ' }), t);
  openPanel('Bewaren vanuit je browser', 'Met de extensie bewaar je een beeld zonder de pagina te verlaten: rechtsklik op het beeld en kies "Bewaar beeld in Collector", of houd Alt (⌥) ingedrukt en klik erop. De knop in de werkbalk laat je kiezen uit alle beelden van de pagina.',
    h('div', { class: 'extbox' },
      h('a', { class: 'btn primary', href: EXT_URL, target: '_blank', rel: 'noopener' }, 'Extensie downloaden'),
      h('div', { class: 'extcols' },
        h('div', null, h('h4', { text: 'Zen en Firefox' }), h('ol', null,
          step('1.', 'Pak het zip-bestand uit.'), step('2.', 'Open about:debugging en kies "Deze Firefox" (in Zen: "Deze Zen").'),
          step('3.', 'Klik "Tijdelijke add-on laden" en kies manifest.json.')),
          h('p', { text: 'Tijdelijk laden verdwijnt na een herstart. Voor blijvend gebruik moet de extensie door Mozilla ondertekend worden, net als bij de Designer Toolkit.' })),
        h('div', null, h('h4', { text: 'Chrome, Arc, Brave, Edge' }), h('ol', null,
          step('1.', 'Pak het zip-bestand uit.'), step('2.', 'Open chrome://extensions en zet "Ontwikkelaarsmodus" aan.'),
          step('3.', 'Klik "Uitgepakte extensie laden" en kies de map.')))),
      h('p', { class: 'extalt' }, 'Liever zonder extensie? Sleep deze knop naar je bladwijzerbalk: ', a)));
}
async function handleCapture() {
  const u = new URL(location.href);
  const src = u.searchParams.get('src') || '', page = isUrl(src) ? src : '', title = (u.searchParams.get('title') || '').slice(0, 200);
  const adds = [...new Set(u.searchParams.getAll('add').filter(isUrl))].slice(0, 24);
  if (!adds.length && !page) return;
  history.replaceState(null, '', u.pathname);
  const savePage = async () => { afterAdd([await addLink(page, false, { title })]); };
  if (!adds.length) return savePage();
  const chosen = new Set(adds.length === 1 ? adds : []);
  const grid = h('div', { class: 'pickgrid' });
  for (const url of adds) {
    const img = h('img', { alt: '', src: url, loading: 'lazy' }); img.referrerPolicy = 'no-referrer';
    const b = h('button', { type: 'button', class: 'pick', 'aria-pressed': chosen.has(url) ? 'true' : 'false' }, img, h('span', { class: 'check' }));
    b.onclick = () => { chosen.has(url) ? chosen.delete(url) : chosen.add(url); b.setAttribute('aria-pressed', chosen.has(url) ? 'true' : 'false'); };
    grid.append(b);
  }
  const close = openPanel('Wat wil je bewaren?', (title ? '"' + title + '" · ' : '') + (domainOf(page) || 'Beelden van de pagina'), grid, [
    page && h('button', { type: 'button', class: 'btn', onclick: () => { close(); savePage(); } }, 'Alleen de pagina'),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      if (!chosen.size) return toast('Kies eerst een of meer beelden');
      close(); toast('Bezig met bewaren');
      const out = [];
      for (const url of chosen) { try { out.push(await addUrl(url, { page, title, image: true })); } catch { /* overslaan */ } }
      afterAdd(out);
    } }, 'Bewaar selectie')]);
}

/** Beelden die de browserextensie doorgeeft. */
function initExtensionBridge() {
  addEventListener('message', async e => {
    const d = e.data;
    if (e.source !== window || e.origin !== location.origin || !d || d.type !== 'collector-ext-add') return;
    let ok = false;
    try {
      const page = isUrl(d.page || '') ? d.page : '', title = String(d.title || '').slice(0, 200);
      if (typeof d.dataUrl === 'string' && d.dataUrl.startsWith('data:image/')) {
        const it = await addImage(await (await fetch(d.dataUrl)).blob(), { source: page, title });
        landInSpace([it]); afterAdd([it]); ok = true;
      } else if (page) { afterAdd([await addLink(page, false, { title })]); ok = true; }
    } catch (err) { console.warn(err); }
    window.postMessage({ type: 'collector-ext-done', id: d.id, ok }, location.origin);
  });
  document.documentElement.dataset.collectorReady = '1';
  setTimeout(dupIndex, 1200);
}

// ---------- Openingsscherm: logo, naam en een begroeting in een willekeurige taal ----------
const GREETINGS = [
  ['nl', 'Nederlands', 'Goedemorgen', 'Goedemiddag', 'Goedenavond'], ['en', 'Engels', 'Good morning', 'Good afternoon', 'Good evening'],
  ['fy', 'Fries', 'Goeie moarn', 'Goeie middei', 'Goeie jûn'], ['fr', 'Frans', 'Bonjour', 'Bon après-midi', 'Bonsoir'],
  ['de', 'Duits', 'Guten Morgen', 'Guten Tag', 'Guten Abend'], ['es', 'Spaans', 'Buenos días', 'Buenas tardes', 'Buenas noches'],
  ['it', 'Italiaans', 'Buongiorno', 'Buon pomeriggio', 'Buonasera'], ['pt', 'Portugees', 'Bom dia', 'Boa tarde', 'Boa noite'],
  ['sv', 'Zweeds', 'God morgon', 'God eftermiddag', 'God kväll'], ['da', 'Deens', 'Godmorgen', 'God eftermiddag', 'God aften'],
  ['nb', 'Noors', 'God morgen', 'God ettermiddag', 'God kveld'], ['fi', 'Fins', 'Hyvää huomenta', 'Hyvää iltapäivää', 'Hyvää iltaa'],
  ['is', 'IJslands', 'Góðan daginn', 'Góðan daginn', 'Gott kvöld'], ['pl', 'Pools', 'Dzień dobry', 'Dzień dobry', 'Dobry wieczór'],
  ['tr', 'Turks', 'Günaydın', 'İyi günler', 'İyi akşamlar'], ['el', 'Grieks', 'Καλημέρα', 'Καλό απόγευμα', 'Καλησπέρα'],
  ['ja', 'Japans', 'おはよう', 'こんにちは', 'こんばんは'], ['id', 'Indonesisch', 'Selamat pagi', 'Selamat siang', 'Selamat malam'],
  ['sw', 'Swahili', 'Habari ya asubuhi', 'Habari ya mchana', 'Habari ya jioni'], ['haw', 'Hawaïaans', 'Aloha kakahiaka', 'Aloha ʻauinalā', 'Aloha ahiahi'],
];
/** Kiest een begroeting die past bij het uur van de dag, in een willekeurige taal. */
function pickGreeting(now = new Date(), rand = Math.random()) {
  const hr = now.getHours(), part = hr >= 5 && hr < 12 ? 2 : hr >= 12 && hr < 18 ? 3 : 4;
  const g = GREETINGS[Math.floor(rand * GREETINGS.length) % GREETINGS.length];
  const own = (navigator.language || 'nl').toLowerCase().split('-')[0];
  return { text: g[part], lang: g[1], foreign: g[0] !== own && !(g[0] === 'nb' && own === 'no') };
}
/** Typt de begroeting, laat het scherm een seconde staan en veegt het dan naar beneden weg. */
function runSplash() {
  const el = $('#splash'); if (!el) return Promise.resolve();
  const g = pickGreeting(), out = $('#splashHi'), lang = $('#splashLang');
  const finish = () => new Promise(res => {
    el.classList.add('weg');
    setTimeout(() => { el.remove(); res(); }, calm.matches ? 200 : 620);
  });
  return new Promise(res => {
    let i = 0; const chars = [...g.text];
    const type = () => {
      out.textContent = chars.slice(0, ++i).join('');
      if (i < chars.length) return setTimeout(type, calm.matches ? 0 : 42);
      if (g.foreign) { lang.textContent = g.lang; lang.classList.add('in'); }
      setTimeout(() => finish().then(res), 1000);
    };
    setTimeout(type, 260);
  });
}

// ---------- Demo op de website: eigen voorbeeldbeelden laden ----------
async function loadDemo() {
  try {
    // De losse demo (één HTML-bestand) heeft de beelden er zelf in; de demo op de website haalt ze op.
    const inline = Array.isArray(window.COLLECTOR_DEMO_BEELDEN) ? window.COLLECTOR_DEMO_BEELDEN : null;
    const names = inline ? inline.map(b => b.name) : await (await fetch('voorbeelden/lijst.json')).json();
    for (const name of names) {
      const blob = await (await fetch(inline ? inline.find(b => b.name === name).src : 'voorbeelden/' + encodeURIComponent(name))).blob();
      await addImage(blob, { name, title: name.replace(/\.[a-z0-9]+$/i, '') });
      if (state.items.length === WALL_MIN || state.items.length % 8 === 0) renderAll();
    }
    renderAll();
  } catch (e) { console.warn('Demo laden mislukt', e); }
}

// ---------- Eerste keer: korte uitleg ----------
function openOnboarding() {
  const app = window.collectorApp, box = $('#onboard'); let step = 0;
  const key = (k, label, text) => h('div', { class: 'ob-key' }, h('kbd', { text: k }), h('div', null, h('strong', { text: label }), h('span', { text: text })));
  const pages = [
    () => [h('h2', { text: 'Welkom bij Collector' }),
      h('p', { text: 'Een plek voor alles wat je mooi vindt. Je beelden blijven gewone bestanden in een map op je eigen Mac:' }),
      h('div', { class: 'set-path', id: 'obPath', text: DB.info ? DB.info.library : '' }),
      app ? h('div', { class: 'ob-row' }, h('button', { type: 'button', class: 'btn small', onclick: async () => { if (await app.chooseLibrary()) { DB.info = await (await DB.call('GET', 'info')).json(); $('#obPath').textContent = DB.info.library; } } }, 'Kies een andere map…'), h('span', { class: 'set-help', text: 'Later wijzigen kan altijd in Instellingen.' })) : null],
    () => [h('h2', { text: 'Drie toetsen' }), h('p', { text: 'Beweeg over een beeld en druk op een toets.' }),
      h('div', { class: 'ob-keys' }, key('L', 'Love', 'Zet een hartje. Je favorieten staan apart.'), key('C', 'Collect', 'Het beeld vliegt naar je verzameling linksonder. Daar maak je er een collectie van.'), key('␣', 'Spatie', 'Bekijk het beeld groot, zonder iets te openen.'))],
    () => [h('h2', { text: 'Hoe wil je beginnen?' }),
      h('p', { text: 'Neem je eigen beelden mee: sleep een map of losse beelden in dit venster, of kies ze hieronder. Een map wordt een collectie met dezelfde naam. Of begin met voorbeelden uit musea, van Mondriaan en Kandinsky tot Klee en Hokusai.' }),
      h('div', { class: 'ob-row' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => { done(); $('#folder').click(); } }, 'Map kiezen'),
        h('button', { type: 'button', class: 'btn', onclick: () => { done(); $('#file').click(); } }, 'Bestanden kiezen'),
        h('button', { type: 'button', class: 'btn', onclick: () => { done(); addMuseumSamples(); } }, 'Voorbeelden uit musea'))],
  ];
  const done = () => { box.hidden = true; box.replaceChildren(); if (app && app.setOnboarded) app.setOnboarded(); adoptNew(); renderAll(); };
  const draw = () => {
    box.replaceChildren(h('div', { class: 'ob-card' },
      h('div', { class: 'ob-body' }, pages[step]()),
      h('div', { class: 'ob-foot' },
        h('div', { class: 'ob-dots' }, pages.map((_, i) => h('span', { class: i === step ? 'on' : '' }))),
        h('button', { type: 'button', class: 'btn-text', onclick: done }, 'Overslaan'),
        step < pages.length - 1 ? h('button', { type: 'button', class: 'btn primary', id: 'obNext', onclick: () => { step++; draw(); } }, 'Volgende') : h('button', { type: 'button', class: 'btn', id: 'obNext', onclick: done }, 'Klaar'))));
  };
  box.hidden = false; draw();
}

// ---------- Meldingen: gestapelde kaartjes linksonder (update, aanbieding, nieuws) ----------
const NOTES_GONE = 'collector-meldingen-weg', CHANGES = 'https://dev.patrickloonstra.nl/collector/wijzigingen/';
const notes = { news: [], gone: new Set() };
try { notes.gone = new Set(JSON.parse(localStorage.getItem(NOTES_GONE) || '[]')); } catch (e) { /* geen opslag */ }
function allNotes() {
  const out = [], st = updState, upd = window.collectorApp && window.collectorApp.update;
  if (st && upd) {
    if (st.status === 'ready') out.push({ id: 'upd-klaar-' + st.version, kind: 'Update', title: 'Er staat een update voor je klaar', text: updSummary(st), action: 'Herstart en werk bij', run: () => upd.restart(), link: CHANGES, label: 'Wat is er nieuw' });
    else if (st.status === 'downloading') out.push({ id: 'upd-bezig-' + st.version, kind: 'Update', title: 'Collector ' + st.version + ' wordt opgehaald', text: st.progress + '% gedownload.', sticky: true });
    else if (st.status === 'available') out.push({ id: 'upd-nieuw-' + st.version, kind: 'Update', title: 'Er staat een update voor je klaar', text: st.blocked || updSummary(st), action: st.blocked ? '' : 'Downloaden en installeren', run: () => upd.download(), link: CHANGES, label: 'Wat is er nieuw' });
  }
  const nw = DB.info && DB.info.nieuw;
  if (nw && nw.items && nw.items.length) out.push({ id: 'nieuw-' + nw.version, kind: 'Nieuw', title: 'Nieuw in Collector ' + nw.version, list: nw.items.slice(0, 4).map(x => x.title), more: nw.items.length > 4 ? 'en nog ' + (nw.items.length - 4) + ' meer' : '', link: CHANGES, label: 'Alles lezen' });
  for (const n of notes.news) out.push({ id: 'nieuws-' + n.id, kind: n.kind || 'Nieuws', title: n.title, text: n.text, link: n.link, label: n.label || 'Lees meer' });
  return out;
}
/** Eén zin over wat de update brengt: de gewone zin bovenaan het blok in WIJZIGINGEN.md (de toelichting bij de release), anders het eerste punt. */
function updSummary(st) {
  const lines = String(st.notes || '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  const zin = lines.find(l => !l.startsWith('-'));
  if (zin) return zin.replace(/\*\*/g, '');
  const eerste = lines.find(l => l.startsWith('-'));
  if (eerste) { const m = eerste.match(/^- \*\*(.+?):?\*\*:?\s*(.*)$/); return m ? m[1].replace(/:$/, '') + ': ' + m[2].split(/(?<=\.)\s/)[0] : eerste.slice(2); }
  return 'Collector ' + st.version + '. Je bibliotheek blijft staan.';
}
function noteCard(n, i, total) {
  const front = i === 0;
  const el = h('div', { class: 'note' + (front ? ' front' : ''), 'aria-hidden': front ? null : 'true' },
    h('div', { class: 'note-head' }, h('span', { class: 'note-kind', text: front && total > 1 ? '1 van ' + total : '' }),
      front && !n.sticky && h('button', { type: 'button', class: 'note-x', 'aria-label': 'Melding sluiten', title: 'Sluiten', onclick: () => dismissNote(n.id) }, '×')),
    h('strong', { text: n.title }), n.text && h('p', { text: n.text }),
    n.list && h('ul', { class: 'note-list' }, n.list.map(t => h('li', { text: t })), n.more && h('li', { class: 'more', text: n.more })),
    front && (n.action || n.link) && h('div', { class: 'note-acts' },
      n.action && h('button', { type: 'button', class: 'note-btn', onclick: n.run }, n.action),
      n.link && h('a', { class: 'btn-text', href: n.link, target: '_blank', rel: 'noopener' }, n.label)));
  el.style.setProperty('--i', i);
  return el;
}
function renderNotes() {
  const box = $('#notes'); if (!box) return;
  const list = allNotes().filter(n => !notes.gone.has(n.id));
  $('#gearBadge').hidden = !list.length;
  box.hidden = !list.length;
  box.replaceChildren(...list.slice(0, 3).map((n, i) => noteCard(n, i, list.length)).reverse());
}
function dismissNote(id) {
  notes.gone.add(id);
  try { localStorage.setItem(NOTES_GONE, JSON.stringify([...notes.gone].slice(-80))); } catch (e) { /* geen opslag */ }
  renderNotes();
}
async function loadNews() {
  const app = window.collectorApp; if (!app || !app.news) return;
  try { notes.news = await app.news(); } catch (e) { /* geen nieuws */ }
  renderNotes();
}

// ---------- Rechtsklik op een beeld: snel aan een collectie toevoegen ----------
function itemMenu(e, id) {
  e.preventDefault();
  const ids = state.selected.has(id) && state.selected.size > 1 ? [...state.selected] : [id];
  const its = ids.map(i => state.items.find(x => x.id === i)).filter(x => x && !x.trashed); if (!its.length) return;
  const m = $('#menu'); closeMenu(); m.classList.add('big');
  const after = msg => { closeMenu(); if (msg) toast(msg); renderAll(); };
  const n = its.length === 1 ? 'Beeld' : its.length + ' beelden';
  const rows = libCols().map(c => {
    const inAll = its.every(it => (it.cols || []).includes(c.id));
    const row = colRow(c, false, async () => {
      for (const it of its) { it.cols = inAll ? (it.cols || []).filter(x => x !== c.id) : [...new Set([...(it.cols || []), c.id])]; await DB.put('items', it); }
      if (!inAll) colPulse(c);
      after(n + (inAll ? ' uit "' : ' in "') + c.name + (inAll ? '" gehaald' : '" gezet'));
    });
    row.classList.toggle('on', inAll); row.removeAttribute('data-drop');
    return row;
  });
  const act = (label, run, cls) => h('button', { type: 'button', class: 'ctx-act ' + (cls || ''), onclick: () => { closeMenu(); run(); } }, label);
  m.replaceChildren(
    h('div', { class: 'mhead', text: its.length === 1 ? 'Toevoegen aan' : its.length + ' beelden toevoegen aan' }),
    h('div', { class: 'ctx-rows' }, rows.length ? rows : h('div', { class: 'nav-empty', text: 'Je hebt nog geen collecties.' })),
    h('button', { type: 'button', class: 'ctx-new', onclick: async () => { closeMenu(); const c = await newCol(); if (!c) return; await addToCol(c, ids); after(n + ' in "' + c.name + '" gezet'); } }, '+ Nieuwe collectie'),
    h('hr'),
    h('div', { class: 'ctx-acts' },
      act(its.every(i => i.liked) ? '♥ Love weghalen' : '♥ Love', () => { const on = !its.every(i => i.liked); its.filter(i => !!i.liked !== on).forEach(i => toggleLike(i.id)); }),
      act('Collect', () => collect(ids)),
      its.length === 1 && act('Openen', () => openDetail(id)),
      act('Weggooien', async () => { rememberTrash(its); for (const it of its) { it.trashed = Date.now(); await DB.put('items', it); } state.selected.clear(); toast(trashedMsg(its.length)); renderAll(); }, 'danger')));
  m.hidden = false;
  m.style.left = clamp(e.clientX, 8, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = clamp(e.clientY, 8, innerHeight - m.offsetHeight - 8) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', menuAway, { once: true }), 0);
}
function initItemMenu() {
  document.addEventListener('contextmenu', e => {
    const el = e.target.closest && e.target.closest('.card, .wtile, .node');
    if (!el) return;
    let id = el.dataset.id;
    if (el.classList.contains('node')) { const n = sp.space && sp.space.nodes.find(x => x.id === id); id = n && n.item; }
    if (id && state.view.kind !== 'trash') itemMenu(e, id);
  });
}

// ---------- Ruimte besparen: grote beelden kleiner opslaan ----------
const OPT_MIN = 200 * 1024, OPT_MAX_SIDE = 3200;
const optCandidates = () => state.items.filter(i => i.type === 'image' && !i.trashed && !i.optimized && /^image\/(jpeg|png)$/.test(i.mime || '') && (i.size || 0) >= OPT_MIN);
/** Slaat grote JPG- en PNG-beelden opnieuw op als WebP. Het origineel gaat naar de map Prullenbak, nooit weg. */
async function optimizeAll(report) {
  const list = optCandidates(); let saved = 0, done = 0, changed = 0;
  for (const it of list) {
    report('Bezig: ' + (++done) + ' van ' + list.length + (saved ? ' · ' + fmtSize(saved) + ' bespaard' : ''));
    try {
      const blob = await DB.get('fulls', it.id); if (!blob) continue;
      const bmp = await loadBitmap(blob), w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight, sc = Math.min(1, OPT_MAX_SIDE / Math.max(w0, h0));
      const c = h('canvas'); c.width = Math.round(w0 * sc); c.height = Math.round(h0 * sc);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
      const out = await new Promise(r => c.toBlob(r, 'image/webp', 0.86));
      if (!out || out.type !== 'image/webp' || out.size > blob.size * 0.8) { it.optimized = 'overgeslagen'; await DB.put('items', it); continue; }
      await DB.call('POST', 'optimize/' + encodeURIComponent(it.id), out, { 'Content-Type': 'image/webp' });
      saved += blob.size - out.size; changed++;
      Object.assign(it, { size: out.size, mime: 'image/webp', w: c.width, h: c.height, optimized: true });
      await DB.put('items', it); dropUrls(it.id);
    } catch (e) { logError('Optimaliseren mislukt voor ' + (it.title || it.id) + ': ' + (e.stack || e.message)); }
    await new Promise(r => setTimeout(r, 0));
  }
  renderAll();
  return { saved, changed, total: list.length };
}

// ---------- Herontdekken ----------
const redo = { seen: new Set(), cur: null };
function rediscover() {
  const pool = libItems();
  if (!pool.length) return toast('Je bibliotheek is nog leeg');
  let cand = pool.filter(i => !redo.seen.has(i.id));
  if (!cand.length) { redo.seen.clear(); cand = pool.filter(i => i.id !== redo.cur); if (!cand.length) cand = pool; }
  const now = Date.now(), w = cand.map(i => 1 + Math.min(60, (now - i.created) / 864e5)); // oudere beelden komen vaker langs
  let r = Math.random() * w.reduce((a, b) => a + b, 0), it = cand[0];
  for (let k = 0; k < cand.length; k++) { r -= w[k]; if (r <= 0) { it = cand[k]; break; } }
  redo.seen.add(it.id); redo.cur = it.id;
  let stage;
  if (it.type === 'image') { stage = h('img', { alt: it.title || '' }); blobUrl('full', it.id).then(u => { stage.src = u; }); }
  else if (it.remote) { stage = h('img', { alt: '', src: it.remote }); stage.referrerPolicy = 'no-referrer'; }
  else stage = linkCard(it);
  const days = Math.floor((now - it.created) / 864e5);
  const box = $('#redo');
  box.replaceChildren(
    h('div', { class: 'redo-stage' }, stage),
    h('div', { class: 'redo-bar' },
      h('div', { class: 'redo-text' }, h('strong', { text: it.title || 'Zonder titel' }),
        h('span', { text: 'Bewaard op ' + fmtDate(it.created) + (days > 0 ? ', ' + days + (days === 1 ? ' dag' : ' dagen') + ' geleden' : ', vandaag') + (allTags(it).length ? ' · ' + allTags(it).slice(0, 5).join(', ') : '') })),
      h('div', { class: 'redo-actions' },
        h('button', { type: 'button', class: 'btn', onclick: closeRedo }, 'Sluiten'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closeRedo(); openDetail(it.id); } }, 'Openen'),
        h('button', { type: 'button', class: 'btn primary', id: 'redoNext', onclick: rediscover }, 'Nog een'))));
  box.hidden = false;
}
function closeRedo() { redo.cur = null; $('#redo').hidden = true; $('#redo').replaceChildren(); }

// ---------- Canvas van een collectie ----------
// Een collectie bewaart naast de leden (item.cols) ook een vrije indeling: nodes (beelden en notities) en een camera.
/** Zet items in de collectie (lidmaatschap). */
async function addToCol(c, ids) {
  let n = 0;
  for (const id of ids) {
    const it = state.items.find(i => i.id === id);
    if (it && !(it.cols || []).includes(c.id)) { it.cols = [...(it.cols || []), c.id]; await DB.put('items', it); n++; }
  }
  if (n) colPulse(c);
}
/** Er komt iets in een collectie: de collectie in de zijbalk veert even op, met een tikje. */
function colPulse(c) {
  sfx('collect');
  if (calm.matches) return;
  setTimeout(() => { const row = document.querySelector('#nav .colrow[data-drop="col:' + c.id + '"]'); if (!row) return;
    row.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)', offset: 0.3 }, { transform: 'scale(0.98)', offset: 0.65 }, { transform: 'scale(1)' }], { duration: 480, easing: 'ease-out' });
    const strip = row.querySelector('.colstrip'); if (strip) strip.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-4px) rotate(-3deg)', offset: 0.35 }, { transform: 'translateY(0)' }], { duration: 480, easing: 'cubic-bezier(.3,.7,.2,1)' }); }, 120);
}
/** Houd het canvas gelijk aan de collectie: wat er niet meer in zit eruit, nieuwe leden onderaan erbij. */
function syncCanvas(c) {
  c.nodes = (c.nodes || []).filter(n => n.kind === 'note' || state.items.some(i => i.id === n.item && (i.cols || []).includes(c.id)));
  const placed = new Set(c.nodes.map(n => n.item));
  const missing = colItems(c.id).filter(i => !placed.has(i.id)).reverse().map(i => i.id);
  if (missing.length) placeItems(c, missing);
  c.cam = c.cam || { x: 0, y: 0, k: 1 };
  return missing.length > 0;
}
/** Oude spaces (tot v1.4) worden collecties met een canvas. */
async function migrateSpaces(spaces) {
  let n = 0;
  for (const s of spaces || []) {
    if (!s || !s.id || !Array.isArray(s.nodes)) continue;
    const lib = state.libs.some(l => l.id === s.lib) ? s.lib : state.libId;
    let c = state.cols.find(x => x.lib === lib && x.name === s.name && !(x.nodes || []).length);
    if (!c) { c = { id: state.cols.some(x => x.id === s.id) ? uid() : String(s.id), lib, name: String(s.name || 'Canvas'), created: +s.created || Date.now() }; state.cols.push(c); }
    c.nodes = s.nodes; c.cam = s.cam || { x: 0, y: 0, k: 1 }; c.view = 'canvas';
    await addToCol(c, s.nodes.filter(nd => nd.item).map(nd => nd.item));
    await DB.put('cols', c); n++;
  }
  return n;
}
function nodeFor(it, x, y, w = 280) {
  const ratio = it.w ? it.h / it.w : 0.6;
  return { id: uid(), kind: 'item', item: it.id, x, y, w, h: Math.round(w * ratio) };
}
/** Zet items in rijen naast wat er al staat. */
function placeItems(space, ids, at) {
  let x0 = 60, y = 60;
  if (at) { x0 = at.x; y = at.y; }
  else if (space.nodes.length) y = Math.max(...space.nodes.map(n => n.y + (n.h || 120))) + 40;
  let x = x0, rowH = 0, col = 0;
  for (const id of ids) {
    const it = state.items.find(i => i.id === id); if (!it) continue;
    const n = nodeFor(it, x, y);
    space.nodes.push(n);
    rowH = Math.max(rowH, n.h); x += n.w + 24; col++;
    if (col % 4 === 0) { x = x0; y += rowH + 24; rowH = 0; }
  }
}

const sp = { space: null, sel: new Set(), els: new Map(), pointers: new Map(), drag: null };
const shown = () => sp.space.nodes.filter(n => sp.els.has(n.id));
const saveSpace = debounce(() => { if (sp.space) DB.put('cols', sp.space); }, 350);
function applyCam() {
  const { x, y, k } = sp.space.cam, vp = $('#viewport');
  $('#world').style.transform = `translate(${x}px, ${y}px) scale(${k})`;
  $('#world').style.setProperty('--k', k);
  const g = 24 * k * (k < 0.5 ? 2 : 1);
  vp.style.backgroundSize = g + 'px ' + g + 'px';
  vp.style.backgroundPosition = x + 'px ' + y + 'px';
  $('#zVal').textContent = Math.round(k * 100) + '%';
}
function toWorld(cx, cy) {
  const r = $('#viewport').getBoundingClientRect(), c = sp.space.cam;
  return { x: (cx - r.left - c.x) / c.k, y: (cy - r.top - c.y) / c.k };
}
function zoomAt(cx, cy, factor) {
  const c = sp.space.cam, r = $('#viewport').getBoundingClientRect();
  const k = clamp(c.k * factor, 0.08, 6), px = cx - r.left, py = cy - r.top;
  c.x = px - (px - c.x) * (k / c.k); c.y = py - (py - c.y) * (k / c.k); c.k = k;
  applyCam(); saveSpace();
}
function fitSpace() {
  const s = sp.space, r = $('#viewport').getBoundingClientRect();
  if (!shown().length) { s.cam = { x: 0, y: 0, k: 1 }; applyCam(); return; }
  const b = bounds(shown());
  const k = clamp(Math.min((r.width - 96) / b.w, (r.height - 96) / b.h), 0.08, 1.5);
  s.cam = { k, x: (r.width - b.w * k) / 2 - b.x * k, y: (r.height - b.h * k) / 2 - b.y * k };
  applyCam(); saveSpace();
}
function nodeH(n) { const el = sp.els.get(n.id); return n.kind === 'note' && el ? el.offsetHeight : n.h; }
function bounds(nodes) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + nodeH(n)); }
  return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
}
function nodeEl(n) {
  let el;
  if (n.kind === 'note') {
    el = h('div', { class: 'node note', text: n.text || '' });
    el.addEventListener('dblclick', () => editNote(n, el));
  } else {
    const it = state.items.find(i => i.id === n.item);
    if (!it || it.trashed) return null;
    if (it.type === 'image' || it.remote) {
      const img = h('img', { alt: it.title || '', draggable: 'false' });
      if (it.remote) { img.referrerPolicy = 'no-referrer'; img.src = it.remote; }
      else { blobUrl('thumb', it.id).then(u => { if (!img.src) img.src = u; }); blobUrl('full', it.id).then(u => { if (u) img.src = u; }); }
      el = h('div', { class: 'node' }, img);
    } else el = h('div', { class: 'node link' }, linkCard(it));
    el.addEventListener('dblclick', () => openDetail(it.id));
  }
  el.dataset.id = n.id;
  el.append(h('span', { class: 'grip' }));
  placeNode(n, el);
  return el;
}
function placeNode(n, el) {
  el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; el.style.width = n.w + 'px';
  if (n.kind !== 'note') el.style.height = n.h + 'px';
}
function editNote(n, el) {
  el.querySelector('.grip')?.remove();
  el.contentEditable = 'true'; el.focus();
  const range = document.createRange(); range.selectNodeContents(el);
  const s = getSelection(); s.removeAllRanges(); s.addRange(range);
  el.addEventListener('blur', () => {
    el.contentEditable = 'false';
    n.text = el.innerText.replace(/\n$/, '');
    el.textContent = n.text; el.append(h('span', { class: 'grip' }));
    saveSpace();
  }, { once: true });
}
function selectNodes(ids) {
  sp.sel = new Set(ids);
  for (const [id, el] of sp.els) el.classList.toggle('sel', sp.sel.has(id));
  // precies één beeld geselecteerd: toon de gegevens in het zwevende venster
  const only = sp.sel.size === 1 && sp.space ? sp.space.nodes.find(n => sp.sel.has(n.id)) : null;
  const item = only && only.item ? only.item : null;
  if (item === (sp.infoId || null)) return;
  if (item) openDetail(item, 'canvas'); else { sp.infoId = null; $('#spInfo').replaceChildren(); }
}
function renderSpace() {
  sp.infoId = null; $('#spInfo').replaceChildren();
  const s = sp.space = state.cols.find(x => x.id === state.view.id && x.lib === state.libId);
  if (!s) return setView({ kind: 'collections' });
  const first = !s.cam;
  if (syncCanvas(s) || first) DB.put('cols', s);
  $('#spaceTitle').textContent = s.name;
  $('#spToggle').replaceChildren(viewToggle(s, 'space'));
  const world = $('#world'); world.replaceChildren(); sp.els.clear(); sp.sel.clear();
  for (const n of s.nodes) { const el = nodeEl(n); if (el) { sp.els.set(n.id, el); world.append(el); } }
  applyCam();
  if (first && sp.els.size) requestAnimationFrame(fitSpace);
  const hint = $('#spaceHint'); hint.hidden = sp.els.size > 0;
  hint.replaceChildren(h('div', null, h('b', { text: 'Een leeg canvas' }), 'Sleep of plak beelden hierheen, of kies ze uit je bibliotheek. Alles wat je hier neerlegt, zit in deze collectie. Scroll om te bewegen, Ctrl/⌘ + scroll om te zoomen.'));
  if (!$('#tray').hidden) renderTray();
}
function addNode(n) {
  sp.space.nodes.push(n);
  const el = nodeEl(n); if (!el) return;
  sp.els.set(n.id, el); $('#world').append(el);
  $('#spaceHint').hidden = true;
  selectNodes([n.id]); saveSpace(); renderSideSoon();
}
const renderSideSoon = debounce(() => renderSide(), 200);
function viewCenter() { const r = $('#viewport').getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
async function deleteSelectedNodes() {
  if (!sp.sel.size) return;
  const c = sp.space, gone = c.nodes.filter(n => sp.sel.has(n.id) && n.item).map(n => n.item);
  c.nodes = c.nodes.filter(n => !sp.sel.has(n.id));
  // Beelden die nergens meer op dit canvas staan, gaan uit de collectie (niet uit de bibliotheek)
  let out = 0;
  for (const id of new Set(gone)) {
    if (c.nodes.some(n => n.item === id)) continue;
    const it = state.items.find(i => i.id === id);
    if (it && (it.cols || []).includes(c.id)) { it.cols = it.cols.filter(x => x !== c.id); await DB.put('items', it); out++; }
  }
  if (out) toast(nItems(out) + ' uit de collectie gehaald, ze blijven in je bibliotheek');
  for (const id of sp.sel) { sp.els.get(id)?.remove(); sp.els.delete(id); }
  sp.sel.clear(); $('#spaceHint').hidden = sp.space.nodes.length > 0;
  saveSpace(); renderSideSoon();
}
function renderTray() {
  const g = $('#trayGrid'); g.replaceChildren();
  const items = libItems();
  if (!items.length) g.append(h('p', { class: 'nav-empty', text: 'Je bibliotheek is nog leeg.' }));
  for (const it of items) {
    const b = h('button', { type: 'button', draggable: 'true', 'data-id': it.id, title: 'Klik of sleep naar het canvas', onclick: async () => { await addToCol(sp.space, [it.id]); const c = viewCenter(); const n = nodeFor(it, 0, 0); n.x = Math.round(c.x - n.w / 2 + (Math.random() - .5) * 60); n.y = Math.round(c.y - n.h / 2 + (Math.random() - .5) * 60); addNode(n); } });
    if (it.type === 'image' || it.remote || it.type === 'color') b.append(thumbEl(it)); else b.append(h('div', { class: 't-link', text: domainOf(it.url) || it.url }));
    g.append(b);
  }
}
function initSpaceEvents() {
  const vp = $('#viewport');
  vp.addEventListener('wheel', e => {
    if (!sp.space) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY, -30, 30) * 0.01));
    else { sp.space.cam.x -= e.deltaX; sp.space.cam.y -= e.deltaY; applyCam(); saveSpace(); }
  }, { passive: false });

  vp.addEventListener('pointerdown', e => {
    if (!sp.space || e.target.closest('.zoom') || e.button > 1) return;
    const editing = e.target.closest('[contenteditable="true"]');
    if (editing) return;
    if (document.activeElement && document.activeElement.isContentEditable) document.activeElement.blur();
    vp.setPointerCapture(e.pointerId);
    sp.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (sp.pointers.size === 2) { // knijpen om te zoomen
      const [a, b] = [...sp.pointers.values()];
      sp.drag = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) };
      return;
    }
    const el = e.target.closest('.node');
    const start = { x: e.clientX, y: e.clientY };
    if (el && e.button === 0) {
      const id = el.dataset.id, n = sp.space.nodes.find(x => x.id === id);
      if (e.shiftKey) { const s = new Set(sp.sel); s.has(id) ? s.delete(id) : s.add(id); selectNodes(s); }
      else if (!sp.sel.has(id)) selectNodes([id]);
      if (e.target.classList.contains('grip')) sp.drag = { mode: 'resize', n, el, start, w: n.w, h: n.h };
      else {
        // naar voren halen
        for (const sid of sp.sel) { const se = sp.els.get(sid); if (se) $('#world').append(se); }
        sp.space.nodes.sort((a, b) => sp.sel.has(a.id) - sp.sel.has(b.id));
        sp.drag = { mode: 'move', start, orig: sp.space.nodes.filter(x => sp.sel.has(x.id)).map(x => ({ n: x, x: x.x, y: x.y })) };
      }
    } else {
      if (!e.shiftKey) selectNodes([]);
      sp.drag = { mode: 'pan', start, cx: sp.space.cam.x, cy: sp.space.cam.y };
      vp.classList.add('panning');
    }
  });
  vp.addEventListener('pointermove', e => {
    const d = sp.drag; if (!d || !sp.pointers.has(e.pointerId)) return;
    sp.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const k = sp.space.cam.k;
    if (d.mode === 'pinch') {
      const [a, b] = [...sp.pointers.values()]; if (!b) return;
      const nd = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, nd / d.d); d.d = nd;
    } else if (d.mode === 'pan') {
      sp.space.cam.x = d.cx + e.clientX - d.start.x; sp.space.cam.y = d.cy + e.clientY - d.start.y; applyCam();
    } else if (d.mode === 'move') {
      const dx = (e.clientX - d.start.x) / k, dy = (e.clientY - d.start.y) / k;
      for (const o of d.orig) { o.n.x = Math.round(o.x + dx); o.n.y = Math.round(o.y + dy); placeNode(o.n, sp.els.get(o.n.id)); }
    } else if (d.mode === 'resize') {
      const w = Math.max(60, d.w + (e.clientX - d.start.x) / k);
      d.n.w = Math.round(w);
      if (d.n.kind !== 'note') d.n.h = Math.round(w * d.h / d.w);
      placeNode(d.n, d.el);
    }
  });
  const up = e => {
    sp.pointers.delete(e.pointerId);
    if (sp.drag) { if (sp.drag.mode === 'pinch' && sp.pointers.size) return; sp.drag = null; vp.classList.remove('panning'); saveSpace(); }
  };
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);

  $('#zIn').onclick = () => { const r = vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); };
  $('#zOut').onclick = () => { const r = vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); };
  $('#spFit').onclick = fitSpace;
  $('#spNote').onclick = () => {
    const c = viewCenter();
    const n = { id: uid(), kind: 'note', text: 'Nieuwe notitie', x: Math.round(c.x - 110), y: Math.round(c.y - 40), w: 220 };
    addNode(n); editNote(n, sp.els.get(n.id));
  };
  $('#spTray').onclick = () => { const t = $('#tray'); t.hidden = !t.hidden; if (!t.hidden) renderTray(); };
  $('#trayClose').onclick = () => { $('#tray').hidden = true; };
  $('#spPng').onclick = () => exportColPdf(sp.space);
  $('#spMore').onclick = e => openMenu(e.currentTarget, [
    { label: 'Naam wijzigen', run: async () => { const name = await dialog({ title: 'Naam wijzigen', value: sp.space.name }); if (name) { sp.space.name = name; await DB.put('cols', sp.space); renderAll(); } } },
    { label: 'Exporteer als PNG', run: exportSpace },
    { label: 'Delen als polaroid of verhaal', run: () => openShare(sp.space) },
    { label: 'Selectie uit collectie halen', run: deleteSelectedNodes },
    { label: 'Collectie verwijderen', danger: true, run: () => deleteCol(sp.space) },
  ]);
}
async function exportSpace() {
  const s = sp.space;
  if (!shown().length) return toast('Dit canvas is nog leeg');
  const b = bounds(shown()), pad = 48;
  const sc = Math.min(2, 5000 / Math.max(b.w + pad * 2, b.h + pad * 2));
  const c = h('canvas'); c.width = Math.round((b.w + pad * 2) * sc); c.height = Math.round((b.h + pad * 2) * sc);
  const x = c.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  x.fillStyle = css.getPropertyValue('--canvas').trim() || '#eee'; x.fillRect(0, 0, c.width, c.height);
  x.scale(sc, sc); x.translate(pad - b.x, pad - b.y);
  await drawNodes(x, shown());
  c.toBlob(blob => { download(blob, s.name.replace(/[^\w\- ]+/g, '').trim() + '.png'); toast('PNG gemaakt'); }, 'image/png');
}
/** Tekent de kaarten van een canvas (beelden, kleuren, notities, links) op een 2d-context, in canvascoördinaten. */
async function drawNodes(x, nodes) {
  for (const n of nodes) {
    if (n.kind === 'note') {
      const hh = nodeH(n);
      x.fillStyle = '#fff3b0'; x.fillRect(n.x, n.y, n.w, hh);
      x.fillStyle = '#2b2613'; x.font = '500 16px "Funnel Display", system-ui, sans-serif'; x.textBaseline = 'top';
      let yy = n.y + 14;
      for (const para of (n.text || '').split('\n')) {
        let line = '';
        for (const word of para.split(' ')) {
          const test = line ? line + ' ' + word : word;
          if (x.measureText(test).width > n.w - 32 && line) { x.fillText(line, n.x + 16, yy); yy += 22.4; line = word; } else line = test;
        }
        x.fillText(line, n.x + 16, yy); yy += 22.4;
      }
      continue;
    }
    const it = state.items.find(i => i.id === n.item); if (!it) continue;
    let drawn = false;
    if (it.type === 'image') {
      try { const bmp = await loadBitmap(await DB.get('fulls', it.id)); x.drawImage(bmp, n.x, n.y, n.w, n.h); drawn = true; } catch { /* valt terug op kaart */ }
    }
    if (!drawn && it.type === 'color' && (it.colors || []).length) {
      const cs = it.colors, bw = n.w / cs.length;
      cs.forEach((c, k) => { x.fillStyle = c; x.fillRect(n.x + k * bw, n.y, Math.ceil(bw), n.h); });
      drawn = true;
    }
    if (!drawn) {
      x.fillStyle = '#ffffff'; x.fillRect(n.x, n.y, n.w, n.h);
      x.strokeStyle = '#c4bdae'; x.strokeRect(n.x + .5, n.y + .5, n.w - 1, n.h - 1);
      x.fillStyle = '#17140f'; x.font = '700 18px "Funnel Display", system-ui, sans-serif'; x.textBaseline = 'top';
      x.fillText(it.type === 'note' ? (it.text || '').slice(0, 40) : domainOf(it.url || it.source || '') || 'Link', n.x + 14, n.y + 14, n.w - 28);
    }
  }
}
/** Exporteert een collectie als PDF: één A4 met de hele collectie zoals hij op het canvas ligt, de naam bovenaan en onderaan waarmee hij gemaakt is. */
async function exportColPdf(col) {
  if (!colItems(col.id).length) return toast('In deze collectie staat nog niets');
  if (syncCanvas(col)) await DB.put('cols', col);
  const live = sp.space === col;
  const nodes = col.nodes.filter(n => n.kind === 'note' ? (n.text || '').trim() : state.items.some(i => i.id === n.item && !i.trashed));
  if (!nodes.length) return toast('In deze collectie staat nog niets');
  const hOf = n => (live ? nodeH(n) : n.h) || 120;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + hOf(n)); }
  const bw = Math.max(1, x2 - x1), bh = Math.max(1, y2 - y1), wide = bw / bh > 1.15;
  // A4 op 200 dpi; liggend als de collectie breder is dan hoog
  const W = wide ? 2339 : 1654, H = wide ? 1654 : 2339, m = 130, top = m + 190, bottom = m + 70;
  const c = h('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = SHARE_CARD; x.fillRect(0, 0, W, H);
  x.fillStyle = SHARE_INK; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  x.font = shareSerif(92); x.fillText(fitText(x, col.name, W - 2 * m), m, m + 80);
  x.globalAlpha = 0.6; x.font = shareSans(32); x.fillText(nItems(colItems(col.id).length) + ' · ' + new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }), m, m + 140); x.globalAlpha = 1;
  const aw = W - 2 * m, ah = H - top - bottom, sc = Math.min(aw / bw, ah / bh, 2);
  x.save(); x.translate(m + (aw - bw * sc) / 2, top + (ah - bh * sc) / 2); x.scale(sc, sc); x.translate(-x1, -y1);
  await drawNodes(x, nodes.map(n => ({ ...n, h: hOf(n) })));
  x.restore();
  x.fillStyle = SHARE_INK; drawMark(x, m + 16, H - m + 4, 34);
  x.globalAlpha = 0.6; x.font = shareSans(28); x.fillText('Gemaakt met Collector', m + 44, H - m + 14); x.globalAlpha = 1;
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  const name = col.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'collectie';
  download(buildPdf([{ w: W, h: H, pw: wide ? 842 : 595, ph: wide ? 595 : 842, bytes: new Uint8Array(await blob.arrayBuffer()) }]), name + '.pdf');
  toast('PDF bewaard in je map Downloads');
}

// ---------- Back-up ----------
const toDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
async function exportAll() {
  toast('Back-up wordt gemaakt');
  const parts = ['{"app":"collector","version":1,"libs":', JSON.stringify(state.libs), ',"cols":', JSON.stringify(state.cols), ',"items":', JSON.stringify(state.items), ',"files":{'];
  let first = true;
  for (const it of state.items) {
    if (it.type !== 'image') continue;
    const b = await DB.get('fulls', it.id); if (!b) continue;
    parts.push((first ? '' : ',') + JSON.stringify(it.id) + ':' + JSON.stringify(await toDataUrl(b))); first = false;
  }
  parts.push('}}');
  download(new Blob(parts, { type: 'application/json' }), 'collector-backup-' + new Date().toISOString().slice(0, 10) + '.json');
}
async function importAll(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Dit is geen geldige back-up'); }
  if (!data || data.app !== 'collector' || !Array.isArray(data.items)) return toast('Dit is geen Collector-back-up');
  let n = 0;
  // Een lege bibliotheek met dezelfde naam hergebruiken, zodat er geen dubbele ontstaat.
  const remap = new Map();
  for (const l of data.libs || []) {
    if (!l || !l.id || state.libs.some(x => x.id === l.id)) continue;
    const twin = state.libs.find(x => x.name === l.name && !state.items.some(i => i.lib === x.id) && !state.cols.some(c2 => c2.lib === x.id) && ![...remap.values()].includes(x.id));
    if (twin) remap.set(l.id, twin.id);
    else { const nl = { id: String(l.id), name: String(l.name || 'Bibliotheek'), created: +l.created || Date.now() }; await DB.put('libs', nl); state.libs.push(nl); }
  }
  for (const c of Array.isArray(data.cols) ? data.cols : []) {
    if (!c || !c.id || state.cols.some(x => x.id === c.id)) continue;
    const nc = { id: String(c.id), lib: remap.get(c.lib) || c.lib, name: String(c.name || 'Collectie'), created: +c.created || Date.now() };
    if (Array.isArray(c.nodes)) { nc.nodes = c.nodes; nc.cam = c.cam || { x: 0, y: 0, k: 1 }; }
    if (c.view === 'canvas') nc.view = 'canvas';
    if (!state.libs.some(l => l.id === nc.lib)) nc.lib = state.libId;
    await DB.put('cols', nc); state.cols.push(nc);
  }
  for (const it of data.items) {
    if (!it || !it.id || state.items.some(x => x.id === it.id)) continue;
    it.cols = Array.isArray(it.cols) ? it.cols.map(String).filter(id => state.cols.some(c => c.id === id)) : [];
    it.lib = remap.get(it.lib) || it.lib;
    if (!state.libs.some(l => l.id === it.lib)) it.lib = state.libId;
    if (it.type === 'image') {
      const src = data.files && data.files[it.id];
      if (typeof src !== 'string' || !src.startsWith('data:image/')) continue;
      try {
        const blob = await (await fetch(src)).blob();
        const info = await analyse(blob);
        await DB.put('fulls', blob, it.id); await DB.put('thumbs', info.thumb, it.id);
      } catch { continue; }
    }
    it.tags = Array.isArray(it.tags) ? it.tags.map(String) : []; it.auto = Array.isArray(it.auto) ? it.auto.map(String) : [];
    await DB.put('items', it); state.items.push(it); n++;
  }
  // Back-ups van vóór v1.5 hebben nog losse spaces: die worden collecties met een canvas
  await migrateSpaces((data.spaces || []).filter(s => s && !state.cols.some(c => c.id === s.id)).map(s => ({ ...s, lib: remap.get(s.lib) || s.lib })));
  state.items.sort((a, b) => b.created - a.created);
  toast(n + ' items teruggezet'); renderAll();
}

/** Gooit beelden weg: ze gaan naar de prullenbak en zijn daar altijd terug te halen. */
async function trashIds(ids) {
  const its = ids.map(id => state.items.find(i => i.id === id)).filter(i => i && !i.trashed); if (!its.length) return;
  const gone = new Set(its.map(i => i.id)), inView = detailId == null && !ql.id;
  rememberTrash(its);
  if (inView) await shrinkAway(gone);
  const before = inView ? cardRects() : null;
  for (const it of its) { it.trashed = Date.now(); await DB.put('items', it); }
  if (ql.id) closeQuickLook();
  ql.hover = null; state.selected.clear();
  toast(trashedMsg(its.length));
  if (inView) wallRemove(gone);
  if (detailId != null) closeDetail(); else renderAll();
  if (before) slideIn(before);
}
/** Weggooien: het beeld gaat uit als een oude beeldbuis. Eerst samengeknepen tot een felle streep, dan tot een punt. */
function shrinkAway(ids) {
  const els = [...document.querySelectorAll('.wtile, #grid .card')].filter(el => ids.has(el.dataset.id));
  if (!els.length) return Promise.resolve();
  sfx('remove');
  if (calm.matches) return Promise.resolve();
  for (const el of els) {
    el.classList.add('crt');
    const t = el.querySelector('img, .linkcard, .ph') || el;
    t.animate([
      { transform: 'scale(1, 1)', filter: 'saturate(1) contrast(1)', opacity: 1 },
      { transform: 'scale(1.03, 0.02)', filter: 'saturate(2.2) contrast(1.6)', opacity: 1, offset: 0.42 },
      { transform: 'scale(0.02, 0.02)', filter: 'saturate(2.6) contrast(2) brightness(.7)', opacity: 1, offset: 0.78 },
      { transform: 'scale(0, 0)', filter: 'brightness(.6)', opacity: 0 }], { duration: 460, easing: 'cubic-bezier(.6,0,.4,1)', fill: 'forwards' });
  }
  return new Promise(r => setTimeout(r, 470));
}
/** Prullenbak legen: alles popt nog één keer op en verdwijnt, de een na de ander. */
function popAway(els) {
  if (!els.length) return Promise.resolve();
  sfx('empty', Math.min(12, els.length));
  if (calm.matches) return Promise.resolve();
  els.forEach((el, i) => el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.35 }, { transform: 'scale(0)', opacity: 0 }],
    { duration: 320, delay: Math.min(i, 24) * 35, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }));
  return new Promise(r => setTimeout(r, 340 + Math.min(els.length - 1, 24) * 35));
}
const cardRects = () => new Map([...document.querySelectorAll('#grid .card')].map(el => [el.dataset.id, el.getBoundingClientRect()]));
/** In het raster schuiven de andere beelden naar hun nieuwe plek in plaats van te verspringen. */
function slideIn(before) {
  if (calm.matches) return;
  for (const el of document.querySelectorAll('#grid .card')) {
    const o = before.get(el.dataset.id); if (!o) continue;
    el.style.animation = 'none';
    const r = el.getBoundingClientRect(), dx = o.left - r.left, dy = o.top - r.top;
    if (Math.abs(dx) + Math.abs(dy) > 1) el.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0 0' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
/** Een rimpeling over het beeld, alsof er een druppel op valt, op de plek van de muis. */
let pointerAt = { x: -1, y: -1 };
addEventListener('pointermove', e => { pointerAt = { x: e.clientX, y: e.clientY }; }, { passive: true });
function ripple(id, o = {}) {
  if (calm.matches) return;
  const big = o.arrive ? null : [...document.querySelectorAll('#ql .redo-stage > img, .detail-stage > img')].find(el => el.getClientRects().length && el.getBoundingClientRect().width > 0) || null;
  const hosts = big ? [big] : [...document.querySelectorAll('.wtile[data-id="' + id + '"], #grid .card[data-id="' + id + '"]')].filter(el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }).slice(0, 6);
  for (const host of hosts) {
    const r = host.getBoundingClientRect(), inside = !o.arrive && pointerAt.x >= r.left && pointerAt.x <= r.right && pointerAt.y >= r.top && pointerAt.y <= r.bottom;
    const cx = inside ? pointerAt.x - r.left : r.width / 2, cy = inside ? pointerAt.y - r.top : r.height / 2;
    const R = Math.hypot(Math.max(cx, r.width - cx), Math.max(cy, r.height - cy)) * 1.05;
    const box = h('div', { class: 'ripple', 'aria-hidden': 'true' });
    if (big) Object.assign(box.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const rings = o.arrive ? 5 : 4, dur = o.arrive ? 1250 : 1050;
    for (let i = 0; i < rings; i++) {
      const ring = h('i'); Object.assign(ring.style, { left: cx + 'px', top: cy + 'px', width: 2 * R + 'px', height: 2 * R + 'px' }); box.append(ring);
      ring.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: dur, delay: i * 140, easing: 'cubic-bezier(.15,.6,.3,1)', fill: 'both' });
    }
    (big ? document.body : host).append(box);
    setTimeout(() => box.remove(), dur + rings * 140 + 100);
    const img = big || host.querySelector('img');
    if (img && o.arrive) img.animate([{ scale: 0.7, opacity: 0, filter: 'blur(10px)' }, { scale: 1.06, opacity: 1, filter: 'blur(0)', offset: 0.4 }, { scale: 0.97, offset: 0.65 }, { scale: 1.015, offset: 0.84 }, { scale: 1, opacity: 1, filter: 'blur(0)' }], { duration: 1100, easing: 'cubic-bezier(.2,.7,.2,1)' });
    else if (img) img.animate([{ scale: 1 }, { scale: 0.93, offset: 0.18 }, { scale: 1.05, offset: 0.48 }, { scale: 0.985, offset: 0.76 }, { scale: 1 }], { duration: 820, easing: 'ease-out' });
    if (!big && host === hosts[0]) dropWave(r.left + cx, r.top + cy, new Set(hosts), (o.arrive ? 1.7 : 1.3) * tune.ripple);
  }
}
/** De golf loopt door naar de beelden eromheen: dichtbij deinen ze flink mee, verder weg later en steeds minder, zoals rond een druppel in water. */
function dropWave(ox, oy, skip, power = 1) {
  const area = $('#main').getBoundingClientRect(), far = Math.hypot(Math.max(ox - area.left, area.right - ox), Math.max(oy - area.top, area.bottom - oy));
  const box = h('div', { class: 'ripple wide', 'aria-hidden': 'true' });
  Object.assign(box.style, { position: 'fixed', left: area.left + 'px', top: area.top + 'px', width: area.width + 'px', height: area.height + 'px' });
  for (let i = 0; i < 2; i++) {
    const ring = h('i'); Object.assign(ring.style, { left: (ox - area.left) + 'px', top: (oy - area.top) + 'px', width: 2 * far + 'px', height: 2 * far + 'px' }); box.append(ring);
    ring.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: Math.min(0.95, 0.55 * power) }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 1600, delay: 100 + i * 220, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'both' });
  }
  document.body.append(box); setTimeout(() => box.remove(), 2200);
  for (const el of document.querySelectorAll('.wtile, #grid .card')) {
    if (skip.has(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < -50 || r.top > innerHeight + 50 || r.right < 0 || r.left > innerWidth) continue;
    const dx = r.left + r.width / 2 - ox, dy = r.top + r.height / 2 - oy, d = Math.hypot(dx, dy) || 1, amp = 18 * power * Math.exp(-d / (460 * Math.sqrt(power)));
    if (amp < 0.5) continue;
    const ux = dx / d, uy = dy / d, target = el.classList.contains('wtile') ? el.querySelector('img, .linkcard') : el; if (!target) continue;
    const at = k => (ux * amp * k).toFixed(1) + 'px ' + (uy * amp * k).toFixed(1) + 'px';
    target.animate([{ translate: '0 0', scale: 1 }, { translate: at(1), scale: 1 - amp * 0.0028, offset: 0.28 }, { translate: at(-0.4), scale: 1 + amp * 0.0014, offset: 0.6 }, { translate: at(0.12), scale: 1, offset: 0.82 }, { translate: '0 0', scale: 1 }],
      { duration: 900, delay: d * 0.6, easing: 'ease-out' });
  }
}
/** Een hartje dat even omhoog dwarrelt, als bevestiging van Love. */
function heartFloat(id) {
  if (calm.matches) return;
  const src = document.querySelector('.detail-stage > img, .detail-stage > .linkcard, .detail-stage > textarea, #ql .redo-stage > *') || document.querySelector('.wtile[data-id="' + id + '"]:hover, .card[data-id="' + id + '"]') || document.querySelector('.wtile[data-id="' + id + '"]');
  if (!src) return;
  const r = src.getBoundingClientRect(), big = r.width > 500;
  const el = h('div', { class: 'heart-float', text: '♥' });
  Object.assign(el.style, { left: (r.left + r.width / 2) + 'px', top: (r.top + r.height * (big ? 0.55 : 0.5)) + 'px', fontSize: (big ? 84 : 44) + 'px' });
  document.body.append(el);
  const up = big ? 190 : 110, sway = (Math.random() < 0.5 ? -1 : 1) * (big ? 26 : 16);
  el.animate([
    { transform: 'translate(-50%,-50%) scale(.3) rotate(0deg)', opacity: 0 },
    { transform: 'translate(calc(-50% + ' + sway + 'px), calc(-50% - ' + up * 0.35 + 'px)) scale(1.1) rotate(' + sway / 3 + 'deg)', opacity: 1, offset: 0.3 },
    { transform: 'translate(calc(-50% - ' + sway * 0.7 + 'px), calc(-50% - ' + up * 0.7 + 'px)) scale(1) rotate(' + -sway / 4 + 'deg)', opacity: 0.9, offset: 0.65 },
    { transform: 'translate(calc(-50% + ' + sway * 0.4 + 'px), calc(-50% - ' + up + 'px)) scale(.9) rotate(0deg)', opacity: 0 }], { duration: 1100, easing: 'cubic-bezier(.2,.6,.3,1)' }).onfinish = () => el.remove();
}
async function toggleLike(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  it.liked = !it.liked; await DB.put('items', it);
  for (const el of document.querySelectorAll('.card[data-id="' + id + '"] .heart, .wtile[data-id="' + id + '"] .heart')) { el.classList.toggle('on', it.liked); if (it.liked) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } }
  if (it.liked) { ripple(id); heartFloat(id); sfx('like'); }
  const hb = document.querySelector('.detail-panel .like[data-id="' + id + '"]'); if (hb) { hb.classList.toggle('on', it.liked); hb.setAttribute('aria-pressed', it.liked ? 'true' : 'false'); }
  if (state.view.kind === 'liked' && detailId == null) renderGrid();
  renderSide();
}

// ---------- Delen: een collectie als polaroid (beeld voor social) of als PDF ----------
const SHARE_INK = '#062b1e', SHARE_CARD = '#fffdf9', SHARE_BACK = '#efe8dc';
const C_MARK = 'M706 352 C716 318 694 286 660 272 C610 250 548 248 486 264 C352 300 264 420 274 556 C284 692 392 782 528 780 C630 778 716 728 766 648 C778 628 752 606 734 624 C688 680 626 712 552 712 C452 712 380 644 372 546 C364 440 420 352 508 332 C558 320 600 334 626 366 C644 390 672 402 692 390 C702 384 704 366 706 352 Z';
const loadImg = src => new Promise(res => { if (!src) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
const shareSerif = px => '400 ' + px + 'px "Funnel Display", system-ui, sans-serif'; // de naam is gebleven; sinds 0.1.16 één letter voor alles
const shareSans = px => '400 ' + px + 'px ' + getComputedStyle(document.body).fontFamily;
const shareItems = col => colItems(col.id).filter(i => i.type === 'image');
const shareMeta = n => (n === 1 ? '1 beeld' : n + ' beelden') + ' · ' + new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
/** De vijf kleuren die in de collectie het meest voorkomen. */
function sharePalette(items, max = 5) {
  const sum = new Map();
  for (const it of items) for (const p of (it.palette || []).slice(0, 4)) sum.set(p.hex, (sum.get(p.hex) || 0) + (p.pct || 1));
  const out = [];
  for (const [hex] of [...sum].sort((a, b) => b[1] - a[1])) {
    const [r, g, b] = rgbOf(hex);
    if (out.every(o => { const [x, y, z] = rgbOf(o); return Math.abs(x - r) + Math.abs(y - g) + Math.abs(z - b) > 90; })) out.push(hex);
    if (out.length === max) break;
  }
  return out;
}
function drawMark(ctx, x, y, size) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 560, size / 560);
  ctx.rotate(-10 * Math.PI / 180); ctx.translate(-518, -516);
  ctx.fillStyle = SHARE_INK; ctx.fill(new Path2D(C_MARK)); ctx.restore();
}
function drawFit(ctx, im, x, y, w, h, cover) {
  const s = (cover ? Math.max : Math.min)(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * s, dh = im.naturalHeight * s;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); ctx.restore();
  return { x: x + Math.max(0, (w - dw) / 2), y: y + Math.max(0, (h - dh) / 2), w: Math.min(w, dw), h: Math.min(h, dh) };
}
function fitText(ctx, t, max) {
  if (ctx.measureText(t).width <= max) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}
/** De strook met naam links en de gegevens klein in de hoek rechts. */
function drawStrip(ctx, col, items, x, y, w, h) {
  const u = w / 950, pal = sharePalette(items);
  ctx.fillStyle = SHARE_INK; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.font = shareSerif(62 * u); ctx.fillText(fitText(ctx, col.name, w - 300 * u), x, y + h * 0.56);
  ctx.textAlign = 'right'; ctx.globalAlpha = 0.62; ctx.font = shareSans(21 * u);
  ctx.fillText(shareMeta(items.length), x + w - 72 * u, y + h * 0.56);
  ctx.globalAlpha = 1;
  pal.forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(x + w - 72 * u - (pal.length - i) * 30 * u + 4 * u, y + h * 0.56 - 46 * u, 26 * u, 8 * u); });
  drawMark(ctx, x + w - 22 * u, y + h * 0.56 - 16 * u, 44 * u);
}
/** Tekent de polaroid: een kaart met de beelden in een raster en een brede strook onder. */
async function drawPolaroid(col, W, H) {
  const items = shareItems(col), n = items.length;
  const [cols, rows] = n >= 9 ? [3, 3] : n >= 6 ? [2, 3] : n >= 4 ? [2, 2] : n >= 2 ? [1, 2] : [1, 1];
  const ims = (await Promise.all(items.slice(0, cols * rows).map(async it => loadImg(await blobUrl('full', it.id) || await blobUrl('thumb', it.id))))).filter(Boolean);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), cw = 1080, ch = 1350, cx = (W - cw) / 2, cy = (H - ch) / 2;
  ctx.fillStyle = H > ch ? SHARE_BACK : SHARE_CARD; ctx.fillRect(0, 0, W, H);
  if (H > ch) { ctx.shadowColor = 'rgba(6,43,30,.16)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 18; ctx.fillStyle = SHARE_CARD; ctx.fillRect(cx + 40, cy, cw - 80, ch); ctx.shadowColor = 'transparent'; }
  const m = H > ch ? 96 : 60, px = cx + m, py = cy + (H > ch ? 56 : m), pw = cw - 2 * m, strip = 236, ph = ch - (py - cy) - strip, gap = 8;
  const tw = (pw - gap * (cols - 1)) / cols, th = (ph - gap * (rows - 1)) / rows;
  ctx.fillStyle = '#ece6da'; ctx.fillRect(px, py, pw, ph);
  ims.forEach((im, i) => drawFit(ctx, im, px + (i % cols) * (tw + gap), py + Math.floor(i / cols) * (th + gap), tw, th, true));
  if (cols * rows > 1) { ctx.fillStyle = SHARE_CARD; for (let c = 1; c < cols; c++) ctx.fillRect(px + c * (tw + gap) - gap, py, gap, ph); for (let r = 1; r < rows; r++) ctx.fillRect(px, py + r * (th + gap) - gap, pw, gap); }
  drawStrip(ctx, col, items, px, py + ph, pw, strip);
  return cv;
}
/** Eén pagina van de PDF (A4 liggend): voorblad of een blad met maximaal vier beelden en hun bron. */
async function drawPdfPage(col, items, page, pages) {
  const W = 2000, H = 1414, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), all = shareItems(col), m = 110;
  ctx.fillStyle = SHARE_CARD; ctx.fillRect(0, 0, W, H); ctx.fillStyle = SHARE_INK; ctx.textBaseline = 'alphabetic';
  if (!items) {
    drawMark(ctx, m + 34, m + 34, 68);
    ctx.font = shareSerif(150); ctx.fillText(fitText(ctx, col.name, W - 2 * m), m, H * 0.56);
    ctx.globalAlpha = 0.62; ctx.font = shareSans(34); ctx.fillText(shareMeta(all.length), m, H * 0.56 + 76); ctx.globalAlpha = 1;
    sharePalette(all).forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(m + i * 78, H - m - 14, 66, 14); });
    return cv;
  }
  const n = items.length, cols = n > 1 ? 2 : 1, rows = n > 2 ? 2 : 1, gap = 60, capH = 84, top = m - 20, areaH = H - top - 120;
  const cw = (W - 2 * m - gap * (cols - 1)) / cols, chh = (areaH - gap * (rows - 1)) / rows;
  for (let i = 0; i < n; i++) {
    const it = items[i], x = m + (i % cols) * (cw + gap), y = top + Math.floor(i / cols) * (chh + gap);
    const im = await loadImg(await blobUrl('full', it.id) || await blobUrl('thumb', it.id));
    const box = im ? drawFit(ctx, im, x, y, cw, chh - capH, false) : { x, y, w: cw, h: chh - capH };
    ctx.fillStyle = SHARE_INK; ctx.textAlign = 'left'; ctx.font = shareSans(25);
    const src = domainOf(it.source || ''), line = [it.title, src].filter(Boolean).join(' · ');
    if (line) ctx.fillText(fitText(ctx, line, cw), box.x, box.y + box.h + 40);
    if (it.note) { ctx.globalAlpha = 0.62; ctx.fillText(fitText(ctx, it.note.replace(/\s+/g, ' '), cw), box.x, box.y + box.h + 74); ctx.globalAlpha = 1; }
  }
  ctx.globalAlpha = 0.55; ctx.font = shareSans(22); ctx.textAlign = 'left'; ctx.fillText(col.name, m, H - 62);
  ctx.textAlign = 'right'; ctx.fillText(page + ' / ' + pages, W - m, H - 62); ctx.globalAlpha = 1; ctx.textAlign = 'left';
  return cv;
}
/** Maakt een PDF waarin elke pagina één JPEG is. Geen bibliotheek nodig. */
function buildPdf(pages) {
  const enc = new TextEncoder(), parts = [], offs = []; let pos = 0;
  const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); pos += b.length; };
  const obj = (n, body, stream) => { offs[n] = pos; put(n + ' 0 obj\n' + body + (stream ? '\nstream\n' : '\n')); if (stream) { put(stream); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>');
  pages.forEach((p, i) => {
    const pw = p.pw || 842, ph = p.ph || 595, a = 3 + i * 3, draw = enc.encode('q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q');
    obj(a, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 ' + (a + 2) + ' 0 R >> >> /Contents ' + (a + 1) + ' 0 R >>');
    obj(a + 1, '<< /Length ' + draw.length + ' >>', draw);
    obj(a + 2, '<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>', p.bytes);
  });
  const xref = pos, count = 3 + pages.length * 3;
  put('xref\n0 ' + count + '\n0000000000 65535 f \n' + Array.from({ length: count - 1 }, (_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
  put('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}
async function sharePdf(col, say) {
  const items = shareItems(col), sheets = []; for (let i = 0; i < items.length; i += 4) sheets.push(items.slice(i, i + 4));
  const out = [], total = sheets.length + 1;
  for (let i = 0; i < total; i++) {
    if (say) say('Pagina ' + (i + 1) + ' van ' + total);
    const cv = await drawPdfPage(col, i ? sheets[i - 1] : null, i + 1, total);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.88));
    out.push({ w: cv.width, h: cv.height, bytes: new Uint8Array(await blob.arrayBuffer()) });
  }
  return buildPdf(out);
}
function openShare(col) {
  if (!shareItems(col).length) return toast('In deze collectie staan nog geen beelden');
  const kinds = [['polaroid', 'Polaroid', 'Staand, 1080 × 1350'], ['verhaal', 'Verhaal', 'Staand, 1080 × 1920']]; // PDF staat los: Exporteer als PDF
  let kind = 'polaroid', cv = null, busy = false;
  const prev = h('div', { class: 'share-prev' }), said = h('p', { class: 'set-help' }), tabs = h('div', { class: 'share-kinds', role: 'radiogroup', 'aria-label': 'Vorm' });
  const name = col.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'collectie';
  const draw = async () => {
    tabs.replaceChildren(...kinds.map(([k, label]) => h('button', { type: 'button', class: 'btn small' + (k === kind ? ' primary' : ''), role: 'radio', 'aria-checked': k === kind ? 'true' : 'false', onclick: () => { kind = k; draw(); } }, label)));
    said.textContent = kinds.find(k => k[0] === kind)[2] + '.'; copyBtn.hidden = kind === 'pdf';
    const mine = kind;
    const c = kind === 'pdf' ? await drawPdfPage(col, null, 1, 1) : await drawPolaroid(col, 1080, kind === 'verhaal' ? 1920 : 1350);
    if (mine !== kind) return;
    cv = c; c.className = 'share-canvas ' + kind; prev.replaceChildren(c);
  };
  const save = async () => {
    if (busy || !cv) return; busy = true;
    try {
      if (kind === 'pdf') download(await sharePdf(col, t => { said.textContent = t; }), name + '.pdf');
      else download(await new Promise(r => cv.toBlob(r, 'image/png')), name + '-' + kind + '.png');
      said.textContent = 'Bewaard in je map Downloads.';
    } catch (e) { said.textContent = 'Bewaren lukte niet.'; console.error('Delen mislukt', e); }
    busy = false;
  };
  const copyBtn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise(r => cv.toBlob(r, 'image/png')) })]); said.textContent = 'Beeld gekopieerd.'; } catch (e) { said.textContent = 'Kopiëren lukte niet.'; }
  } }, 'Kopieer beeld');
  openPanel('Delen', '', h('div', { class: 'share' }, tabs, prev, said), [copyBtn, h('button', { type: 'button', class: 'btn primary', id: 'shareSave', onclick: save }, 'Bewaar')]);
  draw();
}

// ---------- Snel voorbeeld (spatie) ----------
const ql = { id: null, hover: null };
/** Openen voelt als inzoomen: de hele collectie schuift een stukje naar je toe vanuit het beeld dat je opent, wordt zacht onscherp en wat donkerder. */
/** Het beeld in de collectie dat je ziet: de wand herhaalt zich, dus neem de kopie die in beeld het dichtst bij de muis ligt. */
const tileOf = id => {
  let best = null, bd = Infinity;
  for (const t of document.querySelectorAll('.wtile[data-id="' + id + '"], #grid [data-id="' + id + '"]')) {
    const r = t.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const d = Math.hypot(r.left + r.width / 2 - (ql.mx || innerWidth / 2), r.top + r.height / 2 - (ql.my || innerHeight / 2));
    if (d < bd) { bd = d; best = t; }
  }
  return best;
};
addEventListener('pointermove', e => { ql.mx = e.clientX; ql.my = e.clientY; }, { passive: true });
function sink(id) {
  const main = $('#main'); if (calm.matches) return null;
  const t = tileOf(id), r = t ? t.getBoundingClientRect() : null, m = main.getBoundingClientRect();
  if (r && r.width) main.style.transformOrigin = (r.left + r.width / 2 - m.left).toFixed(0) + 'px ' + (r.top + r.height / 2 - m.top).toFixed(0) + 'px';
  main.classList.add('sink');
  return r && r.width && r.bottom > 0 && r.top < innerHeight ? r : null;
}
function unsink() { $('#main').classList.remove('sink'); }
/** Laat een beeld uit zijn plek in de collectie naar het midden groeien (of terug). */
function flyFrom(img, r, back) {
  const f = img.getBoundingClientRect(); if (!f.width || !r) return null;
  const from = 'translate(' + ((r.left + r.width / 2) - (f.left + f.width / 2)).toFixed(1) + 'px,' + ((r.top + r.height / 2) - (f.top + f.height / 2)).toFixed(1) + 'px) scale(' + (r.width / f.width).toFixed(4) + ')';
  const frames = [{ transform: from, borderRadius: '10px', boxShadow: '0 0 0 rgba(0,0,0,0)' }, { transform: 'none' }];
  return img.animate(back ? frames.reverse() : frames, { duration: back ? 480 : 620, easing: back ? 'cubic-bezier(.25,.8,.25,1)' : 'cubic-bezier(.16,.84,.24,1)', fill: back ? 'forwards' : 'none' });
}
function quickLook(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  commitRotation();
  const wasOpen = !!ql.id;
  ql.closing = null;
  ql.id = id;
  const from = sink(id);
  let stage;
  if (it.type === 'image') { stage = h('img', { alt: it.title || '' }); blobUrl('thumb', it.id).then(u => { if (!stage.src) stage.src = u; }); blobUrl('full', it.id).then(u => { if (u) stage.src = u; }); }
  else if (it.remote) { stage = h('img', { alt: '', src: it.remote }); stage.referrerPolicy = 'no-referrer'; }
  else stage = linkCard(it);
  const box = $('#ql');
  const st = h('div', { class: 'redo-stage' }, stage);
  box.replaceChildren(st, h('div', { class: 'ql-cap', text: [it.maker, it.title, it.w ? it.w + ' × ' + it.h : '', domainOf(it.source || '')].filter(Boolean).join(' · ') }));
  box.classList.toggle('opening', !wasOpen && !calm.matches);
  box.hidden = false;
  if (!wasOpen && from && stage.tagName === 'IMG') {
    const go = () => { if (ql.id === id) flyFrom(stage, from); };
    stage.style.opacity = '0';
    const show = () => { stage.style.opacity = ''; go(); };
    if (stage.complete && stage.naturalWidth) show(); else { stage.addEventListener('load', show, { once: true }); setTimeout(() => { if (stage.style.opacity === '0') stage.style.opacity = ''; }, 500); }
  }
  qlZoomInit(st, stage, it.type === 'image' || !!it.remote);
}
/** Inzoomen in de snelle weergave: scrollen of knijpen op de plek van de muis, slepen om te schuiven, en plus en min onderin. */
function qlZoomInit(st, img, can) {
  const z = ql.zoom = { k: 1, x: 0, y: 0, moved: false, rot: 0 };
  const it = state.items.find(i => i.id === ql.id), canTurn = !!(it && canRotate(it));
  const pct = h('button', { type: 'button', class: 'ql-pct', title: 'Terug naar passend (0)', onclick: e => { e.stopPropagation(); set(1, 0, 0, true); } }, '100%');
  const apply = smooth => {
    img.style.transition = smooth ? 'transform .2s cubic-bezier(.2,.7,.2,1)' : 'none';
    const odd = z.rot % 180 !== 0, r = st.getBoundingClientRect();
    const fit = odd && img.offsetWidth ? Math.min(1, (Math.min(r.width, innerWidth) - 64) / img.offsetHeight, (innerHeight - 90) / img.offsetWidth) : 1; // gedraaid moet het beeld nog passen
    img.style.transform = 'translate(' + z.x.toFixed(1) + 'px,' + z.y.toFixed(1) + 'px) rotate(' + z.rot + 'deg) scale(' + (z.k * fit).toFixed(3) + ')';
    pct.textContent = Math.round(z.k * 100) + '%'; st.classList.toggle('zoomed', z.k > 1.001);
  };
  const set = (k, x, y, smooth) => {
    z.k = clamp(k, 1, 8);
    const r = st.getBoundingClientRect(), mx = Math.max(0, (img.offsetWidth * z.k - r.width) / 2 + 40), my = Math.max(0, (img.offsetHeight * z.k - r.height) / 2 + 40);
    z.x = z.k === 1 ? 0 : clamp(x, -mx, mx); z.y = z.k === 1 ? 0 : clamp(y, -my, my); apply(smooth);
  };
  /** Zoomt zo dat het punt onder de muis op zijn plek blijft. */
  const zoomAt = (k, cx, cy, smooth) => {
    k = clamp(k, 1, 8);
    const r = st.getBoundingClientRect(), px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2), f = k / z.k;
    set(k, px - (px - z.x) * f, py - (py - z.y) * f, smooth);
  };
  ql.zoomBy = f => { const r = st.getBoundingClientRect(); zoomAt(z.k * f, r.left + r.width / 2, r.top + r.height / 2, true); };
  ql.zoomReset = () => set(1, 0, 0, true);
  ql.rotate = canTurn ? () => { z.rot += 90; ql.turn = { id: it.id, deg: z.rot % 360 }; set(1, 0, 0, true); } : null;
  if (can) {
    st.addEventListener('wheel', e => { e.preventDefault(); zoomAt(z.k * Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.004)), e.clientX, e.clientY, false); }, { passive: false });
    st.addEventListener('pointerdown', e => { if (e.button !== 0) return; z.drag = { x: e.clientX, y: e.clientY }; z.moved = false; st.setPointerCapture(e.pointerId); });
    st.addEventListener('pointermove', e => {
      const d = z.drag; if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) z.moved = true;
      if (z.moved && z.k > 1) { set(z.k, z.x + e.clientX - d.x, z.y + e.clientY - d.y, false); d.x = e.clientX; d.y = e.clientY; }
    });
    st.addEventListener('dblclick', e => { z.k > 1 ? set(1, 0, 0, true) : zoomAt(2.5, e.clientX, e.clientY, true); });
    $('#ql').append(h('div', { class: 'ql-zoom', onclick: e => e.stopPropagation() },
      h('button', { type: 'button', title: 'Uitzoomen (−)', 'aria-label': 'Uitzoomen', onclick: () => ql.zoomBy(1 / 1.4) }, '−'), pct,
      h('button', { type: 'button', title: 'Inzoomen (+)', 'aria-label': 'Inzoomen', onclick: () => ql.zoomBy(1.4) }, '+'),
      canTurn && Object.assign(h('button', { type: 'button', class: 'ql-rot', title: 'Draaien (R)', 'aria-label': 'Een kwartslag draaien', onclick: () => ql.rotate() }), { innerHTML: '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.5 9.5a5.5 5.5 0 1 1-1.8-4.1"/><path d="M14.2 2.6v3.1h-3.1"/></svg>' })));
  }
  // Een klik naast het slepen sluit; ingezoomd sluit alleen een klik buiten het beeld.
  st.addEventListener('pointerup', e => { const was = z.drag; z.drag = null; if (!was && can) return; if (z.moved) return; if (z.k > 1 && document.elementFromPoint(e.clientX, e.clientY) === img) return; closeQuickLook(); });
}
function closeQuickLook() {
  commitRotation();
  const id = ql.id, box = $('#ql'); ql.id = null; unsink();
  const img = box.querySelector('.redo-stage img'), z = ql.zoom || {};
  const t = id && !calm.matches && img && !(z.k > 1.001) && !z.rot ? tileOf(id) : null, r = t ? t.getBoundingClientRect() : null;
  const done = () => { if (ql.closing !== token) return; ql.closing = null; box.hidden = true; box.classList.remove('closing', 'opening'); box.replaceChildren(); };
  const token = ql.closing = {};
  if (r && r.width && r.bottom > 0 && r.top < innerHeight) { box.classList.add('closing'); img.style.transform = ''; const a = flyFrom(img, r, true); if (a) { a.onfinish = done; return; } }
  else if (!calm.matches) { box.classList.add('closing'); setTimeout(done, 260); return; }
  done();
}
/** Alleen gewone beelden draaien (geen bewegende GIF of SVG, die zouden hun beweging of scherpte verliezen). */
const canRotate = it => it.type === 'image' && !it.remote && ['image/jpeg', 'image/png', 'image/webp'].includes(it.mime);
/** Een gedraaid beeld bewaren zodra je de snelle weergave verlaat: het bestand wordt echt gedraaid, het origineel gaat naar de prullenbak. */
function commitRotation() {
  const t = ql.turn; ql.turn = null;
  if (!t || !t.deg) return;
  const it = state.items.find(i => i.id === t.id); if (!it) return;
  saveRotation(it, t.deg).then(() => toast(DB.http ? 'Gedraaid. Het origineel staat in de prullenbak.' : 'Gedraaid.')).catch(e => { logError('Draaien mislukt: ' + (e.stack || e.message)); toast('Draaien lukte niet.'); });
}
async function saveRotation(it, deg) {
  const blob = await DB.get('fulls', it.id); if (!blob) throw new Error('geen bestand');
  const bmp = await loadBitmap(blob), w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight, odd = deg % 180 !== 0;
  const c = h('canvas'); c.width = odd ? h0 : w0; c.height = odd ? w0 : h0;
  const ctx = c.getContext('2d'); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(deg * Math.PI / 180); ctx.drawImage(bmp, -w0 / 2, -h0 / 2);
  if (bmp.close) bmp.close();
  const type = ['image/jpeg', 'image/png', 'image/webp'].includes(blob.type) ? blob.type : 'image/png';
  const out = await new Promise(r => c.toBlob(r, type, 0.94)); if (!out) throw new Error('kan niet omzetten');
  if (DB.http) await DB.call('POST', 'optimize/' + encodeURIComponent(it.id), out, { 'Content-Type': out.type });
  else await DB.put('fulls', out, it.id);
  const info = await analyse(out);
  await DB.put('thumbs', info.thumb, it.id);
  Object.assign(it, { w: info.w, h: info.h, size: out.size, mime: out.type });
  const vorm = info.w / info.h > 1.15 ? 'liggend' : info.w / info.h < 0.87 ? 'staand' : 'vierkant';
  it.auto = (it.auto || []).map(t => ['liggend', 'staand', 'vierkant'].includes(t) ? vorm : t);
  if (info.ph) it.ph = info.ph;
  const hash = await fileHash(out); if (hash) it.hash = hash;
  await DB.put('items', it); dropUrls(it.id);
  renderAll();
}

// ---------- Snelmenu (⌘K) ----------
const km = { open: false, list: [], idx: 0 };
function kmItems(q) {
  q = q.trim().toLowerCase();
  const out = [], add = (label, hint, run) => { if (!q || label.toLowerCase().includes(q)) out.push({ label, hint, run }); };
  add('Toevoegen: bestanden kiezen', 'Actie', () => $('#file').click());
  add('Nieuwe notitie', 'Actie · N', newNote);
  add('Nieuwe collectie', 'Actie', async () => { const c = await newCol(); if (c) setView({ kind: 'col', id: c.id }); });
  add('Herontdek', 'Actie · H', rediscover);
  add(AI.on ? 'AI-zoeken uitzetten' : 'AI-zoeken aanzetten', 'Actie', () => AI.on ? aiDisable() : aiAsk());
  add('Bewaren vanuit je browser', 'Actie', openCaptureHelp);
  for (const [label, kind] of [['Canvas', 'wall'], ['Timeline', 'timeline'], ['Alles', 'all'], ['Inbox', 'unsorted'], ['Favorieten', 'liked'], ['Bladwijzers', 'bookmarks'], ['Prullenbak', 'trash'], ['Collections', 'collections']]) add(label, 'Ga naar', () => { if (kind === 'wall' || kind === 'timeline') { state.display = kind === 'wall' ? 'wall' : 'grid'; return setView({ kind: 'all' }); } setView({ kind }); });
  for (const c of libCols()) add(c.name, 'Collectie', () => setView(colView(c)));
  for (const c of ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#00acc1', '#1e88e5', '#8e24aa', '#ec407a', '#795548', '#111111', '#9e9e9e', '#ffffff']) add('Kleur: ' + colorName(rgbOf(c)), 'Zoek op kleur', () => setColor(c));
  add('Volledig scherm', 'Actie · F', toggleFullscreen);
  if (state.libs.length > 1) for (const l of state.libs) if (l.id !== state.libId) add('Bibliotheek: ' + l.name, 'Ga naar', () => { state.libId = l.id; saveMeta(); setView({ kind: 'all' }); });
  if (q === 'mcp' && DB.http) out.unshift({ label: 'AI-assistent instellen', hint: 'Nog niet openbaar', run: () => { assistantShown = true; openSettings(); } });
  if (isGreeting(q)) out.unshift({ label: '…', hint: '', run: greetBack });
  if (q) {
    for (const [t] of tagCounts()) if (t.includes(q)) out.push({ label: '#' + t, hint: 'Tag', run: () => setView({ kind: 'tag', tag: t }) });
    for (const it of libItems()) { const name = it.title || (it.type === 'note' ? (it.text || '').slice(0, 60) : domainOf(it.source || '')); if (name && (name + ' ' + (it.source || '')).toLowerCase().includes(q)) out.push({ label: name, hint: it.type === 'note' ? 'Notitie' : it.type === 'link' ? 'Link' : 'Beeld', run: () => openDetail(it.id) }); if (out.length > 40) break; }
  }
  return out.slice(0, 40);
}
function openKm() {
  km.open = true;
  const box = $('#km'), input = h('input', { type: 'text', placeholder: 'Zoek een actie, collectie, tag of beeld', 'aria-label': 'Snelmenu' }), list = h('div', { class: 'km-list', role: 'listbox' });
  const draw = () => {
    km.list = kmItems(input.value); km.idx = clamp(km.idx, 0, Math.max(0, km.list.length - 1));
    list.replaceChildren(...(km.list.length ? km.list.map((x, i) => h('button', { type: 'button', class: 'km-row' + (i === km.idx ? ' on' : ''), onclick: () => run(i) }, h('span', { text: x.label }), h('small', { text: x.hint }))) : [h('div', { class: 'km-empty', text: 'Niets gevonden' })]));
    const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  const run = i => { const x = km.list[i]; closeKm(); if (x) x.run(); };
  input.oninput = () => { km.idx = 0; draw(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); km.idx++; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); km.idx--; draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(km.idx); }
  };
  box.replaceChildren(h('div', { class: 'km-box' }, input, list)); box.hidden = false;
  box.onclick = e => { if (e.target === box) closeKm(); };
  km.idx = 0; draw(); input.focus();
}
/** Wie de app teruggroet in het snelmenu, krijgt een groet terug. Staat nergens in de uitleg. */
const plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function isGreeting(q) {
  q = plain(q); if (q.length < 2) return false;
  return ['hallo', 'hoi', 'hello', 'hi', 'hey', 'dag', 'aloha', 'moin', 'salut', 'ciao', 'hola'].includes(q) || GREETINGS.some(g => g.slice(2).some(t => plain(t) === q));
}
function greetBack() {
  const g = pickGreeting();
  const el = h('div', { class: 'egg-hi', 'aria-live': 'polite' }, h('span', { text: g.text }), h('small', { text: g.lang }));
  document.body.append(el);
  setTimeout(() => el.classList.add('weg'), 2200); setTimeout(() => el.remove(), 2900);
  if (calm.matches) return;
  const tiles = [...document.querySelectorAll('.wtile, .card')].filter(t => { const r = t.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }).sort(() => Math.random() - 0.5).slice(0, 18);
  tiles.forEach((t, i) => setTimeout(() => {
    const r = t.getBoundingClientRect(), heart = h('div', { class: 'heart-float', text: '♥' });
    Object.assign(heart.style, { left: (r.left + r.width / 2) + 'px', top: (r.top + r.height / 2) + 'px', fontSize: '40px' });
    document.body.append(heart);
    const sway = (Math.random() < 0.5 ? -1 : 1) * 16;
    heart.animate([
      { transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
      { transform: 'translate(calc(-50% + ' + sway + 'px), calc(-50% - 40px)) scale(1.1)', opacity: 1, offset: 0.3 },
      { transform: 'translate(calc(-50% - ' + sway + 'px), calc(-50% - 120px)) scale(.9)', opacity: 0 }], { duration: 1200, easing: 'cubic-bezier(.2,.6,.3,1)' }).onfinish = () => heart.remove();
  }, 120 + i * 70));
}
function closeKm() { km.open = false; $('#km').hidden = true; $('#km').replaceChildren(); }
async function newNote() {
  const it = await addNote(''); renderAll(); openDetail(it.id);
  const ta = document.querySelector('.notestage'); if (ta) ta.focus();
}

// ---------- Weergave-instellingen: tussenruimte en hoeken ----------
function applyLook() {
  const r = document.documentElement.style;
  r.setProperty('--gapk', state.gap); r.setProperty('--radius', state.radius + 'px');
}
function openLook(anchor) {
  const m = $('#menu');
  const row = (label, key, min, max, step) => h('label', { class: 'look-row' }, h('span', { text: label }), h('input', { type: 'range', min, max, step, value: state[key], oninput: e => { state[key] = +e.target.value; applyLook(); saveMetaSoon(); measureWaveSoon(); } }));
  m.replaceChildren(h('div', { class: 'mhead', text: 'Weergave' }), row('Tussenruimte', 'gap', 0, 2.5, 0.1), row('Ronde hoeken', 'radius', 0, 24, 1));
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.left = clamp(r.left - 60, 8, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.max(8, r.top - m.offsetHeight - 10) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', menuAway, { once: true }), 0);
}

// ---------- Ontdek: een eindeloos vlak met losse beelden dat zacht drijft ----------
// De beelden liggen vrij verspreid op een vlak dat zich in alle richtingen herhaalt. Elk beeld heeft een doelplek (x, y, het midden)
// en een plek waar het nu getekend wordt (px, py); die schuift steeds een stukje naar het doel. Zo deinen de buren mee als er
// een beeld bij komt of weggaat. `wallRelax` duwt beelden uit elkaar tot ze niet meer overlappen.
const WALL_MIN = 1; // ook met een paar beelden gewoon het canvas (gebruiker, december 2026)
const wall = { seq: 0, on: false, items: [], tiles: [], Wd: 0, Hd: 0, A: 0, gap: 0, base: 0, ox: 0, oy: 0, vx: 0, vy: 0, raf: 0, live: new Map(), drag: null, quiet: 0, over: false, speed: 0, settle: 0, pin: null, at: null, k: 1, isle: null };
const mod = (a, n) => ((a % n) + n) % n;
const wrapD = (d, n) => d - Math.round(d / n) * n;
// Instellingen van de wand. In de webversie met ?speeltuin kun je ze live aanpassen (zie `initSpeeltuin`).
const TUNE_DEF = { fill: 0.56, spread: 0.58, drift: 0.3, bob: 3.5, ripple: 1, search: 'filter', scroll: 'geen' };
const SPEEL = document.documentElement.dataset.demo !== undefined && new URLSearchParams(location.search).has('speeltuin');
const tune = { ...TUNE_DEF };
if (SPEEL) try { Object.assign(tune, JSON.parse(localStorage.getItem('collector-speeltuin') || '{}')); } catch (e) { /* geen opgeslagen instellingen */ }
function hash01(s) { let x = 2166136261; for (const c of String(s)) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return ((x >>> 0) % 10007) / 10007; }
/** Maat van een tegel: elk beeld krijgt een eigen, vaste maat rond `unit`, met de eigen verhouding. */
function wallDims(it, unit) {
  const f = 1.03 + (hash01(it.id) - 0.5) * tune.spread, ar = visual(it) ? clamp(it.w ? it.h / it.w : 0.75, 0.5, 1.9) : it.preview ? 0.98 : 0.72;
  const area = (unit * f) ** 2 * 0.82, w = Math.round(Math.sqrt(area / ar));
  return { w, h: Math.round(w * ar) };
}
const wallGapFor = unit => Math.round((unit * 0.09 + 8) * state.gap * 1.6);
const wallArea = (tiles, gap) => tiles.reduce((s, t) => s + (t.w + gap) * (t.h + gap), 0) / tune.fill;
function wallLayout(glide) {
  const el = $('#wall'), vw = el.clientWidth, vh = el.clientHeight; if (!vw) return;
  // Met `glide` vliegen beelden die al in beeld waren van hun oude plek naar de nieuwe, in plaats van te verspringen.
  const old = new Map();
  if (glide && wall.tiles.length && !calm.matches) for (const t of wall.tiles) old.set(t.it.id, { n: t.n, x: vw / 2 + wrapD(t.px - wall.ox - vw / 2, wall.Wd), y: vh / 2 + wrapD(t.py - wall.oy - vh / 2, wall.Hd) });
  const base = Math.round(state.size * 1.2); wall.base = base;
  // Bij weinig beelden worden de tegels groter, zodat het vlak minstens het scherm vult en hetzelfde beeld niet steeds terugkomt.
  let unit = base, A = 0, Wd = 0, Hd = 0, gap = 0, dims = [];
  for (let pass = 0; pass < 3; pass++) {
    gap = wallGapFor(unit); dims = wall.items.map(it => wallDims(it, unit));
    A = wallArea(dims, gap); Wd = Math.sqrt(A * vw / vh); Hd = A / Wd;
    const need = Math.max(vw * 1.15 / Wd, vh * 1.15 / Hd);
    if (need <= 1.001) break;
    unit = Math.min(unit * need, vw * 0.36);
  }
  wall.Wd = Math.max(Wd, vw * 1.15); wall.Hd = Math.max(Hd, vh * 1.15); wall.gap = gap; wall.unit = unit; wall.A = wall.Wd * wall.Hd;
  // Beginplek: een los raster met flink wat toeval (om en om verspringend). De volgorde loopt van het midden naar buiten:
  // bij "Nieuwste eerst" ligt het nieuwste beeld in het midden van het scherm en waaiert het oudste naar de randen.
  const n = wall.items.length, cols = Math.max(1, Math.round(Math.sqrt(n * wall.Wd / wall.Hd))), rows = Math.ceil(n / cols), cw = wall.Wd / cols, ch = wall.Hd / rows;
  const spots = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + 0.5 + (r % 2 ? 0.25 : -0.25)) * cw, y = (r + 0.5) * ch;
    spots.push({ x, y, d: Math.hypot((x - wall.Wd / 2) / wall.Wd, (y - wall.Hd / 2) / wall.Hd) + ((r * 7 + c * 13) % 10) * 0.004 });
  }
  spots.sort((a, b) => a.d - b.d);
  wall.tiles = wall.items.map((it, i) => {
    const j1 = hash01(it.id + 'x') - 0.5, j2 = hash01(it.id + 'y') - 0.5;
    const x = i ? spots[i].x + j1 * 0.55 * cw : wall.Wd / 2, y = i ? spots[i].y + j2 * 0.55 * ch : wall.Hd / 2;
    return { it, w: dims[i].w, h: dims[i].h, x, y, px: x, py: y, n: ++wall.seq, ph: hash01(it.id + 'p') * 6.283, kx: 0, ky: 0 };
  });
  wall.near = null; wall.settle = 0;
  wall.pin = wall.tiles.length ? new Set([wall.tiles[0]]) : null; // het eerste beeld (bij Nieuwste eerst: het nieuwste) blijft precies in het midden
  wallRelax(160); wall.pin = null;
  for (const t of wall.tiles) { t.px = t.x; t.py = t.y; }
  wall.ox = wall.Wd / 2 - vw / 2; wall.oy = wall.Hd / 2 - vh / 2; // het midden van het vlak midden op het scherm
  if (old.size) { for (const t of wall.tiles) { const o = old.get(t.it.id); if (o) { t.px = wall.ox + o.x; t.py = wall.oy + o.y; t.n = o.n; } } return; }
  for (const el2 of wall.live.values()) el2.remove();
  wall.live.clear();
}
/** Scrolleffect van de speeltuin: de wand ademt (krimpt even) of rekt mee als je snel sleept of scrolt. */
function wallScrollFx(world) {
  const vx = wall.ox - (wall.lox ?? wall.ox), vy = wall.oy - (wall.loy ?? wall.oy); wall.lox = wall.ox; wall.loy = wall.oy;
  wall.vel = (wall.vel || 0) * 0.85 + Math.min(80, Math.hypot(vx, vy)) * 0.15; wall.vely = (wall.vely || 0) * 0.85 + clamp(vy, -80, 80) * 0.15;
  let tf = wall.k && wall.k !== 1 ? 'scale(' + wall.k.toFixed(4) + ') ' : '';
  if (tune.scroll === 'adem' && !calm.matches) tf += 'scale(' + (1 - Math.min(0.09, wall.vel * 0.004)).toFixed(4) + ')';
  else if (tune.scroll === 'rek' && !calm.matches) tf += 'skewY(' + clamp(-wall.vely * 0.12, -5, 5).toFixed(2) + 'deg)';
  if (world._tf !== tf) { world.style.transform = tf; world._tf = tf; }
}
/** Duwt overlappende beelden uit elkaar, langs de korte kant van de overlap. Vastgezette beelden (`wall.pin`) blijven staan. */
function wallRelax(iters) {
  const Wd = wall.Wd, Hd = wall.Hd, g = wall.gap, near = wall.near;
  let T = wall.tiles, pin = wall.pin;
  // Na invoegen of weghalen hoeft alleen de buurt van die plek opnieuw: dat houdt het vlot bij een grote bibliotheek.
  // Beelden net buiten de buurt doen mee als vaste rand, zodat er niets over ze heen schuift.
  if (near) {
    const dist = t => Math.max(Math.abs(wrapD(t.x - near.x, Wd)), Math.abs(wrapD(t.y - near.y, Hd)));
    const edge = near.r + wall.unit * 1.6;
    T = T.filter(t => dist(t) < edge);
    pin = new Set([...(pin || []), ...T.filter(t => dist(t) >= near.r)]);
  }
  const n = T.length; if (n < 2) return;
  const fix = (a, b) => {
    const dx = wrapD(b.x - a.x, Wd), ox = (a.w + b.w) / 2 + g - Math.abs(dx); if (ox <= 0) return 0;
    const dy = wrapD(b.y - a.y, Hd), oy = (a.h + b.h) / 2 + g - Math.abs(dy); if (oy <= 0) return 0;
    const pa = pin && pin.has(a), pb = pin && pin.has(b); if (pa && pb) return 0;
    const fa = pa ? 0 : pb ? 1 : 0.5, fb = pb ? 0 : pa ? 1 : 0.5;
    if (ox < oy) { const s = dx > 0 || (dx === 0 && a.n < b.n) ? 1 : -1, m = ox * 1.02; a.x -= s * m * fa; b.x += s * m * fb; }
    else { const s = dy > 0 || (dy === 0 && a.n < b.n) ? 1 : -1, m = oy * 1.02; a.y -= s * m * fa; b.y += s * m * fb; }
    return 1;
  };
  let big = 0; for (const t of T) big = Math.max(big, t.w, t.h);
  const gx = Math.floor(Wd / (big + g)), gy = Math.floor(Hd / (big + g)), grid = n > 120 && gx >= 3 && gy >= 3;
  for (let k = 0; k < iters; k++) {
    let moved = 0;
    if (!grid) { for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) moved += fix(T[i], T[j]); }
    else {
      const cells = Array.from({ length: gx * gy }, () => []), cwx = Wd / gx, cwy = Hd / gy;
      T.forEach((t, i) => { t.cx = Math.floor(mod(t.x, Wd) / cwx) % gx; t.cy = Math.floor(mod(t.y, Hd) / cwy) % gy; cells[t.cx * gy + t.cy].push(i); });
      for (let i = 0; i < n; i++) {
        const a = T[i];
        for (let ddx = -1; ddx <= 1; ddx++) for (let ddy = -1; ddy <= 1; ddy++) for (const j of cells[mod(a.cx + ddx, gx) * gy + mod(a.cy + ddy, gy)]) if (j > i) moved += fix(a, T[j]);
      }
    }
    if (!moved) break;
  }
}
/** Zet alle plekken zo dat ze dicht bij het midden van het scherm liggen, zodat het vlak daarna om dat punt kan groeien of krimpen. */
function wallRebase() {
  const el = $('#wall'), cx = wall.ox + el.clientWidth / 2, cy = wall.oy + el.clientHeight / 2;
  for (const t of wall.tiles) {
    const mx = Math.round((t.px - cx) / wall.Wd), my = Math.round((t.py - cy) / wall.Hd);
    t.px -= mx * wall.Wd; t.x -= mx * wall.Wd; t.kx += mx; t.py -= my * wall.Hd; t.y -= my * wall.Hd; t.ky += my;
  }
}
/** Groeit of krimpt het vlak rond punt p, zodat er per beeld even veel lucht blijft. */
function wallScale(p, s) {
  wall.Wd *= s; wall.Hd *= s;
  for (const t of wall.tiles) { t.x = p.x + wrapD(t.x - p.x, wall.Wd / s) * s; t.y = p.y + wrapD(t.y - p.y, wall.Hd / s) * s; }
}
/** Het punt op het vlak onder een plek op het scherm (of het midden van het scherm). */
function wallPoint(at) {
  const el = $('#wall'), r = el.getBoundingClientRect();
  const x = at ? clamp(at.x - r.left, 40, r.width - 40) : r.width / 2, y = at ? clamp(at.y - r.top, 40, r.height - 40) : r.height / 2;
  const k = wall.k || 1, cx = r.width / 2, cy = r.height / 2;
  return { x: wall.ox + cx + (x - cx) / k, y: wall.oy + cy + (y - cy) / k };
}
/** Zoomt de wand in of uit rond een punt op het scherm (Ctrl/⌘ + scrollen, knijpen, + en −). */
function wallZoomAt(f, at) {
  const el = $('#wall'), r = el.getBoundingClientRect(), vw = r.width, vh = r.height; if (!vw || !wall.Wd) return;
  const k = wall.k || 1, min = clamp(0.4 * Math.min(vw / wall.Wd, vh / wall.Hd), 0.15, 1), k2 = clamp(k * f, min, 2);
  if (k2 === k) return;
  const cx = vw / 2, cy = vh / 2, sx = at ? at.x - r.left : cx, sy = at ? at.y - r.top : cy;
  const wx = wall.ox + cx + (sx - cx) / k, wy = wall.oy + cy + (sy - cy) / k;
  wall.k = k2; wall.ox = wx - cx - (sx - cx) / k2; wall.oy = wy - cy - (sy - cy) / k2;
}
/** Nieuwe beelden komen op de plek waar je ze loslaat; de beelden eromheen schuiven op om plaats te maken. */
function wallInsert(items, at) {
  wallRebase();
  const p = wallPoint(at), fresh = items.map(it => { const d = wallDims(it, wall.unit); return { it, w: d.w, h: d.h, n: ++wall.seq, ph: hash01(it.id + 'p') * 6.283, kx: 0, ky: 0 }; });
  const add = wallArea(fresh, wall.gap), s = Math.sqrt((wall.A + add) / wall.A); wall.A += add;
  wallScale(p, s);
  // De nieuwste ligt precies op de plek; de rest van een stapel er in een spiraal omheen.
  fresh.reverse().forEach((t, i) => { const a = i * 2.4, r = i ? 60 * Math.sqrt(i) : 0; t.x = t.px = p.x + Math.cos(a) * r; t.y = t.py = p.y + Math.sin(a) * r; });
  wall.tiles.push(...fresh);
  wall.pin = new Set([fresh[0]]); wall.near = { x: p.x, y: p.y, r: wall.unit * 4 + 60 * Math.sqrt(fresh.length) }; wallRelax(60); wall.settle = 40;
  return fresh;
}
/** Haalt beelden uit het vlak: de buren drijven naar het gat en vullen het op. */
function wallDrop(tiles) {
  if (!tiles.length) return;
  wallRebase();
  const el = $('#wall'), vw = el.clientWidth, vh = el.clientHeight, gone = new Set(tiles);
  wall.tiles = wall.tiles.filter(t => !gone.has(t));
  for (const hole of tiles) {
    const p = { x: hole.x, y: hole.y }, size = (hole.w + hole.h) / 2 + wall.gap, R = size * 2.6;
    const cut = wallArea([hole], wall.gap), s = Math.sqrt(Math.max(vw * vh * 1.3, wall.A - cut) / wall.A);
    wall.A *= s * s; if (s < 1 && wall.Wd * s > vw * 1.15 && wall.Hd * s > vh * 1.15) wallScale(p, s);
    for (const t of wall.tiles) {
      const dx = wrapD(p.x - t.x, wall.Wd), dy = wrapD(p.y - t.y, wall.Hd), d = Math.hypot(dx, dy) || 1;
      if (d >= R) continue;
      const m = Math.min(d * 0.7, size * 0.6 * (1 - d / R));
      t.x += dx / d * m; t.y += dy / d * m;
    }
  }
  wall.pin = null; wall.near = { x: tiles[0].x, y: tiles[0].y, r: wall.unit * 4 }; wallRelax(60); wall.settle = 30;
}
/** Oude naam: gebruikt door weggooien met X. */
function wallRemove(ids) {
  if (!wall.on || !wall.tiles.length) return;
  wallDrop(wall.tiles.filter(t => ids.has(t.it.id)));
  wall.items = wall.items.filter(it => !ids.has(it.id));
}
/** Zoomen: alles wordt groter of kleiner rond het midden van het scherm; de indeling blijft. */
function wallZoom() {
  const base = Math.round(state.size * 1.2), r = base / wall.base, el = $('#wall'), vw = el.clientWidth, vh = el.clientHeight;
  if (!wall.tiles.length || !isFinite(r) || r === 1) return;
  if (wall.Wd * r < vw * 1.15 || wall.Hd * r < vh * 1.15) return wallLayout();
  wallRebase();
  const c = { x: wall.ox + vw / 2, y: wall.oy + vh / 2 };
  for (const t of wall.tiles) {
    t.w = Math.round(t.w * r); t.h = Math.round(t.h * r);
    t.x = c.x + (t.x - c.x) * r; t.y = c.y + (t.y - c.y) * r; t.px = c.x + (t.px - c.x) * r; t.py = c.y + (t.py - c.y) * r;
  }
  wall.Wd *= r; wall.Hd *= r; wall.A *= r * r; wall.gap = Math.round(wall.gap * r); wall.unit *= r; wall.base = base;
}
function wallTile(t) {
  const it = t.it;
  const el = h('button', { type: 'button', class: 'wtile', 'data-id': it.id, 'aria-label': it.title || (it.type === 'image' ? 'Afbeelding' : it.type === 'note' ? 'Notitie' : it.url) }, visual(it) ? thumbEl(it) : linkCard(it), h('span', { class: 'heart' + (it.liked ? ' on' : ''), text: '♥' }));
  return el;
}
function wallFrame(now) {
  wall.raf = 0;
  if (!wall.on) return;
  const el = $('#wall'), vw = el.clientWidth, vh = el.clientHeight, Wd = wall.Wd, Hd = wall.Hd;
  // beweging: uitrollen na slepen, en zacht drijven als je niets doet
  if (!wall.drag) { wall.ox += wall.vx; wall.oy += wall.vy; wall.vx *= 0.93; wall.vy *= 0.93; }
  // Zoom (wall.k): het vlak schaalt rond het midden van het scherm. Past het hele vlak in beeld, dan ligt het als een eiland
  // in de ruimte (elk beeld één keer) en veert het terug naar het midden.
  const k = wall.k || 1, cx = vw / 2, cy = vh / 2, L = cx - cx / k, R = cx + cx / k, T = cy - cy / k, B = cy + cy / k;
  const isle = Wd * k < vw * 1.05 || Hd * k < vh * 1.05;
  if (isle && !wall.isle) wall.isle = { x: wall.ox + cx, y: wall.oy + cy };
  if (!isle) wall.isle = null;
  if (wall.isle && !wall.drag) { wall.ox += (wall.isle.x - cx - wall.ox) * 0.08; wall.oy += (wall.isle.y - cy - wall.oy) * 0.08; }
  const idle = performance.now() - wall.quiet > 900 && !wall.drag && !wall.over && !calm.matches && detailId == null && !ql.id && !km.open && !wall.isle;
  wall.speed += ((idle ? tune.drift : 0) - wall.speed) * 0.04;
  wall.ox += wall.speed * 0.4; wall.oy += wall.speed;
  if (wall.settle > 0) { wallRelax(2); if (!--wall.settle) wall.pin = wall.near = null; }
  const ease = calm.matches ? 1 : 0.11, bob = calm.matches ? 0 : tune.bob, used = new Set(), world = $('#wallWorld');
  wallScrollFx(world);
  for (const t of wall.tiles) {
    const dx = wrapD(t.x - t.px, Wd), dy = wrapD(t.y - t.py, Hd);
    t.px += Math.abs(dx) < 0.3 ? dx : dx * ease; t.py += Math.abs(dy) < 0.3 ? dy : dy * ease;
    const bx = t.px - t.w / 2 - wall.ox + Math.sin(now * 0.00031 + t.ph) * bob, by = t.py - t.h / 2 - wall.oy + Math.cos(now * 0.00027 + t.ph * 1.3) * bob;
    const i0 = wall.isle ? Math.round((wall.isle.x - t.px) / Wd) : Math.ceil((L - t.w - 80 - bx) / Wd), j0 = wall.isle ? Math.round((wall.isle.y - t.py) / Hd) : Math.ceil((T - t.h - 120 - by) / Hd);
    for (let i = i0; wall.isle ? i === i0 : bx + i * Wd < R + 80; i++) for (let j = j0; wall.isle ? j === j0 : by + j * Hd < B + 120; j++) {
      const key = t.n + '|' + (i + t.kx) + '|' + (j + t.ky); used.add(key);
      let node = wall.live.get(key);
      if (!node) { node = wallTile(t); wall.live.set(key, node); world.append(node); }
      const dim = !!(wall.match && !wall.match.has(t.it.id)); if (node._dim !== dim) { node.classList.toggle('dim', dim); node._dim = dim; }
      if (node._w !== t.w || node._h !== t.h) { node.style.width = t.w + 'px'; node.style.height = t.h + 'px'; node._w = t.w; node._h = t.h; }
      node.style.transform = 'translate3d(' + (bx + i * Wd).toFixed(1) + 'px,' + (by + j * Hd).toFixed(1) + 'px,0)';
    }
  }
  for (const [key, node] of wall.live) if (!used.has(key)) { node.remove(); wall.live.delete(key); }
  wall.raf = requestAnimationFrame(wallFrame);
}
function wallShow(list) {
  const base = Math.round(state.size * 1.2), was = wall.on; wall.on = true;
  if (!was || !wall.tiles.length || wall.base !== base) { wall.items = list; wall.at = null; wallLayout(); }
  else {
    const now = new Map(list.map(it => [it.id, it])), have = new Set(wall.tiles.map(t => t.it.id));
    const added = list.filter(it => !have.has(it.id)), removed = wall.tiles.filter(t => !now.has(t.it.id));
    const sameOrder = !added.length && !removed.length && wall.items.length === list.length && wall.items.every((it, i) => it.id === list[i].id);
    if (!added.length && !removed.length && !sameOrder) { wall.items = list; wallLayout(true); } // andere volgorde (herontdekken, willekeurig, zoeken als magneet): opnieuw leggen
    else if (added.length + removed.length > Math.max(12, wall.tiles.length * 0.25)) { wall.items = list; wallLayout(true); } // een ander filter
    else {
      for (const t of wall.tiles) if (now.has(t.it.id)) t.it = now.get(t.it.id);
      if (removed.length) wallDrop(removed);
      if (added.length) wallInsert(added, wall.at);
      wall.items = list;
    }
    wall.at = null;
  }
  if (!wall.raf) wall.raf = requestAnimationFrame(wallFrame);
}
function wallStop() { wall.on = false; if (wall.raf) cancelAnimationFrame(wall.raf); wall.raf = 0; }
function initWall() {
  const el = $('#wall');
  const touch = () => { wall.quiet = performance.now(); };
  el.addEventListener('wheel', e => {
    e.preventDefault(); touch();
    if (e.ctrlKey || e.metaKey) { wallZoomAt(Math.exp(-clamp(e.deltaY, -30, 30) * 0.012), { x: e.clientX, y: e.clientY }); return; }
    const k = wall.k || 1; wall.ox += e.deltaX / k; wall.oy += e.deltaY / k;
  }, { passive: false });
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    touch(); wall.vx = wall.vy = 0;
    const tile = e.target.closest('.wtile');
    wall.drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, id: tile ? tile.dataset.id : null, heart: e.target.classList.contains('heart'), alt: e.altKey, lx: 0, ly: 0 };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    touch();
    const d = wall.drag;
    if (!d) { const tile = e.target.closest && e.target.closest('.wtile'); ql.hover = tile ? tile.dataset.id : null; return; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) { d.moved = true; el.classList.add('panning'); }
    const k = wall.k || 1;
    if (d.moved) { wall.ox -= dx / k; wall.oy -= dy / k; d.lx = -dx / k; d.ly = -dy / k; }
  });
  const up = e => {
    const d = wall.drag; if (!d) return; wall.drag = null; el.classList.remove('panning'); touch();
    if (d.moved) { wall.vx = clamp(d.lx, -60, 60); wall.vy = clamp(d.ly, -60, 60); return; }
    if (!d.id || e.type === 'pointercancel') return;
    if (d.heart || d.alt) toggleLike(d.id); else openDetail(d.id);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('pointerenter', () => { wall.over = true; });
  el.addEventListener('pointerleave', () => { wall.over = false; ql.hover = null; });
  addEventListener('resize', debounce(() => { if (wall.on) wallLayout(); }, 150));
}

// ---------- Verzamelbak: met C pak je beelden op, onderin groeit een waaier ----------
function hoverTarget() {
  if (detailId != null) return [detailId];
  if (ql.id) return [ql.id];
  if (ql.hover) return [ql.hover];
  const under = document.querySelector('.wtile:hover, #grid .card:hover'); // voor als de aanwijzing nog niet is bijgewerkt
  if (under && under.dataset.id) return [under.dataset.id];
  return [...state.selected];
}
/** Laat een kopie van het beeld naar de verzamelbak vliegen. */
function flyToBak(id) {
  if (calm.matches) return;
  const src = document.querySelector('.detail-stage img, #ql img') || document.querySelector('.wtile[data-id="' + id + '"]:hover img') || document.querySelector('.card[data-id="' + id + '"] img, .wtile[data-id="' + id + '"] img');
  const dst = $('#bak'); if (!src || !src.src) return;
  const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
  const ghost = h('img', { class: 'ghost', src: src.src, alt: '' });
  Object.assign(ghost.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.append(ghost);
  const tx = (b.left + 56) - (a.left + a.width / 2), ty = (b.top + b.height / 2) - (a.top + a.height / 2), sc = Math.min(1, 64 / Math.max(a.width, a.height));
  ghost.animate([
    { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: 'translate(' + tx * 0.5 + 'px,' + (ty * 0.5 - 60) + 'px) scale(' + (1 + sc) / 2 + ') rotate(-6deg)', opacity: 1, offset: 0.55 },
    { transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + sc + ') rotate(4deg)', opacity: 0.9 }], { duration: 520, easing: 'cubic-bezier(.3,.7,.2,1)' }).onfinish = () => ghost.remove();
}
function collect(ids) {
  ids = ids.filter(id => state.items.some(i => i.id === id && !i.trashed)); if (!ids.length) return;
  const fresh = ids.filter(id => !state.bak.includes(id));
  if (!fresh.length) { state.bak = state.bak.filter(id => !ids.includes(id)); toast(ids.length === 1 ? 'Uit je verzameling gehaald' : ids.length + ' uit je verzameling gehaald'); }
  else {
    $('#bak').hidden = false; sfx('collect');
    for (const id of fresh) flyToBak(id);
    state.bak.push(...fresh);
  }
  saveMeta(); setTimeout(renderBak, fresh.length && !calm.matches ? 380 : 0);
}
let bakScroll = 0;
function renderBak() {
  const el = $('#bak');
  state.bak = state.bak.filter(id => state.items.some(i => i.id === id && !i.trashed));
  el.hidden = !state.bak.length || state.view.kind === 'trash';
  if (el.hidden) { el.replaceChildren(); return; }
  const its = state.bak.map(id => state.items.find(i => i.id === id)), n = its.length, show = its.slice(-60), m = Math.min(7, show.length);
  // Dicht: de laatste zeven als een waaier. Open (erover bewegen): alle kaarten op een rij, door te scrollen,
  // en de kaart onder de muis popt op zoals in het Dock. Klikken toont het beeld groot; weghalen doe je in de collectie.
  const zicht = Math.min(show.length, 8), stap = 44, fan = h('div', { class: 'bak-fan' }), track = h('div', { class: 'bak-track' });
  fan.style.setProperty('--n', show.length); fan.style.setProperty('--m', m); fan.style.setProperty('--zicht', zicht);
  show.forEach((it, i) => {
    const j = i - (show.length - m);
    const t = h('button', { type: 'button', class: 'bak-card' + (j < 0 ? ' oud' : ''), title: 'Klik om groter te zien', 'aria-label': (it.title || 'Beeld') + ' groter bekijken', onclick: () => quickLook(it.id) }, visual(it) || it.type === 'color' ? thumbEl(it) : h('span', { class: 'bak-text', text: it.type === 'note' ? 'Aa' : '↗' }));
    t.style.setProperty('--i', i); t.style.setProperty('--j', Math.max(0, j)); t.style.setProperty('--d', Math.abs(i - (show.length - 1) / 2)); t.style.setProperty('--r', ((i % 3) - 1) * 1.6 + 'deg');
    track.append(t);
  });
  fan.append(track);
  const max = Math.max(0, (show.length - zicht) * stap);
  bakScroll = Math.min(bakScroll, max); if (!el.matches(':hover')) bakScroll = max; // standaard bij de nieuwste
  const lift = x => { for (const c of track.children) { const r = c.getBoundingClientRect(), d = Math.abs(x - (r.left + r.width / 2)); c.style.setProperty('--lift', Math.max(0, 1 - d / 110).toFixed(3)); } };
  const zet = () => track.style.setProperty('--s', bakScroll + 'px');
  fan.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); bakScroll = clamp(bakScroll + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY), 0, max); zet(); lift(e.clientX); }, { passive: false });
  fan.addEventListener('pointermove', e => lift(e.clientX));
  fan.addEventListener('pointerleave', () => { for (const c of track.children) c.style.setProperty('--lift', 0); });
  zet();
  const done = msg => { state.bak = []; saveMeta(); if (msg) toast(msg); };
  const ids = () => state.bak.slice();
  const act = (label, run, primary) => h('button', { type: 'button', class: 'bak-btn' + (primary ? ' primary' : ''), onclick: run }, label);
  el.replaceChildren(fan, h('span', { class: 'bak-count', text: n }),
    h('div', { class: 'bak-actions' },
      h('strong', { text: n + (n === 1 ? ' beeld verzameld' : ' beelden verzameld') }),
      h('div', { class: 'bak-row' },
        act('Nieuwe collectie', async () => { const c = await newCol(); if (!c) return; const list = ids(); await addToCol(c, list); done(); setView({ kind: 'col', id: c.id }); }, true),
        libCols().length ? act('Aan collectie…', e => openMenu(e.currentTarget, libCols().map(c => ({ label: c.name, run: async () => { const list = ids(); await addToCol(c, list); done((list.length === 1 ? 'Beeld' : list.length + ' beelden') + ' in "' + c.name + '" gezet'); renderAll(); } })))) : null,
        act('Naar canvas', async () => { const c = await newCol(); if (!c) return; const list = ids(); await addToCol(c, list); c.view = 'canvas'; await DB.put('cols', c); done(); setView({ kind: 'space', id: c.id }); }),
        act('Leegmaken', () => { done(); renderBak(); }))));
}
function toggleFullscreen() {
  const app = window.collectorApp;
  if (app && app.toggleFullscreen) return app.toggleFullscreen();
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
}

// ---------- Slepen binnen Collector ----------
const DND = 'application/x-collector';
function initDragDrop() {
  document.addEventListener('dragstart', e => {
    const el = e.target.closest && e.target.closest('.card[draggable], #trayGrid button[draggable]');
    if (!el) return;
    const id = el.dataset.id, ids = state.selected.has(id) ? [...state.selected] : [id];
    e.dataTransfer.setData(DND, JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copy';
    document.body.classList.add('dragging');
  });
  document.addEventListener('dragend', () => { document.body.classList.remove('dragging'); document.querySelectorAll('.drop-on').forEach(x => x.classList.remove('drop-on')); });
  const isOurs = e => e.dataTransfer && [...e.dataTransfer.types].includes(DND);
  const target = e => e.target.closest && e.target.closest('[data-drop], #viewport');
  document.addEventListener('dragover', e => {
    if (!isOurs(e)) return;
    const t = target(e);
    document.querySelectorAll('.drop-on').forEach(x => x !== t && x.classList.remove('drop-on'));
    if (!t) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; t.classList.add('drop-on');
  });
  document.addEventListener('drop', async e => {
    if (!isOurs(e)) return;
    const t = target(e); if (!t) return;
    e.preventDefault();
    let ids = []; try { ids = JSON.parse(e.dataTransfer.getData(DND)); } catch { return; }
    ids = ids.filter(id => state.items.some(i => i.id === id));
    if (!ids.length) return;
    const n = ids.length === 1 ? 'Item' : ids.length + ' items';
    if (t.id === 'viewport' && sp.space) { // uit de lade op het canvas, op de plek van de muis
      const at = toWorld(e.clientX, e.clientY);
      await addToCol(sp.space, ids);
      placeItems(sp.space, ids, { x: Math.round(at.x - 140), y: Math.round(at.y - 100) });
      await DB.put('cols', sp.space); renderAll(); return;
    }
    const [kind, id] = (t.dataset.drop || '').split(':');
    if (kind === 'col') {
      const c = state.cols.find(x => x.id === id); if (!c) return;
      await addToCol(c, ids);
      toast(n + ' in "' + c.name + '" gezet');
    }
    state.selected.clear(); renderAll();
  });
}

// ---------- Deining: het raster beweegt zacht mee met scrollen ----------
const wave = { cards: [], vel: 0, last: 0, phase: 0, raf: 0, still: matchMedia('(prefers-reduced-motion: reduce)') };
function measureWave() {
  wave.cards = [...document.querySelectorAll('#grid .card')].map(el => ({ el, x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop, h: el.offsetHeight }));
}
function waveTick() {
  const wrap = $('#gridWrap'), top = wrap.scrollTop, H = wrap.clientHeight;
  wave.vel *= 0.9; wave.phase += wave.vel * 0.004;
  const amp = clamp(wave.vel, -1, 1) * 9, live = Math.abs(wave.vel) > 0.02;
  for (const c of wave.cards) {
    if (c.y + c.h < top - 200 || c.y > top + H + 200) continue;
    c.el.style.transform = live ? 'translateY(' + (amp * Math.sin(c.x / 210 + c.y / 520 + wave.phase)).toFixed(2) + 'px)' : '';
  }
  wave.raf = live ? requestAnimationFrame(waveTick) : 0;
}
function initWave() {
  const wrap = $('#gridWrap');
  // Timeline: het kopje dat bovenaan plakt krijgt een dunne lijn eronder
  // en het volgende kopje duwt het vorige omhoog weg zodra het de bovenrand bereikt
  const stuck = () => {
    const top = wrap.getBoundingClientRect().top, gs = [...wrap.querySelectorAll('.grp')];
    gs.forEach(g => { g.style.translate = ''; });
    gs.forEach((g, i) => {
      const r = g.getBoundingClientRect(), vast = wrap.scrollTop > 0 && Math.abs(r.top - top) < 1.5; g.classList.toggle('vast', vast);
      const next = gs[i + 1]; if (!vast || !next) return;
      const over = r.bottom - next.getBoundingClientRect().top; if (over > 0) g.style.translate = '0 ' + (-over).toFixed(1) + 'px';
    });
  };
  wrap.addEventListener('scroll', stuck, { passive: true });
  wrap.addEventListener('scroll', () => {
    const d = wrap.scrollTop - wave.last; wave.last = wrap.scrollTop;
    if (wave.still.matches) return;
    wave.vel = clamp(wave.vel + d * 0.02, -1.6, 1.6);
    if (!wave.raf) wave.raf = requestAnimationFrame(waveTick);
  }, { passive: true });
  addEventListener('resize', debounce(measureWave, 150));
  // Zoomen: Ctrl/⌘ + scrollen, of de toetsen + en −
  wrap.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const el = document.elementFromPoint(e.clientX, e.clientY), card = el && el.closest('.card');
    const r0 = card && card.getBoundingClientRect(), rel = r0 ? (e.clientY - r0.top) / r0.height : 0;
    setSize(state.size * Math.exp(-clamp(e.deltaY, -30, 30) * 0.012));
    if (card) { const r1 = card.getBoundingClientRect(); wrap.scrollTop += r1.top + rel * r1.height - e.clientY; wave.last = wrap.scrollTop; }
  }, { passive: false });
}
function setSize(v) {
  state.size = Math.round(clamp(v, 90, 420));
  $('#size').value = state.size; $('#grid').style.setProperty('--col', state.size + 'px');
  saveMetaSoon(); measureWaveSoon();
  if (wall.on) wallZoom();
}
const saveMetaSoon = debounce(() => saveMeta(), 400), measureWaveSoon = debounce(() => measureWave(), 120);

// ---------- Bestanden die je zelf in de map zet ----------
let adopting = false;
async function adoptNew() {
  if (!DB.http || adopting) return;
  adopting = true;
  try {
    const list = await (await DB.call('GET', 'unindexed')).json();
    const out = [];
    for (const f of list) {
      try {
        const blob = await (await fetch('api/raw/' + encodeURIComponent(f.name))).blob();
        out.push(await addImage(blob, { adopt: f.name, name: f.name, source: f.source, note: f.note, title: f.title || f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') }));
      } catch (e) { console.warn('Overslaan', f.name, e); }
    }
    if (out.length) { toast(out.length === 1 ? '1 nieuw beeld uit je map' : out.length + ' nieuwe beelden uit je map'); renderAll(); aiIndex(); }
  } catch (e) { console.warn(e); }
  finally { adopting = false; }
}
/** De inbox: een map waar de iPhone (of jij, via "Bewaar in Bestanden") beelden en links in zet. Collector haalt hem leeg. */
let pulling = false, inboxSkipped = '';
async function pullInbox() {
  if (!DB.http || pulling) return;
  pulling = true;
  try {
    const r = await (await DB.call('POST', 'inbox')).json();
    if (!r.dir) return;
    const added = [];
    for (const l of r.links || []) {
      try { const it = await addUrl(l.url, { title: l.title }); if (it && l.note && !it.note) { it.note = l.note; await DB.put('items', it); } if (it) added.push(it); }
      catch (e) { logError('Link uit de inbox niet toegevoegd: ' + l.url + ' (' + e.message + ')'); }
    }
    if (r.beelden) await adoptNew();
    if (added.length) { toast(added.length === 1 ? '1 link van je iPhone' : added.length + ' links van je iPhone'); renderAll(); }
    const skip = (r.overgeslagen || []).join(', ');
    if (skip && skip !== inboxSkipped) toast('In je inbox staat iets dat geen beeld of link is: ' + (r.overgeslagen.length > 2 ? r.overgeslagen.slice(0, 2).join(', ') + ' en nog ' + (r.overgeslagen.length - 2) : skip) + '. Dat blijft daar staan.');
    inboxSkipped = skip;
  } catch (e) { /* motor even weg */ }
  finally { pulling = false; }
}
const DEMO = document.documentElement.dataset.demo !== undefined; // de demo op de website: voorbeeldbeelden, geen AI-model
const SHOP = 'https://patrickloonstra.nl'; // 'Stuur een idee' in Instellingen. Geen prijs in de app: dit is eerst een gratis versie.
const EXT_URL = 'https://github.com/patrickloonstra/collector/releases/latest/download/Collector-extensie.zip';
let updState = null, settingsDraw = null;
function updText(st) {
  if (!st) return '';
  if (st.status === 'checking') return 'Zoeken naar updates…';
  if (st.status === 'none') return 'Je hebt de nieuwste versie.';
  if (st.status === 'available') return 'Versie ' + st.version + ' is beschikbaar.' + (st.blocked ? ' ' + st.blocked : '');
  if (st.status === 'downloading') return 'Versie ' + st.version + ' downloaden… ' + st.progress + '%';
  if (st.status === 'ready') return 'Versie ' + st.version + ' staat klaar en wordt geïnstalleerd als je Collector afsluit.';
  if (st.status === 'error') return st.message;
  return '';
}
function initUpdates() {
  renderNotes(); // ook zonder updater: het kaartje met wat er nieuw is
  const upd = window.collectorApp && window.collectorApp.update; if (!upd) return;
  let told = false;
  upd.onState(st => {
    updState = st;
    if (settingsDraw && document.querySelector('.settings')) settingsDraw(st);
    renderNotes();
    if (st.status === 'ready') { if (!told) { told = true; toast('Collector ' + st.version + ' staat klaar. Herstart om bij te werken.', 6000); } }
  });
  upd.get().then(st => { updState = st; renderNotes(); });
  loadNews(); addEventListener('focus', debounce(loadNews, 1500));
}
function openSettings() {
  const app = window.collectorApp, info = DB.info || {};
  const row = (label, ...kids) => h('div', { class: 'set-row' }, h('div', { class: 'set-label', text: label }), h('div', { class: 'set-body' }, kids));
  const btn = (label, run) => h('button', { type: 'button', class: 'btn small', onclick: run }, label);
  const body = h('div', { class: 'settings' });
  const samples = libItems().filter(i => (i.tags || []).includes('voorbeeld'));
  if (DB.http) body.append(row('Bibliotheekmap',
    h('div', { class: 'set-path', text: info.library }),
    h('p', { class: 'set-help', text: 'Hier staan je beelden als gewone bestanden, in de map Beelden. Kies een andere map om je bibliotheek ergens anders te bewaren, bijvoorbeeld op een netwerkschijf. Een andere map kiezen verplaatst niets: je begint daar een eigen bibliotheek, of opent de bibliotheek die er al staat.' }),
    h('p', { class: 'set-help', text: nItems(libItems().length) + ' · ' + fmtSize(libItems().reduce((t, i) => t + (i.size || 0), 0)) + ' in deze bibliotheek' + (trashItems().length ? ', ' + nItems(trashItems().length) + ' in de prullenbak' : '') + '.' }),
    h('div', { class: 'set-actions' },
      app && btn('Toon in Finder', () => app.showLibrary()),
      trashItems().length ? btn('Prullenbak legen', () => { close(); emptyTrash(); }) : null,
      samples.length ? btn('Voorbeeldbeelden weggooien (' + samples.length + ')', async () => { for (const it of samples) { it.trashed = Date.now(); await DB.put('items', it); } close(); toast(nItems(samples.length) + ' naar de prullenbak'); renderAll(); }) : null),
    app && h('div', { class: 'set-actions' },
      btn('Kies andere map…', async () => { if (await app.chooseLibrary()) location.reload(); }),
      info.defaultLibrary && info.library !== info.defaultLibrary && btn('Terug naar standaardmap', async () => { if (await app.resetLibrary()) location.reload(); }))));
  if (DB.http) {
    const box = h('div'), show = async () => {
      const r = await (await DB.call('GET', 'inbox')).json();
      const set = async body => { try { await DB.call('PUT', 'inbox', JSON.stringify(body), { 'Content-Type': 'application/json' }); show(); pullInbox(); } catch (e) { toast(e.message); } };
      const typed = h('input', { type: 'text', placeholder: '/Users/jij/Map', class: 'set-input' });
      box.replaceChildren(
        r.dir ? h('div', { class: 'set-path', text: r.dir }) : null,
        h('p', { class: 'set-help', text: r.dir
          ? 'Beelden en links die in deze map komen, haalt Collector eruit en zet ze in je bibliotheek. De map blijft daarna leeg. Op je iPhone: deel een foto of link, kies Bewaar in Bestanden en kies deze map.'
          : 'Kies een map waar je iPhone beelden en links in zet, bijvoorbeeld in iCloud Drive. Collector haalt ze eruit en zet ze in je bibliotheek. Je bepaalt zelf waar die map staat; er gaat niets via een server van ons.' }),
        h('div', { class: 'set-actions' },
          r.icloud && r.dir !== r.icloud ? btn('Gebruik iCloud Drive', () => set({ icloud: true })) : null,
          app && app.chooseFolder ? btn(r.dir ? 'Andere map…' : 'Kies map…', async () => { const d = await app.chooseFolder('Kies de inbox-map'); if (d) set({ dir: d }); }) : null,
          r.dir ? btn('Uitzetten', () => set({ dir: null })) : null),
        app && app.chooseFolder ? null : h('div', { class: 'set-actions' }, typed, btn('Gebruik deze map', () => typed.value.trim() && set({ dir: typed.value.trim() }))));
    };
    body.append(row('Inbox van je iPhone', box)); show();
  }
  const n = libItems().filter(i => AI.embs.has(i.id)).length;
  if (!DEMO) body.append(row('Zoeken op beeldinhoud',
    h('p', { class: 'set-help', text: AI.on ? 'Staat aan. ' + n + (n === 1 ? ' beeld' : ' beelden') + ' doorzoekbaar op wat erop te zien is.' : 'Staat uit. Zet je het aan, dan haalt Collector eenmalig een beeldmodel op (ongeveer 155 MB). Het draait op je eigen computer; je beelden worden nergens heen gestuurd.' }),
    h('div', { class: 'set-actions' }, btn(AI.on ? 'Uitzetten' : 'Aanzetten', () => { close(); AI.on ? aiDisable() : aiAsk(); }))));
  body.append(row('Back-up',
    h('p', { class: 'set-help', text: DB.http ? 'Je bibliotheekmap is zelf je back-up: kopieer de hele map. Daarnaast kun je alles in één bestand bewaren.' : 'Bewaar alles in één bestand, of zet zo\'n bestand terug.' }),
    h('div', { class: 'set-actions' }, btn('Back-up maken', () => { close(); exportAll(); }), btn('Terugzetten…', () => { close(); $('#fileImport').click(); }))));
  if (DB.http) {
    const upd = app && app.update, status = h('p', { class: 'set-help' }), acts = h('div', { class: 'set-actions' });
    const auto = h('input', { type: 'checkbox', id: 'setAuto', onchange: async e => draw(await upd.setAuto(e.target.checked)) });
    const draw = st => {
      updState = st; auto.checked = st.auto;
      status.textContent = updText(st) || 'Collector kijkt bij elke start of er een nieuwere versie is.';
      acts.replaceChildren(
        st.status === 'ready' ? btn('Herstart en werk bij', () => upd.restart()) : st.status === 'available' && !st.blocked ? btn('Downloaden en installeren', async () => draw(await upd.download())) : btn('Zoek naar updates', async () => { status.textContent = 'Zoeken…'; draw(await upd.check()); }),
        btn('Toon logboek', () => app.showLog()));
    };
    body.append(row('Versie',
      h('div', { text: (info.test === 'Nightly' ? 'Collector Nightly ' : 'Collector ') + (info.version || '') + (info.build ? ' (build ' + info.build + ')' : '') }),
      info.signed && h('p', { class: 'set-help', text: info.signed === 'notarized' ? 'Ondertekend en door Apple gecontroleerd.' : 'Niet door Apple gecontroleerd. Je hebt hem zelf goedgekeurd.' }),
      upd && status, upd && h('label', { class: 'set-check' }, auto, ' Updates automatisch downloaden en installeren'), upd ? acts : null));
    if (upd) { settingsDraw = draw; upd.get().then(draw); }
  }
  if (DB.http) {
    const cand = optCandidates(), msg = h('p', { class: 'set-help' });
    const say = () => { const c = optCandidates(); msg.textContent = c.length ? nItems(c.length) + ' kunnen kleiner (samen ' + fmtSize(c.reduce((t, i) => t + (i.size || 0), 0)) + ').' : 'Er valt nu niets te optimaliseren.'; go.hidden = !c.length; };
    const go = btn('Beelden optimaliseren', async () => {
      go.disabled = true;
      const r = await optimizeAll(t => { msg.textContent = t; });
      go.disabled = false; say();
      msg.textContent = r.changed ? r.changed + (r.changed === 1 ? ' beeld' : ' beelden') + ' kleiner gemaakt, ' + fmtSize(r.saved) + ' bespaard. De originelen staan in de map Prullenbak van je bibliotheek; gooi ze daar weg om de ruimte echt vrij te maken.' : 'Geen beeld werd hier merkbaar kleiner van.';
    });
    body.append(row('Ruimte besparen',
      h('p', { class: 'set-help', style: { margin: 0 }, text: 'Slaat grote JPG- en PNG-beelden opnieuw op als WebP, vrijwel zonder zichtbaar verschil. Beelden breder dan ' + OPT_MAX_SIDE + ' pixels worden verkleind. Het origineel wordt nooit gewist: het verhuist naar de map Prullenbak.' }),
      msg, h('div', { class: 'set-actions' }, go)));
    say();
  }
  { const box = h('input', { type: 'checkbox', id: 'setSound', checked: state.sound !== false, onchange: e => { state.sound = e.target.checked; saveMeta(); if (state.sound) sfx('like'); } });
    body.append(row('Geluid', h('p', { class: 'set-help', style: { margin: 0 }, text: 'Zachte geluidjes bij toevoegen, weggooien, verzamelen en een hartje.' }), h('label', { class: 'set-check' }, box, ' Geluid aan'))); }
  if (app && app.telling) {
    const box = h('input', { type: 'checkbox', id: 'setTelling' }), code = h('p', { class: 'set-help' });
    const show = st => { box.checked = st.aan; code.textContent = st.id ? 'Anonieme code van deze installatie: ' + st.id.slice(0, 8) + '. Noem die als je wilt dat de gegevens gewist worden.' : ''; };
    box.onchange = async () => show(await app.telling.set(box.checked));
    app.telling.get().then(show);
    body.append(row('Anoniem meetellen',
      h('p', { class: 'set-help', style: { margin: 0 }, text: 'Collector laat weten dat hij draait: welke versie, op welke macOS, en hoe lang hij open is. Zo weten we hoeveel mensen de nieuwste versie hebben. Nooit je beelden, namen, mappen, zoektermen of wat je in de app doet.' }),
      h('label', { class: 'set-check' }, box, ' Tel mij anoniem mee'), code));
  }
  const all = allNotes();
  if (window.collectorApp) body.append(row('Nieuws',
    all.length ? h('ul', { class: 'newslist' }, all.map(n => h('li', null, h('strong', { text: n.title }), h('p', { text: n.text }), n.link && h('a', { class: 'btn-text', href: n.link, target: '_blank', rel: 'noopener' }, n.label)))) : h('p', { class: 'set-help', style: { margin: 0 }, text: 'Geen nieuws op dit moment.' }),
    h('div', { class: 'set-actions' }, h('a', { class: 'btn small', href: CHANGES, target: '_blank', rel: 'noopener', style: { display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginLeft: 0 } }, 'Alle wijzigingen bekijken'))));
  if (DB.http && info.mcp && assistantShown) {
    const on = h('input', { type: 'checkbox', id: 'setMcpOn' }), may = h('input', { type: 'checkbox', id: 'setMcpWrite' }), more = h('div', { class: 'set-actions' });
    const put = async () => { await DB.put('meta', { on: on.checked, write: on.checked && may.checked }, 'mcp'); show(); };
    const show = () => { may.disabled = !on.checked; if (!on.checked) may.checked = false; more.hidden = !on.checked; };
    on.onchange = put; may.onchange = put;
    DB.get('meta', 'mcp').then(v => { on.checked = !!(v && v.on); may.checked = !!(v && v.on && v.write); show(); });
    more.append(btn('Zo sluit je hem aan', () => { close(); openAssistantHelp(); }));
    body.append(row('AI-assistent',
      h('p', { class: 'set-help', style: { margin: 0 }, text: 'Collector stuurt je beelden zelf nergens heen. Gebruik je Claude of Cursor, dan kun je die wel in je bibliotheek laten kijken. Dat loopt via deze Mac, en alleen terwijl Collector open staat.' }),
      h('label', { class: 'set-check' }, on, ' Mijn assistent mag in deze bibliotheek kijken'),
      h('label', { class: 'set-check' }, may, ' Hij mag ook ordenen: tags, titels en collecties. Weggooien kan hij nooit.'),
      more));
    show();
  }
  body.append(row('Browserextensie',
    h('p', { class: 'set-help', style: { margin: 0 }, text: 'Bewaar een beeld vanaf elke website zonder de pagina te verlaten: rechtsklik op het beeld, of houd ⌥ ingedrukt en klik. Voor Zen, Firefox, Chrome, Arc, Brave en Edge.' }),
    h('div', { class: 'set-actions' }, h('a', { class: 'btn small', href: EXT_URL, target: '_blank', rel: 'noopener', style: { display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginLeft: 0 } }, 'Extensie downloaden'), btn('Zo installeer je hem', () => { close(); openCaptureHelp(); }))));
  body.append(row('Over Collector',
    h('div', { class: 'about' }, h('img', { src: DB.info && DB.info.test === 'Nightly' ? 'assets/icon-nightly.svg' : 'assets/icon.svg', alt: '' }),
      h('div', null, h('div', null, 'Gemaakt door ', h('a', { href: 'https://patrickloonstra.nl', target: '_blank', rel: 'noopener' }, 'Patrick Loonstra')),
        h('div', { class: 'set-help', style: { margin: '2px 0 0' }, text: 'Mis je iets, of heb je een idee? Laat het horen.' }))),
    h('div', { class: 'set-actions' }, h('a', { class: 'btn small', href: SHOP, target: '_blank', rel: 'noopener', style: { display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginLeft: 0 } }, 'Stuur een idee'),
      h('a', { class: 'btn small', href: 'https://dev.patrickloonstra.nl/collector/', target: '_blank', rel: 'noopener', style: { display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginLeft: 0 } }, 'Website'))));
  const close = openPanel('Instellingen', '', body);
}
function initLibraryInfo() {
  $('#btnSettings').onclick = openSettings;
  addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); openSettings(); } });
  if (!DB.http) return;
  const app = window.collectorApp, where = $('#where');
  const parts = DB.info.library.split(/[\\/]/).filter(Boolean);
  where.replaceChildren(h('span', { class: 'libpath', title: DB.info.library, text: (parts.length > 2 ? '…/' : '') + parts.slice(-2).join('/') }));
  if (app && app.onOpenSettings) app.onOpenSettings(openSettings);
  initUpdates();
  if (DB.info.version) $('#appver').textContent = (DB.info.test === 'Nightly' ? 'Collector Nightly ' : 'Collector ') + DB.info.version + (DB.info.build ? ' (build ' + DB.info.build + ')' : '');
  const checkOutside = async () => {
    try { const info = await (await DB.call('GET', 'info')).json(); if (info.rev !== DB.info.rev) return location.reload(); } catch (e) { /* motor even weg */ }
    adoptNew(); pullInbox();
  };
  setInterval(() => { if (!document.hidden) pullInbox(); }, 15000);
  pullInbox();
  try { new EventSource('api/events').onmessage = () => checkOutside(); } catch (e) { /* zonder live meldingen */ }
  addEventListener('focus', debounce(async () => {
    try { const info = await (await DB.call('GET', 'info')).json(); if (info.rev !== DB.info.rev) return location.reload(); } catch (e) { /* motor even weg */ }
    adoptNew(); pullInbox();
  }, 400));
}

// ---------- Alles tekenen ----------
/** De keuzelijst "soort beeld" onderin: typografie, fotografie, poster… Het lokale beeldmodel bepaalt de soort per beeld. */
function renderSoort() {
  const sel = $('#soort'); if (!sel) return;
  const kinds = AI_LABELS.map(l => l[1]), count = new Map();
  for (const it of libItems()) for (const t of allTags(it)) if (kinds.includes(t)) count.set(t, (count.get(t) || 0) + 1);
  if (state.soort && !count.has(state.soort)) state.soort = '';
  const opt = (value, label) => h('option', { value, text: label });
  sel.replaceChildren(opt('', 'Alle soorten'), ...kinds.filter(k => count.has(k)).sort((a, b) => count.get(b) - count.get(a)).map(k => opt(k, k[0].toUpperCase() + k.slice(1) + ' (' + count.get(k) + ')')),
    ...(!AI.on && !DEMO ? [opt('__aan', count.size ? 'Soorten bijwerken…' : 'Soorten herkennen…')] : []));
  sel.value = state.soort || '';
  sel.onchange = () => { if (sel.value === '__aan') { sel.value = state.soort || ''; return aiAsk(); } state.soort = sel.value; renderGrid(); };
}
function renderAll() {
  const inSpace = state.view.kind === 'space';
  $('#viewLibrary').hidden = inSpace; $('#viewSpace').hidden = !inSpace;
  renderSide();
  if (inSpace) renderSpace(); else { sp.space = null; renderGrid(); }
  $('#sort').value = state.sort;
  renderSoort();
  renderAi();
}

// ---------- Gebeurtenissen ----------
function initEvents() {
  $('#btnAdd').onclick = e => openMenu(e.currentTarget, [
    { label: 'Bestanden kiezen', run: () => $('#file').click() },
    { label: 'Link of beeld-URL plakken', run: async () => {
      const u = await dialog({ title: 'Link toevoegen', text: 'Een beeld-URL wordt opgehaald als de site dat toestaat. Anders bewaren we de link.', value: '', placeholder: 'https://', ok: 'Toevoegen' });
      if (!u) return;
      if (!isUrl(u)) return toast('Dat is geen geldige link');
      try { afterAdd([await addUrl(u)]); } catch (e) { toast(e.message); }
    } },
    navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && { label: 'Schermafbeelding maken', run: screenshot },
    { label: 'Bewaren vanuit je browser', run: openCaptureHelp },
    { label: 'Map kiezen', run: () => $('#folder').click() },
    { label: 'Voorbeelden uit musea', run: addMuseumSamples },
  ].filter(Boolean));
  $('#btnRedo').onclick = rediscover;
  $('#btnLook').onclick = e => openLook(e.currentTarget);
  $('#grid').addEventListener('mouseover', e => { const c = e.target.closest('.card'); ql.hover = c ? c.dataset.id : null; });
  $('#grid').addEventListener('mouseleave', () => { ql.hover = null; });
  $('#sort').onchange = e => { state.sort = e.target.value; saveMeta(); renderGrid(); };
  for (const b of document.querySelectorAll('#mode button')) b.onclick = () => {
    const m = b.dataset.mode;
    if (m === 'collections') return setView({ kind: 'collections' });
    state.display = m === 'wall' ? 'wall' : 'grid';
    setView(['collections', 'trash'].includes(state.view.kind) ? { kind: 'all' } : state.view);
  };
  $('#file').onchange = async e => { const out = await addFiles(e.target.files); e.target.value = ''; landInSpace(out); afterAdd(out); };
  $('#folder').onchange = async e => { const fs = [...e.target.files].filter(f => !/(^|\/)\./.test(f.webkitRelativePath || f.name)); const name = ((fs[0] && fs[0].webkitRelativePath) || '').split('/')[0]; e.target.value = ''; const out = await addFolder(fs, name); landInSpace(out); afterAdd(out, null, true); };
  $('#q').oninput = debounce(e => { state.q = e.target.value.trim(); AI.qEmb = null; renderGrid(); aiQuery(); }, 120);
  $('#size').oninput = e => setSize(+e.target.value);
  $('#btnExport').onclick = exportAll;
  $('#btnImport').onclick = () => $('#fileImport').click();
  $('#fileImport').onchange = e => { if (e.target.files[0]) importAll(e.target.files[0]); e.target.value = ''; };
  for (const id of ['#btnMenu', '#btnMenu2']) $(id).onclick = () => $('#side').classList.add('open');
  $('#sideScrim').onclick = () => $('#side').classList.remove('open');

  $('#grid').addEventListener('click', e => {
    const card = e.target.closest('.card'); if (!card) return;
    const id = card.dataset.id;
    if (e.target.classList.contains('heart') || (e.altKey && state.view.kind !== 'trash')) { toggleLike(id); return; }
    if (e.target.classList.contains('check') || e.metaKey || e.ctrlKey || e.shiftKey || state.selected.size || state.view.kind === 'trash') {
      if (e.shiftKey && state.selected.size) { // bereik selecteren
        const ids = lastVisible.map(i => i.id), last = [...state.selected].pop();
        const [a, b] = [ids.indexOf(last), ids.indexOf(id)].sort((x, y) => x - y);
        for (let i = a; i <= b; i++) state.selected.add(ids[i]);
      } else state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
      renderGrid();
    } else openDetail(id);
  });

  // Slepen en plakken
  let depth = 0;
  const hasPayload = e => e.dataTransfer && [...e.dataTransfer.types].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/html');
  addEventListener('dragenter', e => { if (!hasPayload(e)) return; e.preventDefault(); depth++; $('#drop').hidden = false; });
  addEventListener('dragover', e => { if (hasPayload(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('dragleave', e => { if (!hasPayload(e)) return; depth = Math.max(0, depth - 1); if (!depth) $('#drop').hidden = true; });
  addEventListener('drop', async e => {
    if (!hasPayload(e)) return;
    e.preventDefault(); depth = 0; $('#drop').hidden = true;
    const at = sp.space ? toWorld(e.clientX, e.clientY) : null, spot = { x: e.clientX, y: e.clientY };
    const out = await ingest(e.dataTransfer);
    landInSpace(out, at); afterAdd(out, spot, out.quiet);
  });
  addEventListener('paste', async e => {
    const t = e.target, typing = t.closest && t.closest('input, textarea, [contenteditable="true"]');
    const cd = e.clipboardData; if (!cd) return;
    if (typing && !(cd.files && cd.files.length)) return;
    const plain = (cd.getData('text/plain') || '').trim();
    const hexes = !typing && !(cd.files && cd.files.length) && hexList(plain);
    if (hexes) { e.preventDefault(); const out = [await addColor(hexes)]; landInSpace(out); afterAdd(out); return; }
    if (!(cd.files && cd.files.length) && !isUrl(plain) && !/<img/i.test(cd.getData('text/html') || '')) {
      if (!typing && plain && !sp.space) { e.preventDefault(); afterAdd([await addNote(plain)]); }
      return;
    }
    e.preventDefault();
    const out = await ingest(cd);
    landInSpace(out); afterAdd(out);
  });

  addEventListener('keydown', e => {
    const typing = e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]), textarea, select, [contenteditable="true"]'); // schuifjes en vinkjes typen niets
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return km.open ? closeKm() : openKm(); }
    if (e.key === 'Escape') {
      if (km.open) return closeKm();
      if (ql.id) return closeQuickLook();
      if (!$('#menu').hidden) return closeMenu();
      if (typing && e.target.isContentEditable) return e.target.blur();
      if (redo.cur) return closeRedo();
      if (detailId != null) return closeDetail();
      if (state.selected.size) { state.selected.clear(); renderGrid(); }
      if (sp.space) selectNodes([]);
      return;
    }
    // ⌘1, ⌘2, ⌘3: Canvas, Timeline, Collections (ook vanuit het zoekveld; die toetsen typen nooit iets)
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && ['1', '2', '3'].includes(e.key) && !$('#dlg').open && !km.open) {
      e.preventDefault(); if (typing) e.target.blur();
      if (detailId != null) closeDetail(); if (ql.id) closeQuickLook();
      const b = document.querySelector('#mode button[data-mode="' + ['wall', 'library', 'collections'][+e.key - 1] + '"]');
      if (b) b.click();
      if (!state.modeKeys) { state.modeKeys = true; saveMeta(); modeKeyHints(); }
      return;
    }
    if (typing || $('#dlg').open || km.open) return;
    // ⌘Z: het laatste dat je weggooide komt terug (in tekstvelden blijft ⌘Z gewoon tekst terugzetten)
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); return undoTrash(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && !sp.space && detailId == null && !['collections', 'trash'].includes(state.view.kind)) {
      e.preventDefault(); state.display = 'grid'; for (const it of visibleItems()) state.selected.add(it.id); return renderAll();
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); return toggleFullscreen(); }
      if (!sp.space && (k === 'l' || k === 'c')) {
        const ids = hoverTarget();
        if (ids.length) { e.preventDefault(); if (k === 'l') ids.forEach(toggleLike); else collect(ids); return; }
      }
      if (!sp.space && k === 'x') { const ids = hoverTarget(); if (ids.length) { e.preventDefault(); return trashIds(ids); } }
    }
    if (ql.id) {
      const i = lastVisible.findIndex(x => x.id === ql.id);
      if (e.key === ' ') { e.preventDefault(); closeQuickLook(); }
      else if ((e.key === '+' || e.key === '=') && ql.zoomBy) { e.preventDefault(); ql.zoomBy(1.4); }
      else if ((e.key === '-' || e.key === '_') && ql.zoomBy) { e.preventDefault(); ql.zoomBy(1 / 1.4); }
      else if (e.key === '0' && ql.zoomReset) ql.zoomReset();
      else if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && ql.rotate) { e.preventDefault(); ql.rotate(); }
      else if (e.key === 'ArrowRight' && lastVisible[i + 1]) quickLook(lastVisible[i + 1].id);
      else if (e.key === 'ArrowLeft' && lastVisible[i - 1]) quickLook(lastVisible[i - 1].id);
      else if (e.key === 'Enter') { const id = ql.id; closeQuickLook(); openDetail(id); }
      return;
    }
    if (e.key === ' ' && !sp.space && detailId == null && !redo.cur) {
      const id = ql.hover || (state.selected.size === 1 ? [...state.selected][0] : null);
      if (id) { e.preventDefault(); return quickLook(id); }
    }
    if (redo.cur) { if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'h') rediscover(); return; }
    if (detailId != null) {
      const idx = lastVisible.findIndex(i => i.id === detailId);
      if (e.key === 'ArrowLeft' && lastVisible[idx - 1]) openDetail(lastVisible[idx - 1].id);
      if (e.key === 'ArrowRight' && lastVisible[idx + 1]) openDetail(lastVisible[idx + 1].id);
      return;
    }
    if (e.key === '/' && !sp.space) { e.preventDefault(); $('#q').focus(); }
    if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey && !sp.space) rediscover();
    if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !sp.space) { e.preventDefault(); newNote(); }
    if (!sp.space && (e.key === '+' || e.key === '=')) { e.preventDefault(); if (wall.on) wallZoomAt(1.2); else setSize(state.size * 1.15); }
    if (!sp.space && (e.key === '-' || e.key === '_')) { e.preventDefault(); if (wall.on) wallZoomAt(1 / 1.2); else setSize(state.size / 1.15); }
    if (sp.space) {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelectedNodes(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectNodes(sp.space.nodes.map(n => n.id)); }
      if (e.key === '1') fitSpace();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected.size) bulkDelete();
  });
}
/** Onderin bij Canvas, Timeline en Collections staat de sneltoets (⌘1, ⌘2, ⌘3). Tot je die één keer gebruikt; daarna alleen bij aanwijzen. */
function modeKeyHints() {
  const mode = $('#mode'); if (!mode) return;
  mode.querySelectorAll('button[data-mode]').forEach((b, i) => {
    let k = b.querySelector('.mkey');
    if (!k) { k = h('kbd', { class: 'mkey', 'aria-hidden': 'true', text: MOD + (i + 1) }); b.append(k); b.title = b.firstChild.textContent + ' (' + MOD + (i + 1) + ')'; }
  });
  mode.classList.toggle('geleerd', !!state.modeKeys);
}
/** Staat er een canvas open? Zet nieuwe items er dan meteen op (ze zitten al in de collectie). */
function landInSpace(items, at) {
  if (!sp.space || !items.length) return;
  const c = at || viewCenter();
  placeItems(sp.space, items.map(i => i.id), { x: Math.round(c.x - 140), y: Math.round(c.y - 100) });
  DB.put('cols', sp.space);
}

// ---------- Start ----------
// ---------- Speeltuin (alleen in de webversie met ?speeltuin): lay-out en stijl live uitproberen ----------
function initSpeeltuin() {
  const save = () => { try { localStorage.setItem('collector-speeltuin', JSON.stringify(tune)); } catch (e) { /* privémodus */ } };
  const relayout = debounce(() => { if (wall.on) wallLayout(true); }, 120);
  const out = {};
  const slider = (key, label, min, max, step, fmt, after) => {
    const val = h('span', { class: 'tv', text: fmt(tune[key]) });
    const inp = h('input', { type: 'range', min, max, step, value: tune[key], 'aria-label': label });
    inp.oninput = () => { tune[key] = +inp.value; val.textContent = fmt(tune[key]); save(); if (after) after(); };
    out[key] = () => { inp.value = tune[key]; val.textContent = fmt(tune[key]); };
    return h('label', { class: 'trow' }, h('span', { class: 'tl', text: label }), val, inp);
  };
  const choice = (key, label, opts, after) => {
    const sel = h('select', { 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: v, text: t })));
    sel.value = tune[key]; sel.onchange = () => { tune[key] = sel.value; save(); if (after) after(); };
    out[key] = () => { sel.value = tune[key]; };
    return h('label', { class: 'trow keus' }, h('span', { class: 'tl', text: label }), sel);
  };
  const pct = v => Math.round(v * 100) + '%', num = v => (+v).toFixed(1).replace('.', ',');
  const center = () => { const r = $('#wall').getBoundingClientRect(), el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return el && el.closest('.wtile'); };
  const body = h('div', { class: 'tbody' },
    slider('fill', 'Bedekt', 0.3, 0.8, 0.01, pct, relayout),
    slider('spread', 'Maatverschil', 0, 1.2, 0.02, pct, relayout),
    slider('drift', 'Drijven', 0, 1.2, 0.02, num),
    slider('bob', 'Deinen', 0, 12, 0.5, num),
    slider('ripple', 'Rimpeling', 0.3, 3, 0.05, num),
    choice('search', 'Zoeken', [['filter', 'Alleen treffers'], ['magneet', 'Magneet: treffers naar het midden'], ['licht', 'Licht: de rest dimt']], () => renderGrid()),
    choice('scroll', 'Scrollen', [['geen', 'Geen effect'], ['adem', 'Ademen bij snel scrollen'], ['rek', 'Meerekken bij snel scrollen']]),
    h('div', { class: 'tbtns' },
      h('button', { type: 'button', onclick: () => { const t = center(); if (t) ripple(t.dataset.id, { arrive: true }); } }, 'Probeer rimpeling'),
      h('button', { type: 'button', onclick: () => { Object.assign(tune, TUNE_DEF); save(); Object.values(out).forEach(f => f()); renderGrid(); relayout(); } }, 'Standaard'),
      h('button', { type: 'button', onclick: async () => { const txt = 'Collector speeltuin: ' + JSON.stringify(tune); try { await navigator.clipboard.writeText(txt); toast('Instellingen gekopieerd'); } catch (e) { dialog({ title: 'Instellingen', value: txt, ok: 'Sluiten' }); } } }, 'Kopieer')));
  const box = h('aside', { class: 'speeltuin', 'aria-label': 'Speeltuin' },
    h('button', { type: 'button', class: 'thead', 'aria-expanded': 'true', onclick: e => { const open = box.classList.toggle('dicht'); e.currentTarget.setAttribute('aria-expanded', open ? 'false' : 'true'); } }, 'Speeltuin'), body);
  document.body.append(box);
}
async function start() {
  try { await DB.open(); }
  catch (e) {
    if (DEMO) { DB = MemDB; return start(); } // losse demo zonder opslag: dan in het geheugen
    document.body.replaceChildren(h('div', { class: 'empty' }, h('h2', { text: 'Opslag niet beschikbaar' }), h('p', { text: 'Collector bewaart alles in je browser (IndexedDB). In deze browser of privémodus is dat uitgeschakeld.' })));
    return;
  }
  if (DB.info && DB.info.test) { const naam = typeof DB.info.test === 'string' ? DB.info.test : 'Test'; document.title = 'Collector ' + naam; if (naam === 'Nightly') { document.querySelectorAll('img[src="assets/icon.svg"]').forEach(i => { i.src = 'assets/icon-nightly.svg'; }); const fav = document.querySelector('link[rel=icon]'); if (fav) fav.href = 'assets/icon-nightly.svg'; document.documentElement.dataset.nightly = ''; } document.body.append(h('div', { class: 'testlabel', title: naam + ': testversie met een eigen bibliotheek. Je gewone Collector en je echte bibliotheek worden niet aangeraakt.', text: naam })); }
  [state.libs, state.items, state.spaces, state.cols] = await Promise.all([DB.all('libs'), DB.all('items'), DB.all('spaces'), DB.all('cols')]);
  if (DB.http) DB.get('meta', 'mcp').then(v => { if (v && v.on) assistantShown = true; }, () => {});
  state.items.sort((a, b) => b.created - a.created);
  if (!state.libs.length) { const l = { id: uid(), name: 'Mijn bibliotheek', created: Date.now() }; await DB.put('libs', l); state.libs.push(l); }
  const meta = await DB.get('meta', 'settings') || {};
  state.libId = state.libs.some(l => l.id === meta.libId) ? meta.libId : state.libs[0].id;
  state.size = meta.size3 || 200; $('#size').value = state.size;
  state.sort = meta.sort || 'new';
  if (meta.gap != null) state.gap = meta.gap; if (meta.radius != null) state.radius = meta.radius; applyLook();
  state.tagsOpen = !!meta.tagsOpen;
  state.modeKeys = !!meta.modeKeys; modeKeyHints();
  state.sound = meta.sound !== false; // ook in de webversie, voor de volledige ervaring (de browser speelt pas na de eerste klik of toets)
  state.bak = (Array.isArray(meta.bak) ? meta.bak : []).filter(id => state.items.some(i => i.id === id && !i.trashed));
  if (state.spaces.length) { // eenmalig: spaces worden collecties
    const n = await migrateSpaces(state.spaces);
    for (const s of state.spaces) await DB.del('spaces', s.id);
    state.spaces = [];
    if (n) setTimeout(() => toast(n === 1 ? 'Je space is nu een collectie met een canvas' : 'Je ' + n + ' spaces zijn nu collecties met een canvas'), 600);
  }
  for (const [id, e] of await DB.entries('embs')) AI.embs.set(id, e);
  initEvents(); initSpaceEvents(); initDragDrop(); initWave(); initWall(); initItemMenu(); renderAll();
  initExtensionBridge();
  initLibraryInfo();
  const first = !!(DB.info && DB.info.firstRun);
  const splash = runSplash();
  if (!first) adoptNew();
  await handleCapture();
  splash.then(() => { if (first) openOnboarding(); });
  // De losse demo begint leeg, met de uitleg van de eerste start, zodat je ziet wat een nieuwe gebruiker ziet.
  if (DEMO && !state.items.length) { if (window.COLLECTOR_LEGE_START) splash.then(() => openOnboarding()); else loadDemo(); }
  if (SPEEL) initSpeeltuin();
  if (meta.ai) aiEnable();
}
start();
})();

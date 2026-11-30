'use strict';
/**
 * Maakt de schermopname voor de website: docs/collector.mp4 (met docs/collector.jpg als eerste beeld)
 * en dezelfde opname kleiner als docs/collector.gif voor de README.
 * Gebruik: node docs/maak-screencast.js <map met voorbeeldbeelden>   (zie docs/maak-voorbeelden.py)
 * Vereist Playwright met browsers en ffmpeg.
 *
 * Het is de echte app (motor plus interface) met eigen voorbeeldbeelden. Omdat een opname geen muis toont,
 * tekenen we een muis in beeld, met korte onderschriften en de toets die wordt ingedrukt.
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const { start } = require('../server/server');

const W = 1280, H = 800;
// Muis, onderschrift en toets in beeld. Alleen voor de opname; hoort niet bij de app.
const overlay = () => {
  Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); // toon ⌘, zoals op de Mac
  addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = `
      #sc-muis { position: fixed; left: 0; top: 0; width: 22px; height: 22px; z-index: 99999; pointer-events: none; transform: translate(-100px,-100px); transition: scale .12s; }
      #sc-muis.neer { scale: .85; }
      #sc-tekst { position: fixed; left: 50%; bottom: 84px; translate: -50% 0; z-index: 99998; pointer-events: none; display: flex; gap: 10px; align-items: center;
        font: 500 17px/1 "Funnel Display", sans-serif; letter-spacing: -.01em; color: #131212; background: #faf3ea; border: 1px solid #e6dccd; border-radius: 999px; padding: 10px 18px; opacity: 0; transition: opacity .3s; }
      #sc-tekst.aan { opacity: 1; }
      #sc-tekst kbd { font: inherit; font-size: 15px; border: 1px solid #131212; border-radius: 7px; padding: 3px 8px; background: #fff; }`;
    document.head.append(st);
    const m = document.createElement('div'); m.id = 'sc-muis';
    m.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l15 9.2-6.6 1.3 3.7 6.6-2.6 1.4-3.7-6.6L3 18.4z" fill="#131212" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    const t = document.createElement('div'); t.id = 'sc-tekst';
    document.body.append(m, t);
    addEventListener('mousemove', e => { m.style.transform = 'translate(' + (e.clientX - 3) + 'px,' + (e.clientY - 2) + 'px)'; }, true);
    addEventListener('mousedown', () => m.classList.add('neer'), true); addEventListener('mouseup', () => m.classList.remove('neer'), true);
    window.__zeg = (tekst, toets) => { t.replaceChildren(); if (toets) { const k = document.createElement('kbd'); k.textContent = toets; t.append(k); } t.append(tekst); t.classList.toggle('aan', !!tekst); };
  });
};

(async () => {
  const src = process.argv[2]; if (!src) throw new Error('Geef de map met voorbeeldbeelden op.');
  const files = fs.readdirSync(src).filter(f => /\.(jpe?g|png)$/i.test(f)).sort().map(f => path.join(src, f));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-screencast-'));
  const srv = await start({ library: path.join(tmp, 'Afbeeldingen', 'Collector'), cache: path.join(tmp, 'c') });
  const browser = await chromium.launch();

  // 1. Bibliotheek vullen (zonder opname): alle voorbeelden op één na, verspreid over een paar dagen, en twee collecties.
  const prep = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  await prep.goto(srv.url); await prep.waitForSelector('.empty h2');
  await prep.setInputFiles('#file', files.slice(1));
  await prep.waitForSelector('.wtile', { timeout: 120000 }); await prep.waitForTimeout(1500);
  await prep.evaluate(async () => {
    const h = { 'X-Collector': '1' }, items = (await (await fetch('api/store/items', { headers: h })).json()).sort((a, b) => a.created - b.created);
    const dag = 864e5, oud = [0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 4, 4, 4, 4, 9, 9, 9, 16, 16, 30, 30, 45, 45, 60, 60, 80, 80];
    // twee collecties, met elk een paar beelden
    const lib = (await (await fetch('api/store/libs', { headers: h })).json())[0].id;
    const cols = [{ id: 'col-zomer', lib, name: 'Zomerposters', created: Date.now() - 20 * dag }, { id: 'col-patroon', lib, name: 'Patronen', created: Date.now() - 10 * dag }, { id: 'col-letters', lib, name: 'Typografie', created: Date.now() - 5 * dag }];
    for (const c of cols) await fetch('api/store/cols/' + c.id, { method: 'PUT', headers: h, body: JSON.stringify(c) });
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; it.created = Date.now() - (oud[items.length - 1 - i] || 0) * dag - (items.length - i) * 6e4;
      it.cols = [cols[i % 3].id];
      await fetch('api/store/items/' + encodeURIComponent(it.id), { method: 'PUT', headers: h, body: JSON.stringify(it) });
    }
  });
  await prep.context().close();

  // 2. De opname
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: tmp, size: { width: W, height: H } } });
  await ctx.addInitScript(overlay);
  const p = await ctx.newPage(), t0 = Date.now();
  await p.goto(srv.url);
  await p.waitForSelector('#splash', { state: 'detached', timeout: 15000 }); await p.waitForSelector('.wtile');
  await p.evaluate(() => { const ob = document.querySelector('#onboard'); if (ob && !ob.hidden) ob.querySelector('button:last-of-type')?.click(); document.querySelectorAll('.toast, .note').forEach(t => t.remove()); });
  await p.waitForTimeout(400);
  const begin = (Date.now() - t0) / 1000;
  const zeg = (tekst, toets) => p.evaluate(([a, b]) => window.__zeg(a, b), [tekst, toets || '']);
  const wacht = ms => p.waitForTimeout(ms);
  const beeld = (i = 0) => p.evaluate(i => {
    const list = [], seen = new Set();
    for (const t of document.querySelectorAll('.wtile')) {
      const r = t.getBoundingClientRect(), l = Math.max(r.left, 290), rt = Math.min(r.right, innerWidth - 20), tp = Math.max(r.top, 120), bt = Math.min(r.bottom, innerHeight - 90);
      if (rt - l < 80 || bt - tp < 80 || seen.has(t.dataset.id)) continue;
      const x = (l + rt) / 2, y = (tp + bt) / 2, top = document.elementFromPoint(x, y);
      if (!top || top.closest('.wtile') !== t) continue;
      seen.add(t.dataset.id); list.push({ x, y, d: Math.hypot(x - innerWidth * 0.6, y - innerHeight * 0.5) });
    }
    list.sort((a, b) => a.d - b.d); return list[Math.min(i, list.length - 1)];
  }, i);
  const naar = async (x, y, steps = 18) => p.mouse.move(x, y, { steps });

  await p.mouse.move(W * 0.62, H * 0.55);
  await zeg('Je beelden drijven langzaam voorbij'); await p.mouse.move(150, 500, { steps: 25 }); await wacht(2600);
  await zeg('Sleep om rond te kijken');
  await naar(760, 430); await p.mouse.down(); await p.mouse.move(520, 300, { steps: 30 }); await p.mouse.up(); await wacht(1400);

  // een beeld erin slepen: het landt waar je het loslaat
  await zeg('Sleep een beeld erin: het landt waar je het loslaat');
  const spot = { x: 560, y: 360 }; await naar(spot.x, spot.y, 25); await wacht(300);
  await p.evaluate(({ b64, name, x, y }) => {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u], name, { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }));
    const t = document.elementFromPoint(x, y), o = { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt };
    for (const ty of ['dragenter', 'dragover', 'drop']) t.dispatchEvent(new DragEvent(ty, o));
  }, { b64: fs.readFileSync(files[0]).toString('base64'), name: path.basename(files[0]), ...spot });
  await wacht(2800); await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));

  // L, C
  let b = await beeld(1); await naar(b.x, b.y); await wacht(300);
  await zeg('Geef een hartje', 'L'); await p.keyboard.press('l'); await wacht(1700);
  await zeg('Verzamel beelden', 'C');
  for (const i of [0, 2, 3]) { b = await beeld(i); await naar(b.x, b.y, 14); await wacht(250); await p.keyboard.press('c'); await wacht(750); }
  await naar(80, H - 70, 20); await wacht(1500); await naar(700, 380, 20); await wacht(300);

  // X en ⌘Z
  b = await beeld(2); await naar(b.x, b.y); await wacht(300);
  await zeg('Gooi weg', 'X'); await p.keyboard.press('x'); await wacht(1700);
  await zeg('En zet terug', '⌘Z'); await p.keyboard.press('Control+z'); await wacht(2000);
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));

  // zoeken
  await zeg('Zoek op kleur, onderwerp of tag'); await p.click('#q'); await p.keyboard.type('groen', { delay: 110 }); await wacht(2200);
  await p.fill('#q', ''); await wacht(1000);

  // Timeline en Collections
  await naar(W * 0.62, H * 0.5, 12);
  await zeg('Timeline: per dag, het moment blijft bovenaan staan', '⌘2'); await p.keyboard.press('Control+2'); await wacht(1200);
  for (let k = 0; k < 9; k++) { await p.mouse.wheel(0, 140); await wacht(220); }
  await wacht(800);
  await zeg('Collections', '⌘3'); await p.keyboard.press('Control+3'); await wacht(2200);
  await zeg('Terug naar het canvas', '⌘1'); await p.keyboard.press('Control+1'); await wacht(2200);
  await zeg(''); await wacht(600);
  const eind = (Date.now() - t0) / 1000;
  const video = p.video(); await ctx.close(); const webm = await video.path();
  await browser.close(); await srv.close();

  // 3. Omzetten: mp4 voor de website, een eerste beeld als poster, en een gif voor de README
  const mp4 = path.join(__dirname, 'collector.mp4'), jpg = path.join(__dirname, 'collector.jpg'), gif = path.join(__dirname, 'collector.gif');
  const cut = ['-ss', begin.toFixed(2), '-to', eind.toFixed(2), '-i', webm];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...cut, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', mp4]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1.5', '-i', mp4, '-frames:v', '1', '-q:v', '3', jpg]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', gif]);
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const f of [mp4, jpg, gif]) console.log(path.basename(f) + ' ' + (fs.statSync(f).size / 1e6).toFixed(2) + ' MB');
  console.log('lengte ' + (eind - begin).toFixed(1) + ' s');
})().catch(e => { console.error(e.stack || e.message); process.exit(1); });

'use strict';
/** Test de vorm: ontdekwand, sneltoetsen L en C, de verzamelbak, de zijbalk. Gebruik: node test/ui.js */
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const { start } = require('../server/server');
let failed = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const src = process.argv[2] || path.join(__dirname, 'fixtures'), shots = process.env.SHOTS;
  const imgs = fs.readdirSync(src).filter(f => /\.(jpe?g|png)$/i.test(f)).map(f => path.join(src, f));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-ui-'));
  const srv = await start({ library: path.join(tmp, 'lib'), cache: path.join(tmp, 'cache'), onInfo: () => ({ mcp: { command: '/Applications/Collector.app/Contents/MacOS/Collector', script: '/Applications/Collector.app/Contents/Resources/app.asar/mcp/server.js' } }) });
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const shot = n => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  // De wand is vrij verspreid: zoek een echt beeld om de muis op te zetten (het i-de beeld vanaf het midden, niet aan de rand).
  const beeld = (i = 0) => p.evaluate(i => {
    const seen = new Set(), list = [], W = innerWidth, H = innerHeight;
    for (const t of document.querySelectorAll('.wtile')) {
      const r = t.getBoundingClientRect(), l = Math.max(r.left, 285), rt = Math.min(r.right, W - 10), tp = Math.max(r.top, 100), bt = Math.min(r.bottom, H - 75);
      if (rt - l < 50 || bt - tp < 50 || seen.has(t.dataset.id)) continue;
      const x = (l + rt) / 2, y = (tp + bt) / 2, top = document.elementFromPoint(x, y);
      if (!top || top.closest('.wtile') !== t) continue;
      seen.add(t.dataset.id); list.push({ x, y, id: t.dataset.id, d: Math.hypot(x - 820, y - 430) });
    }
    list.sort((a, b) => a.d - b.d); return list[Math.min(i, list.length - 1)] || { x: 820, y: 430, id: null, d: 0, leeg: document.querySelectorAll('.wtile').length + ' tegels, bovenop: ' + (document.elementFromPoint(820, 430) || {}).className + ' / ' + ((document.elementFromPoint(820, 430) || {}).parentElement || {}).id + ', wand ' + (document.querySelector('#wall').hidden ? 'verborgen' : 'zichtbaar') };
  }, i);
  const opBeeld = async (i = 0) => { let b = await beeld(i); for (let k = 0; !b.id && k < 20; k++) { await p.waitForTimeout(100); b = await beeld(i); } if (!b.id) console.log('geen beeld gevonden: ' + b.leeg); await p.mouse.move(b.x, b.y); await p.waitForTimeout(250); b = await beeld(i); await p.mouse.move(b.x, b.y); await p.waitForTimeout(120); return b; };
  // Overlappen er beelden, en hoe ver liggen ze uit elkaar? (alleen wat in beeld is)
  const indeling = () => p.evaluate(() => {
    const w = document.querySelector('#wall').getBoundingClientRect(), rs = [...document.querySelectorAll('.wtile')].map(t => ({ id: t.dataset.id, r: t.getBoundingClientRect() })).filter(o => o.r.right > w.left && o.r.left < w.right && o.r.bottom > w.top && o.r.top < w.bottom);
    let overlap = 0;
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i].r, b = rs[j].r, ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 6 && iy > 6) overlap = Math.max(overlap, ix * iy / Math.min(a.width * a.height, b.width * b.height));
    }
    return { overlap, rs: rs.map(o => ({ id: o.id, x: o.r.left + o.r.width / 2 - w.left, y: o.r.top + o.r.height / 2 - w.top, w: o.r.width, h: o.r.height })) };
  });
  await p.goto(srv.url); await p.waitForFunction(() => document.querySelector('#splashHi').textContent.length > 2);
  await p.waitForTimeout(700); await shot('0-opening');
  ok(await p.$eval('#splash h1', e => e.textContent) === 'Collector' && (await p.textContent('#splashHi')).length > 3, 'openingsscherm: logo, naam en begroeting "' + await p.textContent('#splashHi') + '"');
  await p.waitForSelector('#splash', { state: 'detached', timeout: 8000 }); ok(true, 'openingsscherm veegt weg');
  await p.waitForSelector('.empty h2');
  ok(await p.$$eval('.side-foot', e => e.every(x => getComputedStyle(x).display === 'none')) && await p.isVisible('#btnSettings'), 'linksonder staat alleen nog de bibliotheek en een bolletje naar Instellingen');
  ok(await p.$$eval('.swatch', e => e.length) === 0, 'een lege bibliotheek toont nog geen kleuren in de zijbalk');
  await p.setInputFiles('#file', imgs);
  await p.waitForSelector('.wtile', { timeout: 60000 });
  await p.waitForTimeout(900);
  // De wand is vrij verspreid: geen kolommen, wel overal beelden (geen grote lege vlakken), zonder dat ze elkaar overlappen.
  const vol = await p.evaluate(() => {
    const w = document.querySelector('#wall').getBoundingClientRect(), rs = [...document.querySelectorAll('.wtile')].map(t => t.getBoundingClientRect());
    let hit = 0, tot = 0, leeg = 0;
    for (let x = w.left + 10; x < w.right; x += 24) for (let y = w.top + 10; y < w.bottom; y += 24) { tot++; if (rs.some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) hit++; }
    for (let x = w.left; x + 420 <= w.right + 1; x += 210) for (let y = w.top; y + 420 <= w.bottom + 1; y += 210) if (!rs.some(r => r.right > x && r.left < x + 420 && r.bottom > y && r.top < y + 420)) leeg++;
    // kopieën van hetzelfde beeld liggen in het herhalende vlak recht onder elkaar; tel daarom per beeld één keer
    const een = new Map(); document.querySelectorAll('.wtile').forEach(t => { if (!een.has(t.dataset.id)) een.set(t.dataset.id, t.getBoundingClientRect()); });
    const links = new Set([...een.values()].map(r => Math.round(r.left / 12))).size;
    return { bedekt: hit / tot, leeg, links, n: rs.length, soorten: new Set([...document.querySelectorAll('.wtile')].map(t => t.dataset.id)).size };
  });
  const lay0 = await indeling();
  ok(await p.$eval('#gridWrap', e => e.hidden) && vol.bedekt > 0.3 && vol.leeg === 0 && lay0.overlap < 0.02 && vol.links >= vol.soorten * 0.6 && vol.soorten === imgs.length, 'met ' + imgs.length + ' beelden opent Ontdek: losse beelden verspreid over het hele scherm (' + Math.round(vol.bedekt * 100) + '% bedekt, ' + vol.leeg + ' lege vlakken, overlap ' + lay0.overlap.toFixed(3) + ', ' + vol.links + ' verschillende linkerkanten bij ' + vol.soorten + ' beelden, alle ' + vol.soorten + ' beelden doen mee)');
  ok((await p.getAttribute('#mode button[data-mode="wall"]', 'aria-pressed')) === 'true', 'onderin staat Canvas aan');
  { // ⌘1, ⌘2, ⌘3 wisselen de weergave; de sneltoets staat erbij tot je hem gebruikt hebt
    const zie = () => p.$eval('#mode button[data-mode="library"] .mkey', e => +getComputedStyle(e).opacity > 0.3 && e.getBoundingClientRect().width > 4);
    const eerst = await zie(); await shot('0b-sneltoetsen');
    const aan = () => p.$eval('#mode button[aria-pressed="true"]', e => e.dataset.mode);
    await p.mouse.move(100, 500);
    await p.keyboard.press('Control+2'); await p.waitForTimeout(300); const m2 = await aan();
    await p.keyboard.press('Control+3'); await p.waitForTimeout(300); const m3 = await aan();
    await p.keyboard.press('Control+1'); await p.waitForSelector('.wtile'); await p.waitForTimeout(300); const m1 = await aan();
    ok(m2 === 'library' && m3 === 'collections' && m1 === 'wall', 'Ctrl/⌘1, 2 en 3 wisselen tussen Canvas, Timeline en Collections');
    const daarna = await zie(); await p.hover('#mode button[data-mode="library"]'); await p.waitForTimeout(250); const hover = await zie(); await p.mouse.move(100, 500);
    ok(eerst && !daarna && hover && (await p.textContent('#mode button[data-mode="library"] .mkey')).endsWith('2'), 'de sneltoets staat onderin tot je hem gebruikt; daarna alleen als je erover beweegt');
    await p.waitForTimeout(600);
  }
  { // het nieuwste beeld (het laatst toegevoegde) ligt in het midden, het oudste verder naar buiten
    const titel = f => path.basename(f).replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
    const m = await p.evaluate(([nieuw, oud]) => {
      const w = document.querySelector('#wall').getBoundingClientRect(), at = l => Math.min(...[...document.querySelectorAll('.wtile[aria-label="' + l + '"]')].map(t => { const r = t.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - w.left - w.width / 2, r.top + r.height / 2 - w.top - w.height / 2); }));
      return { nieuw: Math.round(at(nieuw)), oud: Math.round(at(oud)) };
    }, [titel(imgs[imgs.length - 1]), titel(imgs[0])]);
    ok(m.nieuw < 140 && m.nieuw < m.oud, 'het nieuwste beeld ligt in het midden (' + m.nieuw + ' px), het oudste verder weg (' + m.oud + ' px)');
  }
  // drijven: zonder iets te doen bewegen de tegels
  await p.mouse.move(100, 500); // buiten de wand (zijbalk)
  const pos = () => p.$$eval('.wtile', e => e.slice(0, 6).map(x => x.style.transform).join(';'));
  const a1 = await pos(); await p.waitForTimeout(2200); const a2 = await pos();
  ok(a1 !== a2, 'de wand drijft vanzelf als je niets doet');
  await shot('1-ontdek');
  // slepen verplaatst de wand
  const before = await pos();
  await p.mouse.move(800, 450); await p.mouse.down(); await p.mouse.move(600, 300, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200);
  ok(before !== await pos(), 'slepen verplaatst de wand');
  await p.waitForTimeout(900);
  // L = love op het beeld onder de muis
  const b0 = await opBeeld();
  const hov = await p.evaluate(b => { const t = document.elementFromPoint(b.x, b.y); return t && t.closest('.wtile') && t.closest('.wtile').dataset.id; }, b0);
  ok(!!hov, 'er ligt een beeld onder de muis');
  await p.keyboard.press('l'); await p.waitForTimeout(300);
  ok((await p.textContent('#nav .nav-item:has-text("Favorieten") .count')) === '1', 'L zet het beeld onder de muis bij je favorieten');
  // C = collect: vliegt naar de bak onderin
  await p.keyboard.press('c'); await p.waitForTimeout(150);
  ok(await p.$$eval('.ghost', e => e.length) === 1, 'C laat het beeld naar onderen vliegen');
  await shot('2-vlucht');
  await p.waitForTimeout(700);
  ok(!(await p.$eval('#bak', e => e.hidden)) && (await p.textContent('.bak-count')) === '1', 'onderin staat de verzamelbak met 1 beeld');
  for (const i of [1, 2, 3]) { await opBeeld(i); await p.keyboard.press('c'); await p.waitForTimeout(120); }
  await p.waitForTimeout(800);
  const n = +(await p.textContent('.bak-count'));
  ok(n >= 2, 'meer beelden verzamelen: ' + n + ' in de waaier');
  await shot('3-waaier');
  // eroverheen: de waaier wordt groter en toont acties
  const w0 = (await p.$eval('.bak-fan', e => e.getBoundingClientRect().width));
  await p.hover('.bak-fan'); await p.waitForTimeout(450);
  const w1 = (await p.$eval('.bak-fan', e => e.getBoundingClientRect().width));
  ok(w1 > w0 * 1.25 && await p.isVisible('.bak-actions'), 'eroverheen bewegen vergroot de waaier (' + Math.round(w0) + ' → ' + Math.round(w1) + ' px) en toont de acties');
  { // de kaart onder de muis popt op; klikken toont het beeld groot en haalt het niet uit de bak
    const kaart = await p.$$('.bak-card'), r = await kaart[1].boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 3 }); await p.waitForTimeout(250);
    const lift = await p.$$eval('.bak-card', e => e.map(c => +getComputedStyle(c).getPropertyValue('--lift') || 0));
    const voor = await p.textContent('.bak-count');
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(450);
    const groot = await p.isVisible('#ql'); await shot('4b-waaier-groot');
    ok(lift[1] > 0.8 && Math.max(...lift.filter((_, i) => i !== 1)) < lift[1], 'de kaart onder de muis popt op (zoals het Dock)');
    ok(groot && (await p.textContent('.bak-count')) === voor, 'klikken op een kaart toont het beeld groot; hij blijft in de verzameling');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.hover('.bak-fan'); await p.waitForTimeout(350);
  }
  await shot('4-waaier-open');
  await p.click('.bak-btn.primary'); await p.fill('#dlg input', 'Najaar'); await p.click('#dlg button.primary'); await p.waitForTimeout(700);
  ok((await p.textContent('#filters h1')) === 'Najaar' && await p.$eval('#bak', e => e.hidden), 'Nieuwe collectie: de verzameling wordt de collectie "Najaar" en de bak is leeg');
  ok((await p.textContent('#nav .colrow:has-text("Najaar") .count')) === String(n) && (await p.$$eval('#nav .colrow:has-text("Najaar") .colstrip img', e => e.length)) === Math.min(3, n), 'de zijbalk toont de collectie met haar laatste beelden');
  await shot('5-collectie');
  // van de bak rechtstreeks naar het canvas
  await p.click('#nav >> text=Alles'); await p.waitForSelector('.wtile'); await p.waitForTimeout(500);
  await opBeeld(); await p.keyboard.press('c'); await p.waitForTimeout(700);
  await p.hover('.bak-fan'); await p.waitForTimeout(350); await p.click('.bak-btn >> text=Naar canvas'); await p.fill('#dlg input', 'Bord'); await p.click('#dlg button.primary');
  await p.waitForSelector('#viewSpace:not([hidden]) .node'); ok(true, 'Naar canvas: de verzameling staat op een vrij canvas');
  await p.waitForTimeout(500); await p.click('.node'); await p.waitForSelector('#spInfo .detail-panel');
  ok(await p.isVisible('#spInfo .title-input') && await p.$eval('#detail', e => e.hidden), 'klik op een beeld op het canvas: zwevend infovenster rechts, het canvas blijft bruikbaar');
  await shot('6-canvas');
  const hgt = () => p.$eval('#spInfo .detail-panel', e => e.getBoundingClientRect().height);
  const h0 = await hgt(); await p.click('#spInfo .detail-head .icon-btn[title="In- of uitklappen"]'); await p.waitForTimeout(200); const h1 = await hgt();
  ok(h1 < h0 / 3, 'het infovenster is in te klappen (' + Math.round(h0) + ' → ' + Math.round(h1) + ' px)');
  await p.click('#spInfo .detail-head .icon-btn[title="In- of uitklappen"]');
  await p.mouse.click(300, 700); await p.waitForTimeout(200); ok(await p.$('#spInfo .detail-panel') === null, 'klik naast het beeld sluit het infovenster');
  await p.click('#nav >> text=Alles'); await p.waitForSelector('.wtile');
  // rechtsklik op een beeld: ruim menu om aan een collectie toe te voegen
  await p.waitForTimeout(600); { const b = await opBeeld(); await p.mouse.click(b.x, b.y, { button: 'right' }); } await p.waitForSelector('#menu.big .colrow');
  ok(await p.$$eval('#menu.big .colrow', e => e.length) === 2 && await p.isVisible('#menu.big .ctx-new'), 'rechtsklik: menu met je collecties en "Nieuwe collectie"');
  await shot('8-rechtsklik');
  const c0 = +(await p.textContent('#nav .colrow:has-text("Najaar") .count'));
  await p.click('#menu.big .colrow:has-text("Najaar")'); await p.waitForTimeout(500);
  const c1 = +(await p.textContent('#nav .colrow:has-text("Najaar") .count'));
  ok(Math.abs(c1 - c0) === 1, 'klik op een collectie in het menu zet het beeld erin (of haalt het eruit): ' + c0 + ' → ' + c1);
  // Raster en terug, zoomen, sorteren
  await p.click('#mode >> text=Timeline'); await p.waitForSelector('.card');
  ok(await p.$$eval('.card', e => e.length) === imgs.length && await p.$eval('#wall', e => e.hidden), 'Timeline toont dezelfde beelden als lijst');
  { // het moment staat erboven (Vandaag) en blijft bovenaan plakken tijdens het scrollen
    const grp = await p.$eval('#grid .grp strong', e => e.textContent).catch(() => '');
    const maat = await p.$eval('#size', e => { const v = e.value; e.value = 420; e.dispatchEvent(new Event('input', { bubbles: true })); return v; }); await p.waitForTimeout(300); // grote beelden, zodat er te scrollen valt
    await p.$eval('#gridWrap', w => { w.scrollTop = w.scrollHeight; w.dispatchEvent(new Event('scroll')); }); await p.waitForTimeout(250);
    const plak = await p.evaluate(() => { const w = document.querySelector('#gridWrap'), g = document.querySelector('#grid .grp'); return g && getComputedStyle(g).position === 'sticky' && Math.abs(g.getBoundingClientRect().top - w.getBoundingClientRect().top) < 2 && g.classList.contains('vast') && document.elementFromPoint(g.getBoundingClientRect().left + 40, w.getBoundingClientRect().top + 3).closest('.grp') === g; });
    await shot('timeline-plakt'); await p.$eval('#gridWrap', w => { w.scrollTop = 0; });
    await p.$eval('#size', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, maat); await p.waitForTimeout(200);
    ok(grp === 'Vandaag' && plak, 'Timeline toont wanneer beelden zijn toegevoegd ("' + grp + '") en dat blijft bovenaan staan als je scrolt');
    ok(await p.$eval('#size', e => getComputedStyle(e).appearance === 'none' && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)'), 'het zoomschuifje is een dunne lijn met een wit bolletje (eigen vorm, geen standaard balk)');
    ok(await p.evaluate(() => getComputedStyle(document.body).fontFamily.startsWith('"Funnel Display"')) && await p.evaluate(() => document.fonts.check('16px "Funnel Display"')), 'de letter is Funnel Display');
  }
  await p.hover('.card >> nth=1'); await p.keyboard.press('c'); await p.waitForTimeout(700);
  ok((await p.textContent('.bak-count')) === '1', 'C werkt ook in het raster');
  await p.keyboard.press('c'); await p.waitForTimeout(300); ok(await p.$eval('#bak', e => e.hidden), 'nogmaals C haalt het beeld weer uit de verzameling');
  await p.keyboard.press('Control+a'); await p.waitForTimeout(300);
  ok((await p.textContent('#selbar strong')) === imgs.length + ' geselecteerd', '⌘A selecteert alles'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.click('#mode >> text=Canvas'); await p.waitForSelector('.wtile');
  const tw0 = await p.$eval('.wtile', e => e.offsetWidth); await p.keyboard.press('+'); await p.waitForTimeout(250);
  for (let i = 0; i < 5; i++) await p.keyboard.press('+'); await p.waitForTimeout(250);
  ok(await p.$eval('.wtile', e => e.offsetWidth) >= tw0, 'zoomen met + werkt op de wand');
  await p.selectOption('#sort', 'shuffle'); await p.waitForTimeout(300); ok(await p.$$eval('.wtile', e => e.length) > 0, 'sorteren op Willekeurig');
  // klik opent het beeld; Tags zijn ingeklapt; kleur zoeken via het snelmenu
  { const b = await opBeeld(); await p.mouse.click(b.x, b.y); } await p.waitForSelector('.detail-panel'); ok(true, 'klik op een tegel opent het beeld'); await p.waitForTimeout(400);
  // Love werkt ook als het beeld groot open staat, met een hartje dat omhoog dwarrelt
  const was = await p.$eval('.detail-panel .like', e => e.classList.contains('on'));
  if (was) { await p.keyboard.press('l'); await p.waitForTimeout(200); }
  await p.keyboard.press('l'); await p.waitForTimeout(250);
  ok(await p.$$eval('.heart-float', e => e.length) === 1 && await p.$eval('.detail-panel .like', e => e.classList.contains('on')), 'L bij een geopend beeld: hartje dwarrelt omhoog en het hartje in het infovenster staat aan');
  await shot('7-beeld'); await p.waitForTimeout(1200);
  ok(await p.$$eval('.heart-float', e => e.length) === 0 && await p.$$eval('.field .lbl, .field label', e => e.every(x => getComputedStyle(x).textTransform === 'none')), 'het hartje verdwijnt weer; kopjes in het infovenster zijn gewone woorden, geen hoofdletters');
  // X gooit het geopende beeld weg, naar de prullenbak
  const t0 = +(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count'));
  await p.keyboard.press('x'); await p.waitForTimeout(900);
  ok(await p.$eval('#detail', e => e.hidden) && +(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')) === t0 + 1, 'R gooit het geopende beeld weg: het staat in de prullenbak');
  await opBeeld(); await p.keyboard.press('x'); await p.waitForTimeout(900);
  ok(+(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')) === t0 + 2, 'R op het beeld onder de muis gooit dat weg');
  await p.click('#nav >> text=Prullenbak'); await p.waitForSelector('.card'); await p.click('.card >> nth=0'); await p.click('.card >> nth=1'); await p.click('#selbar >> text=Terugzetten'); await p.waitForTimeout(400);
  ok(+(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')) === t0, 'en uit de prullenbak haal je ze gewoon terug');
  await p.click('#nav >> text=Alles'); await p.click('#mode >> text=Canvas'); await p.waitForSelector('.wtile'); await p.waitForTimeout(300);
  { // Een hele map toevoegen: alle beelden (ook uit submappen) komen erin, samen in een collectie met de naam van de map
    const map = path.join(tmp, 'Inspiratie'); fs.mkdirSync(path.join(map, 'Posters'), { recursive: true });
    fs.writeFileSync(path.join(map, 'eerste.png'), Buffer.from((await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#0f7b6c'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#f4efe6'; x.beginPath(); x.arc(300, 300, 180, 0, 7); x.fill(); return c.toDataURL('image/png'); })).split(',')[1], 'base64'));
    fs.writeFileSync(path.join(map, 'Posters', 'tweede.png'), Buffer.from((await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#7a2ea3'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#ffd400'; x.fillRect(80, 520, 440, 160); return c.toDataURL('image/png'); })).split(',')[1], 'base64'));
    fs.writeFileSync(path.join(map, 'notities.txt'), 'geen beeld');
    const voor = +(await p.textContent('#nav .nav-item:has-text("Alles") .count'));
    await p.setInputFiles('#folder', map); await p.waitForSelector('#nav .colrow:has-text("Inspiratie")', { timeout: 20000 }); await p.waitForTimeout(600);
    const na = +(await p.textContent('#nav .nav-item:has-text("Alles") .count')), inCol = +(await p.textContent('#nav .colrow:has-text("Inspiratie") .count')), melding = await p.textContent('#toasts');
    ok(na === voor + 2 && inCol === 2 && melding.includes('in de collectie "Inspiratie"') && melding.includes('1 ander bestand'), 'een map toevoegen: 2 beelden (ook uit een submap) in de collectie "Inspiratie", het tekstbestand overgeslagen (' + voor + ' → ' + na + ', in collectie ' + inCol + ', melding: ' + melding.slice(0, 160) + ')');
    ok(!melding.includes('Toegevoegd'), 'na een map één melding, niet twee');
    await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await p.waitForTimeout(2200); // de rimpeling van de map laten uitdoven
  }
  // Een bestand dat geen beeld is: niet stil overslaan, maar zeggen waarom
  await p.setInputFiles('#file', { name: 'filmpje.mp4', mimeType: 'video/mp4', buffer: Buffer.from('geen echte video') }); await p.waitForTimeout(400);
  ok((await p.textContent('#toasts')).includes('filmpje.mp4 is niet toegevoegd: video kan Collector nog niet bewaren'), 'een video geeft een melding in plaats van stil te verdwijnen');
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
  // Een nieuw beeld via de plus-knop komt midden in beeld als een rimpeling te liggen
  const nieuw = Buffer.from((await p.evaluate(() => { // een echt nieuw beeld: geel met een rode streep
    const c = document.createElement('canvas'); c.width = 900; c.height = 700; const x = c.getContext('2d');
    x.fillStyle = '#f2d03b'; x.fillRect(0, 0, 900, 700); x.fillStyle = '#c8321e'; x.fillRect(0, 420, 900, 120); x.fillStyle = '#1d1d1d'; x.beginPath(); x.arc(250, 220, 120, 0, 7); x.fill();
    return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await p.mouse.move(100, 500);
  await p.setInputFiles('#file', { name: 'nieuw-geel.png', mimeType: 'image/png', buffer: nieuw });
  await p.waitForSelector('.wall .ripple', { timeout: 5000 }); await shot('9-nieuw-beeld');
  const midden = await p.evaluate(() => {
    const w = document.querySelector('#wall').getBoundingClientRect(), id = document.querySelector('.wtile[aria-label="nieuw geel"]').dataset.id;
    const it = [...document.querySelectorAll('.wtile[data-id="' + id + '"]')].map(t => t.getBoundingClientRect()).map(r => Math.hypot(r.left + r.width / 2 - (w.left + w.width / 2), r.top + r.height / 2 - (w.top + w.height / 2)));
    return { id, afstand: Math.round(Math.min(...it)) };
  });
  const nieuwId = await p.evaluate(() => [...document.querySelectorAll('.wtile')].map(t => t.getAttribute('aria-label')).includes('nieuw geel'));
  ok(nieuwId && midden.afstand < 40, 'een nieuw beeld via de plus-knop landt midden in beeld (' + midden.afstand + ' px van het midden) en krijgt een rimpeling');
  await p.waitForTimeout(2400);
  const ov1 = (await indeling()).overlap, rp1 = await p.$$eval('.wall .ripple', e => e.length);
  ok(rp1 === 0 && ov1 < 0.03, '(' + rp1 + ' rimpels, overlap ' + ov1.toFixed(3) + ') de rimpeling verdwijnt weer; de buren hebben plaatsgemaakt zonder overlap');
  { // Slepen en loslaten linksboven: daar komt het beeld, en daar rimpelt het
    const blauw = (await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 1000; const x = c.getContext('2d');
      x.fillStyle = '#2d5bd7'; x.fillRect(0, 0, 800, 1000); x.fillStyle = '#ffffff'; x.fillRect(120, 140, 300, 300); x.fillStyle = '#0b1a44'; x.beginPath(); x.arc(560, 700, 160, 0, 7); x.fill(); return c.toDataURL('image/png'); })).split(',')[1];
    const spot = { x: 470, y: 290 };
    await p.mouse.move(spot.x, spot.y);
    await p.evaluate(({ b64, x, y }) => {
      const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer(); dt.items.add(new File([u], 'gesleept-blauw.png', { type: 'image/png' }));
      const t = document.elementFromPoint(x, y), o = { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt };
      for (const ty of ['dragenter', 'dragover', 'drop']) t.dispatchEvent(new DragEvent(ty, o));
    }, { b64: blauw, ...spot });
    await p.waitForSelector('.wtile[aria-label="gesleept blauw"] .ripple', { timeout: 5000 }); await shot('9b-gesleept');
    const plek = await p.evaluate(() => Math.min(...[...document.querySelectorAll('.wtile[aria-label="gesleept blauw"]')].map(t => { const r = t.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - 470, r.top + r.height / 2 - 290); })));
    ok(plek < 40, 'een gesleept beeld landt waar je het loslaat (' + Math.round(plek) + ' px ernaast) en rimpelt daar');
    await p.waitForTimeout(1900);
    const ov2 = (await indeling()).overlap;
    ok(ov2 < 0.03, 'de beelden eromheen hebben plaatsgemaakt (overlap ' + ov2.toFixed(3) + ')');
  }
  { // X op het beeld onder de muis: het krimpt weg en de buren drijven naar het gat
    const t1 = +(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')), gat = await opBeeld(), voor = await indeling();
    const r = await p.$eval('#wall', e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top }; }), gx = gat.x - r.l, gy = gat.y - r.t;
    const dichtbij = voor.rs.filter(o => o.id !== gat.id).map(o => ({ id: o.id, d: Math.hypot(o.x - gx, o.y - gy) })).sort((a, b) => a.d - b.d).slice(0, 3);
    await p.evaluate(() => { window.__crt = []; const t0 = performance.now(); const tick = () => { const el = document.querySelector('.wtile.crt img'); if (el) window.__crt.push([Math.round(performance.now() - t0), getComputedStyle(el).transform]); if (performance.now() - t0 < 700) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await p.keyboard.press('x'); await p.waitForTimeout(220); await shot('x-beeldbuis'); await p.waitForTimeout(1380);
    const crt = await p.evaluate(() => window.__crt.map(([t, m]) => { const v = (m.match(/matrix\(([^)]+)\)/) || [, '1,0,0,1'])[1].split(',').map(Number); return [t, v[0], v[3]]; }));
    ok(crt.some(([, sx, sy]) => sx > 0.8 && sy < 0.06) && crt.some(([, sx, sy]) => sx < 0.1 && sy < 0.06), 'weggooien: het beeld gaat uit als een oude beeldbuis (eerst een streep, dan een punt)');
    const na = await indeling();
    const naar = dichtbij.map(o => { const m = na.rs.filter(x => x.id === o.id).map(x => Math.hypot(x.x - gx, x.y - gy)); return m.length ? o.d - Math.min(...m) : 0; });
    ok(Math.max(...naar) > 15 && na.overlap < 0.03, 'na weggooien schuiven de buren naar het gat (' + naar.map(Math.round).join(', ') + ' px dichterbij) zonder te overlappen');
    ok((await p.textContent('#toasts')).includes('Z zet terug'), 'de melding zegt dat je het kunt terugzetten');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(900);
    const terug = await p.evaluate(g => { const t = [...document.querySelectorAll('.wtile[data-id="' + g.id + '"]')].map(e => e.getBoundingClientRect()).map(r => Math.hypot(r.left + r.width / 2 - g.x, r.top + r.height / 2 - g.y)); return t.length ? Math.round(Math.min(...t)) : -1; }, gat);
    ok(+(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')) === t1 && terug >= 0 && terug < 60, 'Ctrl/⌘Z zet het weggegooide beeld terug, op dezelfde plek (' + terug + ' px ernaast)');
  }
  ok(await p.$$eval('#nav .auto-dot', e => e.length) === 0, 'tags zijn ingeklapt');
  await p.click('.foldbtn'); await p.waitForTimeout(150); ok(await p.$$eval('#nav .auto-dot', e => e.length) > 0, 'klik op Tags klapt ze uit');
  await p.keyboard.press('Control+k'); await p.keyboard.type('kleur: blauw'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok((await p.textContent('#filters')).includes('Kleur'), 'zoeken op kleur zit in het snelmenu (⌘K)');
  // Dubbele beelden: hetzelfde bestand komt er niet nog eens bij; hetzelfde beeld in een andere maat wordt gemeld
  await p.waitForTimeout(1500);
  const nAll = async () => +(await p.textContent('#nav .nav-item:has-text("Alles") .count'));
  const n0 = await nAll();
  await p.setInputFiles('#file', path.join(src, 'groot-foto.png')); await p.waitForTimeout(900);
  ok(await nAll() === n0 && (await p.textContent('#toasts')).includes('stond al'), 'hetzelfde bestand nog eens toevoegen wordt overgeslagen, met een melding');
  ok(await p.$$eval('#nav .nav-item:has-text("Dubbele")', e => e.length) === 0, 'zonder dubbele staat er geen melding in de zijbalk');
  const klein = path.join(tmp, 'poster-klein.jpg');
  require('child_process').execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nim.resize((im.width//2, im.height//2)).save(sys.argv[2], quality=88)', path.join(src, 'poster-oranje.jpg'), klein]);
  await p.setInputFiles('#file', klein); await p.waitForTimeout(1200);
  ok(await nAll() === n0 + 1 && await p.$$eval('#nav .nav-item:has-text("Dubbele") .warn svg', e => e.length) === 1 && (await p.textContent('#nav .nav-item:has-text("Dubbele") .count')) === '1', 'hetzelfde beeld in een andere maat: melding met driehoek in de zijbalk');
  await p.click('#nav >> text=Dubbele beelden'); await p.waitForSelector('.dupmark'); await p.waitForTimeout(500);
  ok(await p.$$eval('.dupmark', e => e.map(x => x.textContent).join()) === 'blijft,dubbel', 'de groep toont welk beeld blijft (het grootste) en welk dubbel is');
  if (shots) await p.screenshot({ path: path.join(shots, 'dubbele.png') });
  const tr0 = +(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count'));
  await p.click('#filters >> text=Dubbele opruimen'); await p.click('#dlg .row button:has-text("Opruimen")'); await p.waitForTimeout(600);
  ok(+(await p.textContent('#nav .nav-item:has-text("Prullenbak") .count')) === tr0 + 1 && await nAll() === n0 && await p.$$eval('#nav .nav-item:has-text("Dubbele")', e => e.length) === 0, 'opruimen zet het kleinere beeld in de prullenbak en de melding verdwijnt');
  await p.click('[aria-label="Kleurfilter wissen"]'); await p.waitForTimeout(200);
  await p.click('#mode >> text=Canvas'); await p.waitForSelector('.wtile'); await p.waitForTimeout(300); await opBeeld();
  await p.keyboard.press('l'); await p.waitForTimeout(250);
  if (!await p.$$eval('.wtile .ripple i', e => e.length)) { await p.keyboard.press('l'); await p.waitForTimeout(250); } // het beeld was al een favoriet
  ok(await p.$$eval('.wtile .ripple i', e => e.length) >= 3, 'een like geeft een rimpeling over het beeld');
  ok(await p.$$eval('.ripple.wide i', e => e.length) === 2 && await p.evaluate(() => [...document.querySelectorAll('.wtile img')].filter(i => i.getAnimations().some(a => a.effect && a.effect.getKeyframes().some(k => k.translate))).length) >= 2, 'de golf loopt door: ook de beelden eromheen deinen mee');
  if (shots) await p.screenshot({ path: path.join(shots, 'rimpel.png') });
  await p.keyboard.press('l'); await p.waitForTimeout(300);
  // Soort beeld: keuzelijst onderin; zonder het beeldmodel biedt hij aan de soorten te herkennen
  ok((await p.$$eval('#soort option', e => e.map(x => x.textContent))).join('|') === 'Alle soorten|Soorten herkennen…', 'onderin staat een keuzelijst voor de soort beeld');
  { const its = await (await fetch(srv.url + 'api/store/items', { headers: { 'X-Collector': '1' } })).json(), one = its.find(i => i.type === 'image' && !i.trashed);
    one.auto = [...(one.auto || []), 'typografie']; await fetch(srv.url + 'api/store/items/' + one.id, { method: 'PUT', headers: { 'X-Collector': '1' }, body: JSON.stringify(one) }); }
  await p.reload(); await p.waitForFunction(() => [...document.querySelectorAll('#soort option')].some(o => o.textContent.startsWith('Typografie (1)')), null, { timeout: 20000 });
  await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 10000 }); await p.waitForTimeout(500);
  await p.selectOption('#soort', 'typografie'); await p.waitForTimeout(400);
  ok((await p.textContent('#filters')).includes('1 item') && (await p.textContent('#filters .chip')).includes('Typografie'), 'kiezen van een soort filtert de beelden en toont wat er gekozen is');
  await p.click('[aria-label="Soort wissen"]'); await p.waitForTimeout(300);
  // Snelle weergave: inzoomen met het wiel, plus en min, slepen en terug
  await p.click('#mode >> text=Canvas'); await p.waitForSelector('.wtile'); await p.waitForTimeout(300);
  { const at = await p.evaluate(() => { for (const t of document.querySelectorAll('.wtile')) { const r = t.getBoundingClientRect(); if (r.left > 300 && r.top > 120 && r.bottom < innerHeight - 140 && r.right < innerWidth - 20) return [r.left + r.width / 2, r.top + r.height / 2]; } const r = document.querySelector('.wtile').getBoundingClientRect(); return [Math.max(320, r.left + 40), Math.max(200, Math.min(innerHeight - 200, r.top + 40))]; });
    await p.mouse.move(at[0] - 30, at[1] - 30); await p.mouse.move(at[0], at[1], { steps: 3 }); }
  await p.waitForTimeout(200); await p.keyboard.press(' '); await p.waitForSelector('#ql .ql-zoom');
  await p.mouse.move(760, 400); await p.mouse.wheel(0, -300); await p.waitForTimeout(200);
  const pct = async () => parseInt(await p.textContent('.ql-pct'), 10);
  const z1 = await pct(); ok(z1 > 100, 'scrollen in de snelle weergave zoomt in (' + z1 + '%)');
  await p.click('.ql-zoom button[aria-label="Inzoomen"]'); await p.waitForTimeout(300);
  const z2 = await pct(); ok(z2 > z1, 'de plus zoomt verder in (' + z2 + '%)');
  if (shots) await p.screenshot({ path: path.join(shots, 'zoom.png') });
  await p.mouse.move(760, 400); await p.mouse.down(); await p.mouse.move(700, 360, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(150);
  ok(await p.$eval('#ql', e => !e.hidden) && await pct() === z2, 'slepen schuift het beeld en sluit de weergave niet');
  await p.keyboard.press('-'); await p.waitForTimeout(250); ok(await pct() < z2, 'de mintoets zoomt uit');
  await p.keyboard.press('0'); await p.waitForTimeout(250); ok(await pct() === 100, '0 zet het beeld terug op passend');
  await p.keyboard.press(' '); await p.waitForTimeout(700); ok(await p.$eval('#ql', e => e.hidden), 'spatie sluit de snelle weergave (het beeld zoomt eerst terug naar zijn plek)');
  await p.click('#nav >> text=Najaar'); await p.waitForTimeout(400); await p.click('#filters >> text=Delen'); await p.waitForSelector('.share-canvas.polaroid');
  ok(await p.$eval('.share-canvas', c => c.width === 1080 && c.height === 1350), 'Delen tekent een polaroid van 1080 × 1350');
  if (shots) await p.screenshot({ path: path.join(shots, 'delen.png') });
  if (shots) fs.writeFileSync(path.join(shots, 'polaroid.png'), Buffer.from((await p.$eval('.share-canvas', c => c.toDataURL('image/png'))).split(',')[1], 'base64'));
  await p.click('.share-kinds >> text=Verhaal'); await p.waitForSelector('.share-canvas.verhaal');
  ok(await p.$eval('.share-canvas', c => c.height === 1920), 'en een verhaal van 1080 × 1920');
  if (shots) fs.writeFileSync(path.join(shots, 'verhaal.png'), Buffer.from((await p.$eval('.share-canvas', c => c.toDataURL('image/png'))).split(',')[1], 'base64'));
  await p.click('.share-kinds >> text=PDF'); await p.waitForSelector('.share-canvas.pdf');
  if (shots) fs.writeFileSync(path.join(shots, 'pdf-voorblad.png'), Buffer.from((await p.$eval('.share-canvas', c => c.toDataURL('image/png'))).split(',')[1], 'base64'));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#shareSave')]);
  const pdf = fs.readFileSync(await dl.path());
  const inNajaar = +(await p.textContent('#nav .colrow:has-text("Najaar") .count')), bladen = 1 + Math.ceil(inNajaar / 4); // voorblad plus vier beelden per blad
  ok(dl.suggestedFilename() === 'najaar.pdf' && pdf.subarray(0, 5).toString() === '%PDF-' && new RegExp('/Count ' + bladen + '\\b').test(pdf.toString('latin1')) && pdf.toString('latin1').trimEnd().endsWith('%%EOF'), 'de PDF heeft een voorblad en ' + (bladen - 1) + ' bladen met de beelden (' + Math.round(pdf.length / 1024) + ' kB)');
  if (shots) fs.writeFileSync(path.join(shots, 'najaar.pdf'), pdf);
  await p.click('#dlg >> text=Sluiten'); await p.waitForTimeout(200);
  const mcpState = async () => (await (await fetch(srv.url + 'api/info')).json()).assistant;
  await p.click('#btnSettings'); await p.waitForSelector('.settings');
  ok(await p.$$eval('#setMcpOn', e => e.length) === 0, 'de AI-assistent staat nog niet in Instellingen (wordt later aangekondigd)');
  await p.click('#dlg .row button:has-text("Sluiten")'); await p.keyboard.press('Control+k'); await p.keyboard.type('mcp'); await p.keyboard.press('Enter'); await p.waitForSelector('#setMcpOn');
  ok(!(await mcpState()).on && await p.$eval('#setMcpWrite', e => e.disabled), 'de assistent staat standaard uit en ordenen is dan niet te kiezen');
  await p.check('#setMcpOn'); await p.waitForTimeout(200);
  ok((await mcpState()).on && !(await mcpState()).write, 'aanzetten in Instellingen geeft de assistent alleen leesrecht');
  await p.check('#setMcpWrite'); await p.waitForTimeout(200); ok((await mcpState()).write, 'ordenen zet je apart aan');
  await p.$eval('#setMcpOn', e => e.scrollIntoView({ block: 'center' })); if (shots) await p.screenshot({ path: path.join(shots, 'assistent-instelling.png') });
  await p.click('#dlg >> text=Zo sluit je hem aan'); await p.waitForSelector('.asks li');
  ok(await p.$$eval('.asks li', e => e.length) === 6 && (await p.textContent('#dlg')).includes('Config bewerken'), 'de uitleg toont de stappen en voorbeeldvragen');
  if (shots) await p.screenshot({ path: path.join(shots, 'assistent-uitleg.png') });
  await p.click('#dlg .row button:has-text("Sluiten")'); await p.waitForTimeout(200);
  await p.keyboard.press('Control+k'); await p.keyboard.type('Bonjour'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ok(await p.$$eval('.egg-hi span', e => e.length === 1 && e[0].textContent.length > 2), 'wie teruggroet in het snelmenu krijgt een groet terug');
  if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, 'groet.png') });
  await p.waitForTimeout(3000); ok(await p.$$eval('.egg-hi', e => e.length) === 0, 'en die verdwijnt vanzelf');
  { // Tijdfilter in de zijbalk: alleen wat je de afgelopen week, maand of jaar hebt toegevoegd
    // Drie beelden krijgen een oudere datum (via de opslag van de app), daarna opnieuw laden.
    await p.evaluate(async () => {
      const h = { 'X-Collector': '1' }, items = (await (await fetch('api/store/items', { headers: h })).json()).filter(i => !i.trashed);
      const dagen = [12, 40, 400];
      for (let k = 0; k < 3; k++) { const it = items[k]; it.created = Date.now() - dagen[k] * 864e5; await fetch('api/store/items/' + encodeURIComponent(it.id), { method: 'PUT', headers: h, body: JSON.stringify(it) }); }
    });
    await p.reload(); await p.waitForSelector('#splash', { state: 'detached', timeout: 10000 }); await p.click('#nav >> text=Alles'); await p.waitForTimeout(400);
    const alles = +(await p.textContent('#nav .nav-item:has-text("Alles") .count'));
    const tel = k => p.textContent('#nav .nav-item.when[data-when="' + k + '"] .count').then(Number);
    ok(await tel('week') === alles - 3 && await tel('maand') === alles - 2 && await tel('jaar') === alles - 1, 'de zijbalk telt per periode: week ' + await tel('week') + ', maand ' + await tel('maand') + ', jaar ' + await tel('jaar') + ' van ' + alles);
    await p.click('#nav .nav-item.when[data-when="maand"]'); await p.waitForTimeout(400);
    const zichtbaar = () => p.evaluate(() => new Set([...document.querySelectorAll('.wtile, #grid .card')].map(e => e.dataset.id)).size);
    ok(await zichtbaar() === alles - 2 && (await p.textContent('#filters')).includes('Afgelopen maand') && await p.getAttribute('#nav .nav-item.when[data-when="maand"]', 'aria-pressed') === 'true', 'Afgelopen maand toont alleen de beelden van de laatste dertig dagen (' + await zichtbaar() + ')');
    await shot('tijdfilter');
    await p.click('#nav .nav-item.when[data-when="maand"]'); await p.waitForTimeout(400);
    ok(await zichtbaar() === alles, 'nog een keer klikken zet het filter weer uit');
  }
  { // geluid: staat aan, is uit te zetten, en speelt zonder fouten
    await p.click('#btnSettings'); await p.waitForSelector('#setSound');
    ok(await p.isChecked('#setSound'), 'Instellingen > Geluid staat aan');
    await p.uncheck('#setSound'); await p.check('#setSound'); await p.click('#dlg >> text=Sluiten');
  }
  { // zoeken op kleur in de zijbalk, ideeknop, maker, draaien in de snelle weergave
    ok(await p.$$eval('.side-colors .swatch', x => x.length) >= 3, 'de zijbalk toont kleuren uit de eigen beelden');
    await p.click('.side-colors .swatch'); await p.waitForTimeout(400);
    ok((await p.$$('.side-colors .swatch[aria-pressed="true"]')).length === 1 && !!(await p.$('#filters .chip')), 'een kleur in de zijbalk zet het kleurfilter aan');
    await p.click('.side-colors .swatch[aria-pressed="true"]'); await p.waitForTimeout(400);
    ok(!(await p.$('.side-colors .swatch[aria-pressed="true"]')), 'nog een keer klikken zet het kleurfilter uit');
    ok(await p.isVisible('#idea') && /Stuur een idee/.test(await p.textContent('#idea')), 'rechtsonder staat altijd "Stuur een idee"');
    const lib = path.join(tmp, 'lib'), items = () => Object.values(JSON.parse(fs.readFileSync(path.join(lib, 'collector.json'), 'utf8')).items);
    const vooraf = items(), b = await opBeeld(0), voor = vooraf.find(i => i.id === b.id) || {};
    await p.keyboard.press(' '); await p.waitForSelector('#ql:not([hidden])');
    if (await p.$('#ql .ql-rot')) {
      const inPrul = fs.readdirSync(path.join(lib, 'Prullenbak')).length;
      await p.keyboard.press('r'); await p.waitForTimeout(400); await p.keyboard.press(' ');
      await p.waitForFunction(() => /Gedraaid/.test(document.querySelector('#toasts').textContent), null, { timeout: 15000 }).catch(() => {});
      // de wand drijft: neem het beeld dat echt gedraaid is (de motor bewaart collector.json even later)
      const gedraaid = () => items().find(i => { const v = vooraf.find(x => x.id === i.id); return v && v.w === i.h && v.h === i.w && v.w !== v.h; });
      for (let k = 0; k < 30 && !gedraaid(); k++) await p.waitForTimeout(200);
      const alle = items(), na = alle.find(i => { const v = vooraf.find(x => x.id === i.id); return v && v.w === i.h && v.h === i.w && v.w !== v.h; });
      ok(!!na && fs.readdirSync(path.join(lib, 'Prullenbak')).length === inPrul + 1, 'R draait het beeld een kwartslag' + (na ? ' (nu ' + na.w + 'x' + na.h + ')' : '') + ', het origineel staat in de prullenbak');
    } else { ok(true, 'dit beeld kan niet draaien (' + voor.mime + ')'); await p.keyboard.press(' '); }
    await p.waitForTimeout(400);
    await p.mouse.click(b.x, b.y); await p.waitForSelector('#dMaker');
    await p.fill('#dMaker', 'Anni Albers'); await p.waitForTimeout(1200);
    ok(items().find(i => i.id === b.id).maker === 'Anni Albers', 'bij een beeld kun je de maker invullen');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  }
  ok(errs.length === 0, errs.length ? 'fouten: ' + errs.slice(0, 3).join(' / ') : 'geen fouten in de pagina');
  await browser.close(); await srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? failed + ' mislukt' : 'Alles geslaagd'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e.message.slice(0, 400)); process.exit(1); });

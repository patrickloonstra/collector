'use strict';
/** Test linkkaarten: een link plakken (⌘V) wordt een kaart met titel, beschrijving en voorbeeldbeeld. Gebruik: node test/links.js */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const { start } = require('../server/server');
const { linkInfo, parse, privateIp } = require('../server/linkinfo');
let failed = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) failed++; };

(async () => {
  const shots = process.env.SHOTS, fx = path.join(__dirname, 'fixtures');
  // Een nepwebsite op deze computer: een pagina met og-gegevens, een pagina zonder, een beeld en een doorverwijzing.
  const site = http.createServer((req, res) => {
    const base = 'http://' + req.headers.host;
    if (req.url === '/artikel') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html><head><title>Fout als dit verschijnt</title>
        <meta property="og:title" content="Kleur in de Stijl &amp; daarna">
        <meta property="og:description" content="Hoe Mondriaan met drie kleuren en een lijn een hele beweging begon.">
        <meta property="og:image" content="/beeld.jpg"><meta property="og:site_name" content="Het Ontwerpblad">
        <link rel="icon" href="/icoon.png"></head><body>tekst</body></html>`);
    }
    if (req.url === '/kaal') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><head><title>Alleen een titel</title><meta name="description" content="Geen beeld hier."></head></html>'); }
    if (req.url === '/oud') { res.writeHead(301, { Location: base + '/artikel' }); return res.end(); }
    if (req.url === '/beeld.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(fs.readFileSync(path.join(fx, 'poster-oranje.jpg'))); }
    if (req.url === '/los.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(Buffer.concat([fs.readFileSync(path.join(fx, 'landschap-blauw.jpg')), Buffer.from([0])])); } // een ander bestand dan in de bibliotheek
    if (req.url === '/icoon.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(fs.readFileSync(path.join(fx, 'scherm-roze.png')).subarray(0, 0) /* leeg: geen icoon */); }
    if (req.url === '/beweegt.gif') { res.writeHead(200, { 'Content-Type': 'image/gif' }); return res.end(fs.readFileSync(path.join(fx, 'beweegt.gif'))); }
    res.writeHead(404); res.end();
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const S = 'http://127.0.0.1:' + site.address().port;

  // De motor zelf
  ok(privateIp('10.0.0.1') && privateIp('192.168.2.4') && privateIp('::1') && !privateIp('93.184.216.34'), 'eigen netwerk wordt herkend');
  const weg = await linkInfo(S + '/artikel').then(() => null, e => e);
  ok(weg && weg.status === 403, 'adressen op je eigen computer of netwerk worden geweigerd');
  ok(await linkInfo('file:///etc/passwd', { allowLocal: true }).then(() => false, e => e.status === 400), 'alleen http en https');
  const i1 = await linkInfo(S + '/oud', { allowLocal: true });
  ok(i1.kind === 'page' && i1.title === 'Kleur in de Stijl & daarna' && i1.site === 'Het Ontwerpblad' && i1.image === S + '/beeld.jpg' && i1.url === S + '/artikel', 'doorverwijzing gevolgd, titel, site en beeld gelezen');
  ok((await linkInfo(S + '/los.jpg', { allowLocal: true })).kind === 'image', 'een beeldlink wordt herkend als beeld');
  const p2 = parse('<head><meta name="twitter:title" content="X"><meta name="twitter:image" content="a.png"><link rel="apple-touch-icon" href="/t.png"></head>', 'https://voorbeeld.nl/pad/');
  ok(p2.title === 'X' && p2.image === 'https://voorbeeld.nl/pad/a.png' && p2.icon === 'https://voorbeeld.nl/t.png', 'twitter-gegevens en apple-icoon als terugval');

  // De interface: plakken met ⌘V
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-links-'));
  const srv = await start({ library: path.join(tmp, 'lib'), cache: path.join(tmp, 'cache'), linkAllowLocal: true });
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(srv.url);
  await p.waitForSelector('#splash', { state: 'detached', timeout: 8000 });
  await p.waitForSelector('.empty h2');
  // Eerst de gewone beelden, zodat de wand er ligt (zoals bij iemand die Collector al gebruikt).
  await p.setInputFiles('#file', fs.readdirSync(fx).filter(f => /\.(jpe?g|png)$/i.test(f)).map(f => path.join(fx, f)));
  await p.waitForSelector('.wtile', { timeout: 60000 }); await p.waitForTimeout(800);
  const voor = fs.readdirSync(path.join(tmp, 'lib', 'Beelden')).length;
  const plak = url => p.evaluate(url => { const dt = new DataTransfer(); dt.setData('text/plain', url); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, url);
  await plak(S + '/artikel');
  await p.waitForSelector('.wtile .linkcard.rich.has-img', { timeout: 15000 });
  await p.waitForFunction(() => [...document.querySelectorAll('.wtile .lc-img')].some(i => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  const kaart = await p.$eval('.wtile .linkcard.rich', c => ({ titel: c.querySelector('.lc-title').textContent, site: c.querySelector('.lc-site').textContent, tekst: (c.querySelector('.lc-desc') || {}).textContent }));
  ok(kaart.titel === 'Kleur in de Stijl & daarna' && kaart.site === 'Het Ontwerpblad' && /Mondriaan/.test(kaart.tekst), 'geplakte link wordt een kaart met beeld, titel, site en beschrijving');
  await plak(S + '/kaal');
  await p.waitForFunction(() => [...document.querySelectorAll('.lc-title')].some(t => t.textContent === 'Alleen een titel'), null, { timeout: 10000 });
  ok(true, 'pagina zonder beeld wordt een kaart met alleen tekst');
  await plak(S + '/los.jpg');
  await p.waitForFunction(() => document.querySelectorAll('.wtile').length && new Set([...document.querySelectorAll('.wtile')].map(t => t.dataset.id)).size === 10, null, { timeout: 10000 });
  ok(true, 'een geplakte beeldlink wordt een echt beeld in de bibliotheek');
  await p.waitForTimeout(1500);
  const lib = JSON.parse(fs.readFileSync(path.join(tmp, 'lib', 'collector.json'), 'utf8'));
  const items = Object.values(lib.items || {}).concat(Array.isArray(lib.items) ? lib.items : []);
  const link = items.find(i => i.title === 'Kleur in de Stijl & daarna');
  ok(link && link.type === 'link' && link.preview && link.desc && link.source === S + '/artikel', 'de kaart staat in collector.json met bron en beschrijving');
  ok(fs.readdirSync(path.join(tmp, 'lib', 'Beelden')).length === voor + 1, 'alleen het losse beeld staat als bestand in Beelden/ (kaarten niet)');
  // Kleuren: een hexcode plakken geeft een kleurkaart, meerdere codes een combinatie.
  await plak('#F5A800');
  await plak('f5a800, #FE6100\n#062b1e');
  await plak('123'); // gewoon een getal: geen kleur
  await p.waitForFunction(() => document.querySelectorAll('.colorcard').length >= 2, null, { timeout: 8000 });
  await p.waitForTimeout(1500);
  const lib2 = JSON.parse(fs.readFileSync(path.join(tmp, 'lib', 'collector.json'), 'utf8'));
  const kleuren = Object.values(lib2.items).filter(i => i.type === 'color');
  ok(kleuren.length === 2 && kleuren.some(i => i.colors.join() === '#F5A800') && kleuren.some(i => i.colors.join() === '#F5A800,#FE6100,#062B1E'), 'hexcodes worden een kleur en een kleurcombinatie');
  ok(kleuren.every(i => i.palette.length === i.colors.length), 'kleurkaarten tellen mee bij zoeken op kleur');
  await p.fill('#q', '#fe6100'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => [...document.querySelectorAll('.wtile:not(.dim) .colorcard, .card .colorcard')].length > 0), 'zoeken op een hexcode vindt de combinatie');
  await p.fill('#q', ''); await p.waitForTimeout(500);
  // Een GIF speelt af op de wand en in het raster: de tegel toont het echte bestand, niet de stilstaande miniatuur.
  await plak(S + '/beweegt.gif');
  await p.waitForFunction(() => document.querySelector('img[data-gif]'), null, { timeout: 10000 }).catch(() => {});
  ok(await p.evaluate(async () => { const i = document.querySelector('img[data-gif]'); if (!i) return false; return (await (await fetch(i.src)).blob()).type === 'image/gif'; }), 'een GIF speelt vanzelf af (de tegel toont het bewegende bestand)');
  if (shots) await p.screenshot({ path: path.join(shots, 'links-wand.png') });
  await p.keyboard.press('Meta+2').catch(() => {}); await p.keyboard.press('Control+2').catch(() => {}); await p.waitForTimeout(800);
  if (shots) await p.screenshot({ path: path.join(shots, 'links-raster.png') });
  ok(!errs.length, 'geen fouten in de pagina' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close(); await srv.close(); site.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? failed + ' mislukt' : 'Alles geslaagd');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

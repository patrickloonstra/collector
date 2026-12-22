'use strict';
/** Test de inbox: een map waar de iPhone beelden en links in zet. Collector haalt ze eruit. Gebruik: node test/inbox.js */
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const { start } = require('../server/server');
const { readLink } = require('../server/inbox');
let failed = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) failed++; };

(async () => {
  const fx = path.join(__dirname, 'fixtures'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-inbox-'));
  const inbox = path.join(tmp, 'Inbox'); fs.mkdirSync(inbox);
  const oud = t => { const d = new Date(Date.now() - 10000); fs.utimesSync(t, d, d); };
  const zet = (name, data) => { const p = path.join(inbox, name); fs.writeFileSync(p, data); oud(p); };

  ok(readLink('a.webloc', '<plist><dict><key>URL</key><string>https://example.com/?a=1&amp;b=2</string></dict></plist>').url === 'https://example.com/?a=1&b=2', 'webloc wordt gelezen');
  ok(readLink('a.url', '[InternetShortcut]\nURL=https://example.com/x\n').url === 'https://example.com/x', 'url-bestand wordt gelezen');
  ok(!readLink('a.txt', 'boodschappen: melk'), 'een gewoon tekstbestand is geen link');
  ok(readLink('x.collector.json', JSON.stringify({ url: 'https://example.com/y', title: 'Y', note: 'n' })).title === 'Y', 'link van de iPhone-app wordt gelezen');
  ok(!readLink('x.collector.json', JSON.stringify({ url: 'javascript:alert(1)' })), 'alleen http en https');

  const srv = await start({ library: path.join(tmp, 'lib'), cache: path.join(tmp, 'cache') });
  const api = (m, u, body) => fetch(srv.url + 'api/' + u, { method: m, headers: { 'X-Collector': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  ok((await api('PUT', 'inbox', { dir: 'relatief' })).status === 400, 'een half pad wordt geweigerd');
  ok((await api('PUT', 'inbox', { dir: path.join(tmp, 'lib', 'Beelden') })).status === 400, 'een map in de bibliotheek wordt geweigerd');
  ok((await api('PUT', 'inbox', { dir: inbox })).ok && (await (await api('GET', 'inbox')).json()).dir === inbox, 'de inbox-map wordt bewaard');

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(srv.url); await p.waitForSelector('#splash', { state: 'detached', timeout: 9000 });
  await p.waitForSelector('.empty h2');

  zet('van iphone.jpg', fs.readFileSync(path.join(fx, 'poster-oranje.jpg')));
  zet('van iphone.jpg.collector.json', JSON.stringify({ title: 'Affiche uit de stad', note: 'gezien bij het station' }));
  zet('artikel.collector.json', JSON.stringify({ url: 'https://example.com/artikel', title: 'Een artikel' }));
  zet('Bladwijzer.webloc', '<plist><dict><key>URL</key><string>https://example.com/b</string></dict></plist>');
  zet('filmpje.mp4', 'geen echt filmpje');
  zet('nieuw.png', fs.readFileSync(path.join(fx, 'scherm-roze.png'))); fs.utimesSync(path.join(inbox, 'nieuw.png'), new Date(), new Date()); // wordt nog geschreven
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelectorAll('.wtile, #grid .card').length >= 3, null, { timeout: 30000 });
  await p.waitForTimeout(800);
  const left = fs.readdirSync(inbox).sort();
  ok(left.join(',') === 'filmpje.mp4,nieuw.png', 'de inbox is leeg, op wat geen beeld is en wat nog geschreven wordt na (' + left.join(', ') + ')');
  const lib = JSON.parse(fs.readFileSync(path.join(tmp, 'lib', 'collector.json'), 'utf8'));
  const items = Object.values(lib.items);
  const beeld = items.find(i => i.type === 'image');
  ok(beeld && beeld.title === 'Affiche uit de stad' && beeld.note === 'gezien bij het station' && fs.existsSync(path.join(tmp, 'lib', 'Beelden', lib.files[beeld.id])), 'het beeld staat in Beelden, met titel en notitie van de iPhone');
  ok(items.filter(i => i.type === 'link').map(i => i.url).sort().join(' ') === 'https://example.com/artikel https://example.com/b', 'beide links zijn kaarten geworden');
  ok(fs.readdirSync(path.join(tmp, 'lib', 'Prullenbak')).length === 3, 'de linkbestanden en het briefje staan in de prullenbak, niet gewist');
  ok((await p.textContent('#toasts')).includes('filmpje.mp4'), 'Collector zegt wat er in de inbox blijft staan');
  // nog wat erbij terwijl de app open is
  oud(path.join(inbox, 'nieuw.png'));
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelectorAll('.wtile[aria-label], #grid .card').length >= 4 || false, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(1500);
  ok(!fs.existsSync(path.join(inbox, 'nieuw.png')), 'later binnengekomen beelden worden ook opgehaald');
  // instellingen
  await p.click('#btnSettings'); await p.waitForSelector('.settings');
  ok((await p.textContent('.settings')).includes(inbox), 'Instellingen toont de inbox-map');
  await p.click('.settings >> text=Uitzetten'); await p.waitForTimeout(400);
  ok((await (await api('GET', 'inbox')).json()).dir === null, 'de inbox kan weer uit');
  ok(!errs.length, 'geen fouten in de pagina' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close(); await srv.close();
  console.log(failed ? failed + ' mislukt' : 'Alles geslaagd');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

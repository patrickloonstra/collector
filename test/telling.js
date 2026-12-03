'use strict';
/**
 * Test de anonieme telling: de app-kant (app/telling.js) samen met de serverkant (site/api/ping.php en overzicht.php).
 * Gebruik: node test/telling.js   (vereist php op de opdrachtregel)
 */
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
let failed = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  try { execFileSync('php', ['-v']); } catch { console.log('php ontbreekt: test overgeslagen'); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-telling-')), data = path.join(tmp, 'data');
  const hash = execFileSync('php', ['-r', 'echo password_hash("geheim-test", PASSWORD_DEFAULT);']).toString();
  const port = 4600 + Math.floor(Math.random() * 300), base = 'http://127.0.0.1:' + port;
  const php = spawn('php', ['-S', '127.0.0.1:' + port, '-t', path.join(__dirname, '..', 'site')], { env: { ...process.env, COLLECTOR_DATA: data, COLLECTOR_SLEUTEL_HASH: hash }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 800));
  process.env.COLLECTOR_PING_URL = base + '/api/ping.php';
  const { Telling } = require('../app/telling');
  let cfg = {}; const readConfig = () => ({ ...cfg }), writeConfig = c => { cfg = { ...c }; };
  const regels = () => fs.existsSync(data) ? fs.readdirSync(data).flatMap(f => fs.readFileSync(path.join(data, f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)) : [];

  const a = new Telling({ readConfig, writeConfig, version: '0.1.16' });
  ok(await a.start(), 'de app meldt zich bij de eerste start'); a.focus(true); await new Promise(r => setTimeout(r, 1100)); await a.stuur('open'); await a.stop();
  const b = new Telling({ readConfig, writeConfig, version: '0.1.17' }); await b.start(); await b.stop();
  const c = new Telling({ readConfig, writeConfig, version: '0.1.17' }); await c.start();
  let r = regels();
  ok(r.map(x => x.gebeurtenis).join(',') === 'eerste-start,open,stop,bijgewerkt,stop,start', 'volgorde: ' + r.map(x => x.gebeurtenis).join(', '));
  ok(new Set(r.map(x => x.id)).size === 1 && new Set(r.map(x => x.sessie)).size === 3, 'één installatiecode, drie keer opgestart');
  ok(r[3].van === '0.1.16' && r[3].versie === '0.1.17', 'na een update staat erbij van welke versie');
  ok(r[1].voor >= 1 && r[1].open >= 1, 'hoe lang open en voorop (' + r[1].open + ' s open, ' + r[1].voor + ' s voorop)');
  const velden = new Set(r.flatMap(x => Object.keys(x))), mag = ['t', 'id', 'sessie', 'versie', 'gebeurtenis', 'os', 'osVersie', 'arch', 'open', 'voor', 'van'];
  ok([...velden].every(k => mag.includes(k)), 'de server bewaart alleen: ' + [...velden].join(', ') + ' (geen IP-adres)');
  c.zet(false); const n = regels().length; await c.stuur('open'); ok(regels().length === n, 'uitgezet in Instellingen: er wordt niets meer verstuurd');
  // de server weigert rommel en bewaart geen extra velden
  const post = body => fetch(base + '/api/ping.php', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }).then(x => x.status);
  ok(await post('geen json') === 400 && await post({ id: 'x', sessie: 'y', versie: '1', gebeurtenis: 'start' }) === 400 && await post({ ...r[0], gebeurtenis: 'hack' }) === 400, 'ongeldige meldingen worden geweigerd');
  ok(await post({ ...r[5], naam: 'Jan', map: '/Users/jan' }) === 204 && !JSON.stringify(regels().slice(-1)).includes('Jan'), 'extra velden (zoals een naam) worden niet bewaard');
  const voor = regels().length; ok(await post({ proef: true }) === 204 && regels().length === voor, 'een proefmelding controleert de opslag en telt niets');
  // overzicht: alleen met wachtwoord
  let o = await (await fetch(base + '/api/overzicht.php')).text();
  ok(o.includes('Wachtwoord') && !o.includes('Op welke versie'), 'het overzicht vraagt eerst een wachtwoord');
  const fout = await (await fetch(base + '/api/overzicht.php', { method: 'POST', body: new URLSearchParams({ wachtwoord: 'fout' }) })).text();
  ok(fout.includes('klopt niet'), 'een verkeerd wachtwoord wordt geweigerd');
  const inlog = await fetch(base + '/api/overzicht.php', { method: 'POST', body: new URLSearchParams({ wachtwoord: 'geheim-test' }), redirect: 'manual' });
  const koek = (inlog.headers.get('set-cookie') || '').split(';')[0];
  o = await (await fetch(base + '/api/overzicht.php', { headers: { cookie: koek } })).text();
  const getal = l => +(o.match(new RegExp('<b>(\\d+)</b><span>' + l)) || [])[1];
  ok(o.includes('Op welke versie') && o.includes('0.1.17 (nieuwste)') && getal('Installaties') === 1 && getal('Vandaag gebruikt') === 1, 'met het juiste wachtwoord: installaties, versies (0.1.17 de nieuwste) en gebruik');
  ok(o.includes('0.1.16 → 0.1.17'), 'het overzicht toont wie er bijgewerkt is');
  const rij = (o.match(/<tr><td>([0-9a-f]{8})<\/td>.*?<\/tr>/) || [''])[0], cellen = [...rij.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(m => m[1]);
  ok(cellen[0] === r[0].id.slice(0, 8) && cellen[3] === '0.1.17' && +cellen[4] === 3 && +cellen[5] === 1, 'gebruik over de hele looptijd per installatie: ' + cellen.join(' · '));
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, 'overzicht.html'), o.replace('../site.css', base + '/site.css'));
  php.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? failed + ' mislukt' : 'Alles geslaagd'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });

'use strict';
/**
 * Maakt een losse demo van de interface: één HTML-bestand met alles erin (interface, letter, logo en voorbeeldbeelden).
 * Dubbelklikken en het werkt, zonder app te bouwen, zonder server en zonder iets te publiceren.
 * Gebruik: node docs/maak-lokale-demo.js <map met voorbeeldbeelden> <uitvoerbestand.html>
 * De voorbeeldbeelden komen van docs/maak-voorbeelden.py. Vereist Python met Pillow (om de beelden kleiner te maken).
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), ui = path.join(root, 'ui');
const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error('Gebruik: node docs/maak-lokale-demo.js <map met voorbeeldbeelden> <uitvoerbestand.html>'); process.exit(1); }

const b64 = f => fs.readFileSync(f).toString('base64');
const dataUri = (f, type) => 'data:' + type + ';base64,' + b64(f);
const icon = dataUri(path.join(ui, 'assets', 'icon.svg'), 'image/svg+xml');
const krabbels = dataUri(path.join(ui, 'assets', 'krabbels.svg'), 'image/svg+xml');

// voorbeeldbeelden: verkleinen tot 900 px en als JPEG erin zetten
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-lokaal-'));
execFileSync('python3', ['-I', '-c', `
import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
for n in sorted(f for f in os.listdir(src) if f.lower().endswith(('.jpg', '.jpeg', '.png')))[:24]:
    im = Image.open(os.path.join(src, n)).convert('RGB'); im.thumbnail((900, 900)); im.save(os.path.join(dst, os.path.splitext(n)[0] + '.jpg'), quality=80)
`, src, tmp]);
const beelden = fs.readdirSync(tmp).sort().map(n => ({ name: n, src: dataUri(path.join(tmp, n), 'image/jpeg') }));
// museumvoorbeelden: ophalen, verkleinen en erin zetten (een losse pagina mag ze niet zelf bij het museum ophalen)
const musea = JSON.parse(fs.readFileSync(path.join(ui, 'voorbeelden-musea.json'), 'utf8'));
const mtmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-musea-'));
execFileSync('python3', ['-I', '-c', `
import sys, json, io, urllib.request
from PIL import Image
lijst, dst = json.load(open(sys.argv[1])), sys.argv[2]
for i, w in enumerate(lijst):
    try:
        data = urllib.request.urlopen(urllib.request.Request(w['beeld'], headers={'User-Agent': 'Collector-demo'}), timeout=60).read()
        im = Image.open(io.BytesIO(data)).convert('RGB'); im.thumbnail((900, 900)); im.save(dst + '/%02d.jpg' % i, quality=78)
    except Exception as e:
        print('overgeslagen:', w['maker'], w['titel'], e, file=sys.stderr)
`, path.join(ui, 'voorbeelden-musea.json'), mtmp], { stdio: ['ignore', 'inherit', 'inherit'] });
const museaInline = musea.map((w, i) => { const f = path.join(mtmp, String(i).padStart(2, '0') + '.jpg'); return fs.existsSync(f) ? { ...w, beeld: dataUri(f, 'image/jpeg') } : null; }).filter(Boolean);
fs.rmSync(mtmp, { recursive: true, force: true });
fs.rmSync(tmp, { recursive: true, force: true });

let css = fs.readFileSync(path.join(ui, 'app.css'), 'utf8')
  .replace(/url\("assets\/fonts\/([^"]+)"\)/g, (m, f) => 'url("' + dataUri(path.join(ui, 'assets', 'fonts', f), 'font/woff2') + '")')
  .replaceAll('url("assets/icon.svg")', 'url("' + icon + '")')
  .replaceAll('url("assets/krabbels.svg")', 'url("' + krabbels + '")');
let js = fs.readFileSync(path.join(ui, 'app.js'), 'utf8').replaceAll("'assets/icon.svg'", JSON.stringify(icon));
const veilig = t => t.replace(/<\/script/gi, '<\\/script');
let html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8')
  .replace('<html lang="nl">', '<html lang="nl" data-demo>')
  .replaceAll('assets/icon.svg', icon)
  .replace('<link rel="stylesheet" href="app.css">', () => '<style>\n' + css + '\n</style>')
  .replace('<script src="app.js"></script>', () => '<script>window.COLLECTOR_LEGE_START = true;</script>\n<script>window.COLLECTOR_MUSEA = ' + veilig(JSON.stringify(museaInline)) + ';</script>\n<script>window.COLLECTOR_DEMO_BEELDEN = ' + veilig(JSON.stringify(beelden)) + ';</script>\n<script>\n' + veilig(js) + '\n</script>');
html = html.replace(/<title>[^<]*<\/title>/, '<title>Collector, lokale demo</title>');
if (/(href|src)="(app\.|assets\/|voorbeelden\/)/.test(html)) throw new Error('er verwijst nog iets naar een los bestand');
fs.writeFileSync(out, html);
let commit = ''; try { commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD']).toString().trim(); } catch { /* geen git */ }
console.log(out + ': ' + (fs.statSync(out).size / 1e6).toFixed(1) + ' MB, ' + beelden.length + ' voorbeeldbeelden, ' + museaInline.length + ' museumwerken, versie ' + require(path.join(root, 'package.json')).version + (commit ? ' + werk van ' + commit : ''));

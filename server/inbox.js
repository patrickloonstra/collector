'use strict';
/**
 * De inbox: een map waar een andere app (de iPhone-app, of jij met "Bewaar in Bestanden") beelden en links in zet.
 * Collector haalt ze eruit: beelden verhuizen naar Beelden/ en worden daar opgenomen, linkbestanden gaan naar de
 * Prullenbak/ (nooit definitief weg) en de link wordt een kaart. Andere bestanden blijven staan.
 *
 * Wat erin mag staan:
 *   beeld.jpg / .png / .heic / ...          een beeld
 *   iets.webloc / iets.url                  een link (zoals de Mac en Windows die bewaren)
 *   iets.txt                                alleen als er niets anders in staat dan één adres
 *   iets.collector.json                     { "url", "title", "note" } (zo bewaart de iPhone-app een link)
 *   beeld.jpg.collector.json                naast een beeld: { "title", "note", "source" }
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const IMG = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'heic', 'tif', 'tiff', 'bmp']);
const SETTLE = 1500; // een bestand dat net verandert, wordt misschien nog geschreven

/** De map in iCloud Drive die we als inbox voorstellen (alleen op een Mac met iCloud Drive aan). */
function icloudInbox() {
  const drive = path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  return fs.existsSync(drive) ? path.join(drive, 'Collector Inbox') : null;
}

const isUrl = s => { try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };
function readLink(name, text) {
  const ext = path.extname(name).toLowerCase();
  let url = '', title = '', note = '';
  if (name.toLowerCase().endsWith('.collector.json')) {
    try { const d = JSON.parse(text); url = String(d.url || ''); title = String(d.title || ''); note = String(d.note || ''); } catch { return null; }
  } else if (ext === '.webloc') {
    const m = text.match(/<key>URL<\/key>\s*<string>([^<]+)<\/string>/i); url = m ? m[1].replace(/&amp;/g, '&') : '';
  } else if (ext === '.url') {
    const m = text.match(/^URL=(.+)$/m); url = m ? m[1].trim() : '';
  } else if (ext === '.txt') {
    url = text.trim(); if (/\s/.test(url)) return null;
  }
  if (!isUrl(url)) return null;
  if (!title && ext !== '.txt' && ext !== '.json') title = path.basename(name, ext);
  return { url, title: title.slice(0, 200), note: note.slice(0, 2000) };
}

async function move(from, to) {
  try { await fsp.rename(from, to); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL); // eerst een volledige kopie, dan pas het origineel weg
    await fsp.unlink(from);
  }
}
async function freeName(dir, wanted) {
  const ext = path.extname(wanted), stem = wanted.slice(0, wanted.length - ext.length) || 'bestand';
  for (let i = 0; i < 10000; i++) {
    const name = i ? `${stem} ${i + 1}${ext}` : stem + ext;
    try { await fsp.access(path.join(dir, name)); } catch { return name; }
  }
  throw new Error('geen vrije bestandsnaam');
}

/**
 * Haalt de inbox leeg in de bibliotheek. Geeft terug hoeveel beelden erbij kwamen, welke links de interface
 * nog als kaart moet toevoegen, en welke bestanden bleven staan omdat het geen beeld of link is.
 */
async function collectInbox(dir, lib, log = () => {}) {
  const out = { dir, ok: true, beelden: 0, links: [], overgeslagen: [] };
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
  catch (e) { return { ...out, ok: false, error: e.code === 'ENOENT' ? 'De map bestaat niet (meer).' : 'De map is niet bereikbaar.' }; }
  const names = new Set(entries.map(e => e.name)), now = Date.now();
  for (const e of entries) {
    if (!e.isFile()) continue;
    const name = e.name, full = path.join(dir, name), lower = name.toLowerCase();
    // iCloud zet bestanden die nog niet op de Mac staan als ".naam.icloud": vraag iCloud ze op te halen
    if (/^\..+\.icloud$/.test(name)) {
      if (process.platform === 'darwin') execFile('brctl', ['download', path.join(dir, name.slice(1, -7))], () => {});
      continue;
    }
    if (name.startsWith('.')) continue;
    let st; try { st = await fsp.stat(full); } catch { continue; }
    if (now - st.mtimeMs < SETTLE) continue;
    const ext = path.extname(lower).slice(1);
    try {
      if (lower.endsWith('.collector.json') && IMG.has(path.extname(lower.slice(0, -'.collector.json'.length)).slice(1))) continue; // hoort bij een beeld (dat er misschien nog aankomt)
      if (IMG.has(ext)) {
        let meta = {};
        const side = name + '.collector.json';
        if (names.has(side)) { try { meta = JSON.parse(await fsp.readFile(path.join(dir, side), 'utf8')) || {}; } catch { /* dan zonder */ } }
        const target = await lib.uniqueName(path.basename(name));
        await move(full, path.join(lib.images, target));
        const pend = {};
        if (meta.title) pend.title = String(meta.title).slice(0, 200);
        if (meta.source && isUrl(String(meta.source))) pend.source = String(meta.source);
        if (meta.note) pend.note = String(meta.note).slice(0, 2000);
        if (Object.keys(pend).length) { lib.data.pending[target] = pend; lib.save(); }
        if (names.has(side)) await move(path.join(dir, side), path.join(lib.trash, await freeName(lib.trash, side)));
        out.beelden++;
        continue;
      }
      if (['webloc', 'url', 'txt', 'json'].includes(ext)) {
        if (st.size > 64 * 1024) { out.overgeslagen.push(name); continue; }
        const link = readLink(name, await fsp.readFile(full, 'utf8'));
        if (!link) { out.overgeslagen.push(name); continue; }
        await move(full, path.join(lib.trash, await freeName(lib.trash, name)));
        out.links.push(link);
        continue;
      }
      out.overgeslagen.push(name);
    } catch (err) { log('Inbox: ' + name + ' overslaan: ' + err.message); }
  }
  return out;
}

module.exports = { collectInbox, icloudInbox, readLink };

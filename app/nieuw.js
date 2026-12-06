'use strict';
/**
 * Wat er nieuw is sinds de vorige versie. Na een update toont de app een kaartje met de punten
 * uit WIJZIGINGEN.md die bij deze versie horen. De eerste keer (nieuwe installatie) niets.
 */
const fs = require('fs');

/** Haalt de punten van één versie uit WIJZIGINGEN.md: [{ title, text }]. */
function puntenVan(md, version) {
  const blok = String(md).split(/^## /m).find(b => b.split('\n')[0].trim() === version);
  if (!blok) return [];
  return blok.split('\n').filter(l => /^- /.test(l)).map(l => {
    const m = l.match(/^- \*\*(.+?):?\*\*:?\s*(.*)$/);
    return m ? { title: m[1].replace(/:$/, ''), text: m[2] } : { title: l.slice(2).split(/[.:]/)[0], text: l.slice(2) };
  });
}

/** Onthoudt welke versie de gebruiker al gezien heeft en geeft terug wat er sindsdien nieuw is (of null). */
function nieuwSinds({ readConfig, writeConfig, version, changesFile }) {
  const c = readConfig(), vorige = c.seenVersion || c.lastVersion; // lastVersion: van de telling, voor wie bijwerkt vanaf een oudere versie
  if (c.seenVersion !== version) writeConfig({ ...readConfig(), seenVersion: version });
  if (!vorige || vorige === version) return null;
  let md = ''; try { md = fs.readFileSync(changesFile, 'utf8'); } catch { return null; }
  const items = puntenVan(md, version);
  return items.length ? { version, from: vorige, items } : null;
}

module.exports = { puntenVan, nieuwSinds };

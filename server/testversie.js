#!/usr/bin/env node
'use strict';
/**
 * Testversie: Collector in je browser met een eigen, losse testbibliotheek. Je echte bibliotheek wordt niet aangeraakt.
 *   npm run testversie            testbibliotheek in ~/Pictures/Collector Test, adres http://localhost:4318
 *   npm run testversie -- nieuw   begin met een lege testbibliotheek (een nieuwe map met datum en tijd)
 * De echte app (poort 4317) mag gewoon tegelijk open zijn.
 */
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { start } = require('./server');

const nieuw = process.argv.includes('nieuw');
const stempel = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
const library = process.env.COLLECTOR_TEST_LIBRARY || path.join(os.homedir(), 'Pictures', nieuw ? 'Collector Test ' + stempel : 'Collector Test');
const cache = path.join(os.homedir(), '.collector-test-cache', nieuw ? stempel : 'vast');
const port = Number(process.env.COLLECTOR_PORT) || 4318;

start({ library, cache, port, onInfo: () => ({ test: true }) }).then(s => {
  console.log('Testversie van Collector draait op ' + s.url);
  console.log('Testbibliotheek: ' + s.state.library.dir + ' (je echte bibliotheek blijft onaangeroerd)');
  console.log('Stoppen: ctrl+C');
  if (process.platform === 'darwin' && !process.env.COLLECTOR_NIET_OPENEN) execFile('open', [s.url], () => {});
  const stop = () => s.close().then(() => process.exit(0));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}).catch(e => {
  console.error('Starten mislukt: ' + e.message + (/EADDRINUSE/.test(e.message) ? ' (draait de testversie al? Kijk op http://localhost:' + port + ')' : ''));
  process.exit(1);
});

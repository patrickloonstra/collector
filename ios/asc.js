'use strict';
/**
 * Kleine hulp voor de App Store Connect-API, alleen in de workflow. Gebruik:
 *   node ios/asc.js check            kijkt of de sleutel werkt en wat hij mag
 * Leest APPLE_API_KEY_ID, APPLE_API_ISSUER en het pad naar de .p8 in APPLE_API_KEY_PATH. Drukt nooit de sleutel af.
 */
const crypto = require('crypto'), fs = require('fs');
const id = process.env.APPLE_API_KEY_ID, iss = process.env.APPLE_API_ISSUER, key = fs.readFileSync(process.env.APPLE_API_KEY_PATH, 'utf8');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: id, typ: 'JWT' }), body = b64({ iss, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return head + '.' + body + '.' + sig;
}
async function api(path, body) {
  const r = await fetch('https://api.appstoreconnect.apple.com' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}
const BUNDLES = [['nl.patrickloonstra.collector.ios', 'Collector iOS'], ['nl.patrickloonstra.collector.ios.share', 'Collector iOS Delen']];
async function register() {
  const have = new Set(((await api('/v1/bundleIds?limit=200&fields[bundleIds]=identifier')).j.data || []).map(d => d.attributes.identifier));
  for (const [identifier, name] of BUNDLES) {
    if (have.has(identifier)) { console.log(identifier + ': bestaat al'); continue; }
    const { status, j } = await api('/v1/bundleIds', { data: { type: 'bundleIds', attributes: { identifier, name, platform: 'IOS' } } });
    console.log(identifier + ': aanmaken ' + status + (status === 201 ? ' gelukt' : ' ' + ((j.errors || [])[0] || {}).detail));
  }
  const u = await api('/v1/users?limit=5&fields[users]=roles');
  console.log('/v1/users: ' + u.status + (u.status === 200 ? ' (sleutel heeft Admin-rechten)' : ' ' + ((u.j.errors || [])[0] || {}).detail));
}
(async () => {
  if (process.argv[2] === 'register') return register();
  console.log('Sleutel: ' + (key.includes('BEGIN PRIVATE KEY') ? 'leesbaar' : 'GEEN geldige .p8-inhoud') + ', issuer ' + (iss ? 'ingevuld' : 'LEEG'));
  for (const p of ['/v1/apps?limit=5&fields[apps]=bundleId,name', '/v1/bundleIds?limit=50&fields[bundleIds]=identifier,platform', '/v1/certificates?limit=20&fields[certificates]=certificateType,displayName', '/v1/profiles?limit=5']) {
    const { status, j } = await api(p);
    const what = p.split('?')[0];
    if (status !== 200) { console.log(what + ': ' + status + ' ' + ((j.errors || [])[0] || {}).detail); continue; }
    console.log(what + ': ' + status + ', ' + j.data.length + ' gevonden' + (j.data.length ? ': ' + j.data.map(d => Object.values(d.attributes || {}).join(' ')).join(' | ') : ''));
  }
})().catch(e => { console.log('Fout: ' + e.message); process.exit(1); });

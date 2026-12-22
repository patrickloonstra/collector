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
async function api(path) {
  const r = await fetch('https://api.appstoreconnect.apple.com' + path, { headers: { Authorization: 'Bearer ' + token() } });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}
(async () => {
  console.log('Sleutel: ' + (key.includes('BEGIN PRIVATE KEY') ? 'leesbaar' : 'GEEN geldige .p8-inhoud') + ', issuer ' + (iss ? 'ingevuld' : 'LEEG'));
  for (const p of ['/v1/apps?limit=5&fields[apps]=bundleId,name', '/v1/bundleIds?limit=50&fields[bundleIds]=identifier,platform', '/v1/certificates?limit=20&fields[certificates]=certificateType,displayName', '/v1/profiles?limit=5']) {
    const { status, j } = await api(p);
    const what = p.split('?')[0];
    if (status !== 200) { console.log(what + ': ' + status + ' ' + ((j.errors || [])[0] || {}).detail); continue; }
    console.log(what + ': ' + status + ', ' + j.data.length + ' gevonden' + (j.data.length ? ': ' + j.data.map(d => Object.values(d.attributes || {}).join(' ')).join(' | ') : ''));
  }
})().catch(e => { console.log('Fout: ' + e.message); process.exit(1); });

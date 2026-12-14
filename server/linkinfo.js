'use strict';
/**
 * Gegevens van een webpagina ophalen voor een linkkaart: titel, beschrijving, beeld, site en icoon.
 * Alleen http(s), alleen openbare adressen (niet je eigen netwerk), met een tijdslimiet en een maximale grootte.
 */
const dns = require('dns').promises;
const net = require('net');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Collector';
const fail = (status, msg) => Object.assign(new Error(msg), { status });

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return privateIp(l.slice(7));
  return l === '::1' || l === '::' || /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
}

async function checkUrl(href, allowLocal) {
  let u;
  try { u = new URL(href); } catch { throw fail(400, 'geen geldige link'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'alleen http en https');
  if (u.username || u.password) throw fail(400, 'link met wachtwoord');
  if (allowLocal) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw fail(403, 'dit adres is niet openbaar');
  let addrs = [];
  if (net.isIP(host)) addrs = [host];
  else { try { addrs = (await dns.lookup(host, { all: true })).map(a => a.address); } catch { addrs = []; } } // achter een proxy kan opzoeken mislukken; de proxy zoekt het dan zelf op
  if (addrs.some(privateIp)) throw fail(403, 'dit adres is niet openbaar');
  return u;
}

/** Ophalen met elke doorverwijzing opnieuw gecontroleerd. */
async function get(href, opts, accept) {
  const go = opts.fetch || fetch;
  let url = href;
  for (let i = 0; i < 6; i++) {
    const u = await checkUrl(url, opts.allowLocal);
    let r;
    try { r = await go(u.href, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'nl,en;q=0.8' }, signal: AbortSignal.timeout(opts.timeout || 10000) }); }
    catch (e) { throw fail(502, 'site niet bereikbaar: ' + (e.cause && e.cause.code || e.message)); }
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) { url = new URL(loc, u).href; continue; }
    return { r, url: u.href };
  }
  throw fail(502, 'te veel doorverwijzingen');
}

/** Lees hooguit `max` bytes; bij `cut` stoppen we daar gewoon (genoeg voor de kop van een pagina). */
async function readMax(r, max, cut) {
  const len = Number(r.headers.get('content-length') || 0);
  if (len > max && !cut) throw fail(413, 'te groot');
  if (!r.body) return Buffer.from(await r.arrayBuffer()).subarray(0, max);
  const parts = []; let n = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(Buffer.from(value)); n += value.length;
    if (n > max) { reader.cancel().catch(() => {}); if (!cut) throw fail(413, 'te groot'); break; }
  }
  return Buffer.concat(parts).subarray(0, max);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', eacute: 'é', euml: 'ë', iuml: 'ï' };
const decode = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] || m).replace(/\s+/g, ' ').trim();
const attrs = tag => { const o = {}; tag.replace(/([a-z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, k, v, a, b, c) => { o[k.toLowerCase()] = a ?? b ?? c ?? ''; }); return o; };

function parse(html, base) {
  const end = html.search(/<\/head>/i), head = end > 0 ? html.slice(0, end) : html;
  const meta = {}, links = [];
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]), k = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && a.content != null && !(k in meta)) meta[k] = a.content;
  }
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) links.push(attrs(m[0]));
  const abs = v => { if (!v || !String(v).trim()) return ''; try { const u = new URL(decode(v), base); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const title = decode(meta['og:title'] || meta['twitter:title'] || (t && t[1]) || '');
  const description = decode(meta['og:description'] || meta['twitter:description'] || meta.description || '');
  const imgLink = links.find(l => /(^|\s)image_src(\s|$)/i.test(l.rel || ''));
  const image = abs(meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || (imgLink && imgLink.href) || '');
  const size = l => Math.max(...String(l.sizes || '0').split(/\s+/).map(s => parseInt(s, 10) || 0));
  const icons = links.filter(l => /(^|\s)(icon|apple-touch-icon)(\s|$)/i.test(l.rel || '') && l.href).sort((a, b) => (/apple/i.test(b.rel) ? 180 : size(b)) - (/apple/i.test(a.rel) ? 180 : size(a)));
  const icon = icons.length ? abs(icons[0].href) : abs('/favicon.ico');
  const color = /^#[0-9a-f]{3,8}$/i.test((meta['theme-color'] || '').trim()) ? meta['theme-color'].trim() : '';
  const site = decode(meta['og:site_name'] || meta['application-name'] || '');
  return { title: title.slice(0, 300), description: description.slice(0, 600), image, icon, color, site: site.slice(0, 80) };
}

function charsetOf(type, buf) {
  const m = /charset=([\w-]+)/i.exec(type) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1'));
  const cs = m ? m[1].toLowerCase() : 'utf-8';
  try { return new TextDecoder(cs); } catch { return new TextDecoder('utf-8'); }
}

/** Een klein icoon als data-adres, zodat het zonder internet blijft werken. */
async function iconData(href, opts) {
  try {
    const { r } = await get(href, { ...opts, timeout: 5000 }, 'image/*');
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (!r.ok || !/^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|gif|webp)$/.test(type)) return '';
    const buf = await readMax(r, 100e3);
    return buf.length ? 'data:' + type + ';base64,' + buf.toString('base64') : '';
  } catch { return ''; }
}

/** Wat staat er achter deze link? Een beeld, of een pagina met titel, beschrijving en voorbeeldbeeld. */
async function linkInfo(href, opts = {}) {
  const { r, url } = await get(href, opts, 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5');
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type.startsWith('image/')) { r.body && r.body.cancel().catch(() => {}); return { kind: 'image', url }; }
  if (!r.ok) throw fail(502, 'site gaf ' + r.status);
  if (type && !/html|xml/.test(type)) { r.body && r.body.cancel().catch(() => {}); return { kind: 'page', url, title: '', description: '', image: '', icon: '', color: '', site: '' }; }
  const buf = await readMax(r, 1.5e6, true);
  const info = parse(charsetOf(r.headers.get('content-type') || '', buf).decode(buf), url);
  info.icon = info.icon ? await iconData(info.icon, opts) : '';
  return { kind: 'page', url, ...info };
}

/** Een beeld van internet ophalen (voorbeeldbeeld van een pagina, of een geplakte beeldlink). */
async function linkImage(href, opts = {}) {
  const { r } = await get(href, { ...opts, timeout: 20000 }, 'image/*');
  const type = (r.headers.get('content-type') || '').split(';')[0].trim();
  if (!r.ok || !type.startsWith('image/')) throw fail(502, 'geen beeld (' + r.status + ')');
  return { type, buf: await readMax(r, 20e6) };
}

module.exports = { linkInfo, linkImage, parse, privateIp };

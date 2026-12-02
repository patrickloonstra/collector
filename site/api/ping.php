<?php
// Ontvangt de anonieme telling van de app (zie app/telling.js in de bronrepo) en schrijft één regel per melding weg,
// naast de webmap (een publicatie raakt die nooit). Geen IP-adres, geen user-agent: alleen wat hieronder gecontroleerd wordt.
declare(strict_types=1);
header('Content-Type: text/plain; charset=utf-8');
header('X-Robots-Tag: noindex');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); exit('alleen POST'); }
$raw = file_get_contents('php://input', false, null, 0, 4096);
$d = json_decode((string)$raw, true);
if (!is_array($d)) { http_response_code(400); exit('geen json'); }

// Proefmelding: kijkt alleen of de opslagmap bruikbaar is, en telt niets.
if (($d['proef'] ?? null) === true) {
  $map = getenv('COLLECTOR_DATA') ?: dirname(__DIR__, 3) . '/collector-data';
  if ((is_dir($map) || @mkdir($map, 0750, true)) && is_writable($map)) { http_response_code(204); exit; }
  http_response_code(500); exit('geen opslag');
}
$uuid = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/';
$versie = '/^\d{1,3}\.\d{1,3}\.\d{1,4}$/';
$soorten = ['eerste-start', 'start', 'bijgewerkt', 'open', 'stop'];
$ok = is_string($d['id'] ?? null) && preg_match($uuid, $d['id'])
  && is_string($d['sessie'] ?? null) && preg_match($uuid, $d['sessie'])
  && is_string($d['versie'] ?? null) && preg_match($versie, $d['versie'])
  && in_array($d['gebeurtenis'] ?? null, $soorten, true);
if (!$ok) { http_response_code(400); exit('onvolledig'); }

$tekst = fn($v, $max) => is_string($v) ? substr(preg_replace('/[^0-9A-Za-z._-]/', '', $v), 0, $max) : '';
$getal = fn($v) => is_int($v) || is_float($v) ? max(0, min(31536000, (int)$v)) : 0;
$regel = [
  't' => time(),
  'id' => $d['id'], 'sessie' => $d['sessie'], 'versie' => $d['versie'], 'gebeurtenis' => $d['gebeurtenis'],
  'os' => $tekst($d['os'] ?? '', 10), 'osVersie' => $tekst($d['osVersie'] ?? '', 20), 'arch' => $tekst($d['arch'] ?? '', 10),
  'open' => $getal($d['open'] ?? 0), 'voor' => $getal($d['voor'] ?? 0),
];
if (isset($d['van']) && is_string($d['van']) && preg_match($versie, $d['van'])) $regel['van'] = $d['van'];

// Naast de webmap: /var/www/vhosts/patrickloonstra.nl/collector-data (op een testmachine via COLLECTOR_DATA).
$map = getenv('COLLECTOR_DATA') ?: dirname(__DIR__, 3) . '/collector-data';
if (!is_dir($map) && !@mkdir($map, 0750, true)) { http_response_code(500); exit('geen opslag'); }
$bestand = $map . '/telling-' . gmdate('Y-m') . '.jsonl';
if (@file_put_contents($bestand, json_encode($regel, JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX) === false) { http_response_code(500); exit('niet bewaard'); }
http_response_code(204);

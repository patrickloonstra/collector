<?php
// Overzicht van de anonieme telling: hoeveel installaties, op welke versie, hoe vaak en hoe lang de app gebruikt wordt.
// Alleen met wachtwoord. De hash van het wachtwoord staat naast de webmap (collector-secrets.php, sleutel 'overzicht')
// of in api/sleutel.php (alleen een hash, staat in de privé dev-repo en blijft bij publiceren bewaard).
declare(strict_types=1);
header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
session_name('collector_overzicht');
session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS'])]);
session_start();

$geheim = dirname(__DIR__, 3) . '/collector-secrets.php';
$hash = getenv('COLLECTOR_SLEUTEL_HASH') ?: '';
if (!$hash && is_file($geheim)) { $g = include $geheim; $hash = is_array($g) ? (string)($g['overzicht'] ?? '') : ''; }
if (!$hash && is_file(__DIR__ . '/sleutel.php')) $hash = (string)(include __DIR__ . '/sleutel.php');
$e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

if (isset($_POST['uit'])) { $_SESSION = []; session_destroy(); header('Location: overzicht.php'); exit; }
$fout = '';
if (isset($_POST['wachtwoord'])) {
  if ($hash && password_verify((string)$_POST['wachtwoord'], $hash)) { session_regenerate_id(true); $_SESSION['binnen'] = true; header('Location: overzicht.php'); exit; }
  usleep(600000); $fout = $hash ? 'Dat wachtwoord klopt niet.' : 'Er is nog geen wachtwoord ingesteld.';
}
$kop = '<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Overzicht · Collector</title><link rel="icon" href="../assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="../site.css"><style>
main.ov { max-width: 980px; margin: 0 auto; padding: 40px 24px 80px; } .ov h1 { margin-bottom: 8px; } .ov h2 { font-size: 26px; margin: 48px 0 14px; }
.ov .getallen { display: flex; flex-wrap: wrap; gap: 36px; margin-top: 28px; } .ov .getallen div { min-width: 140px; } .ov .getallen b { display: block; font-size: 44px; font-weight: 400; letter-spacing: -.04em; line-height: 1; }
.ov .getallen span { font-size: 15px; color: var(--soft); } .ov table { width: 100%; border-collapse: collapse; font-size: 16px; } .ov td, .ov th { text-align: left; padding: 9px 10px 9px 0; border-bottom: 1px solid var(--line); font-weight: 400; vertical-align: top; }
.ov th { color: var(--soft); font-size: 14px; } .ov .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .ov .balk { height: 6px; background: var(--green); border-radius: 3px; min-width: 2px; } .ov .nieuw { color: var(--green); }
.ov form.in { display: flex; gap: 10px; margin-top: 24px; flex-wrap: wrap; } .ov input[type=password] { font: inherit; padding: 0 18px; height: 56px; border-radius: 999px; border: 1px solid var(--ink); background: #fffaf3; min-width: 260px; }
.ov .uit { margin-top: 56px; } .ov .uit button { background: none; border: 0; font: inherit; font-size: 15px; color: var(--soft); text-decoration: underline; cursor: pointer; padding: 0; }
</style></head><body><main class="ov">';
if (empty($_SESSION['binnen'])) {
  echo $kop, '<h1>Overzicht</h1><p class="lead">Hoeveel mensen Collector gebruiken, en op welke versie.</p>',
    '<form class="in" method="post"><input type="password" name="wachtwoord" placeholder="Wachtwoord" autocomplete="current-password" autofocus required><button class="btn dark">Bekijken</button></form>',
    $fout ? '<p class="fine" style="margin-top:14px">' . $e($fout) . '</p>' : '', '</main></body></html>';
  exit;
}

// ---- gegevens inlezen (maximaal dertien maanden) ----
$map = getenv('COLLECTOR_DATA') ?: dirname(__DIR__, 3) . '/collector-data';
$nu = time(); $dag = 86400; $rijen = [];
foreach (glob($map . '/telling-*.jsonl') ?: [] as $f) {
  if (filemtime($f) < $nu - 400 * $dag) continue;
  foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) { $r = json_decode($l, true); if (is_array($r) && isset($r['t'], $r['id'])) $rijen[] = $r; }
}
usort($rijen, fn($a, $b) => $a['t'] <=> $b['t']);
$per = []; $sessies = []; $updates = []; $dagen = []; $macos = []; $leven = [];
foreach ($rijen as $r) {
  $id = $r['id'];
  // gebruik over de hele looptijd, per installatie: welke dagen, welke sessies (met hoe lang voorop)
  $lv = $leven[$id] ?? ['dagen' => [], 'sessies' => []];
  $lv['dagen'][gmdate('Y-m-d', $r['t'])] = 1;
  $lv['sessies'][$r['sessie']] = max($lv['sessies'][$r['sessie']] ?? 0, (int)$r['voor']);
  $leven[$id] = $lv;
  $p = $per[$id] ?? ['eerst' => $r['t'], 'laatst' => 0, 'versie' => ''];
  $p['laatst'] = $r['t']; $p['versie'] = $r['versie']; $per[$id] = $p;
  if ($r['t'] >= $nu - 30 * $dag) {
    $s = $sessies[$r['sessie']] ?? ['open' => 0, 'voor' => 0];
    $s['open'] = max($s['open'], (int)$r['open']); $s['voor'] = max($s['voor'], (int)$r['voor']); $sessies[$r['sessie']] = $s;
    if ($r['gebeurtenis'] === 'bijgewerkt') { $k = ($r['van'] ?? '?') . ' → ' . $r['versie']; $updates[$k] = ($updates[$k] ?? 0) + 1; }
  }
  $d = gmdate('Y-m-d', $r['t']);
  if ($r['t'] >= $nu - 14 * $dag) { $dagen[$d]['ids'][$id] = 1; if ($r['gebeurtenis'] === 'eerste-start') $dagen[$d]['nieuw'] = ($dagen[$d]['nieuw'] ?? 0) + 1; }
  if ($r['t'] >= $nu - 30 * $dag && ($r['os'] ?? '') === 'darwin') $macos[$id] = $r['osVersie'] ?? '';
}
$actief = fn($dgn) => count(array_filter($per, fn($p) => $p['laatst'] >= $nu - $dgn * $dag));
$versies = [];
foreach ($per as $p) if ($p['laatst'] >= $nu - 30 * $dag) $versies[$p['versie']] = ($versies[$p['versie']] ?? 0) + 1;
uksort($versies, fn($a, $b) => version_compare($b, $a));
$nieuwste = array_key_first($versies);
$actief30 = array_sum($versies);
$mediaan = function (array $v) { if (!$v) return 0; sort($v); $n = count($v); return $n % 2 ? $v[intdiv($n, 2)] : intdiv($v[$n / 2 - 1] + $v[$n / 2], 2); };
$tijd = function (int $s) { if ($s < 90) return $s . ' s'; if ($s < 5400) return round($s / 60) . ' min'; return round($s / 3600, 1) . ' uur'; };
// macOS-versie uit de Darwin-kernelversie: Darwin 23 = macOS 14, 24 = 15, 25 = 26.
$mac = function (string $k) { $m = (int)$k; return $m >= 20 ? 'macOS ' . ($m >= 25 ? 26 + ($m - 25) : $m - 9) : ($k ?: 'onbekend'); };

echo $kop, '<h1>Overzicht</h1><p class="lead">Anonieme telling van Collector. Bijgewerkt ', $e(gmdate('j-n-Y H:i', $nu + 3600)), '.</p>';
echo '<div class="getallen">';
foreach ([['Installaties', count($per)], ['Vandaag gebruikt', $actief(1)], ['Afgelopen week', $actief(7)], ['Afgelopen maand', $actief30]] as [$l, $n]) echo '<div><b>', $n, '</b><span>', $e($l), '</span></div>';
echo '</div>';

echo '<h2>Op welke versie</h2><p class="fine">Installaties die de afgelopen dertig dagen zijn gebruikt, op hun laatste versie.</p><table><tr><th>Versie</th><th></th><th class="n">Aantal</th><th class="n">Deel</th></tr>';
foreach ($versies as $v => $n) { $pct = $actief30 ? round($n / $actief30 * 100) : 0;
  echo '<tr><td', $v === $nieuwste ? ' class="nieuw"' : '', '>', $e($v), $v === $nieuwste ? ' (nieuwste)' : '', '</td><td style="width:45%"><div class="balk" style="width:', $pct, '%"></div></td><td class="n">', $n, '</td><td class="n">', $pct, '%</td></tr>'; }
if (!$versies) echo '<tr><td colspan="4">Nog geen gegevens.</td></tr>';
echo '</table>';

$opens = array_column($sessies, 'open'); $voors = array_column($sessies, 'voor');
// ---- gebruik over de hele looptijd ----
$rij = [];
foreach ($per as $id => $p) { $lv = $leven[$id]; $rij[] = ['id' => substr($id, 0, 8), 'eerst' => $p['eerst'], 'laatst' => $p['laatst'], 'versie' => $p['versie'], 'starts' => count($lv['sessies']), 'dagen' => count($lv['dagen']), 'voor' => array_sum($lv['sessies'])]; }
usort($rij, fn($a, $b) => $b['laatst'] <=> $a['laatst']);
$oud = array_filter($rij, fn($x) => $x['eerst'] <= $nu - 7 * $dag);
$blijft = count(array_filter($oud, fn($x) => $x['laatst'] >= $nu - 7 * $dag));
echo '<h2>Gebruik over de hele looptijd</h2><p class="fine">Per installatie, met alleen de eerste tekens van de anonieme code.</p><div class="getallen">';
foreach ([['Keren opgestart, mediaan', $mediaan(array_column($rij, 'starts'))], ['Dagen gebruikt, mediaan', $mediaan(array_column($rij, 'dagen'))], ['Nog in gebruik na een week', $oud ? round($blijft / count($oud) * 100) . '%' : '–']] as [$l, $n]) echo '<div><b>', $e($n), '</b><span>', $e($l), '</span></div>';
echo '</div><table style="margin-top:22px"><tr><th>Code</th><th>Sinds</th><th>Laatst</th><th>Versie</th><th class="n">Keren</th><th class="n">Dagen</th><th class="n">Voorop</th></tr>';
$datum = fn($t) => date('j-n-Y', $t);
foreach (array_slice($rij, 0, 200) as $x) echo '<tr><td>', $e($x['id']), '</td><td>', $datum($x['eerst']), '</td><td>', $datum($x['laatst']), '</td><td', $x['versie'] === $nieuwste ? ' class="nieuw"' : '', '>', $e($x['versie']), '</td><td class="n">', $x['starts'], '</td><td class="n">', $x['dagen'], '</td><td class="n">', $tijd($x['voor']), '</td></tr>';
if (!$rij) echo '<tr><td colspan="7">Nog geen gegevens.</td></tr>';
echo '</table>';

// ---- downloads, zoals GitHub ze telt (een kwartier bewaard, zodat we GitHub niet bij elk bezoek vragen) ----
$cache = $map . '/downloads.json'; $rel = null;
if (is_file($cache) && filemtime($cache) > $nu - 900) $rel = json_decode((string)file_get_contents($cache), true);
if (!is_array($rel)) {
  $ctx = stream_context_create(['http' => ['header' => "User-Agent: Collector-overzicht\r\nAccept: application/vnd.github+json\r\n", 'timeout' => 6]]);
  $raw = @file_get_contents('https://api.github.com/repos/patrickloonstra/collector/releases?per_page=30', false, $ctx);
  $rel = $raw ? json_decode($raw, true) : null;
  if (is_array($rel)) { $rel = array_map(fn($r) => ['tag' => $r['tag_name'] ?? '', 'datum' => $r['published_at'] ?? '', 'assets' => array_map(fn($a) => ['naam' => $a['name'] ?? '', 'n' => (int)($a['download_count'] ?? 0)], $r['assets'] ?? [])], $rel); @file_put_contents($cache, json_encode($rel)); }
}
if (is_array($rel) && $rel) {
  echo '<h2>Downloads</h2><p class="fine">Zoals GitHub ze telt. Installatiebestand: wie Collector nieuw downloadt. Update: wat apps zelf binnenhalen om bij te werken.</p><table><tr><th>Versie</th><th>Uitgebracht</th><th class="n">Installatiebestand</th><th class="n">Update</th><th class="n">Extensie</th></tr>';
  $tot = [0, 0];
  foreach ($rel as $r) {
    $n = ['dmg' => 0, 'zip' => 0, 'ext' => 0];
    foreach ($r['assets'] as $a) { if (str_ends_with($a['naam'], '.dmg')) $n['dmg'] += $a['n']; elseif (str_starts_with($a['naam'], 'Collector-extensie')) $n['ext'] += $a['n']; elseif (str_ends_with($a['naam'], '.zip')) $n['zip'] += $a['n']; }
    $tot[0] += $n['dmg']; $tot[1] += $n['zip'];
    echo '<tr><td>', $e(ltrim($r['tag'], 'v')), '</td><td>', $r['datum'] ? date('j-n-Y', strtotime($r['datum'])) : '', '</td><td class="n">', $n['dmg'], '</td><td class="n">', $n['zip'], '</td><td class="n">', $n['ext'], '</td></tr>';
  }
  echo '<tr><td>Samen</td><td></td><td class="n">', $tot[0], '</td><td class="n">', $tot[1], '</td><td></td></tr></table>';
}

echo '<h2>Hoe lang</h2><p class="fine">Per keer dat Collector opstartte, de afgelopen dertig dagen. "Voorop" is de tijd dat het venster van Collector actief was.</p><table>',
  '<tr><td>Keren opgestart</td><td class="n">', count($sessies), '</td></tr>',
  '<tr><td>Open, mediaan</td><td class="n">', $tijd($mediaan($opens)), '</td></tr>',
  '<tr><td>Voorop, mediaan</td><td class="n">', $tijd($mediaan($voors)), '</td></tr>',
  '<tr><td>Voorop, gemiddeld</td><td class="n">', $tijd($voors ? intdiv(array_sum($voors), count($voors)) : 0), '</td></tr></table>';

echo '<h2>Per dag</h2><table><tr><th>Dag</th><th class="n">Gebruikt</th><th class="n">Nieuw</th></tr>';
for ($i = 0; $i < 14; $i++) { $d = gmdate('Y-m-d', $nu - $i * $dag); $n = isset($dagen[$d]) ? count($dagen[$d]['ids']) : 0;
  $ts = strtotime($d); echo '<tr><td>', $e(['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'][(int)date('w', $ts)] . ' ' . date('j', $ts) . ' ' . ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][(int)date('n', $ts) - 1]), '</td><td class="n">', $n, '</td><td class="n">', $dagen[$d]['nieuw'] ?? 0, '</td></tr>'; }
echo '</table>';

if ($updates) { arsort($updates); echo '<h2>Bijgewerkt</h2><p class="fine">De afgelopen dertig dagen.</p><table>';
  foreach ($updates as $k => $n) echo '<tr><td>', $e($k), '</td><td class="n">', $n, '</td></tr>'; echo '</table>'; }
if ($macos) { $tel = array_count_values(array_map($mac, $macos)); arsort($tel); echo '<h2>macOS</h2><table>';
  foreach ($tel as $k => $n) echo '<tr><td>', $e($k), '</td><td class="n">', $n, '</td></tr>'; echo '</table>'; }

echo '<form class="uit" method="post"><button name="uit" value="1">Afmelden</button></form></main></body></html>';

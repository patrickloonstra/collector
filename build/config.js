'use strict';
/**
 * Bouwinstellingen voor electron-builder. Zonder Apple-sleutels: lokaal ("ad hoc") ondertekend, zoals altijd.
 * Met een Developer ID-certificaat (CSC_LINK) wordt de app echt ondertekend, en met een App Store Connect-sleutel
 * (APPLE_API_KEY) ook door Apple gecontroleerd ("notariseren"): dan opent hij zonder waarschuwing.
 * De sleutels staan als geheimen in GitHub Actions, nooit in deze (openbare) repo.
 */
const pkg = require('../package.json');
const cfg = JSON.parse(JSON.stringify(pkg.build));
if (process.env.CSC_LINK || process.env.COLLECTOR_SIGN) {
  delete cfg.mac.identity;                       // het certificaat uit CSC_LINK gebruiken
  cfg.mac.hardenedRuntime = true;                // verplicht voor notariseren
  cfg.mac.gatekeeperAssess = false;
  cfg.mac.entitlements = 'build/entitlements.mac.plist';
  cfg.mac.entitlementsInherit = 'build/entitlements.mac.plist';
  cfg.mac.notarize = !!process.env.APPLE_API_KEY;
}
// Nightly: een aparte testapp naast de gewone. Eigen naam, eigen bundel-id (dus eigen instellingen, map en bijwerkkanaal).
if (process.env.COLLECTOR_NIGHTLY === '1') {
  cfg.appId = 'nl.patrickloonstra.collector.nightly';
  cfg.productName = 'Collector Nightly';
  cfg.extraMetadata = { ...(cfg.extraMetadata || {}), productName: 'Collector Nightly' };
  cfg.buildVersion = String(process.env.GITHUB_RUN_NUMBER || '0'); // het buildnummer: daarmee ziet de Nightly dat er een nieuwere is
  cfg.mac.icon = 'build/icon-nightly.png';
  cfg.mac.artifactName = 'Collector-Nightly.${ext}';
  cfg.dmg = { ...cfg.dmg, title: 'Collector Nightly' };
}
module.exports = cfg;

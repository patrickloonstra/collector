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
module.exports = cfg;

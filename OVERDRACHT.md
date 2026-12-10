# Overdracht (10 december 2026)

Voor de volgende sessie, in een andere app. Lees eerst `CLAUDE.md` (alles over vorm, gedrag en afspraken) en `PLANNEN.md`.

## Waar het staat

- Repo `patrickloonstra/collector`, branch `claude/loving-sagan-smtcgt`. Nog niet samengevoegd met `main`.
- Laatste release: **0.1.17** (Electron), op GitHub Releases. De app werkt zichzelf bij vanaf daar.
- Website: `dev.patrickloonstra.nl/collector` (repo `patrickloonstra/dev`, map `collector/`). Nog niet bijgewerkt: noemt nog € 9, dat moet eruit.

## Wat de volgende sessie doet

1. **Apple Developer-account** (net aangevraagd, misschien nog in behandeling bij Apple).
2. **De huidige app certificeren.** Alles is voorbereid. Zet in GitHub (Settings > Secrets and variables > Actions):
   - `CSC_LINK`: het Developer ID Application-certificaat als .p12, base64.
   - `CSC_KEY_PASSWORD`: het wachtwoord van die .p12.
   - `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8`: een App Store Connect API-sleutel.
   Verhoog dan de versie (0.1.18) en push. De workflow ondertekent, notariseert en controleert met `spctl` en `stapler` (`build/config.js`, `build/entitlements.mac.plist`).
3. **Onderzoeken: een Swift-app.** Dat is opnieuw bouwen, geen omzetting. Wat moet blijven:
   - De bibliotheek is een gewone map: `Beelden/`, `Prullenbak/`, `collector.json` (zie `server/library.js`). Bestaande bibliotheken moeten blijven werken.
   - Nooit iets definitief wissen; weggooien gaat naar `Prullenbak/`.
   - Een lokale motor op 127.0.0.1:4317 voor de browserextensie (`extension/`) en de MCP-server (`mcp/server.js`), met de Origin-controle en de kop `X-Collector`.
   - Zelf bijwerken via GitHub Releases (`app/updater.js`), de anonieme telling (`app/telling.js`), het logboek.
   - Niet in de Mac App Store (de sandbox botst met de vrije map, het bijwerken, de motor en de MCP-server).
   - Vorm en gedrag: de interface in `ui/` is de referentie. Probeer hem met `node docs/maak-lokale-demo.js <map> demo.html`.

## Nog open, los van Swift

- Website bijwerken en publiceren (prijs eruit, schermopname, Wat is er nieuw).
- Voorbeeldbeelden kiezen (Patrick), museumlijst nalopen (`ui/voorbeelden-musea.json`).
- Mail aan Good Monday.
- Branch samenvoegen met `main`.

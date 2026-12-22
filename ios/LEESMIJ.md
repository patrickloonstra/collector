# Collector voor iPhone

Alleen verzamelen. Deel een foto, beeld of link en kies Collector. Het komt in een map die je zelf kiest (bijvoorbeeld in iCloud Drive). Collector op de Mac haalt die map leeg en zet alles in je bibliotheek (Instellingen > Inbox van je iPhone). Er gaat niets via een server van ons.

## Nu al testen, zonder deze app

1. Mac: Collector Nightly > Instellingen > Inbox van je iPhone > Gebruik iCloud Drive. Dat maakt de map `iCloud Drive/Collector Inbox`.
2. iPhone: deel een foto of link > Bewaar in Bestanden > iCloud Drive > Collector Inbox.
3. Binnen een halve minuut staat het in Collector op de Mac.

## De app zelf

- Code: `Collector/` (het scherm om een map te kiezen), `Share/` (het deelmenu), `Shared/Inbox.swift` (schrijven naar de map, wachtrij als de map even weg is).
- Project maken: `brew install xcodegen`, dan `cd ios && xcodegen`, dan `Collector.xcodeproj` openen in Xcode.
- Op je eigen iPhone: in Xcode bij beide targets je team kiezen (Signing & Capabilities), iPhone aansluiten, Run.
- De workflow `iPhone-app bouwen` controleert na elke wijziging dat hij compileert (simulator, zonder ondertekening).

## Naar TestFlight (nog te doen, eenmalig)

1. developer.apple.com > Identifiers: App Group `group.nl.patrickloonstra.collector`, App ID's `nl.patrickloonstra.collector.ios` en `nl.patrickloonstra.collector.ios.share`, allebei met die App Group.
2. App Store Connect: nieuwe app met bundel-id `nl.patrickloonstra.collector.ios`.
3. Team-ID als GitHub-variabele `APPLE_TEAM_ID`. Daarna kan de workflow met de bestaande App Store Connect-sleutel bouwen en uploaden.

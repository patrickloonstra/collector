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

## Naar TestFlight

De workflow `iPhone-app bouwen` doet dit zelf (job `testflight`), met de geheimen die de Mac-app al heeft: het Team-ID komt uit het Developer ID-certificaat, en met de App Store Connect-sleutel maakt Xcode de App ID's, de App Group, het certificaat en de profielen aan.

Eenmalig met de hand, nadat de workflow één keer heeft gedraaid (dan bestaat de bundel-id):

1. appstoreconnect.apple.com > Apps > plus > Nieuwe app. Platform iOS, bundel-id `nl.patrickloonstra.collector.ios`, SKU bijvoorbeeld `collector-ios`. De naam moet uniek zijn in de App Store; "Collector" is waarschijnlijk bezet, kies dan bijvoorbeeld "Collector, beeldreferenties".
2. Draai de workflow opnieuw (Actions > iPhone-app bouwen > Re-run). De build verschijnt na een paar minuten in TestFlight.
3. TestFlight > Interne testers: voeg jezelf toe. Op de iPhone: app TestFlight installeren en Collector installeren.

Lukt het aanmaken van de profielen niet, dan heeft de App Store Connect-sleutel waarschijnlijk te weinig rechten (nodig: Admin of App Manager met toegang tot certificaten).

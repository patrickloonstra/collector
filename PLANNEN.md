# Plannen

Wat er nog komt, in gewone taal. Eerst lanceren we de huidige versie bij de abonnees van Good Monday; daarna komt er
elke maand iets nieuws bij, zodat zichtbaar is dat Collector leeft. Bovenaan wat het eerst komt.

## Beta en ritme (vanaf december 2026)

- **Beta-basis: versie 0.1.17** (tag en release `v0.1.17`). Die staat bij de lezers van Good Monday en wordt echt gebruikt. Alles daarna vergelijken we met deze versie.
- **Elke twee weken een release**, in logische stappen, met een update in Good Monday over hoe het met de app gaat.
- Eerst testen in **Collector Nightly** (aparte app, na elke push nieuw, download bij de release `nightly` op GitHub), pas daarna versie verhogen en uitbrengen.

Stappen:
1. **Links plakken als kaart** (gebouwd, nog niet uitgebracht): een link kopiëren en ⌘V in Collector geeft een kaart met voorbeeldbeeld, titel, site en beschrijving. Een link naar een beeld wordt een echt beeld. Test: `node test/links.js`.
2. **Kleuren plakken** (gebouwd, nog niet uitgebracht): een hexcode plakken geeft een kleurkaart, meerdere codes samen een kleurcombinatie.
3. **GIF's spelen af** (gebouwd, nog niet uitgebracht).
4. **Canvas zoomen, collectie als canvas, PDF** (gebouwd, nog niet uitgebracht): ver uitzoomen op Canvas (eiland in lege ruimte), een collectie opent als canvas waarop je beelden verplaatst en schaalt, en Exporteer als PDF geeft één A4 met de hele collectie.
5. **Verzamelen met je iPhone** (gebouwd, nog niet uitgebracht): Instellingen > Inbox van je iPhone op de Mac, en de iPhone-app (`ios/`, alleen delen naar Collector). Data staat in een map die de gebruiker zelf kiest (standaard iCloud Drive), nooit op onze server. Nog te doen: App ID's en App Group aanmaken, TestFlight. Later, als betaald extra: back-up op Cloudflare R2 (ongeveer 1,5 dollarcent per GB per maand, downloaden gratis).
6. Nog te kiezen.

## Volgende sessie: Swift-app en certificeren (december 2026, zie ook OVERDRACHT.md)

Stand van zaken bij de overdracht:

- Laatste uitgebrachte versie: **0.1.17** (Electron), gebouwd op branch `claude/loving-sagan-smtcgt`. Die branch is nog niet samengevoegd met `main`.
- Patrick heeft een **Apple Developer-account** genomen. Wellicht moet die nog goedgekeurd worden.
- **Ondertekenen en notariseren van de huidige Electron-app** is al voorbereid: zet de GitHub-geheimen `CSC_LINK`, `CSC_KEY_PASSWORD` (Developer ID Application-certificaat als .p12, base64) en `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8` (App Store Connect-sleutel) in de repo. Dan doet de workflow de rest (`build/config.js`, `build/entitlements.mac.plist`).
- **Plan:** onderzoeken of Collector een echte Swift-app wordt. Uitgangspunten die blijven: de bibliotheek is een gewone map (`Beelden/`, `Prullenbak/`, `collector.json`), nooit iets definitief wissen, de browserextensie en de MCP-server praten met een lokale motor op 127.0.0.1:4317, de app werkt zichzelf bij via GitHub-releases. Bewust niet in de Mac App Store (sandbox). De interface in `ui/` is de referentie voor vorm en gedrag; `CLAUDE.md` beschrijft alles.
- Open: website bijwerken (noemt nog € 9; prijs moet eruit), voorbeeldbeelden kiezen, Good Monday-mail.

## Eerst: lancering

- [ ] Versie uitbrengen met wat er nu klaarstaat (⌘Z, ⌘1/2/3, het nieuwe logo, de melding bij bestanden die niet kunnen, de anonieme telling).
- [ ] Wachtwoord van het overzicht (`dev.patrickloonstra.nl/collector/api/overzicht.php`) bewaren in een wachtwoordkluis.
- [ ] Na een week in het overzicht kijken: hoeveel installaties, en hoeveel op de nieuwste versie.
- [ ] Mailtje naar Good Monday: link naar de website, korte uitleg, gratis (de basis blijft gratis).
- [ ] **Voor Patrick:** voorbeeldbeelden voor de demo en de website zelf uitzoeken (eigen of rechtenvrij), met maker en bron erbij.
- [ ] **Voor Patrick:** de museumvoorbeelden in `ui/voorbeelden-musea.json` nalopen en zelf kiezen welke erin blijven.

### Tien aanbevelingen voor de versie voor Good Monday (na vergelijking met Atlas, mymind, GatherOS en Snapwell)

1. [ ] Openen zonder gedoe: Apple Developer-account en notariseren, anders een uitleg met schermafbeeldingen direct onder de downloadknop.
2. [x] Een hele map erin slepen (nu wordt een map niet herkend): alle beelden uit de map en submappen komen erin. Atlas en Snapwell beginnen met "neem mee wat je al hebt".
3. [x] De eerste start niet leeg: kiezen tussen een map binnenhalen, voorbeeldbeelden, of meteen beginnen met slepen.
4. [ ] Feiten in één oogopslag op de website, zoals Snapwell: wat het kost, geen account, waar je beelden staan, wat er anoniem geteld wordt, welke macOS (vanaf macOS 11, Apple-chip).
5. [x] Prijs of cadeau helder (gratis; de basisversie blijft altijd gratis): als het een kerstcadeau is, dan gratis voor lezers van Good Monday, zonder de nu niet afgedwongen proefperiode.
6. [x] "Nieuw in deze versie" na een update: een kaartje linksonder met de punten uit `WIJZIGINGEN.md` van die versie (`app/nieuw.js`), en een link naar Wat is er nieuw.
7. [x] Feedback sturen vanuit de app: "Stuur een idee" staat altijd rechtsonder (en in Instellingen), naar de contactpagina.
8. [x] Zoeken op kleur in de zijbalk onder "Kleur": de kleuren uit je eigen beelden, gedempt tot je er een kiest.
9. [x] Draaien in de snelle weergave: R of de knop naast plus en min. Het bestand wordt echt gedraaid, het origineel gaat naar de prullenbak.
10. [ ] Bewijs op de website: drie korte reacties van ontwerpers. Pas als die er echt zijn.

## Daarna, ongeveer één ding per maand

- [ ] **Maker en bron vanuit de browserextensie.** Elk beeld heeft nu een veld Maker naast Bron. De extensie moet die zelf invullen waar de pagina het zegt (auteur, `og:site_name`, credits op Behance, Dribbble, Are.na, musea).
- [ ] **Herontdek als diavoorstelling.** De knop Herontdek rechtsboven speelt willekeurige beelden achter elkaar af, schermvullend, rustig overvloeiend. Spatie pauzeert, pijltjes vooruit en terug, L geeft een hartje, Esc stopt. Oudere en vergeten beelden komen vaker langs.
- [ ] **Delen op socials, goed.** Polaroid, verhaal en PDF bestaan al. Wens: de maten die Instagram, LinkedIn en Pinterest echt gebruiken (1080×1350, 1080×1920, 1200×627, 1000×1500), een subtiele vermelding van Collector, en delen via het deelmenu van de Mac in plaats van eerst bewaren.
- [x] **GIF's die bewegen.** Een GIF speelt vanzelf af op het canvas, in Timeline en in de snelle weergave (niet bij "minder beweging").
- [ ] **Video's toevoegen.** Korte filmpjes (MP4, MOV) bewaren als referentie, met een stilstaand beeld op het canvas dat speelt als je erover beweegt. Nu krijg je een melding dat video nog niet kan.
- [ ] **Optimaliseren, uitgebreider.** Er is al "Ruimte besparen" in Instellingen (grote JPG's en PNG's worden WebP, maximaal 3200 px aan de langste kant). Wens: zelf kiezen hoe groot (volledige resolutie is niet nodig), JPG en PNG kunnen houden in plaats van WebP, en vooraf zien hoeveel het scheelt.
- [ ] **Inzoomen, overal.** In de snelle weergave (spatie) kan het al. Ook op het canvas en in het infovenster inzoomen tot op de pixel, zodat een kleinere opslag geen gemis is.
- [ ] ⌘Z ook voor collecties en tags, met ⇧⌘Z om opnieuw te doen.
- [ ] Logo en accentkleur: kiezen of het oranje van het logo ook de accentkleur van de website en de app wordt.

## Ideeën voor later (groter)

Besluit (december 2026): eerst focus op het product. Uitnodigen bouwen we pas als we in het overzicht zien dat mensen Collector uit zichzelf doorsturen. Een betaalde versie komt daarna, waarschijnlijk met een back-up van je collectie op onze eigen hosting.

- [ ] **Betaalde versie: back-up van je collectie.** Je bibliotheek (beelden, collecties, tags) automatisch versleuteld bewaard op onze server, terug te zetten op een andere Mac. De gratis versie blijft volledig bruikbaar; je eigen map is en blijft je eerste back-up.

- [ ] **Merch in de app.** Collector-spullen (poster, tas, notitieboek met het logo of het krabbelpatroon) te bestellen vanuit de app, bijvoorbeeld via een print-on-demand dienst. Rustig aanbieden, niet als reclame.
- [ ] **Minder standaard ontwerp.** Meer eigen karakter in de app, zoals de foto-deel-app van Retro dat doet: eigen vormen, kleuren en details in plaats van gangbare knoppen en panelen.
- [ ] **Anderen uitnodigen.** Iedereen krijgt een eigen uitnodigingslink; bij 7 mensen die Collector via jouw link gaan gebruiken krijg je een jaar Pro (of iets vergelijkbaars). Vraagt een centrale database (kan in SQLite op de eigen hosting, zoals de Bouwtool al doet) en een idee van wat "Pro" is.

## Opruimen in de repo

- [ ] De werkbranch `claude/loving-sagan-smtcgt` samenvoegen met `main`, en daarna alleen nog vanaf `main` uitbrengen.
- [ ] De website (nu op `dev.patrickloonstra.nl/collector`) naar een eigen adres, en de telling daarheen meeverhuizen (`PING_URL` in `app/telling.js`).

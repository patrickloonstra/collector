# Plannen

Wat er nog komt, in gewone taal. Eerst lanceren we de huidige versie bij de abonnees van Good Monday; daarna komt er
elke maand iets nieuws bij, zodat zichtbaar is dat Collector leeft. Bovenaan wat het eerst komt.

## Eerst: lancering

- [ ] Versie uitbrengen met wat er nu klaarstaat (⌘Z, ⌘1/2/3, het nieuwe logo, de melding bij bestanden die niet kunnen, de anonieme telling).
- [ ] Wachtwoord van het overzicht (`dev.patrickloonstra.nl/collector/api/overzicht.php`) bewaren in een wachtwoordkluis.
- [ ] Na een week in het overzicht kijken: hoeveel installaties, en hoeveel op de nieuwste versie.
- [ ] Mailtje naar Good Monday: link naar de website, korte uitleg, de 7 dagen proberen.

### Tien aanbevelingen voor de versie voor Good Monday (na vergelijking met Atlas, mymind, GatherOS en Snapwell)

1. [ ] Openen zonder gedoe: Apple Developer-account en notariseren, anders een uitleg met schermafbeeldingen direct onder de downloadknop.
2. [x] Een hele map erin slepen (nu wordt een map niet herkend): alle beelden uit de map en submappen komen erin. Atlas en Snapwell beginnen met "neem mee wat je al hebt".
3. [x] De eerste start niet leeg: kiezen tussen een map binnenhalen, voorbeeldbeelden, of meteen beginnen met slepen.
4. [ ] Feiten in één oogopslag op de website, zoals Snapwell: wat het kost, geen account, waar je beelden staan, wat er anoniem geteld wordt, welke macOS (vanaf macOS 11, Apple-chip).
5. [x] Prijs of cadeau helder (gratis; de basisversie blijft altijd gratis): als het een kerstcadeau is, dan gratis voor lezers van Good Monday, zonder de nu niet afgedwongen proefperiode.
6. [ ] "Nieuw in deze versie" na een update, als kaartje in de app met een link naar Wat is er nieuw. Laat zien dat Collector leeft.
7. [ ] Feedback sturen vanuit de app (Help-menu en Instellingen): een mailtje met versie en macOS al ingevuld.
8. [ ] Zoeken op kleur zichtbaar maken (nu alleen via ⌘K); alle vier de concurrenten zetten zoeken op kleur of beschrijving voorop.
9. [ ] Roteren (kwartslag draaien), klein en voelt als een gemis als het ontbreekt.
10. [ ] Bewijs op de website: drie korte reacties van ontwerpers die de lokale demo of een testversie gebruikten, naast de schermopname.

## Daarna, ongeveer één ding per maand

- [ ] **Roteren.** Een beeld dat verkeerd om is binnengekomen een kwartslag draaien (toets R of in het infovenster). Het bestand zelf blijft onaangeroerd; de draaiing wordt bij het beeld bewaard, net als tags.
- [ ] **Herontdek als diavoorstelling.** De knop Herontdek rechtsboven speelt willekeurige beelden achter elkaar af, schermvullend, rustig overvloeiend. Spatie pauzeert, pijltjes vooruit en terug, L geeft een hartje, Esc stopt. Oudere en vergeten beelden komen vaker langs.
- [ ] **Delen op socials, goed.** Polaroid, verhaal en PDF bestaan al. Wens: de maten die Instagram, LinkedIn en Pinterest echt gebruiken (1080×1350, 1080×1920, 1200×627, 1000×1500), een subtiele vermelding van Collector, en delen via het deelmenu van de Mac in plaats van eerst bewaren.
- [ ] **GIF's die bewegen.** Nu bewaart Collector een GIF als stilstaand beeld. Hij moet ook bewegen op het canvas en in de snelle weergave.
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

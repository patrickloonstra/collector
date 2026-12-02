# Plannen

Wat er nog komt, in gewone taal. Eerst lanceren we de huidige versie bij de abonnees van Good Monday; daarna komt er
elke maand iets nieuws bij, zodat zichtbaar is dat Collector leeft. Bovenaan wat het eerst komt.

## Eerst: lancering

- [ ] Versie uitbrengen met wat er nu klaarstaat (⌘Z, ⌘1/2/3, het nieuwe logo, de melding bij bestanden die niet kunnen, de anonieme telling).
- [ ] Wachtwoord van het overzicht (`dev.patrickloonstra.nl/collector/api/overzicht.php`) bewaren in een wachtwoordkluis.
- [ ] Na een week in het overzicht kijken: hoeveel installaties, en hoeveel op de nieuwste versie.
- [ ] Mailtje naar Good Monday: link naar de website, korte uitleg, de 7 dagen proberen.

## Daarna, ongeveer één ding per maand

- [ ] **GIF's die bewegen.** Nu bewaart Collector een GIF als stilstaand beeld. Hij moet ook bewegen op het canvas en in de snelle weergave.
- [ ] **Video's toevoegen.** Korte filmpjes (MP4, MOV) bewaren als referentie, met een stilstaand beeld op het canvas dat speelt als je erover beweegt. Nu krijg je een melding dat video nog niet kan.
- [ ] **Optimaliseren, uitgebreider.** Er is al "Ruimte besparen" in Instellingen (grote JPG's en PNG's worden WebP, maximaal 3200 px aan de langste kant). Wens: zelf kiezen hoe groot (volledige resolutie is niet nodig), JPG en PNG kunnen houden in plaats van WebP, en vooraf zien hoeveel het scheelt.
- [ ] **Inzoomen, overal.** In de snelle weergave (spatie) kan het al. Ook op het canvas en in het infovenster inzoomen tot op de pixel, zodat een kleinere opslag geen gemis is.
- [ ] ⌘Z ook voor collecties en tags, met ⇧⌘Z om opnieuw te doen.
- [ ] Logo en accentkleur: kiezen of het oranje van het logo ook de accentkleur van de website en de app wordt.

## Opruimen in de repo

- [ ] De werkbranch `claude/loving-sagan-smtcgt` samenvoegen met `main`, en daarna alleen nog vanaf `main` uitbrengen.
- [ ] De website (nu op `dev.patrickloonstra.nl/collector`) naar een eigen adres, en de telling daarheen meeverhuizen (`PING_URL` in `app/telling.js`).

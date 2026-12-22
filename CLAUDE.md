# Collector

Mac-app (Electron) voor beeldreferenties. De gebruiker is ontwerper, geen ontwikkelaar: schrijf uitleg in gewoon Nederlands.

**Antwoorden in dit project: kort, als een holbewoner.** Alleen wat er gedaan is, wat de gebruiker moet doen en de open vraag. Korte zinnen, geen inleiding, geen herhaling, geen citaten of mentoren. Nederlands, zonder gedachtestreepjes. Wil de gebruiker uitleg, dan zegt die "deep".

## Uitgangspunten

- **Bestanden blijven gewone bestanden.** De bibliotheek is een map (`Beelden/`, `Prullenbak/`, `collector.json`), standaard `~/Pictures/Collector`, verplaatsbaar naar bijvoorbeeld een NAS. Zie `server/library.js`.
- **Nooit iets definitief wissen.** Verwijderen verplaatst naar `Prullenbak/`. Bestaande bestanden worden nooit overschreven (dubbele naam krijgt een volgnummer).
- **Afgeleide data hoort niet in de bibliotheekmap** maar in de cache (miniaturen, AI-vingerafdrukken). Een netwerkschijf mag traag of weg zijn.
- **De motor luistert alleen op 127.0.0.1** en weigert verzoeken van andere websites (Origin-controle plus de kop `X-Collector`).
- **Geen bouwstap voor de interface.** `ui/` is gewone HTML, CSS en JavaScript. `ui/app.js` kiest zelf de opslag: `HttpDB` in de app, `IdbDB` in een losse browser.
- **Vormgeving:** Atlas (atlasformac.com) is de basis. Rustig, bijna kleurloos, zwevende balk onderin. Onderin drie weergaven met Engelse namen: **Canvas** (de drijvende wand, `wall`), **Timeline** (het raster, per dag met een kopje dat bovenaan blijft plakken) en **Collections**.

## Testen

- **Testversie voor de gebruiker:** `npm run testversie` start Collector in de browser op http://localhost:4318 met een eigen testbibliotheek (`~/Pictures/Collector Test`, cache in `~/.collector-test-cache`) en een rood TEST-label. De echte app en bibliotheek blijven onaangeroerd en mogen tegelijk open zijn. `npm run testversie -- nieuw` begint met een lege testbibliotheek. Laat nieuw werk hiermee testen vóór een release.

- `node test/telling.js` test de anonieme telling, app-kant en serverkant samen (php nodig).

- `node test/mcp.js` test de MCP-server (geen extra afhankelijkheden).
- `node test/inbox.js` test de inbox-map (iPhone naar Mac): beelden, links, wat blijft staan, Instellingen (Playwright met browsers nodig).
- `node test/links.js` test linkkaarten en kleurkaarten (plakken) met een nepwebsite op deze computer (Playwright met browsers nodig).
- `node test/run.js` test motor en interface in een echte browser (Playwright met browsers nodig; gebruikt `test/fixtures/`).
- `node test/extension.js` test de extensie samen met de motor (Playwright met browsers nodig, poort 4317 moet vrij zijn).
- `node test/app.js` test de echte app-schil via het venster: bestanden kiezen, slepen, instellingen, logboek. Op Linux met `xvfb-run -a`. Met `COLLECTOR_APP_BIN=<pad naar Collector>` test hij de gebouwde app; de workflow doet dat op de Mac.
- `node test/ui.js` test de vorm: ontdekwand, sneltoetsen L en C, verzamelbak, zijbalk (Playwright met browsers nodig). Met `SHOTS=<map>` bewaart hij schermafbeeldingen; bekijk die na elke wijziging aan de vormgeving.
- `node test/update-mac.js <pad naar Collector.app>` test het bijwerken van oud naar nieuw; draait alleen op macOS (in de workflow).
- Zelftest van de app: `COLLECTOR_SMOKE=1 COLLECTOR_LIBRARY=<tijdelijke map> COLLECTOR_USERDATA=<tijdelijke map> npx electron .` voegt één beeld toe en controleert of het bestand in de map staat. De workflow doet dit op een echte Mac met de gebouwde app.

## Vorm

- De app opent in **Canvas** (in de code nog `wall`/Ontdek: een eindeloze, drijvende wand, `wall*` in `ui/app.js`), niet in een lijst. Timeline (het raster) is de tweede keuze. De wand heeft geen kolommen: beelden liggen vrij verspreid op een vlak dat zich herhaalt, elk in een eigen maat (`wallDims`). `wallRelax` duwt overlappende beelden uit elkaar; na invoegen of weghalen alleen in de buurt (`wall.near`). De volgorde loopt van het midden naar buiten: bij Nieuwste eerst ligt het nieuwste beeld midden op het scherm.
- Sneltoetsen op het beeld onder de muis (of het geopende beeld): L love, C collect (naar de verzamelbak linksonder, `bak*`: dicht een waaier van de laatste zeven; open alle kaarten op een rij, door te scrollen, de kaart onder de muis popt op zoals het Dock; klikken toont het beeld groot, nooit weghalen: dat gebeurt in de collectie), X weggooien naar de prullenbak (het beeld krimpt weg en de rest schuift op, `shrinkAway`, `wallRemove`), spatie voorbeeld. Verder F volledig scherm, H herontdekken, ⌘K snelmenu, ⌘Z zet het laatst weggegooide terug op dezelfde plek (`undoStack`, `rememberTrash`, `undoTrash`; roep `rememberTrash` aan bij elke nieuwe manier van weggooien), ⌘1/⌘2/⌘3 wisselen tussen Canvas, Timeline en Collections. Die sneltoets staat onderin bij de knop tot de gebruiker hem één keer gebruikt (`modeKeys` in de instellingen, `modeKeyHints`), daarna alleen bij aanwijzen.
- Zoeken op kleur staat in de zijbalk onder "Kleur" (`sideColors`): de meest voorkomende kleuren uit de eigen beelden, gedempt (geen felle kleuren, wens van de gebruiker); de gekozen kleur in volle kleur. Ook in het snelmenu.
- Tijdfilter in de zijbalk onder "Wanneer" (`state.when`, `WHEN`, `inWhen`): afgelopen week, maand of jaar, aan en uit met één klik; werkt samen met de andere filters.
- Beweging hoort erbij, maar respecteer `prefers-reduced-motion` (`calm`).
- Elke start: een kort openingsscherm (logo, naam, getypte begroeting in een willekeurige taal, krabbelpatroon) dat naar beneden wegveegt. Alleen de allereerste keer volgt de uitleg in drie stappen (`onboarded` in de app-instellingen).
- De gegevens van een beeld staan in een zwevend, inklapbaar venster rechts, nooit vastgeklikt aan de rand. Op het canvas opent het bij één klik.
- Het venster heeft geen titelbalk. Linksonder staan alleen Instellingen en een plus (toevoegen). Status, opslag, back-up, versie en extensie staan in Instellingen.
- De hoofdhandeling is beelden erin slepen; knoppen daarvoor blijven klein.
- Meldingen (update, aanbieding, nieuws) zijn gestapelde kaartjes linksonder (`notes*`), weg te klikken en terug te lezen in Instellingen > Nieuws. Nieuws komt uit `site/nieuws.json` op de website; links mogen alleen naar patrickloonstra.nl wijzen.
- **Linkkaarten** (`addUrl`, `addRichLink`, `linkCard`, motor `server/linkinfo.js`, routes `linkinfo` en `linkimage`): een geplakte of gesleepte link wordt een kaart met voorbeeldbeeld (`preview`, opgeslagen als miniatuur in de cache), titel, `site`, `desc`, `icon` (klein data-adres) en `color`. Een link naar een beeld wordt een echt beeld. De motor haalt alleen http(s) van openbare adressen op (controleert elke doorverwijzing, tijdslimiet, maximale grootte); tests zetten `linkAllowLocal` (of `COLLECTOR_LINK_LOCAL=1` bij `npm run serve`). In een losse browser zonder motor blijft het een eenvoudige kaart.
- **Kleuren** (`hexList`, `addColor`, `colorCard`): geplakte tekst die alleen uit hexcodes bestaat (`#F5A800`, `f5a800, #fe6100`, één per regel) wordt een kleurkaart (`type: 'color'`, `colors`); meerdere codes samen zijn één kleurcombinatie. `palette` krijgt dezelfde kleuren, dus zoeken op kleur en de zijbalk werken mee. Codes aanpassen in het infovenster (veld Kleuren).
- **Inbox van je iPhone** (`server/inbox.js`, route `inbox`, `pullInbox`, Instellingen): een map die de gebruiker zelf kiest (standaard voorstel `iCloud Drive/Collector Inbox`, bewaard als `inbox` in de bibliotheek). Collector haalt hem elke 15 seconden en bij focus leeg: beelden verhuizen naar `Beelden/` (met titel en notitie uit `<beeld>.collector.json`), linkbestanden (`.webloc`, `.url`, `.txt` met één adres, `.collector.json` van de iPhone-app) worden kaarten en gaan zelf naar `Prullenbak/`; andere bestanden blijven staan en Collector zegt dat. Geen server van ons: de gebruiker bepaalt waar de data staat. Op de iPhone werkt het nu al met Delen > Bewaar in Bestanden; de iPhone-app (`ios/`) schrijft in dezelfde vorm.
- Rechtsklik op een beeld geeft een ruim menu om het aan een collectie toe te voegen (`itemMenu`).
- Een collectie opent standaard als canvas (`colView`; `view: 'grid'` is Timeline): beelden oppakken, verplaatsen, schalen (hoekje), zoomen. De grote Canvas (⌘1) kan alleen scrollen en zoomen (`wallZoomAt`, `wall.k`, Ctrl/⌘ + scrollen, knijpen, + en −); past het hele vlak in beeld, dan ligt het als een eiland in lege ruimte (`wall.isle`, elk beeld één keer) en veert het terug naar het midden.
- **Exporteer als PDF** (`exportColPdf`, knop in de collectie): één A4 (liggend als de collectie breder is) met de hele collectie zoals hij op het canvas ligt, de naam bovenaan en "Gemaakt met Collector" onderaan.
- Delen (`openShare`, `drawPolaroid`) maakt van een collectie een polaroid of een verhaal. Alles wordt in de app zelf getekend; de PDF is met de hand opgebouwd (`buildPdf`), zonder bibliotheek. (`sharePdf`, de oude PDF met voorblad, bestaat nog maar zit niet meer in Delen.)
- **Anonieme telling** (`app/telling.js`, server `site/api/ping.php`, overzicht `site/api/overzicht.php`): een willekeurige installatiecode, sessiecode, versie, macOS-versie, chip, gebeurtenis (eerste-start, start, bijgewerkt met `van`, open elk kwartier, stop) en hoe lang de app open en voorop is. Nooit beelden, namen, mappen, zoektermen of wat iemand in de app doet; de server bewaart geen IP-adres en weigert andere velden. Uit te zetten in Instellingen > Anoniem meetellen (`telling` in de app-instellingen). Alleen in de gebouwde app (of met `COLLECTOR_PING_URL`); tests zetten `COLLECTOR_NO_PING=1` of sturen naar een eigen adres. Gegevens staan naast de webmap in `collector-data/` (één `.jsonl` per maand). Het overzicht vraagt een wachtwoord; de hash staat in `api/sleutel.php` in de dev-repo (blijft bewaard via `.keep-on-publish`) of in `collector-secrets.php` naast de webmap. Test: `node test/telling.js` (php nodig). Voeg nooit iets toe aan de telling zonder het hier en op de website (Vragen) te noemen.
- Bestanden die geen beeld zijn (video, PDF, ...) worden niet stil overgeslagen: `tellUnsupported` zegt welke en waarom.
- Geen AI die beelden naar buiten stuurt. Ordenen met AI loopt via de MCP-server (`mcp/server.js`) en de assistent van de gebruiker zelf; de gebruiker zet dat aan in Instellingen > AI-assistent (kijken en ordenen apart, standaard uit; bewaard als `mcp` in de bibliotheek en afgedwongen door de motor in `server/server.js`). De uitleg is `openAssistantHelp`. **Nog niet openbaar:** de instelling verschijnt pas na `mcp` in het snelmenu, en website, README en wijzigingenlijst noemen de functie niet. De gebruiker kondigt haar later apart aan.
- Dubbele beelden (`dupGroups`, `dupIndex`, `cleanDups`): elk beeld krijgt een vingerafdruk van het bestand (`hash`, SHA-256 van het bestand bij toevoegen) en van wat er te zien is (`ph`). Hetzelfde bestand opnieuw toevoegen wordt overgeslagen; wat al dubbel is staat in de zijbalk onder "Dubbele beelden" met een driehoekje. Opruimen gaat altijd naar de prullenbak.
- Eén bibliotheek: er is geen kiezer meer. Onderin de zijbalk staan "Instellingen" (voluit) en de plus. De code voor meer bibliotheken bestaat nog; wisselen kan alleen via het snelmenu als er meer dan één is.
- Weggooien gaat uit als een oude beeldbuis: eerst een streep in de kleuren van het beeld, dan een punt (`shrinkAway`). Prullenbak legen laat alles nog even opploppen (`popAway`). Iets in een collectie zetten laat die collectie in de zijbalk opveren (`colPulse`).
- Geluid (`sfx`): heel zachte, ronde geluidjes (alleen sinustonen, geen ruis; de gebruiker wil ze subtiel, anders liever uit), in de app gemaakt met Web Audio (geen bestanden): add, remove (beeldbuis), collect, like, empty. Uit te zetten in Instellingen > Geluid (`state.sound`); ook in de webversie en de losse demo standaard aan (de browser laat pas geluid horen na de eerste klik of toets).
- Love geeft een rimpeling over het beeld (`ripple`) en een hartje; de golf loopt door naar de beelden eromheen en dooft uit met de afstand (`dropWave`).
- Een nieuw beeld landt op de wand waar je het loslaat (`afterAdd(items, at)` > `wallInsert`), anders midden in beeld; de buren schuiven opzij. Het komt er als een rimpeling in te liggen (`ripple(id, { arrive: true })`). Weggooien (`wallDrop`) laat de buren naar het gat drijven. In het raster scrolt de lijst naar het nieuwe beeld. Op de wand niet eerst naar een andere plek scrollen: dat wilde de gebruiker uitdrukkelijk niet.
- Snelle weergave (spatie) kan inzoomen (`qlZoomInit`): wiel of knijpen op de plek van de muis, slepen, plus en min onderin, 0 terug. R (of de knop naast plus en min) draait een kwartslag; bij het verlaten wordt het bestand echt gedraaid (`saveRotation`, via `replaceFull`), het origineel gaat naar `Prullenbak/`. Alleen JPG, PNG en WebP.
- Elk beeld heeft naast Bron een veld **Maker** (`it.maker`, alleen bewaard als het is ingevuld). Museumvoorbeelden vullen het in; de browserextensie moet dat later ook doen.
- "Stuur een idee" staat altijd rechtsonder (`#idea`), naar de contactpagina.
- Na een update toont de app één kaartje "Nieuw in Collector x" met de punten uit `WIJZIGINGEN.md` van die versie (`app/nieuw.js`, `seenVersion` in de app-instellingen; `WIJZIGINGEN.md` gaat mee in de app). Schrijf de punten dus als `- **Korte titel:** uitleg`.
- Openen voelt als inzoomen (`sink`, `unsink`, `flyFrom`, `.main.sink`): bij spatie of groot openen groeit het beeld uit zijn plek naar het midden en schuift de hele collectie zacht naar je toe (schaal vanuit dat beeld), onscherp en wat donkerder. Sluiten gaat andersom. Niet bij `prefers-reduced-motion`.
- Het updatekaartje zegt "Er staat een update voor je klaar" met één zin (`updSummary`): de gewone zin direct onder `## versie` in `WIJZIGINGEN.md` (die komt in de release-toelichting). Zet daar dus altijd één zin met het belangrijkste.
- Het lege scherm is bewust kaal: één grote zin en drie knoppen, geen uitleg eronder.
- Soort beeld (`renderSoort`, keuzelijst `#soort` naast sorteren): filtert op de soorten uit `AI_LABELS` die het lokale beeldmodel als tag zet.
- GIF's spelen vanzelf af (`isGif` in `thumbEl`): eerst de stilstaande miniatuur, dan het echte bestand. Niet bij `prefers-reduced-motion`.
- Ruimte besparen (`optimizeAll`) zet grote JPG's en PNG's om naar WebP; het origineel verhuist naar `Prullenbak/`.

## Beeldmerk en README

- Logo: een C van 18 vlakke segmenten, van geel (`#F5A800`-achtig) naar oranje (`#FE6100`), uit het Figma-bestand "Collector" (frame "C / G — Sunset spokes (light)", node 6:2). Los logo: `ui/assets/logo.svg`. App-icoon: dat logo op een wit afgerond vlak, `build/icon.svg` (bron), `build/icon.png` (1024 px, gerenderd uit de svg) en `ui/assets/icon.svg` (app, splash, website, favicon). Teken het logo nooit na; neem de paden uit Figma over. Krabbelpatroon in donkergroen (`#062b1e`): `build/krabbels.js`.
- `node build/dmg-background.js` tekent de achtergrond van het installatievenster opnieuw.
- `python3 docs/maak-voorbeelden.py <map>` en daarna `node docs/maak-media.js <map>` (kop) en `node docs/maak-screencast.js <map>` (schermopname voor website en README) maken de beelden opnieuw. `maak-media.js` maakt ook een oudere gif; draai `maak-screencast.js` daarna, zodat de README de nieuwe gif heeft. Doe dat na een zichtbare wijziging aan de vorm. Gebruik in de openbare repo alleen eigen voorbeeldbeelden, nooit werk van anderen.

## Wat we niet doen in de vormgeving

De gebruiker is ontwerper en herkent standaardoplossingen meteen. Vermijd in de app en op de website:

- één woord in een kop cursief of in een andere letter zetten als accent;
- kleine labels in hoofdletters met extra letterafstand boven koppen, velden of blokken;
- rijen identieke kaartjes met een kopje en twee regels tekst;
- genummerde bolletjes, nepvensters met drie stippen, knoppen die bij aanwijzen omhoog zweven, schaduwen en glas waar een lijn volstaat;
- korte slagzinnen in twee delen ("Een gewone map. Meer niet.") en koppen die iets beloven in plaats van benoemen.

Schrijf koppen als gewone zinnen of gewone namen. App én website gebruiken één lettertype voor alles: **Funnel Display** (variabel, 300 tot 800, vrij te gebruiken; `ui/assets/fonts/` en `site/fonts/`). Ook de begroeting, de polaroid en het verhaal. Schuifjes zijn een dunne lijn met een wit bolletje met een even dikke rand. De website volgt op verzoek van de gebruiker de stijl van hey.pi.ai: crème achtergrond (`#FAF3EA`), bijna zwarte tekst, donkergroen, grote rustige koppen in normale dikte, ronde donkere knoppen, en één letter voor alles (Funnel Display, net als de app).

## Valkuilen die al eens misgingen

- **Noem een map in `userData` nooit `cache`.** macOS maakt geen verschil tussen hoofd- en kleine letters, en Chromium beheert zelf `Cache` en maakt die leeg. Onze map heet daarom `Collector-miniaturen`.
- **Een test die zelf een server speelt mag niet blokkerend wachten** (`spawnSync`), anders kan hij niet antwoorden en hangt de app.
- **De cache mag altijd verdwenen zijn.** Maak mappen aan vlak voor je erin schrijft of leest.

- **Fouten horen in het logboek** (`collector.log` in `userData`, te openen via Help > Toon logboek). De gebruiker kan geen terminal lezen; vraag om het logboek.

## Plannen

Wat er later komt (GIF en video, uitgebreider optimaliseren, overal inzoomen, ...) staat in `PLANNEN.md`. Werk die bij als er iets af is of bijkomt.

## Uitbrengen

Elke push bouwt en test de app via GitHub Actions op een Mac (Apple Silicon, bewust geen Intel-versie). Een release komt er alleen als de versie in `package.json` nog niet is uitgebracht: verhoog voor elke release het laatste cijfer (0.1.1, 0.1.2, ...), ook in `package-lock.json`, en zet bovenaan `WIJZIGINGEN.md` wat er nieuw is, in gewone taal. De release bevat `Collector-<versie>.dmg` (eerste installatie), `Collector-<versie>.zip` (waarmee de app zichzelf bijwerkt, zie `app/updater.js`) en de extensie.

De repo is openbaar, en dat moet zo blijven: de app leest de lijst met releases zonder in te loggen om zichzelf bij te werken. Zet dus nooit geheimen in deze repo. Ondertekenen: `build/config.js` kiest. Zonder Apple-geheimen is de app alleen lokaal ("ad hoc") ondertekend (`build/adhoc-sign.js`) en moet de gebruiker hem de eerste keer via Systeeminstellingen > Privacy en beveiliging openen. Met de GitHub-geheimen `CSC_LINK` en `CSC_KEY_PASSWORD` (Developer ID Application-certificaat, .p12 als base64) en `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8` (App Store Connect-sleutel) wordt hij echt ondertekend en genotariseerd (verharde runtime, `build/entitlements.mac.plist`) en opent hij zonder waarschuwing; de workflow controleert dat met `spctl` en `stapler`. De gebruiker heeft besloten tot een Developer-account (december 2026). Bewust niet in de Mac App Store: de sandbox botst met de vrije bibliotheekmap, de eigen bijwerkfunctie, de lokale motor voor de extensie en de MCP-server.

## Twee apps: Collector en Collector Nightly

- **Collector** (stabiel) is wat iedereen downloadt (`releases/latest`). Alleen een nieuwe versie in `package.json` geeft een release.
- **Collector Nightly** is de testapp van de gebruiker met nieuw werk. Elke push bouwt hem opnieuw (tweede job in de workflow, `COLLECTOR_NIGHTLY=1`) en zet hem bij de voorlopige release `nightly` (`Collector-Nightly.dmg`, `.zip`). Volledig gescheiden: eigen naam en bundel-id (`nl.patrickloonstra.collector.nightly`), donkergroen icoon met sterren, een nachtlucht (`build/icon-nightly.svg`/`.png` en `ui/assets/icon-nightly.svg` voor splash, favicon en Instellingen; zelfde logo), eigen instellingen (`userData` "Collector Nightly"), eigen bibliotheek (`~/Pictures/Collector Nightly`), poort 4318 (de extensie praat alleen met de gewone app op 4317), label "Nightly" bovenin, geen anonieme telling. Hij werkt zichzelf bij via de release `nightly` op buildnummer (`checkNightly` in `app/updater.js`, `CFBundleVersion` = buildnummer). De gewone app slaat voorlopige releases over en ziet de Nightly nooit.
- Nieuw werk: eerst in de Nightly laten testen, daarna versie verhogen voor een echte release.

## De website

De landingspagina met demo staat op `dev.patrickloonstra.nl/collector` (repo `patrickloonstra/dev`, map `collector/`). De bron staat hier in `site/`; op dev staat alleen het resultaat.

- Bouwen: `python3 docs/maak-voorbeelden.py <map>` en dan `node site/bouw.js <doelmap> <map>`. Zet de inhoud van de doelmap in `collector/` van de dev-repo en push daar naar `main`.
- De kop van de landingspagina is een collectie die je doorscrolt (`site/kop.js`, `.kop` in `site/site.css`): de voorbeeldbeelden van de demo liggen vrij verspreid zoals op het canvas, scrollen schuift erdoorheen terwijl de naam Collector in het midden blijft staan, slepen kan met de muis, en zonder iets te doen drijft het. Beelden achter de tekst en het menu worden bijna doorzichtig.
- Op de landingspagina staat geen interactieve demo maar een schermopname van de huidige versie (`docs/collector.mp4`, poster `docs/collector.jpg`). Maak die opnieuw met `node docs/maak-screencast.js <map met voorbeeldbeelden>` na elke zichtbare wijziging; het script neemt de echte app op met een getekende muis, onderschriften en de ingedrukte toets, en maakt ook `docs/collector.gif` voor de README.
- **Losse demo om lokaal te proberen**, zonder app te bouwen of iets te publiceren: `node docs/maak-lokale-demo.js <map met voorbeeldbeelden> <bestand.html>` maakt één HTML-bestand met alles erin (interface, letter, logo, voorbeeldbeelden in `window.COLLECTOR_DEMO_BEELDEN`). Dubbelklikken opent hem. Geeft de browser geen opslag, dan werkt hij in het geheugen (`MemDB`). Gebruik dit om ongepubliceerd werk te laten zien.
- De demo (`demo/`) bestaat nog: de echte interface uit `ui/` met `data-demo` (eigen voorbeeldbeelden, geen AI-model). Hij wordt gebruikt voor de speeltuin en levert de beelden voor de kop, maar staat niet meer op de pagina.
- Speeltuin: `demo/?speeltuin` toont een paneel om de wand live af te stellen (`tune`, `TUNE_DEF`, `initSpeeltuin`): bedekt, maatverschil, drijven, deinen, rimpeling, zoekeffect (alleen treffers, magneet, licht) en scrolleffect (ademen, meerekken). Bewaard in de browser; "Kopieer" geeft de waarden. De app zelf gebruikt `TUNE_DEF`: neem gekozen waarden daar over.
- "Wat is er nieuw" wordt gemaakt uit `WIJZIGINGEN.md`. Bouw en publiceer de website dus opnieuw na elke release.
- `site/nieuws.json` is de lijst met meldingen die de app toont (aanbieding, nieuws). Leeg is `[]`.
- Prijs: in de app staat niets over prijs of betalen (wens van de gebruiker, december 2026): dit is eerst een gratis versie om te zien of mensen het gebruiken. De website mag zeggen dat het gratis is; de basisversie blijft altijd gratis. Betaalde extra's later, waarschijnlijk een back-up van de collectie op onze server. Ideeën komen binnen via "Stuur een idee" (contactpagina) op de website en in Instellingen.
- Voorbeelden uit musea (`addMuseumSamples`, lijst `ui/voorbeelden-musea.json`): 24 rechtenvrije werken (Rijksmuseum, Art Institute of Chicago, Cleveland Museum of Art; Mondriaan, Kandinsky, Klee, Hokusai, Lebeau, Thorn Prikker ...). In de app haalt de motor ze op (`/api/museum`, alleen van de museumadressen in `MUSEA`, via Electron `net` zodat de proxy van de Mac gevolgd wordt); in de webversie direct, zonder Cleveland (geen CORS). Elk beeld krijgt maker, titel, jaar, museum en de bronpagina. Zonder internet: de getekende voorbeelden (`addSamples`).
- Een map erin slepen of kiezen (`readDropped`, `addFolder`, `#folder`): alle beelden uit de map en submappen komen erin, samen in een collectie met de naam van de map; andere bestanden worden geteld en overgeslagen. De eerste start (stap 3 van de uitleg) en het lege scherm bieden: Map kiezen, Bestanden kiezen, Voorbeelden uit musea.

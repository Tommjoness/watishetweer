# Open-Meteo: CI zonder live aanroepen, beschikbaarheid buiten CI

Sinds 20 november 2026 doet GitHub Actions geen live aanroepen meer naar Open-Meteo. Open-Meteo (Patrick Zippenfenig, ticket #235915) bevestigde dat IP-adressen bij misbruik agressief worden geblokkeerd en beperkt, en vroeg om in CI mocktests te gebruiken in plaats van live API-aanroepen. GitHub-runners delen hun IP-adressen met veel andere gebruikers.

## Wat CI nu doet

- **Deterministische fixtures.** Browserchecks tegen preview en productie laden de echte site. Voor `*.open-meteo.com` (forecast, luchtkwaliteit, geocoding, hoogte) krijgen ze een contractgetrouw antwoord van `scripts/openmeteo-fixture.js`. Dat antwoord wordt opgebouwd uit de aanvraag van de pagina zelf: dezelfde velden, lengtes en tijdzone, één vaste UTC-offset, poolnacht en 24 uur daglicht zoals Open-Meteo ze levert, en HTTP 400 bij een onbekend veld. De bestaande controles (bronwaarheid, SHA, layout, toegankelijkheid, prestaties van de eigen site) blijven ongewijzigd.
- **Bewaker (fase B, december 2026).** Iedere CI-job die bouwt, test of een browser start (27 jobs), laadt `scripts/ci/geen-live-openmeteo.cjs` via `NODE_OPTIONS` in de `env:` van de job (`--require=./scripts/ci/geen-live-openmeteo.cjs`).
  - Niet via `$GITHUB_ENV`: GitHub weigert `NODE_OPTIONS` daar (`Can't store NODE_OPTIONS output parameter`). Van 20 november tot december 2026 was de bewaker daardoor alleen actief in stappen met een eigen `NODE_OPTIONS`.
  - De checkout-stap zet `NODE_OPTIONS` leeg, omdat het bewakerbestand daar nog niet bestaat. Iedere stap die `node`, `npm` of `npx` draait, heeft een id `bewaakt_…` en geen eigen `working-directory` (het pad is relatief). Een stap die alleen `node -v` draait, telt niet: dan laadt Node geen preload.
  - **Activeringsbewijs.** Ieder proces schrijft bij het laden één regel `{kanaal:"actief"}` met versie, SHA-256 van de bewaker, nonce, run, poging, job en stap (`GITHUB_ACTION`). Kan dat niet, dan eindigt het proces met exitcode 1.
  - **Blokkeren.** Node: `dns.lookup`, `dns.resolve…`/`dns.Resolver`, `fetch`, `http(s)`; `net`/`tls`/`http2` lopen via `dns.lookup`. Kindprocessen zonder de bewaker in `NODE_OPTIONS` krijgen hem alsnog (vastgelegd als informatie; de afsluitende controle is de enige uitzondering). Chromium krijgt een resolverregel (samengevoegd met een bestaande `--host-resolver-rules`). Iedere browsercontext krijgt een vangnetroute (herkenning op de geparste URL, ook een hostnaam met afsluitende punt; na `unrouteAll()` direct opnieuw geregistreerd), en een `route.continue()`/`route.fetch()`/`route.fallback()` van een test met als doel Open-Meteo (ook via de optie `url` vanuit een route voor een andere host) wordt preventief afgebroken (ook in WebKit). Playwright wordt ook herkend na een ESM-import (`import {chromium} from "playwright"`). Een WebSocket naar Open-Meteo vanuit een pagina of frame wordt preventief gesloten (code 1008, vóór iedere verbinding; Playwright `routeWebSocket`, in alle engines), ook als een eigen WebSocket-route van een test `connectToServer()` aanroept. Een WebSocket vanuit een worker is niet gedekt (restrisico R6).
  - **Beginstap `bewaker_start`.** Direct na de checkout: zet logpad en een nonce per job, en legt nonce, starttijd, de SHA-256 van de bewaker en het logpad vast als **step outputs** (niet te wijzigen door latere stappen).
  - **Canarie (`bewaakt_canarie`).** Voorlaatste stap (`if: !cancelled()`): `scripts/ci/geen-live-openmeteo-canarie.cjs` bewijst per kanaal (Node, en in de Playwright-container ook Chromium en WebKit, elk met `fetch` én WebSocket) dat de bewaker blokkeert én zelf vastlegt. Hij gebruikt alleen de sentinel `canarie.open-meteo.invalid` (RFC 6761, nooit resolveerbaar). Ook bij een (gedeeltelijk) defecte bewaker ontstaat dus nooit verkeer naar Open-Meteo; hooguit een DNS-vraag voor een `.invalid`-naam (restpunt R5). Zonder geladen bewaker doet hij geen enkele netwerkaanroep.
  - **Controle (fail-closed).** Laatste stap (`if: always()`, `NODE_OPTIONS` leeg, logpad uit de step output van `bewaker_start`: in een containerjob is `${{ runner.temp }}` het hostpad, niet het pad in de container): `geen-live-openmeteo-controle.js` met `geen-live-openmeteo-log.cjs`. Faalt bij een poging, en bij ieder ontbrekend, leeg, ongeldig of onvolledig log; een regel van een andere run, poging of job; een ander nonce of een tijd vóór de jobstart (verouderd bewijs); een andere bewakerhash; een ontbrekende of ongeldige stappencontext; een uitgevoerde bewaakte stap zonder activering; en een ontbrekende of mislukte canarie. Een ontbrekend log telt dus niet meer als "geen poging".
  - De productiejob met secrets laadt de bewaker alleen op de buildstap (`bewaakt_build`) en de canarie, niet in de job-env; `bewaker_start` schrijft daar alleen step outputs.
- **Previewjobs (`workflow_run`).** `cloudflare-preview-deploy.yml` draait altijd in de versie van `main`, met de PR-code in de werkmap. De drie jobs met PR-code laden bewaker, canarie en controle daarom niet uit de PR maar uit **`.vertrouwd`**: een tweede checkout van `github.sha` (de `main`-head bij de trigger), sparse, zonder credentials.
  - `bewaker_start` (tekst uit `main`, voert geen PR-bestand uit, draait vóór de eerste stap met PR-code) controleert dat `.vertrouwd` exact `github.sha` is, legt de SHA-256 van de vertrouwde bestanden vast als step output en doet een heuristische voorscan van de PR op het wissen of overschrijven van `NODE_OPTIONS`. Alleen de eigen negatieve test van de bewaker (`scripts/ci/geen-live-openmeteo.test.js`, draait in geen previewjob) is daarvan uitgezonderd; de bewakertest voert de voorscan letterlijk uit op de eigen boom en op proefbestanden, zodat een vals alarm of een te brede uitzondering vóór de merge opvalt.
  - Iedere bewaakte stap, de canarie en de controle beginnen met `sha256sum -c` tegen die step output.
  - Gevolg: de compatibiliteit tussen oude en nieuwe PR-scripts speelt hier niet meer. Wijzigingen aan deze workflow werken pas na de merge.
- **Hostblokkade.** Er is geen blokkade op hostniveau (`/etc/hosts`): die faalde in de container met `--user 1001` (geen `sudo`) en liet WebKit-tests met een consolecontrole falen op de bewuste `preconnect` naar `api.open-meteo.com`. Fase B voert haar niet opnieuw in.
- **Productiesmokes vóór een merge toetsen.** `production-smoke.yml` en `release-recovery-production.yml` draaien alleen op `main` (push, schedule). Een wijziging in hun CI-bedrading toets je vóór de merge met een handmatige run op de PR-branch met de invoer `productie_sha` = de huidige `main`-head. De eerste stap weigert iedere andere waarde, en zonder invoer buiten `main`; de smokes eisen daarna exact die SHA live. Push en schedule gebruiken ongewijzigd `github.sha`. Deze workflows hebben geen secrets en lezen productie alleen.
- **Contracttests.** `scripts/ci/geen-live-openmeteo.test.js` toetst zonder ooit providerverkeer te kunnen veroorzaken:
  - alle gedragsproeven gebruiken de sentinel `*.open-meteo.invalid`; de herkenning van echte hosts is een pure functie;
  - ieder proefproces laadt vóór de bewaker een onafhankelijke isolatielaag (`scripts/ci/netwerk-isolatie-proef.cjs`), die alles buiten loopback weigert en vastlegt; ook bij een defecte bewaker;
  - proefbrowsers krijgen een eigen catch-all resolverregel (Chromium) en een opnameproxy (`scripts/ci/opname-proxy.cjs`) als enige uitgang. Die proxy is een aanvullende waarneming, geen isolatiebewijs;
  - WebKit is verplicht in de Playwright-container.

  De test eist ook het workflowcontract hierboven, met mutatietests. Proeven met **echte** Open-Meteo-hostnamen staan in `scripts/ci/geen-live-openmeteo-e2e.js` en draaien alleen in een netwerknamespace zonder route naar buiten (stap `bewaakt_isolatie_e2e` van de test-job: `sudo unshare --net`, loopback, daarna terug naar de runnergebruiker). Zonder aantoonbare isolatie stopt die proef vóór de eerste aanroep. De Playwright-container ondersteunt geen netwerknamespace (`unshare: Operation not permitted`); daar alleen de sentinel. `scripts/history-fixture-synthetisch.test.js` toetst het fixturecontract.

### Wat fase B belooft, en wat niet

Fase B voorkomt in CI iedere **HTTP/API-aanvraag** naar Open-Meteo vanuit Node-processen (22 en 24), vanuit pagina's, frames en dedicated workers in Chromium en WebKit (Firefox wordt niet gestart), en vanuit service workers in Chromium. In Node en Chromium worden ook **DNS** en **TCP/TLS** voorkomen. Voor HTTP vanuit een service worker in **WebKit** wordt geen preventie beloofd: dat is het open acceptatiepunt OA1 hieronder. Fase B is **geen** volledige blokkade van al het Open-Meteo-netwerkverkeer. Restpunten:

| # | Restpunt | Laag |
|---|---|---|
| R1 | WebKit-preconnect en -dns-prefetch naar `api.open-meteo.com` op pagina's met de hint (homepage, `/weer/…`) | DNS + TCP/TLS, geen HTTP |
| R2 | `pull_request`-jobs: workflow, bewaker en controle komen uit de PR zelf. Er is geen technische bescherming tegen kwaadwillende PR-code; de garantie loopt via review en vereiste checks | vertrouwensmodel |
| R3 | Previewjobs: kwaadwillende PR-code kan tijdens de run patches ongedaan maken, `.vertrouwd` racen (tussen hashcontrole en gebruik), `NODE_OPTIONS` in een shellopdracht leegmaken, via `$GITHUB_PATH` een ander `node` laten starten, via `$GITHUB_ENV` andere omgevingswaarden zetten of het log vervalsen. Step outputs authenticeren geen log dat dezelfde code kan schrijven. De voorscan is heuristisch. De PR-browserjobs hebben het Access-servicetoken van het previewaccount in hun job-env | vertrouwensmodel |
| R4 | Hosts buiten `*.open-meteo.com`, directe IP-verbindingen, door tests zelf ingestelde proxy's (vandaag niet aanwezig) en gereedschap buiten Node (bijvoorbeeld `curl` of Python in een workflowstap; alleen een letterlijke `open-meteo.com` in een workflow wordt statisch gevangen). Het activeringsbewijs geldt per bewaakte stap (minstens één geactiveerd proces), niet per afzonderlijk proces | dekking |
| R5 | Een canarie met een defecte bewaker kan een NXDOMAIN-vraag voor `canarie.open-meteo.invalid` naar de resolver van de runner sturen | DNS, geen providerverkeer |
| R6 | **Restrisico: WebSockets vanuit een worker** (dedicated, shared of service worker). Playwright vervangt de WebSocket-klasse alleen in pagina's en frames; daar worden WebSockets naar Open-Meteo in alle engines preventief gesloten (code 1008). In Chromium houdt de resolverregel een worker-WebSocket tegen (zonder proxy, aangetoond met de pakketwaarnemer) en legt de bewaker hem vast. In **WebKit** is voor een worker-WebSocket **geen** preventie en **geen** registratie aangetoond (CI meet: niet vastgelegd); er wordt dus geen blokkade of fail-closed detectie geclaimd. Aanvullend (geen netwerkblokkade): een statische poort in `scripts/ci/geen-live-openmeteo.test.js` faalt zodra `WebSocket` voorkomt in een getrackt codebestand (broncode, buildscripts, Functions, tests; behalve de bewakerbestanden) of, als die er is, in `public/` (ook `sw.js`). Beperkingen van die poort: hij herkent alleen de letterlijke tekst `WebSocket` (niet bijvoorbeeld `self["Web"+"Socket"]` of code die tijdens het draaien van elders wordt geladen); in een schone CI-checkout bestaat `public/` nog niet als hij draait, zodat de buildoutput daar alleen via de getrackte bronbestanden is gedekt; andere protocollen (zoals WebTransport) vallen erbuiten | WebSocket (HTTP-upgrade) vanuit een worker (WebKit) |

**Open acceptatiepunt OA1 (staat los van R6): HTTP vanuit een service worker in WebKit.** CI-meting (ronde 5, head `9dd2da1`, job `checkpoint-browsers`): een `fetch` vanuit een service worker in WebKit wordt door de Playwright-routes **niet** onderschept en niet vastgelegd (de opnameproxy zag een verbinding); vanuit een dedicated worker wél (sindsdien verplicht getoetst in beide engines). Er is geen runtime-afdwinging: `serviceWorkers: "block"` standaard in WebKit zou bestaande WebKit-tests met de service worker van de site raken, en al het WebKit-verkeer via een eigen proxy is te ingrijpend. Maatregel (statisch codecontract, geen netwerkblokkade): `scripts/ci/geen-live-openmeteo.test.js` (onderdeel J2) eist dat `sw.js` (bron en `public/sw.js`) precies één fetch-handler heeft die vóór ieder gebruik uitstapt voor andere origins, dat iedere `fetch(` daarin `fetch(e.request)` of de shellinstallatie vanaf de eigen origin is, dat er geen `importScripts`, `WebSocket`, `EventSource` of absolute URL in staat, en dat iedere `serviceWorker.register(` in de getrackte code `/sw.js` registreert. Wat overblijft: een service worker die niet `sw.js` is (vandaag alleen de proef-service worker in de bewakertest zelf, met een sentinelhost), en constructies die een tekstcontract niet herkent. De bewakertest meet het WebKit-gedrag in iedere CI-run en rapporteert het. **Dit punt vraagt een afzonderlijk besluit van de eigenaar.**

## Wat uit CI is gehaald

| Was in CI | Nu |
|---|---|
| `production-smoke.js`: elk uur een live Open-Meteo-aanvraag als bronbeschikbaarheid | Uitkomst "controle niet uitgevoerd" (eerlijk: geen volledige acceptatie); de reserveroute wordt nog wel bewezen |
| `netwerkdiagnostiek.js https://api.open-meteo.com` bij een mislukte finale-releasejob | Alleen de eigen site |
| `openmeteo-daggrens-contract.js` (providercontract dagwaarden) bij iedere PR | Handmatig of periodiek buiten CI (zie hieronder) |
| Wereldwijde, finale-release- en pre-salemonitors: de exacte productie-URL live ophalen (met retries, afkoeling en pacing) en als fixture teruggeven | Dezelfde exacte URL, beantwoord met de contractgetrouwe fixture |
| Browserchecks zonder mock (week, mobiele CLS, live-performance, release-recovery, navigatie, WeatherAPI-reserve, preview-responsive, CWV, staff-audit) | Fixture voor alle Open-Meteo-hosts |

**Dekkingsverschuiving (bewust).** CI bewijst nu dat de site met een geldig Open-Meteo-antwoord goed werkt. Dat geldt voor iedere build, voor productie en voor alle 11+ locaties. CI bewijst niet meer:

- dat Open-Meteo op dit moment bereikbaar is;
- dat de live respons nog hetzelfde contract volgt;
- hoe snel Open-Meteo antwoordt.

Dat zijn providervragen. Die horen bij de monitoring hieronder.

**Nog live in GitHub Actions:** alleen `knmi-modelverificatie.yml`. Die draait per kwartaal en handmatig, en vergelijkt historische modeldata van Open-Meteo met KNMI-metingen. Het is een wetenschappelijke kwartaalcontrole en geen PR-CI-test, en een fixture kan die meting per definitie niet vervangen.

De eigenaar besloot op 20 november 2026: voorlopig ongewijzigd laten, en niet verwijderen zonder een werkend alternatief. De eerstvolgende geplande run is op 5 januari 2027. Mogelijke routes buiten gedeelde GitHub-runners, van licht naar zwaar:

| Route | Wat er nodig is | Afweging |
|---|---|---|
| A. Open-Meteo om akkoord vragen (ticket #235915) voor deze ene kwartaalrun | Eén bericht | Geen werk. Bij akkoord kan de workflow blijven; bij nee een van de routes hieronder |
| B. Handmatig lokaal draaien door de eigenaar | Node 22, de KNMI-sleutel lokaal, `DAGEN=28 UITVOER=… SAMENVATTING=… node scripts/knmi-modelverificatie.js`; de samenvatting met de hand in het resultatenissue zetten | Eigen IP, geen nieuwe infrastructuur; vergt vier keer per jaar een handeling |
| C. Self-hosted runner (eigen machine of VPS) alleen voor deze workflow | Runner installeren, `runs-on` aanpassen, secret en issuemelding blijven werken | Vast eigen IP en de automatisering blijft. Bij een openbare repository raadt GitHub self-hosted runners af; dit vraagt strikte beperking tot deze ene workflow zonder PR-trigger |
| D. Geplande Cloudflare Worker | Script porten, KNMI-sleutel als Worker-secret, uitkomst via een eigen GitHub-token naar het issue | Het meeste werk en nieuwe secrets; alleen zinvol als B en C afvallen |

Advies: eerst A. Bij een nee wordt B de standaard en C optioneel. Pas wanneer het gekozen alternatief één keer aantoonbaar heeft gewerkt, kan de geplande trigger uit de workflow.

## Monitoringstrategie buiten GitHub Actions

De eigenaar besloot op 20 november 2026: de echte beschikbaarheid van Open-Meteo wordt bewaakt door een afzonderlijke Hatchable-dienst, onafhankelijk van CI en buiten deze repository. Production-smokes blijven deterministisch. De punten hieronder zijn input voor die dienst.

**Contractvergelijking.** Een wijziging in het Open-Meteo-contract mag niet ongemerkt blijven doordat CI fixtures gebruikt. De monitoringdienst slaat daarom periodiek (bijvoorbeeld wekelijks) één echt antwoord op voor de forecast-URL die de app opbouwt, met het moment van ophalen. Daarna vergelijkt hij dat antwoord zonder netwerk met de fixture:

`WIW_ECHTE_OPENMETEO=<pad naar het opgeslagen JSON-antwoord> WIW_ECHTE_OPENMETEO_URL='<de exacte aanvraag>' WIW_ECHTE_OPENMETEO_NU=<ISO-moment van ophalen> node scripts/history-fixture-synthetisch.test.js`

Wat wordt vergeleken (`vergelijkContract` in `scripts/openmeteo-fixture.js`):
- kopvelden, tijdzone en offset;
- welke blokken en variabelen er zijn, en hun eenheden;
- lengtes, tijdformaat en tijdstap;
- waardetypes. `null` in het echte antwoord is toegestaan.

Bij een verschil faalt de vergelijking met een lijst van afwijkingen. Dan worden de fixture en de app bewust bijgewerkt. Het echte antwoord gaat niet in de repository.

1. **Echte bezoekers als primaire bron, zonder extra verzoeken.** PostHog krijgt al `weather_view_ready` (met laadduurband) en `weather_view_failed` (met fouttype). Cloudflare ziet aan de reserveroute `/api/forecast` (header `x-wiw-weather-source`) hoe vaak Open-Meteo bij bezoekers faalt. Voorstel: een alarm wanneer het aandeel `weather_view_failed` of het gebruik van de reserveroute duidelijk boven het normale niveau komt. De drempel bepalen we pas na een week meten.
2. **Eén lichte synthetische controle, vanaf een eigen, niet-gedeeld adres.** Een kleine geplande taak buiten GitHub Actions doet hooguit één minimale aanvraag per 30 tot 60 minuten, met een eigen User-Agent.
   - Een tijdelijke fout krijgt geen herhaling; een 429 wordt gerespecteerd.
   - Een melding volgt pas na drie opeenvolgende fouten.
   - Dit draait in de Hatchable-dienst (besluit eigenaar), niet in deze repository.
3. **Providercontracten periodiek.** `node scripts/openmeteo-daggrens-contract.js` (hooguit wekelijks) en de contractvergelijking hierboven draaien in de monitoringdienst of lokaal, nooit in CI. Het daggrenscontract controleert of Open-Meteo `precipitation_probability_max` berekent over de tijdstempels 00:00-23:00. De app rekent zelf met de uren 00-24 en gebruikt dat dagveld alleen als terugval. De fixture volgt hetzelfde venster en `history-fixture-synthetisch.test.js` legt dat vast. KNMI-modelverificatie blijft voorlopig ongewijzigd. Een afwijking wordt een gewone issue of PR.
4. **Scheiding blijft hard.** Monitoringscripts horen niet in `npm test` of in een workflow. De bewaker en de workflowcontrole in `geen-live-openmeteo.test.js` houden dat afgedwongen.

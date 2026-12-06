# Gesharde testketen (P3-4 / P32-B): ontwerp, manifest, bewijs en uitrol

Status: **aanvullende, niet-verplichte controle** (workflow `Shadow testketen (niet verplicht)`, jobs `shadow-*`). De vereiste checks `test`, `quality` en `checkpoint` en hun jobs (`test`, `checkpoint-npm-test`, `checkpoint-browsers`) zijn ongewijzigd. `npm test` blijft de volledige keten voor lokaal gebruik.

## Waarom
`npm test` voert 302 `node`-commando's achter elkaar uit. De jobs `test` en `checkpoint-npm-test` doen dat elk op een eigen runner, in twee verschillende browseromgevingen. Dit ontwerp haalt de wachttijd uit één runner zonder één test, assertion of kwaliteitsgate aan te passen.

## Indeling van de 302 commando's (onafhankelijk, geordend en versiegebonden manifest)
De verwachte top-level testopdrachten, exacte volgorde, aantallen en fasegrens zijn onafhankelijk en versiegebonden vastgelegd in `scripts/ci/shadow-testplan-manifest.json` (`schemaVersie: 1`, `manifestVersie: "p32-b-v1"`, `commandosSha256`) en worden nooit dynamisch of zelfbevestigend uit `package.json` afgeleid.

| Fase | Commando's | Waar |
|---|---|---|
| Bouwfase: alles tot en met het laatste muterende commando (`apply-tekstgrootte-desktop-g2d-20261125.js`, #226) | 227 (`test:prebuild`, `artifact:base`, `test:built`, `test:browser-smoke`, alle `apply-*` en tussenliggende `verify-*`, `platform-output-cleanup`, `run-prelaunch-isolated`) | één bouwjob per testfamily, in de oorspronkelijke volgorde |
| Shardfase: alles daarna (draait al tegen het definitieve artifact) | 75 (`#227` t/m `#301`) | vier shards per testfamily |

### Herleidbare delta t.o.v. eerdere ijkpunten
- Oorspronkelijke P3-4-basis (19 november 2026): **285** commando's (`213` bouw + `72` shardbaar).
- P32 read-only analyse C065 (`3cb16f5cec38395a786752efa446d29c1960e6ba`): **300** commando's (`225` bouw + `75` shardbaar, laatste mutator `apply-tekstgrootte-desktop-g2d-20261125.js`).
- Huidige P32-B-basis op `be6770d81821d8f84669f033162281e5c1133e69`: **302** commando's (`227` bouw + `75` shardbaar; exact **+2** in `test:prebuild` sinds C065):
  - `#44`: `node scripts/p29-maantekstuur.test.js` (toegevoegd in PR #677, `be6770d8`, P29/UX-15);
  - `#58`: `node scripts/p32-a-diagnostiek.test.mjs` (toegevoegd in PR #676, `932362b3`, P32-A).
- Geen verwijderingen en geen wijzigingen aan de 75 shardbare commando's of de laatste mutator. De 9 staartopdrachten zonder historische meting in `scripts/ci/test-duren.json` krijgen deterministisch de mediaan als verdelingsgewicht; meting volgt pas in een afzonderlijk geautoriseerde P32-C-proef.

De niet-muterende commando's uit de tussenfasen (`test:built`, 14 smoke-browsertests en tussenliggende `verify-*`-scripts) zijn **fase-gebonden**: tegen het definitieve artifact falen er 32 (gemeten 5 november 2026; `public/` ongewijzigd na afloop, checksum gelijk). Ze zijn geschreven voor het artifact vóór `platform-output-cleanup` (inline scripts, markers en commentaar) en blijven daarom in de oorspronkelijke volgorde in de bouwfase.

## Testfamilies en omgevingen
| Familie | Runner/omgeving | Zoals |
|---|---|---|
| `test` | `ubuntu-latest`, systeem-Chrome | job `test` |
| `checkpoint` | Playwright-container `v1.62.1-noble`, gekoppelde Chromium, WebKit beschikbaar | job `checkpoint-npm-test` |

Elke familie bouwt zelf (de bouwfase draait in de eigen omgeving), zodat de browseromgevingen gescheiden blijven. De CLS-budgetcontrole (`browser-mobile-cls-budget.test.js`), de waarschuwingsstatuscontrole (`scripts/waarschuwing-status-browser.test.js`) en de staff-audit in Chromium en WebKit staan ongewijzigd in `shadow-checkpoint-extra`, op een eigen runner na het controleren van het artifact.

## Veiligheidsmaatregelen
- **Dekking & manifest:** `scripts/ci/verifieer-dekking.js plan` bewijst vooraf fail-closed dat het plan uit `package.json` exact naar aantal, identiteit, volgorde en fasegrens overeenkomt met `scripts/ci/shadow-testplan-manifest.json`, dat elk commando precies één keer in de bouwfase of in precies één shard zit en dat er geen muterend commando in een shard zit. Ook `run-fase.js bouw` en `run-fase.js shard` weigeren te draaien bij manifestdrift en stempelen `manifestVersie` en `commandosSha256` in elk rapport. Achteraf bewijst `resultaten` dat per familie elk commando precies één keer in de verwachte volgorde met status 0 en de juiste manifestversie/hash is uitgevoerd.
- **Fail-closed aggregatie (`shadow-aggregatie`):** draait altijd; rood bij een verwachte job die ontbreekt of niet `success` is (ook `skipped` of `cancelled`), een onverwachte jobnaam, een ontbrekend, onleesbaar, dubbel of onafgerond rapport, een ontbrekende of extra shard, een afwijkende manifestversie/hash of een niet-toegewezen of verkeerd geordend commando.
- **Artifact:** precies `public/` + `.weather-runtime-source.tmp` (het enige ander bestand dat een test leest) + het manifest. De bouwjob maakt een SHA-256 per bestand en een boomhash; elke shard controleert het gedownloade artifact (ontbrekend, extra of afwijkend bestand = rood). Geen symlinks toegestaan.
- **Gevoelige gegevens:** de bouwjob scant het artifact vóór het uploaden op verboden bestandsnamen (`.env`, sleutels, `.npmrc`, `.git`, `node_modules`) en op sleutel-/tokenpatronen; een treffer blokkeert het publiceren. Het artifact bevat alleen wat ook op de site staat plus het runtime-bronsnapshot van de (publieke) repo. Retentie 1 dag. De jobs hebben `contents: read` en geen secrets.
- **Performance-isolatie:** elke runner voert steeds één commando tegelijk uit (geen parallelle tests binnen een runner).
- **Concurrency en trigger:** `concurrency: shadow-testketen` laat één shadow-run tegelijk lopen. De workflow draait bij wijzigingen aan `package.json`, `scripts/ci/**`, `.github/workflows/test-shadow.yml` of `docs/gesharde-testketen.md` en via `workflow_dispatch`.

## Als package.json verandert
Door de `package.json`-trigger en het onafhankelijke manifest faalt `verifieer-dekking.js plan` direct fail-closed bij iedere toegevoegde, verwijderde, dubbele, gewijzigde of herordende testopdracht of verschuivende fasegrens. Werk dan bewust `scripts/ci/shadow-testplan-manifest.json` (inclusief `manifestVersie`, `gebaseerdOpCommit`, `commandos`, aantallen, fasegrens en `commandosSha256`) en eventueel `scripts/ci/test-duren.json` bij; een verkeerde of verouderde duurtabel maakt shards hooguit ongelijk, nooit onjuist (elk commando blijft precies één keer).

## Uitrol (gefaseerd)
1. **P32-B:** herstel van het niet-verplichte Shadow-testplan met versiegebonden manifest, `package.json`-trigger en negatieve aggregatiedekking; geen verplichte check, geen branchregel gewijzigd.
2. **P32-C (afzonderlijk GO):** vergelijkingsmeting en beperkte shardproef naast de ongewijzigde verplichte checks.
3. **P32-D1/D2 (afzonderlijk GO per familie):** pas na bewezen pariteit en expliciet akkoord omschakelen van de vereiste checks. Niet in P32-B.

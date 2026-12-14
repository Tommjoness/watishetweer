# PR-3 / AP-2c — responsprotocol v2 (P32-A)

P32-A, C065/E74, 5 december 2026: uitsluitend vaste initdiagnostiek, betrouwbare
pogingentelling en begrensde SHA-mismatchdiagnostiek. Basis main
`3cb16f5cec38395a786752efa446d29c1960e6ba`. Geen wijziging van cadence, requests,
retries, timeouts, classifier of escalatie. Dit is één nieuwe protocolrelease;
de init- en SHA-wijzigingen blijven afzonderlijk beoordeelbaar. Historische v1-H's
worden niet gemigreerd: eerste natuurlijke v2 schedule/attempt-1-H is een nieuw
resetanker. Eerste v2-D zonder betrouwbare v2-voorgeschiedenis blijft unknown/rood;
drie bewezen opeenvolgende v2-D-vensters kunnen zelfstandig escaleren. Push,
dispatch en rerun vormen nooit de bootstrap. Hieronder blijven de oorspronkelijke
budgetafleiding en overige voorwaarden ongewijzigd gelden.

Vastgelegd vóór implementatie, 4 december 2026. Basis: main
`ee6aeeac9d0295b2f7d93a40e7701e0b10f1aea1`, het oorspronkelijke fase-2a-rapport
(AC-2.3–2.5), het integrale advies en de geaccepteerde geïsoleerde proef
`85241154473e0c52c91bb6b5ccee8ae1355c5a17`. Geen synthetische historie migreren.

## Grens en uitkomsten

Dit is een periodieke NL-responscontrole in de bestaande productiesmoke, geen
continue bewaking, actuele incidentdatabase of gegarandeerde veiligheidsalarmering.
Planning blijft `17 * * * *`, meetlocatie en requestheaders blijven gelijk.
De bestaande aanvraag wordt zonder verborgen HTTP-retry geclassificeerd met de
PR-2-validator. Het bestaande no-cache-contract vereist edge-BYPASS; HIT/MISS
voor deze sensor is geen gezonde nieuwe responsobservatie (feedcache blijft geldig). Contract-/interne fouten en onbekende diagnostiek zijn direct rood.
Eerste gezonde respons: één aanvraag. Eerste upstream-degradatie: waarschuwing en
precies twee verdere observaties, elk 60 seconden na de vorige voltooide observatie,
tenzij een harde fout of onvoldoende tijd verder meten verhindert. Laatste geldige
respons bepaalt het venster; iedere harde fout wint. D,H,D is D; D,D,H is H met
waarschuwing. Verliezende upstream-hedge naast gezonde primaire respons telt niet
als D; een interne fout in iedere bron wel. Cache-H is responsgezondheid, geen
bewijs van actuele providergezondheid. Alleen vaste codes worden gepubliceerd.

Neutraal scopeantwoord (P32-C, -052). De API geeft `dekking:false`, reden
`geen plaats-specifieke dekking`, een lege `lijst` en `plaatsSpecifiek:false` als de bron
bereikbaar is maar geen enkele waarschuwing als plaatsgebonden is bewezen
(`lib/waarschuwing-scope.cjs`). De classifier telt dit als geldige respons, uitsluitend
bij de paden compat, feedcache_vers, feedcache_stale en atom en uitsluitend als deze vier
kenmerken alle kloppen; pad geen blijft alleen geldig met reden `bron onbereikbaar`. Via
compat of feedcache is het H, via atom (kopklasse `upstream_*`) blijft het D. Iedere andere
afwijking tussen kop en body blijft `hard`, ook ontbrekend of ongeldig `plaatsSpecifiek`,
een andere reden, een niet-lege lijst, een verkeerde bron of een verkeerd land. H betekent
hier responsgezondheid: de bron is bereikbaar en de API gedraagt zich volgens ontwerp. Het
bewijst geen plaatsgebonden dekking en geen afwezigheid van waarschuwingen elders.

## Tijd, volgorde en bootstrap

T = 60 minuten uit de bestaande cron; B = 22 minuten uit de bestaande jobtimeout.
HTTP-timeout Q = 10 seconden uit de bestaande smokestap. Het nieuwe samplepad is
begrensd op drie requests en twee wachttijden: maximaal 3Q + 120 = 150 seconden
(exclusief lokale uitvoering). De jobtimeout wordt niet verhoogd. De workflowstart
uit GitHub vormt een conservatieve deadline start+B (ligt vóór de contractjobstart).
Voor twee herobservaties moeten 2(60+Q) en het resterende metadata-budget passen;
anders ontbreekt de voltooide observatie en volgt unknown/rood. API-operaties hebben
ieder Q timeout en passen afzonderlijk binnen de deadline. De bestaande voor-/nastappen
behouden hun assertions en de job blijft uiteindelijk door GitHub op B begrensd;
een lang deploymentwachtpad kan dus bewust fail-closed eindigen.

Een gepland meetvenster is het uurvak vanaf minuut 17 dat GitHub `created_at`
bevat. De observatie/publicatie moet binnen datzelfde vak vallen. Geen zelfgekozen
schedulergrace of klokcorrectie: alleen GitHub-tijden, met lokale tijd voor deadlines;
future/omgekeerde tijden worden afgewezen. Historische job-/markertijden moeten binnen
B liggen. Twee directe geplande voorgangers moeten elk precies het voorgaande uurvak
beslaan en vóór de volgende observatie zijn voltooid. Door deze vakregel kunnen twee
meetmomenten maximaal 2T uiteenliggen; dit is geen continuïteitsbewijs of detectie-SLA.
Queuevertraging wordt niet door B begrensd: overschreden vakken worden unknown.
GitHub publiceert geen oorspronkelijke cron-fire-timestamp: een pas later aangemaakte
run kan niet aan zijn bedoelde oorspronkelijke uur worden gekoppeld. De vakregel
geldt voor daadwerkelijk aangemaakte runs; nooit aangemaakte schedules zijn alleen
via zichtbare vakgaten aantoonbaar. Geen heartbeat als alle runs uitblijven.

Identiteit is repository-ID 1308747380, workflow-ID 334589964, vaste workflowpath,
main, event schedule, uniek run_id en oplopend run_number. Alleen attempt 1 telt.
Push/dispatch/rerun observeert wel de huidige respons maar telt/reset niet en kan
geen bootstrap vormen. Geen FIFO-aanname: een nieuwere geplande run maakt een oude
late run ongeschikt voor de actuele projectie. Alle events in de runlijst worden
meegenomen voor runnummercontinuïteit; pas daarna schedule selecteren. Dubbele IDs,
nummergaten, overlappende/omgekeerde meettijden en onbekende voorgangers zijn rood.
De pagina-1-grens en huidige runidentiteit worden opnieuw gelezen; verschoven
pagination of instroom tijdens de snapshot geeft conservatief unknown. De actuele
main-ref moet vóór publicatie nog gelijk zijn aan de run-SHA; geen extra live-aanvraag.

Epoch `ap2c-response-v2` is inhoudsgebonden: workflow, collector, historische lezer,
finalizer, protocol en gedeelde semantische validator moeten dezelfde Git-blob-SHA's
hebben als de huidige checkout. Historische main-commits moeten voorouder zijn van
current main-run-SHA. Relevante wijzigingen starten dus expliciet een nieuwe bootstrap;
geen impliciete compatibiliteit. Een eerste werkelijke, tijdige geplande H is een
resetanker, ook als er nog geen compatibele voorgeschiedenis bestaat. Een eerste D
zonder betrouwbare voorgeschiedenis is monitor-onbekend/rood. Drie daadwerkelijk
bewezen directe D-vensters kunnen zelfstandig escalatie bewijzen. Onbekend/hard in
het benodigde pad wordt nooit overgeslagen naar een ouder gunstig record.

P32-C (-052): het classifiercontract voor het neutrale scopeantwoord is gewijzigd. Dat
wijzigt de blob-SHA's van `scripts/waarschuwing-responscontrole.mjs` en van dit protocol.
Eerdere runs zijn daarmee niet compatibel: een D-reeks wordt niet over deze wijziging heen
voortgezet, `EPOCH`, markers en resultaatstructuur blijven gelijk. De eerste tijdige
geplande H na de merge is het resetanker; een D zonder compatibel H-anker blijft
monitor-onbekend/rood tot drie bewezen directe D-vensters.

## Register, bewijs en aanvraagbudget

Native attempt-1-stapmetadata is het register tussen runs, binnen beschikbare
GitHub-retentie; niet permanent of onafhankelijk beschikbaar. Vaste v2-markers:
observation-complete plus exact één healthy/upstream/hard/unknown success, andere
uitkomsten skipped. Geen complete bij ontbrekende/onvoltooide collector of onbetrouwbare huidige
main-/snapshot-/tijdprovenance; een losse H bij zo'n fout is geen resetanker.
Een bewezen D met uitsluitend ontbrekende voorgeschiedenis kan wel worden bewaard
voor de expliciete drie-D-bootstrap, terwijl de huidige gate onbekend/rood blijft. Markers
staan vóór de finale escalatiegate zodat derde D historisch D blijft. Andere jobs
of een latere rerun veranderen de waarneming niet. Bronclassificatie, historiebesluit
en overall CI-conclusie blijven afzonderlijk.

Maximaal twaalf geauthenticeerde metadata-GETs, één per geplande aanroep zonder retry/redirect:
1 huidige run bij start; maximaal 2 runlijstpagina's (100 records per pagina);
maximaal 2 attempt-1-joblijsten (100 jobs, volgende pagina vereist => unknown);
maximaal 2 provenance-controles per voorganger (compare/ancestry en recursive tree,
truncated => unknown); 1 herlezing huidige run; 1 herlezing eerste runlijstpagina; 1 actuele main-ref.
Dat is 1+2+2+4+1+1+1=12. K=3 vraagt hooguit twee voorgangers; 100 is GitHubs maximale
paginagrootte. Twee lijstpagina's begrenzen onverwachte push/dispatch-instroom, niet
een verondersteld maximum daarvan. Meer benodigde historie => unknown, geen groter
budget. Het budget blijft binnen de twaalf GETs van de bewezen proef en controleert het repository-corequotum uit dezelfde responses. Beschikbaar quota is niet gegarandeerd. HTTP-/quota-/schema-/tijd-/snapshotfouten zijn rood,
geen authenticatiefallback. Reruns/andere events lezen geen historische reeks.

## Rapportage en grenzen

Initialisatie heeft een afzonderlijk atomair geschreven, canoniek JSON-record,
vóór Git/fetch aangemaakt en in finally afgerond. Het record bevat alleen epoch,
een SHA-256-binding aan repository-ID, run-ID, attempt, bron-SHA, event en ref,
de gesloten INIT-code, afgerond-vlag, twee gesloten HTTP 403-velden en pogingen/HTTP-responses/geldige metadata
(elk 0 of 1, onderling consistent). Maximaal 1024 bytes; de eigen canonieke
schrijver blijft onder 512 bytes. Extra/dubbele velden, een andere binding/epoch,
onafgeronde/corrupte/te grote registratie of een symlink zijn onbetrouwbaar.
Het record is diagnostiek, nooit zelfstandig historische provenance.

De poging wordt vóór fetch geregistreerd. Kan dat niet, dan vindt de fetch niet
plaats en is nul alleen bij een alsnog geldige finally-registratie aantoonbaar.
Een procesonderbreking of falende finally-write geeft een onbekende telling,
geen fictieve nul. Een poging bewijst geen ontvangst door GitHub; een ontvangen
HTTP-response is nog geen geldige metadataresponse. De init telt metadata pas als
geldig nadat ook de run-/lokale identiteit en actualiteit zijn gevalideerd. INIT_OK vereist 1/1/1 én
een geldige bijbehorende context én een geslaagde initiestap uit de native
stappencontext; een oud OK-record na een gefaalde/ontbrekende initiestap is
onbetrouwbaar. Iedere andere code laat context buiten gebruik.
Ontbrekende context betekent geen verdere metadata-GETs, unknown/rood en geen H.
Bij onbetrouwbare registratie wordt één initpoging conservatief gereserveerd,
terwijl de summary het totaal als onbekend toont. Geen extra budget of retry.

INIT-codes staan als gesloten allowlist in waarschuwing-monitor.mjs; onbekende
excepties krijgen INIT_INTERNAL. Gitstderr, Error.message/stack, HTTP-body,
credentials en vrije headers/URL's worden niet overgenomen. Ook het inlezen van
init/contextbestanden levert geen ruwe fouttekst op. Een initcode beschrijft de
vastgestelde faalfase, geen retrospectief bewezen oorzaak van run47472787937.

P35-A registreert alleen bij de bestaande HTTP 403-response twee aanvullende
aanwijzingen. `quotum403` is `core_nul` bij resource `core`, een positief en
veilig geheel limietgetal en exact restquotum nul. `retryAfter403` is
`aanwezig` wanneer die header aanwezig is. Beide velden zijn anders
`onbekend`. Aanwezigheid van Retry-After is geen bevestiging van een
specifiek weigeringstype. Waarden van headers en body worden niet opgeslagen.
De bestaande initcode, rode gate en het aanvraagbudget blijven gelden.

P35-A wijzigt de blob-SHA's van de metadata-lezer, finalizer en dit protocol.
Initrecords van vóór P35-A missen de twee verplichte velden. De bestaande
provenancecontrole maakt eerdere protocolblobs onverenigbaar aan de grens,
ook al behouden EPOCH en markers hun v2-namen. Een tijdige nieuwe natuurlijke
H geeft reeks 0. Een D zonder compatibele voorgeschiedenis blijft rood, met
de bestaande mogelijkheid om drie directe bewezen nieuwe D-vensters te tellen.

SHA-diagnostiek gebruikt uitsluitend reeds opgehaalde statische responses. Een
mismatch blijft hard rood. Alleen vaste route-ID, verwachte/waargenomen SHA of
ontbreekt/ongeldig, HTTP-status, meettijd en cf-cache-status/age uit gesloten
waardeformats worden gemeld. Bij uitgeput pollbudget hoogstens tien records,
eenmaal; geen nieuwe poll of request. Pollcadans, totale pogingen en latere
onafhankelijke routeasserties blijven behouden. De oude cutoveroorzaak blijft
onbewezen. P32-B/Shadow, sharding, gates en productiegedrag vallen buiten P32-A.

Summary toont epoch, responsklasse/cachecontext, sampleaantal, tijd, bijdrage ja/nee,
bootstrap/reset/reeksbewijs, monitorstatus en gate. H na D heet opnieuw gezond
waargenomen; providerstatus blijft onbekend. Geen claim dat een storing onafgebroken
was. Annotation/summary is aangemaakt bewijs; melding ontvangen blijft onbewezen.
Afzonderlijke lichte monitoring, detectie-/hersteleisen en afleverbewijs blijven een
later eigenaarbesluit. Landlookup- en extra-Atom-metingen blijven afzonderlijk open.
Geen productcode, cachecontract, frequentie, rechten of productie-uitrol wijzigen.


P35 monitorauthenticatie. Alleen de contractjob krijgt expliciet contents:read
en actions:read, met de token-env uitsluitend in de twee monitorstappen. Gepinde
checkout en setup-node hebben impliciete jobtokentoegang. Checkout bewaart de
credential niet. De monitor verwijdert de step-env bij CLI-ingang en Git krijgt
een expliciet geschoonde omgeving. Ontbrekende of ongeldige configuratie leidt
vóór reservering tot nul aanvragen voor de betreffende stap. Een serverweigering
telt wel mee. Alleen de vaste GitHub-origin en bestaande GET-paden ontvangen de
Authorization-header. Er is geen anonieme terugval of extra quota-aanvraag.
De aangepaste protocolblobs vormen een compatibiliteitsgrens.

### P35 — Gesloten diagnose en geldig herstelbewijs

De NL-sensor accepteert voor pad `geen` uitsluitend primaire én Atom-upstreamfouten.
Een NWS-fout met een MeteoAlarm-NL-body is een harde contractfout. Uitsluitend het
interne sample/record krijgt gesloten pad-, primaire-, terugval-, dekkings- en
duurvelden. Lege Atom met gerapporteerde niet-plaatsgebonden scope, ontbrekende
scope, neutrale scope en totale bronuitval blijven afzonderlijk zichtbaar.
Duur is optioneel (null) of een geheel getal van 0–60000 ms en beslist geen gate.
H betekent responsgezondheid, geen onafhankelijke verificatie van dekking.

Een gezonde resetkandidaat vereist geslaagde initiestap, exacte SHA-controle,
volledige collector (inclusief controles na de sample) en sitemap. De afronder
leest hun native uitkomsten. De bewaakte afronder draait vóór de canarie en
finale bewaker, zodat die ook zijn activeringsbewijs controleren. Na de finale
bewaker mogen uitsluitend de vijf bestaande markerstappen en de netwerkloze
in-job monitorgate volgen. Bij een gezonde kandidaat verschijnen complete en
healthy pas na geslaagde canarie en finale bewaker. De gate publiceert reeks 0
alleen na die markeruitkomsten en een eigen run-ID. De historische lezer vereist
voor H dezelfde geslaagde stappen in aantoonbare volgorde en een geslaagde,
voltooide attempt-1-contractjob. Een mislukte harde controle kan zo nooit een
geldig herstelanker opleveren. Harde en onbekende observaties blijven zichtbaar.

De vijf namen, planning, H/D-projectie, aanvraagbudgetten en zeven protocolpaden
blijven gelden. Oudere, incompatibele observaties blijven bewijs voor hun eigen
versie. Een revert kan een tussenliggend incompatibel of ontbrekend venster niet
repareren. Een onmiddellijke revert met identieke blobs en zonder tussenliggende
incompatibele waarneming kan bewezen continuïteit behouden.

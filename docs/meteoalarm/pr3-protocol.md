# PR-3 / AP-2c — responsprotocol v1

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

Epoch `ap2c-response-v1` is inhoudsgebonden: workflow, collector, historische lezer,
finalizer, protocol en gedeelde semantische validator moeten dezelfde Git-blob-SHA's
hebben als de huidige checkout. Historische main-commits moeten voorouder zijn van
current main-run-SHA. Relevante wijzigingen starten dus expliciet een nieuwe bootstrap;
geen impliciete compatibiliteit. Een eerste werkelijke, tijdige geplande H is een
resetanker, ook als er nog geen compatibele voorgeschiedenis bestaat. Een eerste D
zonder betrouwbare voorgeschiedenis is monitor-onbekend/rood. Drie daadwerkelijk
bewezen directe D-vensters kunnen zelfstandig escalatie bewijzen. Onbekend/hard in
het benodigde pad wordt nooit overgeslagen naar een ouder gunstig record.

## Register, bewijs en aanvraagbudget

Native attempt-1-stapmetadata is het register tussen runs, binnen beschikbare
GitHub-retentie; niet permanent of onafhankelijk beschikbaar. Vaste v1-markers:
observation-complete plus exact één healthy/upstream/hard/unknown success, andere
uitkomsten skipped. Geen complete bij ontbrekende/onvoltooide collector of onbetrouwbare huidige
main-/snapshot-/tijdprovenance; een losse H bij zo'n fout is geen resetanker.
Een bewezen D met uitsluitend ontbrekende voorgeschiedenis kan wel worden bewaard
voor de expliciete drie-D-bootstrap, terwijl de huidige gate onbekend/rood blijft. Markers
staan vóór de finale escalatiegate zodat derde D historisch D blijft. Andere jobs
of een latere rerun veranderen de waarneming niet. Bronclassificatie, historiebesluit
en overall CI-conclusie blijven afzonderlijk.

Maximaal twaalf publieke metadata-GETs, één per pad zonder retry/redirect/token:
1 huidige run bij start; maximaal 2 runlijstpagina's (100 records per pagina);
maximaal 2 attempt-1-joblijsten (100 jobs, volgende pagina vereist => unknown);
maximaal 2 provenance-controles per voorganger (compare/ancestry en recursive tree,
truncated => unknown); 1 herlezing huidige run; 1 herlezing eerste runlijstpagina; 1 actuele main-ref.
Dat is 1+2+2+4+1+1+1=12. K=3 vraagt hooguit twee voorgangers; 100 is GitHubs maximale
paginagrootte. Twee lijstpagina's begrenzen onverwachte push/dispatch-instroom, niet
een verondersteld maximum daarvan. Meer benodigde historie => unknown, geen groter
budget. Het budget blijft binnen de twaalf GETs van de bewezen proef en gebruikt
maximaal 12/60 van het gedocumenteerde gedeelde anonieme uurquotum per run; beschikbaar
quota is niet gegarandeerd. HTTP-/quota-/schema-/tijd-/snapshotfouten zijn rood,
geen authenticatiefallback. Reruns/andere events lezen geen historische reeks.

## Rapportage en grenzen

Summary toont epoch, responsklasse/cachecontext, sampleaantal, tijd, bijdrage ja/nee,
bootstrap/reset/reeksbewijs, monitorstatus en gate. H na D heet opnieuw gezond
waargenomen; providerstatus blijft onbekend. Geen claim dat een storing onafgebroken
was. Annotation/summary is aangemaakt bewijs; melding ontvangen blijft onbewezen.
Afzonderlijke lichte monitoring, detectie-/hersteleisen en afleverbewijs blijven een
later eigenaarbesluit. Landlookup- en extra-Atom-metingen blijven afzonderlijk open.
Geen productcode, cachecontract, frequentie, rechten of productie-uitrol wijzigen.

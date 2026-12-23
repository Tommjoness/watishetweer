# Proef: landfeed plus afzonderlijke berichten (Nederland)

Uitgewerkt op 22 december 2026 en op 23 december opnieuw beoordeeld op `main` `cfec38b29e51dd7911760f7c48779cc239288129`.

## Bronnen

| Bron | Adres | Gemeten op 22 december |
|---|---|---|
| Grote feed (blijft leidend) | `https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands` | 36.711.788 bytes, 70 s; 16.431 berichten, waarvan 1 geldend |
| Landfeed | `https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-netherlands` | 4.470 bytes, 0,76 s |
| Afzonderlijk bericht | `https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands/<uuid>` | 4.717 bytes, 0,52 s, `text/xml` |

De link naar het bericht staat per item in `<link type="application/cap+xml" href="...">`. Een item is één gebied of regiocode; meerdere items kunnen naar hetzelfde bericht verwijzen. `Accept: application/cap+xml` geeft HTTP 406, `*/*` werkt.

## Waargenomen gedrag

- De landfeed noemt alleen geldende meldingen; groene berichten staan er niet in.
- Een update krijgt een nieuwe link. De link van het vervangen bericht geeft daarna HTTP 404.
- De feed heeft een eigen `<updated>` die ongeveer elke tien minuten verspringt (06:10:23, 06:21:26 en 06:22:26 UTC), ook bij een lege feed (Malta, 0 items).
- Een lege feed bevat nog steeds land-ID, tijdstempel en afsluitende tag.

## Vaste ijkpunten

`scripts/fixtures/landfeed-20261222/` bevat ongewijzigde antwoorden (MeteoAlarm, voorwaarden gelijkwaardig aan CC BY 4.0): de landfeed van 00:02 en 06:10 UTC, de berichten `6c0f6e22` en `520b0b00`, hetzelfde bericht `520b0b00` uit de grote feed en een lege landfeed.

## Regels

1. "Geen waarschuwing" volgt alleen uit een complete landfeed (het hele document is welgevormde XML, het is een Atom-feed en iedere melding staat rechtstreeks in de feed) met precies één geldig Nederlands land-ID en precies één tijdstempel met tijdzone, hooguit 30 minuten oud, waarvan ieder bericht is opgehaald en goedgekeurd.
2. Ontbreekt er iets, dan blijft die melding als niet te plaatsen in het antwoord staan. Een onvolledig antwoord wordt 30 seconden bewaard in plaats van 10 minuten.
   Is er voor de plaats wel een waarschuwing bekend, dan blijft die zichtbaar en meldt de site boven de kaarten en in de statusregel dat de lijst mogelijk niet compleet is (`onvolledig: true`).
3. Bij HTTP 404 of 410 op een bericht wordt de landfeed één keer opnieuw gelezen. Berichten die al waren geladen, worden opnieuw met de nieuwe itemgegevens vergeleken.
4. Hooguit 20 berichten per aanvraag en 5 tegelijk; alles valt binnen de bestaande limiet van 4,5 seconden voor de landfeed.
5. P35 blijft ongewijzigd. Is de grote feed te laat, dan blijven uitkomst `upstream`, code `upstream_te_laat` en pad `atom` staan, ook als de landfeed een volledig antwoord geeft. De geplande productiecontrole blijft dan dus rood: de landfeed is een terugval en geen herstel van de grote feed.
6. Een ontbrekend bericht dat nog moet ingaan, wordt als aangekondigd vermeld met de begintijd uit de landfeed. Zonder begintijd telt het als geldend. De gebiedsnaam staat in de taal van de bezoeker.
7. Spreken een bericht en de landfeed elkaar tegen, dan is de melding niet te bepalen en geldt regel 2. Dat is zo bij een lagere kleur, een latere begintijd, een eerdere vervaltijd, een ontbrekend gebied, een andere polygoon, een andere status of een ander berichttype. Hetzelfde geldt als de taalblokken in één bericht verschillen in kleur, tijd of gebied, of als een taal twee keer voorkomt: de site toont maar één blok. Een hogere kleur of eerdere begintijd in het bericht verbergt niets en wordt gewoon getoond.
8. Begintijden zijn in CAP 1.2 optioneel. Ontbreekt de begintijd in de landfeed, dan is er geen tegenspraak en telt het bericht. Ontbreekt `onset` in het bericht, dan telt `effective`; ontbreekt ook dat, dan geldt het bericht als nu actief. Een veld dat dubbel, leeg of onleesbaar is, maakt de melding niet te bepalen.

## XML-controle

De landfeed en de afzonderlijke berichten worden gelezen met `saxes` 6.0.0 (ISC) en `xmlchars` 2.2.0 (MIT). Die staan als bestand in `lib/extern`, omdat npm-pakketten niet meegaan in de bundel voor Cloudflare. Een test vergelijkt ze met de originele bestanden van npm.

Bovenop saxes weigeren we wat de bron nooit stuurt of wat saxes niet beoordeelt: een DTD, verwerkingsinstructies, XML 1.1, een andere opgegeven codering dan UTF-8, losse surrogaten en namen als `cap:1x`. In de landfeed weigeren we ook onleesbare bytes (U+FFFD). De velden per melding moeten in de tekst en in de gelezen XML gelijk zijn, zodat niets uit commentaar of CDATA meetelt.

Vergelijking op 23 december: bij 400.000 willekeurig beschadigde landfeeds en berichten keurde de lezer geen enkel document goed dat `expat` afkeurde.

## Naamruimten en verplichte velden

| Onderdeel | Naamruimte | Verplicht volgens het contract |
|---|---|---|
| `feed` en `entry` | `http://www.w3.org/2005/Atom` | precies één `id`, `title` en `updated`; een `author` in de feed of in iedere melding (RFC 4287, 4.1.1 en 4.1.2) |
| CAP-velden in een melding | `urn:oasis:names:tc:emergency:cap:1.2` | geen; ontbreekt `cap:identifier` of de CAP-link, dan blijft de melding open |
| `valueName` en `value` in `cap:geocode` | Atom, want MeteoAlarm schrijft ze zonder voorvoegsel | beide nodig voor een regiocode |
| `alert` | CAP 1.2 | `identifier`, `sender`, `sent`, `status`, `msgType`, `scope` |
| `info` | CAP 1.2 | `category`, `event`, `urgency`, `severity`, `certainty` |
| `area`, `parameter`, `geocode` | CAP 1.2 | `areaDesc`; `valueName` en `value` |

Daarnaast heeft deze site in ieder `info` ook `language`, `expires`, `awareness_level` en een gebied nodig. In CAP zijn die optioneel; zonder die velden is het bericht niet te bepalen.

Staat een van deze velden, of een ander veld dat de site leest, in een andere naamruimte, dan telt het document niet als bewijs. Dat geldt ook als het juiste veld er daarnaast wel staat: dat is een tegenspraak. RFC 4287 (6.3) vraagt vreemde velden te negeren. Voor vreemde velden met een eigen naam doen we dat; bij een gelijke naam kiezen we bewust de voorzichtige kant.

Grenzen:

- De controle gaat over welgevormdheid, naamruimten en verplichte velden, niet over het volledige Atom- of CAP-schema. Toegestane waarden (zoals van `urgency`) en de volgorde worden niet gecontroleerd, en onbekende extra elementen zijn toegestaan.
- Velden die de site niet gebruikt (zoals `rights`, `logo`, `web`, `contact`) worden niet op naamruimte gecontroleerd.
- Schrijft MeteoAlarm `valueName` in de landfeed ooit wel met voorvoegsel, dan geldt de lijst als mogelijk niet compleet tot dit is aangepast.
- Namen volgen XML 1.0, vijfde editie. Die staat meer tekens toe dan eerdere edities.
- In een afzonderlijk bericht is een vervangingsteken (U+FFFD) in de tekst toegestaan: de waarschuwing blijft dan zichtbaar.
- Een geldige feed die een melding simpelweg niet noemt, is hiermee niet te herkennen.

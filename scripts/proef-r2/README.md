# Nederlandse waarschuwingen vergelijken met een R2-proef

Draai `node scripts/proef-r2/r2.test.cjs` vanuit de projectmap. De bestaande
MeteoAlarm-test voert deze offline proef ook uit. Er is geen netwerk, bucket,
geplande taak of wijziging aan de productie-API nodig.

De aanroeper levert een bucket met get/put en een functie get(url, signal)
die gevalideerde HTTP-antwoorden als tekst levert en bij fouten afbreekt.
Roep de functie uit writer(bucket, get) aan om één keer te verversen.
Elke verversing leest de gekoppelde CAP-berichten opnieuw, ook bij dezelfde URL.
Dit kan extra bronverzoeken kosten. De bronindex en de afgeleide waarschuwingen
komen in één object met een
voorwaardelijke schrijfactie. Een mislukte broncontrole markeert de vorige
gegevens als onvolledig en verlengt hun gebruiksduur niet.

shadow() is standaard uit. Alleen shadow({enabled:true,bucket}) vergelijkt
een aangeleverd Nederlands antwoord met de proef. Geef land, lat, lon, lang
en lijst mee. Beide lijsten krijgen voor de vergelijking dezelfde volgorde
(kleur, begintijd, gebied, overige velden). Het originele antwoord blijft intact.
De proef meet geen P35-herstel en bevestigt geen onafhankelijke brondekking.

De leeslaag bewaart een versie maximaal 30 seconden per instantie en toetst
bij iedere uitlezing opnieuw de ouderdom. Na vijf minuten zonder succesvolle
verversing is de uitkomst onbekend. Dit is geen limiet op de vertraging bij
de bron. De bestaande productiecache van tien minuten blijft ongewijzigd.

Voor gebruik buiten de proef zijn onder meer echte R2-conflicttests, CPU- en
latency-metingen, beleid voor gedeeltelijke updates, metingen van het aantal
bronverzoeken en een afzonderlijk besluit over de routecache nodig.

Bij meer dan 20 unieke berichten stopt de proef na het lezen van de index.
De bestaande limiet blijft gelden. Een gedeeltelijke lijst wordt nooit gepubliceerd.
De vorige momentopname blijft onvolledig tot de oorspronkelijke vijf minuten
verstreken zijn. Daarna is de status onbekend tot een volledige verversing slaagt.

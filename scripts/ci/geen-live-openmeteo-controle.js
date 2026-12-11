"use strict";

/* Afsluitende CI-stap (if: always()): faalt als de bewaker (geen-live-openmeteo.cjs) in deze job een live
   Open-Meteo-poging heeft geblokkeerd, of als het bewijs niet aantoonbaar in orde is: ontbrekend, onvolledig,
   ongeldig of verouderd activeringsbewijs, een uitgevoerde bewaakte stap zonder activering, een andere
   bewakerversie, of een ontbrekende of mislukte canarie (zie geen-live-openmeteo-log.cjs).

   Verwachte waarden komen uit de vertrouwde beginstap van de job (bewaker_start) via step outputs:
   GEEN_LIVE_OPENMETEO_VERWACHT_NONCE, _START en _SHA256. Een ontbrekende waarde laat de controle falen.

   Deze controle laadt de bewaker niet en mag dat ook niet: anders zou zij zelf activeringsbewijs schrijven.
   Draait zij toch met de bewaker geladen (NODE_OPTIONS niet leeggemaakt), dan faalt zij. */
const {beoordeel,STANDAARD_LOG}=require("./geen-live-openmeteo-log.cjs");

if(require("dns")[Symbol.for("wiw.geenLiveOpenMeteo")]||Object.keys(require.cache).some(p=>/geen-live-openmeteo\.cjs$/.test(p))){
  console.error("De controle draait met de bewaker geladen en zou zelf activeringsbewijs schrijven. Start haar met NODE_OPTIONS= (leeg).");
  process.exit(1);
}
const e=process.env;
const bestand=process.argv[2]||e.GEEN_LIVE_OPENMETEO_LOG||STANDAARD_LOG;
const r=beoordeel({bestand,stappen:e.GEEN_LIVE_OPENMETEO_STAPPEN,
  verwacht:{nonce:e.GEEN_LIVE_OPENMETEO_VERWACHT_NONCE,start:e.GEEN_LIVE_OPENMETEO_VERWACHT_START,sha256:e.GEEN_LIVE_OPENMETEO_VERWACHT_SHA256}});
for(const regel of r.info)console.log("  "+regel);
if(r.ok){
  console.log(`Geen live Open-Meteo-aanvraag: bewaker aantoonbaar actief in alle uitgevoerde bewaakte stappen (${r.processen} proces(sen)), canarie geslaagd, 0 pogingen (${bestand}). Restpunt R1 (WebKit-preconnect) blijft van kracht.`);
  process.exit(0);
}
console.error(`Controle geen live Open-Meteo mislukt (${bestand}):`);
for(const f of r.fouten)console.error("  "+f);
process.exit(1);

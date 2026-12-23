import assert from "node:assert/strict";
import api from "../api/waarschuwingen.mjs";

const origineelFetch=globalThis.fetch;
try {
  /* Nederland: als de puntcompatibiliteitsfeed tijdelijk niet bruikbaar is maar
     de officiële landfeed succesvol en leeg wordt opgehaald, is nul actieve
     waarschuwingen wél bewezen. Een lege landelijke set kan immers nergens een
     lokale waarschuwing bevatten. */
  /* Een echte lege landfeed is een Atom-feed met altijd een land-ID, title, author en een recente tijdstempel. */
  const nlKop=`<id>tag:meteoalarm.org,2021-02-19:NL</id><updated>${new Date().toISOString()}</updated>`;
  const nlOpen='<feed xmlns="http://www.w3.org/2005/Atom"><title>MeteoAlarm</title><author><name>meteoalarm.org</name></author>';
  let nlFeed=`${nlOpen}${nlKop}</feed>`;
  globalThis.fetch=async url=>{
    const u=String(url);
    if(u.includes("feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands"))return {ok:false,status:503};
    if(u.includes("meteoalarm-legacy-atom-netherlands"))return {
      ok:true,status:200,
      text:async()=>nlFeed
    };
    throw new Error("onverwachte fetch in Nederland-test: "+u);
  };
  const nl=await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=51.95&lon=5.10&land=NL"));
  assert.equal(nl.status,200);
  const nlBody=await nl.json();
  assert.equal(nlBody.dekking,true);
  assert.equal(nlBody.plaatsSpecifiek,false);
  assert.equal(nlBody.land,"NL");
  assert.deepEqual(nlBody.lijst,[]);
  assert.equal(nlBody.reden,undefined);
  /* Tegenproef: een lege feed zonder land-ID, zonder tijdstempel of zonder beide bewijst niets. */
  for(const kaal of ["<feed></feed>",`${nlOpen}${nlKop.replace(/<id>.*<\/id>/,"")}</feed>`,`${nlOpen}${nlKop.replace(/<updated>.*/,"")}</feed>`]){
    nlFeed=kaal;
    const b=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=51.95&lon=5.10&land=NL"))).json();
    assert.deepEqual([b.dekking,b.lijst.length,b.reden],[false,0,"bron onbereikbaar"],"onbewezen lege landfeed: "+kaal);
  }

  /* Italië/Ligurië: de compatibiliteitsfeed is niet bruikbaar en de fallback
     bevat alleen landbrede Atom-items voor andere regio's. De API-grens moet
     die informatie behouden als 'geen plaats-specifieke dekking', maar mag geen
     rode kaart aan Né/Ligurië koppelen. */
  globalThis.fetch=async url=>{
    const u=String(url);
    if(u.includes("feeds.meteoalarm.org/api/v1/warnings/feeds-italy"))return {ok:false,status:503};
    if(u.includes("meteoalarm-legacy-atom-italy"))return {
      ok:true,status:200,
      text:async()=>`<feed>
        <entry><title>Red High-temperature Warning issued for Italy - Sardegna</title><summary>Regionale hittewaarschuwing</summary></entry>
        <entry><title>Red High-temperature Warning issued for Italy - Sicilia</title><summary>Regionale hittewaarschuwing</summary></entry>
      </feed>`
    };
    throw new Error("onverwachte fetch in Italië-test: "+u);
  };
  const it=await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=44.356&lon=9.388&land=IT"));
  assert.equal(it.status,200);
  const itBody=await it.json();
  assert.equal(itBody.dekking,false);
  assert.equal(itBody.plaatsSpecifiek,false);
  assert.deepEqual(itBody.lijst,[]);
  assert.equal(itBody.reden,"geen plaats-specifieke dekking");

  /* De huidige MeteoAlarm-feed: { warnings: [{ alert: { info: [per taal] } }] }.
     Groene awareness-1-blokken ("No warnings") en verlopen berichten zijn geen
     waarschuwing. Een actieve rode waarschuwing met alleen een ONBEKENDE
     regiocode (geen polygoon, geen bekende regiovorm) is niet aan een punt te
     koppelen: dan nooit "geen waarschuwingen" claimen, maar eerlijk "geen
     plaats-specifieke dekking". Een bekende regiocode (MeteoAlarm-regiovormen)
     koppelt wel: zie de gevallen hierna. */
  const nuIso=offset=>new Date(Date.now()+offset*3600000).toISOString();
  const capBlok=(taal,event,niveau,start,eind,gebied,code="FR999")=>({language:taal,event,severity:niveau.startsWith("4")?"Extreme":"Moderate",onset:start,expires:eind,
    parameter:[{valueName:"awareness_level",value:niveau},{valueName:"awareness_type",value:"13; rain-flood"}],area:[{areaDesc:gebied,geocode:[{valueName:"EMMA_ID",value:code}]}],description:"Officiële tekst"});
  const groen={alert:{info:[capBlok("fr-FR","Aucune vigilance","1; green; Minor",nuIso(-1),nuIso(5),"Paris"),capBlok("en-GB","No warnings","1; green; Minor",nuIso(-1),nuIso(5),"Paris")]}};
  const verlopen={alert:{info:[capBlok("fr-FR","Vigilance orange orages","3; orange; Severe",nuIso(-10),nuIso(-2),"Gard")]}};
  const rood={alert:{info:[capBlok("fr-FR","Vigilance rouge pluie-inondation","4; red; Extreme",nuIso(-2),nuIso(10),"Gard"),capBlok("en-GB","Red flood warning","4; red; Extreme",nuIso(-2),nuIso(10),"Gard")]}};
  const meteoFeed=warnings=>async url=>{
    const u=String(url);
    if(u.includes("feeds.meteoalarm.org/api/v1/warnings/feeds-france"))return {ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify({warnings})};
    if(u.includes("meteoalarm-legacy-atom-france"))return {ok:false,status:503};
    throw new Error("onverwachte fetch in Frankrijk-test: "+u);
  };
  globalThis.fetch=meteoFeed([groen,verlopen,rood]);
  const fr=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.84&lon=4.36&land=FR"))).json();
  assert.equal(fr.dekking,false,"actieve rode waarschuwing zonder polygoon: nooit 'geen waarschuwingen'");
  assert.equal(fr.reden,"geen plaats-specifieke dekking");
  assert.deepEqual(fr.lijst,[]);
  assert.deepEqual(fr.elders,{land:"FR",landNaam:"Frankrijk",groepen:[{kleur:"rood",type:"regen-overstroming",gebieden:["Gard"],meer:0}]},
    "landelijke samenvatting: alleen de actieve rode waarschuwing, niet de groene of verlopen");
  /* Bekende regiocode: FR022 is Gard, waarin Nîmes ligt; FR030 is Vaucluse. */
  const roodIn=(code,gebied)=>({alert:{info:[capBlok("fr-FR","Vigilance rouge pluie-inondation","4; red; Extreme",nuIso(-2),nuIso(10),gebied,code)]}});
  globalThis.fetch=meteoFeed([groen,roodIn("FR022","Gard")]);
  const frGard=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.84&lon=4.36&land=FR"))).json();
  assert.equal(frGard.dekking,true,"Nîmes ligt in Gard: de rode waarschuwing geldt hier");
  assert.deepEqual(frGard.lijst.map(w=>[w.gebied,w.kleur,w.plaatsSpecifiek]),[["Gard","rood",true]]);
  /* Eigen bewezen waarschuwing plus een met onbekende code: alleen de eigen kaart. */
  globalThis.fetch=meteoFeed([groen,roodIn("FR022","Gard"),roodIn("FR999","Onbekend")]);
  const frGardOnbekend=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.84&lon=4.36&land=FR"))).json();
  assert.equal(frGardOnbekend.dekking,true);
  assert.deepEqual(frGardOnbekend.lijst.map(w=>w.gebied),["Gard"],"alleen de bewezen eigen waarschuwing");
  globalThis.fetch=meteoFeed([groen,roodIn("FR030","Vaucluse")]);
  const frElders=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.84&lon=4.36&land=FR"))).json();
  assert.equal(frElders.dekking,true,"Nîmes ligt aantoonbaar buiten Vaucluse: bewezen geen eigen waarschuwing");
  assert.deepEqual(frElders.lijst,[]);
  assert.equal(frElders.elders,undefined,"een waarschuwing die aantoonbaar elders geldt, wordt niet gemeld (eigenaar 4 okt)");
  globalThis.fetch=meteoFeed([groen,verlopen]);
  const frRustig=await (await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.85&lon=4.37&land=FR"))).json();
  assert.equal(frRustig.dekking,true,"alleen groene en verlopen berichten: bewezen geen actieve waarschuwing");
  assert.deepEqual(frRustig.lijst,[]);
  assert.equal(frRustig.elders,undefined,"zonder actieve waarschuwing geen landelijke melding");

  /* De grove CONUS-rechthoek overlapt Canada en Mexico. Een expliciete landcode
     moet daar zwaarder wegen dan alleen de rechthoek: Toronto en Monterrey mogen
     nooit naar api.weather.gov worden gestuurd of NWS-dekking:true krijgen. */
  for(const geval of [
    {naam:"Toronto",lat:43.6532,lon:-79.3832,land:"CA"},
    {naam:"Monterrey",lat:25.6866,lon:-100.3161,land:"MX"}
  ]){
    let nwsAangeroepen=false;
    globalThis.fetch=async url=>{
      const u=String(url);
      if(u.includes("api.weather.gov")){nwsAangeroepen=true;throw new Error("NWS buiten bevestigd NWS-land");}
      throw new Error("onverwachte fetch in "+geval.naam+"-test: "+u);
    };
    const r=await api.fetch(new Request(`https://watishetweer.nl/api/waarschuwingen?lat=${geval.lat}&lon=${geval.lon}&land=${geval.land}`));
    assert.equal(r.status,200);
    const body=await r.json();
    assert.equal(nwsAangeroepen,false,geval.naam+" mag NWS niet aanroepen");
    assert.equal(body.dekking,false,geval.naam+" mag geen NWS-dekking claimen");
    assert.equal(body.land,geval.land);
    assert.deepEqual(body.lijst,[]);
  }

  /* GPS/eerste load kan nog geen land= meesturen. Ook dan mag de rechthoek niet
     zelfstandig beslissen. Toronto moet eerst via reverse geocoding als CA
     worden bevestigd en daarna fail-closed buiten NWS blijven. */
  let gpsNws=false,gpsReverse=false;
  globalThis.fetch=async url=>{
    const u=String(url);
    if(u.includes("nominatim.openstreetmap.org/reverse")){
      gpsReverse=true;
      return {ok:true,status:200,json:async()=>({address:{country_code:"ca"}})};
    }
    if(u.includes("api.weather.gov")){gpsNws=true;throw new Error("NWS buiten bevestigd NWS-land");}
    throw new Error("onverwachte fetch in GPS-Toronto-test: "+u);
  };
  const gps=await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=43.6532&lon=-79.3832"));
  assert.equal(gps.status,200);
  const gpsBody=await gps.json();
  assert.equal(gpsReverse,true,"GPS-pad moet land bevestigen vóór NWS");
  assert.equal(gpsNws,false,"GPS-Toronto mag NWS niet aanroepen");
  assert.equal(gpsBody.land,"CA");
  assert.equal(gpsBody.dekking,false);
  assert.deepEqual(gpsBody.lijst,[]);

  /* Dallas/NWS: puntdekking is wél bewijsbaar en moet dus door de servergrens
     heen blijven komen. Dit voorkomt dat fail-closed per ongeluk alle landen
     zonder waarschuwingen maakt. */
  globalThis.fetch=async url=>{
    const u=String(url);
    if(u.includes("api.weather.gov/alerts/active?point="))return {
      ok:true,status:200,
      json:async()=>({features:[{properties:{
        event:"Heat Advisory",severity:"Severe",description:"Dangerous heat expected.",
        effective:"2026-08-12T18:00:00Z",expires:"2026-08-13T02:00:00Z",areaDesc:"Dallas County"
      }}]})
    };
    throw new Error("onverwachte fetch in NWS-test: "+u);
  };
  const us=await api.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=32.783&lon=-96.807&land=US"));
  assert.equal(us.status,200);
  const usBody=await us.json();
  assert.equal(usBody.dekking,true);
  assert.equal(usBody.plaatsSpecifiek,true);
  assert.equal(usBody.land,"US");
  assert.equal(usBody.lijst.length,1);
  assert.equal(usBody.lijst[0].titel,"Heat Advisory");
  assert.equal(usBody.lijst[0].plaatsSpecifiek,true);
  /* Met opt-in mag alleen GET DeepL aanroepen; HEAD heeft geen body en geen vertaalreden. */
  const nwsBronFetch=globalThis.fetch;
  let deeplAanroepen=0;
  globalThis.fetch=async (...args)=>{
    if(String(args[0]).startsWith("https://api-free.deepl.com/")){
      deeplAanroepen++;
      throw new Error("gesimuleerde DeepL-storing zonder externe netwerkrequest");
    }
    return nwsBronFetch(...args);
  };
  const testEnv={DEEPL_TRANSLATE_ENABLED:"1",DEEPL_API_KEY:"GEEN_ECHTE_SLEUTEL"};
  const nwsUrl="https://watishetweer.nl/api/waarschuwingen?lat=32.783&lon=-96.807&land=US";
  const nwsGet=await api.fetch(new Request(nwsUrl),testEnv);
  assert.equal(nwsGet.status,200);
  assert.equal(deeplAanroepen,1,"GET met opt-in doorloopt vertaalroute");
  const nwsHead=await api.fetch(new Request(nwsUrl,{method:"HEAD"}),testEnv);
  assert.equal(nwsHead.status,200);
  assert.equal(await nwsHead.text(),"","HEAD antwoord blijft leeg");
  assert.equal(deeplAanroepen,1,"HEAD mag geen extra DeepL-aanroep doen");

  /* Lange NWS-description én aparte instruction; DeepL blijft op 1.200 beperkt. */
  const langeNwsBeschrijving="Dangerous heat expected. "+"Heat index values could be dangerously high. ".repeat(60);
  const langeNwsInstructie="Stay indoors, drink water and check on vulnerable neighbours.";
  globalThis.fetch=async url=>{
    const u=String(url);
    if(u.includes("api.weather.gov/alerts/active?point="))return {
      ok:true,status:200,json:async()=>({features:[{properties:{
        event:"Heat Advisory",severity:"Severe",description:langeNwsBeschrijving,instruction:langeNwsInstructie,
        effective:"2026-08-12T18:00:00Z",expires:"2026-08-13T02:00:00Z",areaDesc:"Dallas County"
      }}]})
    };
    if(u.startsWith("https://api-free.deepl.com/"))throw Error("geen vertaling voor lange bron");
    throw Error("onverwachte fetch: "+u);
  };
  const langeNws=await api.fetch(new Request(nwsUrl),testEnv);
  assert.equal(langeNws.status,200);
  const langeNwsBody=await langeNws.json();
  assert.equal(langeNwsBody.lijst.length,1);
  assert.equal(langeNwsBody.lijst[0].tekst,langeNwsBeschrijving.trim()+"\n"+langeNwsInstructie);
  assert.equal(langeNwsBody.lijst[0].tekstIngekort,false);
  assert.equal(langeNwsBody.lijst[0].vertaling,undefined,"geen gedeeltelijke machinevertaling");

  console.log("API-waarschuwingsscope: lege NL-landfeed als nulwaarschuwing, niet-lege landfeed fail-closed, NWS-landgrens, GPS-landcheck en puntdekking behouden.");
} finally {
  globalThis.fetch=origineelFetch;
}

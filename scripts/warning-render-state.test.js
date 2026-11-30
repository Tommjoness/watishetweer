"use strict";

const assert=require("assert");
const fs=require("fs");
const path=require("path");
const {
  weatherNowWaarschuwingElders,
  weatherNowWaarschuwingInhoudSleutel,weatherNowWaarschuwingenSamenvoegen,weatherNowWaarschuwingKern,weatherNowWaarschuwingKaartSleutel,
  WAARSCHUWING_KERN_MAX,WAARSCHUWING_PAGINA_HELPERS,
  AANVRAAG_BRON,AANVRAAG_PRODUCTIE,UNIEK_BRON,UNIEK_PRODUCTIE,
  START_BRON,START_PRODUCTIE,DEKKING_BRON,DEKKING_PRODUCTIE,
  EIND_BRON,EIND_PRODUCTIE,FOUT_BRON,FOUT_PRODUCTIE,
  BRIEFING_EIND_BRON,BRIEFING_EIND_PRODUCTIE,
  CSS_BRON,CSS_PRODUCTIE,pasWarningRenderStateToe
}=require("./warning-render-state.js");

const bron=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
for(const [label,anker] of [
  ["oude laadstatus",START_BRON],["oude aanvraag",AANVRAAG_BRON],["oude deduplicatie",UNIEK_BRON],["oude dekkingpresentatie",DEKKING_BRON],
  ["oude kaartpresentatie",EIND_BRON],["oude foutpresentatie",FOUT_BRON],
  ["oude briefing-hertekenbeleid",BRIEFING_EIND_BRON],
  ["oude warningstijl",CSS_BRON]
])assert.equal(bron.split(anker).length-1,1,"ontwikkeltemplate moet exact één "+label+"-anker hebben");
assert(!bron.includes(CSS_PRODUCTIE),"ontwikkeltemplate mag finale warningstijl nog niet bevatten");

const uit=pasWarningRenderStateToe(bron);
for(const [label,productie] of [
  ["laadstatus",START_PRODUCTIE],["vroege aanvraag",AANVRAAG_PRODUCTIE],["samenvoegen",UNIEK_PRODUCTIE],["dekkingpresentatie",DEKKING_PRODUCTIE],
  ["kaartpresentatie",EIND_PRODUCTIE],["foutpresentatie",FOUT_PRODUCTIE],
  ["briefing-hertekenbeleid",BRIEFING_EIND_PRODUCTIE],
  ["warningstijl",CSS_PRODUCTIE]
])assert.equal(uit.split(productie).length-1,1,"base-build moet exact één finale "+label+" bezitten");
for(const oud of [START_BRON,AANVRAAG_BRON,UNIEK_BRON,DEKKING_BRON,EIND_BRON,FOUT_BRON,BRIEFING_EIND_BRON,CSS_BRON])assert(!uit.includes(oud),"oude waarschuwingpresentatie mag niet in het base-artifact blijven");

/* Request-, scope- en selectiegedrag blijft eigendom van dezelfde bestaande
   renderer. Dezelfde aanvraag-URL, beurtcontrole, verloopfilter, prioriteitssortering
   en zichtbaarheidsgrens; alleen het hergebruik van de vroege request en het
   samenvoegen van inhoudelijk identieke meldingen zijn nieuw (30 november 2026). */
for(const invariant of [
  'const d=await weatherNowWaarschuwingAanvraag(weatherNowWaarschuwingUrl(lat,lon,S.land),waarschuwingController);',
  'return "/api/waarschuwingen?lat="+lat+"&lon="+lon+(land?"&land="+encodeURIComponent(land):"");',
  'return j(url,{timeoutMs:7000,signal:controller.signal});',
  'if(mijnBeurt!==waarschuwingTeller||S.lat!==lat||S.lon!==lon) return;',
  'if(Number.isFinite(einde)&&einde<nu) continue;',
  'const uniek=new Map(weatherNowWaarschuwingenSamenvoegen(geldigeMeldingen).map((w,i)=>[i,w]));',
  /* Prioritering (fase 1, 25 oktober 2026): de lijst staat op `prioriteit` van de bron (NWS: ernst, dan soort melding),
     met de kleur als terugval. De oude sortering op alleen de kleur zette een matige melding gelijk aan een geringe. */
  'const prio=w=>Number.isFinite(w.prioriteit)?w.prioriteit:(rang[w.niveau]||0)*10;',
  'const lijst=[...uniek.values()].sort((a,b)=>prio(b)-prio(a)',
  'S.actieveWaarschuwingen=lijst;',
  'lijst.slice(0,3).map(',
  'waarschuwingGeldigTot(w.tot)'
])assert(uit.includes(invariant),"waarschuwingowner veranderde bestaand request/selectiecontract: "+invariant);

/* De forecastbriefing wordt al synchroon door tekenAlles() gezet. Afronding van
   de waarschuwingrequest mag de briefing alleen opnieuw opbouwen bij een echte
   statusovergang van de genoemde waarschuwing (gedrag getest onderaan). */
assert(!DEKKING_PRODUCTIE.includes('briefing()'),"geen waarschuwingdekking mag de briefing niet onvoorwaardelijk opnieuw tekenen");
assert(DEKKING_PRODUCTIE.includes('weatherNowWaarschuwingStatusBij();'),"geen dekking of onbereikbare bron moet de statusovergang doorgeven");
assert(BRIEFING_EIND_PRODUCTIE.startsWith('  weatherNowWaarschuwingStatusBij();\n}'),"afronding van de waarschuwingrequest loopt via de statusovergang");
assert(WAARSCHUWING_PAGINA_HELPERS.includes('if(I.waarschuwingBriefingSleutel(lijst)!==S.waarschuwingBriefingSleutel)briefing();'),
  "briefing-hertekenen moet door een gewijzigde waarschuwingsleutel worden bewaakt");
assert(!uit.includes('if(S.d&&typeof briefing==="function") briefing();\n}\n\n/** Vertaalt een maanfase'),
  "onvoorwaardelijke tweede briefingrender mag niet in het base-artifact blijven");

for(const zichtbaar of [
  'data-ui-warning-loading="1">Officiële weerwaarschuwingen controleren…',
  "Geen officiële weerwaarschuwingen voor deze locatie.",
  "Voor deze locatie kunnen we geen officiële weerwaarschuwingen tonen.",
  "Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald.",
  'data-ui-severity="\'+ernst+\'" data-waarsch-sleutel="\'+esc(sleutel)+\'"',
  '<details class="waarsch-details waarsch-volledig"',
  '"Volledige officiële tekst"',
  'class="waarsch-kern"',
  'weatherNowWaarschuwingKern(tekst,120)',
  '"Gebied: "+esc(String(w.gebied).trim())+"."',
  'const vanBron=bronNaam?" van "+esc(bronNaam):"";',
  'const k=weatherNowWaarschuwingKern(tekst,120);',
  'data-waarsch-kop="\'+esc(String(w.titel||""))+\'"',
  'weatherNowWaarschuwingIndeling();',
  'S.waarschuwingStatus=lijst.length?"actief":"leeg";',
  'S.waarschuwingStatus="onbereikbaar";',
  'const geopendeKaarten=new Set(',
  'class="waarsch-meta"',
  'class="waarsch-bronlabel"',
  'class="waarsch-origineel"',
  'translate="no"',
  'titelIsVertaling===true',
  'vreemdeMeteoTekst',
  'waarsch-vertaling-label',
  'Automatisch vertaald (niet officieel):',
  "Details van de waarschuwing",
  "'<p lang=\"en\">'+esc(nwsTekst)+\"</p>\"",
  '/\\*\\s*(?:WHAT|WHERE|WHEN|IMPACTS)\\.\\.\\./i.test(nwsTekst)',
  /* Elke actieve waarschuwing blijft bereikbaar: de dringendste drie direct, de rest in een uitklap met het aantal. */
  'lijst.slice(0,3).map(kaartHtml).join("")',
  'const overig=lijst.slice(3);',
  '<details class="waarsch-meer"',
  "<summary>+ '+overig.length+' andere waarschuwing'+(overig.length===1?\"\":\"en\")+'</summary><div class=\"waarsch-meer-raster\">'+overig.map(kaartHtml).join(\"\")+'</div></details>'",
  '<h2 class="waarsch-sectiekop"><span>Officiële weerwaarschuwingen</span></h2>',
  'el.setAttribute("data-waarsch-kolommen",String(Math.min(lijst.length,3)));',
  /* Kaart zonder uitklap (korte officiële tekst): bron zichtbaar in de metaregel (eigenaar, 30 november 2026). */
  'metaHtml(!volledig&&bronNaam?metaDelen.concat("Bron: "+esc(bronNaam)+"."):metaDelen)',
  'const meerGeopend=!!(el.querySelector&&el.querySelector(".waarsch-meer[open]"));'
])assert(uit.includes(zichtbaar),"finale waarschuwingpresentatie ontbreekt: "+zichtbaar);

/* De CSS-owner bewaakt zowel de rustige basiskaart als het zichtbare onderscheid
   tussen geel, oranje en rood. */
for(const regel of [
  ':root{--warning-yellow:#856000;--warning-orange:#A34712}',
  'html[data-thema="donker"]{--warning-yellow:#E0BD62;--warning-orange:#F09A67}',
  '#waarschuwingen>.msg{font-size:12.5px;color:var(--ink-45);padding:7px 0}',
  '.waarsch{border-left:1px solid var(--rule);padding:8px 0 8px 12px;margin-top:var(--s2)}',
  '.waarsch h3{font-family:var(--sans);font-weight:500;font-size:14px;line-height:1.35;margin:0 0 3px;color:var(--ink)}',
  '.waarsch p{margin:0;font-size:13px;line-height:1.45;color:var(--ink-70)}',
  '.waarsch[data-ui-severity="geel"]{border-left:3px solid var(--warning-yellow)}',
  '.waarsch[data-ui-severity="geel"] h3{color:var(--warning-yellow);font-weight:600}',
  '.waarsch[data-ui-severity="oranje"]{border-left:3px solid var(--warning-orange)}',
  '.waarsch[data-ui-severity="oranje"] h3{color:var(--warning-orange);font-weight:600}',
  '.waarsch[data-ui-severity="rood"]{border-left:3px solid var(--carmine)}',
  '.waarsch[data-ui-severity="rood"] h3{color:var(--carmine);font-weight:600}',
  '.waarsch-details{margin-top:6px;font-size:12px;color:var(--ink-45)}',
  '.waarsch-details summary{display:inline;cursor:pointer;color:var(--ink-45);box-shadow:inset 0 -1px 0 var(--rule)}',
  '.waarsch-details summary:hover{color:var(--ink)}',
  '.waarsch-details p{margin-top:7px;font-size:12px;color:var(--ink-45);max-width:92ch}'
]){
  assert(CSS_PRODUCTIE.includes(regel),"warning CSS-contract mist bestaande productieregel: "+regel);
  assert.equal(uit.split(regel).length-1,1,"finale warning CSS-regel moet exact één keer voorkomen: "+regel);
}

/* De oude tussenformuleringen en oude rode-standaardstijl mogen nergens meer
   als finale base-output leven. */
assert(!uit.includes("Officiële weerwaarschuwingen zijn voor deze locatie niet beschikbaar."));
assert(!uit.includes("Officiële weerwaarschuwingen konden niet worden gecontroleerd."));
assert(!uit.includes('.waarsch{border-left:3px solid var(--carmine);padding:10px 0 10px 14px'));

/* De owner mag niet stil nogmaals op een reeds gemigreerd artifact muteren. */
assert.throws(()=>pasWarningRenderStateToe(uit),/bronanker ontbreekt of is dubbel/);

/* Tussenstap C: landelijke melding, eerlijk en ge-escaped. */
{
  const esc=t=>String(t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  assert.equal(weatherNowWaarschuwingElders(null,esc),"","zonder samenvatting geen landelijke melding");
  assert.equal(
    weatherNowWaarschuwingElders({landNaam:"Frankrijk",groepen:[{kleur:"rood",type:"overstroming",gebieden:["Hérault"],meer:0},{kleur:"oranje",type:"regen-overstroming",gebieden:["Gard","Var","Var2"],meer:2}]},esc),
    "In Frankrijk geldt nu code rood voor overstromingen (Hérault); code oranje voor regen en overstromingen (Gard, Var, Var2 en 2 andere gebieden). Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen."
  );
  assert.equal(weatherNowWaarschuwingElders({landNaam:"Spanje",groepen:[{kleur:"geel",type:"onbekend",gebieden:["X"]}]},esc),"","onbekende soort: geen half bericht");
  assert(!weatherNowWaarschuwingElders({landNaam:"<b>",groepen:[{kleur:"geel",type:"wind",gebieden:["<img src=x>"],meer:1}]},esc).includes("<"),"gebiedsnamen en landnaam worden ge-escaped");
  assert(DEKKING_PRODUCTIE.includes("function weatherNowWaarschuwingElders(e,esc)"),"productiecode bevat de landelijke melding");
  assert(DEKKING_PRODUCTIE.includes('"Voor deze locatie kunnen we geen officiële weerwaarschuwingen tonen."'),"zonder samenvatting blijft de bestaande eerlijke melding");
}

/* ---- Gedrag (30 november 2026): samenvoegen, korte omschrijving, kaartsleutel ---- */
{
  const basis={titel:"Code geel: mist",tekst:"Plaatselijk dichte mist. Pas je snelheid aan.",taal:"nl-NL",niveau:"geel",kleur:"geel",type:"mist",gebied:"Flevoland",landelijk:false,plaatsSpecifiek:true,scope:"gebied",titelIsVertaling:true,tekstIngekort:false,niveauIsOfficieel:true};
  const m=(van,tot,extra)=>Object.assign({},basis,{van,tot},extra||{});
  const S1=weatherNowWaarschuwingenSamenvoegen;
  /* zelfde inhoud, andere periode (overlappend, aansluitend, binnen elkaar of met een gat) → afzonderlijke
     kaarten: iedere officiële geldigheidsperiode blijft zichtbaar */
  for(const [p1,p2] of [[["2026-11-29T20:00:00Z","2026-11-30T09:00:00Z"],["2026-11-30T06:00:00Z","2026-11-30T12:00:00Z"]],
    [["2026-11-30T09:00:00Z","2026-11-30T12:00:00Z"],["2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"]],
    [["2026-11-30T06:00:00Z","2026-11-30T18:00:00Z"],["2026-11-30T08:00:00Z","2026-11-30T10:00:00Z"]],
    [["2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"],["2026-11-30T06:00:00Z","2026-11-30T12:00:00Z"]],
    [["2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"],["2026-11-30T10:00:00Z","2026-11-30T12:00:00Z"]]]){
    const r=S1([m(...p1),m(...p2)]);
    assert.equal(r.length,2,"andere periode blijft een afzonderlijke melding: "+p1+" / "+p2);
    assert.deepEqual(r.map(x=>[x.van,x.tot]),[p1,p2],"perioden blijven exact en in invoervolgorde");
  }
  /* exact duplicaat → één */
  assert.equal(S1([m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"),m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z")]).length,1,"exacte duplicaten worden één kaart");
  /* elk inhoudelijk verschil houdt meldingen apart */
  for(const [naam,extra] of [["tekst",{tekst:"Andere officiële tekst."}],["gebied",{gebied:"Utrecht"}],["ernst",{niveau:"oranje",kleur:"oranje"}],["soort",{type:"wind"}],["taal",{taal:"en-GB"}],["vertaling",{vertaling:{automatisch:true,tekst:"x"}}],["reikwijdte",{landelijk:true,plaatsSpecifiek:false,scope:"land"}],["prioriteit",{prioriteit:42}],["ingekort",{tekstIngekort:true}]]){
    assert.equal(S1([m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"),m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z",extra)]).length,2,"verschil in "+naam+" mag niet samenvoegen");
  }
  /* zelfde titel en eindtijd maar andere tekst: voorheen ten onrechte samengevoegd, nu twee */
  assert.equal(S1([m(null,"2026-11-30T09:00:00Z"),m(null,"2026-11-30T09:00:00Z",{tekst:"Tweede, andere melding."})]).length,2);
  /* ontbrekend begin of einde: alleen een exact gelijke periode telt als duplicaat */
  assert.equal(S1([m(null,"2026-11-30T09:00:00Z"),m("2026-11-30T06:00:00Z","2026-11-30T12:00:00Z")]).length,2,"onbekende periode voegt niet samen");
  assert.equal(S1([m(null,"2026-11-30T09:00:00Z"),m(undefined,"2026-11-30T09:00:00Z")]).length,1,"null en ontbrekend begin zijn dezelfde periode");
  assert.equal(S1([m(null,null),m(null,null)]).length,1);
  /* volgorde van eerste voorkomen blijft; invoer wordt niet gemuteerd */
  const a=m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z",{titel:"Code geel: wind",type:"wind"}),b=m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z"),c=m("2026-11-30T06:00:00Z","2026-11-30T09:00:00Z");
  const r=S1([a,b,c]);assert.deepEqual(r.map(x=>x.titel),["Code geel: wind","Code geel: mist"]);r[1].tot="x";assert.equal(b.tot,"2026-11-30T09:00:00Z","invoer blijft ongewijzigd");
  assert.deepEqual(S1(null),[]);assert.deepEqual(S1([null,1,"x"]),[]);
  /* inhoudsleutel: onafhankelijk van veldvolgorde en periode */
  assert.equal(weatherNowWaarschuwingInhoudSleutel({b:1,a:{y:2,x:1},van:"1",tot:"2"}),weatherNowWaarschuwingInhoudSleutel({a:{x:1,y:2},b:1}));
}
{
  const K=weatherNowWaarschuwingKern;
  assert.equal(WAARSCHUWING_KERN_MAX,120);
  assert.deepEqual(K("Plaatselijk dichte mist. Pas je snelheid aan.",120),{kern:"Plaatselijk dichte mist.",volledig:false},"eerste zin letterlijk");
  assert.deepEqual(K("Plaatselijk dichte mist.",120),{kern:"Plaatselijk dichte mist.",volledig:true},"korte tekst is volledig zichtbaar");
  assert.equal(K("Zicht tot ca. 200 m in de ochtend. Daarna beter.",120).kern,"Zicht tot ca. 200 m in de ochtend.","afkorting gevolgd door een cijfer splitst niet");
  assert.equal(K("Er komt o.a. mist voor. Wees voorzichtig.",120).kern,"Er komt o.a. mist voor.","afkorting gevolgd door kleine letter splitst niet");
  assert.deepEqual(K("A".repeat(130)+". Rest.",120),{kern:"",volledig:false},"te lange eerste zin: geen afgebroken zin");
  assert.deepEqual(K("",120),{kern:"",volledig:false});
  assert.equal(K("Regel een\n\nRegel twee.",120).kern,"Regel een Regel twee.","witruimte genormaliseerd, tekst letterlijk");
  const w={titel:"Code geel: mist",niveau:"geel",type:"mist",gebied:"Flevoland",tekst:"Plaatselijk dichte mist.",tot:"2026-11-30T09:00:00Z"};
  assert.equal(weatherNowWaarschuwingKaartSleutel(w),weatherNowWaarschuwingKaartSleutel(Object.assign({},w,{tot:"2026-11-30T12:00:00Z",van:"x"})),"bijgewerkte periode = dezelfde waarschuwing");
  assert.notEqual(weatherNowWaarschuwingKaartSleutel(w),weatherNowWaarschuwingKaartSleutel(Object.assign({},w,{niveau:"oranje"})));
}
/* ---- Optie 1: statusregel bovenaan, kaarten lager (statisch contract; gedrag in de browsertests) ---- */
for(const regel of [
  'status.id="waarschuwingstatus";status.className="waarsch-status";status.setAttribute("role","status");',
  'el.parentNode.insertBefore(status,el);',
  'const doel=breed?(document.querySelector(".final-top-grid ~ .dashrow")||grid):grid;',
  'el.hidden=!kaarten.length;',
  '<a class="waarsch-status-link" href="#waarschuwingen">',
  'const getoond=soorten.slice(0,3)'
])assert(WAARSCHUWING_PAGINA_HELPERS.includes(regel),"statusregel/plaatsing ontbreekt: "+regel);
assert(CSS_PRODUCTIE.includes('@media (pointer:coarse){'),"44px-aanraakvlak op aanraakschermen ontbreekt");
assert(CSS_PRODUCTIE.includes('height:44px;transform:translateY(-50%)'),"aanraakvlak moet 44px hoog zijn");
assert(/\.waarsch-volledig>summary\{[^}]*font-size:14px/.test(CSS_PRODUCTIE),"uitklaptekst minimaal 14px (functionele bediening)");

/* ---- Gedrag in de pagina: statusovergangen en vroege request (vm met minimale stubs) ---- */
{
  const vm=require("vm");
  const I=require("../interpretatie-engine.js");
  const maak=()=>{
    const ctx={console,Date,JSON,Number,String,Array,Object,Set,Map,Promise,AbortController,encodeURIComponent,
      S:{d:{},lat:null,lon:null,land:null,actieveWaarschuwingen:[],waarschuwingBriefingSleutel:""},
      teller:{briefing:0,risico:0,j:0,load:0},urls:[]};
    ctx.globalThis=ctx;ctx.WeatherNowInterpretatie={waarschuwingBriefingSleutel:I.waarschuwingBriefingSleutel};
    ctx.WeatherNowModelRisicoBij=()=>{ctx.teller.risico++;};
    ctx.normLand=x=>x?String(x).toUpperCase():null;
    vm.createContext(ctx);
    vm.runInContext(`function briefing(){teller.briefing++;if(WeatherNowInterpretatie)S.waarschuwingBriefingSleutel=WeatherNowInterpretatie.waarschuwingBriefingSleutel(S.actieveWaarschuwingen);}
      function j(url,opt){teller.j++;urls.push(url);const p=new Promise(()=>{});p.signal=opt.signal;return p;}
      async function load(lat,lon,label,stil,opslaan,land){teller.load++;S.lat=Number(lat);S.lon=Number(lon);}
      `+WAARSCHUWING_PAGINA_HELPERS+`;this.__helpers={weatherNowWaarschuwingStatusBij,weatherNowWaarschuwingAanvraag,get vroeg(){return weatherNowWaarschuwingVroeg;},load:()=>load};`,ctx);
    return ctx;
  };
  const c=maak(),h=c.__helpers,mist={titel:"Code geel: mist",niveau:"geel",plaatsSpecifiek:true};
  const stap=(lijst)=>{c.S.actieveWaarschuwingen=lijst;h.weatherNowWaarschuwingStatusBij();return c.teller.briefing;};
  assert.equal(stap([]),0,"leeg na lege briefing: niet opnieuw tekenen");
  assert.equal(stap([mist]),1,"leeg → actief: briefing opnieuw");
  assert.equal(stap([Object.assign({},mist,{tot:"later"})]),1,"zelfde waarschuwing (andere eindtijd): niet opnieuw tekenen");
  assert.equal(stap([]),2,"actief → leeg/geen dekking/onbereikbaar: briefing opnieuw (verwijdert de waarschuwingszin)");
  assert.equal(stap([]),2,"leeg → leeg: niet opnieuw");
  assert.equal(stap([Object.assign({},mist,{plaatsSpecifiek:false})]),2,"landbrede melding staat niet in de briefing: niet opnieuw");
  assert.equal(stap([Object.assign({},mist,{niveau:"oranje"})]),3,"andere ernst: briefing opnieuw");
  assert.equal(c.teller.risico,7,"Opvallend volgt iedere statusafronding");
  /* zonder engine: oud, veilig beleid */
  const c2=maak();c2.WeatherNowInterpretatie=null;c2.S.actieveWaarschuwingen=[mist];c2.__helpers.weatherNowWaarschuwingStatusBij();assert.equal(c2.teller.briefing,1);
  /* vroege request: start in load, hergebruikt bij exact dezelfde URL, anders afgebroken en opnieuw */
  const c3=maak(),h3=c3.__helpers;
  h3.load()(52.3508,5.2647,"Almere",false,true,"nl");
  assert.equal(c3.teller.j,1);assert.equal(c3.urls[0],"/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL");
  const ctl=new AbortController();
  h3.weatherNowWaarschuwingAanvraag("/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL",ctl);
  assert.equal(c3.teller.j,1,"dezelfde aanvraag hergebruikt de vroege request");
  assert.equal(h3.vroeg,null,"een vroege request wordt maar één keer gebruikt");
  h3.load()(52.3508,5.2647,"Almere",true,true,"NL");
  const vroeg=h3.vroeg;
  h3.weatherNowWaarschuwingAanvraag("/api/waarschuwingen?lat=51&lon=4&land=NL",new AbortController());
  assert(vroeg.controller.signal.aborted,"een andere aanvraag breekt de vroege request af");
  assert.equal(c3.teller.j,3,"en haalt de juiste locatie zelf op");
  assert.equal(c3.teller.load,2,"de oorspronkelijke load blijft draaien");
}

console.log("Warning-render contract groen: requeststates, kaartpresentatie, stabiele briefing en finale CSS hebben één base-build owner; bron, scope en filtering blijven ongewijzigd; de sortering volgt de bronprioriteit en elke waarschuwing blijft bereikbaar.");

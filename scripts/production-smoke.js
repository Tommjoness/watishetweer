"use strict";

const assert=require("assert");

const ROOT="https://watishetweer.nl";
const WWW="https://www.watishetweer.nl";
const verwacht=String(process.env.EXPECTED_SHA||process.argv[2]||"").trim();
const wachtMs=Number(process.env.SMOKE_POLL_MS||10000);
const pogingen=Number(process.env.SMOKE_ATTEMPTS||36);
const requestTimeoutMs=Number(process.env.SMOKE_REQUEST_TIMEOUT_MS||10000);
const retryDelayMs=Number(process.env.SMOKE_RETRY_DELAY_MS||300);

if(require.main===module&&!/^[0-9a-f]{7,40}$/i.test(verwacht))throw new Error("EXPECTED_SHA ontbreekt of is ongeldig voor production-smoke.");
if(!Number.isFinite(requestTimeoutMs)||requestTimeoutMs<1000||requestTimeoutMs>30000)throw new Error("SMOKE_REQUEST_TIMEOUT_MS moet tussen 1000 en 30000 ms liggen.");
const slaap=ms=>new Promise(r=>setTimeout(r,ms));

async function haal(url,opt={}){
  const maxPogingen=opt.retry===false?1:2;
  const timeoutMs=Number(opt.timeoutMs||requestTimeoutMs);
  let laatsteFout=null;
  for(let poging=1;poging<=maxPogingen;poging++){
    try{
      const response=await fetch(url,{
        redirect:opt.redirect||"follow",
        headers:{"user-agent":"WeatherNow-production-smoke/1.0","cache-control":"no-cache","accept":opt.accept||"*/*"},
        signal:AbortSignal.timeout(timeoutMs)
      });
      const text=await response.text();
      const transient=response.status===429||response.status>=500;
      if(transient&&poging<maxPogingen){
        console.log(`Tijdelijke HTTP ${response.status} voor ${url}; één retry.`);
        await slaap(retryDelayMs);
        continue;
      }
      return {response,text};
    }catch(e){
      laatsteFout=e;
      if(poging>=maxPogingen)throw e;
      console.log(`Tijdelijke fetchfout voor ${url}: ${e.message}; één retry.`);
      await slaap(retryDelayMs);
    }
  }
  throw laatsteFout||new Error(`Request naar ${url} mislukte.`);
}
function buildSha(html){return /<meta name="weather-build-sha" content="([^"]+)">/.exec(html)?.[1]||null;}
const SHA_ROUTES=["homepage","plaatsindex","almere","www","over","privacy","herfstvakantie","nachtzicht","park","maan"];
function veiligeSha(waarde){return waarde===null?"ontbreekt":/^[a-f0-9]{7,40}$/i.test(waarde)?waarde.toLowerCase():"ongeldig";}
function buildDiagnose(r,route,sha,nu=Date.now){
  const gevonden=buildSha(r.text);
  if(gevonden===sha)return null;
  const cache=r.response.headers.get("cf-cache-status"),age=r.response.headers.get("age");
  return {code:gevonden===null?"PRODUCTIE_SHA_ONTBREEKT":veiligeSha(gevonden)==="ongeldig"?"PRODUCTIE_SHA_ONGELDIG":"PRODUCTIE_SHA_AFWIJKEND",
    route:SHA_ROUTES.includes(route)?route:"onbekend",verwacht:veiligeSha(sha),waargenomen:veiligeSha(gevonden),
    status:Number.isInteger(r.response.status)&&r.response.status>=100&&r.response.status<=599?r.response.status:"onbekend",
    gemetenOp:new Date(nu()).toISOString(),cache:{cfCacheStatus:["HIT","MISS","DYNAMIC","BYPASS","EXPIRED","STALE","UPDATING","REVALIDATED","NONE","UNKNOWN"].includes(cache)?cache:"onbekend",
      age:typeof age==="string"&&/^\d{1,10}$/.test(age)?age:"onbekend"}};
}
function controleerBuildSha(r,route){
  const d=buildDiagnose(r,route,verwacht);
  if(d){console.error("::error::"+JSON.stringify(d));assert.fail(d.code);}
}
function geenNoindex(response,label){
  const robots=response.headers.get("x-robots-tag")||"";
  assert(!/noindex/i.test(robots),`${label}: productie mag geen x-robots-tag noindex hebben (${robots})`);
}
function leesJson(resultaat,label){
  try{return JSON.parse(resultaat.text);}
  catch(e){throw new Error(`${label}: response is geen geldige JSON (${e.message})`);}
}
function controleerCloudflare(response,label,opt={}){
  const hsts=opt.hsts!==false;
  assert.equal((response.headers.get("server")||"").toLowerCase(),"cloudflare",`${label}: response loopt niet aantoonbaar via Cloudflare`);
  assert(response.headers.get("cf-ray"),`${label}: Cloudflare CF-Ray ontbreekt`);
  if(hsts)assert.equal(response.headers.get("strict-transport-security"),"max-age=31536000",`${label}: HSTS-contract ontbreekt of wijkt af`);
}

function controleerWaarschuwingenContract(waarschuwingen){
  assert.equal(waarschuwingen.response.headers.get("x-wiw-edge-cache"),"BYPASS","waarschuwingen-sensor moet met no-cache de edge-routecache omzeilen");
  assert.equal(waarschuwingen.response.status,200,"waarschuwingen-API moet voor geldige coordinaten 200 teruggeven");
  controleerCloudflare(waarschuwingen.response,"waarschuwingen-API");
  const waarschuwing=leesJson(waarschuwingen,"waarschuwingen-API");
  assert(waarschuwing&&typeof waarschuwing==="object"&&!Array.isArray(waarschuwing),"waarschuwingen-API moet een JSON-object teruggeven");
  assert.equal(waarschuwing.land,"NL","waarschuwingen-API moet de expliciete landcode behouden");
  assert.equal(typeof waarschuwing.dekking,"boolean","waarschuwingen-API dekking moet boolean zijn");
  assert(Array.isArray(waarschuwing.lijst),"waarschuwingen-API lijst moet een array zijn");
  assert(waarschuwing.lijst.every(item=>item&&item.plaatsSpecifiek===true),"waarschuwingen-API mag alleen plaatsgebonden waarschuwingen publiceren");
}

/* Alle routes die hieronder op build-SHA worden vergeleken. Een nieuwe deployment
   verschijnt niet op iedere route op exact hetzelfde moment; de smoke begint pas
   te vergelijken als ze allemaal de verwachte build tonen. Blijft een route oud,
   dan faalt de smoke na het wachtbudget alsnog. */
/* Naast de weerpagina's één informatiepagina per type (Over, privacy, seizoen, Nachtzicht, park, Maan):
   ook die dragen de build-SHA van deze deployment. */
const INFO_ROUTES=["/over/","/privacy","/herfstvakantie/","/nachtzicht/","/nachtzicht/alde-feanen/","/maan/"].map(pad=>ROOT+pad);
const BUILD_ROUTES=[ROOT+"/",ROOT+"/weer/",ROOT+"/weer/almere/",WWW+"/",...INFO_ROUTES];

async function wachtOpExacteDeployment(){
  let laatst="",lastError=null,laatsteDiagnoses=[];
  for(let i=1;i<=pogingen;i++){
    try{
      const resultaten=await Promise.all(BUILD_ROUTES.map(url=>haal(url,{retry:false,timeoutMs:Math.min(requestTimeoutMs,4000)})));
      lastError=null;
      laatsteDiagnoses=resultaten.map((r,j)=>buildDiagnose(r,SHA_ROUTES[j],verwacht)).filter(Boolean);
      laatst=resultaten.map((r,j)=>`${BUILD_ROUTES[j].replace(/^https:\/\//,"")}=${r.response.status}/${veiligeSha(buildSha(r.text))}`).join(", ");
      if(resultaten.every(r=>r.response.ok&&buildSha(r.text)===verwacht)){
        console.log(`Production deployment zichtbaar op alle ${BUILD_ROUTES.length} buildroutes na poging ${i}: ${verwacht}.`);
        return resultaten[0];
      }
      console.log(`Wacht op production ${verwacht}: poging ${i}/${pogingen}, ${laatst}.`);
    }catch{lastError="PRODUCTIE_SHA_TRANSPORT";laatsteDiagnoses=[];console.log(`Wacht op production ${verwacht}: poging ${i}/${pogingen}, fetchfout=${lastError}.`);}
    if(i<pogingen)await slaap(wachtMs);
  }
  // Hoogstens tien vaste routerecords, eenmaal bij uitgeput wachtbudget. Geen extra requests.
  if(laatsteDiagnoses.length)console.error("::error::"+JSON.stringify(laatsteDiagnoses));
  throw new Error(`Production bereikte verwachte SHA niet op alle buildroutes: verwacht=${verwacht}, zichtbaar=${laatst||"onbekend"}, fout=${lastError||"geen"}`);
}

module.exports={haal,controleerWaarschuwingenContract,buildDiagnose,controleerBuildSha};

if(require.main===module)(async()=>{
  const root=await wachtOpExacteDeployment();
  assert(root.response.ok,"homepage is niet 2xx");
  controleerCloudflare(root.response,"homepage");
  geenNoindex(root.response,"homepage");
  assert(root.text.includes('<link rel="canonical" href="https://watishetweer.nl/">'),"homepage canonical ontbreekt");
  assert(root.text.includes('href="/weer/"'),"homepage mist crawlbare plaatsindex-link");
  assert(root.text.includes('href="/weer/almere/"'),"homepage mist crawlbare Almere-link");

  const sw=await haal(ROOT+"/sw.js");
  assert(sw.response.ok,"serviceworker is niet 2xx");
  controleerCloudflare(sw.response,"serviceworker");
  assert.equal(sw.response.headers.get("cache-control"),"public, no-store, max-age=0, must-revalidate","publieke serviceworker moet de zonecache omzeilen en bij ieder bezoek hervalideren");

  const robots=await haal(ROOT+"/robots.txt");
  assert(robots.response.ok,"robots.txt is niet 2xx");
  // robots.txt kan door Cloudflare op de edge worden behandeld buiten de normale
  // Pages asset-headerlaag. Bewaak hier Cloudflare-provenance en inhoud; HSTS wordt
  // hieronder streng gecontroleerd op meerdere gewone statische Pages-responses.
  controleerCloudflare(robots.response,"robots.txt",{hsts:false});
  geenNoindex(robots.response,"robots.txt");
  assert(/^User-agent: \*$/m.test(robots.text)&&/^Allow: \/$/m.test(robots.text),"robots.txt staat crawling niet correct toe");
  assert(robots.text.includes("Sitemap: https://watishetweer.nl/sitemap.xml"),"robots.txt mist canonieke sitemap");

  const sitemap=await haal(ROOT+"/sitemap.xml");
  assert(sitemap.response.ok,"sitemap.xml is niet 2xx");
  controleerCloudflare(sitemap.response,"sitemap.xml");
  geenNoindex(sitemap.response,"sitemap.xml");
  const sitemapLocs=[...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert(sitemapLocs.length>=32,"sitemap bevat onverwacht weinig indexeerbare URLs");
  for(const u of [ROOT+"/",ROOT+"/weer/",ROOT+"/weer/almere/",ROOT+"/weer/amsterdam/",ROOT+"/weer/rotterdam/"]){assert(sitemapLocs.includes(u),`sitemap mist ${u}`);}
  assert(!sitemap.text.includes("www.watishetweer.nl")&&!/[?](?:lat|lon)=/.test(sitemap.text),"sitemap bevat duplicaat-/share-URLs");

  const hub=await haal(ROOT+"/weer/");
  assert(hub.response.ok,"/weer/ is niet 2xx");
  controleerCloudflare(hub.response,"/weer/");
  geenNoindex(hub.response,"/weer/");
  assert(hub.text.includes('<link rel="canonical" href="https://watishetweer.nl/weer/">'),"plaatsindex canonical ontbreekt");
  assert(hub.text.includes('href="/weer/almere/"')&&hub.text.includes("Weer per plaats"),"plaatsindex mist crawlbare inhoud");
  controleerBuildSha(hub,"plaatsindex");

  const almere=await haal(ROOT+"/weer/almere/");
  assert(almere.response.ok,"Almere-route is niet 2xx");
  controleerCloudflare(almere.response,"/weer/almere/");
  geenNoindex(almere.response,"/weer/almere/");
  controleerBuildSha(almere,"almere");
  assert(almere.text.includes("<title>Weer Almere vandaag, morgen en per uur</title>"),"Almere-route mist unieke title");
  assert(almere.text.includes('<link rel="canonical" href="https://watishetweer.nl/weer/almere/">'),"Almere-route mist unieke canonical");
  assert(!almere.text.includes('<base href="/">'),"Almere-route mag geen door productie-CSP geblokkeerde root-base bevatten");
  assert((almere.response.headers.get("content-security-policy")||"").includes("base-uri 'none'"),"Almere-route mist strikte base-uri 'none' in de productieheader");
  for(const asset of ["/manifest.json","/icon-192.png","/privacy"])assert(almere.text.includes(`href="${asset}"`),`Almere-route mist root-absoluut asset ${asset}`);
  assert(!/url\(['"]?(?:bodoni-moda|instrument-sans|dm-mono)-latin-/.test(almere.text),"Almere-route bevat relatief fontpad");
  assert(almere.text.includes("WEATHER NOW PLAATSROUTE")&&almere.text.includes('"slug":"almere"'),"Almere-route mist routebootstrap");
  assert(almere.text.includes("Weer in Almere"),"Almere-route mist zichtbare prerendercontext");

  const wwwRedirect=await haal(WWW+"/",{redirect:"manual"});
  assert([301,302,307,308].includes(wwwRedirect.response.status),`www-homepage moet redirecten naar canonieke host, status=${wwwRedirect.response.status}`);
  const locatie=wwwRedirect.response.headers.get("location");
  assert(locatie,"www-homepage redirect mist Location-header");
  const doel=new URL(locatie,WWW+"/");
  assert.equal(doel.origin+doel.pathname,ROOT+"/","www-homepage redirect niet naar canonieke root");

  const www=await haal(WWW+"/");
  assert(www.response.ok,"www-homepage is niet 2xx na redirects");
  controleerCloudflare(www.response,"www-homepage");
  geenNoindex(www.response,"www-homepage");
  assert(www.text.includes('<link rel="canonical" href="https://watishetweer.nl/">'),"www-homepage canonicaliseert niet naar root");
  controleerBuildSha(www,"www");

  const share=await haal(ROOT+"/?lat=52.3508&lon=5.2647&plaats=Almere&land=NL");
  assert(share.response.ok,"share-URL is niet 2xx");
  assert(share.text.includes('<link rel="canonical" href="https://watishetweer.nl/">'),"share-URL mag geen aparte canonical krijgen");

  const zonderSlash=await haal(ROOT+"/weer/almere");
  assert(zonderSlash.response.ok,"clean URL voor Almere is niet bereikbaar");
  assert(zonderSlash.text.includes('<link rel="canonical" href="https://watishetweer.nl/weer/almere/">'),"clean URL canonicaliseert niet naar trailing-slash route");

  const onbekend=await haal(ROOT+"/weer/dit-bestaat-niet/");
  assert.equal(onbekend.response.status,404,"onbekende plaatsroute moet echte 404 zijn en geen thin page");

  const plaatsnaam=await haal(ROOT+"/api/plaatsnaam?lat=52.3508&lon=5.2647",{accept:"application/json"});
  assert.equal(plaatsnaam.response.status,200,"plaatsnaam-API moet voor geldige coordinaten 200 teruggeven");
  controleerCloudflare(plaatsnaam.response,"plaatsnaam-API");
  const plaats=leesJson(plaatsnaam,"plaatsnaam-API");
  assert(plaats&&typeof plaats==="object"&&!Array.isArray(plaats),"plaatsnaam-API moet een JSON-object teruggeven");
  assert(Object.prototype.hasOwnProperty.call(plaats,"naam")&&Object.prototype.hasOwnProperty.call(plaats,"land"),"plaatsnaam-API mist naam/land-contract");
  assert(plaats.naam===null||typeof plaats.naam==="string","plaatsnaam-API naam moet string of null zijn");
  assert(plaats.land===null||typeof plaats.land==="string","plaatsnaam-API land moet string of null zijn");

  const neerslag=await haal(ROOT+"/api/neerslag?lat=52.3508&lon=5.2647&land=NL",{accept:"application/json"});
  assert.equal(neerslag.response.status,200,"neerslag-API moet voor geldige coordinaten binnen KNMI-dekking 200 teruggeven");
  controleerCloudflare(neerslag.response,"neerslag-API");
  const regen=leesJson(neerslag,"neerslag-API");
  assert(regen&&typeof regen==="object"&&!Array.isArray(regen),"neerslag-API moet een JSON-object teruggeven");
  assert.equal(typeof regen.beschikbaar,"boolean","neerslag-API beschikbaar moet boolean zijn");
  assert.equal(regen.provider,"knmi","neerslag-API moet binnen KNMI-dekking de KNMI-provider selecteren");
  if(regen.beschikbaar){
    assert(regen.actueel&&typeof regen.actueel==="object","beschikbare neerslag-API mist actuele KNMI-puntwaarde");
    assert.equal(regen.bron,"KNMI","beschikbare neerslag-API moet KNMI als bron noemen");
  }else{
    assert.equal(regen.reden,"KNMI-neerslag tijdelijk niet beschikbaar","gedegradeerde neerslag-API mag geen intern providerdetail publiceren");
  }

  const {observeer}=await import("./waarschuwing-responscontrole.mjs");
  const fs=require("fs"),path=require("path");
  // De bestaande aanvraag blijft dezelfde sensor. Geen verborgen retry vóór de
  // classifier: ook een eerste 503 gevolgd door klaargezette 200 moet rood zijn.
  const context=process.env.RUNNER_TEMP?JSON.parse(fs.readFileSync(path.join(process.env.RUNNER_TEMP,"ap2c-context.json"),"utf8")):null;
  const waarschuwingControle=await observeer({
    deadline:context?context.deadline:Date.now()+22*60*1000,
    haal:()=>haal(ROOT+"/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL",{accept:"application/json",retry:false,timeoutMs:10000}),
    contract:waarschuwingen=>{
      controleerWaarschuwingenContract(waarschuwingen);
    },
    publiceer:r=>{if(process.env.RUNNER_TEMP)fs.writeFileSync(path.join(process.env.RUNNER_TEMP,"ap2c-resultaat.json"),JSON.stringify(r));}
  });
  assert(waarschuwingControle.compleet&&!["hard","unknown"].includes(waarschuwingControle.uitkomst),"waarschuwingsresponscontrole: interne fout, contractfout, onbekende diagnose of onvoltooide observatie");

  /* Park- en vakantiepagina's (verslag B6). De statische pagina's moeten bereikbaar
     zijn en de runtime-configuratie bevatten (anders faalt de smoke). Voor de
     dynamische verwachting scheiden we drie uitkomsten die nooit samenvloeien tot
     "geslaagd": datalevering bewezen, alleen het foutcontract bewezen en een
     controle die niet kon worden uitgevoerd (zie bronbeschikbaarheid.js). Een
     providerstoring laat de smoke niet falen, maar wordt altijd zichtbaar
     gemeld (waarschuwing, stapoverzicht en de eindregel); een kapot contract wel. */
  for(const [pad,marker] of [["/nachtzicht/alde-feanen/",'id="nz-config"'],["/herfstvakantie/",'id="seizoen-config"']]){
    const pagina=await haal(ROOT+pad);
    assert(pagina.response.ok,`${pad} is niet 2xx`);
    assert(pagina.text.includes(marker),`${pad} mist de runtime-configuratie (${marker})`);
  }
  const bron=require("./bronbeschikbaarheid.js");
  let reserveRuw;
  try{
    const reserve=await haal(ROOT+"/api/forecast?lat=52.3508&lon=5.2647",{accept:"application/json"});
    controleerCloudflare(reserve.response,"forecast-reserveroute");
    let json=null;
    try{json=JSON.parse(reserve.text);}catch(e){json=null;}
    assert(json&&typeof json==="object"&&!Array.isArray(json),"forecast-reserveroute moet een JSON-object teruggeven");
    reserveRuw={status:reserve.response.status,bron:reserve.response.headers.get("x-wiw-weather-source"),json};
  }catch(e){
    if(e&&e.name==="AssertionError")throw e;
    reserveRuw={fout:String(e&&e.message||e)};
  }
  /* Open-Meteo zelf wordt hier bewust niet live aangeroepen: Open-Meteo vraagt om
     in CI geen live API-aanroepen te doen (ticket #235915, 20 november 2026) en
     deze smoke draait ieder uur op gedeelde GitHub-runners. De uitkomst blijft
     daarom eerlijk "controle niet uitgevoerd" (geen volledige acceptatie); de
     echte beschikbaarheid van Open-Meteo wordt buiten GitHub Actions bewaakt
     (docs/open-meteo-monitoring.md). */
  const openMeteoRuw={fout:"niet in CI gecontroleerd: live Open-Meteo is uit GitHub Actions gehaald; beschikbaarheid wordt buiten CI bewaakt"};
  const reserveUitkomst=bron.beoordeelReserve(reserveRuw),openMeteoUitkomst=bron.beoordeelOpenMeteo(openMeteoRuw);
  const bronOordeel=bron.samenvatting(openMeteoUitkomst,reserveUitkomst);
  console.log(`BRONBESCHIKBAARHEID PARK/VAKANTIE: ${bronOordeel.tekst}`);
  if(!bronOordeel.volledig)console.log(`::warning::Beperkte acceptatie: ${bronOordeel.tekst}`);
  if(process.env.GITHUB_STEP_SUMMARY){
    require("fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY,`### Bronbeschikbaarheid park- en vakantiepagina's\n\n- Open-Meteo: **${openMeteoUitkomst.uitkomst}** (${openMeteoUitkomst.reden})\n- Reserveroute: **${reserveUitkomst.uitkomst}** (${reserveUitkomst.reden})\n- Oordeel: ${bronOordeel.volledig?"volledig":"**beperkt**"}. ${bronOordeel.tekst}\n`);
  }
  const reserveTekst=bronOordeel.volledig?"datalevering park/vakantie bewezen":"MET BEPERKING: "+bronOordeel.tekst;

  console.log(`PRODUCTION-SMOKE GESLAAGD: ${verwacht}; exacte Cloudflare-build, HSTS op statische/API-routes, homepage/www-redirect, robots, sitemap, kernroutes, build-SHA op weer- en informatiepagina's, park- en vakantiepagina, ${reserveTekst}, share-canonical, 404 en alle drie API-contracten zijn publiek coherent.`);
})().catch(e=>{console.error(e&&e.stack||e);process.exit(1);});

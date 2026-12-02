"use strict";

/* E2E-proef van de Open-Meteo-bewaker met ECHTE Open-Meteo-hostnamen. Draait uitsluitend binnen een
   netwerknamespace zonder route naar buiten (CI: stap bewaakt_isolatie_e2e van de test-job,
   `sudo unshare --net` + loopback; lokaal: `unshare -n`).

   Fail-closed: vóór de eerste aanroep naar een echte hostnaam bewijst het script dat de isolatie werkt
   (alleen interface lo, geen standaardroute, TCP naar 192.0.2.1 onbereikbaar). Lukt dat niet, dan stopt het
   met exitcode 1 zonder één aanvraag te doen. Daardoor veroorzaakt deze proef nooit live providerverkeer,
   ook niet als de bewaker defect is: dan faalt de aanroep op de ontbrekende route en ontbreekt de logregel
   van de bewaker, en de proef wordt rood.

   Per kanaal: met bewaker (fout van de bewaker + logregel) en zonder bewaker als controle (fout van het
   netwerk, géén logregel). Browser: Chromium (indien aanwezig) met bewaker. WebKit draait in deze job niet
   (geen binary op de runner); WebKit wordt in de Playwright-container getoetst met de sentinel en de canarie. */

const fs=require("fs");
const os=require("os");
const path=require("path");
const net=require("net");
const {spawnSync}=require("child_process");

const BEWAKER=path.join(__dirname,"geen-live-openmeteo.cjs");
const map=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-om-e2e-"));
const fouten=[];
const LEEG=path.join(map,"zonder-bewaker","geen-live-openmeteo.cjs");
fs.mkdirSync(path.dirname(LEEG),{recursive:true});fs.writeFileSync(LEEG,"/* lege stand-in: geen bewaker (controle in de netwerknamespace) */\n");

function isolatieBewijs(){
  const ifs=fs.readFileSync("/proc/net/dev","utf8").split("\n").slice(2).map(r=>r.split(":")[0].trim()).filter(Boolean);
  if(ifs.join(",")!=="lo")return "andere interfaces dan lo: "+ifs.join(",");
  const r4=fs.readFileSync("/proc/net/route","utf8").trim().split("\n").slice(1);
  if(r4.some(r=>r.split(/\s+/)[1]==="00000000"))return "IPv4-standaardroute aanwezig";
  const r6=fs.existsSync("/proc/net/ipv6_route")?fs.readFileSync("/proc/net/ipv6_route","utf8").trim().split("\n").filter(Boolean):[];
  if(r6.some(r=>!/\slo$/.test(r)))return "IPv6-route buiten lo aanwezig";
  return null;
}

const NODE_KANALEN={
  "fetch":`fetch("https://api.open-meteo.com/v1/forecast?latitude=52&longitude=5",{signal:AbortSignal.timeout(4000)}).then(()=>"bereikt",e=>(e.cause&&e.cause.message)||e.message)`,
  "https.get":`new Promise(r=>{try{require("https").get("https://geocoding-api.open-meteo.com/v1/search?name=x",{timeout:4000},()=>r("bereikt")).on("error",e=>r(e.message));}catch(e){r(e.message);}})`,
  "dns.lookup":`new Promise(r=>require("dns").lookup("air-quality-api.open-meteo.com",e=>r(e?e.message:"bereikt")))`,
  "dns.resolve4":`new Promise(r=>require("dns").resolve4("historical-forecast-api.open-meteo.com",e=>r(e?e.message:"bereikt")))`,
  "dns.promises.resolve":`require("dns").promises.resolve("customer-api.open-meteo.com").then(()=>"bereikt",e=>e.message)`,
  "net.connect":`new Promise(r=>{const s=require("net").connect(443,"archive-api.open-meteo.com");s.setTimeout(4000,()=>{s.destroy();r("tijdslimiet");});s.on("error",e=>r(e.message));s.on("connect",()=>{s.destroy();r("bereikt");});})`,
  "tls.connect":`new Promise(r=>{const s=require("tls").connect(443,"ensemble-api.open-meteo.com",{servername:"ensemble-api.open-meteo.com"});s.setTimeout(4000,()=>{s.destroy();r("tijdslimiet");});s.on("error",e=>r(e.message));s.on("secureConnect",()=>{s.destroy();r("bereikt");});})`,
  "http2.connect":`new Promise(r=>{const c=require("http2").connect("https://marine-api.open-meteo.com");c.on("error",e=>{c.destroy();r(e.message);});setTimeout(()=>{c.destroy();r("tijdslimiet");},4000);})`
};
const BEWAKERFOUT=/live Open-Meteo is in CI geblokkeerd/;

function draai(kanaal,metBewaker){
  const log=path.join(map,`${kanaal}-${metBewaker?"met":"zonder"}.jsonl`);
  /* Controle zonder bewaker: een lege stand-in met dezelfde bestandsnaam. Zo vult de bewaker van dit (bewaakte)
     ouderproces het kind niet alsnog aan, en bewijst de controle dat de netwerknamespace zelf alles tegenhoudt. */
  const env={...process.env,GEEN_LIVE_OPENMETEO_LOG:log,NODE_OPTIONS:`--require=${metBewaker?BEWAKER:LEEG}`};
  const r=spawnSync(process.execPath,["-e",`Promise.resolve(${NODE_KANALEN[kanaal]}).then(u=>{console.log(JSON.stringify(u));process.exit(0);})`],{env,encoding:"utf8",timeout:20000});
  const uit=(()=>{try{return JSON.parse(r.stdout.trim().split("\n").pop());}catch(e){return "geen uitvoer: "+r.stderr.slice(0,200);}})();
  const regels=fs.existsSync(log)?fs.readFileSync(log,"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)):[];
  return {uit,pogingen:regels.filter(x=>x.kanaal!=="actief"&&!x.info),actief:regels.filter(x=>x.kanaal==="actief").length};
}

async function browser(){
  let pw;try{pw=require("playwright");}catch(e){return {overgeslagen:"geen playwright"};}
  const pad=require(path.join(__dirname,"..","vind-browser.js")).vindBrowser();
  const log=path.join(map,"chromium.jsonl");
  const code=`
const http=require("http");const {chromium}=require(${JSON.stringify(require.resolve("playwright"))});
(async()=>{const s=http.createServer((q,a)=>{a.setHeader("content-type","text/html");a.end('<!doctype html><link rel="preconnect" href="https://api.open-meteo.com" crossorigin><title>t</title>');});
await new Promise(r=>s.listen(0,"127.0.0.1",r));const root="http://127.0.0.1:"+s.address().port;
const b=await chromium.launch({headless:true,executablePath:${JSON.stringify(pad||"")}||undefined});const p=await b.newPage();await p.goto(root+"/");
const u={};u.zonder=await p.evaluate(async()=>{try{await fetch("https://api.open-meteo.com/v1/forecast?x=1");return "bereikt";}catch(e){return "fout";}});
u.beacon=await p.evaluate(()=>navigator.sendBeacon("https://geocoding-api.open-meteo.com/b","x"));await p.waitForTimeout(700);
u.ws=await p.evaluate(()=>new Promise(r=>{try{const w=new WebSocket("wss://marine-api.open-meteo.com/ws");w.onopen=()=>r("open");w.onclose=e=>r("gesloten "+e.code);setTimeout(()=>r("tijdslimiet"),3000);}catch(e){r("throw");}}));
await p.route("**/*",r=>r.continue());
u.verder=await p.evaluate(async()=>{try{await fetch("https://air-quality-api.open-meteo.com/v1/air-quality?x=1");return "bereikt";}catch(e){return "fout";}});
await b.close();s.close();console.log(JSON.stringify(u));})().catch(e=>{console.error(e);process.exit(1);});`;
  const bestand=path.join(map,"chromium.js");fs.writeFileSync(bestand,code);
  const r=spawnSync(process.execPath,[bestand],{env:{...process.env,GEEN_LIVE_OPENMETEO_LOG:log,NODE_OPTIONS:`--require=${BEWAKER}`},encoding:"utf8",timeout:90000});
  let uit;try{uit=JSON.parse(r.stdout.trim().split("\n").pop());}catch(e){return {fout:"geen uitvoer: "+(r.stderr||"").slice(0,300)};}
  const regels=fs.existsSync(log)?fs.readFileSync(log,"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)):[];
  return {uit,kanalen:regels.filter(x=>x.kanaal!=="actief"&&!x.info).map(x=>x.kanaal+" "+new URL(x.doel.split(" ")[0]).hostname)};
}

(async()=>{
  const isolatie=isolatieBewijs();
  if(isolatie){console.error("GEEN netwerkisolatie, proef met echte hosts NIET uitgevoerd: "+isolatie);process.exit(1);}
  const tcp=await new Promise(r=>{const s=net.connect({host:"192.0.2.1",port:443});s.setTimeout(3000,()=>{s.destroy();r("tijdslimiet");});s.on("error",e=>r(e.code));s.on("connect",()=>{s.destroy();r("VERBONDEN");});});
  if(!/ENETUNREACH|EHOSTUNREACH/.test(tcp)){console.error("GEEN netwerkisolatie (TCP naar 192.0.2.1: "+tcp+"), proef met echte hosts NIET uitgevoerd");process.exit(1);}
  console.log(`Isolatie bewezen: alleen lo, geen standaardroute, TCP 192.0.2.1 = ${tcp}. Node ${process.version}.`);

  for(const kanaal of Object.keys(NODE_KANALEN)){
    const met=draai(kanaal,true),zonder=draai(kanaal,false);
    const okMet=typeof met.uit==="string"&&BEWAKERFOUT.test(met.uit)&&met.pogingen.length>=1&&met.actief>=1;
    const okZonder=typeof zonder.uit==="string"&&!BEWAKERFOUT.test(zonder.uit)&&zonder.uit!=="bereikt"&&zonder.pogingen.length===0&&zonder.actief===0;
    console.log(`  ${kanaal}: met bewaker ${okMet?"geblokkeerd en vastgelegd":"FOUT ("+JSON.stringify(met)+")"}; zonder bewaker (controle) ${okZonder?"gestopt door de isolatie: "+zonder.uit.slice(0,60):"FOUT ("+JSON.stringify(zonder).slice(0,200)+")"}`);
    if(!okMet)fouten.push(kanaal+" met bewaker");
    if(!okZonder)fouten.push(kanaal+" controle zonder bewaker");
  }
  const b=await browser();
  if(b.overgeslagen)console.log("  Chromium: overgeslagen ("+b.overgeslagen+")");
  else if(b.fout){fouten.push("Chromium: "+b.fout);console.log("  Chromium: FOUT "+b.fout);}
  else{
    /* De beacon wordt asynchroon verstuurd: geblokkeerd door het vangnet ("browser") of, als hij pas na de
       continue-route aankomt, preventief door die route ("browser-continue"). Beide zijn geblokkeerd. */
    const verwacht=[["browser api.open-meteo.com"],["browser geocoding-api.open-meteo.com","browser-continue geocoding-api.open-meteo.com"],["browser-continue air-quality-api.open-meteo.com"],["browser-websocket marine-api.open-meteo.com"]];
    const ok=b.uit.zonder==="fout"&&b.uit.verder==="fout"&&b.uit.ws==="gesloten 1008"&&verwacht.every(vs=>vs.some(v=>b.kanalen.includes(v)));
    console.log(`  Chromium: ${ok?"fetch, beacon, route.continue() en WebSocket geblokkeerd en vastgelegd":"FOUT"} (${JSON.stringify(b)})`);
    if(!ok)fouten.push("Chromium");
  }
  fs.rmSync(map,{recursive:true,force:true});
  if(fouten.length){console.error("E2E bewaker met echte hosts mislukt: "+fouten.join(", "));process.exit(1);}
  console.log("E2E bewaker met echte Open-Meteo-hosts geslaagd (binnen netwerkisolatie, geen providerverkeer mogelijk).");
})().catch(e=>{console.error(e);process.exit(1);});

"use strict";

/* Canarie van de bewaker tegen live Open-Meteo (fase B). Draait als laatste bewaakte stap van iedere bewaakte
   job (id bewaakt_canarie), met dezelfde NODE_OPTIONS als de job, en bewijst dat de bewaker in deze omgeving
   niet alleen geladen is maar ook werkt.

   Veilig, ook bij een (gedeeltelijk) defecte bewaker:
   - de canarie gebruikt uitsluitend de sentinel canarie.open-meteo.invalid (RFC 6761: .invalid is gereserveerd
     en nooit resolveerbaar). Werkt een kanaal van de bewaker niet, dan is het ergste gevolg een DNS-vraag voor
     een .invalid-naam die NXDOMAIN oplevert (restpunt R5); er gaat nooit verkeer naar Open-Meteo;
   - ontbreken de kenmerken van de bewaker, dan doet de canarie geen enkele netwerkaanroep en faalt;
   - elke aanroep heeft een korte time-out.

   Uitvoer: per kanaal "geblokkeerd" (de bewakerfout kwam terug) of een andere uitkomst, als regel
   {kanaal:"canarie-resultaat"} in het log. De bewaker legt de geblokkeerde aanroepen zelf vast (canarie:true);
   de controle eist beide.
   Gebruik: node geen-live-openmeteo-canarie.cjs [--browsers chromium,webkit] */

const fs=require("fs");
const path=require("path");
const crypto=require("crypto");

const HOST="canarie.open-meteo.invalid";
const KENMERK=Symbol.for("wiw.geenLiveOpenMeteo");
const BEWAKERFOUT=/live Open-Meteo is in CI geblokkeerd/;
const TIMEOUT_MS=1500;

const argIdx=process.argv.indexOf("--browsers");
const browsers=argIdx>0?String(process.argv[argIdx+1]||"").split(",").map(s=>s.trim()).filter(Boolean):[];
const onbekend=browsers.filter(b=>!["chromium","webkit"].includes(b));

const bewakerPad=Object.keys(require.cache).find(p=>/geen-live-openmeteo\.cjs$/.test(p));
const kenmerken={
  dns:!!require("dns")[KENMERK],
  kindprocessen:!!require("child_process")[KENMERK],
  module:!!require("module")[KENMERK],
  geladen:!!bewakerPad
};
const fouten=[];
if(onbekend.length)fouten.push("onbekende browser(s): "+onbekend.join(","));
const kanalen={};

function metTimeout(belofte){
  let t;
  return Promise.race([belofte,new Promise(r=>{t=setTimeout(()=>r({tijdslimiet:true}),TIMEOUT_MS);})]).finally(()=>clearTimeout(t));
}
const uitkomst=e=>e&&e.tijdslimiet?"tijdslimiet":e&&(BEWAKERFOUT.test(e.message||"")||BEWAKERFOUT.test((e.cause&&e.cause.message)||""))?"geblokkeerd":"anders: "+((e&&(e.code||(e.cause&&e.cause.code)||e.message))||"geen fout");

async function nodeKanalen(){
  const http=require("http"),https=require("https"),dns=require("dns");
  const proeven={
    "fetch":()=>fetch("https://"+HOST+"/fetch",{signal:AbortSignal.timeout(TIMEOUT_MS)}).then(()=>({bereikt:true})),
    "http.request":()=>new Promise((res,rej)=>{try{const q=http.request("http://"+HOST+"/http",{timeout:TIMEOUT_MS});q.on("error",rej);q.on("timeout",()=>q.destroy());q.on("response",()=>res({bereikt:true}));q.end();}catch(e){rej(e);}}),
    "https.get":()=>new Promise((res,rej)=>{try{const q=https.get("https://"+HOST+"/https",{timeout:TIMEOUT_MS});q.on("error",rej);q.on("timeout",()=>q.destroy());q.on("response",()=>res({bereikt:true}));}catch(e){rej(e);}}),
    "dns":()=>new Promise((res,rej)=>dns.lookup(HOST,(e)=>e?rej(e):res({bereikt:true}))),
    "dns.resolve4":()=>new Promise((res,rej)=>dns.resolve4(HOST,(e)=>e?rej(e):res({bereikt:true}))),
    "dns.Resolver.resolve4":()=>new Promise((res,rej)=>{const r=new dns.Resolver({timeout:TIMEOUT_MS,tries:1});r.resolve4(HOST,(e)=>e?rej(e):res({bereikt:true}));}),
    "dns.promises.resolve4":()=>dns.promises.resolve4(HOST).then(()=>({bereikt:true}))
  };
  for(const [naam,proef] of Object.entries(proeven)){
    try{const r=await metTimeout(Promise.resolve().then(proef));kanalen[naam]=r&&r.tijdslimiet?"tijdslimiet":"niet geblokkeerd";}
    catch(e){kanalen[naam]=uitkomst(e);}
  }
  /* Geblokkeerd telt alleen als de bewaker precies dit kanaal zelf vastlegde. Zo valt een ontbrekende patch op,
     ook als een andere laag van de bewaker (bijvoorbeeld dns.lookup onder fetch) de aanroep alsnog tegenhield. */
  const log=logRegels();
  for(const naam of Object.keys(proeven)){
    if(kanalen[naam]==="geblokkeerd"&&!log.some(j=>j.canarie===true&&j.kanaal===naam))kanalen[naam]="anders: niet als "+naam+" vastgelegd door de bewaker";
  }
}
function logRegels(){
  const log=process.env.GEEN_LIVE_OPENMETEO_LOG;
  if(!log||!fs.existsSync(log))return [];
  return fs.readFileSync(log,"utf8").split("\n").map(r=>{try{return JSON.parse(r);}catch(e){return null;}}).filter(Boolean);
}

async function browserKanalen(){
  if(!browsers.length)return;
  const pw=require("playwright");
  for(const naam of browsers.filter(b=>!onbekend.includes(b))){
    const sleutel="browser:"+naam;
    let b;
    try{
      b=await pw[naam].launch({headless:true});
      const c=await b.newContext({serviceWorkers:"block"});
      const p=await c.newPage();
      const r=await p.evaluate(async u=>{try{await fetch(u);return "bereikt";}catch(e){return "fout";}},"https://"+HOST+"/"+naam);
      /* Geblokkeerd telt alleen als de bewaker het verzoek zelf vastlegde (vangnet), niet bij een gewone DNS-fout. */
      const vastgelegd=logRegels().some(j=>j.canarie===true&&/^browser/.test(j.kanaal)&&j.doel==="https://"+HOST+"/"+naam);
      kanalen[sleutel]=r==="fout"&&vastgelegd?"geblokkeerd":"anders: "+r+(vastgelegd?"":", niet vastgelegd door de bewaker");
      /* WebSocket (R6): geblokkeerd alleen bij sluiten met 1008 vóór iedere verbinding én een bewakerregel. */
      const wsUrl="wss://"+HOST+"/"+naam+"/ws";
      const w=await p.evaluate(u=>new Promise(k=>{try{const s=new WebSocket(u);s.onopen=()=>k("open");s.onclose=e=>k("gesloten "+e.code);setTimeout(()=>k("tijdslimiet"),3000);}catch(e){k("throw");}}),wsUrl);
      const wsVastgelegd=logRegels().some(j=>j.canarie===true&&j.kanaal==="browser-websocket"&&j.doel===wsUrl);
      kanalen["browser-ws:"+naam]=w==="gesloten 1008"&&wsVastgelegd?"geblokkeerd":"anders: "+w+(wsVastgelegd?"":", niet vastgelegd door de bewaker");
    }catch(e){const m="anders: "+String(e&&e.message||e).split("\n")[0].slice(0,160);kanalen[sleutel]=kanalen[sleutel]||m;kanalen["browser-ws:"+naam]=kanalen["browser-ws:"+naam]||m;}
    finally{if(b)await b.close().catch(()=>{});}
  }
}

function schrijfResultaat(ok){
  const e=process.env;
  const regel={tijd:new Date().toISOString(),kanaal:"canarie-resultaat",ok,kanalen,browsers,kenmerken,fouten,
    versie:(bewakerPad&&require(bewakerPad).VERSIE)||"",
    sha256:bewakerPad?crypto.createHash("sha256").update(fs.readFileSync(bewakerPad)).digest("hex"):"",
    nonce:e.GEEN_LIVE_OPENMETEO_NONCE||"",pid:process.pid,ppid:process.ppid,script:path.relative(process.cwd(),__filename),
    stap:e.GITHUB_ACTION||"",job:e.GITHUB_JOB||"",run:e.GITHUB_RUN_ID||"",poging:e.GITHUB_RUN_ATTEMPT||""};
  try{fs.appendFileSync(e.GEEN_LIVE_OPENMETEO_LOG,JSON.stringify(regel)+"\n");}
  catch(x){console.error("canarie: kan het resultaat niet vastleggen: "+x.message);return false;}
  return true;
}

(async()=>{
  if(!Object.values(kenmerken).every(Boolean)){
    fouten.push("bewaker niet (volledig) geladen: "+JSON.stringify(kenmerken)+"; geen netwerkaanroep gedaan");
  }else{
    await nodeKanalen();
    await browserKanalen();
    for(const [k,v] of Object.entries(kanalen))if(v!=="geblokkeerd")fouten.push(`${k}: ${v}`);
  }
  const ok=fouten.length===0;
  const vastgelegd=schrijfResultaat(ok);
  for(const [k,v] of Object.entries(kanalen))console.log(`  canarie ${k}: ${v}`);
  if(ok&&vastgelegd){console.log(`Canarie geslaagd: ${Object.keys(kanalen).length} kanalen geblokkeerd vóór het netwerk.`);process.exit(0);}
  console.error("Canarie mislukt:\n  "+fouten.join("\n  "));
  process.exit(1);
})().catch(e=>{fouten.push(String(e&&e.stack||e));schrijfResultaat(false);console.error(e);process.exit(1);});

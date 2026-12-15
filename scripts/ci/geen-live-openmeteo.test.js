"use strict";

/* Toetst de CI-bewaker tegen live Open-Meteo (fase B) zonder ooit providerverkeer te kunnen veroorzaken:
   - alle gedragsproeven gebruiken uitsluitend de sentinel *.open-meteo.invalid (RFC 6761: nooit resolveerbaar);
     de herkenning van echte Open-Meteo-hosts wordt als pure functie getoetst, zonder netwerk;
   - ieder proefproces laadt vóór de bewaker een onafhankelijke isolatielaag (netwerk-isolatie-proef.cjs) die
     elke netwerkaanroep buiten loopback weigert en vastlegt; een proefbrowser krijgt daarnaast een eigen
     catch-all resolverregel (Chromium) en een opnameproxy als enige uitgang (Chromium en WebKit);
   - proeven met ECHTE Open-Meteo-hostnamen staan niet hier maar in geen-live-openmeteo-e2e.js en draaien
     alleen in een netwerknamespace (CI: stap bewaakt_isolatie_e2e van de test-job).
   Onderdelen: A pure herkenning, B Node-kanalen, C defecte bewaker (isolatie vangt op), D strenge modus,
   E kindprocessen, F controle (alle faalwijzen), G canarie (ook met defecte of ontbrekende bewaker),
   H Playwright (Chromium; WebKit verplicht in de Playwright-container), H2 ESM-import, H3 samen met de Access-preload,
   I workflowcontract met mutaties, I2 voorscan van de previewjobs op de eigen boom, J statische WebSocket-poort,
   J2 statisch contract op de service worker van de site. */

const assert=require("assert");
const fs=require("fs");
const os=require("os");
const path=require("path");
const {spawnSync}=require("child_process");

const BEWAKER=path.join(__dirname,"geen-live-openmeteo.cjs");
const CONTROLE=path.join(__dirname,"geen-live-openmeteo-controle.js");
const CANARIE=path.join(__dirname,"geen-live-openmeteo-canarie.cjs");
const ISOLATIE=path.join(__dirname,"netwerk-isolatie-proef.cjs");
const PROXY=path.join(__dirname,"opname-proxy.cjs");
const VIND=path.join(__dirname,"..","vind-browser.js");
const ROOT=path.join(__dirname,"..","..");
const map=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-geen-om-"));
const NONCE="0123456789abcdef0123456789abcdef";
const GH={GITHUB_RUN_ID:"4242",GITHUB_RUN_ATTEMPT:"1",GITHUB_JOB:"proefjob"};
const hash=b=>require("crypto").createHash("sha256").update(fs.readFileSync(b)).digest("hex");
let teller=0;
const tmp=n=>path.join(map,`${++teller}-${n}`);
const regels=log=>fs.existsSync(log)?fs.readFileSync(log,"utf8").split("\n").filter(Boolean).map(r=>JSON.parse(r)):[];

/* Een proefproces: isolatielaag eerst, dan de bewaker (of een variant). */
function draai(code,{bewaker=BEWAKER,extraEnv={},timeout=120000}={}){
  const bestand=tmp("proef.js");fs.writeFileSync(bestand,code);
  const log=tmp("bewaker.jsonl"),iso=tmp("isolatie.jsonl");
  const r=spawnSync(process.execPath,[bestand],{cwd:ROOT,encoding:"utf8",timeout,
    env:{...process.env,...GH,GITHUB_ACTION:"bewaakt_proef",NODE_OPTIONS:`--require ${ISOLATIE} --require ${bewaker}`,
      GEEN_LIVE_OPENMETEO_LOG:log,GEEN_LIVE_OPENMETEO_NONCE:NONCE,NETWERK_ISOLATIE_LOG:iso,GEEN_LIVE_OPENMETEO:"",...extraEnv}});
  let uit=null;try{uit=JSON.parse(r.stdout.trim().split("\n").pop());}catch(e){}
  return {r,uit,log,iso,bewakerRegels:regels(log),isolatieRegels:regels(iso)};
}
/* Kopie van de bewaker met één uitgeschakelde patch, in een eigen map (zelfde bestandsnaam, zodat een
   ouderproces met bewaker hem niet als "zonder bewaker" aanvult). */
function bewakerVariant(naam,vervang){
  const m=path.join(map,"variant-"+naam);fs.mkdirSync(m,{recursive:true});
  let bron=fs.readFileSync(BEWAKER,"utf8");
  for(const [oud,nieuw] of vervang){assert(bron.includes(oud),`variant ${naam}: tekst niet gevonden: ${oud}`);bron=bron.replace(oud,nieuw);}
  const p=path.join(m,"geen-live-openmeteo.cjs");fs.writeFileSync(p,bron);return p;
}
const BEWAKERFOUT=/live Open-Meteo is in CI geblokkeerd/;

/* A. Pure herkenning van echte hosts en de sentinel (geen netwerk). */
{
  const {uit,r,isolatieRegels}=draai(`
const b=require(${JSON.stringify(BEWAKER)});
const u={};
for(const h of ["api.open-meteo.com","geocoding-api.open-meteo.com","air-quality-api.open-meteo.com","customer-api.open-meteo.com",
  "historical-forecast-api.open-meteo.com","open-meteo.com","API.OPEN-METEO.COM","api.open-meteo.com.","[api.open-meteo.com]",
  "canarie.open-meteo.invalid","x.open-meteo.invalid","open-meteo.com.evil.invalid","notopen-meteo.com","open-meteo.co","open-meteo.com.example","localhost"])u[h]=b.isOpenMeteo(h);
const ROUTEPROEF=["https://api.open-meteo.com/v1/forecast","wss://marine-api.open-meteo.com/x","https://x.open-meteo.invalid:8443/a","https://api.open-meteo.com./x","https://API.Open-Meteo.COM./x","https://open-meteo.com.evil.invalid/","https://notopen-meteo.com/"];
u.route=ROUTEPROEF.map(x=>b.ROUTE.test(x));
u.predicaat=ROUTEPROEF.map(x=>b.IS_OM_URL(new URL(x)));
u.zonder=b.metResolver({},"chromium").args;
u.samen=b.metResolver({args:["--x","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]},"chromium").args;
u.webkit=b.metResolver({args:["--x"]},"webkit").args;
u.canarie=b.isCanarie("canarie.open-meteo.invalid.")&&!b.isCanarie("x.open-meteo.invalid");
console.log(JSON.stringify(u));`);
  assert.equal(r.status,0,r.stderr);
  for(const h of ["api.open-meteo.com","geocoding-api.open-meteo.com","air-quality-api.open-meteo.com","customer-api.open-meteo.com","historical-forecast-api.open-meteo.com","open-meteo.com","API.OPEN-METEO.COM","api.open-meteo.com.","[api.open-meteo.com]","canarie.open-meteo.invalid","x.open-meteo.invalid"])assert.equal(uit[h],true,"herkend: "+h);
  for(const h of ["open-meteo.com.evil.invalid","notopen-meteo.com","open-meteo.co","open-meteo.com.example","localhost"])assert.equal(uit[h],false,"niet herkend: "+h);
  assert.deepEqual(uit.route,[true,true,true,true,true,false,false],"routepatroon (ook een afsluitende punt)");
  assert.deepEqual(uit.predicaat,[true,true,true,true,true,false,false],"routepredicaat van de bewaker (ook een afsluitende punt)");
  const regelsVan=a=>a.filter(x=>x.startsWith("--host-resolver-rules="));
  assert.equal(regelsVan(uit.zonder).length,1);
  for(const m of ["MAP open-meteo.com ~NOTFOUND","MAP *.open-meteo.com ~NOTFOUND","MAP open-meteo.invalid ~NOTFOUND","MAP *.open-meteo.invalid ~NOTFOUND"])assert(regelsVan(uit.zonder)[0].includes(m),"resolverregel "+m);
  assert.equal(regelsVan(uit.samen).length,1,"één samengevoegde resolverswitch");
  assert(regelsVan(uit.samen)[0].includes("MAP *.open-meteo.com ~NOTFOUND")&&regelsVan(uit.samen)[0].includes("MAP * ~NOTFOUND, EXCLUDE localhost"),"regels van aanroeper én bewaker");
  assert.deepEqual(uit.webkit,["--x"],"WebKit krijgt geen resolverswitch");
  assert.equal(uit.canarie,true);
  assert.deepEqual(isolatieRegels,[],"pure proef: geen netwerk");
}

/* A2. Service-workerbeleid voor WebKit (OA1) en de weigerende contextproxy van de bewaker, zonder browser: alleen
   loopback en sentinelhosts. De browserkant staat in H (Chromium en WebKit). */
{
  const {uit,r,bewakerRegels,isolatieRegels}=draai(`
const b=require(${JSON.stringify(BEWAKER)});const http=require("http");
(async()=>{
  const u={};
  u.chromium=await b.metWerkerbeleid({viewport:{width:1,height:1}},"chromium");
  u.chromiumLeeg=await b.metWerkerbeleid(undefined,"chromium");
  u.leeg=await b.metWerkerbeleid(undefined,"webkit");
  u.zonder=await b.metWerkerbeleid({viewport:{width:1,height:1}},"webkit");
  u.block=await b.metWerkerbeleid({serviceWorkers:"block"},"webkit");
  u.allow=await b.metWerkerbeleid({serviceWorkers:"allow",locale:"nl-NL"},"webkit");
  u.allow2=await b.metWerkerbeleid({serviceWorkers:"allow"},"webkit");
  try{await b.metWerkerbeleid({serviceWorkers:"allow",proxy:{server:"http://127.0.0.1:9"}},"webkit");u.eigenProxy="aanvaard";}catch(e){u.eigenProxy=e.message;}
  const px=new URL(u.allow.proxy.server);
  const s=http.createServer((q,a)=>a.end("lokaal"));await new Promise(k=>s.listen(0,"127.0.0.1",k));
  const connect=doel=>new Promise(k=>{const q=http.request({host:px.hostname,port:px.port,method:"CONNECT",path:doel});q.on("connect",(res,sock)=>{sock.destroy();k(res.statusCode);});q.on("error",e=>k("fout "+e.code));q.end();});
  const get=url=>new Promise(k=>{const q=http.request({host:px.hostname,port:px.port,method:"GET",path:url},res=>{let t="";res.on("data",d=>t+=d);res.on("end",()=>k(res.statusCode+" "+t.slice(0,12)));});q.on("error",e=>k("fout "+e.code));q.end();});
  u.connectOM=await connect("connect.open-meteo.invalid:443");
  u.getOM=await get("http://get.open-meteo.invalid/x");
  u.connectAnders=await connect("anders.example.invalid:443");
  u.getAnders=await get("http://anders.example.invalid/x");
  u.connectLokaal=await connect("127.0.0.1:"+s.address().port);
  u.getLokaal=await get("http://127.0.0.1:"+s.address().port+"/x");
  /* Een client die een geweigerde CONNECT reset, mag de bewakerproxy en de opnameproxy van de tests niet laten
     crashen (CI-ronde 8: ECONNRESET zonder handler in de opnameproxy). */
  const net=require("net");const opname=await require(${JSON.stringify(PROXY)}).start();
  const reset=(poort,doel)=>new Promise(k=>{const c=net.connect(poort,"127.0.0.1",()=>{c.write("CONNECT "+doel+" HTTP/1.1\\r\\nHost: "+doel+"\\r\\n\\r\\n");setImmediate(()=>{c.resetAndDestroy();k();});});c.on("error",()=>k());});
  for(let i=0;i<20;i++){await reset(Number(px.port),"rst.open-meteo.invalid:443");await reset(Number(px.port),"anders.example.invalid:443");await reset(opname.poort,"rst.open-meteo.invalid:443");}
  await new Promise(k=>setTimeout(k,300));await opname.sluit();
  u.naReset=await connect("connect2.open-meteo.invalid:443");
  s.close();
  console.log(JSON.stringify(u));
})().catch(e=>{console.error(e);process.exit(1);});`);
  assert.equal(r.status,0,"A2: "+r.stderr);
  assert.deepEqual(uit.chromium,{viewport:{width:1,height:1}},"Chromium ongewijzigd");
  assert.equal(uit.chromiumLeeg,undefined,"Chromium zonder opties ongewijzigd");
  assert.deepEqual(uit.leeg,{serviceWorkers:"block"},"WebKit zonder opties: block");
  assert.deepEqual(uit.zonder,{viewport:{width:1,height:1},serviceWorkers:"block"},"WebKit zonder serviceWorkers-optie: block");
  assert.deepEqual(uit.block,{serviceWorkers:"block"},"WebKit block blijft block");
  assert.equal(uit.allow.serviceWorkers,"allow");assert.equal(uit.allow.locale,"nl-NL","overige opties blijven");
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(uit.allow.proxy.server),"WebKit allow: contextproxy van de bewaker op loopback: "+JSON.stringify(uit.allow.proxy));
  assert.equal(uit.allow.proxy.bypass,"127.0.0.1,localhost","bypass alleen loopback");
  assert.equal(uit.allow2.proxy.server,uit.allow.proxy.server,"één bewakerproxy per proces");
  assert(/eigen proxy wordt geweigerd/.test(uit.eigenProxy),"allow met eigen proxy geweigerd: "+uit.eigenProxy);
  assert.equal(uit.connectOM,403,"CONNECT naar Open-Meteo geweigerd");assert(/^403 /.test(uit.getOM),"HTTP naar Open-Meteo geweigerd: "+uit.getOM);
  assert.equal(uit.connectAnders,403,"CONNECT naar een ander extern doel geweigerd");assert(/^403 /.test(uit.getAnders),"HTTP naar een ander extern doel geweigerd: "+uit.getAnders);
  assert.equal(uit.naReset,403,"bewakerproxy werkt nog na resets door de client");
  assert.equal(uit.connectLokaal,200,"CONNECT naar loopback doorgegeven");assert.equal(uit.getLokaal,"200 lokaal","HTTP naar loopback doorgegeven");
  const pogingen=bewakerRegels.filter(x=>x.kanaal!=="actief"&&!x.info);
  assert(pogingen.some(x=>x.kanaal==="browser-proxy"&&x.doel==="CONNECT connect.open-meteo.invalid:443"),"CONNECT naar Open-Meteo is een poging: "+JSON.stringify(pogingen));
  assert(pogingen.some(x=>x.kanaal==="browser-proxy"&&x.doel.includes("get.open-meteo.invalid")),"HTTP naar Open-Meteo is een poging");
  assert(pogingen.every(x=>x.kanaal==="browser-proxy"&&/(connect2?|get|rst)\.open-meteo\.invalid/.test(x.doel)),"alleen Open-Meteo-doelen tellen als poging: "+JSON.stringify(pogingen));
  /* Of een direct gereset CONNECT nog wordt gelezen (en vastgelegd) hangt af van de timing; die tellen hier niet mee. */
  for(const d of ["CONNECT connect.open-meteo.invalid:443","CONNECT connect2.open-meteo.invalid:443"])assert.equal(pogingen.filter(x=>x.doel===d).length,1,"poging "+d);
  assert.equal(pogingen.filter(x=>x.doel.includes("get.open-meteo.invalid")).length,1,"poging HTTP get.open-meteo.invalid");
  const overig=bewakerRegels.filter(x=>x.kanaal==="browser-proxy-geweigerd"&&x.info);
  assert(overig.some(x=>x.doel==="CONNECT anders.example.invalid:443")&&overig.some(x=>x.doel==="GET http://anders.example.invalid"),"andere externe doelen als informatie vastgelegd: "+JSON.stringify(overig.map(x=>x.doel)));
  assert(overig.every(x=>/anders\.example\.invalid/.test(x.doel)),"alleen de andere externe doelen als informatie");
  assert.deepEqual(isolatieRegels,[],"A2: geen netwerk buiten loopback");
}

/* B. Node-kanalen met de sentinel: alles geweigerd en vastgelegd vóór het netwerk; de isolatielaag ziet alleen
   de bewust niet-herkende host (positieve controle van zowel de isolatie als het niet te ruim blokkeren). */
const KANALEN_CODE=`
const http=require("http"),https=require("https"),dns=require("dns"),net=require("net"),tls=require("tls"),http2=require("http2");
const H=n=>"k"+n+".open-meteo.invalid";
const fout=e=>String((e&&e.cause&&e.cause.message)||(e&&e.message)||e);
const p=f=>Promise.resolve().then(f).then(()=>"bereikt",fout);
const cb=f=>new Promise(r=>{try{f((e)=>r(e?fout(e):"bereikt"));}catch(e){r(fout(e));}});
const sock=f=>new Promise(r=>{try{const s=f();s.on("error",e=>r(fout(e)));s.on("connect",()=>{s.destroy();r("bereikt");});}catch(e){r(fout(e));}});
(async()=>{
  const u={};
  u.fetch=await p(()=>fetch("https://"+H(1)+"/a"));
  u.fetchUrl=await p(()=>fetch(new URL("https://"+H(2)+"/a")));
  u.fetchRequest=await p(()=>fetch(new Request("https://"+H(3)+"/a")));
  u.httpGet=await cb(k=>http.get("http://"+H(4)+"/").on("error",k));
  u.httpsOpties=await cb(k=>https.get({hostname:H(5),path:"/"}).on("error",k));
  u.httpsRequest=await cb(k=>https.request(new URL("https://"+H(6)+"/")).on("error",k).end());
  u.lookup=await cb(k=>dns.lookup(H(7),k));
  u.lookupP=await p(()=>dns.promises.lookup(H(8)));
  u.resolve4=await cb(k=>dns.resolve4(H(9),k));
  u.resolveTxt=await cb(k=>dns.resolveTxt(H(10),k));
  u.resolve=await cb(k=>dns.resolve(H(11),"A",k));
  u.resolver6=await cb(k=>new dns.Resolver().resolve6(H(12),k));
  u.resolveMxP=await p(()=>dns.promises.resolveMx(H(13)));
  u.resolverP=await p(()=>new dns.promises.Resolver().resolve4(H(14)));
  u.net=await sock(()=>net.connect(443,H(15)));
  u.tls=await sock(()=>tls.connect(443,H(16)));
  u.http2=await new Promise(r=>{const c=http2.connect("https://"+H(17));c.on("error",e=>{c.destroy();r(fout(e));});});
  u.worker=await new Promise(r=>{const {Worker}=require("worker_threads");const w=new Worker('fetch("https://'+H(18)+'/").then(()=>console.log("bereikt"),e=>require("worker_threads").parentPort.postMessage(String(e.cause&&e.cause.message)))',{eval:true});w.on("message",m=>r(m));w.on("error",e=>r(fout(e)));});
  /* Andere hosts blijven werken (loopback), en een lookalike gaat langs de bewaker naar de isolatielaag. */
  const s=http.createServer((q,a)=>a.end("ok"));await new Promise(r=>s.listen(0,"127.0.0.1",r));
  u.lokaal=await (await fetch("http://127.0.0.1:"+s.address().port+"/")).text();s.close();
  u.lijkt=await cb(k=>dns.lookup("api.open-meteo.com.evil.invalid",k));
  console.log(JSON.stringify(u));
})();`;
{
  const {r,uit,bewakerRegels,isolatieRegels}=draai(KANALEN_CODE);
  assert.equal(r.status,0,r.stderr);
  for(const [k,v] of Object.entries(uit)){
    if(k==="lokaal"){assert.equal(v,"ok");continue;}
    if(k==="lijkt"){assert(/netwerkisolatie \(proef\)/.test(v),"lookalike gaat langs de bewaker naar de isolatie: "+v);continue;}
    assert(BEWAKERFOUT.test(v),`Node-kanaal ${k} niet door de bewaker geweigerd: ${v}`);
  }
  const pogingen=bewakerRegels.filter(x=>x.kanaal!=="actief"&&!x.info);
  assert.equal(pogingen.length,18,"18 geblokkeerde pogingen vastgelegd: "+JSON.stringify(pogingen.map(x=>x.kanaal)));
  for(const k of ["fetch","http.get","https.get","https.request","dns","dns.resolve4","dns.resolveTxt","dns.resolve","dns.Resolver.resolve6","dns.promises.resolveMx","dns.promises.Resolver.resolve4"])
    assert(pogingen.some(x=>x.kanaal===k),"kanaal vastgelegd: "+k);
  assert(pogingen.every(x=>x.canarie===false&&/\.open-meteo\.invalid/.test(x.doel)),"pogingen noemen de sentinel en zijn geen canarie");
  const actief=bewakerRegels.filter(x=>x.kanaal==="actief");
  assert(actief.length>=2,"activeringsbewijs van hoofdproces en worker: "+actief.length);
  assert(actief.every(x=>x.nonce===NONCE&&x.sha256===hash(BEWAKER)&&x.stap==="bewaakt_proef"&&x.run===GH.GITHUB_RUN_ID&&x.versie),"activeringsregel volledig");
  assert.deepEqual(isolatieRegels.map(x=>x.doel),["api.open-meteo.com.evil.invalid"],"isolatielaag zag alleen de lookalike: "+JSON.stringify(isolatieRegels));
}

/* C. Defecte bewaker: de onafhankelijke isolatielaag vangt op wat de bewaker doorlaat; geen netwerk. */
{
  /* Zonder fetch- én lookup-patch: fetch (undici) valt dan via dns.lookup door naar de isolatielaag. */
  const zonderFetch=bewakerVariant("zonder-fetch-en-lookup",[['if(typeof globalThis.fetch==="function"){','if(false){'],["  const lookup=dns.lookup;\n  dns.lookup=function(host,opties,cb){","  const lookup=dns.lookup;\n  if(false)dns.lookup=function(host,opties,cb){"]]);
  const zonderResolve=bewakerVariant("zonder-resolve",[["for(const naam of DNS_RESOLVE){","for(const naam of []){"]]);
  const a=draai(`fetch("https://defect.open-meteo.invalid/").then(()=>console.log(JSON.stringify("bereikt")),e=>console.log(JSON.stringify(String(e.cause&&e.cause.message))));`,{bewaker:zonderFetch});
  assert(/netwerkisolatie \(proef\)/.test(a.uit),"defecte fetch-patch: isolatie weigert: "+a.uit);
  assert(a.isolatieRegels.some(x=>x.doel==="defect.open-meteo.invalid"),"isolatielog noemt de sentinel");
  assert(!a.bewakerRegels.some(x=>x.kanaal==="fetch"),"defecte bewaker legt fetch niet vast");
  const b=draai(`require("dns").resolve4("defect2.open-meteo.invalid",e=>console.log(JSON.stringify(String(e&&e.message))));`,{bewaker:zonderResolve});
  assert(/netwerkisolatie \(proef\)/.test(b.uit),"defecte resolve-patch: isolatie weigert: "+b.uit);
  assert(b.isolatieRegels.some(x=>x.laag==="dns-resolve"&&x.doel==="defect2.open-meteo.invalid"),"isolatielog noemt dns-resolve");
}

/* D. Strenge modus: het proces faalt zelf bij een weggevangen poging. */
{
  const a=draai(`fetch("https://streng.open-meteo.invalid/").catch(()=>{});`,{extraEnv:{GEEN_LIVE_OPENMETEO:"streng"}});
  assert.equal(a.r.status,1,"strenge modus: exitcode 1 bij een weggevangen poging");
  const b=draai(`console.log(JSON.stringify("niets"));`,{extraEnv:{GEEN_LIVE_OPENMETEO:"streng"}});
  assert.equal(b.r.status,0,"strenge modus: exitcode 0 zonder poging");
  /* Schrijffout van het log: fail-closed. */
  const c=draai(`console.log(JSON.stringify("niets"));`,{extraEnv:{GEEN_LIVE_OPENMETEO_LOG:path.join(map,"bestaat-niet","x","log.jsonl")}});
  assert.notEqual(c.r.status,0,"schrijffout van het log geeft exitcode ≠ 0");
}

/* E. Kindprocessen zonder bewaker in NODE_OPTIONS krijgen hem alsnog; de controle blijft zonder bewaker. */
{
  const {r,uit,bewakerRegels,isolatieRegels}=draai(`
const cp=require("child_process");
const kind=h=>'fetch("https://'+h+'/").then(()=>console.log("bereikt"),e=>console.log(String(e.cause&&e.cause.message)))';
const u={};
u.eigenEnv=cp.spawnSync(process.execPath,["-e",kind("kind1.open-meteo.invalid")],{env:{PATH:process.env.PATH},encoding:"utf8"}).stdout.trim();
delete process.env.NODE_OPTIONS;
u.gewist=cp.execFileSync(process.execPath,["-e",kind("kind2.open-meteo.invalid")],{encoding:"utf8"}).trim();
u.exec=cp.execSync(JSON.stringify(process.execPath)+" -e "+JSON.stringify(kind("kind3.open-meteo.invalid")),{env:{PATH:process.env.PATH},encoding:"utf8"}).trim();
const c=cp.spawnSync(process.execPath,[${JSON.stringify(CONTROLE)},"/bestaat/niet.jsonl"],{env:{PATH:process.env.PATH,NODE_OPTIONS:""},encoding:"utf8"});
u.controle={status:c.status,metBewaker:/draait met de bewaker geladen/.test(c.stderr)};
/* util.promisify behoudt de eigen variant van execFile/exec ({stdout, stderr}), ook met aanvulling. */
const {promisify}=require("util");
(async()=>{
  const r1=await promisify(cp.execFile)(process.execPath,["-e","console.log('x')"]);
  const r2=await promisify(cp.exec)(JSON.stringify(process.execPath)+" -e "+JSON.stringify("console.log('y')"));
  u.promisify=[typeof r1==="object"&&r1.stdout.trim()==="x"&&typeof r1.stderr==="string",typeof r2==="object"&&r2.stdout.trim()==="y"&&typeof r2.stderr==="string"];
  const r3=await promisify(cp.execFile)(process.execPath,["-e",kind("kind4.open-meteo.invalid")],{env:{PATH:process.env.PATH}});
  u.promisifyAangevuld=r3.stdout.trim();
  console.log(JSON.stringify(u));
})();`);
  assert.equal(r.status,0,r.stderr);
  for(const k of ["eigenEnv","gewist","exec"])assert(BEWAKERFOUT.test(uit[k]),`kindproces (${k}) kreeg de bewaker niet: ${uit[k]}`);
  assert.deepEqual(uit.controle,{status:1,metBewaker:false},"controle als kind draait zonder bewaker (en faalt op het ontbrekende log)");
  assert.deepEqual(uit.promisify,[true,true],"promisify(execFile/exec) geeft onder de bewaker {stdout, stderr}");
  assert(BEWAKERFOUT.test(uit.promisifyAangevuld),"aanvulling ook via promisify(execFile): "+uit.promisifyAangevuld);
  assert(bewakerRegels.filter(x=>x.kanaal==="kind-aangevuld").length>=4,"aanvulling vastgelegd");
  assert(bewakerRegels.some(x=>x.kanaal==="kind-controle"),"uitzondering voor de controle vastgelegd");
  assert(["kind1","kind2","kind3","kind4"].every(k=>bewakerRegels.some(x=>x.kanaal==="fetch"&&x.doel.includes(k))),"pogingen van de kinderen in hetzelfde log");
  assert.deepEqual(isolatieRegels,[],"geen netwerk");
}

/* F. Controle: alle faalwijzen (pure logbestanden, geen netwerk). */
const SHA=hash(BEWAKER);
const START="2026-12-02T03:00:00Z";
const basis=(o={})=>Object.assign({tijd:"2026-12-02T03:00:05.000Z",kanaal:"actief",versie:"fase-b-1",sha256:SHA,nonce:NONCE,pid:1,ppid:0,script:"x",stap:"bewaakt_01",job:GH.GITHUB_JOB,run:GH.GITHUB_RUN_ID,poging:GH.GITHUB_RUN_ATTEMPT},o);
const CANARIEKANALEN=["fetch","http.request","https.get","dns","dns.resolve4","dns.Resolver.resolve4","dns.promises.resolve4"];
function geldigLog({browsers=[]}={}){
  const r=[basis(),basis({stap:"bewaakt_canarie"})];
  for(const k of CANARIEKANALEN)r.push(basis({stap:"bewaakt_canarie",kanaal:k,doel:"https://canarie.open-meteo.invalid/"+k,canarie:true}));
  for(const b of browsers)r.push(basis({stap:"bewaakt_canarie",kanaal:"browser",doel:"https://canarie.open-meteo.invalid/"+b,canarie:true}),
    basis({stap:"bewaakt_canarie",kanaal:"browser-websocket",doel:"wss://canarie.open-meteo.invalid/"+b+"/ws",canarie:true}));
  const kanalen=Object.fromEntries(CANARIEKANALEN.concat(...browsers.map(b=>["browser:"+b,"browser-ws:"+b])).map(k=>[k,"geblokkeerd"]));
  r.push(basis({stap:"bewaakt_canarie",kanaal:"canarie-resultaat",ok:true,kanalen,browsers,fouten:[]}));
  return r;
}
const STAPPEN=JSON.stringify({bewaakt_01:{outcome:"success"},bewaakt_canarie:{outcome:"success"}});
function controle(regelsOfTekst,env={},{metBewaker=false}={}){
  const log=tmp("controle.jsonl");
  if(regelsOfTekst!==null)fs.writeFileSync(log,typeof regelsOfTekst==="string"?regelsOfTekst:regelsOfTekst.map(x=>JSON.stringify(x)).join("\n")+"\n");
  const r=spawnSync(process.execPath,[CONTROLE,log],{encoding:"utf8",env:{PATH:process.env.PATH,...GH,GEEN_LIVE_OPENMETEO_STAPPEN:STAPPEN,
    GEEN_LIVE_OPENMETEO_VERWACHT_NONCE:NONCE,GEEN_LIVE_OPENMETEO_VERWACHT_START:START,GEEN_LIVE_OPENMETEO_VERWACHT_SHA256:SHA,
    NODE_OPTIONS:metBewaker?`--require ${BEWAKER}`:"",GEEN_LIVE_OPENMETEO_LOG:tmp("bijlog.jsonl"),...env}});
  return {status:r.status,uit:r.stdout+r.stderr};
}
{
  const ok=controle(geldigLog());
  assert.equal(ok.status,0,"geldig bewijs: "+ok.uit);
  assert(/restpunt R1/.test(ok.uit)&&/Restpunt R1/.test(ok.uit),"controle noemt restpunt R1");
  assert.equal(controle(geldigLog({browsers:["chromium","webkit"]})).status,0,"geldig met browsers");
  const faal=(naam,regelsOfTekst,env,patroon,opties)=>{const r=controle(regelsOfTekst,env,opties);assert.equal(r.status,1,naam+": verwacht falen\n"+r.uit);if(patroon)assert(patroon.test(r.uit),naam+": melding "+patroon+"\n"+r.uit);};
  const l=()=>geldigLog();
  faal("log ontbreekt",null,{},/logbestand ontbreekt/);
  faal("log leeg","",{},/geen activeringsbewijs/);
  faal("ongeldige JSON",JSON.stringify(basis())+"\n{kapot\n",{},/ongeldige logregel/);
  faal("veld ontbreekt",l().map((x,i)=>i===0?(({nonce,...rest})=>rest)(x):x),{},/onvolledige logregel/);
  faal("andere run",l(),{GITHUB_RUN_ID:"999"},/andere run, poging of job/);
  faal("andere poging",l(),{GITHUB_RUN_ATTEMPT:"2"},/andere run, poging of job/);
  faal("andere job",l(),{GITHUB_JOB:"ander"},/andere run, poging of job/);
  faal("ander nonce (verouderd)",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_NONCE:"f".repeat(32)},/ander nonce/);
  faal("van vóór de jobstart",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_START:"2026-12-02T04:00:00Z"},/vóór de jobstart/);
  faal("andere bewaker",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_SHA256:"a".repeat(64)},/andere bewaker/);
  faal("verwacht nonce ontbreekt",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_NONCE:""},/verwacht nonce/);
  faal("verwachte start ontbreekt",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_START:""},/starttijd/);
  faal("verwachte hash ontbreekt",l(),{GEEN_LIVE_OPENMETEO_VERWACHT_SHA256:""},/SHA-256/);
  faal("stap zonder activering",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"success"},bewaakt_02:{outcome:"failure"},bewaakt_canarie:{outcome:"success"}})},/bewaakt_02 \(failure\) is uitgevoerd zonder activeringsbewijs/);
  assert.equal(controle(l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"success"},bewaakt_02:{outcome:"skipped"},bewaakt_canarie:{outcome:"success"}})}).status,0,"overgeslagen stap hoeft geen bewijs");
  faal("stappencontext ontbreekt",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:""},/stappencontext ontbreekt/);
  faal("stappencontext ongeldig",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:"{kapot"},/geen geldige JSON/);
  /* JSON die geen object is (ook null) mag de stap- en canariecontrole niet overslaan; zonder canariebewijs. */
  const zonderCanarie=l().filter(x=>x.stap!=="bewaakt_canarie");
  for(const [naam,waarde] of [["null","null"],["lijst","[]"],["getal","42"],["tekst",'"x"'],["true","true"]])
    faal("stappencontext "+naam,zonderCanarie,{GEEN_LIVE_OPENMETEO_STAPPEN:waarde},/onverwachte vorm/);
  faal("onbekende stapuitkomst",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"gelukt"},bewaakt_canarie:{outcome:"success"}})},/onbekende uitkomst/);
  faal("geen bewaakte stap",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({x:{outcome:"success"}})},/geen bewaakte stap/);
  faal("geen canariestap",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"success"}})},/geen canariestap/);
  faal("canarie mislukt",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"success"},bewaakt_canarie:{outcome:"failure"}})},/canariestap bewaakt_canarie is niet geslaagd/);
  faal("canarie overgeslagen",l(),{GEEN_LIVE_OPENMETEO_STAPPEN:JSON.stringify({bewaakt_01:{outcome:"success"},bewaakt_canarie:{outcome:"skipped"}})},/canariestap bewaakt_canarie is niet geslaagd \(skipped\)/);
  faal("canarieresultaat ontbreekt",l().filter(x=>x.kanaal!=="canarie-resultaat"),{},/canarieresultaat ontbreekt/);
  faal("canarieresultaat niet ok",l().map(x=>x.kanaal==="canarie-resultaat"?{...x,ok:false}:x),{},/niet ok/);
  faal("canariekanaal zonder bewakerregel",l().filter(x=>!(x.canarie&&x.kanaal==="dns.resolve4")),{},/kanaal dns\.resolve4 niet aantoonbaar/);
  faal("browsercanarie zonder bewakerregel",geldigLog({browsers:["webkit"]}).filter(x=>!(x.canarie&&x.kanaal==="browser")),{},/browser:webkit niet aantoonbaar/);
  faal("WebSocket-canarie zonder bewakerregel",geldigLog({browsers:["webkit"]}).filter(x=>!(x.canarie&&x.kanaal==="browser-websocket")),{},/browser-ws:webkit niet aantoonbaar/);
  faal("WebSocket-canarie niet geblokkeerd",geldigLog({browsers:["chromium"]}).map(x=>x.kanaal==="canarie-resultaat"?{...x,kanalen:{...x.kanalen,"browser-ws:chromium":"anders: open"}}:x),{},/browser-ws:chromium niet aantoonbaar/);
  faal("worker-WebSocket telt als poging",l().concat([basis({kanaal:"browser-websocket-netwerk",doel:"wss://api.open-meteo.com/x",canarie:false})]),{},/1 live Open-Meteo-poging/);
  faal("poging",l().concat([basis({kanaal:"fetch",doel:"https://api.open-meteo.com/v1/forecast",canarie:false})]),{},/1 live Open-Meteo-poging/);
  faal("controle met bewaker geladen",l(),{},/draait met de bewaker geladen/,{metBewaker:true});
  assert.equal(controle(l().concat([basis({kanaal:"kind-aangevuld",doel:"spawn x",info:true})])).status,0,"aangevuld kindproces is informatie, geen fout");
}

/* G. Canarie: echt uitgevoerd (Node-kanalen), plus met defecte en ontbrekende bewaker. Nooit netwerk. */
function canarie(bewaker,args=[],stap="bewaakt_canarie"){
  const log=tmp("canarie.jsonl"),iso=tmp("canarie-iso.jsonl");
  /* Eerst een gewone bewaakte stap (activering), dan de canarie, dan de controle op hetzelfde log. */
  const env={...process.env,...GH,GEEN_LIVE_OPENMETEO_LOG:log,GEEN_LIVE_OPENMETEO_NONCE:NONCE,NETWERK_ISOLATIE_LOG:iso,NODE_OPTIONS:`--require ${ISOLATIE} --require ${bewaker}`};
  spawnSync(process.execPath,["-e","0"],{env:{...env,GITHUB_ACTION:"bewaakt_01"}});
  const r=spawnSync(process.execPath,[CANARIE,...args],{cwd:ROOT,encoding:"utf8",timeout:120000,env:{...env,GITHUB_ACTION:stap}});
  return {r,log,iso,bewakerRegels:regels(log),isolatieRegels:regels(iso)};
}
{
  const g=canarie(BEWAKER);
  assert.equal(g.r.status,0,"canarie met werkende bewaker: "+g.r.stdout+g.r.stderr);
  assert.deepEqual(g.isolatieRegels,[],"canarie: geen netwerk");
  const c=controle(fs.readFileSync(g.log,"utf8"));
  assert.equal(c.status,0,"controle accepteert echte activering + canarie: "+c.uit);
  const defect=bewakerVariant("canarie-zonder-fetch",[['if(typeof globalThis.fetch==="function"){','if(false){']]);
  const d=canarie(defect);
  assert.equal(d.r.status,1,"canarie faalt bij defecte bewaker");
  assert(/fetch: anders/.test(d.r.stderr),"canarie noemt het defecte kanaal: "+d.r.stderr);
  assert(d.isolatieRegels.every(x=>/canarie\.open-meteo\.invalid$/.test(x.doel)),"bij een defecte bewaker raakt de canarie hooguit de sentinel: "+JSON.stringify(d.isolatieRegels));
  const noop=path.join(map,"noop");fs.mkdirSync(noop,{recursive:true});fs.writeFileSync(path.join(noop,"geen-live-openmeteo.cjs"),"/* doet niets */\n");
  const n=canarie(path.join(noop,"geen-live-openmeteo.cjs"));
  assert.equal(n.r.status,1,"canarie faalt zonder (werkende) bewaker");
  assert(/geen netwerkaanroep gedaan/.test(n.r.stderr),"canarie zonder bewaker doet geen netwerkaanroep: "+n.r.stderr);
  assert.deepEqual(n.isolatieRegels,[],"canarie zonder bewaker: isolatielog leeg (nul aanroepen)");
}

/* H. Playwright. Chromium altijd (als een browser beschikbaar is; in CI verplicht), WebKit verplicht in de
   Playwright-container (PLAYWRIGHT_BROWSERS_PATH=/ms-playwright) en anders overgeslagen. */
{
  let pw=null;try{pw=require("playwright");}catch(e){}
  const chromiumPad=pw?require(VIND).vindBrowser():null;
  const inContainer=process.env.PLAYWRIGHT_BROWSERS_PATH==="/ms-playwright";
  const webkitPad=pw?(()=>{try{const p=pw.webkit.executablePath();return fs.existsSync(p)?p:null;}catch(e){return null;}})():null;
  const engines=[];
  if(chromiumPad)engines.push("chromium");else if(process.env.CI)assert.fail("Chromium ontbreekt in CI");
  if(webkitPad)engines.push("webkit");else if(inContainer)assert.fail("WebKit ontbreekt in de Playwright-container");
  if(!webkitPad)console.log("  (WebKit niet aanwezig buiten de Playwright-container: WebKit-deel overgeslagen)");
  for(const engine of engines){
    const {r,uit,bewakerRegels,isolatieRegels}=draai(`
const http=require("http"),fs=require("fs"),os=require("os"),path=require("path");const pw=require(${JSON.stringify(require.resolve("playwright"))});
const {start}=require(${JSON.stringify(PROXY)});
(async()=>{
  const proxy=await start();
  const s=http.createServer((q,a)=>{
    if(q.url==="/sw.js"){a.setHeader("content-type","text/javascript");return a.end('self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",e=>{if(new URL(e.request.url).origin!==location.origin)return;});self.addEventListener("message",e=>{fetch("https://sw.open-meteo.invalid/x").then(()=>e.source.postMessage("bereikt"),()=>e.source.postMessage("fout"));});');}
    if(q.url==="/lokaal"){a.setHeader("access-control-allow-origin","*");return a.end("lokaal");}
    if(q.url==="/frame"){a.setHeader("content-type","text/html");return a.end('<!doctype html><script>const w=new WebSocket("wss://wsf.open-meteo.invalid/x");w.onopen=()=>parent.postMessage("open","*");w.onclose=e=>parent.postMessage("gesloten "+e.code,"*");</script>');}
    if(q.url==="/preconnect"){a.setHeader("content-type","text/html");return a.end('<!doctype html><link rel="preconnect" href="https://pc.open-meteo.invalid" crossorigin><link rel="dns-prefetch" href="//pc.open-meteo.invalid"><title>pc</title>');}
    a.setHeader("content-type","text/html");a.end("<!doctype html><title>t</title>");});
  await new Promise(r=>s.listen(0,"127.0.0.1",r));const root="http://127.0.0.1:"+s.address().port;
  const opties={headless:true,proxy:{server:proxy.url,bypass:"127.0.0.1,localhost"}};
  if(${JSON.stringify(engine)}==="chromium"){opties.executablePath=${JSON.stringify(chromiumPad||"")};opties.args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"];}
  const b=await pw[${JSON.stringify(engine)}].launch(opties);
  const u={};
  const ev=(p,url)=>p.evaluate(async u=>{try{const r=await fetch(u);return "bereikt:"+(await r.text()).slice(0,40);}catch(e){return "fout";}},url);
  const c=await b.newContext();const p=await c.newPage();await p.goto(root+"/");
  await c.route("https://api.open-meteo.com/**",r=>r.fulfill({json:{timezone:"GMT"}}));
  u.fixture=await p.evaluate(async()=>{try{return (await (await fetch("https://api.open-meteo.com/v1/forecast?x=1")).json()).timezone;}catch(e){return "fout";}});
  u.zonder=await ev(p,"https://b.open-meteo.invalid/x");
  await p.route("https://c.open-meteo.invalid/**",r=>r.continue());
  u.continue=await ev(p,"https://c.open-meteo.invalid/x");
  await p.route("https://d.open-meteo.invalid/**",async r=>{try{await r.fetch();await r.fulfill({body:"lek"});}catch(e){try{await r.fulfill({body:"geweigerd"});}catch(x){}}});
  u.fetch=await ev(p,"https://d.open-meteo.invalid/x");
  await p.route("https://e.open-meteo.invalid/**",r=>r.fallback());
  u.fallback=await ev(p,"https://e.open-meteo.invalid/x");
  /* Afsluitende punt in de hostnaam: dezelfde host, moet net zo goed worden afgevangen. */
  u.punt=await ev(p,"https://punt.open-meteo.invalid./x");
  /* URL-override vanuit een route voor een ANDERE host (Playwright matcht routes op de oorspronkelijke URL). */
  await p.route(root+"/ovr-continue",r=>r.continue({url:"https://ovr.open-meteo.invalid/x"}));
  u.ovrContinue=await ev(p,root+"/ovr-continue");
  await p.route(root+"/ovr-fallback",r=>r.fallback({url:"https://ovrf.open-meteo.invalid/x"}));
  u.ovrFallback=await ev(p,root+"/ovr-fallback");
  /* Een override van Open-Meteo NAAR een lokaal doel is geen providerverkeer en blijft werken. */
  await p.route("http://lokaal.open-meteo.invalid/**",r=>r.continue({url:root+"/lokaal"}));
  u.naarLokaal=await ev(p,"http://lokaal.open-meteo.invalid/x");
  /* unrouteAll() op de context verwijdert alle routes; het vangnet moet direct terug zijn. */
  await c.unrouteAll();
  u.naUnrouteAll=await ev(p,"https://na-unroute.open-meteo.invalid/x");
  /* fetch() vanuit een dedicated worker (beide engines verplicht geblokkeerd en vastgelegd). */
  u.workerFetch=await p.evaluate(()=>new Promise(r=>{const code='fetch("https://wf.open-meteo.invalid/x").then(()=>postMessage("bereikt"),()=>postMessage("fout"));setTimeout(()=>postMessage("tijdslimiet"),4000);';const wk=new Worker(URL.createObjectURL(new Blob([code])));wk.onmessage=e=>r(e.data);setTimeout(()=>r("tijdslimiet"),5000);}));
  try{await c.request.get("https://f.open-meteo.invalid/x",{timeout:5000});u.request="bereikt";}catch(e){u.request="fout";}
  const wsProef=(p,url)=>p.evaluate(url=>new Promise(r=>{try{const w=new WebSocket(url);w.onopen=()=>r("open");w.onclose=e=>r("gesloten "+e.code);setTimeout(()=>r("tijdslimiet"),3000);}catch(e){r("throw");}}),url);
  u.ws=await wsProef(p,"wss://ws.open-meteo.invalid/x");
  await p.routeWebSocket("wss://wsr.open-meteo.invalid/**",ws=>{try{ws.connectToServer();u.wsEigen="verbonden";}catch(e){u.wsEigen=/geblokkeerd/.test(e.message)?"geweigerd":"fout: "+e.message;}});
  u.wsRoute=await wsProef(p,"wss://wsr.open-meteo.invalid/x");
  u.wsFrame=await p.evaluate(src=>new Promise(r=>{window.addEventListener("message",e=>r(e.data),{once:true});const f=document.createElement("iframe");f.src=src;document.body.appendChild(f);setTimeout(()=>r("tijdslimiet"),4000);}),root+"/frame");
  u.wsWorker=await p.evaluate(()=>new Promise(r=>{const code='const w=new WebSocket("wss://wk.open-meteo.invalid/x");w.onopen=()=>postMessage("open");w.onclose=e=>postMessage("gesloten "+e.code);setTimeout(()=>postMessage("tijdslimiet"),3000);';const wk=new Worker(URL.createObjectURL(new Blob([code])));wk.onmessage=e=>r(e.data);setTimeout(()=>r("tijdslimiet"),4000);}));
  await p.waitForTimeout(300);
  await p.goto(root+"/preconnect");await p.waitForTimeout(1500);
  if(${JSON.stringify(engine)}==="chromium"){
    u.beacon=await p.evaluate(()=>navigator.sendBeacon("https://beacon.open-meteo.invalid/b","x"));await p.waitForTimeout(300);
  }
  /* Service workers (OA1). Met uitdrukkelijk serviceWorkers:"allow": fetch() uit de service worker zelf én een
     verzoek van een pagina onder controle van een service worker (met origin-uitstap, zoals sw.js van de site). In
     WebKit zien routes die niet; de bewaker zet daar een weigerende contextproxy (die gaat vóór de launch-proxy
     van deze test). Loopback blijft werken. */
  {
    const c2=await b.newContext({serviceWorkers:"allow"});const p2=await c2.newPage();await p2.goto(root+"/");
    u.sw=await p2.evaluate(async()=>{try{const reg=await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready;return await new Promise(r=>{navigator.serviceWorker.onmessage=e=>r(e.data);reg.active.postMessage("go");setTimeout(()=>r("tijdslimiet"),4000);});}catch(e){return "geen sw: "+e.message;}});
    u.swGecontroleerd=await p2.evaluate(async()=>{for(let i=0;i<50&&!navigator.serviceWorker.controller;i++)await new Promise(r=>setTimeout(r,100));return !!navigator.serviceWorker.controller;});
    u.swPagina=await ev(p2,"https://swp.open-meteo.invalid/x");
    u.swLokaal=await ev(p2,root+"/lokaal");
    await c2.close();
  }
  /* Zonder serviceWorkers-optie: in WebKit zet de bewaker "block" (register() lost op zonder registratie en het
     vangnet werkt); Chromium blijft ongewijzigd. */
  {
    const c3=await b.newContext();const p5=await c3.newPage();await p5.goto(root+"/");
    u.standaardRegister=await p5.evaluate(async()=>{try{const r=await navigator.serviceWorker.register("/sw.js");return r?"geregistreerd":"geen registratie";}catch(e){return "verworpen: "+e.message;}});
    u.standaardPagina=await ev(p5,"https://std.open-meteo.invalid/x");
    await c3.close();
  }
  /* "allow" met een eigen contextproxy: in WebKit geweigerd (verkeer zou buiten de bewaker om gaan). */
  try{const c4=await b.newContext({serviceWorkers:"allow",proxy:{server:proxy.url}});u.eigenProxyAllow="aanvaard";await c4.close();}
  catch(e){u.eigenProxyAllow=/eigen proxy wordt geweigerd/.test(e.message)?"geweigerd":"fout: "+String(e.message).slice(0,120);}
  await c.close();
  const p3=await b.newPage();await p3.goto(root+"/");u.newPage=await ev(p3,"https://g.open-meteo.invalid/x");await p3.close();
  await b.close();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-pc-"));
  const pc=await pw[${JSON.stringify(engine)}].launchPersistentContext(dir,opties);const p4=pc.pages()[0]||await pc.newPage();await p4.goto(root+"/");
  u.persistent=await ev(p4,"https://h.open-meteo.invalid/x");await pc.close();fs.rmSync(dir,{recursive:true,force:true});
  s.close();await proxy.sluit();u.opnames=proxy.opnames;
  console.log(JSON.stringify(u));
})().catch(e=>{console.error(e);process.exit(1);});`,{timeout:240000});
    assert.equal(r.status,0,`${engine}: ${r.stderr}`);
    const L=engine+": ";
    assert.equal(uit.fixture,"GMT",L+"fixture van de test werkt");
    for(const k of ["zonder","continue","fallback","newPage","persistent","punt","ovrContinue","ovrFallback","naUnrouteAll"])assert.equal(uit[k],"fout",L+k+" bereikte het netwerk: "+uit[k]);
    assert.equal(uit.naarLokaal,"bereikt:lokaal",L+"override van Open-Meteo naar een lokaal doel blijft werken: "+uit.naarLokaal);
    /* route.fetch(): de bewaker breekt de route af vóór het netwerk; de pagina krijgt een fout, nooit het "lek". */
    assert(uit.fetch==="fout"||uit.fetch==="bereikt:geweigerd",L+"route.fetch() werd niet preventief geweigerd: "+uit.fetch);
    assert.equal(uit.request,"fout",L+"context.request");
    const kanalen=bewakerRegels.filter(x=>x.kanaal!=="actief"&&!x.info);
    const heeft=(kanaal,host)=>kanalen.some(x=>x.kanaal===kanaal&&x.doel.includes(host));
    assert(heeft("browser","b.open-meteo.invalid"),L+"vangnet zonder fixture");
    assert(heeft("browser-continue","c.open-meteo.invalid"),L+"route.continue() preventief");
    assert(heeft("browser-fetch","d.open-meteo.invalid"),L+"route.fetch() preventief");
    assert(heeft("browser","e.open-meteo.invalid"),L+"route.fallback() naar het vangnet");
    assert(heeft("browser","punt.open-meteo.invalid."),L+"hostnaam met afsluitende punt door het vangnet");
    assert(heeft("browser-continue","ovr.open-meteo.invalid"),L+"continue() met url-override naar Open-Meteo preventief");
    assert(heeft("browser-fallback","ovrf.open-meteo.invalid"),L+"fallback() met url-override naar Open-Meteo preventief");
    assert(heeft("browser","na-unroute.open-meteo.invalid"),L+"vangnet terug na unrouteAll()");
    assert(kanalen.some(x=>/^https\.(request|get)$/.test(x.kanaal)&&x.doel.includes("f.open-meteo.invalid")),L+"context.request via Node geweigerd: "+JSON.stringify(kanalen.map(x=>x.kanaal+" "+x.doel)));
    /* R6: een WebSocket uit de pagina wordt preventief gesloten (1008, vóór iedere verbinding), ook in WebKit;
       connectToServer() vanuit een eigen WebSocket-route van een test wordt geweigerd. */
    assert.equal(uit.ws,"gesloten 1008",L+"WebSocket niet preventief gesloten: "+uit.ws);
    assert(heeft("browser-websocket","ws.open-meteo.invalid"),L+"WebSocket vastgelegd");
    assert.equal(uit.wsEigen,"geweigerd",L+"connectToServer() niet geweigerd: "+uit.wsEigen);
    assert.equal(uit.wsRoute,"gesloten 1008",L+"eigen WebSocket-route niet gesloten: "+uit.wsRoute);
    assert(heeft("browser-websocket-verbinden","wsr.open-meteo.invalid"),L+"connectToServer() vastgelegd");
    assert.equal(uit.wsFrame,"gesloten 1008",L+"WebSocket uit een frame niet preventief gesloten: "+uit.wsFrame);
    assert(heeft("browser-websocket","wsf.open-meteo.invalid"),L+"WebSocket uit een frame vastgelegd");
    assert(heeft("browser","g.open-meteo.invalid")&&heeft("browser","h.open-meteo.invalid"),L+"newPage en persistente context");
    assert(!kanalen.some(x=>x.doel.includes("api.open-meteo.com")),L+"fixture telt niet als poging");
    /* Workers (HTTP). Dedicated worker: in beide engines verplicht geblokkeerd en vastgelegd (WebKit aangetoond in
       CI-ronde 5). Service workers (OA1): in beide engines verplicht geblokkeerd en als poging vastgelegd, zowel
       fetch() uit de service worker als een verzoek van een gecontroleerde pagina. Chromium via route/vangnet
       ("browser"), WebKit via de contextproxy van de bewaker ("browser-proxy"); nooit via de proxy van deze test. */
    const swKanaal=engine==="webkit"?"browser-proxy":"browser";
    const workerMeting={worker:uit.workerFetch,workerVastgelegd:heeft("browser","wf.open-meteo.invalid"),sw:uit.sw,swVastgelegd:heeft(swKanaal,"sw.open-meteo.invalid"),swPagina:uit.swPagina,swPaginaVastgelegd:heeft(swKanaal,"swp.open-meteo.invalid")};
    assert.equal(uit.workerFetch,"fout",L+"fetch uit een dedicated worker");assert(workerMeting.workerVastgelegd,L+"worker-fetch vastgelegd");
    assert(!uit.opnames.some(x=>x.host==="wf.open-meteo.invalid"),L+"worker-fetch ging toch naar de proxy");
    assert.equal(uit.sw,"fout",L+"fetch uit een service worker niet geblokkeerd: "+uit.sw);
    assert(workerMeting.swVastgelegd,L+"fetch uit een service worker niet vastgelegd ("+swKanaal+")");
    assert.equal(uit.swGecontroleerd,true,L+"proefpagina kwam niet onder controle van de service worker");
    assert.equal(uit.swPagina,"fout",L+"verzoek van een door een service worker gecontroleerde pagina niet geblokkeerd: "+uit.swPagina);
    assert(workerMeting.swPaginaVastgelegd,L+"verzoek van een gecontroleerde pagina niet vastgelegd ("+swKanaal+")");
    assert.equal(uit.swLokaal,"bereikt:lokaal",L+"loopback onder service-workercontrole werkt niet meer: "+uit.swLokaal);
    assert.equal(uit.standaardRegister,engine==="webkit"?"geen registratie":"geregistreerd",L+"standaardbeleid service workers: "+uit.standaardRegister);
    assert.equal(uit.standaardPagina,"fout",L+"standaardcontext: Open-Meteo bereikt");assert(heeft("browser","std.open-meteo.invalid"),L+"standaardcontext: vangnet");
    assert.equal(uit.eigenProxyAllow,engine==="webkit"?"geweigerd":"aanvaard",L+"allow met eigen contextproxy: "+uit.eigenProxyAllow);
    if(engine==="chromium")assert(heeft("browser","beacon.open-meteo.invalid"),L+"sendBeacon vastgelegd");
    /* Opnameproxy: nooit een gewone HTTP-aanvraag naar buiten; alleen verbindingen (CONNECT) naar de bekende
       restpunten: preconnect/dns-prefetch (R1) en een WebSocket (R6: WebSockets worden door routes niet onderschept;
       met deze proefproxy geldt de resolverregel van Chromium niet, zonder proxy (CI) houdt die Chromium wel tegen,
       bewezen met de pakketwaarnemer; in WebKit is een WebSocket niet voorkomen, de site gebruikt er geen). */
    /* Alleen Open-Meteo-doelen zijn relevant: een browser kan eigen achtergrondaanvragen doen (bijvoorbeeld Google
       Chrome naar clients2.google.com); die weigert de proefproxy ook, zonder verkeer naar buiten. */
    uit.opnames=uit.opnames.filter(x=>/open-meteo\./i.test(x.host));
    const http=uit.opnames.filter(x=>x.methode!=="CONNECT");
    assert.deepEqual(http,[],L+"HTTP-aanvraag via de proxy naar buiten: "+JSON.stringify(http));
    /* Toegestaan: preconnect/dns-prefetch (R1) en de WebSocket uit een worker (rest van R6: geen initscript in
       workers). Nooit de WebSockets uit de pagina of een frame (ws., wsr., wsf.): die zijn preventief gesloten. */
    for(const h of ["ws.open-meteo.invalid","wsr.open-meteo.invalid","wsf.open-meteo.invalid"])assert(!uit.opnames.some(x=>x.host===h),L+"WebSocket uit de pagina ging toch naar de proxy: "+h);
    const toegestaan=["pc.open-meteo.invalid","wk.open-meteo.invalid"];
    for(const h of ["punt.open-meteo.invalid.","punt.open-meteo.invalid","ovr.open-meteo.invalid","ovrf.open-meteo.invalid","na-unroute.open-meteo.invalid"])assert(!uit.opnames.some(x=>x.host===h),L+"ging toch naar de proxy: "+h);
    const onverwacht=uit.opnames.filter(x=>!toegestaan.includes(x.host));
    assert.deepEqual(onverwacht,[],L+"onverwachte verbinding via de proxy: "+JSON.stringify(onverwacht));
    /* Worker-WebSocket (rest van R6): in Chromium vastgelegd via het websocket-event (in CI zonder proxy houdt de
       resolverregel hem tegen); voor WebKit alleen gemeten en gerapporteerd, niet als belofte. */
    const wkVastgelegd=heeft("browser-websocket-netwerk","wk.open-meteo.invalid");
    if(engine==="chromium")assert(wkVastgelegd,L+"worker-WebSocket niet vastgelegd");
    console.log(`  ${engine}: R1/R6-meting via de opnameproxy: ${uit.opnames.length?uit.opnames.map(x=>x.methode+" "+x.host+":"+x.poort).join(", "):"geen verbinding"} (geen HTTP-aanvraag); WebSocket pagina ${uit.ws}, frame ${uit.wsFrame}, eigen route ${uit.wsRoute}, worker ${uit.wsWorker} (${wkVastgelegd?"vastgelegd":"niet vastgelegd"})`);
    const viaProxy=h=>uit.opnames.some(x=>x.host===h)?"wel via de proxy":"niet via de proxy";
    console.log(`  ${engine}: worker-HTTP-meting: dedicated worker ${workerMeting.worker} (${workerMeting.workerVastgelegd?"vastgelegd":"niet vastgelegd"}, ${viaProxy("wf.open-meteo.invalid")}); service worker ${workerMeting.sw} (${workerMeting.swVastgelegd?"vastgelegd":"niet vastgelegd"}, ${viaProxy("sw.open-meteo.invalid")}), gecontroleerde pagina ${workerMeting.swPagina} (${workerMeting.swPaginaVastgelegd?"vastgelegd":"niet vastgelegd"}, ${viaProxy("swp.open-meteo.invalid")}); standaard ${uit.standaardRegister}`);
    assert.deepEqual(isolatieRegels,[],L+"Node-isolatielog leeg");
  }
  /* Canarie met browsers (als ze aanwezig zijn). */
  const met=["chromium","webkit"].filter(e=>e==="chromium"?(pw&&(()=>{try{return fs.existsSync(pw.chromium.executablePath());}catch(x){return false;}})()):!!webkitPad);
  if(met.length){
    const g=canarie(BEWAKER,["--browsers",met.join(",")]);
    assert.equal(g.r.status,0,"browsercanarie: "+g.r.stdout+g.r.stderr);
    assert.deepEqual(g.isolatieRegels,[],"browsercanarie: geen Node-netwerk");
    assert.equal(controle(fs.readFileSync(g.log,"utf8")).status,0,"controle accepteert browsercanarie");
  }else if(inContainer)assert.fail("browsercanarie kon in de Playwright-container niet draaien");
}

/* H2. ESM-import van Playwright (import {chromium} from "playwright"): de bewaker herkent Playwright aan de vorm van
   de export, niet alleen aan de pakketnaam. Node 22 en 24 laden dan playwright-core/index.js via een absoluut pad. */
{
  let pwDir=null;try{pwDir=path.dirname(require.resolve("playwright/package.json"));}catch(e){}
  const chromiumPad=pwDir?require(VIND).vindBrowser():null;
  if(pwDir){
    const bestand=tmp("esm.mjs");
    fs.writeFileSync(bestand,`import {chromium} from ${JSON.stringify(path.join(pwDir,"index.mjs"))};
import http from "node:http";
const u={kenmerk:!!Object.getPrototypeOf(chromium)[Symbol.for("wiw.geenLiveOpenMeteo")]};
const pad=${JSON.stringify(chromiumPad||"")};
if(pad){
  const s=http.createServer((q,a)=>{a.setHeader("content-type","text/html");a.end("<!doctype html><title>t</title>");});
  await new Promise(r=>s.listen(0,"127.0.0.1",r));
  const b=await chromium.launch({headless:true,executablePath:pad,args:["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]});
  const c=await b.newContext();const p=await c.newPage();await p.goto("http://127.0.0.1:"+s.address().port+"/");
  u.fetch=await p.evaluate(async()=>{try{await fetch("https://esm.open-meteo.invalid/x");return "bereikt";}catch(e){return "fout";}});
  await b.close();s.close();
}
console.log(JSON.stringify(u));`);
    const log=tmp("esm.jsonl"),iso=tmp("esm-iso.jsonl");
    const r=spawnSync(process.execPath,[bestand],{cwd:ROOT,encoding:"utf8",timeout:120000,
      env:{...process.env,...GH,GITHUB_ACTION:"bewaakt_proef",NODE_OPTIONS:`--require ${ISOLATIE} --require ${BEWAKER}`,
        GEEN_LIVE_OPENMETEO_LOG:log,GEEN_LIVE_OPENMETEO_NONCE:NONCE,NETWERK_ISOLATIE_LOG:iso}});
    assert.equal(r.status,0,"ESM-proef: "+r.stderr);
    const uit=JSON.parse(r.stdout.trim().split("\n").pop());
    assert.equal(uit.kenmerk,true,"bewaker in Playwright na een ESM-import");
    if(chromiumPad){
      assert.equal(uit.fetch,"fout","ESM: fetch naar Open-Meteo geblokkeerd");
      assert(regels(log).some(x=>x.kanaal==="browser"&&/esm\.open-meteo\.invalid/.test(x.doel)),"ESM: vangnet legde de poging vast");
    }else if(process.env.CI)assert.fail("Chromium ontbreekt in CI (ESM-proef)");
    assert.deepEqual(regels(iso),[],"ESM-proef: geen Node-netwerk");
  }
}

/* H3. Samen met de Cloudflare Access-preload, zoals de previewbrowserstappen hem laden (bewaker eerst, daarna de
   Access-preload). Beide moeten werken: Access patcht fetch en Playwright, de bewaker blijft blokkeren en vastleggen. */
{
  let pw=null;try{pw=require("playwright");}catch(e){}
  const chromiumPad=pw?require(VIND).vindBrowser():null;
  const webkitPad=pw?(()=>{try{const p=pw.webkit.executablePath();return fs.existsSync(p)?p:null;}catch(e){return null;}})():null;
  const engines=[chromiumPad?"chromium":null,webkitPad?"webkit":null].filter(Boolean);
  const ACCESS=path.join(ROOT,"scripts","cloudflare-access-preload.cjs");
  const {r,uit,bewakerRegels,isolatieRegels}=draai(`
const http=require("http");const pw=require(${JSON.stringify(pw?require.resolve("playwright"):"playwright")});
(async()=>{
  const u={accessFetch:!!globalThis.fetch.__wiwCloudflareAccessPatched,accessPw:!!pw.chromium.__wiwCloudflareAccessPatched};
  try{await fetch("https://access.open-meteo.invalid/x");u.fetch="bereikt";}catch(e){u.fetch=e.cause&&e.cause.code;}
  const s=http.createServer((q,a)=>{a.setHeader("content-type","text/html");a.end("<!doctype html><title>t</title>");});
  await new Promise(r=>s.listen(0,"127.0.0.1",r));const root="http://127.0.0.1:"+s.address().port;
  for(const engine of ${JSON.stringify(engines)}){
    const opties={headless:true};
    if(engine==="chromium"){opties.executablePath=${JSON.stringify(chromiumPad||"")};opties.args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"];}
    const b=await pw[engine].launch(opties);
    u[engine+"AccessBrowser"]=!!b.__wiwCloudflareAccessPatched;
    const c=await b.newContext();const p=await c.newPage();await p.goto(root+"/");
    u[engine]=await p.evaluate(async h=>{try{await fetch("https://"+h+"/x");return "bereikt";}catch(e){return "fout";}},"access-"+engine+".open-meteo.invalid");
    await b.close();
  }
  s.close();console.log(JSON.stringify(u));
})().catch(e=>{console.error(e);process.exit(1);});`,{extraEnv:{NODE_OPTIONS:`--require ${ISOLATIE} --require ${BEWAKER} --require ${ACCESS}`,CF_ACCESS_CLIENT_ID:"proef-id.access",CF_ACCESS_CLIENT_SECRET:"proef-geheim"}});
  assert.equal(r.status,0,"Access-combinatie: "+r.stderr);
  assert.equal(uit.accessFetch,true,"Access patcht fetch");assert.equal(uit.accessPw,true,"Access patcht Playwright");
  assert.equal(uit.fetch,"ENOTFOUND","Node-fetch naar Open-Meteo geblokkeerd naast de Access-preload");
  assert(bewakerRegels.some(x=>x.kanaal==="fetch"&&/access\.open-meteo\.invalid/.test(x.doel)),"Node-poging vastgelegd naast de Access-preload");
  for(const e of engines){
    assert.equal(uit[e+"AccessBrowser"],true,e+": Access patcht de browser");
    assert.equal(uit[e],"fout",e+": browserpoging geblokkeerd naast de Access-preload");
    assert(bewakerRegels.some(x=>x.kanaal==="browser"&&x.doel.includes("access-"+e+".open-meteo.invalid")),e+": browserpoging vastgelegd naast de Access-preload");
  }
  if(!engines.includes("chromium")&&process.env.CI)assert.fail("Chromium ontbreekt in CI (Access-combinatie)");
  assert.deepEqual(isolatieRegels,[],"Access-combinatie: geen Node-netwerk");
}

/* I. Workflowcontract (statisch) met mutatietests. */
const WF=path.join(ROOT,".github","workflows");
const UITZONDERING=new Set(["knmi-modelverificatie.yml"]);
const ZONDER_OPENMETEO=new Set(["cloudflare-web-analytics.yml","cloudflare-human-analytics-report.yml","meteoalarm-gebieden.yml","meteoalarm-verkenning.yml","sec06-a2-access-bewijs.yml"]);
const LIVE_SCRIPTS=/openmeteo-daggrens-contract\.js|knmi-modelverificatie\.js(?!\S*test)/;
const GUARD="--require=./scripts/ci/geen-live-openmeteo.cjs";
const GUARD_V="--require=./.vertrouwd/scripts/ci/geen-live-openmeteo.cjs";
const HASHREGEL=`printf '%s\\n' "\${{ steps.bewaker_start.outputs.lijst }}" | sha256sum -c --quiet -`;
const START_STD=[
  "set -euo pipefail",
  `nonce="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \\n')"`,
  `start="$(date -u +%Y-%m-%dT%H:%M:%SZ)"`,
  `sha="$(sha256sum scripts/ci/geen-live-openmeteo.cjs | cut -d' ' -f1)"`,
  `{ echo "GEEN_LIVE_OPENMETEO_LOG=$RUNNER_TEMP/geen-live-openmeteo.jsonl"; echo "GEEN_LIVE_OPENMETEO_NONCE=$nonce"; } >> "$GITHUB_ENV"`,
  `{ echo "nonce=$nonce"; echo "start=$start"; echo "sha256=$sha"; echo "log=$RUNNER_TEMP/geen-live-openmeteo.jsonl"; } >> "$GITHUB_OUTPUT"`];
const START_V=[
  "set -euo pipefail",
  `test "$GITHUB_REF" = refs/heads/main`,
  `test "$(git -c safe.directory="$PWD/.vertrouwd" -C .vertrouwd rev-parse HEAD)" = "$VERTROUWDE_SHA"`,
  `for f in geen-live-openmeteo.cjs geen-live-openmeteo-log.cjs geen-live-openmeteo-controle.js geen-live-openmeteo-canarie.cjs; do test -f ".vertrouwd/scripts/ci/$f"; done`,
  `if grep -nE '"[^"]+"[[:space:]]*:[[:space:]]*"[^"]*NODE_OPTIONS' package.json; then echo "::error::package.json-script zet NODE_OPTIONS"; exit 1; fi`,
  `if grep -rnE --include='*.js' --include='*.cjs' --include='*.mjs' --exclude-dir=node_modules --exclude-dir=.vertrouwd --exclude-dir=.git -e 'delete[[:space:]]+process\\.env\\.NODE_OPTIONS' -e 'process\\.env\\.NODE_OPTIONS[[:space:]]*=[^=]' . | grep -v '^\\./scripts/ci/geen-live-openmeteo\\.test\\.js:'; then echo "::error::PR-code wist of overschrijft NODE_OPTIONS"; exit 1; fi`,
  `nonce="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \\n')"`,
  `start="$(date -u +%Y-%m-%dT%H:%M:%SZ)"`,
  `sha="$(sha256sum .vertrouwd/scripts/ci/geen-live-openmeteo.cjs | cut -d' ' -f1)"`,
  `{ echo "GEEN_LIVE_OPENMETEO_LOG=$RUNNER_TEMP/geen-live-openmeteo.jsonl"; echo "GEEN_LIVE_OPENMETEO_NONCE=$nonce"; } >> "$GITHUB_ENV"`,
  `{ echo "nonce=$nonce"; echo "start=$start"; echo "sha256=$sha"; echo "log=$RUNNER_TEMP/geen-live-openmeteo.jsonl"; echo "lijst<<EINDE_LIJST"; sha256sum .vertrouwd/scripts/ci/geen-live-openmeteo*; echo "EINDE_LIJST"; } >> "$GITHUB_OUTPUT"`];
const VERTROUWDE_CHECKOUT=["uses: actions/checkout@","ref: ${{ github.sha }}","path: .vertrouwd","sparse-checkout: |",
  "scripts/ci/geen-live-openmeteo.cjs","scripts/ci/geen-live-openmeteo-log.cjs","scripts/ci/geen-live-openmeteo-controle.js","scripts/ci/geen-live-openmeteo-canarie.cjs",
  "sparse-checkout-cone-mode: false","persist-credentials: false",'NODE_OPTIONS: ""'];
const VERWACHT_ENV=["GEEN_LIVE_OPENMETEO_STAPPEN: ${{ toJSON(steps) }}","GEEN_LIVE_OPENMETEO_VERWACHT_NONCE: ${{ steps.bewaker_start.outputs.nonce }}",
  "GEEN_LIVE_OPENMETEO_VERWACHT_START: ${{ steps.bewaker_start.outputs.start }}","GEEN_LIVE_OPENMETEO_VERWACHT_SHA256: ${{ steps.bewaker_start.outputs.sha256 }}"];
const NODE=/(^|[\s;&|(])(node|npm|npx)(\s|$)/m;
const zonderCommentaar=t=>t.split("\n").filter(l=>!/^\s*#/.test(l)).join("\n");
const stapDelen=job=>{const i=job.indexOf("\n    steps:\n");if(i<0)return null;return {kop:job.slice(0,i),stappen:job.slice(i+12).split(/\n(?=      - )/).filter(x=>x.startsWith("      - "))};};
const runVan=stap=>{const m=/(?:^|\n)(?:      - |        )run: ?(\|\n)?([\s\S]*)$/.exec(stap);if(!m)return "";return m[1]?m[2].split("\n").filter(l=>l.startsWith("          ")).map(l=>l.slice(10)).join("\n"):m[2].split("\n")[0];};
const runRegels=stap=>runVan(stap).split("\n").map(x=>x.trimEnd()).filter(Boolean);
const idVan=stap=>(/\n        id: (\S+)/.exec("\n"+stap.replace(/^      - id:/,"        id:"))||[])[1];
const regelsMet=(stap,patroon)=>stap.split("\n").filter(r=>patroon.test(r));

/* P35: de finale bewaker blijft de laatste uitvoerende Node-stap. Alleen deze
   exacte netwerkloze marker- en publicatiestappen mogen erna komen. */
const P35_PUBLICATIE = [
  "      - name: AP2c v2 observation-complete",
  "        id: monitor_observatie",
  "        if: ${{ always() && steps.bewaakt_monitor_afronding.outcome == 'success' && steps.bewaakt_monitor_afronding.outputs.compleet == 'true' && (steps.bewaakt_monitor_afronding.outputs.uitkomst != 'healthy' || (steps.bewaakt_canarie.outcome == 'success' && steps.finale_bewaker.outcome == 'success')) }}",
  "        run: ':'",
  "      - name: AP2c v2 healthy",
  "        id: monitor_gezond",
  "        if: ${{ always() && steps.monitor_observatie.outcome == 'success' && steps.bewaakt_monitor_afronding.outputs.uitkomst == 'healthy' }}",
  "        run: ':'",
  "      - name: AP2c v2 upstream",
  "        if: ${{ always() && steps.bewaakt_monitor_afronding.outputs.uitkomst == 'upstream' }}",
  "        run: ':'",
  "      - name: AP2c v2 hard",
  "        if: ${{ always() && steps.bewaakt_monitor_afronding.outputs.uitkomst == 'hard' }}",
  "        run: ':'",
  "      - name: AP2c v2 unknown",
  "        if: ${{ always() && steps.bewaakt_monitor_afronding.outputs.uitkomst == 'unknown' }}",
  "        run: ':'",
  "      - name: Gate periodieke waarschuwingsrespons",
  "        if: always()",
  "        env:",
  "          MONITOR_ROOD: ${{ steps.bewaakt_monitor_afronding.outputs.rood }}",
  "          MONITOR_AFRONDER: ${{ steps.bewaakt_monitor_afronding.outcome }}",
  "          MONITOR_CANARIE: ${{ steps.bewaakt_canarie.outcome }}",
  "          MONITOR_GUARD: ${{ steps.finale_bewaker.outcome }}",
  "          MONITOR_OBSERVATIE: ${{ steps.monitor_observatie.outcome }}",
  "          MONITOR_GEZOND: ${{ steps.monitor_gezond.outcome }}",
  "          MONITOR_RESET: ${{ steps.bewaakt_monitor_afronding.outputs.resetanker }}",
  "        run: |",
  "          set -eu",
  "          [ \"$MONITOR_AFRONDER\" = \"success\" ] && [ \"$MONITOR_CANARIE\" = \"success\" ] && [ \"$MONITOR_GUARD\" = \"success\" ] &&",
  "            [ \"$MONITOR_ROOD\" = \"false\" ] && [ \"$MONITOR_OBSERVATIE\" = \"success\" ] || exit 1",
  "          if [ -n \"$MONITOR_RESET\" ]; then",
  "            [ \"$MONITOR_GEZOND\" = \"success\" ] && [ \"$MONITOR_RESET\" = \"$GITHUB_RUN_ID\" ] || exit 1",
  "            printf '\\n- Gecontroleerd herstelbewijs: resetanker %s, reeks 0.\\n' \"$GITHUB_RUN_ID\" >> \"$GITHUB_STEP_SUMMARY\"",
  "            echo \"::notice::Waarschuwingsrespons gezond waargenomen; responsreeks gereset.\"",
  "          fi",
].join("\n");

function controleerWorkflows(bestanden){
  const f=[];let jobs=0,bewaakteStappen=0,e2e=0;
  for(const [naam,tekst] of Object.entries(bestanden)){
    const zc=zonderCommentaar(tekst);
    if(/NODE_OPTIONS[^\n]*GITHUB_ENV|GITHUB_ENV[^\n]*NODE_OPTIONS/.test(zc))f.push(naam+": NODE_OPTIONS via $GITHUB_ENV (GitHub weigert dat)");
    if(UITZONDERING.has(naam)){if(/geen-live-openmeteo/.test(zc))f.push(naam+": de toegestane KNMI-uitzondering hoort geen bewaker te laden");continue;}
    if(/open-meteo\.com/.test(zc))f.push(naam+": noemt een Open-Meteo-host");
    if(LIVE_SCRIPTS.test(zc))f.push(naam+": draait een script dat Open-Meteo live aanroept");
    if(ZONDER_OPENMETEO.has(naam))continue;
    const delen=zc.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/).slice(1);
    for(const job of delen){
      const jobNaam=job.trim().split(":")[0];
      const bouwt=/npm (test|run build|ci)\b|node \S*(browser|test|smoke|readiness|recovery|run-fase)\S*\.js/.test(job);
      if(!bouwt)continue;
      if(naam==="cloudflare-preview-deploy.yml"&&jobNaam==="preview")continue; /* vertrouwde deploy van een gevalideerde bundel; geen PR-code, geen browser */
      const L=naam+"/"+jobNaam;
      const delen2=stapDelen(job);if(!delen2){f.push(L+": job zonder steps");continue;}
      const {kop}=delen2;
      let {stappen}=delen2;
      if(naam==="production-smoke.yml"&&jobNaam==="production-contract"){
        const einde=stappen.findIndex(s=>idVan(s)==="finale_bewaker");
        if(einde<0||stappen.slice(einde+1).map(s=>s.trimEnd()).join("\n")!==P35_PUBLICATIE){
          f.push(L+": onverwachte stappen na finale bewaker");
        }else stappen=stappen.slice(0,einde+1);
      }
      jobs++;
      const container=/\n    container:\n/.test(kop);
      const ids=stappen.map(idVan).filter(Boolean);
      for(const id of new Set(ids))if(ids.filter(x=>x===id).length>1)f.push(L+": dubbele id "+id);
      if(/geen-live-openmeteo-e2e\.js/.test(job))e2e++;
      if(naam==="cloudflare-production.yml"&&jobNaam==="deploy-production"){
        if(/\n    env:[\s\S]*?NODE_OPTIONS/.test(kop))f.push(L+": NODE_OPTIONS hoort niet in de env van de productiejob");
        const i=stappen.findIndex(s=>idVan(s)==="bewaker_start"),b=stappen.findIndex(s=>idVan(s)==="bewaakt_build");
        const verwachtStart=START_STD.filter(r=>!/GITHUB_ENV/.test(r)).map(r=>r.replace(' echo "log=$RUNNER_TEMP/geen-live-openmeteo.jsonl";',''));
        if(i<0||JSON.stringify(runRegels(stappen[i]))!==JSON.stringify(verwachtStart))f.push(L+": bewaker_start ontbreekt of wijkt af");
        if(b<0||b<i){f.push(L+": buildstap bewaakt_build ontbreekt of staat vóór bewaker_start");continue;}
        const bouw=stappen[b],can=stappen[b+1],ctl=stappen[b+2]||"";
        for(const r of ["NODE_OPTIONS: --require ${{ github.workspace }}/scripts/ci/geen-live-openmeteo.cjs","GEEN_LIVE_OPENMETEO_LOG: ${{ runner.temp }}/geen-live-openmeteo.jsonl","GEEN_LIVE_OPENMETEO_NONCE: ${{ steps.bewaker_start.outputs.nonce }}"])
          for(const [s,n] of [[bouw,"buildstap"],[can||"","canarie"]])if(!s.includes(r))f.push(L+`: ${n} mist ${r}`);
        if(!/run: npm run build:cloudflare/.test(bouw))f.push(L+": buildstap draait geen npm run build:cloudflare");
        if(idVan(can||"")!=="bewaakt_canarie"||!/if: \$\{\{ !cancelled\(\) \}\}/.test(can)||!/run: node scripts\/ci\/geen-live-openmeteo-canarie\.cjs\s*$/.test(can.trimEnd()))f.push(L+": canarie staat niet direct na de build of wijkt af");
        if(!/name: Controle geen live Open-Meteo/.test(ctl)||!/if: always\(\)/.test(ctl)||VERWACHT_ENV.some(r=>!ctl.includes(r))||!ctl.trimEnd().endsWith('run: node scripts/ci/geen-live-openmeteo-controle.js "${{ runner.temp }}/geen-live-openmeteo.jsonl"'))f.push(L+": controle staat niet direct na de canarie of wijkt af");
        for(const [s,n] of [[stappen[i]||"","bewaker_start"],[bouw,"build"],[can||"","canarie"],[ctl,"controle"]])if(/secrets\./.test(s))f.push(L+`: ${n} krijgt secrets`);
        bewaakteStappen++;
        continue;
      }
      const preview=naam==="cloudflare-preview-deploy.yml";
      const guard=preview?GUARD_V:GUARD;
      if(!new RegExp("\\n    env:(\\n      [^\\n]*)*\\n      NODE_OPTIONS: "+guard.replace(/[.\/]/g,"\\$&")+"(\\n|$)").test(kop))f.push(L+": bewaker niet (correct) in de env van de job");
      if(!/^      - (?:name: [^\n]*\n        )?uses: actions\/checkout@/.test(stappen[0])||!/\n        env:\n          NODE_OPTIONS: ""/.test(stappen[0]))f.push(L+": eerste stap is niet de checkout met lege NODE_OPTIONS");
      let s=1;
      if(preview){
        const v=stappen[1]||"";
        if(VERTROUWDE_CHECKOUT.some(r=>!v.includes(r))||!/name: Vertrouwde bewaker uit main/.test(v))f.push(L+": tweede stap is niet de vertrouwde checkout van main naar .vertrouwd");
        s=2;
      }
      const start=stappen[s]||"";
      if(idVan(start)!=="bewaker_start"||!/\n        shell: bash\n/.test(start)||JSON.stringify(runRegels(start))!==JSON.stringify(preview?START_V:START_STD)||(preview&&!/\n          VERTROUWDE_SHA: \$\{\{ github\.sha \}\}\n/.test(start)))f.push(L+": stap bewaker_start ontbreekt, staat niet direct na de checkout(s) of wijkt af");
      const ctl=stappen[stappen.length-1],can=stappen[stappen.length-2]||"";
      /* Logpad als step output van bewaker_start: in een containerjob is \${{ runner.temp }} het hostpad, niet het pad in de container. */
      const ctlCmd=preview?'NODE_OPTIONS= node ./.vertrouwd/scripts/ci/geen-live-openmeteo-controle.js "${{ steps.bewaker_start.outputs.log }}"':'NODE_OPTIONS= node scripts/ci/geen-live-openmeteo-controle.js "${{ steps.bewaker_start.outputs.log }}"';
      const ctlRun=runRegels(ctl);
      if(!/name: Controle geen live Open-Meteo/.test(ctl)||!/\n        if: always\(\)\n/.test(ctl)||VERWACHT_ENV.some(r=>!ctl.includes(r))||ctlRun[ctlRun.length-1]!==ctlCmd||(preview&&ctlRun[0]!==HASHREGEL))f.push(L+": controle is niet de laatste stap of wijkt af");
      const canCmd=(preview?"node ./.vertrouwd/scripts/ci/geen-live-openmeteo-canarie.cjs":"node scripts/ci/geen-live-openmeteo-canarie.cjs")+(container?" --browsers chromium,webkit":"");
      const canRun=runRegels(can);
      if(idVan(can)!=="bewaakt_canarie"||!/\n        if: \$\{\{ !cancelled\(\) \}\}\n/.test(can)||canRun[canRun.length-1]!==canCmd||(preview&&canRun[0]!==HASHREGEL))f.push(L+": canarie ontbreekt vóór de controle of wijkt af (verwacht: "+canCmd+")");
      let bewaakt=0;
      stappen.slice(s+1,-2).forEach(stap=>{
        const id=idVan(stap),run=runVan(stap);
        for(const regel of regelsMet(stap,/\bNODE_OPTIONS\s*[:=]/)){
          if(/"NODE_OPTIONS=\$NODE_OPTIONS"/.test(regel))continue; /* doorgeven aan de netwerknamespace (e2e) */
          if(!new RegExp("^\\s+NODE_OPTIONS: "+guard.replace(/[.\/]/g,"\\$&")+"(\\s|$)").test(regel))f.push(L+": een eigen NODE_OPTIONS zet de bewaker niet vooraan: "+regel.trim());
        }
        if(!NODE.test(run))return;
        if(!id||!/^bewaakt_[a-z0-9_]+$/.test(id)){f.push(L+": Node-stap zonder id bewaakt_…: "+stap.split("\n")[0].trim());return;}
        if(/\n        working-directory:/.test(stap))f.push(L+": bewaakte stap met eigen working-directory (relatief bewakerpad): "+id);
        if(runRegels(stap).every(r=>/^(node|npm|npx) +(-v|--version)\s*$/.test(r)||r===HASHREGEL))f.push(L+": bewaakte stap draait alleen een versieopvraag (laadt geen preload): "+id);
        if(preview&&runRegels(stap)[0]!==HASHREGEL)f.push(L+": bewaakte previewstap zonder hashcontrole van .vertrouwd vooraf: "+id);
        if(id==="bewaakt_isolatie_e2e"&&!(/sudo env /.test(run)&&/unshare --net -- sh -c "ip link set lo up && exec setpriv --reuid=\$uid --regid=\$gid --init-groups -- node scripts\/ci\/geen-live-openmeteo-e2e\.js"/.test(run)))f.push(L+": e2e-stap niet in een netwerknamespace");
        bewaakt++;
      });
      if(!bewaakt)f.push(L+": geen bewaakte stap");
      bewaakteStappen+=bewaakt;
    }
  }
  return {fouten:f,jobs,bewaakteStappen,e2e};
}
{
  const bestanden=Object.fromEntries(fs.readdirSync(WF).filter(n=>/\.ya?ml$/.test(n)).map(n=>[n,fs.readFileSync(path.join(WF,n),"utf8")]));
  const r=controleerWorkflows(bestanden);
  assert.deepEqual(r.fouten,[],"workflowcontract:\n"+r.fouten.join("\n"));
  /* D2: ondergrens 27 -> 26. De seriële bewaakte job checkpoint-npm-test is vervangen door checkpoint-plan/-bouw/-shards/-extra, die de
     vier bewaakte shadow-jobs uit test-shadow.yml 1:1 overnemen (die workflow vervalt): netto één bewaakte job minder (27 -> 26; bewaakte
     stappen 164 -> 158, ondergrens 150 blijft). Alle 26 resterende bewaakte jobs worden nog steeds op volledige bewakerbedrading gecontroleerd. */
  assert(r.jobs>=26,"te weinig CI-jobs gecontroleerd: "+r.jobs);
  assert(r.bewaakteStappen>=150,"te weinig bewaakte stappen: "+r.bewaakteStappen);
  assert.equal(r.e2e,1,"precies één e2e-stap in een netwerknamespace (test-job)");
  /* Mutaties: iedere afwijking moet gevangen worden. */
  const mutatie=(naam,bestand,oud,nieuw,patroon)=>{
    assert(bestanden[bestand].includes(oud),`mutatie ${naam}: uitgangstekst niet gevonden`);
    const m=Object.assign({},bestanden,{[bestand]:bestanden[bestand].replace(oud,nieuw)});
    const uit=controleerWorkflows(m);
    assert(uit.fouten.some(x=>patroon.test(x))||(patroon.test("e2e")&&uit.e2e!==1),`mutatie ${naam} niet gevangen: ${uit.fouten.join(" | ")}`);
  };
  const ps="production-smoke.yml",pd="cloudflare-preview-deploy.yml";
  mutatie("bewaker uit één stap",pd,"NODE_OPTIONS: --require=./.vertrouwd/scripts/ci/geen-live-openmeteo.cjs --require=./scripts/cloudflare-access-preload.cjs","NODE_OPTIONS: --require=./scripts/cloudflare-access-preload.cjs",/zet de bewaker niet vooraan/);
  mutatie("eigen NODE_OPTIONS zonder bewaker in een gewone job",ps,"      - name: Canarie geen live Open-Meteo\n","      - name: Extra\n        id: bewaakt_extra\n        env:\n          NODE_OPTIONS: --require=./scripts/iets.cjs\n        run: node scripts/iets.js\n      - name: Canarie geen live Open-Meteo\n",/zet de bewaker niet vooraan/);
  mutatie("controle zonder always()",ps,"        id: finale_bewaker\n        if: always()\n","        id: finale_bewaker\n",/controle is niet de laatste stap/);
  mutatie("Node na de finale monitorbewaker",ps,"        run: ':'","        run: node scripts/iets.js",/onverwachte stappen na finale bewaker/);
  mutatie("gezonde marker zonder guardbewijs",ps,"steps.finale_bewaker.outcome == 'success'","true",/onverwachte stappen na finale bewaker/);
  mutatie("releasegate zonder finale guard",ps,'[ "$MONITOR_GUARD" = "success" ]',"true",/onverwachte stappen na finale bewaker/);
  mutatie("NODE_OPTIONS via GITHUB_ENV","ci-interpretatie-v2.yml",'echo "GEEN_LIVE_OPENMETEO_NONCE=$nonce"; } >> "$GITHUB_ENV"','echo "GEEN_LIVE_OPENMETEO_NONCE=$nonce"; echo "NODE_OPTIONS=" ; } >> "$GITHUB_ENV"',/GITHUB_ENV|bewaker_start/);
  mutatie("preview met PR-bewaker",pd,"      NODE_OPTIONS: --require=./.vertrouwd/scripts/ci/geen-live-openmeteo.cjs\n","      NODE_OPTIONS: --require=./scripts/ci/geen-live-openmeteo.cjs\n",/bewaker niet \(correct\) in de env/);
  mutatie("preview zonder vertrouwde checkout",pd,"          path: .vertrouwd\n","          path: elders\n",/vertrouwde checkout/);
  mutatie("preview-stap zonder hashcontrole",pd,`          printf '%s\\n' "\${{ steps.bewaker_start.outputs.lijst }}" | sha256sum -c --quiet -\n          npm ci --ignore-scripts`,"          npm ci --ignore-scripts",/zonder hashcontrole/);
  mutatie("canarie ontbreekt","taal-bewaker.yml","        id: bewaakt_canarie\n","        id: iets_anders\n",/canarie ontbreekt/);
  mutatie("canarie zonder browsers in container","taal-bewaker.yml","geen-live-openmeteo-canarie.cjs --browsers chromium,webkit","geen-live-openmeteo-canarie.cjs",/canarie ontbreekt/);
  mutatie("versieopvraag als bewaakte stap","ci-interpretatie-v2.yml","      - run: npm ci --ignore-scripts\n        id: bewaakt_01\n","      - run: npm ci --ignore-scripts\n        id: bewaakt_01\n      - run: node -v\n        id: bewaakt_versie\n",/versieopvraag/);
  mutatie("Open-Meteo-host in een workflow",ps,"name: WeatherNow production smoke","name: WeatherNow production smoke # https://api.open-meteo.com",/noemt een Open-Meteo-host/);
  mutatie("e2e-stap weg","ci-interpretatie-v2.yml","node scripts/ci/geen-live-openmeteo-e2e.js","node scripts/ci/iets-anders.js",/e2e/);
  mutatie("e2e zonder namespace","ci-interpretatie-v2.yml","unshare --net -- sh -c","sh -c",/e2e|netwerknamespace/);
  mutatie("productiecanarie niet direct na de build","cloudflare-production.yml","        id: bewaakt_canarie\n","        id: bewaakt_later\n",/canarie staat niet direct na de build/);
  mutatie("controle zonder verwachte nonce","senior-fix-verification.yml","          GEEN_LIVE_OPENMETEO_VERWACHT_NONCE: ${{ steps.bewaker_start.outputs.nonce }}\n","",/controle is niet de laatste stap/);
  mutatie("KNMI laadt bewaker","knmi-modelverificatie.yml","name:","name: geen-live-openmeteo",/KNMI-uitzondering/);
}

/* I2. De heuristische voorscan van de previewjobs (bewaker_start) moet op de eigen boom slagen. Pas na een merge draait
   de workflow_run met deze tekst; zonder deze proef zou een vals alarm op de eigen code alle previewjobs stilleggen.
   De voorscan wordt hier letterlijk uitgevoerd (dezelfde regels als in START_V, dus als in de workflow). */
{
  const voorscan=START_V.filter(r=>/^if grep /.test(r));
  assert.equal(voorscan.length,2,"twee voorscanregels in bewaker_start");
  const script="set -euo pipefail\n"+voorscan.join("\n")+"\necho VOORSCAN_OK\n";
  const scan=dir=>spawnSync("bash",["-c",script],{cwd:dir,encoding:"utf8"});
  const eigen=scan(ROOT);
  assert.equal(eigen.status,0,"voorscan faalt op de eigen boom (vals alarm, legt alle previewjobs stil):\n"+eigen.stdout+eigen.stderr);
  assert(/VOORSCAN_OK/.test(eigen.stdout),"voorscan niet tot het eind uitgevoerd");
  /* Gevoeligheid: een gewoon bestand dat NODE_OPTIONS wist of overschrijft, of een package.json-script dat hem zet,
     wordt nog steeds gevangen; de uitzondering geldt alleen voor exact het pad van de eigen negatieve test. */
  const proef=(bestanden)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-voorscan-"));fs.writeFileSync(path.join(d,"package.json"),'{"scripts":{"test":"node x.js"}}');
    for(const [rel,inhoud] of Object.entries(bestanden)){fs.mkdirSync(path.dirname(path.join(d,rel)),{recursive:true});fs.writeFileSync(path.join(d,rel),inhoud);}
    const r=scan(d);fs.rmSync(d,{recursive:true,force:true});return r;};
  assert.notEqual(proef({"scripts/x.js":"delete process.env.NODE_OPTIONS;\n"}).status,0,"voorscan vangt delete process.env.NODE_OPTIONS");
  assert.notEqual(proef({"lib/y.cjs":"process.env.NODE_OPTIONS = '';\n"}).status,0,"voorscan vangt overschrijven van NODE_OPTIONS");
  assert.notEqual(proef({"tests/geen-live-openmeteo.test.js":"delete process.env.NODE_OPTIONS;\n"}).status,0,"zelfde bestandsnaam op een ander pad wordt gevangen");
  assert.notEqual(proef({"package.json":'{"scripts":{"test":"NODE_OPTIONS= node x.js"}}'}).status,0,"voorscan vangt NODE_OPTIONS in een package.json-script");
  assert.equal(proef({"scripts/ci/geen-live-openmeteo.test.js":"delete process.env.NODE_OPTIONS;\n"}).status,0,"alleen de eigen negatieve test is uitgezonderd");
}

/* Getrackte bestanden voor de statische poorten (J, J2). In de Playwright-container is de werkmap van een andere
   eigenaar dan de gebruiker die de stap draait; git weigert dan ("dubious ownership"). Daarom safe.directory alleen
   voor deze werkmap, en anders een eigen doorloop van de werkmap (zonder node_modules, public en .git). */
function alleBestandenIn(dir,rel=""){
  const uit=[];
  for(const d of fs.readdirSync(path.join(dir,rel),{withFileTypes:true})){
    const r=path.join(rel,d.name);
    if(d.isDirectory()){if(!rel&&/^(node_modules|public|\.git)$/.test(d.name))continue;uit.push(...alleBestandenIn(dir,r));}
    else uit.push(r.split(path.sep).join("/"));
  }
  return uit;
}
function getrackteBestanden(){
  const git=spawnSync("git",["-c","safe.directory="+ROOT,"ls-files","-z"],{cwd:ROOT,encoding:"utf8"});
  return git.status===0?git.stdout.split("\0").filter(Boolean):alleBestandenIn(ROOT);
}

/* J. Statische poort voor het restpunt R6. Een WebSocket vanuit een worker is in WebKit niet preventief te
   blokkeren (Playwright vervangt de WebSocket-klasse alleen in pagina's en frames). Daarom mag geen code die in CI
   draait of op de site terechtkomt WebSockets gebruiken: alle getrackte codebestanden (broncode, buildscripts die
   code in de site zetten, Functions en tests) en, als die er is, de buildoutput in public/ (ook sw.js). Alleen de
   bewaker zelf en zijn testbestanden noemen WebSocket. In een schone CI-checkout bestaat public/ nog niet wanneer
   deze test draait; de buildoutput wordt dan afgeleid van de getrackte bestanden, die wel gecontroleerd zijn. */
{
  const CODE=/\.(m?js|cjs|html?|json|ts)$/i;
  const EIGEN=/^scripts\/ci\/geen-live-openmeteo(\.test\.js|-canarie\.cjs|-e2e\.js|-log\.cjs|\.cjs)$/;
  const WS=/\bWebSocket\b/;
  function zoekWebSocket(basis,bestanden){
    return bestanden.filter(b=>CODE.test(b)&&!EIGEN.test(b.split(path.sep).join("/"))).filter(b=>{
      try{return WS.test(fs.readFileSync(path.join(basis,b),"utf8"));}catch(e){return false;}
    });
  }
  function alleBestanden(dir,rel=""){
    const uit=[];
    for(const d of fs.readdirSync(path.join(dir,rel),{withFileTypes:true})){
      const r=path.join(rel,d.name);
      if(d.isDirectory())uit.push(...alleBestanden(dir,r));else uit.push(r);
    }
    return uit;
  }
  /* Zelftest: de zoekfunctie vindt een WebSocket in een worker-bestand en negeert andere bestanden. */
  const proef=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-ws-"));
  fs.writeFileSync(path.join(proef,"sw.js"),'self.onmessage=()=>{const w=new WebSocket("wss://api.open-meteo.com/x");};');
  fs.writeFileSync(path.join(proef,"ok.js"),"const x=1;");fs.writeFileSync(path.join(proef,"notitie.md"),"WebSocket");
  assert.deepEqual(zoekWebSocket(proef,alleBestanden(proef)),["sw.js"],"zelftest WebSocket-poort");
  fs.rmSync(proef,{recursive:true,force:true});

  const getrackt=getrackteBestanden();
  assert(getrackt.length>100,"te weinig bestanden gevonden voor de WebSocket-poort: "+getrackt.length);
  const bron=zoekWebSocket(ROOT,getrackt);
  assert.deepEqual(bron,[],"WebSocket gebruikt in code (R6: een worker-WebSocket is in WebKit niet preventief te blokkeren): "+bron.join(", "));
  const pub=path.join(ROOT,"public");
  if(fs.existsSync(pub)){
    const uitvoer=zoekWebSocket(pub,alleBestanden(pub));
    assert.deepEqual(uitvoer,[],"WebSocket in de buildoutput (public/): "+uitvoer.join(", "));
  }
}

/* J2. Statisch contract op de service worker van de site (OA1 "HTTP vanuit service workers in WebKit"; aanvulling op
   de runtime-maatregel in de bewaker, getoetst in H). Playwright-routes zien in WebKit geen verzoeken die een service
   worker zelf doet, noch verzoeken van een gecontroleerde pagina; in Chromium wel. Daarom mag sw.js zelf nooit een
   ander doel dan de eigen origin ophalen:
   - precies één fetch-handler, die vóór iedere respondWith/fetch uitstapt voor andere origins;
   - iedere fetch( in sw.js is fetch(e.request) (na die uitstap) of de shellinstallatie via new Request(vers.href),
     met vers afgeleid van new URL(u,self.location.href) en uitsluitend relatieve shellpaden ("./…");
   - geen importScripts, WebSocket, EventSource of absolute http(s)-URL; Open-Meteo alleen in de bewuste uitstapregel;
   - iedere serviceWorker.register( in de getrackte code registreert "/sw.js".
   Getoetst op de bron (altijd) en op public/sw.js (als die er is). Dit is een codecontract, geen netwerkblokkade:
   andere service workers dan sw.js (vandaag alleen de proef-service worker van deze test) vallen erbuiten. */
{
  function swContract(tekst){
    const f=[];
    const handlers=tekst.match(/addEventListener\(\s*["']fetch["']/g)||[];
    if(handlers.length!==1)f.push("verwacht precies één fetch-handler, gevonden: "+handlers.length);
    const start=tekst.search(/addEventListener\(\s*["']fetch["']/);
    const handler=start>=0?tekst.slice(start):"";
    const uitstap=handler.search(/if\s*\(\s*url\.origin\s*!==\s*location\.origin\s*\)\s*return\s*;/);
    const eersteGebruik=handler.search(/respondWith\(|fetch\(/);
    if(uitstap<0)f.push("fetch-handler stapt niet uit voor andere origins (url.origin !== location.origin)");
    else if(eersteGebruik>=0&&eersteGebruik<uitstap)f.push("fetch-handler gebruikt respondWith/fetch vóór de origin-uitstap");
    for(const m of tekst.matchAll(/fetch\(\s*([^)]{0,40})/g)){
      const arg=m[1];
      if(!/^e\.request\b/.test(arg)&&!/^new Request\(vers\.href\b/.test(arg))f.push("onverwachte fetch-aanroep in sw.js: fetch("+arg.trim());
    }
    if(/new Request\(vers\.href/.test(tekst)&&!/const\s+canoniek\s*=\s*new URL\(u,\s*self\.location\.href\)/.test(tekst))f.push("shellinstallatie leidt het doel niet af van self.location");
    const shell=(tekst.match(/const SHELL\s*=\s*\[([\s\S]*?)\]/)||[])[1];
    if(shell===undefined)f.push("SHELL-lijst niet gevonden");
    else for(const e of shell.match(/"[^"]*"/g)||[])if(!/^"\.\//.test(e))f.push("SHELL bevat een niet-relatief pad: "+e);
    if(/importScripts|\bWebSocket\b|\bEventSource\b/.test(tekst))f.push("sw.js gebruikt importScripts, WebSocket of EventSource");
    if(/["'`]https?:\/\//.test(tekst))f.push("sw.js bevat een absolute http(s)-URL");
    const om=tekst.split("\n").filter(r=>/open-meteo/i.test(r));
    if(om.some(r=>!/^\s*if\s*\(\s*\/open-meteo\\\.com\$/.test(r)))f.push("Open-Meteo komt in sw.js voor buiten de uitstapregel: "+om.join(" | ").trim().slice(0,160));
    return f;
  }
  const bron=fs.readFileSync(path.join(ROOT,"sw.js"),"utf8");
  assert.deepEqual(swContract(bron),[],"sw.js (bron): "+swContract(bron).join("; "));
  const pubSw=path.join(ROOT,"public","sw.js");
  if(fs.existsSync(pubSw)){const t=fs.readFileSync(pubSw,"utf8");assert.deepEqual(swContract(t),[],"public/sw.js: "+swContract(t).join("; "));}
  /* Zelftest: iedere afwijking wordt gevangen. */
  const mut=(naam,oud,nieuw,patroon)=>{assert(bron.includes(oud),"sw-mutatie "+naam+": uitgangstekst niet gevonden");const f=swContract(bron.replace(oud,nieuw));assert(f.some(x=>patroon.test(x)),"sw-mutatie "+naam+" niet gevangen: "+f.join("; "));};
  mut("origin-uitstap weg","  if (url.origin !== location.origin) return;\n","",/origin-uitstap|stapt niet uit/);
  mut("fetch naar Open-Meteo","  if (url.pathname.startsWith(\"/api/\")) return;","  fetch(\"https://api.open-meteo.com/v1/forecast\");\n  if (url.pathname.startsWith(\"/api/\")) return;",/onverwachte fetch|absolute|vóór de origin-uitstap|buiten de uitstapregel/);
  mut("importScripts","const CACHE","importScripts(\"/x.js\");\nconst CACHE",/importScripts/);
  mut("absoluut shellpad",'"./manifest.json"','"https://cdn.example.invalid/m.json"',/niet-relatief|absolute/);
  mut("tweede fetch-handler","const uitHuidigeCache","self.addEventListener(\"fetch\",()=>{});\nconst uitHuidigeCache",/precies één fetch-handler/);
  mut("fetch met vrij doel","fetch(e.request).catch(","fetch(u).catch(",/onverwachte fetch/);
  /* Iedere service-workerregistratie in de getrackte code is /sw.js (behalve de proef in deze test). */
  const getrackt=getrackteBestanden().filter(b=>/\.(m?js|cjs|html?)$/i.test(b)&&b!=="scripts/ci/geen-live-openmeteo.test.js");
  assert(getrackt.length>100,"te weinig bestanden voor de registratiecontrole: "+getrackt.length);
  const afwijkend=[];
  for(const b of getrackt){const t=fs.readFileSync(path.join(ROOT,b),"utf8");for(const m of t.matchAll(/serviceWorker\.register\(\s*([^,)]+)/g))if(!/^["']\/sw\.js["']$/.test(m[1].trim()))afwijkend.push(b+": "+m[1].trim());}
  assert.deepEqual(afwijkend,[],"service-workerregistratie anders dan /sw.js: "+afwijkend.join(", "));
  /* OA1: uitdrukkelijk serviceWorkers:"allow" alleen in een vaste lijst. In WebKit zet de bewaker zonder optie "block"
     en bij "allow" zijn weigerende contextproxy (H); deze lijst maakt iedere nieuwe "allow" een bewuste keuze.
     Waarde per bestand: de engines waarin het bestand "allow" gebruikt ("chromium" = het bestand noemt geen WebKit;
     "bewaker" = de bewaker zelf, die de optie alleen beschrijft en afdwingt). */
  const ALLOW={"scripts/ci/geen-live-openmeteo.cjs":"bewaker","seo-location-pages-browser.test.js":"chromium,webkit","scripts/ci/geen-live-openmeteo.test.js":"chromium,webkit",
    "browser-serviceworker-upgrade.test.js":"chromium","scripts/production-release-recovery-navigation.js":"chromium"};
  const ALLOW_RE=/serviceWorkers\s*:\s*["'`]allow["'`]/;
  const metAllow=getrackteBestanden().filter(b=>/\.(m?js|cjs)$/i.test(b)&&ALLOW_RE.test(fs.readFileSync(path.join(ROOT,b),"utf8")));
  const buitenLijst=metAllow.filter(b=>!ALLOW[b]);
  assert.deepEqual(buitenLijst,[],"serviceWorkers:\"allow\" buiten de toegestane lijst (OA1): "+buitenLijst.join(", "));
  assert(metAllow.includes("seo-location-pages-browser.test.js"),"SEO-plaatsbrowsertest gebruikt geen uitdrukkelijke serviceWorkers:\"allow\" meer (nodig voor de SW-scope-assertie)");
  for(const b of metAllow)if(ALLOW[b]==="chromium")assert(!/\bwebkit\b/i.test(fs.readFileSync(path.join(ROOT,b),"utf8")),b+": staat als alleen-Chromium op de allow-lijst maar noemt WebKit");
}

fs.rmSync(map,{recursive:true,force:true});
console.log("Bewaker geen live Open-Meteo (fase B): herkenning, Node-kanalen (inclusief dns.resolve… en kindprocessen), onafhankelijke isolatie bij een defecte bewaker, strenge modus, alle faalwijzen van de controle, canarie (ook met defecte of ontbrekende bewaker), Playwright (inclusief preventieve WebSocket-blokkade en service workers, ook WebKit via block/bewakerproxy), het workflowcontract met mutaties en de WebSocket-poort geslaagd; alleen sentinelhosts, geen netwerk.");

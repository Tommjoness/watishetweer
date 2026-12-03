"use strict";

/* TIJDELIJK — meting voor open acceptatiepunt OA1 (HTTP vanuit een service worker in WebKit). Alleen voor de
   proefbranch; wordt niet gemerged. Draait onder de bewaker (NODE_OPTIONS) zoals in CI. Doelen zijn uitsluitend
   loopback en *.open-meteo.invalid; iedere browser loopt achter een opnameproxy die alles buiten loopback weigert
   (geen verbinding naar buiten). Uitkomst: alleen meten en rapporteren (exit 0), geen oordeel.

   M1  pagina onder controle van de echte sw.js van de site: ziet de bewaker (route/vangnet) een paginaverzoek
       naar Open-Meteo dat de service worker via zijn vroege uitstap doorlaat? Werkt een fixture-route?
   M2  serviceWorkers:"block": wat doet register() van de site, en blijft het vangnet werken?
   M3  proxy per context (browser zonder launch-proxy): gaat fetch() vanuit een service worker in WebKit via de
       contextproxy? Blijft loopback bereikbaar (bypass)? En met een launch-proxy én een contextproxy: welke wint? */

const http=require("http"),fs=require("fs"),path=require("path");
const pw=require("playwright");
const ROOT=path.join(__dirname,"..","..");
const {start}=require(path.join(ROOT,"scripts","ci","opname-proxy.cjs"));
const SW_ECHT=fs.readFileSync(path.join(ROOT,"sw.js"),"utf8");
const LOG=process.env.GEEN_LIVE_OPENMETEO_LOG||"";
const TIJD=8000;

function regels(){try{return fs.readFileSync(LOG,"utf8").split("\n").filter(Boolean).map(r=>JSON.parse(r));}catch(e){return [];}}
function server(){
  return new Promise(r=>{
    const s=http.createServer((q,a)=>{
      const u=q.url.split("?")[0];
      if(u==="/sw.js"){a.setHeader("content-type","text/javascript");return a.end(SW_ECHT);}
      if(u==="/sw-proef.js"){a.setHeader("content-type","text/javascript");return a.end('self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("message",e=>{fetch(e.data).then(r=>r.text()).then(t=>e.source.postMessage("bereikt:"+t.slice(0,20)),()=>e.source.postMessage("fout"));});');}
      if(u==="/lokaal"||u==="/gerouteerd"){a.setHeader("access-control-allow-origin","*");return a.end("server");}
      if(u==="/"||u.endsWith(".html")){a.setHeader("content-type","text/html");return a.end("<!doctype html><title>oa1</title><p>oa1");}
      a.setHeader("content-type","application/octet-stream");a.end("x");
    });
    s.listen(0,"127.0.0.1",()=>r({s,root:"http://127.0.0.1:"+s.address().port}));
  });
}
const metTijd=(p,ms=TIJD)=>Promise.race([p,new Promise(r=>setTimeout(()=>r("tijdslimiet"),ms))]);
const veilig=async f=>{try{return await metTijd(f());}catch(e){return "fout: "+String(e&&e.message||e).split("\n")[0].slice(0,120);}};
const haal=(p,url)=>veilig(()=>p.evaluate(async u=>{try{const r=await fetch(u);return "bereikt:"+(await r.text()).slice(0,20);}catch(e){return "fout";}},url));
async function echteSw(p,root){
  /* Registreer de echte sw.js, wacht op activering en laad opnieuw zodat de pagina gecontroleerd wordt. */
  const reg=await veilig(()=>p.evaluate(async()=>{try{await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready;return "geregistreerd";}catch(e){return "register-fout: "+e.message;}}));
  await veilig(()=>p.goto(root+"/",{waitUntil:"load"}));
  const ctrl=await veilig(()=>p.evaluate(()=>!!navigator.serviceWorker.controller));
  return {reg,gecontroleerd:ctrl};
}
const swProef=(p,url)=>veilig(()=>p.evaluate(async u=>{
  const reg=await navigator.serviceWorker.register("/sw-proef.js");await navigator.serviceWorker.ready;
  return await new Promise(r=>{navigator.serviceWorker.addEventListener("message",e=>r(e.data),{once:true});(reg.active||reg.waiting||reg.installing).postMessage(u);setTimeout(()=>r("tijdslimiet"),6000);});
},url),10000);

async function meet(engine,chromiumPad){
  const A=await start(),B=await start();
  const sv1=await server(),sv2=await server();
  const basis={headless:true};
  if(engine==="chromium"&&chromiumPad)basis.executablePath=chromiumPad;
  const u={engine};
  /* b0: met launch-proxy A (zoals de bewakertest). */
  const b0=await pw[engine].launch(Object.assign({},basis,{proxy:{server:A.url,bypass:"127.0.0.1,localhost"}}));
  {
    const c=await b0.newContext();const p=await c.newPage();await p.goto(sv1.root+"/");
    u.M1_echteSw=await echteSw(p,sv1.root);
    u.M1_paginaNaarOM=await haal(p,"https://m1.open-meteo.invalid/x");
    await c.route("https://m1f.open-meteo.invalid/**",r=>r.fulfill({body:"fixture",headers:{"access-control-allow-origin":"*"}}));
    u.M1_fixtureOnderSw=await haal(p,"https://m1f.open-meteo.invalid/x");
    await p.route(sv1.root+"/gerouteerd",r=>r.fulfill({body:"route",headers:{"access-control-allow-origin":"*"}}));
    u.M1_eigenOriginRouteOnderSw=await haal(p,sv1.root+"/gerouteerd");
    const p2=await c.newPage();await p2.goto(sv2.root+"/");
    u.A_swFetch=await swProef(p2,"https://sw-a.open-meteo.invalid/x");
    await c.close();
  }
  {
    const c=await b0.newContext({serviceWorkers:"block"});const p=await c.newPage();await p.goto(sv1.root+"/");
    u.M2_registerSite=await veilig(()=>p.evaluate(async()=>{try{const r=await navigator.serviceWorker.register("/sw.js");return "opgelost: "+typeof r;}catch(e){return "verworpen: "+e.name+" "+e.message;}}));
    u.M2_controller=await veilig(()=>p.evaluate(()=>!!navigator.serviceWorker.controller));
    u.M2_paginaNaarOM=await haal(p,"https://m2.open-meteo.invalid/x");
    await c.close();
  }
  /* b0 + contextproxy B: welke proxy krijgt het service-workerverkeer? */
  {
    const c=await veilig(()=>b0.newContext({proxy:{server:B.url,bypass:"127.0.0.1,localhost"}}));
    if(typeof c==="string")u.M3x=c;
    else{const p=await c.newPage();await p.goto(sv2.root+"/");u.M3x_swFetch=await swProef(p,"https://sw-x.open-meteo.invalid/x");await c.close();}
  }
  await b0.close();
  /* b1: zonder launch-proxy; alleen een contextproxy B. */
  const b1=await pw[engine].launch(basis);
  {
    const c=await veilig(()=>b1.newContext({proxy:{server:B.url,bypass:"127.0.0.1,localhost"}}));
    if(typeof c==="string")u.M3=c;
    else{
      const p=await c.newPage();
      u.M3_loopbackPagina=await veilig(async()=>{await p.goto(sv2.root+"/");return "geladen";});
      u.M3_loopbackFetch=await haal(p,sv2.root+"/lokaal");
      u.M3_swFetch=await swProef(p,"https://sw-b.open-meteo.invalid/x");
      const p3=await c.newPage();await p3.goto(sv1.root+"/");
      u.M3_echteSw=await echteSw(p3,sv1.root);
      u.M3_paginaNaarOMOnderSw=await haal(p3,"https://m3.open-meteo.invalid/x");
      u.M3_eigenOriginOnderSw=await haal(p3,sv1.root+"/lokaal");
      await c.close();
    }
  }
  await b1.close();
  sv1.s.close();sv2.s.close();await A.sluit();await B.sluit();
  const log=regels().filter(x=>x.kanaal!=="actief"&&x.doel);
  const host=h=>({bewaker:log.filter(x=>String(x.doel).includes(h)).map(x=>x.kanaal),proxyA:A.opnames.filter(x=>x.host===h).map(x=>x.methode),proxyB:B.opnames.filter(x=>x.host===h).map(x=>x.methode)});
  u.waarneming={};
  for(const h of ["m1.open-meteo.invalid","m1f.open-meteo.invalid","m2.open-meteo.invalid","m3.open-meteo.invalid","sw-a.open-meteo.invalid","sw-b.open-meteo.invalid","sw-x.open-meteo.invalid"])u.waarneming[h]=host(h);
  u.proxyAOverig=A.opnames.filter(x=>!/^(m1|m1f|m2|m3|sw-a|sw-b|sw-x)\.open-meteo\.invalid$/.test(x.host));
  u.proxyBOverig=B.opnames.filter(x=>!/^(m1|m1f|m2|m3|sw-a|sw-b|sw-x)\.open-meteo\.invalid$/.test(x.host));
  return u;
}

(async()=>{
  const engines=(process.argv[2]||"chromium,webkit").split(",");
  let chromiumPad=null;
  try{chromiumPad=require(path.join(ROOT,"scripts","vind-browser.js")).vindBrowser();}catch(e){}
  if(process.env.PLAYWRIGHT_BROWSERS_PATH==="/ms-playwright")chromiumPad=null;
  for(const e of engines){
    let u;
    try{u=await meet(e,chromiumPad);}catch(x){u={engine:e,fout:String(x&&x.stack||x).slice(0,600)};}
    console.log("OA1-METING "+JSON.stringify(u,null,1));
  }
})();

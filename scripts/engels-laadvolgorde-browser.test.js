"use strict";
/* De Engelse vertaallaag en de app laden los van elkaar. Welke het eerst klaar is, mag niets uitmaken: app-code
   die op zichtbare Nederlandse tekst zoekt, vindt niets meer zodra de vertaling eerst was. Daardoor ontbrak de
   uitleg van de pollenschaal en bleef de bronregel ongefilterd en buiten beeld staan. Deze test dwingt beide
   volgordes af en eist dezelfde Engelse pagina. Aangehaakt in browser-staff-audit-20260826.test.js.
   ENGELS_METEN=1 verzamelt alle afwijkingen in plaats van te stoppen; ENGELS_BEELD=map bewaart schermbeelden. */
const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium,webkit}=require("playwright");
const {bouw}=require("../data.js");
const vertaler=require("../taal/vertaalkern.js").maakVertaler(require("../taal/en.js"));
const PUB=path.join(__dirname,"..","public"),NU=Date.parse("2026-08-12T10:20:05Z"),METEN=process.env.ENGELS_METEN==="1",BEELD=process.env.ENGELS_BEELD||"";
const POLLEN_NL="Pollenwaarden zijn een verwachting van CAMS; de werkelijke blootstelling kan lokaal verschillen. Het niveau (weinig tot zeer veel) volgt de pollenschaal van het National Allergy Bureau (AAAAI).";
/* Alle partijen die ooit gegevens kunnen leveren: per weergave verborgen als ze niet gebruikt zijn, nooit weg. */
const HOSTS=["open-meteo.com","www.visualcrossing.com","www.weatherapi.com","atmosphere.copernicus.eu","meteoalarm.org","www.weather.gov","www.bigdatacloud.com","www.openstreetmap.org"];
const PLAATS={Rotterdam:{lat:51.9244,lon:4.4777,tz:"Europe/Amsterdam",off:7200,nu:"2026-08-12T12:15",land:"NL"},Utrecht:{lat:52.0907,lon:5.1214,tz:"Europe/Amsterdam",off:7200,nu:"2026-08-12T12:15",land:"NL"},
  "New York":{lat:40.7128,lon:-74.006,tz:"America/New_York",off:-14400,nu:"2026-08-12T06:15",land:"US"}};
const bij=lat=>Object.values(PLAATS).find(p=>Math.abs(p.lat-lat)<.02)||PLAATS.Rotterdam;
function weer(p){
  /* data.js rekent vanaf 22 juli; drie weken later is het nieuwe maan en gaat de maan 's nachts onder én op. */
  const d=JSON.parse(JSON.stringify(bouw({tempNu:20,temp:()=>20,wcNu:2,ccNu:35,wc:()=>2,cc:()=>35,pp:()=>3,pr:()=>0,som:0,ws:14,wsNu:14})).replace(/2026-07-(\d\d)/g,(_,n)=>new Date(Date.UTC(2026,6,Number(n)+21)).toISOString().slice(0,10)));
  /* Langere nacht, zodat maanondergang en maanopkomst er allebei in vallen; zonsondergang precies 6 uur na NU. */
  d.daily.sunrise=d.daily.time.map(t=>t+"T07:30");d.daily.sunset=d.daily.time.map(t=>t+"T18:20");
  Object.assign(d,{latitude:p.lat,longitude:p.lon,timezone:p.tz,utc_offset_seconds:p.off});
  Object.assign(d.current,{time:p.nu,is_day:1,precipitation:0,rain:0,visibility:20000});d.daily.sunshine_duration=d.daily.time.map(()=>20000);delete d.minutely_15;return d;
}
function lucht(p){const time=Array.from({length:48},(_,i)=>new Date(Date.parse("2026-08-12T00:00Z")+i*36e5).toISOString().slice(0,16)),v=x=>time.map(()=>x);
  return {latitude:p.lat,longitude:p.lon,timezone:p.tz,utc_offset_seconds:p.off,current:{time:p.nu,european_aqi:24,us_aqi:40},hourly:{time,european_aqi:v(24),us_aqi:v(40),alder_pollen:v(0),birch_pollen:v(0),grass_pollen:v(35),mugwort_pollen:v(0),ragweed_pollen:v(0),olive_pollen:v(0)}};}
function radar(){const ref=NU-NU%3e5,iso=t=>new Date(t).toISOString();return {beschikbaar:true,provider:"knmi",bron:"KNMI",opgehaaldOp:iso(NU),actueel:{waarde:0,tijd:iso(ref)},nowcast:{referenceTime:iso(ref),punten:Array.from({length:25},(_,i)=>({tijd:iso(ref+i*3e5),waarde:0}))}};}
const MIME={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json",".woff2":"font/woff2",".png":"image/png",".svg":"image/svg+xml",".css":"text/css"};
/* Volgorde afdwingen: de ene bundel wordt pas geleverd als de andere is uitgevoerd (zie /__klaar). */
const wachters=new Map();
const wachtOp=k=>{if(!wachters.has(k)){let los;const p=new Promise(r=>{los=r;});wachters.set(k,{p,los});}return wachters.get(k);};
const server=http.createServer(async(q,r)=>{const u=new URL(q.url,"http://x"),sleutel=(/(?:^|; )proef=([^;]+)/.exec(q.headers.cookie||"")||[])[1]||"";
  if(u.pathname==="/__klaar"){wachtOp(sleutel+u.search).los();r.writeHead(204);return r.end();}
  let p=decodeURIComponent(u.pathname);if(p.endsWith("/"))p+="index.html";const f=path.join(PUB,p);
  if(!f.startsWith(PUB+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end();}
  const deel=/^\/taal-en-[^/]+\.js$/.test(p)?"taal":/^\/app-[^/]+\.js$/.test(p)?"app":"";let inhoud=fs.readFileSync(f);
  if(deel&&sleutel){const eerst=sleutel.split("-")[0];if(eerst!==deel)await Promise.race([wachtOp(sleutel+"?"+eerst).p,new Promise(k=>setTimeout(k,8000))]);
    inhoud=inhoud.toString()+`\n;(window.__volgorde=window.__volgorde||[]).push("${deel}");fetch("/__klaar?${deel}");`;}
  r.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});r.end(inhoud);});
const KLOK=nu=>{const D=Date,s=D.now();class F extends D{constructor(...a){super(...(a.length?a:[nu+D.now()-s]));}static now(){return nu+D.now()-s;}}window.Date=F;};
let teller=0;
async function open(browser,o){
  const root="http://127.0.0.1:"+server.address().port,context=await browser.newContext({viewport:{width:o.w,height:o.w<760?844:900},locale:o.taal==="nl"?"nl-NL":"en-GB",timezoneId:"Europe/Amsterdam",colorScheme:o.donker?"dark":"light",serviceWorkers:"block",hasTouch:o.w<760});
  const st={reserve:false,...o},vraag=[],fouten=[];
  const kies=async()=>{if(o.eerst){const naam=o.eerst+"-"+(++teller);await context.addCookies([{name:"proef",value:naam,url:root}]);}};await kies();
  const page=await context.newPage();page.on("pageerror",e=>fouten.push(String(e)));await page.addInitScript(KLOK,NU);
  const json=(r,b,s=200)=>r.fulfill({status:s,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify(b)}).catch(()=>{});
  await page.route(u=>u.origin!==root||u.pathname.startsWith("/api/"),async r=>{const u=new URL(r.request().url()),p=bij(Number(u.searchParams.get("latitude")||u.searchParams.get("lat")));
    if(u.hostname==="api.open-meteo.com"){vraag.push("weer");return st.reserve?json(r,{error:true},503):json(r,weer(p));}
    if(u.pathname==="/api/forecast"){vraag.push("reserve");return json(r,{...weer(p),provider:"visualcrossing"});}
    if(u.hostname==="air-quality-api.open-meteo.com"){vraag.push("lucht");return json(r,lucht(p));}
    if(u.pathname==="/api/neerslag"){vraag.push("radar");return json(r,p.land==="NL"?radar():{beschikbaar:false,provider:"knmi"});}
    if(u.pathname==="/api/waarschuwingen"){vraag.push("waarschuwing");return json(r,{bron:p.land==="US"?"National Weather Service":"MeteoAlarm",dekking:true,land:p.land,lijst:[]});}
    if(u.pathname==="/api/plaatsnaam")st.osm=true;
    return json(r,{},503);});
  await page.goto(root+"/weer/rotterdam/?taal="+o.taal,{waitUntil:"domcontentloaded"});
  return {context,page,st,vraag,fouten,kies};
}
async function klaar(page,naam,o){
  await page.waitForFunction(n=>{try{const b=document.getElementById("brief");return S.label===n&&!!S.d&&!!S.air&&document.querySelectorAll("#days .row.day").length>5&&!b.hasAttribute("data-knmi-briefing-pending")&&!b.hasAttribute("data-q1-briefing-pending");}catch(_){return false;}},naam,{timeout:20000});
  if(o.taal==="en")await page.waitForFunction(()=>document.documentElement.hasAttribute("data-taal-klaar"),null,{timeout:20000});
  /* werkBronnenBij draait nog op 450 en 1400 ms. */
  await page.waitForTimeout(1700);
}
const lees=page=>page.evaluate(hosts=>{
  const net=x=>String(x||"").replace(/\s+/g," ").trim(),ziet=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden",regels=[];
  const app=document.getElementById("app"),w=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT);
  for(let e=w.currentNode;e;e=w.nextNode()){if(/^(SCRIPT|STYLE)$/.test(e.tagName))continue;const pad=(e.id?"#"+e.id:e.tagName.toLowerCase()+(e.classList[0]?"."+e.classList[0]:""));
    /* Verborgen laadstatus: de app maakt die alleen aan als het laden even duurde. Een zichtbare telt volledig mee. */
    const laad=e.closest("#state,#locatie-laadstatus");if(laad&&!ziet(laad))continue;
    for(const a of ["aria-label","title","placeholder","alt","hidden","role","lang"])if(e.hasAttribute(a))regels.push(pad+" @"+a+"="+net(e.getAttribute(a)));
    /* Zonurentegel: welke van twee juiste zinnen er staat, hangt ook in het Nederlands af van de laatste renderlaag. */
    if(e.matches(".stat.zon .ssub"))continue;
    let t="";for(const n of e.childNodes)if(n.nodeType===3)t+=n.data;if(net(t))regels.push(pad+" | "+net(t));}
  const footer=document.querySelector("#app footer"),links=[...footer.querySelectorAll("a[href]")].filter(a=>hosts.includes(a.hostname)||/knmi\.nl$/.test(a.hostname)),breed=document.documentElement.clientWidth;
  const rij=a=>{const b=a.getBoundingClientRect();return {naam:net(a.textContent),host:a.hostname,l:b.left,r:b.right,h:b.height};};
  return {volgorde:window.__volgorde||[],lang:document.documentElement.lang,regels:regels.filter(x=>!/zondag|#place|\bago\b|geleden/.test(x)),
    pollen:net(document.getElementById("pollenhint").textContent),zicht:net(document.getElementById("vissub").textContent),niveau:[...app.querySelectorAll("[data-pollen-niveau]")].map(e=>e.getAttribute("data-pollen-niveau")),
    label:net((footer.querySelector(".bronlabel")||{}).textContent),bronnen:links.filter(ziet).map(rij),hosts:[...new Set(links.map(a=>a.hostname))],
    maan:[...document.querySelectorAll("#nights .nachtmaanregel")].map(e=>net(e.textContent)),laad:["state","locatie-laadstatus"].map(id=>document.getElementById(id)).filter(Boolean).map(e=>({id:e.id,zichtbaar:ziet(e),rol:e.getAttribute("role"),live:e.getAttribute("aria-live")})),
    zon:(document.getElementById("gust")||{getAttribute(){return "";}}).getAttribute("aria-label")||"",
    breed,overloop:document.documentElement.scrollWidth-breed};
},HOSTS);
const fout=[];
const eis=(ok,tekst)=>{if(ok)return;if(METEN)fout.push(tekst);else assert(ok,tekst);};
/* Wat iedere Engelse weergave moet laten zien, los van de volgorde. */
function toets(m,L,namen,taal){
  const T=x=>taal==="en"?vertaler.vertaal(x):x;
  eis(m.laad.some(x=>x.id==="state"),`${L}: laadstatus #state ontbreekt`);
  for(const x of m.laad){eis(!x.zichtbaar,`${L}: laadstatus #${x.id} blijft staan`);eis(x.rol==="status"&&x.live==="polite",`${L}: laadstatus #${x.id} wordt niet voorgelezen (${x.rol}, ${x.live})`);}
  eis(m.pollen===T(POLLEN_NL),`${L}: uitleg van de pollenschaal onvolledig: "${m.pollen}"`);
  eis(m.zicht===T("Goed zicht."),`${L}: zichttekst "${m.zicht}"`);
  /* CAMS levert pollen alleen voor Europa; buiten Europa hoort er geen niveau te staan. */
  eis((m.niveau.length>0)===namen.includes("MeteoAlarm"),`${L}: pollenniveau ${JSON.stringify(m.niveau)}`);
  eis(m.label===T("Bronnen voor deze weergave"),`${L}: kop van de bronnen "${m.label}"`);
  eis(JSON.stringify(m.bronnen.map(b=>b.naam))===JSON.stringify(namen),`${L}: zichtbare bronnen ${JSON.stringify(m.bronnen.map(b=>b.naam))}, verwacht ${JSON.stringify(namen)}`);
  eis(HOSTS.every(h=>m.hosts.includes(h)),`${L}: bronvermelding verdwenen: ${HOSTS.filter(h=>!m.hosts.includes(h))}`);
  for(const b of m.bronnen)eis(b.l>=0&&b.r<=m.breed+.5&&b.h>=24,`${L}: bron "${b.naam}" valt buiten beeld of is te klein (${Math.round(b.l)}-${Math.round(b.r)} van ${m.breed}, ${Math.round(b.h)} hoog)`);
  eis(m.overloop<=1,`${L}: horizontale overloop ${m.overloop}`);
  if(taal==="en"){
    eis(!m.maan.some(x=>/\bmaan\b|\bonder\b/i.test(x)),`${L}: Nederlandse maanregel ${JSON.stringify(m.maan.find(x=>/\bmaan\b|\bonder\b/i.test(x)))}`);
    eis(!/^Zons/.test(m.zon),`${L}: Nederlands label "${m.zon}"`);
  }else eis(m.maan.some(x=>/maan onder \d\d:\d\d · maan op \d\d:\d\d/.test(x)),`${L}: proefdata mist een nacht met maanondergang en maanopkomst ${JSON.stringify(m.maan)}`);
  if(taal==="nl"&&/licht|donker/.test(L))eis(/^Zonsondergang over 6 uur, vandaag om 18:20\.$/.test(m.zon),`${L}: proefdata mist een label op hele uren "${m.zon}"`);
}
const NLBRON=["Open-Meteo","CAMS","MeteoAlarm","KNMI"];
async function controleer(type,motor){
  const browser=await type.launch({headless:true});
  const gelijk=(a,b,L)=>{const t=x=>{const m=new Map();x.forEach(k=>m.set(k,(m.get(k)||0)+1));return m;},A=t(a),B=t(b),weg=[...A].filter(([k,n])=>B.get(k)!==n).map(([k])=>"- "+k),erbij=[...B].filter(([k,n])=>A.get(k)!==n).map(([k])=>"+ "+k);
    eis(!weg.length&&!erbij.length,`${L}: pagina hangt af van de laadvolgorde (${weg.length+erbij.length} regels), o.a. ${[...weg,...erbij].slice(0,4).join(" ; ")}`);};
  const beeld=async(page,naam)=>{if(!BEELD)return;await page.evaluate(()=>{const h=document.getElementById("pollenhint");window.scrollTo(0,h.getBoundingClientRect().top+scrollY-90);});await page.waitForTimeout(250);await page.screenshot({path:path.join(BEELD,naam+".png")});};
  try{
    for(const w of [320,390,1440])for(const donker of [false,true]){
      const uit={};
      for(const [taal,eerst] of [["nl",""],["en","app"],["en","taal"]]){
        const o={w,donker,taal,eerst},L=`${motor} ${w}px ${donker?"donker":"licht"} ${taal.toUpperCase()}${eerst?" "+eerst+" eerst":""}`,{context,page,fouten,vraag}=await open(browser,o);
        await klaar(page,"Rotterdam",o);const m=uit[taal+eerst]=await lees(page);
        if(eerst)assert.deepEqual(m.volgorde,eerst==="app"?["app","taal"]:["taal","app"],L+": laadvolgorde niet afgedwongen");
        toets(m,L,NLBRON,taal);
        for(const v of ["weer","lucht","radar","waarschuwing"])eis(vraag.filter(x=>x===v).length===1,`${L}: ${vraag.filter(x=>x===v).length} aanvragen voor ${v}`);
        await beeld(page,`${motor}-${w}-${donker?"donker":"licht"}-${taal}${eerst?"-"+eerst+"-eerst":""}`);
        assert.deepEqual(fouten,[],L);await context.close();
      }
      gelijk(uit.enapp.regels,uit.entaal.regels,`${motor} ${w}px ${donker?"donker":"licht"} EN`);
      eis(uit.nl.regels.length===uit.entaal.regels.length,`${motor} ${w}px: Engels heeft ${uit.entaal.regels.length} tekstregels, Nederlands ${uit.nl.regels.length}`);
    }
    /* Plaatswissel, terug uit de plaatscache, reservebron en taalwissel, telkens in beide volgordes. */
    const stappen={app:{},taal:{}};
    for(const eerst of ["app","taal"]){
      const o={w:390,taal:"en",eerst},L=`${motor} ${eerst} eerst`,{context,page,st,fouten,kies}=await open(browser,o);await klaar(page,"Rotterdam",o);
      const naar=async(n)=>{const p=PLAATS[n];await page.evaluate(x=>{load(x[0],x[1],x[2],false,true,x[3]);},[p.lat,p.lon,n,p.land]);await page.waitForTimeout(700);await klaar(page,n,o);};
      const stap=async(naam,namen)=>{const m=await lees(page);stappen[eerst][naam]=m;toets(m,`${L}, ${naam}`,namen,"en");};
      await naar("Utrecht");await stap("andere plaats",NLBRON);
      await naar("Rotterdam");await stap("terug uit cache",NLBRON);
      await naar("New York");await stap("New York",["Open-Meteo","CAMS","National Weather Service"]);
      st.reserve=true;await naar("Utrecht");await page.evaluate(()=>{load(S.lat,S.lon,S.label,false,true,"NL");});await page.waitForFunction(()=>S.d&&S.d.provider==="visualcrossing",null,{timeout:20000});await klaar(page,"Utrecht",o);
      {const m=await lees(page);eis(m.bronnen.some(b=>b.host==="www.visualcrossing.com")&&m.bronnen.every(b=>b.r<=m.breed+.5),`${L}, reservebron: verplichte vermelding van Visual Crossing niet volledig in beeld ${JSON.stringify(m.bronnen.map(b=>b.naam))}`);}
      st.reserve=false;await naar("Rotterdam");
      for(const taal of ["nl","en"]){await kies();st.osm=false;await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded"}),page.locator(`[data-taal-keuze="${taal}"]`).click()]);await klaar(page,"Rotterdam",{taal});
        const m=await lees(page);if(taal==="en")stappen[eerst]["taal naar en"]=m;
        /* Vraagt de app de plaatsnaam op, dan hoort OpenStreetMap erbij. */
        const osm=vertaler.vertaal("© OpenStreetMap-bijdragers");
        toets(m,`${L}, taal naar ${taal}`,st.osm?["Open-Meteo","CAMS","MeteoAlarm",taal==="en"?osm:"© OpenStreetMap-bijdragers","KNMI"]:NLBRON,taal);}
      assert.deepEqual(fouten,[],L);await context.close();
    }
    for(const naam of Object.keys(stappen.app))gelijk(stappen.app[naam].regels,stappen.taal[naam].regels,`${motor} ${naam}`);
  }finally{await browser.close();}
  if(METEN){console.log(`${motor}: ${fout.length} afwijkingen`);fout.splice(0).forEach(x=>console.log("  "+x));}
}
(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));const kies=process.env.ENGELS_BROWSER;
  try{if(kies!=="webkit")await controleer(chromium,"Chromium");if(kies!=="chromium")await controleer(webkit,"WebKit");
    if(!METEN)console.log("Engelse weergave: gelijk in beide laadvolgordes op 320, 390 en 1440 px, licht en donker, na plaats- en taalwissel, uit de cache en met de reservebron; alle bronnen vermeld en in beeld.");
  }finally{server.close();server.closeAllConnections&&server.closeAllConnections();}
})().catch(e=>{console.error(e);process.exit(1);});

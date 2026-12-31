"use strict";

/* Uurselectie op het finale artifact met de echte runtime (Fase 1, PR 1).
   Eén selectie voor grafiek, detailkaart (strook), slider en uurtabel, gesleuteld op het UTC-instant van het uur.

   Het antwoord is API-vormig zoals Open-Meteo het levert (gemeten 31 oktober 2026): één vaste UTC-offset per antwoord, de
   dag begint om 00:00 in die offset, 24 uur historie en 7 dagen, 24 uren per as-dag. De temperatuur van een uur is gelijk
   aan het UTC-uur van zijn moment (0 tot 23), zodat de kaart bewijst bij welk echt moment een selectie hoort.

   Bewaakt:
   A. Standaard: het eerstvolgende uur is geselecteerd (kaart 140 px, geen layoutverschuiving), de eerste tabelrij heeft
      aria-current="time" en is ook de selectie, niets wordt aangekondigd bij laden.
   B. Handmatig: een tik blijft staan (ook na de 4 seconden en na een minuutherteken), het eerstvolgende uur blijft apart herkenbaar
      (data-current/aria-current) en verliest zijn selectiemarkering; één rij is gemarkeerd, nooit een andere.
   C. Tabel: een klik op de rij of de knop (muis, toetsenbord) kiest het uur; de focus blijft op de knop; alleen na een handeling
      wordt "Geselecteerd: …" aangekondigd.
   D. Een gekozen uur buiten de zichtbare rijen: verwijzing zonder layoutverschuiving (mobiel markering op "Alle uren bekijken", desktop op "Alle uurdetails"; tekst voor schermlezers),
      geen automatisch uitklappen en geen scrollen.
   E. Hover is een voorvertoning en wijzigt de selectie niet; Escape sluit alleen de tijdelijke doos.
   F. Dag uit de zevendaagse lijst: vandaag begint bij het eerstvolgende toekomstige uur, een andere dag bij het eerste uur van
      het getoonde dagvenster; geen toekomstig uur meer: compacte melding.
   G. Wintertijd (25 oktober 2026): "02:00 (zomertijd)" en "02:00 (wintertijd)" zijn eenduidig, ook voor de schermlezer, en de
      selectie blijft op hetzelfde instant als een verversing de provider-offset wijzigt.
   H. Engels: aanduidingen, knoppen, meldingen en lege toestand.
   K. Uitklappen met een gekozen uur achter "Alle uren bekijken": dat uur staat vrij in beeld, niet onder de vaste tabelkop of
      plaatsbalk; bij Enter en spatie is ook de focus daar zichtbaar, een tik verplaatst de focus niet.
      Met --webkit draait alleen K, in WebKit (aangeroepen door browser-staff-audit-20260826.test.js).

   Draait na: npm run build:cloudflare */

const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium,webkit}=require("playwright");

const OUT=process.env.WIW_PUBLIC||path.join(__dirname,"..","public");
if(!fs.existsSync(path.join(OUT,"index.html")))throw new Error("public/index.html ontbreekt; draai eerst de build.");
const UUR=3600000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const iso=(ms,off)=>new Date(ms+off*1000).toISOString().slice(0,16);

/* Open-Meteo-vormig antwoord op één vaste offset. */
function antwoord(nuMs,offsetS,opties){
  const o=opties||{};
  const lokaalNu=iso(nuMs,offsetS),vandaag=lokaalNu.slice(0,10);
  const dag0=Date.parse(vandaag+"T00:00:00Z")-offsetS*1000,start=dag0-24*UUR,uren=8*24;
  const h={time:[],temperature_2m:[],apparent_temperature:[],relative_humidity_2m:[],dew_point_2m:[],precipitation_probability:[],precipitation:[],rain:[],showers:[],snowfall:[],weather_code:[],cloud_cover:[],wind_speed_10m:[],wind_direction_10m:[],wind_gusts_10m:[],visibility:[],uv_index:[],pressure_msl:[],is_day:[]};
  for(let i=0;i<uren;i++){
    const ms=start+i*UUR,u=new Date(ms).getUTCHours(),leeg=false;
    h.time.push(iso(ms,offsetS));
    h.temperature_2m.push(leeg?null:u);h.apparent_temperature.push(leeg?null:u-1);h.relative_humidity_2m.push(80);h.dew_point_2m.push(u-4);
    h.precipitation_probability.push(20);h.precipitation.push(0);h.rain.push(0);h.showers.push(0);h.snowfall.push(0);h.weather_code.push(2);h.cloud_cover.push(30);
    h.wind_speed_10m.push(12);h.wind_direction_10m.push(240);h.wind_gusts_10m.push(25);h.visibility.push(20000);h.uv_index.push(u>=8&&u<=14?1:0);h.pressure_msl.push(1015);h.is_day.push(u>=6&&u<16?1:0);
  }
  const dagen=Array.from({length:7},(_,k)=>new Date(Date.parse(vandaag+"T00:00:00Z")+k*86400000).toISOString().slice(0,10));
  const uurIndex=h.time.indexOf(iso(Math.floor(nuMs/UUR)*UUR,offsetS)),kwartier=Math.floor(nuMs/900000)*900000;
  return {latitude:52.37,longitude:4.9,timezone:"Europe/Amsterdam",timezone_abbreviation:offsetS===7200?"GMT+2":"GMT+1",utc_offset_seconds:offsetS,
    current:{time:iso(kwartier,offsetS),temperature_2m:h.temperature_2m[uurIndex]==null?10:h.temperature_2m[uurIndex],apparent_temperature:9,relative_humidity_2m:80,is_day:h.is_day[uurIndex],precipitation:0,rain:0,showers:0,snowfall:0,weather_code:2,cloud_cover:30,pressure_msl:1015,wind_speed_10m:12,wind_direction_10m:240,wind_gusts_10m:25,visibility:20000},
    minutely_15:{time:Array.from({length:20},(_,k)=>iso(kwartier+(k-4)*900000,offsetS)),precipitation:Array(20).fill(0),rain:Array(20).fill(0),showers:Array(20).fill(0),snowfall:Array(20).fill(0),weather_code:Array(20).fill(2)},
    hourly:h,
    daily:{time:dagen,weather_code:dagen.map(()=>2),temperature_2m_max:dagen.map(()=>14),temperature_2m_min:dagen.map(()=>6),sunrise:dagen.map(d=>iso(Date.parse(d+"T05:30:00Z"),offsetS)),sunset:dagen.map(d=>iso(Date.parse(d+"T16:30:00Z"),offsetS)),
      precipitation_probability_max:dagen.map(()=>20),precipitation_sum:dagen.map(()=>0),uv_index_max:dagen.map(()=>1),wind_speed_10m_max:dagen.map(()=>20),wind_gusts_10m_max:dagen.map(()=>30),wind_direction_10m_dominant:dagen.map(()=>240),sunshine_duration:dagen.map(()=>18000)}};
}

const types={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml",".json":"application/json",".png":"image/png",".webp":"image/webp"};
const server=http.createServer((req,res)=>{
  let p=decodeURIComponent(new URL(req.url,"http://localhost").pathname);if(p.endsWith("/"))p+="index.html";
  let f=path.join(OUT,p);if(!fs.existsSync(f)&&fs.existsSync(f+".html"))f+=".html";
  if(!f.startsWith(OUT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"content-type":types[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(res);
});

async function open(browser,root,{w,h,nuIso,offsetS,taal,opties}){
  const nuMs=Date.parse(nuIso),mobiel=w<700;
  const context=await browser.newContext({viewport:{width:w,height:h||900},locale:taal==="en"?"en-GB":"nl-NL",timezoneId:"Europe/Amsterdam",serviceWorkers:"block",isMobile:mobiel,hasTouch:mobiel});
  const page=await context.newPage(),fouten=[];
  page.on("pageerror",e=>fouten.push(String(e)));
  await page.addInitScript(([e,taal])=>{const N=Date,s=N.now();class F extends N{constructor(...a){super(...(a.length?a:[e+N.now()-s]));}static now(){return e+N.now()-s;}}window.Date=F;
    try{if(taal)localStorage.setItem("weerbriefing.taal.v1",JSON.stringify(taal));}catch(x){}},[nuMs,taal==="en"?"en":null]);
  const bron={data:antwoord(nuMs,offsetS,opties)};
  await page.route("**/*",async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==="api.open-meteo.com"||u.pathname==="/api/forecast")return r.fulfill({json:bron.data});
    if(u.hostname==="air-quality-api.open-meteo.com")return r.fulfill({json:{current:{european_aqi:22},hourly:{time:[bron.data.current.time.slice(0,13)+":00"],grass_pollen:[0],birch_pollen:[0],alder_pollen:[0],mugwort_pollen:[0],olive_pollen:[0],ragweed_pollen:[0]}}});
    if(u.pathname==="/api/waarschuwingen")return r.fulfill({json:{bron:"test",dekking:true,land:"NL",lijst:[]}});
    if(u.pathname==="/api/neerslag")return r.fulfill({json:{nowcast:null,actueel:null,bron:"test"}});
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{beschikbaar:false}});
    if(u.origin!==root)return r.fulfill({status:204,body:""});
    return r.continue();
  });
  await page.goto(root+"/weer/amsterdam/",{waitUntil:"domcontentloaded"});
  await page.waitForSelector("#app",{state:"visible",timeout:20000});
  await page.waitForFunction(()=>document.querySelectorAll("#days .row.day").length>=7&&document.getElementById("scrub")&&(((document.getElementById("scrub").dataset.modus)&&document.querySelectorAll("#wiw-hour-table tbody tr").length>0)||((document.getElementById("tip-strook")||{}).dataset&&document.getElementById("tip-strook").dataset.leeg)),null,{timeout:20000});
  await sleep(500);
  return {context,page,fouten,bron};
}

const lees=page=>page.evaluate(()=>{
  const g=document.getElementById("scrub"),st=document.getElementById("tip-strook"),hit=document.getElementById("hit");
  const rijen=[...document.querySelectorAll("#wiw-hour-table tbody tr")];
  const knop=r=>r.querySelector(".wiw-hour-pick");
  const verw=document.getElementById("wiw-uur-verwijzing");
  return {
    scrub:g?{display:g.style.display,modus:g.dataset.modus||""}:null,
    kop:(st&&st.querySelector(".tip-kop")||{}).textContent||"",oms:(st&&st.querySelector(".tip-oms")||{}).textContent||"",stH:st?Math.round(st.getBoundingClientRect().height):null,leeg:st?st.dataset.leeg||"":"",rijenInStrook:st?st.querySelectorAll(".tip-rij").length:0,
    valuenow:hit&&hit.getAttribute("aria-valuenow"),valuetext:hit&&hit.getAttribute("aria-valuetext")||"",
    gekozen:rijen.filter(r=>r.dataset.selected==="1").map(r=>r.dataset.instant),
    ingedrukt:rijen.filter(r=>knop(r)&&knop(r).getAttribute("aria-pressed")==="true").map(r=>r.dataset.instant),
    eerstvolgend:rijen.filter(r=>r.getAttribute("aria-current")==="time").map(r=>r.dataset.instant),
    status:(document.getElementById("wiw-uur-status")||{}).textContent||"",
    verwijzing:verw?verw.textContent.trim():"",togTekst:(document.getElementById("wiw-hour-toggle")||{textContent:""}).textContent.trim(),togH:(document.getElementById("wiw-hour-toggle")||{getBoundingClientRect:()=>({height:0})}).getBoundingClientRect().height,samTekst:(document.querySelector("details#chartdata > summary")||{textContent:""}).textContent.replace(/\s+/g," ").trim(),samH:(document.querySelector("details#chartdata > summary")||{getBoundingClientRect:()=>({height:0})}).getBoundingClientRect().height,verwDoel:(()=>{const d=document.querySelector("[data-uur-verwijzing]");return d?(d.id||d.tagName)+"|"+d.getAttribute("aria-describedby"):"";})(),docH:document.documentElement.scrollHeight,
    scrollY:Math.round(window.scrollY),focus:document.activeElement?(document.activeElement.className||document.activeElement.id||document.activeElement.tagName):""
  };
});
const geoXY=(page,ms)=>page.evaluate(ms=>{
  const G=S.geo,svg=document.getElementById("chart");svg.scrollIntoView({block:"center"});
  const k=WeatherNowInterpretatie.indexVoorInstant(G.TI,S.d.utc_offset_seconds,ms);if(k<0)return null;
  const r=svg.getBoundingClientRect(),sc=r.width/(G.W||900);return {k,x:r.left+G.x(k)*sc,y:r.top+G.y(G.T[k])*sc};
},ms);
const sleutel=iso0=>String(Date.parse(iso0));
const eerlijk=async (page,fouten,wat)=>{assert.deepEqual(fouten,[],wat+": scriptfouten "+fouten.join(" | "));};
let n=0;const ok=(c,m)=>{assert(c,m);n++;};const gelijk=(a,b,m)=>{assert.deepStrictEqual(a,b,m);n++;};

/* ---------- K: uitklappen met een gekozen verborgen uur, op gewone telefoonhoogtes ---------- */
const VRIJ=12,TOL=1;/* 12 px vrije ruimte, 1 px tolerantie voor afronding van de scrollpositie. */
const beeld=page=>page.evaluate(()=>{
  const rij=document.querySelector('#wiw-hour-table tbody tr[data-selected="1"]'),t=document.getElementById("wiw-hour-toggle"),a=document.activeElement;
  const vrij=(e,b)=>{for(const y of [b.top+1,(b.top+b.bottom)/2,b.bottom-1])for(const f of [.02,.5,.98]){const x=document.elementFromPoint(b.left+(b.right-b.left)*f,y);if(!x||!e.contains(x))return false;}return true;};
  /* Wat werkelijk vast over de tabel ligt, onafhankelijk van de productcode gemeten; de plaatsbalk met zijn verloop. */
  const bar=document.getElementById("minibar"),bb=bar.getBoundingClientRect(),kop=document.querySelector("#wiw-hour-table thead th").getBoundingClientRect();
  const dek=Math.max(0,kop.bottom,bb.height?bb.bottom+(parseFloat(getComputedStyle(bar,"::after").height)||0):0);
  const r=rij.getBoundingClientRect(),f=a.getBoundingClientRect(),cs=getComputedStyle(a),ring=(parseFloat(cs.outlineWidth)||0)+Math.max(0,parseFloat(cs.outlineOffset)||0);
  return {y:scrollY,x:scrollX,h:innerHeight,rij:rij.dataset.instant,top:r.top,bottom:r.bottom,hoog:r.height,dek,rijVrij:r.height>0&&vrij(rij,r),
    open:t.getAttribute("aria-expanded"),focusUur:a.closest&&a.closest("#wiw-hour-table tbody tr")?a.closest("tr").dataset.instant:null,focusKnop:a===t,
    ring:a.matches(":focus-visible")&&cs.outlineStyle!=="none"&&parseFloat(cs.outlineWidth)>=1,ringTop:f.top-ring,ringBottom:f.bottom+ring,focusVrij:f.height>0&&vrij(a,f),
    naam:a.getAttribute("aria-label")||"",ingedrukt:a.getAttribute("aria-pressed"),overloop:document.documentElement.scrollWidth-document.documentElement.clientWidth};
});
async function uitklappen(browser,root,motor){
  const nuIso="2026-07-22T12:10:00Z",vergroot=page=>page.addStyleTag({content:"#wiw-hour-table,#wiw-hour-table *,#wiw-hour-toggle{font-size:24px!important}#minibar *{font-size:30px!important}"});
  for(const w of [320,360,390,430])for(const h of [568,664])for(const taal of ["nl","en"]){
    const {context,page,fouten}=await open(browser,root,{w,h,nuIso,offsetS:7200,taal:taal==="en"?"en":undefined});
    try{
      const knop=page.locator("#wiw-hour-toggle");
      /* rij: tabelrij (8 = eerste verborgen, -1 = laatste); boven: plaats van de knop in het scherm, null = midden. */
      const stap=async(rij,hoe,boven,wat)=>{
        const L=`K: ${motor} ${w}x${h} ${taal}, ${wat}, ${hoe}: `;
        if(await knop.getAttribute("aria-expanded")==="true")await knop.evaluate(e=>e.click());
        const uur=await page.evaluate(i=>{const r=[...document.querySelectorAll("#wiw-hour-table tbody tr")].at(i);uurKiesInstant(Number(r.dataset.instant),true);return r.dataset.instant;},rij);
        await page.waitForFunction(()=>document.getElementById("wiw-hour-toggle").hasAttribute("data-uur-verwijzing"));
        await page.evaluate(b=>{const e=document.getElementById("wiw-hour-toggle"),r=e.getBoundingClientRect();document.activeElement.blur();window.scrollTo(0,scrollY+r.top-(b===null?(innerHeight-r.height)/2:b));},boven);
        await sleep(250);
        const voor=await page.evaluate(()=>({y:scrollY,x:scrollX,onder:document.getElementById("wiw-hour-toggle").getBoundingClientRect().bottom}));
        if(hoe==="tik")await page.touchscreen.tap(w/2,voor.onder-8);
        else{await knop.evaluate(e=>e.focus({preventScroll:true}));await page.keyboard.press(hoe);}
        await page.waitForFunction(()=>document.getElementById("wiw-hour-toggle").getAttribute("aria-expanded")==="true");await sleep(300);
        const m=await beeld(page);
        gelijk(m.rij,uur,L+"het gekozen uur blijft gekozen");
        ok(m.rijVrij&&m.top>=m.dek+VRIJ-TOL&&m.bottom<=m.h-VRIJ+TOL,L+`gekozen uur vrij in beeld met ${VRIJ}px ruimte (rij ${m.top.toFixed(1)}-${m.bottom.toFixed(1)}, bedekt tot ${m.dek.toFixed(1)}, scherm ${m.h})`);
        ok(m.x===voor.x&&m.overloop<=0,L+"geen horizontale verschuiving of overloop");
        if(hoe==="tik")ok(m.focusUur===null,L+"een tik verplaatst de focus niet naar de tabel");
        else{
          gelijk(m.focusUur,uur,L+"focus staat op het gekozen uur");
          ok(m.ring&&m.focusVrij&&m.ringTop>=m.dek&&m.ringBottom<=m.h,L+`focusring zichtbaar en onbedekt (${m.ringTop.toFixed(1)}-${m.ringBottom.toFixed(1)})`);
          ok(m.naam&&m.ingedrukt==="true",L+"het gefocuste uur heeft een naam en de status gekozen ("+m.naam+")");
        }
        return {voor,m,L};
      };
      const a=await stap(8,"tik",null,"eerste verborgen uur, knop midden");ok(Math.abs(a.m.y-a.voor.y)<1,a.L+"geen scroll als het uur al vrij in beeld staat");
      await stap(8,"tik",10,"eerste verborgen uur, knop bovenin");
      await stap(8,"Enter",10,"eerste verborgen uur, knop bovenin");
      await stap(17,"tik",null,"verborgen uur");
      await stap(17,"Enter",null,"verborgen uur");
      await stap(-1,"Space",null,"laatste uur");
      if(h===568){await vergroot(page);await stap(17,"tik",null,"tekst 200%");await stap(8,"Space",10,"tekst 200%, knop bovenin");}
      if(w===390&&h===664){
        /* De lokale build toont de toestemmingsbalk niet altijd. Simuleer de vaste onderrand zonder een keuze op te slaan. */
        const grens=await page.evaluate(()=>{
          let balk=document.getElementById("analytics-toestemming");
          if(!balk){
            balk=document.createElement("div");
            balk.id="analytics-toestemming";
            balk.style.cssText="position:fixed;inset:auto 10px 10px;height:125px;z-index:2147483000;background:white";
            document.body.appendChild(balk);
          }
          return balk.getBoundingClientRect().top;
        });
        ok(grens>0&&grens<h,"toestemmingsbalk zichtbaar");
        for(const invoer of ["Enter","Space","tik"]){
          const {m,L}=await stap(-1,invoer,null,"open toestemmingsbalk");
          ok(m.bottom<=grens-VRIJ+TOL,L+"hele rij boven de toestemmingsbalk");
          if(invoer!=="tik")ok(m.ringBottom<grens,L+"focusring boven de toestemmingsbalk");
        }
      }
      await eerlijk(page,fouten,`uitklappen ${motor} ${w}x${h} ${taal}`);
    }finally{await context.close();}
  }
  /* Verversing, plaatswissel (heen, en terug uit de cache), inklappen en uitklappen zonder eigen keuze. */
  const {context,page,fouten}=await open(browser,root,{w:390,h:664,nuIso,offsetS:7200});
  try{
    const knop=page.locator("#wiw-hour-toggle"),L=`K: ${motor} `,y=()=>page.evaluate(()=>scrollY);
    /* WebKit scrolt een pas gefocuste knop pas bij het volgende beeld in zicht. Klapt de lijst eerder uit, dan mag die late scroll het gekozen uur niet wegduwen. */
    await page.evaluate(()=>{uurKiesInstant(Number(document.querySelectorAll("#wiw-hour-table tbody tr")[9].dataset.instant),true);document.getElementById("wiw-hour-toggle").scrollIntoView({block:"center"});});await sleep(250);
    const direct0=await y();await page.evaluate(()=>{const k=document.getElementById("wiw-hour-toggle");k.focus();k.click();});await sleep(400);
    const direct=await beeld(page);ok(direct.rijVrij&&Math.abs(direct.y-direct0)<1,L+"direct uitklappen na focus: het gekozen uur blijft in beeld ("+direct0+" → "+direct.y+")");
    await knop.evaluate(e=>e.click());await page.evaluate(()=>{const r=document.querySelector("#wiw-hour-table tbody tr");uurKiesInstant(Number(r.dataset.instant),true);document.activeElement.blur();});await sleep(200);
    await knop.evaluate(e=>e.scrollIntoView({block:"center"}));await sleep(200);
    let y0=await y();await knop.focus();await page.keyboard.press("Enter");await sleep(250);
    let m=await beeld(page);ok(m.open==="true"&&m.focusKnop&&await y()===y0,L+"zonder eigen keuze: geen scroll en de focus blijft op de knop");
    await page.keyboard.press("Enter");await sleep(250);
    const uur=await page.evaluate(()=>{const r=document.querySelectorAll("#wiw-hour-table tbody tr")[17];uurKiesInstant(Number(r.dataset.instant),true);return r.dataset.instant;});await sleep(250);
    await knop.focus();await page.keyboard.press("Enter");await sleep(300);y0=await y();
    await page.evaluate(()=>{S.op=0;weatherNowVerversTick();});await sleep(900);
    m=await beeld(page);gelijk([m.rij,m.focusUur,m.open],[uur,uur,"true"],L+"verversing behoudt keuze, focus en uitgeklapte lijst");ok(Math.abs(await y()-y0)<1&&m.rijVrij,L+"verversing scrolt niet");
    for(const [lat,lon,naam] of [[52.0907,5.1214,"Utrecht"],[52.37,4.9,"Amsterdam"]]){
      await page.evaluate(x=>{load(x[0],x[1],x[2],false,true,"NL");},[lat,lon,naam]);await page.waitForFunction(n=>S.label===n&&document.querySelectorAll("#wiw-hour-table tbody tr").length>8,naam);await sleep(700);
      ok(Math.abs(await y()-y0)<1,L+"plaatswissel naar "+naam+" scrolt niet");
    }
    await knop.evaluate(e=>e.scrollIntoView({block:"center"}));await knop.tap();await sleep(250);
    m=await page.evaluate(()=>({open:document.getElementById("wiw-hour-toggle").getAttribute("aria-expanded"),zichtbaar:[...document.querySelectorAll("#wiw-hour-table tbody tr")].filter(r=>r.offsetHeight).length}));
    gelijk(m,{open:"false",zichtbaar:8},L+"inklappen toont weer acht uren");
    await page.evaluate(()=>window.scrollTo(0,0));await sleep(200);await page.reload({waitUntil:"domcontentloaded"});await page.waitForFunction(()=>document.querySelectorAll("#wiw-hour-table tbody tr").length>8);await sleep(500);
    gelijk(await knop.getAttribute("aria-expanded"),"false",L+"na herladen is de lijst ingeklapt");
    await eerlijk(page,fouten,"uitklappen, verversing en plaatswissel "+motor);
  }finally{await context.close();}
}

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const root="http://127.0.0.1:"+server.address().port;
  if(process.argv.includes("--webkit")){
    const b=await webkit.launch({headless:true});
    try{await uitklappen(b,root,"WebKit");console.log(`Uurselectie uitklappen in WebKit: ${n} controles geslaagd.`);}finally{await b.close();server.close();}
    return;
  }
  const browser=await chromium.launch({headless:true,executablePath:require("./vind-browser.js").vindBrowser()||undefined});
  try{
    /* ---------- A–D, F: telefoon, juli (zomertijd, offset +02:00), 22 juli 14:10 lokaal = 12:10Z ---------- */
    {
      const {context,page,fouten}=await open(browser,root,{w:390,nuIso:"2026-07-22T12:10:00Z",offsetS:7200});
      try{
        const eerst=sleutel("2026-07-22T13:00:00Z");      // 15:00 lokaal
        let m=await lees(page);
        gelijk(m.scrub,{display:"block",modus:"selectie"},"A: kruisdraad staat, tijdelijke doos is verborgen");
        gelijk(m.kop,"15:00","A: standaard = eerstvolgend uur (15:00)");
        ok(m.stH===140,"A: kaart is 140 px ("+m.stH+")");ok(m.rijenInStrook>=8,"A: kaart gevuld met acht waarden");
        ok(/^15:00/.test(m.valuetext)&&Number(m.valuenow)>=1,"A: slider volgt de selectie ("+m.valuetext+")");
        gelijk(m.gekozen,[eerst],"A: één tabelrij gemarkeerd: 15:00");gelijk(m.ingedrukt,[eerst],"A: aria-pressed op dezelfde rij");gelijk(m.eerstvolgend,[eerst],"A: eerstvolgend uur apart herkenbaar (aria-current=time)");
        gelijk(m.status,"","A: niets aangekondigd bij laden");
        ok(await page.evaluate(()=>!document.querySelector("#wiw-hour-table [aria-selected]")),"A: geen aria-selected in de tabel (tabelsemantiek ongewijzigd)");
        ok(await page.evaluate(()=>[...document.querySelectorAll("#wiw-hour-table .wiw-hour-pick")].every(b=>/^Toon .+ in de grafiek/.test(b.getAttribute("aria-label")||""))),"A: iedere rij heeft een knop met naam");
        /* B. Een tik op 17:00 (15:00Z) blijft staan, ook na 5 s en na een minuutherteken. */
        const p17=await geoXY(page,Date.parse("2026-07-22T15:00:00Z"));ok(p17,"B: 17:00 staat in de grafiek");
        await page.touchscreen.tap(p17.x,p17.y);await sleep(5200);
        m=await lees(page);
        gelijk(m.kop,"17:00","B: kaart toont 17:00 ook na 5 s");gelijk(m.scrub.modus,"selectie","B: doos weg, selectie blijft");
        gelijk(m.gekozen,[sleutel("2026-07-22T15:00:00Z")],"B: alleen 17:00 gemarkeerd");gelijk(m.eerstvolgend,[eerst],"B: eerstvolgend uur blijft herkenbaar, zonder selectie");
        ok(m.status.startsWith("Geselecteerd: 17:00"),"B: aangekondigd na een handeling ("+m.status+")");
        await page.evaluate(()=>etmaal(S.chartStart,S.chartBereik));await sleep(150);
        m=await lees(page);gelijk(m.kop,"17:00","B: selectie blijft na de minuutherteken");gelijk(m.gekozen,[sleutel("2026-07-22T15:00:00Z")],"B: markering blijft na herteken");
        /* C. Klik op een rij en toetsenbord op de knop. */
        await page.click('#wiw-hour-table tbody tr[data-instant="'+sleutel("2026-07-22T17:00:00Z")+'"] td:nth-child(3)');await sleep(200);
        m=await lees(page);gelijk(m.kop,"19:00","C: klik op de rij kiest 19:00");gelijk(m.gekozen,[sleutel("2026-07-22T17:00:00Z")],"C: rij 19:00 gemarkeerd");ok(m.status.startsWith("Geselecteerd: 19:00"),"C: aangekondigd");
        const knop=page.locator('#wiw-hour-table tbody tr[data-instant="'+sleutel("2026-07-22T18:00:00Z")+'"] .wiw-hour-pick');
        await knop.focus();await page.keyboard.press("Enter");await sleep(200);
        m=await lees(page);gelijk(m.kop,"20:00","C: Enter op de knop kiest 20:00");ok(/wiw-hour-pick/.test(m.focus),"C: focus blijft op de knop ("+m.focus+")");
        gelijk(m.ingedrukt,[sleutel("2026-07-22T18:00:00Z")],"C: aria-pressed alleen op 20:00");
        /* D. Een uur in de uitklap: verwijzing, niet uitklappen, niet scrollen. */
        const verder=Date.parse("2026-07-23T05:00:00Z");   // 07:00 morgen: rij 17 van 23, verborgen op een telefoon
        const pv=await geoXY(page,verder);ok(pv,"D: uur ligt in de grafiek");
        const l0=await lees(page),y0=Math.round(l0.scrollY),h0=l0.docH,togH0=l0.togH;
        gelijk(l0.togTekst,"Alle uren bekijken","D: zonder verborgen keuze blijft de knoptekst ongewijzigd");
        await page.touchscreen.tap(pv.x,pv.y);await sleep(5200);
        m=await lees(page);
        ok(/Alle uren bekijken/.test(m.verwijzing),"D: verwijzing naar Alle uren bekijken ("+m.verwijzing+")");
        gelijk(m.togTekst,"Alle uren bekijken · 07:00 gekozen","D: de knop zelf toont zichtbaar dat het gekozen uur daarachter staat (niet alleen kleur)");
        ok(Math.abs(m.togH-togH0)<=0.5,"D: de knop blijft even hoog ("+togH0+" → "+m.togH+")");
        gelijk(m.verwDoel,"wiw-hour-toggle|wiw-uur-verwijzing","D: de knop 'Alle uren bekijken' is gemarkeerd en beschreven door de verwijzing");
        ok(m.docH===h0,"D: de verwijzing verschuift de pagina niet ("+h0+" → "+m.docH+")");
        gelijk(await page.evaluate(()=>document.getElementById("wiw-hour-toggle").getAttribute("aria-expanded")),"false","D: niet automatisch uitgeklapt");
        ok(Math.abs(m.scrollY-y0)<=2,"D: niet gescrold");
        gelijk(await page.evaluate(()=>Math.round(document.getElementById("wiw-hour-table").getBoundingClientRect().height)>0),true,"D: tabel intact");
        await page.click("#wiw-hour-toggle");await sleep(200);
        m=await lees(page);gelijk(m.verwijzing,"","D: na uitklappen is de rij zichtbaar en de verwijzing weg");gelijk(m.verwDoel,"","D: markering weg na uitklappen");gelijk(m.togTekst,"Minder uren tonen","D: na uitklappen geen toevoeging meer");
        gelijk(m.gekozen,[sleutel("2026-07-23T05:00:00Z")],"D: rij gemarkeerd na uitklappen");
        /* F. Dagen. */
        await page.click('#days .row.day[data-i="1"]');await sleep(500);
        m=await lees(page);ok(/00:00$/.test(m.kop),"F: morgen begint bij het eerste uur van het dagvenster ("+m.kop+")");
        await page.click('#days .row.day[data-i="0"]');await sleep(500);
        m=await lees(page);gelijk(m.kop,"15:00","F: vandaag begint bij het eerstvolgende toekomstige uur, niet bij 00:00");
        await eerlijk(page,fouten,"telefoon");
      }finally{await context.close();}
    }

    /* ---------- F: vandaag zonder toekomstige uren (23:30 lokaal) ---------- */
    {
      const {context,page,fouten}=await open(browser,root,{w:390,nuIso:"2026-07-22T21:30:00Z",offsetS:7200});
      try{
        let m=await lees(page);gelijk(m.kop,"morgen 00:00","F: om 23:30 is het eerstvolgende uur morgen 00:00");
        await page.click('#days .row.day[data-i="0"]');await sleep(500);
        m=await lees(page);
        gelijk(m.leeg,"1","F: lege toestand");gelijk(m.kop,"Geen uurgegevens","F: kop");gelijk(m.oms,"Geen komende uren meer vandaag.","F: melding voor vandaag");
        gelijk(m.scrub.display,"none","F: geen kruisdraad zonder geldig uur");ok(m.stH===140,"F: lege toestand houdt de gereserveerde hoogte ("+m.stH+")");
        gelijk(m.gekozen,[],"F: geen tabelrij gemarkeerd");
        await page.click('#days .row.day[data-i="1"]');await sleep(500);
        m=await lees(page);ok(m.leeg===""&&/00:00$/.test(m.kop),"F: een andere dag herstelt de kaart ("+m.kop+")");
        await eerlijk(page,fouten,"23:30");
      }finally{await context.close();}
    }


    /* ---------- E: desktop, hover en verwijzing naar Alle uurdetails ---------- */
    {
      const {context,page,fouten}=await open(browser,root,{w:1440,nuIso:"2026-07-22T12:10:00Z",offsetS:7200});
      try{
        let m=await lees(page);
        gelijk(m.scrub.modus,"selectie","E: desktop start met alleen kruisdraad");gelijk(m.gekozen,[sleutel("2026-07-22T13:00:00Z")],"E: standaardrij gemarkeerd");
        const hoverMs=Date.parse("2026-07-22T17:00:00Z"),p=await geoXY(page,hoverMs);
        await page.mouse.move(p.x,p.y,{steps:3});await sleep(250);
        m=await lees(page);gelijk(m.scrub.modus,"voorvertoning","E: hover toont de tijdelijke doos");gelijk(m.gekozen,[sleutel("2026-07-22T13:00:00Z")],"E: hover wijzigt de selectie niet");
        await page.mouse.move(3,3);await sleep(300);
        m=await lees(page);gelijk(m.scrub.modus,"selectie","E: doos weg na verlaten, selectie blijft");
        await page.mouse.move(p.x,p.y,{steps:2});await sleep(150);await page.keyboard.press("Escape");
        /* Desktop: geen knoppen in de uurkolom (bewaker cwv-desktop-recovery), wel een klikbare rij voor de muis. */
        gelijk(await page.evaluate(()=>[...document.querySelectorAll("#wiw-hour-panel button")].filter(e=>e.getClientRects().length>0).length),0,"E: de desktop-uurkolom heeft geen zichtbare knoppen");
        const rij3=await page.evaluate(()=>document.querySelectorAll("#wiw-hour-table tbody tr")[2].dataset.instant);
        await page.click('#wiw-hour-table tbody tr:nth-child(3) td:nth-child(3)');await sleep(250);
        m=await lees(page);gelijk(m.gekozen,[rij3],"E: een klik op een rij kiest dat uur");
        /* Escape op een niet-gefocust vlak doet niets met de selectie. */
        const ver=Date.parse("2026-07-23T06:00:00Z"),pv=await geoXY(page,ver);ok(pv,"E: uur ligt in de grafiek");
        const e0=await lees(page),y0=Math.round(e0.scrollY),h0=e0.docH,samH0=e0.samH;
        gelijk(e0.samTekst,"Alle uurdetails","E: zonder verborgen keuze blijft de samenvatting ongewijzigd");
        await page.mouse.click(pv.x,pv.y);await sleep(300);await page.mouse.move(3,3);await sleep(300);
        m=await lees(page);
        gelijk(m.gekozen,[],"E: geen rij gemarkeerd als het uur niet in de zichtbare rijen staat");
        ok(/staat niet in dit overzicht; zie Alle uurdetails/.test(m.verwijzing)&&m.verwDoel==="SUMMARY|wiw-uur-verwijzing","E: verwijzing naar Alle uurdetails ("+m.verwijzing+" "+m.verwDoel+")");
        ok(m.docH===h0,"E: de verwijzing verschuift de pagina niet ("+h0+" → "+m.docH+")");
        gelijk(m.samTekst,"Alle uurdetails · 08:00 gekozen","E: de samenvatting toont zichtbaar welk uur is gekozen (niet alleen kleur)");
        ok(Math.abs(m.samH-samH0)<=0.5,"E: de samenvatting blijft even hoog ("+samH0+" → "+m.samH+")");
        gelijk(await page.evaluate(()=>document.querySelector("details#chartdata").open),false,"E: uitklap ongewijzigd (niet automatisch geopend)");
        ok(Math.abs(m.scrollY-y0)<=2,"E: niet gescrold");gelijk(await page.evaluate(()=>(document.querySelector("#wiw-hour-table tbody tr")||{dataset:{}}).dataset.instant),sleutel("2026-07-22T13:00:00Z"),"E: de eerste rij blijft het eerstvolgende uur (desktoptabel heeft geen aria-current-rij, bestaand gedrag)");
        /* Toetsenbord in de desktoptabel: bereikbaar met Tab, pijltoetsen, Enter; geen extra zichtbaar element; semantiek ongewijzigd. */
        const sem=await page.evaluate(()=>{const t=document.getElementById("wiw-hour-table"),k=[...t.querySelectorAll("span.wiw-hour-pick")];
          return {n:k.length,stops:k.filter(x=>x.getAttribute("tabindex")==="0").length,rol:[...new Set(k.map(x=>x.getAttribute("role")))].join(),
            zelfdeBox:k.every(x=>{const a=x.getBoundingClientRect(),b=x.querySelector("time").getBoundingClientRect();return Math.abs(a.width-b.width)<=1&&Math.abs(a.height-b.height)<=1;}),
            trRol:[...t.querySelectorAll("tbody tr")].filter(r=>r.hasAttribute("role")||r.hasAttribute("aria-selected")).length,
            kolommen:[...t.querySelectorAll("tbody tr")].every(r=>r.children.length===5),th:t.querySelectorAll("thead th[scope=col]").length,
            knoppen:[...document.querySelectorAll("#wiw-hour-panel button")].filter(e=>e.getClientRects().length>0).length};});
        ok(sem.n>=5,"E: de desktoprijen hebben een bedienbare tijdtekst ("+sem.n+")");gelijk(sem.rol,"button","E: rol button op de bestaande tijdtekst");gelijk(sem.stops,1,"E: precies één tabstop in de kolom");
        ok(sem.zelfdeBox,"E: de bedienbare tijdtekst heeft hetzelfde vlak als de tekst zelf (geen extra zichtbaar element)");
        gelijk(sem.trRol,0,"E: rijen houden hun tabelsemantiek (geen rol of aria-selected)");gelijk(sem.kolommen,true,"E: rijvorm van vijf kolommen ongewijzigd");gelijk(sem.th,5,"E: kolomkoppen ongewijzigd");gelijk(sem.knoppen,0,"E: nog steeds geen zichtbare <button> in de uurkolom");
        await page.focus("#hit");let bereikt=false;
        for(let i=0;i<20&&!bereikt;i++){await page.keyboard.press("Tab");bereikt=await page.evaluate(()=>!!(document.activeElement&&document.activeElement.classList&&document.activeElement.classList.contains("wiw-hour-pick")));}
        ok(bereikt,"E: de tabel is met Tab vanaf de grafiekslider te bereiken");
        const voor=await page.evaluate(()=>document.activeElement.closest("tr").dataset.instant);
        await page.keyboard.press("ArrowDown");
        const na=await page.evaluate(()=>({i:document.activeElement.closest("tr").dataset.instant,stops:[...document.querySelectorAll("#wiw-hour-table span.wiw-hour-pick")].filter(x=>x.getAttribute("tabindex")==="0").length}));
        ok(Number(na.i)-Number(voor)===3600000,"E: pijl omlaag gaat naar het volgende uur ("+voor+" → "+na.i+")");gelijk(na.stops,1,"E: nog steeds één tabstop na verplaatsen");
        await page.keyboard.press("Enter");await sleep(250);
        m=await lees(page);gelijk(m.gekozen,[na.i],"E: Enter kiest het uur waar de focus staat");ok(m.status.startsWith("Geselecteerd: "),"E: aangekondigd na Enter ("+m.status+")");
        /* De tabel wordt regelmatig herbouwd: de focus blijft op hetzelfde uur. */
        await page.evaluate(()=>window.dispatchEvent(new Event("resize")));await sleep(400);
        const fk=await page.evaluate(()=>({i:document.activeElement&&document.activeElement.closest&&document.activeElement.closest("tr")?document.activeElement.closest("tr").dataset.instant:null,pick:document.activeElement.classList.contains("wiw-hour-pick")}));
        gelijk(fk.i,na.i,"E: de focus blijft op hetzelfde uur na het herbouwen van de tabel");gelijk(fk.pick,true,"E: en op de bedienbare tijdtekst");
        await page.keyboard.press("End");const einde=await page.evaluate(()=>document.activeElement.closest("tr").dataset.instant===[...document.querySelectorAll("#wiw-hour-table tbody tr")].pop().dataset.instant);ok(einde,"E: End gaat naar het laatste uur");
        await page.keyboard.press("Home");const begin=await page.evaluate(()=>document.activeElement.closest("tr").dataset.instant===document.querySelector("#wiw-hour-table tbody tr").dataset.instant);ok(begin,"E: Home gaat naar het eerste uur");
        await page.evaluate(()=>document.activeElement.blur());
        await eerlijk(page,fouten,"desktop");
      }finally{await context.close();}
    }

    /* ---------- G: wintertijd 25 oktober 2026 ---------- */
    {
      /* 01:30 CEST (23:30Z), antwoord op +02:00: beide uren 02:00 staan in de tabel. */
      const {context,page,fouten,bron}=await open(browser,root,{w:390,nuIso:"2026-10-24T23:30:00Z",offsetS:7200});
      try{
        const zomer=sleutel("2026-10-25T00:00:00Z"),winter=sleutel("2026-10-25T01:00:00Z");
        let m=await lees(page);
        gelijk(m.kop,"02:00 (zomertijd)","G: standaard = het eerste 02:00-uur, eenduidig");
        ok(/^02:00 \(zomertijd\)/.test(m.valuetext),"G: slider leest 'zomertijd' voor ("+m.valuetext+")");
        const lab=await page.evaluate(()=>[...document.querySelectorAll("#wiw-hour-table tbody tr")].slice(0,3).map(r=>({i:r.dataset.instant,t:r.querySelector("time").textContent.trim(),z:(r.querySelector(".wiw-hour-tijdzone")||{}).textContent||"",l:r.querySelector(".wiw-hour-pick").getAttribute("aria-label")})));
        gelijk(lab.map(x=>x.t),["02:00","02:00","03:00"],"G: twee rijen met label 02:00 (twee echte uren)");
        gelijk(lab.map(x=>x.z),["(zomertijd)","(wintertijd)",""],"G: eenduidige aanduiding in de tabel");
        ok(/zomertijd/.test(lab[0].l)&&/wintertijd/.test(lab[1].l),"G: ook de knopnaam (schermlezer) is eenduidig ("+lab[0].l+" / "+lab[1].l+")");
        gelijk(lab.map(x=>x.i),[zomer,winter,sleutel("2026-10-25T02:00:00Z")],"G: sleutel is het instant");
        /* Kies het tweede 02:00 via de tabel. */
        await page.locator('#wiw-hour-table tbody tr[data-instant="'+winter+'"] .wiw-hour-pick').click();await sleep(250);
        m=await lees(page);gelijk(m.kop,"02:00 (wintertijd)","G: tweede keer gekozen");gelijk(m.gekozen,[winter],"G: alleen de tweede rij gemarkeerd");ok(/Geselecteerd: 02:00 \(wintertijd\)/.test(m.status),"G: aangekondigd met aanduiding ("+m.status+")");
        /* Verversing met een andere offset (antwoord na de wissel: +01:00, dag begint een uur later in tekst). */
        bron.data=antwoord(Date.parse("2026-10-25T00:40:00Z"),3600);
        await page.evaluate(()=>{S.op=0;});await page.evaluate(()=>weatherNowVerversTick());await sleep(900);
        gelijk(await page.evaluate(()=>S.d.utc_offset_seconds),3600,"G: nieuw antwoord is geladen (offset +01:00)");
        m=await lees(page);gelijk(m.kop,"02:00 (wintertijd)","G: selectie blijft op hetzelfde instant na verversing met andere offset");gelijk(m.gekozen,[winter],"G: tabelmarkering blijft op het instant");
        await eerlijk(page,fouten,"wintertijd");
      }finally{await context.close();}
    }

    /* ---------- H: Engels ---------- */
    {
      const {context,page,fouten}=await open(browser,root,{w:390,nuIso:"2026-10-24T23:30:00Z",offsetS:7200,taal:"en"});
      try{
        const winter=sleutel("2026-10-25T01:00:00Z");
        let m=await lees(page);gelijk(m.kop,"02:00 (summer time)","H: kop Engels");ok(/summer time/.test(m.valuetext),"H: slider Engels ("+m.valuetext+")");
        const lab=await page.evaluate(()=>[...document.querySelectorAll("#wiw-hour-table tbody tr")].slice(0,2).map(r=>({z:(r.querySelector(".wiw-hour-tijdzone")||{}).textContent||"",l:r.querySelector(".wiw-hour-pick").getAttribute("aria-label")})));
        gelijk(lab.map(x=>x.z),["(summer time)","(winter time)"],"H: aanduiding in de tabel");
        ok(/^Show 02:00 \(winter time\) in the chart/.test(lab[1].l),"H: knopnaam Engels ("+lab[1].l+")");
        await page.locator('#wiw-hour-table tbody tr[data-instant="'+winter+'"] .wiw-hour-pick').click();await sleep(250);
        m=await lees(page);ok(/^Selected: 02:00 \(winter time\)/.test(m.status),"H: melding Engels ("+m.status+")");
        const ver=Date.parse("2026-10-25T21:00:00Z"),pv=await geoXY(page,ver);
        if(pv){await page.touchscreen.tap(pv.x,pv.y);await sleep(5200);m=await lees(page);ok(/is selected; that row is under ‘See all hours’\./.test(m.verwijzing),"H: verwijzing Engels ("+m.verwijzing+")");}
        await eerlijk(page,fouten,"Engels");
      }finally{await context.close();}
      const l=await open(browser,root,{w:390,nuIso:"2026-07-22T21:30:00Z",offsetS:7200,taal:"en"});
      try{await l.page.click('#days .row.day[data-i="0"]');await sleep(500);const m=await lees(l.page);gelijk(m.kop,"No hourly data","H: lege toestand Engels");gelijk(m.oms,"No more upcoming hours today.","H: melding Engels");await eerlijk(l.page,l.fouten,"Engels leeg");}finally{await l.context.close();}
    }
    /* ---------- I: aria-valuetext volgt gegevens en taal ook als de gekozen index gelijk blijft ---------- */
    {
      const {context,page,fouten,bron}=await open(browser,root,{w:390,nuIso:"2026-07-22T12:10:00Z",offsetS:7200});
      const klaar=()=>page.waitForFunction(()=>document.querySelectorAll("#days .row.day").length>=7&&document.querySelectorAll("#wiw-hour-table tbody tr").length>0&&(document.getElementById("hit")||{getAttribute:()=>""}).getAttribute("aria-valuetext"),null,{timeout:20000});
      try{
        const k17=sleutel("2026-07-22T15:00:00Z");
        /* Verschillende tabeluren: elk eigen uur zet index, tekst en markering, zonder rest van het vorige uur. */
        const gezien=[];
        for(const u of ["2026-07-22T14:00:00Z","2026-07-22T15:00:00Z","2026-07-22T16:00:00Z"]){
          await page.locator('#wiw-hour-table tbody tr[data-instant="'+sleutel(u)+'"] .wiw-hour-pick').click();await sleep(250);
          const m=await lees(page);const uur=String(new Date(Date.parse(u)).getUTCHours());
          ok(new RegExp("^"+String(Number(uur)+2).padStart(2,"0")+":00, "+uur+" graden").test(m.valuetext),"I: valuetext volgt het gekozen tabeluur "+u+" ("+m.valuetext+")");
          gelijk(m.gekozen,[sleutel(u)],"I: alleen het gekozen tabeluur is gemarkeerd ("+u+")");gezien.push(m.valuenow);
        }
        ok(new Set(gezien).size===3,"I: aria-valuenow verschilt per gekozen uur ("+gezien+")");
        await page.locator('#wiw-hour-table tbody tr[data-instant="'+k17+'"] .wiw-hour-pick').click();await sleep(250);
        let m=await lees(page);const nu0=m.valuenow,tekst0=m.valuetext;
        ok(/^17:00, 15 graden/.test(tekst0),"I: 17:00 gekozen ("+tekst0+")");
        /* Gegevensverversing met dezelfde geselecteerde index maar andere waarden: valuetext en kaart volgen de nieuwe gegevens. */
        const nieuw=antwoord(Date.parse("2026-07-22T12:10:00Z"),7200);
        nieuw.hourly.temperature_2m[nieuw.hourly.time.indexOf(iso(Date.parse("2026-07-22T15:00:00Z"),7200))]=21;
        bron.data=nieuw;
        await page.evaluate(()=>{S.op=0;});await page.evaluate(()=>weatherNowVerversTick());await sleep(900);
        m=await lees(page);
        gelijk(m.valuenow,nu0,"I: dezelfde index na verversing");gelijk(m.kop,"17:00","I: selectie blijft op 17:00 na verversing");
        ok(/^17:00, 21 graden/.test(m.valuetext),"I: valuetext volgt de nieuwe temperatuur bij gelijke index ("+m.valuetext+")");
        ok(await page.evaluate(()=>/21\s*°C/.test(document.getElementById("tip-strook").textContent)),"I: de kaart toont de nieuwe temperatuur");
        gelijk(m.gekozen,[k17],"I: tabelmarkering blijft op 17:00");
        /* Verversing met identieke gegevens: dezelfde tekst, geen verlies van selectie. */
        const vt1=m.valuetext;await page.evaluate(()=>{S.op=0;});await page.evaluate(()=>weatherNowVerversTick());await sleep(900);
        m=await lees(page);gelijk(m.valuetext,vt1,"I: identieke gegevens geven dezelfde valuetext");gelijk(m.gekozen,[k17],"I: selectie blijft staan");
        /* NL → EN met de echte schakelaar: nieuwe laadbeurt, valuetext en knopnamen in het Engels, selectie via de tabel werkt daar ook. */
        await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded"}),page.click('[data-taal-keuze="en"]')]);await klaar();await sleep(600);
        m=await lees(page);
        ok(/degrees/.test(m.valuetext)&&!/graden|procent/.test(m.valuetext),"I: valuetext is Engels na de taalwissel ("+m.valuetext+")");
        await page.locator('#wiw-hour-table tbody tr[data-instant="'+k17+'"] .wiw-hour-pick').click();await sleep(300);
        m=await lees(page);ok(/^17:00, 21 degrees/.test(m.valuetext),"I: gekozen uur in het Engels, met de bijgewerkte gegevens ("+m.valuetext+")");ok(m.status.startsWith("Selected: 17:00"),"I: melding Engels ("+m.status+")");
        /* EN → NL. */
        await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded"}),page.click('[data-taal-keuze="nl"]')]);await klaar();await sleep(600);
        m=await lees(page);ok(/graden/.test(m.valuetext)&&!/degrees/.test(m.valuetext),"I: valuetext is weer Nederlands ("+m.valuetext+")");
        await eerlijk(page,fouten,"valuetext en taal");
      }finally{await context.close();}
    }
    /* ---------- J: zichtbare verwijzing in de bestaande bediening, op de smalste telefoons en in het Engels ---------- */
    for(const [w,taal] of [[320,"nl"],[360,"nl"],[320,"en"],[390,"en"]]){
      const {context,page,fouten}=await open(browser,root,{w,nuIso:"2026-07-22T12:10:00Z",offsetS:7200,taal:taal==="en"?"en":undefined});
      try{
        const verwacht=taal==="en"?"See all hours · 07:00 selected":"Alle uren bekijken · 07:00 gekozen";
        const pv=await geoXY(page,Date.parse("2026-07-23T05:00:00Z"));ok(pv,"J: uur ligt in de grafiek ("+w+" "+taal+")");
        const j0=await lees(page);
        await page.touchscreen.tap(pv.x,pv.y);await sleep(5200);
        const mut=await page.evaluate(()=>new Promise(res=>{const t=document.getElementById("wiw-hour-toggle");let n=0;const o=new MutationObserver(l=>{n+=l.length;});o.observe(t,{childList:true,characterData:true,subtree:true,attributes:true});setTimeout(()=>{o.disconnect();res(n);},1500);}));
        const m=await lees(page);
        gelijk(m.togTekst,verwacht,"J: knoptekst "+w+"px "+taal);
        ok(Math.abs(m.togH-j0.togH)<=0.5,"J: de knop blijft op één regel, even hoog ("+j0.togH+" → "+m.togH+") "+w+"px "+taal);
        ok(m.docH===j0.docH,"J: paginahoogte ongewijzigd ("+j0.docH+" → "+m.docH+") "+w+"px "+taal);
        ok(await page.evaluate(()=>{const t=document.getElementById("wiw-hour-toggle");return t.scrollWidth<=t.clientWidth+1&&document.documentElement.scrollWidth<=document.documentElement.clientWidth;}),"J: geen afgekapte tekst of horizontale overflow "+w+"px "+taal);
        ok(mut<=2,"J: de knoptekst blijft stabiel, geen schrijflus met de vertaallaag ("+mut+" mutaties in 1,5 s) "+w+"px "+taal);
        await eerlijk(page,fouten,"verwijzing "+w+" "+taal);
      }finally{await context.close();}
    }
    {
      const {context,page,fouten}=await open(browser,root,{w:1440,nuIso:"2026-07-22T12:10:00Z",offsetS:7200,taal:"en"});
      try{
        const j0=await lees(page),pv=await geoXY(page,Date.parse("2026-07-23T06:00:00Z"));
        await page.mouse.click(pv.x,pv.y);await sleep(300);await page.mouse.move(3,3);await sleep(300);
        const mut=await page.evaluate(()=>new Promise(res=>{const t=document.querySelector("details#chartdata > summary");let n=0;const o=new MutationObserver(l=>{n+=l.length;});o.observe(t,{childList:true,characterData:true,subtree:true,attributes:true});setTimeout(()=>{o.disconnect();res(n);},1500);}));
        const m=await lees(page);
        gelijk(m.samTekst,"All hourly details · 08:00 selected","J: samenvatting in het Engels (desktop)");
        ok(Math.abs(m.samH-j0.samH)<=0.5&&m.docH===j0.docH,"J: samenvatting en pagina houden hun hoogte (desktop, Engels)");
        ok(mut<=2,"J: de samenvatting blijft stabiel in het Engels ("+mut+" mutaties)");
        const k=await page.evaluate(()=>{const e=document.querySelector("#wiw-hour-table span.wiw-hour-pick");return {label:e.getAttribute("aria-label"),rol:e.getAttribute("role")};});
        ok(/^Show .+ in the chart/.test(k.label)&&k.rol==="button","J: desktopbediening in het Engels benoemd ("+k.label+")");
        await eerlijk(page,fouten,"verwijzing desktop Engels");
      }finally{await context.close();}
    }
    await uitklappen(browser,root,"Chromium");
    console.log(`Uurselectie: ${n} controles geslaagd (standaardkeuze, persistente selectie, tabel, verwijzingen, dagen, lege toestand (23:30), wintertijd, Engels, valuetext bij verversing en taalwissel, zichtbare verwijzing in de bediening, desktoptoetsenbord).`);
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});

"use strict";
/* P27/UX-10: de samenvatting wacht bij Nederlandse plaatsen hooguit 1 s op de KNMI-radar, omdat de radar de
   neerslagzin kan omkeren. Alleen de neerslagzinnen wachten; temperatuur, nacht en wind hangen niet van de radar af
   en staan er meteen. Deze test bewaakt eerst de inhoud (nooit een modelzin die de radar binnen de wachttijd
   weerlegt), daarna de snelheid. Aangehaakt in browser-staff-audit-20260826.test.js (Chromium en WebKit).
   RADAR_METEN=1 drukt de tijden af; RADAR_BEELD=map bewaart schermbeelden. */
const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium,webkit}=require("playwright");
const {bouw}=require("../data.js");
const PUB=path.join(__dirname,"..","public"),NU=Date.parse("2026-07-22T12:02:00Z"),REF=Date.parse("2026-07-22T12:00:00Z");
const PLAATS={Rotterdam:{lat:51.9244,lon:4.4777,temp:20},Utrecht:{lat:52.0907,lon:5.1214,temp:27},Breda:{lat:51.5719,lon:4.7683,temp:23}};
const iso=ms=>new Date(ms).toISOString();
function weer(nat,p=PLAATS.Rotterdam,laat=false){
  const d=bouw({tempNu:p.temp,temp:()=>p.temp,wcNu:nat?61:2,ccNu:nat?95:35,wc:()=>nat?61:2,cc:()=>nat?95:35,pp:()=>nat?90:3,pr:()=>nat?1.2:0,som:nat?12:0,ws:14,wsNu:14});
  Object.assign(d,{latitude:p.lat,longitude:p.lon,timezone:"Europe/Amsterdam",utc_offset_seconds:7200});
  Object.assign(d.current,{time:"2026-07-22T14:00",is_day:1,precipitation:nat?0.3:0,rain:nat?0.3:0,visibility:16000});
  d.daily.sunshine_duration=d.daily.time.map(()=>20000);
  const t=Array.from({length:16},(_,i)=>iso(Date.parse("2026-07-22T14:00Z")+i*9e5).slice(0,16)),v=x=>t.map(()=>x);
  d.minutely_15={time:t,precipitation:v(nat?0.3:0),rain:v(nat?0.3:0),showers:v(0),snowfall:v(0),weather_code:v(nat?61:2)};
  /* Zonder latere uren met een neerslagkans vervalt de zin "Ook later vandaag". */
  if(laat)d.hourly.precipitation_probability=d.hourly.precipitation_probability.map((x,i)=>i>40?null:x);
  return d;
}
const radar=(nat,oud=0)=>({beschikbaar:true,provider:"knmi",bron:"KNMI",opgehaaldOp:iso(NU-oud),actueel:{waarde:nat?2.4:0,tijd:iso(REF-oud)},
  nowcast:{referenceTime:iso(REF-oud),punten:Array.from({length:25},(_,i)=>({tijd:iso(REF-oud+i*3e5),waarde:nat?2.4:0}))}});
const MIME={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json",".woff2":"font/woff2",".png":"image/png",".svg":"image/svg+xml",".css":"text/css"};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split("?")[0]);if(p.endsWith("/"))p+="index.html";const f=path.join(PUB,p);
  if(f.startsWith(PUB+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()){r.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(r);}else{r.writeHead(404);r.end();}});
/* Draait in de pagina: legt per beeld vast welke neerslagzin en welke overige zinnen echt zichtbaar zijn. */
const SPOOR=([nu,en])=>{
  const D=Date,s=D.now();class F extends D{constructor(...a){super(...(a.length?a:[nu+D.now()-s]));}static now(){return nu+D.now()-s;}}window.Date=F;
  if(en)try{localStorage.setItem("weerbriefing.taal.v1",JSON.stringify("en"));}catch(_){}
  window.__spoor=[];window.__cls=0;window.__lcp=null;let vorig="";
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__cls+=e.value;}).observe({type:"layout-shift",buffered:true});}catch(_){}
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lcp=[Math.round(e.startTime),e.element&&e.element.id];}).observe({type:"largest-contentful-paint",buffered:true});}catch(_){}
  const zicht=n=>{const e=n.parentElement;return !!e&&getComputedStyle(e).visibility==="visible"&&e.getClientRects().length>0;};
  const kijk=()=>{const el=document.getElementById("brief");if(el){
    /* Op zinnen, niet op markeringen: de Engelse vertaallaag laat commentaarmarkeringen vallen. */
    const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n,tekst="";while((n=w.nextNode()))if(zicht(n))tekst+=n.data;
    const knip=tekst.search(/Volgens\s+de\s+verwachting|According to the forecast/),regen=knip<0?tekst:tekst.slice(0,knip),rest=knip<0?"":tekst.slice(knip);
    const net=x=>x.replace(/\s+/g," ").trim(),g=document.getElementById("chart"),x={plaats:typeof S==="undefined"?null:S.label,regen:net(regen),rest:net(rest),temp:/\d+ ?(?:graden|degrees|°C)/.test(net(rest)),busy:el.getAttribute("aria-busy"),verborgen:el.getAttribute("aria-hidden"),h:Math.round(el.getBoundingClientRect().height),grafiek:g?Math.round(g.getBoundingClientRect().top+scrollY):0};
    const k=JSON.stringify(x);if(k!==vorig){vorig=k;window.__spoor.push(Object.assign({t:Math.round(performance.now())},x));}}
    requestAnimationFrame(kijk);};
  kijk();
};
async function open(browser,o){
  const context=await browser.newContext({viewport:o.viewport||{width:390,height:844},locale:"nl-NL",timezoneId:"Europe/Amsterdam",colorScheme:o.donker?"dark":"light",serviceWorkers:"block"});
  const page=await context.newPage(),root="http://127.0.0.1:"+server.address().port,vraag=[],fouten=[],st={nat:false,radar:null,ms:0,weerMs:250,waarsch:[],waarschMs:0,...o};
  page.on("pageerror",e=>fouten.push(String(e)));await page.addInitScript(SPOOR,[NU,!!o.en]);
  const wacht=ms=>new Promise(k=>setTimeout(k,ms)),json=(r,b,s=200)=>r.fulfill({status:s,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify(b)}).catch(()=>{});
  const plek=x=>Object.values(PLAATS).find(p=>Math.abs(p.lat-x)<.01)||PLAATS.Rotterdam;
  await page.route(u=>u.origin!==root||u.pathname.startsWith("/api/"),async r=>{
    const u=new URL(r.request().url()),lat=Number(u.searchParams.get("latitude")||u.searchParams.get("lat"));
    if(u.hostname==="api.open-meteo.com"&&u.pathname.endsWith("/forecast")){vraag.push("weer");await wacht(st.weerMs);return json(r,weer(st.nat,plek(lat),st.laat));}
    if(u.pathname==="/api/neerslag"){vraag.push("radar");const {radar:a,ms}=st;await wacht(ms);return a==="fout"?json(r,{},503):json(r,a||{beschikbaar:false,provider:"knmi"});}
    if(u.pathname==="/api/waarschuwingen"){await wacht(st.waarschMs);return json(r,{bron:"test",dekking:true,land:"NL",lijst:st.waarsch});}
    if(u.hostname==="air-quality-api.open-meteo.com")return json(r,{current:{european_aqi:24,us_aqi:40},hourly:{time:["2026-07-22T14:00"],alder_pollen:[0],birch_pollen:[0],grass_pollen:[2],mugwort_pollen:[0],ragweed_pollen:[0],olive_pollen:[0]}});
    return json(r,{},503);
  });
  await page.goto(root+(o.pad||"/weer/rotterdam/"),{waitUntil:"domcontentloaded"});
  return {context,page,vraag,fouten,st};
}
const klaar=(page,naam)=>page.waitForFunction(n=>{try{return S.label===n&&!!S.d&&!document.getElementById("brief").hasAttribute("data-knmi-briefing-pending")&&!document.getElementById("brief").hasAttribute("data-q1-briefing-pending")&&!!document.getElementById("brief").textContent;}catch(_){return false;}},naam,{timeout:15000});
const NAT=/^(Er valt nu neerslag|Precipitation is falling now|It is (raining|precipitating))/i,DROOGMODEL=/zeer klein|very (low|small)/i,NATMODEL=/^(Het regent nu|It is raining)/i,RADARDROOG=/^De komende twee uur is de kans op neerslag zeer groot|two hours[^.]*(very high|very likely)|(very high|very likely)[^.]*two hours/i;

/* model, radar, vertraging van de radar (het weer komt na 250 ms), eindtekst, en wat er nooit zichtbaar mag zijn */
const GEVALLEN=[
  {naam:"model droog, radar regen, snel",nat:false,radar:radar(true),ms:0,eind:NAT,nooit:DROOGMODEL},
  {naam:"model droog, radar regen, 500 ms na het weer",nat:false,radar:radar(true),ms:750,eind:NAT,nooit:DROOGMODEL,wacht:true},
  {naam:"model regen, radar droog, snel",nat:true,radar:radar(false),ms:0,eind:RADARDROOG,nooit:NATMODEL},
  {naam:"model regen, radar droog, 500 ms na het weer",nat:true,radar:radar(false),ms:750,eind:RADARDROOG,nooit:NATMODEL,wacht:true},
  {naam:"model droog, radar regen, traag",nat:false,radar:radar(true),ms:2600,eind:NAT,tussen:DROOGMODEL,wacht:true},
  {naam:"model regen, radar droog, traag",nat:true,radar:radar(false),ms:2600,eind:RADARDROOG,tussen:NATMODEL,wacht:true},
  {naam:"radar niet beschikbaar",nat:false,radar:null,ms:750,eind:DROOGMODEL,wacht:true},
  {naam:"radar fout 503",nat:true,radar:"fout",ms:750,eind:NATMODEL,wacht:true},
  {naam:"radar regen, 30 minuten oud",nat:false,radar:radar(true,30*6e4),ms:750,eind:DROOGMODEL,nooit:NAT,wacht:true},
  {naam:"radar droog, 30 minuten oud",nat:true,radar:radar(false,30*6e4),ms:0,eind:NATMODEL,nooit:RADARDROOG}];

async function controleer(type,motor){
  const browser=await type.launch({headless:true}),METEN=process.env.RADAR_METEN==="1",fout=[];
  const eis=(ok,t)=>{if(!ok){if(METEN)fout.push(t);else assert(ok,t);}};
  try{
    for(const g of GEVALLEN)for(const en of [false,true]){
      const L=`${motor} ${en?"EN":"NL"} ${g.naam}`,o=await open(browser,{...g,en}),{page}=o;
      await klaar(page,"Rotterdam");if(g.ms>1500)await page.waitForTimeout(g.ms-700);await page.waitForTimeout(500);
      const m=await page.evaluate(()=>({s:__spoor,cls:__cls,lcp:__lcp,weer:Math.round(performance.getEntriesByType("resource").filter(x=>x.name.includes("api.open-meteo.com/v1/forecast"))[0]?.responseEnd||0),busy:document.getElementById("brief").getAttribute("aria-busy"),overloop:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
      const regens=m.s.map(x=>x.regen).filter(Boolean),laatste=m.s[m.s.length-1],eersteRest=m.s.find(x=>x.temp),eersteRegen=m.s.find(x=>x.regen);
      assert(eersteRest&&eersteRegen,`${L}: geen samenvatting ${JSON.stringify(m.s)}`);
      /* Inhoud: de eindtekst volgt de geldende bron en een weerlegde zin is binnen de wachttijd nooit zichtbaar. */
      eis(g.eind.test(laatste.regen),`${L}: eindtekst "${laatste.regen}"`);
      if(g.nooit)eis(!regens.some(r=>g.nooit.test(r)),`${L}: tegenstrijdige zin was zichtbaar: ${JSON.stringify(regens)}`);
      if(g.tussen)eis(g.tussen.test(regens[0])&&eersteRegen.t-eersteRest.t<=1700,`${L}: trage radar houdt de modelzin te lang tegen: ${JSON.stringify(regens)}`);
      eis(o.vraag.filter(x=>x==="radar").length===1&&o.vraag.filter(x=>x==="weer").length===1,`${L}: aanvragen ${o.vraag}`);
      eis(m.busy===null&&laatste.verborgen===null,`${L}: laadstand blijft hangen`);eis(m.overloop<=1,`${L}: horizontale overloop`);
      if(en)eis(!/\b(neerslag|regent|graden|vannacht|wind komt)\b/i.test(laatste.regen+laatste.rest),`${L}: Nederlands in ${laatste.rest}`);
      /* Snelheid: de zinnen die niet van de radar afhangen, wachten niet mee. */
      if(g.wacht){
        eis(eersteRest.t<eersteRegen.t-150&&eersteRest.busy==="true"&&eersteRest.regen==="",`${L}: temperatuur en wind wachten nog op de radar (rest ${eersteRest.t}, neerslag ${eersteRegen.t})`);
        /* Zonder nieuwe neerslagzin mag het vrijkomen van de tekst niets verschuiven. */
        const hoogtes=[...new Set(m.s.filter(x=>x.temp).map(x=>x.h))];if(!g.nooit&&!g.tussen)eis(hoogtes.length===1,`${L}: hoogte wisselt ${hoogtes}`);
      }
      eis(m.cls<=0.02,`${L}: CLS ${m.cls}`);assert.deepEqual(o.fouten,[],L);
      if(METEN)console.log(`  ${L}: weer ${m.weer} | overige zinnen +${eersteRest.t-m.weer} | neerslagzin +${eersteRegen.t-m.weer} | LCP ${m.lcp?m.lcp.join(" "):"n.v.t."} | CLS ${m.cls.toFixed(4)} | grafiek ${[...new Set(m.s.filter(x=>x.t>=m.weer+30).map(x=>x.grafiek))]} | hoogte ${[...new Set(m.s.filter(x=>x.temp).map(x=>x.h))]}`);
      await o.context.close();
    }
    /* Opbouw tijdens het wachten: status in beeld, neerslagzin niet voor schermlezers, en een waarschuwing of
       taalwissel die de samenvatting tussentijds opnieuw opbouwt, laat de modelzin niet alsnog zien. */
    for(const en of [false,true])for(const donker of [false,true]){
      const L=`${motor} ${en?"EN":"NL"} ${donker?"donker":"licht"} tijdens wachten`,o=await open(browser,{nat:false,radar:radar(true),ms:1050,en,donker,waarschMs:600,waarsch:[{titel:"Code geel: windstoten",niveau:"geel",tekst:"Windstoten.",van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Zuid-Holland",plaatsSpecifiek:true,landelijk:false}]}),{page}=o;
      await page.waitForFunction(()=>window.__spoor.some(x=>x.temp)||!document.getElementById("brief")?.hasAttribute("data-knmi-briefing-pending")&&window.S?.d,null,{timeout:15000});
      if(en)await page.waitForFunction(()=>document.documentElement.lang.startsWith("en"));
      const w=await page.evaluate(()=>{const e=document.getElementById("brief"),r=e.querySelector(".brief-rest"),a=getComputedStyle(e,"::after"),k=r&&r.getClientRects()[0],m=document.createElement("canvas").getContext("2d");m.font=a.fontWeight+" "+a.fontSize+" "+a.fontFamily;
        const b=e.getBoundingClientRect(),breed=m.measureText(a.content).width;
        return {rest:r&&getComputedStyle(r).visibility,rest_dicht:e.getAttribute("aria-hidden"),busy:e.getAttribute("aria-busy"),neerslag:getComputedStyle(e).visibility,status:a.content,zicht:a.visibility,vrij:!!k&&(k.top-b.top>14||k.left-b.left>=breed)};});
      if(process.env.RADAR_BEELD)await page.screenshot({path:path.join(process.env.RADAR_BEELD,`wacht-${motor}-${en?"en":"nl"}-${donker?"donker":"licht"}.png`)});
      eis(w.rest==="visible"&&w.neerslag==="hidden"&&w.rest_dicht===null&&w.busy==="true"&&w.zicht==="visible"&&(en?/Updating the forecast/:/Verwachting wordt bijgewerkt/).test(w.status)&&w.vrij,`${L}: wachtstand ${JSON.stringify(w)}`);
      await klaar(page,"Rotterdam");await page.waitForTimeout(500);
      const s=await page.evaluate(()=>__spoor);eis(!s.some(x=>DROOGMODEL.test(x.regen)),`${L}: modelzin zichtbaar na tussentijdse opbouw`);
      if(process.env.RADAR_BEELD)await page.screenshot({path:path.join(process.env.RADAR_BEELD,`klaar-${motor}-${en?"en":"nl"}-${donker?"donker":"licht"}.png`)});
      await o.context.close();
    }
    /* Korte neerslagzin: "Het regent nu." is smaller dan de status; dan wacht de hele samenvatting, zonder overlap. */
    {const L=`${motor} korte neerslagzin`,o=await open(browser,{nat:true,laat:true,radar:radar(false),ms:900}),{page}=o;
      await page.waitForFunction(()=>{try{return !!S.d&&document.getElementById("brief").hasAttribute("data-knmi-briefing-pending");}catch(_){return false;}});
      const w=await page.evaluate(()=>{const e=document.getElementById("brief"),r=e.querySelector(".brief-rest");return {tekst:e.textContent.slice(0,60),rest:r?getComputedStyle(r).visibility:"hidden",aria:e.getAttribute("aria-hidden")};});
      eis(/^Het regent nu\.\s+(?!Ook)/.test(w.tekst)&&w.rest==="hidden"&&w.aria==="true",`${L}: ${JSON.stringify(w)}`);await klaar(page,"Rotterdam");await o.context.close();}
    /* Plaatswissel tijdens het wachten: niets van Rotterdam (20 graden, regen) blijft bij Utrecht (27 graden, droog). */
    {const L=`${motor} plaatswissel`,o=await open(browser,{nat:false,radar:radar(true),ms:1200}),{page,st}=o;
      await page.waitForFunction(()=>{try{return !!S.d;}catch(_){return false;}});Object.assign(st,{radar:radar(false),ms:600,nat:true});
      await page.evaluate(()=>{load(52.0907,5.1214,"Utrecht",false,true,"NL");});await klaar(page,"Utrecht");await page.waitForTimeout(1500);
      const s=(await page.evaluate(()=>__spoor)).filter(x=>x.plaats==="Utrecht");
      eis(RADARDROOG.test(s[s.length-1].regen)&&/27/.test(s[s.length-1].rest),`${L}: eind ${JSON.stringify(s[s.length-1])}`);
      eis(!s.some(x=>NAT.test(x.regen)||NATMODEL.test(x.regen)||/\b20 graden/.test(x.rest)),`${L}: tekst van de vorige plaats of weerlegde modelzin zichtbaar`);
      /* Terug naar Rotterdam uit de plaatscache terwijl Breda nog op de radar wacht: de cachesamenvatting blijft
         volledig verborgen, ook temperatuur en wind, tot het verse weer er is. */
      Object.assign(st,{radar:radar(false),ms:3000,nat:false});await page.evaluate(()=>{load(51.5719,4.7683,"Breda",false,true,"NL");});
      await page.waitForFunction(()=>S.label==="Breda"&&/\b23\b/.test(__spoor[__spoor.length-1].rest));
      Object.assign(st,{radar:radar(true),ms:900,nat:false,weerMs:500});
      const c=await page.evaluate(async()=>{window.__spoor.length=0;load(51.9244,4.4777,"Rotterdam",false,true,"NL");await new Promise(k=>setTimeout(k,200));const e=document.getElementById("brief"),r=e.querySelector(".brief-rest");
        return {q1:e.hasAttribute("data-q1-briefing-pending"),v:getComputedStyle(e).visibility,rest:r?getComputedStyle(r).visibility:"hidden",aria:e.getAttribute("aria-hidden")};});
      eis(c.q1&&c.v==="hidden"&&c.rest==="hidden"&&c.aria==="true",`${L}: cachesamenvatting zichtbaar vóór het verse weer ${JSON.stringify(c)}`);
      await klaar(page,"Rotterdam");await page.waitForTimeout(400);const t=await page.evaluate(()=>__spoor);
      eis(NAT.test(t[t.length-1].regen)&&!t.some(x=>x.plaats==="Rotterdam"&&DROOGMODEL.test(x.regen)),`${L}: terug uit cache toont weerlegde modelzin`);
      eis(!t.some(x=>x.plaats==="Rotterdam"&&x.temp&&!x.regen),`${L}: boven een cachesamenvatting blijft alles verborgen tot de radar er is`);
      assert.deepEqual(o.fouten,[],L);await o.context.close();}
  }finally{await browser.close();}
  if(METEN)console.log(`${motor}: ${fout.length} afwijkingen\n  `+fout.join("\n  "));
}
(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  try{if(process.env.RADAR_BROWSER!=="webkit")await controleer(chromium,"Chromium");if(process.env.RADAR_BROWSER!=="chromium")await controleer(webkit,"WebKit");
    if(process.env.RADAR_METEN!=="1")console.log("Radarwacht: de neerslagzin wacht hooguit 1 s op de radar en spreekt die nooit tegen; temperatuur en wind staan er direct (NL/EN, plaatswissel, cache, verouderde en ontbrekende radar).");
  }finally{server.close();}
})().catch(e=>{console.error(e);process.exit(1);});

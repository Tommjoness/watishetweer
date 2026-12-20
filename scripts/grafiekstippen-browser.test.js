"use strict";

/* Hoogste en laagste punt in de grafiek, op het finale artifact met de echte
   runtime, op 390 (mobiel) en 1366px (desktop).
   De testreeks heeft om 19-20 uur een plateau van 16,4° en pas om 22 uur het
   echte dal van 15,6°: allebei "16°". De volle stip hoort bij het echte dal,
   niet bij het eerdere plateau, en ligt dus nooit hoger (of bij de max nooit
   lager) dan een ander punt met een cijfer.
   Elk temperatuurpunt heeft dezelfde volle stip (2,2 op de telefoon, 3 vanaf
   tablet); piek en dal vallen op door hun cijfer, niet door een grotere stip.
   Iedere stip staat boven een tijd op de as (eigenaar, 29 september): valt
   piek of dal tussen twee astijden, dan staat het vette cijfer er zonder stip.
   Iedere tijd op de as heeft een stip en haar eigen temperatuur, ook het
   eerste uur naast "nu" en een uur vlak naast piek of dal (eigenaar,
   1 oktober). Een tweede reeks bootst die situatie na (Almere, 1 oktober):
   het dal valt tussen twee astijden en noemt afgerond dezelfde waarde als de
   astijd ernaast; dan is dat astijdcijfer het vette cijfer, zonder los
   tweede cijfer.

   Draait na: npm run build:cloudflare */

const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium}=require("playwright");
const {bouw}=require("../data.js");

const OUT=path.join(__dirname,"..","public");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

/* Mobiel toont 24 uur vanaf 14:00, desktop de rest van vandaag: beide vensters
   bevatten het plateau en het dal. */
const REEKSEN={
  plateau:{laagste:15.6,
    vandaag:{14:20.2,15:20.9,16:21.4,17:21.6,18:20.3,19:16.4,20:16.4,21:16.8,22:15.6,23:15.8},
    morgen:{0:16.3,1:16.9,2:17.2,3:17.4,4:17.5,5:17.6,6:17.8,7:18.1,8:18.6,9:19.2,10:19.8,11:20.3,12:20.6,13:20.8}},
  /* Dal van 13,2° om 07:00, tussen de astijden; 06:00 en 05:00 tonen ook 13°. */
  dalTussenAstijden:{laagste:13.2,metPiek:false,
    vandaag:{14:19.4,15:19.3,16:18.9,17:18.2,18:17.4,19:16.6,20:15.9,21:15.4,22:15.0,23:14.6},
    morgen:{0:14.3,1:14.0,2:13.8,3:13.6,4:13.5,5:13.4,6:13.4,7:13.2,8:13.6,9:14.4,10:15.5,11:16.6,12:17.5,13:18.2}}
};
let REEKS=REEKSEN.plateau;
function fixture(reeks=REEKS){
  const VANDAAG=reeks.vandaag,MORGEN=reeks.morgen;
  const d=bouw({temp:(u,dag)=>dag===0&&u in VANDAAG?VANDAAG[u]:dag===1&&u in MORGEN?MORGEN[u]:18,som:0});
  d.latitude=52.09;d.longitude=5.12;d.daily.sunshine_duration=d.daily.time.map(()=>21600);
  d.current.temperature_2m=18.4;
  const h=d.hourly;
  while(h.time.length<194){const i=h.time.length,v=h.time[i-1];for(const k of Object.keys(h))if(k!=="time"&&Array.isArray(h[k]))h[k].push(h[k][i%24]);h.time.push(new Date(Date.parse(v+"Z")+3600000).toISOString().slice(0,16));}
  return d;
}
const types={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml",".json":"application/json",".png":"image/png"};
const server=http.createServer((req,res)=>{
  let p=new URL(req.url,"http://localhost").pathname;if(p.endsWith("/"))p+="index.html";
  const f=path.join(OUT,p);
  if(!f.startsWith(OUT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"content-type":types[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(res);
});

async function open(browser,root,w,h){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:"nl-NL",timezoneId:"Europe/Amsterdam",serviceWorkers:"block",isMobile:w<700,hasTouch:w<700});
  const page=await context.newPage(),fouten=[];
  page.on("pageerror",e=>fouten.push(String(e)));
  /* 14:39 in Amsterdam, het uur van de actuele meting in de fixture */
  await page.addInitScript(()=>{const N=Date,s=N.now(),e=N.parse("2026-07-22T12:39:00Z");class F extends N{constructor(...a){super(...(a.length?a:[e+N.now()-s]));}static now(){return e+N.now()-s;}}window.Date=F;});
  await page.route("**/*",async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==="api.open-meteo.com"||u.pathname==="/api/forecast")return r.fulfill({json:fixture()});
    if(u.hostname==="air-quality-api.open-meteo.com")return r.fulfill({json:{current:{european_aqi:22},hourly:{time:["2026-07-22T10:00"],grass_pollen:[0],birch_pollen:[0],alder_pollen:[0],mugwort_pollen:[0],ragweed_pollen:[0],olive_pollen:[0]}}});
    if(u.pathname==="/api/waarschuwingen")return r.fulfill({json:{bron:"test",dekking:true,land:"NL",lijst:[]}});
    if(u.pathname==="/api/neerslag")return r.fulfill({json:{nowcast:null,actueel:null,bron:"test"}});
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{beschikbaar:false}});
    if(u.origin!==root)return r.fulfill({status:204,body:""});
    return r.continue();
  });
  await page.goto(root+"/weer/utrecht/",{waitUntil:"domcontentloaded"});
  await page.waitForSelector("#app",{state:"visible",timeout:15000});
  await page.waitForFunction(()=>typeof S!=="undefined"&&S.geo&&document.querySelector("#chart text[data-mobile-temp-marker],#chart text[data-desktop-temp-marker]"),null,{timeout:15000});
  await sleep(1200);
  return {context,page,fouten};
}

function meet(){
  const svg=document.getElementById("chart"),g=S.geo;
  const T=g.T.map(Number);
  const zichtbaar=g.M?T.slice(0,24):T;
  const stippen=[...svg.querySelectorAll("[data-mobile-temp-marker-dot],[data-desktop-temp-marker-dot]")].map(el=>{
    const type=el.getAttribute("data-mobile-temp-marker-dot")||el.getAttribute("data-desktop-temp-marker-dot");
    const cx=Number(el.getAttribute("cx")),cy=Number(el.getAttribute("cy"));
    /* Het datapunt onder de stip: het uur waarvan x samenvalt met de stip. */
    let i=null,d=Infinity;zichtbaar.forEach((_,k)=>{const dx=Math.abs(Number(g.x(k))-cx);if(dx<d){d=dx;i=k;}});
    return {type,cx,cy,i,dx:d,waarde:T[i],yPunt:Number(g.y(T[i]))};
  });
  /* Het vette piek/dal-cijfer en het uur waar het bij hoort. */
  const cijfers=[...svg.querySelectorAll("text[data-mobile-temp-marker],text[data-desktop-temp-marker]")].map(el=>{
    const type=el.getAttribute("data-mobile-temp-marker")||el.getAttribute("data-desktop-temp-marker");
    const v=el.getAttribute("data-mobile-temp-marker-index")??el.getAttribute("data-desktop-temp-marker-index");
    const i=v!==null&&v!==""?Number(v):null;
    return {type,i,tekst:el.textContent.trim(),waarde:i===null?null:T[i]};
  });
  /* Uren met een tijd op de as. */
  const asUren=[...svg.querySelectorAll("text")].filter(el=>!el.closest("#scrub")&&!el.closest("g[data-q4-rain-periods]")&&el.getAttribute("display")!=="none"&&/^\d{2}:00$/.test(el.textContent.trim())).map(el=>{
    if(el.hasAttribute("data-mobile-hour-index"))return Number(el.getAttribute("data-mobile-hour-index"));
    const t=el.textContent.trim(),lx=Number(el.getAttribute("x"));let best=null;
    zichtbaar.forEach((_,k)=>{if(String(g.TI[k]).slice(11,16)===t&&(best===null||Math.abs(g.x(k)-lx)<Math.abs(g.x(best)-lx)))best=k;});
    return best;
  }).filter(k=>k!==null);
  /* Punten die een cijfer dragen: op mobiel de drie-uursankers, op desktop alle uren met een label. */
  const gelabeld=g.M
    ?[...svg.querySelectorAll("[data-mobile-temp-index]")].map(el=>Number(el.getAttribute("data-mobile-temp-index")))
    :[...svg.querySelectorAll("circle[data-temp-index]")].map(el=>Number(el.getAttribute("data-temp-index")));
  /* Per astijd: een zichtbare stip op het punt en een zichtbaar cijfer dat bij
     dat uur hoort (via zijn index) en de waarde van dat punt noemt. */
  const zichtbaarEl=el=>el.getAttribute("display")!=="none"&&el.getClientRects().length>0;
  const cirkels=[...svg.querySelectorAll("circle")].filter(c=>!c.closest("#scrub")&&zichtbaarEl(c)&&!/carmine/.test(c.getAttribute("fill")||""));
  const tempTeksten=[...svg.querySelectorAll("text")].filter(el=>!el.closest("#scrub")&&zichtbaarEl(el)&&/^-?\d+°$/.test(el.textContent.trim()));
  const indexVan=el=>{for(const a of ["data-mobile-temp-index","data-mobile-temp-marker-index","data-desktop-temp-anker","data-desktop-temp-marker-index"]){const v=el.getAttribute(a);if(v!==null&&v!=="")return Number(v);}return null;};
  const astijden=asUren.map(i=>{
    const x=Number(g.x(i)),y=Number(g.y(T[i]));
    const stip=cirkels.some(c=>Math.abs(Number(c.getAttribute("cx"))-x)<=1&&Math.abs(Number(c.getAttribute("cy"))-y)<=1);
    const cijfer=tempTeksten.find(el=>indexVan(el)===i);
    return {tijd:String(g.TI[i]).slice(11,16),i,stip,cijfer:cijfer?cijfer.textContent.trim():null,verwacht:Math.round(T[i])+"°"};
  });
  /* Telefoon: past het cijfer van het eerste uur nergens naast de nu-lijn,
     dan noemt "nu 18°" de temperatuur van dat uur. */
  const nuTekst=[...svg.querySelectorAll("text")].find(el=>/^nu(\s|$)/.test(el.textContent.trim()));
  const nuAnker=nuTekst&&nuTekst.hasAttribute("data-mobile-temp-anchor-index")?Number(nuTekst.getAttribute("data-mobile-temp-anchor-index")):null;
  return {M:!!g.M,zichtbaar,stippen,cijfers,asUren,astijden,nuAnker,gelabeld:[...new Set(gelabeld)].filter(i=>Number.isInteger(i)&&i<zichtbaar.length).sort((a,b)=>a-b),
    tijden:g.TI.slice(0,zichtbaar.length)};
}


/* F01 (herstel PR #668): het nu-label keert na een uitwijking voor de selectielijn altijd terug naar zijn
   rustpositie, ook als er tijdens de selectie opnieuw geplaatst wordt (uuras-herstel, nu-polish en fontload
   plannen na het tekenen nog rondes), in het Nederlands én Engels en op smalle schermen.
   De rondes lopen op een stilgezette klok, zodat ze deterministisch tijdens de selectie vallen. */
const KLOK_NU=new Date("2026-07-22T12:39:00Z");
async function openKlok(browser,root,w,h,taal,reeks=REEKS){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:taal==="en"?"en-GB":"nl-NL",timezoneId:"Europe/Amsterdam",serviceWorkers:"block",isMobile:w<700,hasTouch:w<700});
  const page=await context.newPage(),fouten=[];
  page.on("pageerror",e=>fouten.push(String(e)));
  if(taal==="en")await page.addInitScript(()=>{try{localStorage.setItem("weerbriefing.taal.v1","en");}catch(_){}});
  await page.clock.install({time:KLOK_NU});
  await page.clock.pauseAt(new Date(KLOK_NU.getTime()+1000));
  await page.route("**/*",async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==="api.open-meteo.com"||u.pathname==="/api/forecast")return r.fulfill({json:fixture(reeks)});
    if(u.hostname==="air-quality-api.open-meteo.com")return r.fulfill({json:{current:{european_aqi:22},hourly:{time:["2026-07-22T10:00"],grass_pollen:[0],birch_pollen:[0],alder_pollen:[0],mugwort_pollen:[0],ragweed_pollen:[0]}}});
    if(u.pathname==="/api/waarschuwingen")return r.fulfill({json:{bron:"test",dekking:true,land:"NL",lijst:[]}});
    if(u.pathname==="/api/neerslag")return r.fulfill({json:{nowcast:null,actueel:null,bron:"test"}});
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{beschikbaar:false}});
    if(u.origin!==root)return r.fulfill({status:204,body:""});
    return r.continue();
  });
  await page.goto(root+"/weer/utrecht/",{waitUntil:"domcontentloaded"});
  /* Stap de klok in kleine stukken tot de grafiek er staat; de geplande rondes (120 en 350 ms) liggen dan nog vooruit. */
  for(let k=0;k<600;k++){
    await page.clock.runFor(10);
    if(await page.evaluate(()=>typeof S!=="undefined"&&S.geo&&!!document.querySelector("#chart #hit")&&!!document.querySelector("#chart text[data-mobile-temp-marker],#chart text[data-desktop-temp-marker]")))break;
    await sleep(20);
  }
  return {context,page,fouten};
}
const nuPlek=page=>page.evaluate(()=>{
  const nu=[...document.querySelectorAll("#chart text")].find(el=>/^(?:nu|now)\s/.test(el.textContent.trim()));
  if(!nu)return null;
  return {x:Number(nu.getAttribute("x")),y:Number(nu.getAttribute("y")),dy:Number(nu.getAttribute("dy"))||0,weg:nu.getAttribute("display")==="none",tekst:nu.textContent.trim()};
});
const kies=(page,uur)=>page.evaluate(i=>{
  const svg=document.getElementById("chart"),g=S.geo,r=svg.getBoundingClientRect(),sc=r.width/g.W;
  svg.querySelector("#hit").dispatchEvent(new PointerEvent("pointermove",{clientX:r.left+g.x(i)*sc,clientY:r.top+g.pt*sc,pointerType:"mouse"}));
},uur);
const laatLos=page=>page.evaluate(()=>document.querySelector("#chart #hit").dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"})));
const gelijk=(a,b)=>a&&b&&Math.abs(a.x-b.x)<0.01&&Math.abs(a.y-b.y)<0.01&&a.dy===b.dy&&a.weg===b.weg;
async function herplaatsingProeven(browser,root){
  const rapport=[];
  /* Afzonderlijke reeks: bij een afkoeling raakt de verkorte lijn het rustvak van Nu werkelijk. */
  const botsingReeks={...REEKSEN.dalTussenAstijden,vandaag:{...REEKSEN.dalTussenAstijden.vandaag,14:18.4,15:17.2,16:14.5,17:14.5,18:15.5}};
  const openBotsing=(...args)=>openKlok(...args,botsingReeks);
  const kiesBotsing=async(page,uur,label)=>{
    const vak=await page.evaluate(()=>{const nu=[...document.querySelectorAll("#chart text")].find(el=>/^(?:nu|now)\s/.test(el.textContent.trim()));const b=nu.getBBox();return {x:b.x,y:b.y,w:b.width,h:b.height};});
    await kies(page,uur);
    const lijn=await page.evaluate(()=>{const l=document.querySelector("#chart #scrub > line");return l&&["x1","y1","x2","y2"].map(k=>Number(l.getAttribute(k)));});
    assert(lijn&&lijn.every(Number.isFinite)&&lijn[0]===lijn[2]&&lijn[0]>vak.x&&lijn[0]<vak.x+vak.w&&Math.min(lijn[1],lijn[3])<vak.y+vak.h&&Math.max(lijn[1],lijn[3])>vak.y,label+": fixture moet een echte lijnbotsing veroorzaken "+JSON.stringify({vak,lijn}));
  };
  for(const taal of ["nl","en"])for(const [w,h] of [[320,700],[390,844]]){
    const label=taal+" "+w+"px";
    /* Controle: dezelfde pagina zonder selectie, na alle geplande rondes. */
    const ctl=await openBotsing(browser,root,w,h,taal);
    await ctl.page.clock.runFor(3000);
    const rust=await nuPlek(ctl.page);
    await ctl.context.close();
    assert(rust&&!rust.weg,label+": de controlepagina heeft geen zichtbaar nu-label");

    /* 1 en 2: herplaatsing tijdens een actieve selectie, meerdere opeenvolgende rondes, daarna loslaten. */
    const t=await openBotsing(browser,root,w,h,taal);
    try{
      await kiesBotsing(t.page,2,label);
      const uitgeweken=await nuPlek(t.page);
      assert(uitgeweken&&!uitgeweken.weg&&!gelijk(uitgeweken,rust),label+": het nu-label wijkt niet uit voor de selectielijn bij uur 2 (proef zegt niets)");
      const ronden=[];
      for(let k=0;k<5;k++){await t.page.clock.runFor(200);ronden.push(await nuPlek(t.page));}
      ronden.forEach((p,k)=>assert(p&&!p.weg&&gelijk(p,ronden[0]),label+": plaatsingsronde "+k+" schuift het uitgeweken label: "+JSON.stringify([ronden[0],p])));
      await laatLos(t.page);await t.page.clock.runFor(100);
      const terug=await nuPlek(t.page);
      assert(gelijk(terug,rust),label+": na een plaatsingsronde tijdens de selectie keert het nu-label niet terug naar de rustpositie "+JSON.stringify({rust,terug}));
      /* Nogmaals kiezen en loslaten (andere uren) laat de rustpositie niet verschuiven. */
      for(const uur of [3,1,2]){await kies(t.page,uur);await t.page.clock.runFor(150);await laatLos(t.page);await t.page.clock.runFor(100);}
      assert(gelijk(await nuPlek(t.page),rust),label+": de rustpositie verschuift na opeenvolgende selecties");

      /* 4: herplaatsing terwijl het label tijdelijk verborgen is (de toestand die plaatsNuBijSelectie zelf zet). */
      await kiesBotsing(t.page,2,label);
      await t.page.evaluate(()=>{const nu=[...document.querySelectorAll("#chart text")].find(el=>/^(?:nu|now)\s/.test(el.textContent.trim()));nu.setAttribute("display","none");nu.setAttribute("data-now-select-verborgen","1");});
      await t.page.clock.runFor(600);
      await laatLos(t.page);await t.page.clock.runFor(100);
      assert(gelijk(await nuPlek(t.page),rust),label+": na een tijdelijk verborgen label keert het nu-label niet terug op de rustpositie");
      assert.deepEqual(t.fouten,[],label+": runtimefouten "+t.fouten.join(" | "));
    }finally{await t.context.close();}
    rapport.push(label);
  }

  /* 5: werkelijk gewijzigde grafiekgeometrie: na een selectie en een andere breedte staat het label op de nieuwe,
     niet op een verouderde rustpositie. Controle: dezelfde breedte direct geladen. */
  for(const taal of ["nl","en"]){
    const label=taal+" 390 naar 360px";
    const ctl=await openBotsing(browser,root,360,800,taal);await ctl.page.clock.runFor(3000);
    const rust=await nuPlek(ctl.page);await ctl.context.close();
    const t=await openBotsing(browser,root,390,844,taal);
    try{
      await kiesBotsing(t.page,2,label);await t.page.clock.runFor(600);
      await t.page.setViewportSize({width:360,height:800});
      await t.page.clock.runFor(3000);
      await t.page.waitForFunction(()=>!!document.querySelector("#chart #hit"));
      await laatLos(t.page);await t.page.clock.runFor(200);
      const nu=await nuPlek(t.page);
      assert(gelijk(nu,rust),label+": verouderde rustpositie na gewijzigde geometrie "+JSON.stringify({rust,nu}));
    }finally{await t.context.close();}
    rapport.push(label);
  }
  return rapport;
}


/* F01-R1 (herstel PR #668): na een plaatsingsronde tijdens de selectie meet de runtime de getekende box van het
   uitgeweken label; die box hoort bij een andere plek dan de bewaarde rustoorsprong. Zonder normalisatie
   rekenen kandidaten en botsingsvakken vanaf de verkeerde plek: het label springt dan naar een plek die de
   selectielijn of de temperatuurcurve raakt, en blijft er na het loslaten staan.
   Steile synthetische curve (daling naar 2°), hele verloop vaste waarden zodat de proef herhaalbaar is. */
const STEIL_REEKS=(()=>{
  const w=[18.7,19.9,18.5,19.5,15.7,9.8,11.1,11.5,10.8,7.9,7.2,2,5.9,2,2,7,8.5,10.2,16.5,12.8,12.6,11,12.9,15.5];
  const vandaag={},morgen={};
  for(let u=14;u<24;u++)vandaag[u]=w[u-14];
  for(let u=0;u<14;u++)morgen[u]=w[u+10];
  return {laagste:2,vandaag,morgen};
})();
const nuMeting=(page,uur)=>page.evaluate(uurIndex=>{
  const svg=document.getElementById("chart");
  const nu=[...svg.querySelectorAll("text")].find(el=>/^(?:nu|now)\s/.test(el.textContent.trim()));
  if(!nu)return null;
  /* Werkelijk getekende box in SVG-eenheden, niet de geschatte box uit de plaatsingslogica. */
  const b=nu.getBBox();
  const lijn=svg.querySelector("#scrub > line");
  const l=lijn?{x:Number(lijn.getAttribute("x1")),y1:Math.min(Number(lijn.getAttribute("y1")),Number(lijn.getAttribute("y2"))),y2:Math.max(Number(lijn.getAttribute("y1")),Number(lijn.getAttribute("y2")))}:null;
  const lijnRaakt=!!l&&l.x>=b.x-0.5&&l.x<=b.x+b.width+0.5&&b.y+b.height>=l.y1&&b.y<=l.y2;
  const pad=svg.querySelector("path[data-mobile-smooth-line]")||svg.querySelector("path[data-mobile-line-points]");
  let curveRaakt=0,curveLengte=0;
  if(pad){const L=curveLengte=pad.getTotalLength();for(let s=0;s<=L;s+=0.5){const p=pad.getPointAtLength(s);if(p.x>=b.x-1&&p.x<=b.x+b.width+1&&p.y>=b.y-1&&p.y<=b.y+b.height+1)curveRaakt++;}}
  /* Overige zichtbare tekst (uurankers, asgetallen, tijden): het label mag er niet overheen staan. */
  const tekstRaakt=[...svg.querySelectorAll("text")].filter(t=>t!==nu&&!t.closest("#scrub")&&t.getAttribute("display")!=="none"&&t.getClientRects().length&&t.textContent.trim()).filter(t=>{
    const o=t.getBBox();return b.x<o.x+o.width-0.5&&b.x+b.width>o.x+0.5&&b.y<o.y+o.height-0.5&&b.y+b.height>o.y+0.5;
  }).map(t=>t.textContent.trim());
  /* Temperatuurankers per uur (zoals de runtime ze bouwt): een achterblijvend extra anker valt hier op. */
  const ankers=[...svg.querySelectorAll("text[data-mobile-temp-index]")].filter(t=>!t.closest("#scrub")&&t.getAttribute("display")!=="none").map(t=>t.getAttribute("data-mobile-temp-index")+":"+t.textContent.trim()).sort().join(" ");
  /* De voorvertoning van het gekozen uur: #scrub in modus voorvertoning met de lijn op de x van dat uur. */
  const scrub=svg.querySelector("#scrub");
  const verwachtX=uurIndex!=null&&typeof S!=="undefined"&&S.geo&&typeof S.geo.x==="function"?Number(S.geo.x(uurIndex)):null;
  return {x:Number(nu.getAttribute("x")),y:Number(nu.getAttribute("y")),weg:nu.getAttribute("display")==="none",lijnRaakt,curveRaakt,curveAanwezig:curveLengte>20,lijnAanwezig:!!l,modus:scrub?scrub.getAttribute("data-modus"):null,lijnX:l?l.x:null,verwachtX,tekstRaakt,ankers};
},uur);
/* Een botsingsmeting telt alleen als de werkelijke curve er is en, tijdens een selectie, de zichtbare voorvertoningslijn
   van het gekozen uur (data-modus=voorvertoning, lijn op de x van dat uur). Ontbrekende geometrie is geen geslaagde controle. */
const eisCurve=(m,k)=>assert(m&&m.curveAanwezig,k+": de temperatuurcurve ontbreekt, dus de botsingsmeting is ongeldig "+JSON.stringify(m));
const eisVoorvertoning=(m,k)=>{
  eisCurve(m,k);
  assert(m.lijnAanwezig&&m.modus==="voorvertoning",k+": de voorvertoningslijn ontbreekt of staat niet in modus voorvertoning "+JSON.stringify(m));
  assert(Number.isFinite(m.verwachtX)&&Number.isFinite(m.lijnX)&&Math.abs(m.lijnX-m.verwachtX)<0.5,k+": de voorvertoningslijn staat niet op de x van het gekozen uur "+JSON.stringify(m));
};
const zelfdePlek=(a,b)=>a&&b&&Math.abs(a.x-b.x)<0.01&&Math.abs(a.y-b.y)<0.01;
async function curveHerplaatsingProeven(browser,root){
  const rapport=[];
  const bewaard=REEKS;REEKS=STEIL_REEKS;
  try{
    for(const taal of ["en","nl"])for(const [w,h] of [[390,844],[320,700]]){
      const label="steile curve "+taal+" "+w+"px";
      const ctl=await openKlok(browser,root,w,h,taal);
      await ctl.page.clock.runFor(3000);
      const rust=await nuMeting(ctl.page);
      await ctl.context.close();
      eisCurve(rust,label+" (rust)");
      assert(rust&&!rust.weg&&!rust.curveRaakt,label+": de rustpositie zelf raakt de curve of ontbreekt "+JSON.stringify(rust));
      for(const uur of [2,3,4,5])for(const stap of [10,130,230,400]){
        const k=label+", uur "+uur+", na "+stap+" ms";
        /* A. Afzonderlijke verse context: loslaten onmiddellijk na deze ene klokstap, zonder latere ronde die een loslaatfout maskeert. */
        const e=await openKlok(browser,root,w,h,taal);
        try{
          await kies(e.page,uur);
          await e.page.clock.runFor(stap);
          const sel=await nuMeting(e.page,uur);
          eisVoorvertoning(sel,k+" (direct loslaten)");
          assert(!sel.weg&&!sel.lijnRaakt&&!sel.curveRaakt&&!sel.tekstRaakt.length,k+" (direct loslaten): tijdens de selectie botst het label "+JSON.stringify(sel));
          await laatLos(e.page);
          const direct=await nuMeting(e.page,uur);
          eisCurve(direct,k+" (direct loslaten)");
          assert(zelfdePlek(direct,rust)&&!direct.curveRaakt&&!direct.lijnRaakt&&!direct.tekstRaakt.length,k+" (direct loslaten): na loslaten staat het label niet op de rustpositie of botst het "+JSON.stringify({rust,direct}));
          assert.deepEqual(e.fouten,[],k+" (direct loslaten): runtimefouten "+e.fouten.join(" | "));
        }finally{await e.context.close();}
        /* Stap 10 ms ligt vóór de eerste herstelronde (120 ms) en bestaat alleen als afzonderlijke proef; 130, 230 en 400 draaien ook de meer-rondentest. */
        if(stap===10)continue;
        const t=await openKlok(browser,root,w,h,taal);
        try{
          await kies(t.page,uur);
          const ronden=[];
          for(const d of [stap,200,200]){await t.page.clock.runFor(d);ronden.push(await nuMeting(t.page,uur));}
          /* Na iedere ronde: zichtbaar, geen selectielijn, geen curve, en dezelfde plek als de ronde ervoor. */
          ronden.forEach((m,i)=>{
            eisVoorvertoning(m,k+": ronde "+i);
            assert(m&&!m.weg,k+": ronde "+i+" verbergt het label of ontbreekt");
            assert(!m.lijnRaakt,k+": ronde "+i+" zet het label op de selectielijn "+JSON.stringify(m));
            assert(!m.curveRaakt,k+": ronde "+i+" zet het label op de temperatuurcurve "+JSON.stringify(m));
            assert(zelfdePlek(m,ronden[0]),k+": het label wisselt tussen plaatsingsrondes "+JSON.stringify([ronden[0],m]));
          });
          /* Direct na het loslaten meten, zonder dat de klok loopt: een latere herstelronde mag een loslaatfout niet maskeren. */
          await laatLos(t.page);
          const na=await nuMeting(t.page,uur);
          eisCurve(na,k);
          assert(zelfdePlek(na,rust)&&!na.curveRaakt&&!na.lijnRaakt,k+": na loslaten staat het label niet op de rustpositie of raakt het de curve "+JSON.stringify({rust,na}));
          assert.deepEqual(t.fouten,[],k+": runtimefouten "+t.fouten.join(" | "));
        }finally{await t.context.close();}
      }
      rapport.push(label);
    }
  }finally{REEKS=bewaard;}
  return rapport;
}


/* F01-R2 (herstel PR #668): piekNu, een curve die op het nu-uur piekt en daarna steil daalt. In het Engels herkende
   de temperatuurankerlogica het label "now" niet: het label telde als gewone tekst, de gereserveerde plek rechtsboven
   de nu-stip ontbrak en tijdens een selectie verscheen een extra uuranker (index 0) dat na loslaten bleef; de
   rustpositie hing zo van de selectiegeschiedenis af. Nu en now hoeven op mobiel dezelfde plaatsing en dezelfde ankers
   te geven, met of zonder selectie.
   Per combinatie een verse context; de loslaatmeting gebeurt zonder dat de klok verder loopt. */
const PIEKNU_REEKS=(()=>{
  const w=Array.from({length:24},(_,k)=>k<4?18+k*3.5:32-(k-3)*3);
  const vandaag={},morgen={};
  for(let u=14;u<24;u++)vandaag[u]=w[u-14];
  for(let u=0;u<14;u++)morgen[u]=w[u+10];
  return {laagste:Math.min(...w),vandaag,morgen};
})();
async function piekNuProeven(browser,root){
  const rapport=[];
  const bewaard=REEKS;REEKS=PIEKNU_REEKS;
  try{
    const rustPer={};
    for(const [w,h] of [[320,700],[390,844],[430,900]])for(const taal of ["nl","en"]){
      const label="piekNu "+taal+" "+w+"px";
      const ctl=await openKlok(browser,root,w,h,taal);
      await ctl.page.clock.runFor(3000);
      const rust=await nuMeting(ctl.page);
      await ctl.context.close();
      assert(rust&&!rust.weg&&rust.curveAanwezig&&!rust.curveRaakt&&!rust.tekstRaakt.length,label+": rustpositie ongeldig (curve ontbreekt of raakt, of tekst eroverheen) "+JSON.stringify(rust));
      rustPer[taal+w]=rust;
      for(const uur of [3,4])for(const stap of [10,130,400]){
        const k=label+", uur "+uur+", loslaten na "+stap+" ms";
        const t=await openKlok(browser,root,w,h,taal);
        try{
          await kies(t.page,uur);
          await t.page.clock.runFor(stap);
          /* Meting is pas geldig met de werkelijke curve en de actieve voorvertoningslijn. */
          const sel=await nuMeting(t.page,uur);
          eisVoorvertoning(sel,k);
          assert(!sel.weg&&!sel.lijnRaakt&&!sel.curveRaakt&&!sel.tekstRaakt.length,k+": tijdens de selectie botst het label "+JSON.stringify(sel));
          assert.equal(sel.ankers,rust.ankers,k+": tijdens de selectie verschijnt of verdwijnt een uuranker");
          await laatLos(t.page);
          const na=await nuMeting(t.page,uur);
          eisCurve(na,k+" (na loslaten)");
          assert(zelfdePlek(na,rust),k+": rustpositie na loslaten wijkt af van de grafiek zonder selectie "+JSON.stringify({rust,na}));
          assert(!na.curveRaakt&&!na.lijnRaakt&&!na.tekstRaakt.length,k+": na loslaten botst het label "+JSON.stringify(na));
          assert.equal(na.ankers,rust.ankers,k+": na loslaten blijft een extra of ontbrekend uuranker staan");
          /* En na alle overige rondes nog steeds. */
          await t.page.clock.runFor(3000);
          const laat=await nuMeting(t.page);
          assert(zelfdePlek(laat,rust)&&laat.ankers===rust.ankers,k+": na de laatste ronde wijkt de rustpositie of het ankerpatroon af "+JSON.stringify({rust,laat}));
          assert.deepEqual(t.fouten,[],k+": runtimefouten "+t.fouten.join(" | "));
        }finally{await t.context.close();}
      }
      rapport.push(label);
    }
    /* Nederlands en Engels geven op mobiel dezelfde plaatsing en dezelfde ankers (bij gelijke labelbreedte: alleen de ankers). */
    for(const w of [320,390,430])assert.equal(rustPer["en"+w].ankers,rustPer["nl"+w].ankers,"piekNu "+w+"px: Engels en Nederlands tonen niet dezelfde uurankers");
  }finally{REEKS=bewaard;}
  return rapport;
}

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const root="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    for(const [naam,reeks] of Object.entries(REEKSEN))for(const [w,h] of [[390,844],[820,1180],[1366,900],[1920,1080]]){
      REEKS=reeks;
      const label=naam+" "+w+"px";
      const {context,page,fouten}=await open(browser,root,w,h);
      try{
        const m=await page.evaluate(meet);
        const laagste=Math.min(...m.zichtbaar),hoogste=Math.max(...m.zichtbaar);
        assert.equal(laagste,reeks.laagste,label+": de testreeks moet het dal van "+reeks.laagste+"° in beeld hebben");
        /* Iedere astijd: stip en eigen temperatuur. */
        const selectieFouten=await page.evaluate(async()=>{
          const svg=document.getElementById("chart"),hit=svg.querySelector("#hit"),scrub=svg.querySelector("#scrub");
          const nu=[...svg.querySelectorAll("text")].find(el=>/^nu\s/.test(el.textContent.trim()));
          const g=S.geo,r=svg.getBoundingClientRect(),schaal=r.width/g.W;
          const fouten=[];
          const plek=()=>[nu.getAttribute("x"),nu.getAttribute("y")].join(",");
          scrub.style.display="none";
          await Promise.resolve();
          const begin=plek(),rustvak=nu.getBBox();
            const labels=()=>[...svg.querySelectorAll("text")].filter(t=>!t.closest("#scrub")&&t.getAttribute("display")!=="none"&&t.getClientRects().length&&/^-?\d+°$/.test(t.textContent.trim()));
            const rustLabels=new Map(labels().map(t=>[t,[t.getAttribute("x"),t.getAttribute("y")].join(",")]));
          for(const [i,v] of g.T.entries()){
            if(!Number.isFinite(v))continue;
            hit.dispatchEvent(new PointerEvent("pointermove",{clientX:r.left+g.x(i)*schaal,clientY:r.top+g.pt*schaal,pointerType:"mouse"}));
            await Promise.resolve();
            const kruis=svg.querySelector("#scrub > line"),stijl=kruis&&getComputedStyle(kruis);
            if(!nu?.getClientRects().length||!stijl||stijl.maskImage!=="none"){
              fouten.push(i);continue;
            }
            /* UX-19: de selectielijn eindigt exact in het centrum van de gekozen stip,
               zowel bij een piek als bij een dal en op ieder geldig uur. */
            const stip=scrub.querySelector(":scope > circle");
            const bijna=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<0.01;
            const y1=Number(kruis.getAttribute("y1")),y2=Number(kruis.getAttribute("y2"));
            const x1=Number(kruis.getAttribute("x1")),x2=Number(kruis.getAttribute("x2"));
            if(!stip||!bijna(x1,g.x(i))||!bijna(x2,g.x(i))||!bijna(y1,g.pt)||!bijna(y2,g.y(v))||!bijna(x2,Number(stip.getAttribute("cx")))||!bijna(y2,Number(stip.getAttribute("cy"))))fouten.push({uur:i,reden:"selectielijn eindigt niet in stip",x1,x2,y1,y2});
            const tempLabels=[...svg.querySelectorAll("text")].filter(t=>!t.closest("#scrub")&&t.getAttribute("display")!=="none"&&t.getClientRects().length&&/^-?\d+°$/.test(t.textContent.trim()));
            const lengte=Math.abs(y2-y1),boven=Math.min(y1,y2),gaten=[];
                  const delen=stijl.strokeDasharray==="none"?[]:stijl.strokeDasharray.split(/[, ]+/).filter(Boolean).map(parseFloat);
                  for(const t of tempLabels){const vak=t.getBBox(),rand=(Number(t.getAttribute("stroke-width"))||0)/2;
                  /* Onafhankelijke browsergeometrie inclusief de zichtbare tekstcontour. */
                  if(x1>=vak.x-rand-1&&x1<=vak.x+vak.width+rand+1){const a=Math.max(0,vak.y-rand-boven-1.5),b=Math.min(lengte,vak.y+vak.height+rand-boven+1.5);if(b>a)gaten.push(y2>=y1?[a,b]:[lengte-b,lengte-a]);}
                    if(!delen.length&&x1>vak.x&&x1<vak.x+vak.width&&boven<vak.y+vak.height&&boven+lengte>vak.y)fouten.push({uur:i,reden:"selectielijn door temperatuurtekst",tekst:t.textContent.trim()});}
                  const sam=[];for(const [a,b] of gaten.sort((a,b)=>a[0]-b[0])){const l=sam.at(-1);if(l&&a<=l[1])l[1]=Math.max(l[1],b);else sam.push([a,b]);}
                  if(delen.length){
                    const verwacht=[];let pos=0;for(const [a,b] of sam){verwacht.push(a-pos,b-a);pos=b;}verwacht.push(lengte-pos,0);
                    if(!sam.length||delen.length!==verwacht.length||delen.some((d,j)=>!Number.isFinite(d)||Math.abs(d-verwacht[j])>.05))fouten.push({uur:i,reden:"onderbreking buiten label",delen,verwacht});
                  }
                  for(const t of rustLabels.keys())if(!t.isConnected||!tempLabels.includes(t))fouten.push({uur:i,reden:"temperatuurlabel verdwenen",tekst:t.textContent.trim()});
            const b=nu.getBBox(),x=Number(kruis.getAttribute("x1"));
            if(x>=b.x&&x<=b.x+b.width&&Number(kruis.getAttribute("y1"))<b.y+b.height&&Number(kruis.getAttribute("y2"))>b.y)fouten.push(i);
            if((x<rustvak.x-3||x>rustvak.x+rustvak.width+3)&&plek()!==begin)fouten.push(i);
          }
          hit.dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}));
          scrub.style.display="none";
          await Promise.resolve();
          if(plek()!==begin)fouten.push("rustpositie");
                  if(svg.querySelector("#scrub > line[stroke-dasharray]"))fouten.push("onderbreking niet opgeruimd");
            for(const [t,pos] of rustLabels)if(!t.isConnected||!labels().includes(t)||[t.getAttribute("x"),t.getAttribute("y")].join(",")!==pos)fouten.push({reden:"temperatuurlabel niet hersteld",tekst:t.textContent.trim()});
          return fouten;
        });
        assert.deepEqual(selectieFouten,[],label+": selectielijn en labels: "+JSON.stringify(selectieFouten));
        /* Desktop: het nu-label houdt rechts van de rode lijn een vrije plek. */
        if(w>=1100){
          const nu=await page.evaluate(()=>{const svg=document.getElementById("chart"),t=[...svg.querySelectorAll("text")].filter(e=>!e.closest("#scrub")&&e.getAttribute("display")!=="none"&&e.getClientRects().length);
            const nu=t.find(e=>/^nu /.test(e.textContent.trim())),lijn=[...svg.querySelectorAll("line")].find(l=>/carmine/.test(l.getAttribute("stroke")||"")&&!l.hasAttribute("data-nu-aanloop"));
            if(!nu||!lijn)return null;const r=nu.getBoundingClientRect(),lr=lijn.getBoundingClientRect();
            const raakt=t.filter(e=>e!==nu).filter(e=>{const b=e.getBoundingClientRect();return b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;}).map(e=>e.textContent.trim());
            const sr=svg.getBoundingClientRect();
            return {rechts:r.left>=lr.right+1,raakt,svgBinnen:r.right<=sr.right+0.5};});
          assert(nu&&nu.rechts,label+": het nu-label staat niet vrij rechts van de rode nu-lijn");
          assert(nu.svgBinnen,label+": het nu-label valt buiten de grafiek");
          assert.deepEqual(nu.raakt,[],label+": het nu-label raakt andere tekst");
        }
        if(m.nuAnker!==null)assert(m.M&&m.nuAnker===m.asUren[0],label+": alleen op de telefoon en alleen het eerste uur mag zijn temperatuur aan het nu-label overlaten");
        const leeg=m.astijden.filter(a=>a.i!==m.nuAnker&&(!a.stip||a.cijfer!==a.verwacht)).map(a=>a.tijd+(a.stip?"":" zonder stip")+(a.cijfer===a.verwacht?"":" cijfer "+(a.cijfer||"ontbreekt")+" (verwacht "+a.verwacht+")"));
        assert.deepEqual(leeg,[],label+": astijden zonder stip of eigen temperatuur: "+leeg.join(", "));
        const min=m.cijfers.find(s=>s.type==="min"),max=m.cijfers.find(s=>s.type==="max");
        assert(min&&Number.isInteger(min.i),label+": geen cijfer voor het laagste punt");
        /* In de tweede reeks begint het desktopvenster na het hoogste punt en
           stijgt de reeks links buiten beeld: dan is er bewust geen piek. */
        if(reeks.metPiek!==false)assert(max&&Number.isInteger(max.i),label+": geen cijfer voor het hoogste punt");
        for(const s of [min,max].filter(Boolean)){
          const tijd=m.tijden[s.i].slice(11,16),stip=m.stippen.find(x=>x.type===s.type);
          assert.equal(s.tekst,Math.round(s.waarde)+"°",label+": het "+s.type+"-cijfer om "+tijd+" noemt niet de waarde van zijn punt");
          /* Een stip precies dan als er een tijd onder het punt staat. */
          if(m.asUren.includes(s.i)){
            assert(stip&&stip.i===s.i&&stip.dx<=1,label+": de "+s.type+" om "+tijd+" staat boven een astijd maar heeft geen stip op het punt");
            assert(Math.abs(stip.cy-stip.yPunt)<=1,label+": de "+s.type+"-stip ligt niet op de lijn");
          }else assert(!stip,label+": de "+s.type+" om "+tijd+" staat tussen twee astijden maar heeft toch een stip");
          /* Het cijfer bij de stip klopt met het echte extreem. */
          assert.equal(Math.round(s.waarde),Math.round(s.type==="min"?laagste:hoogste),label+": de "+s.type+"-stip om "+tijd+" ("+s.waarde+"°) toont niet het echte "+(s.type==="min"?"laagste":"hoogste")+" punt");
          /* Geen ander punt met een cijfer ligt voorbij de stip. */
          const voorbij=m.gelabeld.filter(i=>s.type==="min"?m.zichtbaar[i]<s.waarde:m.zichtbaar[i]>s.waarde).map(i=>m.tijden[i].slice(11,16)+" "+m.zichtbaar[i]+"°");
          assert.deepEqual(voorbij,[],label+": de "+s.type+"-stip om "+tijd+" ("+s.waarde+"°) ligt "+(s.type==="min"?"hoger":"lager")+" dan deze punten met een cijfer");
        }
        /* Het vette cijfer staat op het echte extreem, of (als dat tussen twee
           astijden valt) op een astijd die afgerond dezelfde waarde noemt. */
        for(const [s,echt] of [[min,laagste],[max,hoogste]].filter(([s])=>s)){
          if(m.zichtbaar[s.i]!==echt)assert(m.asUren.includes(s.i)&&Math.round(m.zichtbaar[s.i])===Math.round(echt),label+": het "+s.type+"-cijfer staat niet op het echte extreem en ook niet op een astijd met dezelfde afgeronde waarde");
        }
        /* Geen los tweede cijfer met dezelfde waarde vlak naast een astijd. */
        const dubbel=m.cijfers.filter(s=>!m.asUren.includes(s.i)&&m.astijden.some(a=>Math.abs(a.i-s.i)<=1&&a.cijfer===s.tekst));
        assert.deepEqual(dubbel,[],label+": piek of dal staat als los tweede cijfer naast een astijd met dezelfde waarde");
        /* Het eerdere plateau van 16,4° om 19-20 uur is niet het dal. */
        if(naam==="plateau")assert(!["19:00","20:00"].includes(m.tijden[min.i].slice(11,16)),label+": de min-stip staat op het plateau van 16,4° in plaats van bij het dal van 15,6°");
        /* Elk temperatuurpunt heeft dezelfde volle stip; piek en dal vallen op door hun cijfer, niet door een grotere stip. */
        const stippen=await page.evaluate(()=>[...document.querySelectorAll("#chart circle")].filter(c=>!c.closest("#scrub")&&c.getClientRects().length&&c.getAttribute("fill")!=="var(--carmine)"
          &&(c.hasAttribute("data-temp-index")||c.hasAttribute("data-mobile-temp-marker-dot")||c.hasAttribute("data-desktop-temp-marker-dot")))
          .map(c=>({r:Number(c.getAttribute("r")),dekking:Number(getComputedStyle(c).opacity),kleur:getComputedStyle(c).fill,cx:Number(c.getAttribute("cx"))})));
        /* Iedere stip staat boven een tijd op de as. */
        const zonderTijd=await page.evaluate(()=>{const g=S.geo,svg=document.getElementById("chart");
          const tijden=[...svg.querySelectorAll("text")].filter(el=>!el.closest("#scrub")&&!el.closest("g[data-q4-rain-periods]")&&el.getAttribute("display")!=="none"&&/^\d{2}:00$/.test(el.textContent.trim()));
          const n=g.M?Math.min(24,g.T.length):g.T.length,dichtst=px=>{let b=0;for(let k=1;k<n;k++)if(Math.abs(g.x(k)-px)<Math.abs(g.x(b)-px))b=k;return b;};
          const uren=new Set(tijden.map(el=>el.hasAttribute("data-mobile-hour-index")?Number(el.getAttribute("data-mobile-hour-index")):(()=>{const t=el.textContent.trim(),lx=Number(el.getAttribute("x"));let b=null;for(let k=0;k<n;k++)if(String(g.TI[k]).slice(11,16)===t&&(b===null||Math.abs(g.x(k)-lx)<Math.abs(g.x(b)-lx)))b=k;return b;})()));
          return [...svg.querySelectorAll("circle")].filter(c=>!c.closest("#scrub")&&c.getClientRects().length&&c.getAttribute("fill")!=="var(--carmine)"&&(c.hasAttribute("data-temp-index")||c.hasAttribute("data-mobile-temp-marker-dot")||c.hasAttribute("data-desktop-temp-marker-dot")))
            .map(c=>dichtst(Number(c.getAttribute("cx")))).filter(k=>!uren.has(k)).map(k=>String(g.TI[k]).slice(11,16));});
        assert.deepEqual(zonderTijd,[],label+": stippen zonder tijd op de as eronder");
        assert(stippen.length>=5,label+": te weinig temperatuurstippen ("+stippen.length+")");
        assert.deepEqual([...new Set(stippen.map(s=>s.r))],[w<760?2.2:3],label+": temperatuurstippen hebben niet overal dezelfde grootte: "+JSON.stringify(stippen.map(s=>s.r)));
        assert(stippen.every(s=>s.dekking===1),label+": sommige temperatuurstippen zijn doorzichtig: "+JSON.stringify(stippen.map(s=>s.dekking)));
        assert.equal(new Set(stippen.map(s=>s.kleur)).size,1,label+": temperatuurstippen hebben niet dezelfde kleur");
        assert.deepEqual(fouten,[],label+": runtimefouten "+fouten.join(" | "));
        const metStip=s=>m.asUren.includes(s.i)?"stip":"zonder stip";
        console.log("STIPPEN "+label+": "+stippen.length+" gelijke stippen (r "+stippen[0].r+"), alle boven een tijd, "+m.astijden.length+" astijden met stip en eigen temperatuur; min "+m.tijden[min.i].slice(11,16)+" ("+min.waarde+"°, "+metStip(min)+")"+(max?", max "+m.tijden[max.i].slice(11,16)+" ("+max.waarde+"°, "+metStip(max)+")":", geen piek in beeld")+".");
      }finally{await context.close();}
    }
  const proeven=await herplaatsingProeven(browser,root);
  console.log("NULABEL herplaatsing OK: "+proeven.join(", "));
  const curveProeven=await curveHerplaatsingProeven(browser,root);
  console.log("NULABEL steile curve OK: "+curveProeven.join(", "));
  const piekProeven=await piekNuProeven(browser,root);
  console.log("NULABEL piekNu OK: "+piekProeven.join(", "));
  }finally{await browser.close();server.close();}
  console.log("Grafiekstippen OK op 390, 820, 1366 en 1920px voor twee reeksen; het nu-label ontwijkt de selectielijn en staat op desktop rechts van de nu-lijn.");
})().catch(e=>{console.error(e);server.close();process.exit(1);});

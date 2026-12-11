"use strict";

/* Officiële waarschuwingen: statusovergangen, verversen en snelle locatiewissels op het finale artifact
   (public/), mobiel 390×844, met synthetische fixtures (geen netwerk).

   Bewaakt (eigenaar, 30 november 2026, CLS-herstel A1):
   - de briefing volgt iedere relevante overgang: actief → leeg, → geen dekking, → onbereikbare bron en terug,
     maar tekent niet opnieuw als er niets veranderde;
   - "Geen officiële waarschuwing." onder Opvallend alleen bij een gecontroleerde, lege officiële bron;
   - verversen van dezelfde waarschuwing laat geen laadmelding tussendoor zien en houdt een geopende uitklap open;
   - een late waarschuwing voor een vorige plaats verschijnt nooit bij de nieuwe plaats;
   - de vroege waarschuwingrequest wordt hergebruikt (één request per cold load);
   - wissel van een plaats met een lege, gecontroleerde bron naar een plaats met een vertraagde waarschuwingrequest:
     zolang het antwoord van de nieuwe plaats er niet is, staat er nooit "Geen officiële waarschuwing." onder Opvallend;
   - een kaart zonder uitklap (korte officiële tekst, Nederlands of anderstalig) noemt de bron zichtbaar in de
     metaregel (NL "Bron: MeteoAlarm.", EN "Source: MeteoAlarm."); een kaart met uitklap noemt hem in het uitklaplabel.
   Alles draait in Chromium en WebKit. */

const fs=require("fs");
const path=require("path");
const http=require("http");
const assert=require("assert");
const {chromium,webkit}=require("playwright");
const {bouw}=require("../data.js");

const ROOT=path.join(__dirname,"..","public");
const forecast=(()=>{
  const d=bouw({temp:u=>4+2*Math.sin(u/24*Math.PI*2),pp:()=>5,pr:()=>0,som:0});
  const h=d.hourly;
  h.rain=h.precipitation.slice();h.showers=Array(h.time.length).fill(0);h.snowfall=Array(h.time.length).fill(0);
  /* Zeer slecht zicht in de komende uren, zodat Opvallend zichtbaar is. */
  h.visibility=h.time.map((_,i)=>i%24<6?600:15000);
  d.current.rain=0;d.current.showers=0;d.current.snowfall=0;d.current.visibility=15000;
  d.latitude=52.35;d.longitude=5.26;d.daily.sunshine_duration=d.daily.time.map(()=>3*3600);
  return d;
})();
const air={current:{european_aqi:22,us_aqi:37},hourly:{time:[forecast.current.time],alder_pollen:[0],birch_pollen:[0],grass_pollen:[0],mugwort_pollen:[0],ragweed_pollen:[0],olive_pollen:[0]}};
const MIST={landelijk:false,plaatsSpecifiek:true,scope:"gebied",kleur:"geel",type:"mist",titel:"Code geel: mist",titelIsVertaling:true,
  tekst:"Plaatselijk komt dichte mist voor met zichtwaarden van minder dan 200 meter. Pas je rijgedrag aan.",tekstIngekort:false,taal:"nl-NL",
  niveau:"geel",niveauIsOfficieel:true,van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Flevoland"};

const server=http.createServer((req,res)=>{
  const pathname=(req.url||"").split("?")[0];
  const rel=pathname==="/"?"index.html":pathname.replace(/^\//,""),file=path.join(ROOT,rel);
  if(fs.existsSync(file)&&fs.statSync(file).isFile()){
    const types={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8",".woff2":"font/woff2",".png":"image/png",".svg":"image/svg+xml"};
    res.writeHead(200,{"content-type":types[path.extname(file).toLowerCase()]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(file).pipe(res);
  }else{res.writeHead(404);res.end("not found");}
});

async function nieuwePagina(browser){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
  const page=await context.newPage(),fouten=[];
  page.on("pageerror",e=>fouten.push(String(e)));
  page.on("console",m=>{if(m.type()==="error")fouten.push(m.text());});
  await page.addInitScript(({forecast,air,MIST})=>{
    const clone=x=>JSON.parse(JSON.stringify(x));
    const NativeDate=Date,nativeStart=NativeDate.now(),fixtureStart=NativeDate.parse("2026-07-22T12:00:00Z");
    class FixtureDate extends NativeDate{constructor(...a){super(...(a.length?a:[fixtureStart+(NativeDate.now()-nativeStart)]));}static now(){return fixtureStart+(NativeDate.now()-nativeStart);}}
    window.Date=FixtureDate;
    window.__w={payload:{bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[MIST]},delay:150,fout:false,perLat:null,aanvragen:[]};
    const antwoord=x=>({ok:true,status:200,json:async()=>clone(x),text:async()=>JSON.stringify(x)});
    window.fetch=async function(url){
      const u=String(url);
      if(u.includes("api.open-meteo.com/v1/forecast"))return antwoord(forecast);
      if(u.includes("air-quality-api.open-meteo.com"))return antwoord(air);
      if(u.includes("/api/waarschuwingen")){
        window.__w.aanvragen.push(u);
        const lat=Number(new URL(u,location.href).searchParams.get("lat"));
        const plan=window.__w.perLat&&window.__w.perLat[String(lat)]||{payload:window.__w.payload,delay:window.__w.delay,fout:window.__w.fout};
        await new Promise(r=>setTimeout(r,plan.delay));
        if(plan.fout)throw new TypeError("Failed to fetch");
        return antwoord(plan.payload);
      }
      if(u.includes("/api/neerslag"))return antwoord({nowcast:null,actueel:null,bron:"test"});
      return antwoord({});
    };
  },{forecast,air,MIST});
  return {context,page,fouten};
}
const toestand=page=>page.evaluate(()=>({
  status:document.getElementById("waarschuwingstatus")?.textContent.replace(/\s+/g," ").trim()||"",
  blokVerborgen:document.getElementById("waarschuwingen")?.hidden,
  brief:document.getElementById("brief")?.textContent.replace(/\s+/g," ").trim()||"",
  w:document.getElementById("waarschuwingen")?.textContent.replace(/\s+/g," ").trim()||"",
  kaarten:document.querySelectorAll("#waarschuwingen .waarsch").length,
  opvallend:document.getElementById("modelrisico")?.hidden?"":(document.getElementById("modelrisico")?.textContent||""),
  wstatus:S.waarschuwingStatus,lat:S.lat,aanvragen:window.__w.aanvragen.length}));
const ververs=async(page,instellen)=>{await page.evaluate(instellen);await page.evaluate(async()=>{await waarschuwingen();});await page.waitForTimeout(120);};

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const url=`http://127.0.0.1:${server.address().port}/?lat=52.35&lon=5.26&plaats=Statustest&land=NL`;
  for(const [bnaam,btype] of [["Chromium",chromium],["WebKit",webkit]]){
  const browser=await btype.launch({headless:true});
  try{
    /* 1. Statusovergangen en Opvallend */
    {
      const {context,page,fouten}=await nieuwePagina(browser);
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForSelector("#app",{state:"visible",timeout:8000});
      await page.waitForFunction(()=>document.querySelectorAll("#waarschuwingen .waarsch").length===1,null,{timeout:8000});
      await page.waitForTimeout(200);
      let t=await toestand(page);
      assert.equal(t.aanvragen,1,"cold load: de vroege waarschuwingrequest wordt hergebruikt (één request)");
      assert(/Officiële weerwaarschuwing: code geel voor mist/i.test(t.brief),"actief: briefing noemt de waarschuwing ("+t.brief.slice(0,120)+")");
      assert.equal(t.wstatus,"actief");
      assert(t.opvallend&&!/Geen officiële waarschuwing/.test(t.opvallend),"actief: Opvallend zonder 'Geen officiële waarschuwing' ("+t.opvallend+")");
      assert(/^Code geel 1 officiële waarschuwing: mist\. Bekijk de waarschuwing$/.test(t.status),"actief: statusregel ("+t.status+")");
      assert.equal(t.blokVerborgen,false,"actief: kaartblok zichtbaar");

      /* Aanraakvlakken (G2-C): op aanraakschermen minstens 44px hoog via ::after, zonder overlap met elkaar of
         met andere bedieningselementen; de statuslink brengt je naar de kaarten. */
      const vlakken=await page.evaluate(()=>{
        const grof=matchMedia("(pointer:coarse)").matches;
        const doelen=[...document.querySelectorAll("#waarschuwingstatus a.waarsch-status-link, #waarschuwingen details.waarsch-volledig > summary")];
        const vlak=el=>{const r=el.getBoundingClientRect(),h=parseFloat(getComputedStyle(el,"::after").height)||r.height,m=r.top+r.height/2;return {el,top:Math.min(r.top,m-h/2),bottom:Math.max(r.bottom,m+h/2),left:r.left,right:r.right,hoogte:Math.max(r.height,h)};};
        const v=doelen.map(vlak),overlap=[];
        const raakt=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
        /* Onderling: de vergrote vlakken mogen elkaar niet raken. Met andere bediening: overal in het vergrote
           vlak (elke 2px, vijf hoogtes) moet een tik het doel zelf raken; een ander element dat de tik krijgt is
           een overlap. (Een geometrische rechthoekvergelijking telt ook ingeklapte, niet aanraakbare menulinks.) */
        for(let i=0;i<v.length;i++){
          for(let j=i+1;j<v.length;j++)if(raakt(v[i],v[j]))overlap.push(i+"~"+j);
          const el=v[i].el;el.scrollIntoView({block:"center"});
          const r=el.getBoundingClientRect(),m=r.top+r.height/2;
          for(const dy of [-21,-12,0,12,21])for(let x=Math.ceil(r.left)+1;x<r.right-1;x+=2){
            const t=document.elementFromPoint(x,m+dy);
            if(t&&t!==el&&!el.contains(t))overlap.push(i+"~"+(t.id||t.className||t.tagName)+"@"+Math.round(x)+","+Math.round(m+dy));
          }
        }
        scrollTo(0,0);
        return {grof,aantal:v.length,minHoogte:Math.min(...v.map(x=>x.hoogte)),overlap};
      });
      /* Chromium emuleert een aanraakscherm altijd met pointer:coarse; de 44px-vlakken worden daar verplicht getoetst.
         Of Playwright-WebKit pointer:coarse emuleert, hangt af van de engine; zonder emulatie geldt de coarse-CSS daar
         niet en is er niets om te meten. Dat wordt dan expliciet gemeld, niet stil overgeslagen. */
      if(bnaam==="Chromium"||vlakken.grof){
        assert.equal(vlakken.grof,true,bnaam+": testcontext emuleert een aanraakscherm (pointer:coarse)");
        assert(vlakken.aantal>=2&&vlakken.minHoogte>=44,bnaam+": aanraakvlakken minstens 44px: "+JSON.stringify(vlakken));
        assert.deepEqual(vlakken.overlap,[],bnaam+": vergrote aanraakvlakken overlappen niet: "+JSON.stringify(vlakken.overlap));
      }else console.log(bnaam+": pointer:coarse wordt niet geëmuleerd; 44px-aanraakvlakken alleen in Chromium getoetst.");
      await page.click("#waarschuwingstatus a.waarsch-status-link");
      await page.waitForTimeout(300);
      const naLink=await page.evaluate(()=>({hash:location.hash,top:document.getElementById("waarschuwingen").getBoundingClientRect().top}));
      assert(naLink.hash==="#waarschuwingen"&&naLink.top>=0&&naLink.top<200,"statuslink brengt de kaarten in beeld: "+JSON.stringify(naLink));
      await page.evaluate(()=>{history.replaceState(null,"",location.pathname+location.search);scrollTo(0,0);});

      /* Verversen van dezelfde waarschuwing (bijgewerkte eindtijd): geen laadmelding tussendoor, uitklap blijft open,
         briefing niet opnieuw getekend. */
      await page.click("#waarschuwingen .waarsch details.waarsch-volledig > summary");
      assert(await page.evaluate(()=>document.querySelector("#waarschuwingen .waarsch details.waarsch-volledig").open),"uitklap opent");
      await page.evaluate(()=>{
        window.__laadFlits=false;window.__briefMutaties=0;
        new MutationObserver(()=>{if(document.querySelector('#waarschuwingen [data-ui-warning-loading="1"]'))window.__laadFlits=true;}).observe(document.getElementById("waarschuwingen"),{childList:true,subtree:true});
        new MutationObserver(()=>{window.__briefMutaties++;}).observe(document.getElementById("brief"),{childList:true,subtree:true,characterData:true});
      });
      await ververs(page,()=>{window.__w.payload=JSON.parse(JSON.stringify(window.__w.payload));window.__w.payload.lijst[0].tot="2026-07-22T22:00:00Z";});
      const na=await page.evaluate(()=>({open:document.querySelector("#waarschuwingen .waarsch details.waarsch-volledig")?.open,flits:window.__laadFlits,brief:window.__briefMutaties,meta:document.querySelector("#waarschuwingen .waarsch-meta")?.textContent||""}));
      assert.equal(na.open,true,"verversen houdt de geopende uitklap van dezelfde waarschuwing open");
      assert.equal(na.flits,false,"verversen toont geen tussentijdse laadmelding");
      assert.equal(na.brief,0,"verversen zonder statuswijziging tekent de briefing niet opnieuw");
      assert(/Geldig tot/.test(na.meta),"bijgewerkte geldigheid zichtbaar");

      /* actief → leeg */
      await ververs(page,()=>{window.__w.payload={bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[]};});
      t=await toestand(page);
      assert.equal(t.wstatus,"leeg");assert.equal(t.kaarten,0);
      assert(!/Officiële weerwaarschuwing/i.test(t.brief),"actief → leeg: waarschuwingszin verdwijnt uit de briefing ("+t.brief.slice(0,120)+")");
      assert(/Geen officiële weerwaarschuwingen voor deze locatie\./.test(t.w));
      assert(/Geen officiële waarschuwing\./.test(t.opvallend),"leeg en gecontroleerd: Opvallend vermeldt 'Geen officiële waarschuwing.'");
      assert.equal(t.status,"Geen officiële weerwaarschuwingen voor deze locatie.","leeg: statusregel toont de melding");
      assert.equal(t.blokVerborgen,true,"leeg: geen dubbele melding in het kaartblok");
      /* leeg → leeg: geen nieuwe briefingrender */
      await page.evaluate(()=>{window.__briefMutaties=0;});
      await ververs(page,()=>{});
      assert.equal(await page.evaluate(()=>window.__briefMutaties),0,"leeg → leeg tekent de briefing niet opnieuw");

      /* leeg → actief → geen dekking */
      await ververs(page,()=>{window.__w.payload={bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[window.__w.payload.lijst[0]||null].filter(Boolean)};});
      await ververs(page,()=>{window.__w.payload={bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[{landelijk:false,plaatsSpecifiek:true,scope:"gebied",kleur:"geel",type:"mist",titel:"Code geel: mist",titelIsVertaling:true,tekst:"Plaatselijk dichte mist.",taal:"nl-NL",niveau:"geel",niveauIsOfficieel:true,van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Flevoland"}]};});
      t=await toestand(page);assert.equal(t.wstatus,"actief");assert(/Officiële weerwaarschuwing/i.test(t.brief));
      await ververs(page,()=>{window.__w.payload={bron:null,dekking:false,land:"NL",lijst:[]};});
      t=await toestand(page);
      assert.equal(t.wstatus,"geen-dekking");assert(!/Officiële weerwaarschuwing:/i.test(t.brief),"actief → geen dekking: briefing zonder waarschuwing");
      assert(!/Geen officiële waarschuwing/.test(t.opvallend),"geen dekking: geen 'Geen officiële waarschuwing'");
      assert.equal(t.status,"Voor deze locatie kunnen we geen officiële weerwaarschuwingen tonen.","geen dekking: statusregel");

      /* geen dekking → actief → onbereikbare bron (fout) */
      await ververs(page,()=>{window.__w.payload={bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[{landelijk:false,plaatsSpecifiek:true,scope:"gebied",kleur:"oranje",type:"wind",titel:"Code oranje: windstoten",titelIsVertaling:true,tekst:"Zware windstoten.",taal:"nl-NL",niveau:"oranje",niveauIsOfficieel:true,van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Flevoland"}]};});
      t=await toestand(page);assert(/code oranje voor windstoten/i.test(t.brief),"geen dekking → actief: briefing noemt de nieuwe waarschuwing");
      await ververs(page,()=>{window.__w.fout=true;});
      t=await toestand(page);
      assert.equal(t.wstatus,"onbereikbaar");assert(/konden tijdelijk niet worden opgehaald/.test(t.w));
      assert(!/Officiële weerwaarschuwing:/i.test(t.brief),"actief → onbereikbaar: briefing zonder verouderde waarschuwing");
      assert(!/Geen officiële waarschuwing/.test(t.opvallend),"onbereikbaar: geen 'Geen officiële waarschuwing'");
      assert.equal(t.status,"Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald.","onbereikbaar: statusregel");
      /* onbereikbaar via dekking:false + reden */
      await ververs(page,()=>{window.__w.fout=false;window.__w.payload={bron:null,dekking:false,land:"NL",reden:"bron onbereikbaar",lijst:[]};});
      t=await toestand(page);assert.equal(t.wstatus,"onbereikbaar");
      assert.deepEqual(fouten,[],"statusovergangen zonder runtime-/consolefouten");
      await context.close();
    }
    /* 2. Snelle locatiewissel: een trage waarschuwing van plaats A verschijnt nooit bij plaats B. */
    {
      const {context,page,fouten}=await nieuwePagina(browser);
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForSelector("#app",{state:"visible",timeout:8000});
      await page.waitForTimeout(600);
      await page.evaluate(()=>{
        window.__w.perLat={"51.5":{payload:{bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[{landelijk:false,plaatsSpecifiek:true,scope:"gebied",kleur:"rood",type:"wind",titel:"Code rood: wind",titelIsVertaling:true,tekst:"Zeer zware windstoten.",taal:"nl-NL",niveau:"rood",niveauIsOfficieel:true,van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Zeeland"}]},delay:1500},
                         "53.2":{payload:{bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[]},delay:100}};
        load(51.5,3.6,"Plaats A",false,false,"NL");
        setTimeout(()=>load(53.2,6.5,"Plaats B",false,false,"NL"),40);
      });
      await page.waitForTimeout(2600);
      const t=await toestand(page);
      assert.equal(t.lat,53.2,"de laatst gekozen plaats is actief");
      assert.equal(t.kaarten,0,"de late waarschuwing van plaats A verschijnt niet bij plaats B ("+t.w+")");
      assert(!/Code rood/i.test(t.brief+" "+t.w),"geen briefing of kaart van plaats A");
      assert(/Geen officiële weerwaarschuwingen voor deze locatie\./.test(t.w));
      assert.deepEqual(fouten.filter(f=>!/AbortError|aborted/i.test(f)),[],"locatiewissel zonder runtime-/consolefouten");
      await context.close();
    }
    /* 3. Kolomindeling (eigenaar, 30 november 2026): telefoon één kolom, tablet twee, desktop maximaal drie;
       nooit meer kolommen dan kaarten, geen lege cel, geen overflow, sectiekop aanwezig, en een geopende uitklap
       rekt de buurkaart niet uit. */
    {
      const maak=(n)=>Array.from({length:n},(_,i)=>Object.assign({},MIST,{titel:["Code geel: mist","Code geel: gladheid","Code oranje: windstoten","Code geel: kustgevaar","Code rood: onweer"][i],type:["mist","sneeuw-ijzel","wind","kust","onweer"][i],niveau:["geel","geel","oranje","geel","rood"][i],kleur:["geel","geel","oranje","geel","rood"][i]}));
      const verwacht={390:[1,1,1,1,1],768:[1,2,2,2,2],1280:[1,2,3,3,3]};
      for(const breedte of [390,768,1280]){
        for(let n=1;n<=5;n++){
          const context=await browser.newContext({viewport:{width:breedte,height:900},serviceWorkers:"block"});
          const page=await context.newPage(),fouten=[];page.on("pageerror",e=>fouten.push(String(e)));
          await page.addInitScript(({forecast,air,lijst})=>{
            const clone=x=>JSON.parse(JSON.stringify(x)),antwoord=x=>({ok:true,status:200,json:async()=>clone(x),text:async()=>JSON.stringify(x)});
            const N=Date,s0=N.now(),f0=N.parse("2026-07-22T12:00:00Z");class F extends N{constructor(...a){super(...(a.length?a:[f0+(N.now()-s0)]));}static now(){return f0+(N.now()-s0);}}window.Date=F;
            window.fetch=async u=>{u=String(u);if(u.includes("api.open-meteo.com/v1/forecast"))return antwoord(forecast);if(u.includes("air-quality-api.open-meteo.com"))return antwoord(air);
              if(u.includes("/api/waarschuwingen"))return antwoord({bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst});if(u.includes("/api/neerslag"))return antwoord({nowcast:null,actueel:null,bron:"test"});return antwoord({});};
          },{forecast,air,lijst:maak(n)});
          await page.goto(url,{waitUntil:"domcontentloaded"});await page.waitForSelector("#app",{state:"visible",timeout:8000});
          await page.waitForFunction(k=>document.querySelectorAll("#waarschuwingen .waarsch").length===k,n,{timeout:8000});
          const m=await page.evaluate(()=>{const w=document.getElementById("waarschuwingen"),k=[...w.querySelectorAll(":scope > .waarsch")];
            const rijen=new Map();for(const c of k){const r=c.getBoundingClientRect(),t=Math.round(r.top);rijen.set(t,(rijen.get(t)||0)+1);}
            const wr=w.getBoundingClientRect(),cells=k.map(c=>c.getBoundingClientRect());
            return {kop:w.querySelector(":scope > h2.waarsch-sectiekop")?.textContent.trim()||"",eersteRij:[...rijen.values()][0],
              lijnBreed:Math.max(...cells.map(r=>Math.round(r.width))),blokBreed:Math.round(wr.width),
              overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,binnen:cells.every(r=>r.left>=wr.left-1&&r.right<=wr.right+1),
              leeg:(()=>{const kol=new Set(cells.map(r=>Math.round(r.left))).size,laatste=cells[cells.length-1];return kol>1&&cells.length%kol!==0&&Math.round(laatste.width)<Math.round(wr.width)-2&&Math.round(laatste.right)<Math.round(wr.right)-2;})()};});
          const kolommen=verwacht[breedte][n-1];
          assert.equal(m.kop,"Officiële weerwaarschuwingen",`${breedte}px/${n}: sectiekop`);
          assert.equal(m.eersteRij,kolommen,`${breedte}px/${n}: ${kolommen} kolom(men) verwacht, eerste rij ${m.eersteRij}`);
          assert(m.overflow<=1&&m.binnen,`${breedte}px/${n}: geen overflow (${m.overflow}px)`);
          assert.equal(m.leeg,false,`${breedte}px/${n}: lege cel in de laatste rij`);
          if(n>=2&&kolommen>=2){
            const voor=await page.evaluate(()=>document.querySelectorAll("#waarschuwingen > .waarsch")[1].getBoundingClientRect().height);
            await page.evaluate(()=>{document.querySelector("#waarschuwingen > .waarsch details.waarsch-volledig").open=true;});
            const na=await page.evaluate(()=>document.querySelectorAll("#waarschuwingen > .waarsch")[1].getBoundingClientRect().height);
            assert.equal(Math.round(na),Math.round(voor),`${breedte}px/${n}: geopende uitklap rekt de buurkaart uit (${voor} → ${na})`);
          }
          assert.deepEqual(fouten,[],`${breedte}px/${n}: geen paginafouten`);
          await context.close();
        }
      }
    }
    /* 4. Bronvermelding: korte officiële tekst zonder uitklap (NL en anderstalig, NL- en EN-weergave) noemt de bron
       zichtbaar in de metaregel; een lange tekst noemt hem in het uitklaplabel en niet dubbel in de metaregel. */
    for(const geval of [
      {naam:"kort NL",taal:null,w:{tekst:"Er worden zware windstoten verwacht.",taal:"nl-NL"},details:false,bron:"Bron: MeteoAlarm."},
      {naam:"kort NL, Engelse weergave",taal:"en",w:{tekst:"Er worden zware windstoten verwacht.",taal:"nl-NL"},details:false,bron:"Source: MeteoAlarm."},
      {naam:"kort Frans",taal:null,w:{tekst:"Rafales dangereuses possibles.",taal:"fr-FR",titelIsVertaling:false,titel:"Vents violents"},details:false,bron:"Bron: MeteoAlarm.",label:"Officiële brontekst (niet vertaald):"},
      {naam:"kort Frans, Engelse weergave",taal:"en",w:{tekst:"Rafales dangereuses possibles.",taal:"fr-FR",titelIsVertaling:false,titel:"Vents violents"},details:false,bron:"Source: MeteoAlarm.",label:"Official source text (not translated):"},
      {naam:"lang NL",taal:null,w:{tekst:"Er worden zware windstoten verwacht. Blijf binnen.",taal:"nl-NL"},details:true,samenvatting:"Volledige officiële tekst van MeteoAlarm"}
    ]){
      const {context,page,fouten}=await nieuwePagina(browser);
      await page.addInitScript(({w,taal})=>{window.__w.payload.lijst=[Object.assign({},window.__w.payload.lijst[0],w)];
        if(taal)try{localStorage.setItem("weerbriefing.taal.v1",taal);}catch(e){}},{w:geval.w,taal:geval.taal});
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>document.querySelectorAll("#waarschuwingen .waarsch").length===1,null,{timeout:8000});
      if(geval.taal)await page.waitForFunction(()=>document.documentElement.getAttribute("data-taal")==="en",null,{timeout:8000});
      await page.waitForTimeout(300);
      const k=await page.evaluate(()=>{const c=document.querySelector("#waarschuwingen .waarsch"),meta=c.querySelector(".waarsch-meta");
        return {details:!!c.querySelector("details"),samenvatting:(c.querySelector("summary")||{}).innerText||"",
          meta:meta?meta.innerText.replace(/\s+/g," ").trim():"",metaZichtbaar:!!(meta&&meta.getClientRects().length),
          label:(c.querySelector(".waarsch-bronlabel")||{}).innerText||"",tekst:c.innerText.replace(/\s+/g," ")};});
      const t=`${bnaam} ${geval.naam}`;
      assert.equal(k.details,geval.details,`${t}: uitklap ${geval.details?"verwacht":"niet verwacht"} (${k.tekst})`);
      if(geval.details){
        assert.equal(k.samenvatting.trim(),geval.samenvatting,`${t}: bron in het uitklaplabel`);
        assert(!/Bron:|Source:/.test(k.meta),`${t}: bron niet dubbel in de metaregel (${k.meta})`);
      }else{
        assert(k.metaZichtbaar&&k.meta.endsWith(geval.bron),`${t}: zichtbare bron in de metaregel ("${k.meta}")`);
        assert(k.tekst.includes(geval.w.tekst),`${t}: officiële tekst zichtbaar (${k.tekst})`);
      }
      if(geval.label)assert.equal(k.label.trim(),geval.label,`${t}: label anderstalige brontekst zichtbaar`);
      assert.deepEqual(fouten,[],`${t}: geen runtime-/consolefouten`);
      await context.close();
    }
    /* 5. Wissel van een plaats met een lege, gecontroleerde bron (Opvallend: "Geen officiële waarschuwing.") naar een
       plaats met een vertraagde waarschuwingrequest (3 s), met en zonder vertraagde weerdata. Bij elke DOM-wijziging
       en elk frame: de notitie staat nooit onder Opvallend terwijl de status niet "leeg" is, en nooit bij de nieuwe
       plaats voordat haar antwoord binnen is. */
    for(const weerVertraging of [0,1500])for(const uitkomst of ["actief","leeg"]){
      const {context,page,fouten}=await nieuwePagina(browser);
      await page.addInitScript(()=>{const f=window.fetch;window.fetch=async function(u){if(String(u).includes("api.open-meteo.com/v1/forecast")&&window.__weerVertraging)await new Promise(r=>setTimeout(r,window.__weerVertraging));return f.apply(this,arguments);};});
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForSelector("#app",{state:"visible",timeout:8000});
      await ververs(page,()=>{window.__w.payload={bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:[]};});
      await page.waitForTimeout(200);
      const voor=await toestand(page);
      assert.equal(voor.wstatus,"leeg",`${bnaam}: uitgangssituatie lege bron`);
      assert(/Geen officiële waarschuwing\./.test(voor.opvallend),`${bnaam}: uitgangssituatie heeft de notitie onder Opvallend`);
      await page.evaluate(({uitkomst,weerVertraging})=>{
        const w=Object.assign({},window.__w.payload.lijst[0]||{},{landelijk:false,plaatsSpecifiek:true,scope:"gebied",kleur:"oranje",type:"wind",titel:"Code oranje: windstoten",titelIsVertaling:true,
          tekst:"Zware windstoten verwacht.",tekstIngekort:false,taal:"nl-NL",niveau:"oranje",niveauIsOfficieel:true,van:"2026-07-22T10:00:00Z",tot:"2026-07-22T20:00:00Z",gebied:"Groningen"});
        window.__w.perLat={"53.2":{payload:{bron:"MeteoAlarm netherlands",dekking:true,land:"NL",plaatsSpecifiek:true,lijst:uitkomst==="actief"?[w]:[]},delay:3000}};
        window.__weerVertraging=weerVertraging;window.__afwijking=[];window.__waarnemingen=0;const t0=performance.now();
        const kijk=bron=>{window.__waarnemingen++;const m=document.getElementById("modelrisico"),dt=performance.now()-t0;
          const noot=!!(m&&!m.hidden&&m.textContent.includes("Geen officiële waarschuwing"));
          if(noot&&S.waarschuwingStatus!=="leeg")window.__afwijking.push({t:Math.round(dt),bron,status:S.waarschuwingStatus,lat:S.lat});
          if(noot&&S.lat===53.2&&dt<2900)window.__afwijking.push({t:Math.round(dt),bron:"nieuwe plaats vóór antwoord ("+bron+")",status:S.waarschuwingStatus,lat:S.lat});};
        window.__mo=new MutationObserver(()=>kijk("mutatie"));window.__mo.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
        const raf=()=>{kijk("frame");if(performance.now()-t0<3700)requestAnimationFrame(raf);};requestAnimationFrame(raf);
        load(53.2,6.5,"Plaats B",false,false,"NL");
      },{uitkomst,weerVertraging});
      await page.waitForTimeout(4000+weerVertraging);
      const r=await page.evaluate(()=>{window.__mo.disconnect();return {afwijking:window.__afwijking,n:window.__waarnemingen,status:S.waarschuwingStatus,lat:S.lat,
        opvallend:document.getElementById("modelrisico")?.hidden?"":(document.getElementById("modelrisico")?.textContent||"")};});
      const t=`${bnaam} wissel leeg → ${uitkomst} (weerdata +${weerVertraging} ms)`;
      assert(r.n>20,`${t}: te weinig waarnemingen (${r.n})`);
      assert.deepEqual(r.afwijking,[],`${t}: "Geen officiële waarschuwing." ten onrechte zichtbaar: ${JSON.stringify(r.afwijking.slice(0,3))}`);
      assert.equal(r.lat,53.2,`${t}: nieuwe plaats actief`);
      assert.equal(r.status,uitkomst,`${t}: eindstatus`);
      assert.equal(/Geen officiële waarschuwing\./.test(r.opvallend),uitkomst==="leeg",`${t}: notitie alleen bij een lege, gecontroleerde bron`);
      assert.deepEqual(fouten,[],`${t}: geen runtime-/consolefouten`);
      await context.close();
    }
    console.log(bnaam+": waarschuwingstatus groen: kolommen 1/2/3 per breedte en aantal zonder lege cel of overflow; actief/leeg/geen dekking/onbereikbaar volgen briefing en Opvallend zonder onnodige hertekening; verversen houdt uitklap open zonder laadmelding; late waarschuwing van een vorige plaats verschijnt niet; vroege request hergebruikt.");
  }finally{await browser.close();}
  }
  server.close();
})().catch(e=>{console.error(e);server.close();process.exit(1);});

"use strict";
/* Een tik op Uren, 7 dagen, Nacht of Lucht navigeert alleen: geen nieuw weerverzoek en geen nieuwe
   waarschuwingscontrole. Locatiewissels, Terug/Vooruit tussen plaatsen, handmatig en automatisch
   verversen en de reservebron blijven werken. Aangehaakt in browser-staff-audit-20260826.test.js
   (Chromium en WebKit). Met NAV_METEN=1 meet het bestand alleen en keurt het niets af. */
const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium,webkit}=require("playwright");
const {bouw}=require("./data.js");
const PUB=path.join(__dirname,"public"),METEN=process.env.NAV_METEN==="1";
const PLAATS={Almere:{lat:52.3702,lon:5.2141,tz:"Europe/Amsterdam",temp:21},Utrecht:{lat:52.0907,lon:5.1214,tz:"Europe/Amsterdam",temp:17}};
const LINKS=["#chart","#days","#nights","#aq"];
const weer=(temp,plek=PLAATS.Almere)=>{const d=bouw({tempNu:temp,wcNu:1,ccNu:25,pp:()=>22,som:3.2});d.current.temperature_2m=temp;d.current.apparent_temperature=temp;d.current.weather_code=1;d.current.precipitation=0;d.current.is_day=1;Object.assign(d,{latitude:plek.lat,longitude:plek.lon,timezone:plek.tz,utc_offset_seconds:7200});d.daily.sunshine_duration=d.daily.time.map(()=>7*3600);return d;};
const NU=(()=>{const d=weer(20);return Date.parse(d.current.time+"Z")-(Number(d.utc_offset_seconds)||0)*1000+15*60000;})();
const TYPES={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".css":"text/css",".woff2":"font/woff2",".png":"image/png",".svg":"image/svg+xml"};
const server=http.createServer((q,s)=>{
  let p=decodeURIComponent((q.url||"/").split("?")[0]);if(p.endsWith("/"))p+="index.html";
  const f=path.join(PUB,p);
  if(f.startsWith(PUB)&&fs.existsSync(f)&&fs.statSync(f).isFile()){s.writeHead(200,{"content-type":TYPES[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(s);}
  else{s.writeHead(404);s.end("not found");}
});
const basis=()=>`http://127.0.0.1:${server.address().port}`;
const urlVoor=(naam,anker="")=>`${basis()}/?lat=${PLAATS[naam].lat}&lon=${PLAATS[naam].lon}&plaats=${naam}&land=NL${anker}`;

async function open(browser,{reserve=false,url}={}){
  const context=await browser.newContext({viewport:{width:390,height:844},locale:"nl-NL",timezoneId:"Europe/Amsterdam",hasTouch:true,serviceWorkers:"block"});
  const page=await context.newPage(),vraag=[],fouten=[],stand={vertraag:0,reserve};
  page.on("pageerror",e=>fouten.push(String(e)));
  await page.clock.install({time:NU});
  const json=(r,o,status=200)=>r.fulfill({status,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify(o)}).catch(()=>{});
  const tel=(soort,u)=>vraag.push({soort,lat:Number(u.searchParams.get("latitude")||u.searchParams.get("lat"))});
  const weerVoor=lat=>{const p=Object.values(PLAATS).find(x=>Math.abs(x.lat-lat)<0.01)||PLAATS.Almere;return weer(p.temp,p);};
  await page.route(u=>u.origin!==basis()||u.pathname.startsWith("/api/"),async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==="geocoding-api.open-meteo.com"){
      const q=(u.searchParams.get("name")||"").toLowerCase(),t=Object.entries(PLAATS).find(([n])=>n.toLowerCase()===q);
      return json(r,{results:t?[{name:t[0],latitude:t[1].lat,longitude:t[1].lon,admin1:"Test",country_code:"NL"}]:[]});
    }
    if(u.hostname==="air-quality-api.open-meteo.com"){tel("lucht",u);return json(r,{current:{european_aqi:24,us_aqi:40},hourly:{time:[weer(20).current.time],alder_pollen:[0],birch_pollen:[0],grass_pollen:[2],mugwort_pollen:[0],ragweed_pollen:[0],olive_pollen:[0]}});}
    if(u.hostname==="api.open-meteo.com"){
      tel("verwachting",u);if(stand.vertraag)await new Promise(k=>setTimeout(k,stand.vertraag));
      return stand.reserve?json(r,{error:true},503):json(r,weerVoor(Number(u.searchParams.get("latitude"))));
    }
    if(u.pathname==="/api/forecast"){tel("reserve",u);return json(r,Object.assign(weerVoor(Number(u.searchParams.get("lat"))),{provider:"visualcrossing"}));}
    if(u.pathname==="/api/waarschuwingen"){tel("waarschuwingen",u);return json(r,{bron:"test",dekking:true,land:"NL",lijst:[]});}
    if(u.pathname==="/api/neerslag"){tel("neerslag",u);return json(r,{beschikbaar:false,provider:"knmi",reden:"niet beschikbaar"});}
    if(u.pathname==="/api/plaatsnaam")return json(r,{naam:null,land:null,bron:"test"});
    return r.abort();
  });
  await page.goto(url||urlVoor("Almere"),{waitUntil:"load"});
  return {context,page,vraag,fouten,stand};
}
const wachtPlaats=(page,naam)=>page.waitForFunction(n=>{try{return S.label===n&&!!S.d&&document.getElementById("place")?.getAttribute("aria-label")===n&&document.getElementById("app")?.getAttribute("aria-busy")!=="true"&&new URLSearchParams(location.search).get("plaats")===n;}catch(_){return false;}},naam,{timeout:20000}).catch(async e=>{
  const d=await page.evaluate(()=>{let s=null;try{s={label:S.label,data:!!S.d};}catch(x){s=String(x);}return {s,url:location.href,plaats:document.getElementById("place")?.getAttribute("aria-label"),bezig:document.getElementById("app")?.getAttribute("aria-busy"),status:document.getElementById("state")?.textContent};}).catch(String);
  throw new Error(`wachten op ${naam} mislukt: ${JSON.stringify(d)} (${e.name})`);
});
/* Wachten tot er een halve seconde geen aanvraag bijkomt en de waarschuwingscontrole klaar is. */
async function rust(page,vraag){
  await page.waitForFunction(()=>!/controleren…/.test(document.getElementById("waarschuwingen")?.innerText||""),null,{timeout:20000});
  let n=-1;while(n!==vraag.length){n=vraag.length;await page.waitForTimeout(500);}
}
const volg=page=>page.evaluate(()=>{
  window.__data=S.d;window.__controleren=0;
  window.__mo&&window.__mo.disconnect();
  window.__mo=new MutationObserver(()=>{if(/controleren…/.test(document.getElementById("waarschuwingen")?.textContent||""))window.__controleren++;});
  window.__mo.observe(document.getElementById("waarschuwingen"),{childList:true,subtree:true,characterData:true});
});
const stand=page=>page.evaluate(()=>({hash:location.hash,plaats:S.label,zelfdeData:S.d===window.__data,controleren:window.__controleren,overloop:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
const inBeeld=(page,h)=>page.waitForFunction(x=>{const e=document.querySelector(x);if(!e)return false;const b=e.getBoundingClientRect();return b.height>0&&b.top<innerHeight&&b.bottom>0;},h,{timeout:5000});
const soorten=v=>v.reduce((a,x)=>(a[x.soort]=(a[x.soort]||0)+1,a),{});
const link=(page,h)=>page.locator(`.mobile-section-nav a[href="${h}"]`);

async function controleer(type,naam){
  const browser=await type.launch({headless:true});
  const eis=(ok,tekst)=>{if(!METEN)assert(ok,`${naam}: ${tekst}`);};
  const geen=(vraag,s,wat)=>{
    eis(vraag.length===0,`${wat}: ${vraag.length} aanvragen (${JSON.stringify(soorten(vraag))}), verwacht 0`);
    eis(s.zelfdeData&&s.controleren===0,`${wat}: weer of waarschuwingen opnieuw opgebouwd (${JSON.stringify(s)})`);
  };
  try{
    /* 1. Aantikken, toetsenbord en Terug binnen dezelfde plaats: nul aanvragen. */
    let t=await open(browser),{page,vraag}=t;
    await wachtPlaats(page,"Almere");await rust(page,vraag);
    const start=soorten(vraag),perTik=[];
    for(const h of LINKS){
      await volg(page);vraag.length=0;await link(page,h).tap();await inBeeld(page,h);await rust(page,vraag);
      const s=await stand(page);perTik.push([h,vraag.length,soorten(vraag)]);
      assert.equal(s.hash,h,`${naam}: adres volgt de tik niet`);assert.equal(s.plaats,"Almere",`${naam}: plaats wijzigt`);assert(s.overloop<=1,`${naam}: overloop na ${h}`);
      geen(vraag,s,`tik op ${h}`);
    }
    await volg(page);vraag.length=0;await link(page,"#chart").focus();await page.keyboard.press("Enter");await inBeeld(page,"#chart");await rust(page,vraag);
    const toets=vraag.length;assert.equal((await stand(page)).hash,"#chart");geen(vraag,await stand(page),"Enter op Uren");
    /* Tweede tik op hetzelfde onderdeel brengt de bezoeker er opnieuw heen. */
    await page.evaluate(()=>scrollTo(0,0));vraag.length=0;await link(page,"#chart").tap();await inBeeld(page,"#chart");await rust(page,vraag);geen(vraag,await stand(page),"herhaalde tik");
    vraag.length=0;await page.goBack();await page.waitForFunction(()=>location.hash==="#aq");await rust(page,vraag);
    const terug=vraag.length;geen(vraag,await stand(page),"Terug tussen onderdelen");
    console.log(`  ${naam}: eerste laadronde ${JSON.stringify(start)}; per tik ${JSON.stringify(perTik)}; Enter ${toets}; Terug ${terug}`);
    if(METEN){await t.context.close();return;}

    /* 2. Handmatig verversen na een tik haalt wel nieuw weer op. */
    vraag.length=0;await page.locator("#ververs").click();await page.waitForFunction(()=>S.d!==window.__data,null,{timeout:20000});await rust(page,vraag);
    assert(soorten(vraag).verwachting>=1&&soorten(vraag).waarschuwingen>=1,`${naam}: Ververs haalt niets op (${JSON.stringify(soorten(vraag))})`);
    /* 3. Automatisch verversen: waarschuwingen na 5 minuten, verwachting na 15 minuten. */
    await link(page,"#days").tap();await rust(page,vraag);
    vraag.length=0;await page.clock.runFor(6*60000);await rust(page,vraag);
    assert(soorten(vraag).waarschuwingen>=1&&!soorten(vraag).verwachting,`${naam}: automatische waarschuwingscontrole wijkt af (${JSON.stringify(soorten(vraag))})`);
    vraag.length=0;await page.clock.runFor(11*60000);await rust(page,vraag);
    assert(soorten(vraag).verwachting>=1,`${naam}: automatische weerverversing ontbreekt (${JSON.stringify(soorten(vraag))})`);

    /* 4. Andere plaats kiezen vanaf een anker, en met Terug en Vooruit wisselen. */
    const kies=async(n,klaar=true)=>{await page.locator("#q").fill(n);await page.clock.runFor(1000);const k=page.locator("#res div[data-lat]").filter({hasText:n}).first();await k.waitFor({timeout:5000});await k.click();if(klaar){await wachtPlaats(page,n);await rust(page,vraag);}};
    vraag.length=0;await kies("Utrecht");
    assert(vraag.some(v=>v.soort==="verwachting"&&Math.abs(v.lat-PLAATS.Utrecht.lat)<.01),`${naam}: nieuwe plaats haalt geen weer op`);
    assert.equal(new URL(page.url()).hash,"",`${naam}: nieuwe plaats houdt het oude anker vast`);
    await volg(page);vraag.length=0;await link(page,"#nights").tap();await inBeeld(page,"#nights");await rust(page,vraag);geen(vraag,await stand(page),"tik na plaatswissel");
    vraag.length=0;await page.goBack();await page.waitForFunction(()=>location.hash==="");await rust(page,vraag);geen(vraag,await stand(page),"Terug naar de plaats zonder anker");
    vraag.length=0;await page.goBack();await wachtPlaats(page,"Almere");await rust(page,vraag);
    assert(vraag.some(v=>v.soort==="verwachting"&&Math.abs(v.lat-PLAATS.Almere.lat)<.01),`${naam}: Terug naar Almere haalt geen weer op`);
    assert.equal(new URL(page.url()).hash,"#days",`${naam}: Terug herstelt het anker van Almere niet`);
    vraag.length=0;await page.goForward();await wachtPlaats(page,"Utrecht");await rust(page,vraag);
    assert(vraag.some(v=>v.soort==="verwachting"&&Math.abs(v.lat-PLAATS.Utrecht.lat)<.01),`${naam}: Vooruit naar Utrecht haalt geen weer op`);

    /* 5. Een tik terwijl een andere plaats nog laadt, breekt die plaatswissel niet af. */
    t.stand.vertraag=1500;await kies("Almere",false);vraag.length=0;await page.evaluate(()=>document.querySelector('.mobile-section-nav a[href="#chart"]').click());
    await wachtPlaats(page,"Almere");t.stand.vertraag=0;await rust(page,vraag);
    assert(!vraag.some(v=>Math.abs(v.lat-PLAATS.Utrecht.lat)<.01),`${naam}: tik tijdens laden haalt de vorige plaats terug`);
    assert.deepEqual(t.fouten,[],`${naam}: paginafouten`);await t.context.close();

    /* 6. Reservebron: blijft staan na een tik en werkt bij verversen. */
    t=await open(browser,{reserve:true});({page,vraag}=t);await wachtPlaats(page,"Almere");await rust(page,vraag);
    assert(soorten(vraag).reserve>=1,`${naam}: reservebron niet gebruikt`);
    await volg(page);vraag.length=0;await link(page,"#aq").tap();await rust(page,vraag);geen(vraag,await stand(page),"tik met reservebron");
    assert(/Visual Crossing/.test(await page.locator("#stamp").textContent()),`${naam}: reservebron niet meer vermeld`);
    vraag.length=0;await page.locator("#ververs").click();await page.waitForFunction(()=>S.d!==window.__data,null,{timeout:20000});await rust(page,vraag);assert(soorten(vraag).reserve>=1,`${naam}: verversen gebruikt de reservebron niet`);
    assert.deepEqual(t.fouten,[],`${naam}: paginafouten bij reservebron`);await t.context.close();

    /* 7. Vaste plaatspagina en een link die al een anker bevat. */
    t=await open(browser,{url:`${basis()}/weer/almere/`});({page,vraag}=t);
    await page.waitForFunction(()=>{try{return !!S.d;}catch(_){return false;}},null,{timeout:20000});await rust(page,vraag);
    await volg(page);vraag.length=0;await link(page,"#days").tap();await inBeeld(page,"#days");await rust(page,vraag);geen(vraag,await stand(page),"tik op plaatspagina");
    assert.equal(new URL(page.url()).pathname,"/weer/almere/",`${naam}: plaatspagina verliest haar adres`);assert.deepEqual(t.fouten,[]);await t.context.close();
    t=await open(browser,{url:urlVoor("Utrecht","#nachtzicht")});({page,vraag}=t);await wachtPlaats(page,"Utrecht");await rust(page,vraag);
    assert.equal(new URL(page.url()).hash,"#nachtzicht",`${naam}: anker uit de link verdwijnt`);
    await volg(page);vraag.length=0;await link(page,"#chart").tap();await inBeeld(page,"#chart");await rust(page,vraag);geen(vraag,await stand(page),"tik na ankerlink");
    assert.deepEqual(t.fouten,[]);await t.context.close();
  }finally{await browser.close();}
}
(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  try{
    const kies=process.env.NAV_BROWSER;
    if(kies!=="webkit")await controleer(chromium,"Chromium");
    if(kies!=="chromium")await controleer(webkit,"WebKit");
    if(!METEN)console.log("Sectienavigatie: tikken, Enter en Terug binnen een plaats geven 0 aanvragen; plaatswissel, handmatig en automatisch verversen, reservebron en plaatspagina werken.");
  }finally{server.close();}
})().catch(e=>{console.error(e);process.exit(1);});

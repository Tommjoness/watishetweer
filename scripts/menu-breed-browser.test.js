"use strict";

/* Zijbalk "Snel naar" op brede schermen (proef 22 december 2026), op het finale artifact:
   - het menu hoort bij de weerpagina: het schuift mee en staat er vanaf 1996px met 32px tussenruimte naast;
   - het groeit van 276 naar 328px zodra daar ruimte voor is; vel (1600px) en grafiek (minstens 940px) worden
     nooit smaller;
   - op de subpagina's staat het op exact dezelfde plek, zonder overlap met de inhoud;
   - links in de volle tekstkleur (contrast minstens 7:1) en minstens 17px, kopjes minstens 4,5:1, licht en donker;
   - aanwijzen en toetsenbordfocus geven een zichtbaar vlak dat binnen het menu valt;
   - bij scrollen loopt de vaste balk met de plaatsnaam alleen over de weerpagina en niet door het menu;
   - lage vensters, scrollen, wisselen van vensterbreedte (ook door inzoomen) en Nederlands en Engels.
   De bestaande grenzen en het menugedrag bewaakt menu-browser.test.js. Geen netwerk. */
const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium}=require("playwright");
const {bouw}=require("../data.js");
const OUT=path.join(__dirname,"..","public"),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const TYPES={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml",".json":"application/json",".png":"image/png",".webp":"image/webp"};
const server=http.createServer((req,res)=>{
  let p=new URL(req.url,"http://localhost").pathname;if(p.endsWith("/"))p+="index.html";const f=path.join(OUT,p);
  if(!f.startsWith(OUT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"content-type":TYPES[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(res);
});
const forecast=()=>{const d=bouw({som:2.4,pp:()=>8,pr:()=>0});d.latitude=52.09;d.longitude=5.12;d.daily.sunshine_duration=d.daily.time.map(()=>21600);return d;};

/* Verwachte maten; de grens van 1920px, 16px van de rand en 276px zijn de bestaande situatie. */
const klem=(a,x,b)=>Math.max(a,Math.min(x,b));
const BREED=w=>klem(276,w-1644,328),LINKS=w=>Math.max(16,w/2-1160),VEL=w=>Math.max(klem(300,w-1620,376),w/2-800);

const meet=()=>{
  const r=e=>{if(!e||!e.getClientRects().length)return null;const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height};};
  const zie=e=>!!e&&e.checkVisibility();
  const rgb=s=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});c.fillStyle=s;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3);};
  const lum=c=>{const [x,y,z]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*x+.7152*y+.0722*z;};
  const vlak=e=>{for(;e;e=e.parentElement){const b=getComputedStyle(e).backgroundColor;if(!/^(transparent|rgba\(.*, 0\))$/.test(b))return b;}return "rgb(255,255,255)";};
  const contrast=e=>{const a=lum(rgb(getComputedStyle(e).color)),b=lum(rgb(vlak(e)));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
  const p=document.querySelector(".wiw-menu-paneel"),links=[...p.querySelectorAll("a")].filter(zie),koppen=[...p.querySelectorAll(".wiw-menu-kop")].filter(zie),pr=r(p);
  const inhoud=[...document.querySelectorAll("body *")].filter(e=>!p.contains(e)&&!e.contains(p)&&zie(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
  return {rail:/wiw-(menu|sk)-rail/.test(document.documentElement.className),paneel:pr,zicht:zie(p),knop:zie(document.querySelector("#wiw-menu > summary")),inline:p.style.left,vel:r(document.querySelector(".sheet")),grafiek:r(document.getElementById("chart")),
    plaatsnav:r(document.querySelector(".seo-plaatsnav")),mini:r(document.getElementById("minibar")),thema:r(document.getElementById("thema")),scrollX:p.scrollWidth-p.clientWidth,overloop:document.documentElement.scrollWidth-innerWidth,
    links:links.map(a=>({naam:a.textContent.trim(),fs:parseFloat(getComputedStyle(a).fontSize),c:contrast(a),knip:a.scrollWidth>a.clientWidth+1,regels:(()=>{const b=document.createRange();b.selectNodeContents(a);return new Set([...b.getClientRects()].filter(q=>q.width>0).map(q=>Math.round(q.top))).size;})(),...r(a)})),
    koppen:koppen.map(k=>({t:k.textContent.trim(),fs:parseFloat(getComputedStyle(k).fontSize),c:contrast(k)})),
    overlap:inhoud.filter(e=>{const b=e.getBoundingClientRect();return pr&&b.width>1&&b.left<pr.r-1&&b.right>pr.l+1&&b.top<pr.b-1&&b.bottom>pr.t+1&&b.bottom>0&&b.top<innerHeight;}).map(e=>e.textContent.trim().slice(0,30))};
};

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const root="http://127.0.0.1:"+server.address().port,browser=await chromium.launch({headless:true,executablePath:require("./vind-browser.js").vindBrowser()||undefined});
  let n=0;const plek=new Map();
  async function open(pad,w,h,taal,schema){
    const context=await browser.newContext({viewport:{width:w,height:h},locale:taal==="en"?"en-GB":"nl-NL",timezoneId:"Europe/Amsterdam",serviceWorkers:"block",colorScheme:schema}),page=await context.newPage(),fouten=[];
    page.on("pageerror",e=>fouten.push(String(e)));
    await page.addInitScript(()=>{const N=Date,s=N.now(),e=N.parse("2026-07-22T15:39:00Z");class F extends N{constructor(...a){super(...(a.length?a:[e+N.now()-s]));}static now(){return e+N.now()-s;}}window.Date=F;});
    await page.route("**/*",r=>{const u=new URL(r.request().url());
      if(u.hostname==="api.open-meteo.com"||u.pathname==="/api/forecast")return r.fulfill({json:forecast()});
      if(u.pathname==="/api/waarschuwingen")return r.fulfill({json:{bron:"test",dekking:true,land:"NL",lijst:[]}});
      if(u.pathname==="/api/neerslag")return r.fulfill({json:{nowcast:null,actueel:null,bron:"test"}});
      if(u.pathname.startsWith("/api/")||u.hostname==="air-quality-api.open-meteo.com")return r.fulfill({json:{beschikbaar:false}});
      return u.origin===root?r.continue():r.fulfill({status:204,body:""});});
    await page.goto(root+pad+(taal==="en"?"?taal=en":""),{waitUntil:"domcontentloaded"});
    if(pad==="/weer/utrecht/"){await page.waitForSelector("#app",{state:"visible",timeout:10000});await page.waitForFunction(()=>document.getElementById("chart")?.getBoundingClientRect().width>0,null,{timeout:10000});}
    await page.evaluate(()=>document.fonts.ready);await sleep(500);
    return {context,page,fouten};
  }
  try{
    const SCHERMEN=[[1920,1080],[1946,1080],[1972,1080],[1996,1080],[2048,1152],[2048,900],[2352,1200],[2560,1278],[2560,640],[3440,1300]];
    for(const pad of ["/weer/utrecht/","/maan/","/over/","/weer/","/witte-kerst/"])for(const [i,[w,h]] of SCHERMEN.entries()){
      const weer=pad==="/weer/utrecht/";
      for(const [taal,schema] of weer?[["nl","light"],["en","dark"]]:[i%2?["nl","dark"]:["en","light"]]){
        const label=`${pad} ${w}×${h} ${taal} ${schema}`,{context,page,fouten}=await open(pad,w,h,taal,schema);
        try{
          let m=await page.evaluate(meet);
          assert(m.rail&&m.zicht&&!m.knop,label+": zijbalk ontbreekt of menuknop nog zichtbaar");
          assert(Math.abs(m.paneel.w-BREED(w))<=1,`${label}: menu ${m.paneel.w.toFixed(1)}px breed, verwacht ${BREED(w)}`);
          assert(Math.abs(m.paneel.l-LINKS(w))<=1,`${label}: menu begint op ${m.paneel.l.toFixed(1)}px, verwacht ${LINKS(w)}`);
          assert.equal(m.inline,"",label+": de plaats staat vast in de stijl en niet in het script");
          assert(m.overloop<=0&&m.scrollX<=0,`${label}: horizontale overloop (${m.overloop}/${m.scrollX}px)`);
          assert(m.paneel.t>=9&&m.paneel.b<=h+1,`${label}: menu valt buiten het venster (${m.paneel.t}–${m.paneel.b})`);
          assert.deepEqual(m.overlap,[],label+": menu ligt over de pagina");
          if(weer){
            const lucht=m.vel.l-m.paneel.r;
            assert(Math.abs(m.vel.l-VEL(w))<=1&&Math.abs(m.vel.w-1600)<=1,`${label}: weerpagina ${m.vel.l.toFixed(1)} + ${m.vel.w.toFixed(1)}px, verwacht vanaf ${VEL(w)} en 1600px breed`);
            assert(lucht>=7.5&&lucht<=32.5&&(w<1996||lucht>=31.5),`${label}: ${lucht.toFixed(1)}px tussen menu en weerpagina`);
            assert(m.vel.r<=w-19.5,`${label}: weerpagina loopt te ver naar rechts (${m.vel.r})`);
            assert(m.grafiek.w>=940,`${label}: grafiek is ${m.grafiek.w}px, smaller dan 940px`);
            plek.set(w+"x"+h,m.paneel);
          }else{const q=plek.get(w+"x"+h);assert(Math.abs(q.l-m.paneel.l)<=1&&Math.abs(q.r-m.paneel.r)<=1,`${label}: menu staat niet op dezelfde plek als op de weerpagina`);}
          assert.equal(m.links.length,15,label+": niet alle 15 links zichtbaar");
          for(const l of m.links)assert(l.fs>=16.9&&l.c>=7&&!l.knip&&l.regels===1&&l.h>=31.5,`${label}: link '${l.naam}' slecht leesbaar (${l.fs}px, contrast ${l.c.toFixed(1)}, ${l.regels} regels, ${l.h}px hoog)`);
          assert.equal(m.koppen.length,4);
          for(const k of m.koppen)assert(k.fs>=14&&k.c>=4.5,`${label}: kop '${k.t}' slecht leesbaar (${k.fs}px, contrast ${k.c.toFixed(1)})`);
          /* Aanwijzen en focus: een vlak over de hele rij, tekst blijft op zijn plek, focusrand valt binnen het menu. */
          const rij=page.locator(".wiw-menu-paneel a").nth(1),staat=()=>rij.evaluate(a=>{const c=getComputedStyle(a),p=a.closest(".wiw-menu-paneel").getBoundingClientRect(),b=a.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(a);
            const rand=c.outlineStyle==="none"?null:parseFloat(c.outlineWidth)+parseFloat(c.outlineOffset);return {bg:c.backgroundColor,rand,past:rand===null||(b.left-rand>=p.left-.5&&b.right+rand<=p.right+.5),tekst:t.getBoundingClientRect().left,w:b.width};});
          const rust=await staat();await rij.hover();await sleep(220);const aan=await staat();await page.mouse.move(w-5,5);
          assert(aan.bg!==rust.bg&&aan.tekst===rust.tekst&&aan.w>=m.paneel.w-2,`${label}: aanwijzen geeft geen vlak over de hele rij ${JSON.stringify([rust,aan])}`);
          await page.keyboard.press("Tab");await rij.focus();await sleep(220);const f=await staat();
          assert(f.rand!==null&&f.past,`${label}: focusrand ontbreekt of wordt afgeknipt ${JSON.stringify(f)}`);
          if(weer){
            /* Onderweg: de vaste balk met de plaatsnaam loopt alleen over de weerpagina, niet door het menu. */
            await page.evaluate(()=>scrollTo(0,1200));await page.waitForFunction(()=>document.getElementById("minibar")?.classList.contains("aan"),null,{timeout:5000});await sleep(250);
            m=await page.evaluate(meet);
            assert(m.mini&&Math.abs(m.mini.l-m.vel.l)<=1&&Math.abs(m.mini.r-m.vel.r)<=1,`${label}: vaste balk ${JSON.stringify(m.mini)} volgt de weerpagina niet`);
            assert.deepEqual(m.overlap,[],label+": menu en vaste balk lopen door elkaar bij scrollen");
            /* Onderaan: niet over de plaatscontext of populaire plaatsen. */
            await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(250);
            m=await page.evaluate(meet);
            assert(m.paneel.b<=m.vel.b-15&&m.paneel.b<=m.plaatsnav.t&&!m.overlap.length,`${label}: menu ligt onderaan over de pagina ${JSON.stringify(m.overlap)}`);
          }
          assert.deepEqual(fouten,[],label);n++;
        }finally{await context.close();}
      }
    }
    /* Inzoomen maakt het venster in CSS-pixels smaller: 2560px op 110, 125, 150 en 200% is 2327, 2048, 1707 en 1280px. */
    for(const pad of ["/weer/utrecht/","/maan/"]){
      const {context,page}=await open(pad,2560,1278,"nl","light");
      try{for(const w of [2327,2048,1919,1707,1280,2560]){
        await page.setViewportSize({width:w,height:Math.round(1278*w/2560)});await sleep(300);
        const m=await page.evaluate(meet);
        if(w>=1920)assert(m.rail&&Math.abs(m.paneel.l-LINKS(w))<=1&&Math.abs(m.paneel.w-BREED(w))<=1,`${pad} ingezoomd tot ${w}px: menu staat verkeerd`);
        else assert(!m.rail&&!m.zicht&&m.knop&&m.inline==="",`${pad} ingezoomd tot ${w}px: hoort de menuknop te zijn`);
        assert(m.overloop<=0,`${pad} ${w}px: horizontale overloop`);n++;
      }}finally{await context.close();}
    }
    console.log(`Menu breed: ${n} situaties geslaagd (weerpagina en vier subpagina's, 1920 tot 3440px, NL/EN, licht/donker, lage vensters, inzoomen): menu 276 tot 328px naast de weerpagina, vel 1600px en grafiek minstens 940px, zelfde plek op iedere pagina.`);
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});

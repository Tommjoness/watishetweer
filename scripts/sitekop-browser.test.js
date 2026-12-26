"use strict";

/* Gedeelde kop op de subpagina's in de browser (K1, eigenaar 24 november).
   Op iedere soort subpagina, mobiel en desktop, NL en EN:
   - de kop staat bovenaan: menu links (minstens 44px), logo (zonneboog met stip) en naam;
   - de weergavekeuze is niet zichtbaar zolang het menu dicht is, en staat onder de
     vier groepen zodra het menu open is (drie knoppen van minstens 44px, binnen beeld);
   - Donker/Licht werkt en wordt bewaard; Escape sluit het menu en zet de focus terug;
   - er is een weg terug (naar het weer, of op parkpagina's naar de parken);
   - de inhoud staat niet in een kader; geen horizontale overflow en geen runtimefouten;
   - vanaf 1920px (K2; grens sinds 25 november gelijk aan de homepage): zijbalk "Snel naar" links, alle groepen open, weergavekeuze erboven,
     niets van kop of inhoud eronder; daaronder het uitklapmenu met gedimde achtergrond.
   Plus de 404-pagina zoals cloudflare-output.js hem publiceert. Draait op het finale artifact. */

const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium}=require("playwright");
const {stub}=require("./taal-catalogus-browser.js");
const {SCENARIOS}=require("./taal-scenarios.js");
const SK=require("./apply-sitekop-20261124.js");

const OUT=path.join(__dirname,"..","public");
const VIER04=SK.pasToe404(fs.readFileSync(path.join(__dirname,"..","cloudflare","404.html"),"utf8"),OUT,SK.vandaagNl());
const TYPES={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml",".json":"application/json",".png":"image/png",".webp":"image/webp",".jpg":"image/jpeg"};
const server=http.createServer((req,res)=>{
  let p=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
  if(p==="/bestaat-niet/"){res.writeHead(404,{"content-type":TYPES[".html"]});res.end(VIER04);return;}
  if(p==="/privacy")p="/privacy.html";
  if(p.endsWith("/"))p+="index.html";
  const f=path.join(OUT,p);
  if(!f.startsWith(OUT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return;}
  if(f.endsWith(".html")){
    const html=fs.readFileSync(f,"utf8").replace(/<meta\b[^>]*Content-Security-Policy[^>]*>/gi,"").replace("<head>","<head>"+stub(SCENARIOS[0],""));
    res.writeHead(200,{"content-type":TYPES[".html"]});res.end(html);return;
  }
  res.writeHead(200,{"content-type":TYPES[path.extname(f)]||"application/octet-stream"});fs.createReadStream(f).pipe(res);
});

const PAGINAS=["/weer/","/maan/","/witte-kerst/","/oud-en-nieuw/","/kerstvakantie/","/nachtzicht/","/nachtzicht/hoge-veluwe/","/contact/","/over/","/privacy","/bestaat-niet/"];

function meet(){
  const r=e=>{if(!e||!e.getClientRects().length)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height};};
  const zie=e=>!!e&&typeof e.checkVisibility==="function"?e.checkVisibility():!!(e&&e.getClientRects().length);
  const kop=document.getElementById("wiw-sitekop"),menu=document.getElementById("wiw-menu"),knop=menu&&menu.querySelector(":scope > summary");
  const tekst=knop&&knop.querySelector(".wiw-menu-tekst"),icoon=knop&&knop.querySelector(".wiw-menu-icoon"),tb=r(tekst),ib=r(icoon),kb=r(knop),ts=tekst&&getComputedStyle(tekst);
  const letters=(()=>{if(!tekst)return null;const t=document.createRange();t.selectNodeContents(tekst);return t.getBoundingClientRect();})();
  const menuTekstZicht=!!(zie(tekst)&&tb&&ib&&kb&&tb.w>1&&tb.h>1&&tb.l>=ib.r-1&&tb.r<=kb.r+1&&tb.t>=kb.t-1&&tb.b<=kb.b+1&&ts.clip==="auto"&&ts.clipPath==="none"&&tekst.scrollWidth<=tekst.clientWidth+1&&letters.left>=ib.r-1&&letters.right<=kb.r+1&&letters.top>=kb.t-1&&letters.bottom<=kb.b+1);
  const logo=kop&&kop.querySelector(".wiw-sk-logo"),merk=kop&&kop.querySelector(".wiw-sk-merk");
  const weergave=kop&&kop.querySelector(".wiw-sk-weergave"),knoppen=weergave?[...weergave.querySelectorAll("button")]:[];
  const terug=[...document.querySelectorAll("a")].find(a=>/Terug naar het weer|Back to the weather|Alle Nationale Parken|All National Parks/.test(a.textContent));
  const kaart=document.querySelector("main.kaart,.kaart.breed,main.wrap");
  return {
    koppen:document.querySelectorAll("#wiw-sitekop").length,kopTop:kop?kop.getBoundingClientRect().top:null,
    menuTekstZicht,knop:r(knop),logo:r(logo),stip:!!(logo&&logo.querySelector("circle")),merk:merk?merk.textContent.trim():"",
    menuLinks:knop&&merk?r(knop).l<r(merk).l:false,
    weergaveZichtbaar:zie(weergave),open:!!(menu&&menu.open),
    knoppen:knoppen.map(k=>({t:k.textContent.trim(),z:zie(k),...(r(k)||{})})),
    groepen:menu?[...menu.querySelectorAll(".wiw-menu-groep>summary")].map(s=>s.textContent.trim()):[],
    weergaveBovenGroepen:!!(weergave&&menu&&menu.querySelector(".wiw-menu-groep")&&(menu.querySelector(".wiw-menu-groep").compareDocumentPosition(weergave)&Node.DOCUMENT_POSITION_PRECEDING)&&menu.querySelector("nav").contains(weergave)),
    /* De weergavekeuze ligt binnen het uitklappaneel en onder de laatste groep; de kop zelf schuift niet op. */
    binnenPaneel:(()=>{const p=r(menu&&menu.querySelector(".wiw-menu-paneel")),w=r(weergave),g=[...(menu?menu.querySelectorAll(".wiw-menu-groep"):[])].pop();if(!p||!w||!g)return false;const gb=g.getBoundingClientRect();const g0=menu.querySelector(".wiw-menu-groep").getBoundingClientRect();return w.t>=p.t-1&&w.b<=p.b+1&&w.l>=p.l-1&&w.r<=p.r+1&&w.b<=g0.top+1;})(),
    kopHoogte:kop?kop.getBoundingClientRect().height:0,
    terug:terug?{t:terug.textContent.trim(),z:zie(terug)}:null,
    kaartRand:kaart?getComputedStyle(kaart).borderTopColor:null,kaartAchter:kaart?getComputedStyle(kaart).backgroundColor:null,
    breed:document.documentElement.scrollWidth-innerWidth,thema:document.documentElement.getAttribute("data-thema"),
    actief:document.activeElement===knop
  };
}

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const root=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,executablePath:require("./vind-browser.js").vindBrowser()||undefined});
  let n=0;
  try{
    for(const pad of PAGINAS)for(const taal of ["nl","en"])for(const breedte of [390,1366]){
      const context=await browser.newContext({viewport:{width:breedte,height:900},colorScheme:"light",locale:taal==="en"?"en-GB":"nl-NL",serviceWorkers:"block"});
      const page=await context.newPage();const fouten=[];
      page.on("pageerror",e=>fouten.push(e.message));
      await page.route("**/*",r=>r.request().url().startsWith(root)?r.continue():r.abort());
      const label=`${pad} ${taal} ${breedte}px`;
      try{
        const antwoord=await page.goto(root+pad+(taal==="en"?"?taal=en":""),{waitUntil:"load"});
        await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(600);
        if(pad==="/bestaat-niet/"){
          assert.equal(antwoord.status(),404,label+": HTTP-status");
          assert.equal(await page.locator("main h1").textContent(),taal==="en"?"Page not found":"Pagina niet gevonden");
          assert.equal(await page.title(),taal==="en"?"Page not found | watishetweer.nl":"Pagina niet gevonden | Wat is het weer?");
          assert.equal(await page.locator("main > p").textContent(),taal==="en"?"This page does not exist or has moved. Return to the weather forecast and search for your location.":"Deze pagina bestaat niet of is verplaatst. Ga terug naar de weersverwachting en zoek daar je plaats.");
          assert.equal(await page.locator("html").getAttribute("lang"),taal==="en"?"en-GB":"nl");
          assert.equal(await page.locator("main a[href='/']").textContent(),taal==="en"?"Go to the weather forecast":"Naar Wat is het weer?");
        }
        if(pad==="/bestaat-niet/"){
          /* Huisstijl: titel, terugregel en taalknop delen één tekstkolom; de letters van de site zijn echt geladen. */
          const v=await page.evaluate(()=>{const r=e=>e.getBoundingClientRect(),h=document.querySelector("main h1");return {links:r(document.querySelector(".wiw-sk-terug a")).left-r(h).left,rechts:r(document.querySelector("[data-taal-keuze]")).right-r(document.querySelector("main")).right,kop:getComputedStyle(h).fontFamily,tekst:getComputedStyle(document.querySelector("main > p")).fontFamily,geladen:[...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family.replace(/"/g,""))};});
          assert(Math.abs(v.links)<=1&&Math.abs(v.rechts)<=1,label+": terugregel of taalknop buiten de tekstkolom "+JSON.stringify(v));
          assert(/^"?Newsreader/.test(v.kop)&&/^"?Instrument Sans/.test(v.tekst)&&v.geladen.includes("Newsreader")&&v.geladen.includes("Instrument Sans"),label+": huisletters ontbreken "+JSON.stringify(v));
        }
        let m=await page.evaluate(meet);
        assert.equal(m.koppen,1,label+": niet precies één sitekop");
        assert(m.kopTop!==null&&m.kopTop<40,label+": kop staat niet bovenaan ("+m.kopTop+")");
        assert(m.knop&&m.knop.h>=44&&m.knop.w>=44,label+": menuknop kleiner dan 44px "+JSON.stringify(m.knop));
        assert(m.menuTekstZicht,label+": Menu niet zichtbaar rechts van het icoon of afgeknipt");
        assert(m.logo&&m.logo.w>=20&&m.stip,label+": logo (zonneboog met stip) niet zichtbaar");
        assert.equal(m.merk,"watishetweer.nl",label+": merknaam niet letterlijk");
        assert(m.menuLinks,label+": menu staat niet links van het logo");
        assert(!m.weergaveZichtbaar&&!m.open,label+": weergavekeuze zichtbaar terwijl het menu dicht is");
        assert(m.terug&&m.terug.z,label+": geen zichtbare weg terug");
        if(pad!=="/bestaat-niet/")assert(m.kaartRand===null||/rgba\(0, 0, 0, 0\)|transparent/.test(m.kaartRand)&&/rgba\(0, 0, 0, 0\)|transparent/.test(m.kaartAchter),label+": inhoud staat nog in een kader ("+m.kaartRand+" / "+m.kaartAchter+")");
        assert(m.breed<=0,label+": horizontale overflow ("+m.breed+"px)");
        await page.click("#wiw-menu > summary");await page.waitForTimeout(150);
        m=await page.evaluate(meet);
        assert(m.open&&m.weergaveZichtbaar,label+": weergavekeuze niet zichtbaar in het open menu");
        assert.equal(m.groepen.length,4,label+": verwacht vier menugroepen");
        if(taal==="en")assert.deepEqual(m.groepen,["Weather and places","Stars and night","Seasons and holidays","About and information"],label+": menugroepen niet vertaald "+JSON.stringify(m.groepen));
        assert(m.weergaveBovenGroepen,label+": weergavekeuze staat niet bovenaan in het menu, boven de groepen");
        assert(m.binnenPaneel,label+": weergavekeuze ligt niet binnen het uitklappaneel boven de groepen");
        assert(m.kopHoogte<=80,label+": de kop groeit als het menu opengaat ("+m.kopHoogte+"px)");
        assert.equal(m.knoppen.length,3,label+": verwacht drie weergaveknoppen");
        assert(m.knoppen.every(k=>k.z&&k.h>=44&&k.l>=0&&k.r<=breedte),label+": weergaveknoppen niet zichtbaar, te klein of buiten beeld "+JSON.stringify(m.knoppen));
        /* Donker kiezen werkt en blijft bewaard; daarna weer Auto. */
        await page.click(".wiw-sk-weergave button:nth-child(3)");await page.waitForTimeout(150);
        assert.equal(await page.evaluate(()=>document.documentElement.getAttribute("data-thema")),"donker",label+": Donker werkt niet");
        assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("weerbriefing.thema.sessie"))),"donker",label+": keuze Donker niet bewaard");
        if(pad==="/bestaat-niet/")assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),"rgb(17, 17, 17)",label+": Donker verandert de achtergrond");
        /* Systeemthema wisselt na een handmatige keuze: geen enkel themascript op de pagina mag Donker overschrijven. */
        await page.emulateMedia({colorScheme:"dark"});await page.waitForTimeout(100);
        await page.emulateMedia({colorScheme:"light"});await page.waitForTimeout(100);
        assert.equal(await page.evaluate(()=>document.documentElement.getAttribute("data-thema")),"donker",label+": handmatig Donker overleeft geen systeemwissel");
        await page.click(".wiw-sk-weergave button:nth-child(1)");await page.waitForTimeout(150);
        /* Licht: "licht" (seizoens- en infopagina's) of geen kenmerk (Weer per plaats, bestaand theme-hub-gedrag); nooit donker. */
        assert(["licht",null].includes(await page.evaluate(()=>document.documentElement.getAttribute("data-thema"))),label+": Licht werkt niet");
        assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("weerbriefing.thema.sessie"))),"licht",label+": keuze Licht niet bewaard");
        if(pad==="/bestaat-niet/"){
          await page.emulateMedia({colorScheme:"dark"});await page.waitForTimeout(150);
          assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),"rgb(245, 243, 238)",label+": handmatig Licht blijft licht bij donker systeemthema");
          await page.emulateMedia({colorScheme:"light"});
        }
        await page.click(".wiw-sk-weergave button:nth-child(2)");await page.waitForTimeout(150);
        if(pad==="/bestaat-niet/"){
          const kleuren=()=>page.evaluate(()=>{const body=getComputedStyle(document.body),kop=getComputedStyle(document.querySelector("main h1")),menu=getComputedStyle(document.querySelector(".wiw-menu-paneel")),link=getComputedStyle(document.querySelector(".wiw-menu-paneel a"));return [body.backgroundColor,kop.color,menu.backgroundColor,link.color];});
          assert.deepEqual(await kleuren(),["rgb(245, 243, 238)","rgb(23, 23, 23)","rgb(255, 255, 255)","rgb(23, 23, 23)"],label+": Auto licht kleurcontract");
          await page.emulateMedia({colorScheme:"dark"});await page.waitForTimeout(150);
          assert.deepEqual(await kleuren(),["rgb(17, 17, 17)","rgb(245, 243, 238)","rgb(28, 28, 28)","rgb(245, 243, 238)"],label+": Auto donker kleurcontract");
          await page.emulateMedia({colorScheme:"light"});
        }
        /* Escape sluit het menu en zet de focus terug op de knop. */
        await page.keyboard.press("Escape");await page.waitForTimeout(100);
        m=await page.evaluate(meet);
        assert(m.menuTekstZicht,label+": Menu niet zichtbaar na themawissels");
        assert(!m.open&&m.actief,label+": Escape sluit het menu niet of zet de focus niet terug");
        if(pad==="/bestaat-niet/"&&taal==="en"){
          const opnieuw=await page.goto(root+pad,{waitUntil:"load"});
          assert.equal(opnieuw.status(),404,label+": opgeslagen taal HTTP-status");
          await page.waitForFunction(()=>document.querySelector("main h1")?.textContent==="Page not found");
        }
        assert.deepEqual(fouten,[],label+": runtimefouten "+fouten.join(" | "));
        n++;
      }finally{await context.close();}
    }
    /* Zijbalk "Snel naar" vanaf 1920px (K2, eigenaar 24 november; grens sinds 25 november): vast links, alle groepen open, weergavekeuze
       eronder; niets van de kop of de inhoud eronder; uitklapmenu met gedimde achtergrond daaronder; wisselen met de
       venstergrootte. */
    for(const pad of ["/maan/","/witte-kerst/","/weer/","/over/","/nachtzicht/hoge-veluwe/","/bestaat-niet/"])for(const [breedte,taal] of [[1920,"nl"],[2400,"nl"],[1920,"en"]]){
      const context=await browser.newContext({viewport:{width:breedte,height:900},colorScheme:"light",locale:taal==="en"?"en-GB":"nl-NL",serviceWorkers:"block"});
      const page=await context.newPage();const fouten=[];
      page.on("pageerror",e=>fouten.push(e.message));
      await page.route("**/*",r=>r.request().url().startsWith(root)?r.continue():r.abort());
      const label=`zijbalk ${pad} ${taal} ${breedte}px`;
      try{
        await page.goto(root+pad+(taal==="en"?"?taal=en":""),{waitUntil:"load"});
        await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(600);
        const zijbalk=()=>page.evaluate(()=>{
          const r=e=>{if(!e||!e.getClientRects().length)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height};};
          const zie=e=>!!e&&e.checkVisibility();
          const menu=document.getElementById("wiw-menu"),p=menu.querySelector(".wiw-menu-paneel"),knop=menu.querySelector(":scope > summary"),merk=document.querySelector(".wiw-sk-merk");
          const pr=r(p);
          const inhoud=[...document.querySelectorAll("main *,.kaart *,.wk-page *,.wiw-sk-terug *,.wiw-sk-merk")].filter(e=>!p.contains(e)&&zie(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
          const overlap=pr?inhoud.filter(e=>{const b=e.getBoundingClientRect();return b.left<pr.r-1&&b.right>pr.l+1&&b.top<pr.b-1&&b.bottom>pr.t+1;}).map(e=>e.textContent.trim().slice(0,30)):["geen paneel"];
          return {rail:document.documentElement.classList.contains("wiw-sk-rail"),open:menu.open,knop:zie(knop),paneel:pr,paneelZicht:zie(p),
            kop:(p.querySelector(".wiw-rail-kop")||{}).textContent||"",kopZicht:zie(p.querySelector(".wiw-rail-kop")),
            groepen:[...menu.querySelectorAll(".wiw-menu-groep")].map(g=>g.open),links:[...p.querySelectorAll("a")].filter(zie).length,
            knoppen:[...document.querySelectorAll("#thema button")].map(k=>({z:zie(k),...(r(k)||{})})),merk:r(merk),overlap,
            dim:getComputedStyle(menu,"::after").content,breed:document.documentElement.scrollWidth-innerWidth,accordeon:[...menu.querySelectorAll(".wiw-menu-groep")].filter(g=>g.getAttribute("name")==="wiw-menu-groep").length};
        });
        let z=await zijbalk();
        assert(z.rail&&z.open&&!z.knop&&z.paneelZicht,label+": zijbalk niet actief of menuknop nog zichtbaar "+JSON.stringify({rail:z.rail,open:z.open,knop:z.knop}));
        assert(z.kopZicht&&z.kop===(taal==="en"?"Quick links":"Snel naar"),label+": kop van de zijbalk ontbreekt of is niet vertaald ('"+z.kop+"')");
        assert(z.groepen.length===4&&z.groepen.every(Boolean),label+": niet alle vier groepen open");
        assert.equal(z.links,15,label+": niet alle 15 bestemmingen zichtbaar");
        assert(Math.abs(z.paneel.t-10)<=1,label+": lage zijbalk staat niet bovenaan");
        assert(z.paneel.l>=8&&z.paneel.b<=900+1,label+": zijbalk valt buiten het venster "+JSON.stringify(z.paneel));
        assert.deepEqual(z.overlap,[],label+": zijbalk ligt over de kop of de inhoud");
        assert(z.merk&&z.merk.l>=z.paneel.r,label+": logo staat onder de zijbalk");
        assert(z.knoppen.length===3&&z.knoppen.every(k=>k.z&&k.h>=44&&k.l>=z.paneel.l-1&&k.r<=z.paneel.r+1),label+": weergaveknoppen niet zichtbaar in de zijbalk of te klein "+JSON.stringify(z.knoppen));
        assert(z.breed<=0,label+": horizontale overflow ("+z.breed+"px)");
        assert.equal(z.dim,"none",label+": zijbalk dimt de pagina");
        await page.click('#wiw-sitekop [data-keuze="donker"]');await page.waitForTimeout(150);
        assert.equal(await page.evaluate(()=>document.documentElement.getAttribute("data-thema")),"donker",label+": Donker werkt niet in de zijbalk");
        await page.keyboard.press("Escape");await page.mouse.click(breedte-20,880);await page.waitForTimeout(150);
        z=await zijbalk();
        assert(z.rail&&z.open&&z.paneelZicht,label+": Escape of klik ernaast sluit de zijbalk");
        await page.click('#wiw-sitekop [data-keuze="auto"]');
        /* Smaller venster: gewoon uitklapmenu met gedimde achtergrond; breder: zijbalk terug. */
        await page.setViewportSize({width:1366,height:900});await page.waitForTimeout(300);
        z=await zijbalk();
        assert(!z.rail&&!z.open&&z.knop&&z.groepen.every(g=>!g)&&z.accordeon===4,label+" → 1366: niet terug naar een dichte menuknop met accordeon");
        await page.click("#wiw-menu > summary");await page.waitForTimeout(150);
        z=await zijbalk();
        assert(z.open&&z.dim!=="none"&&z.dim!=="normal",label+" → 1366: open uitklapmenu dimt de pagina niet");
        await page.keyboard.press("Escape");
        await page.setViewportSize({width:breedte,height:900});await page.waitForTimeout(300);
        z=await zijbalk();
        assert(z.rail&&z.open&&z.groepen.every(Boolean),label+": zijbalk niet terug na vergroten");
        await page.setViewportSize({width:breedte,height:1200});await page.waitForTimeout(300);
        z=await zijbalk();
        assert(Math.abs(z.paneel.t-(1200-z.paneel.h)/2)<=1&&z.paneel.t>=16-1&&z.paneel.b<=1184+1,label+": hoge zijbalk niet gecentreerd");
        assert.deepEqual(z.overlap,[],label+": gecentreerde zijbalk overlapt inhoud");
        assert.deepEqual(fouten,[],label+": runtimefouten "+fouten.join(" | "));
        n++;
      }finally{await context.close();}
    }
    /* C422: hetzelfde gedrag in de gedeelde sitekop, op een lange subpagina. */
    {
      const scroll=require("./menu-scroll-browser.js");
      for(const [w,h,taal,soort] of [[390,844,"en","kort"],[1440,900,"nl","kort"],[1920,1200,"en","kort"],[1920,600,"nl","lang"],[390,360,"nl","touch"]]){
        const context=await browser.newContext({viewport:{width:w,height:h},locale:taal==="en"?"en-GB":"nl-NL",serviceWorkers:"block",colorScheme:"light",isMobile:w<700,hasTouch:soort==="touch"});
        const page=await context.newPage(),fouten=[];
        page.on("pageerror",e=>fouten.push(e.message));
        await page.route("**/*",r=>r.request().url().startsWith(root)?r.continue():r.abort());
        const label=`nachtzicht ${taal} ${w}×${h}`;
        try{
          await page.goto(root+"/nachtzicht/"+(taal==="en"?"?taal=en":""),{waitUntil:"load"});
          await page.evaluate(()=>document.fonts.ready);
          if(soort==="kort")await scroll.kort(page,label);
          else await scroll.lang(page,label,soort==="touch");
          assert.deepEqual(fouten,[],label+": runtimefouten");
        }finally{await context.close();}
      }
    }
    /* Nachtzicht vanuit het menu op een subpagina (eigenaar 25 november): de homepage opent op het onderdeel
       Nachtzicht, ook nadat het weer erboven is geladen, en #nachtzicht blijft in de adresbalk staan. */
    for(const [breedte,hoogte] of [[1920,1000],[1366,800],[390,844]]){
      const context=await browser.newContext({viewport:{width:breedte,height:hoogte},colorScheme:"light",locale:"nl-NL",serviceWorkers:"block"});
      const page=await context.newPage();const fouten=[];
      page.on("pageerror",e=>fouten.push(e.message));
      await page.route("**/*",r=>r.request().url().startsWith(root)?r.continue():r.abort());
      const label=`Nachtzicht vanaf /kerstvakantie/ ${breedte}px`;
      try{
        await page.goto(root+"/kerstvakantie/",{waitUntil:"load"});await page.waitForTimeout(300);
        if(!await page.evaluate(()=>document.getElementById("wiw-menu").open)){await page.click("#wiw-menu > summary");await page.waitForTimeout(150);}
        /* In het uitklapmenu zit de link in de (dichte) groep "Sterren en nacht": eerst die groep openen, zoals een bezoeker doet. */
        const groep=page.locator("#wiw-menu details.wiw-menu-groep",{has:page.locator('a[href="/#nachtzicht"]')});
        if(!await groep.evaluate(g=>g.open)){await groep.locator(":scope > summary").click();await page.waitForTimeout(150);}
        await Promise.all([page.waitForNavigation({waitUntil:"load"}),page.click('#wiw-menu a[href="/#nachtzicht"]')]);
        await page.waitForFunction(()=>{const a=document.getElementById("app");return !!a&&getComputedStyle(a).display!=="none";},null,{timeout:15000});
        await page.waitForTimeout(1200);
        const d=await page.evaluate(()=>{const b=document.getElementById("nachtzicht").getBoundingClientRect();return {top:Math.round(b.top),hash:location.hash,y:Math.round(scrollY),pad:location.pathname};});
        assert.equal(d.pad,"/",label+": niet op de homepage "+JSON.stringify(d));
        assert.equal(d.hash,"#nachtzicht",label+": anker verdwijnt uit de adresbalk "+JSON.stringify(d));
        assert(d.y>0&&d.top>=-2&&d.top<=160,label+": Nachtzicht staat na het laden niet bovenaan in beeld "+JSON.stringify(d));
        assert.deepEqual(fouten,[],label+": runtimefouten "+fouten.join(" | "));
        n++;
      }finally{await context.close();}
    }
  }finally{await browser.close();server.close();}
  console.log("Sitekop OK op "+n+" weergaven ("+PAGINAS.length+" soorten subpagina's incl. 404, NL/EN, 390/1366px): menu links met logo, weergavekeuze alleen in het menu (Licht/Auto/Donker werkt), Escape, weg terug, geen kader; zijbalk Snel naar vanaf 1920px zonder overlap, uitklapmenu met gedimde achtergrond.");
})().catch(e=>{console.error(e);server.close();process.exit(1);});

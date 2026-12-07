"use strict";

const assert=require("assert");
const fs=require("fs");
const os=require("os");
const path=require("path");
const vm=require("vm");
const terserMod=require("terser");
const CleanCSS=require("clean-css");

const origTerserMinify=terserMod.minify;
let terserCalls=0;
const terserOptiesLog=[];
terserMod.minify=async function telTerser(code,opties){
  terserCalls++;
  terserOptiesLog.push(opties);
  return origTerserMinify.apply(this,arguments);
};
const origCleanCssMinify=CleanCSS.prototype.minify;
let cleanCssCalls=0;
CleanCSS.prototype.minify=function telCleanCss(){
  cleanCssCalls++;
  return origCleanCssMinify.apply(this,arguments);
};

const {
  hardenRuntime,cssMinify,verzamelRuntime,minifyRuntime,hash12,isWeatherAppBestand,migreerCspNaarHeader
}=require("./platform-output-cleanup.js");

(async()=>{
  const bron=`<!doctype html><html><head><style>body { color: red; margin: 0px; }</style></head><body>
<script>
const groep={setAttribute(){}};
const horizontaal={setAttribute(){}};
const g={n:24};const perioden=[];const q4PeriodeTijdvak=()=>"15:00–19:00";const q4Mm=()=>"5,9";const oudeAria="Grafiek.";const svg={setAttribute(){}};
groep.setAttribute("aria-label","Neerslagperioden met tijdvak en hoeveelheid per periode");
    horizontaal.setAttribute("aria-label",q4PeriodeTijdvak(g,p)+" · "+q4Mm(p.som)+" mm");
  const detailAria=g.n<=25?" Bij iedere regenperiode staat het tijdvak en de verwachte hoeveelheid.":"";
  svg.setAttribute("aria-label",(oudeAria+" Meetbare neerslag staat als aaneengesloten perioden onder de temperatuurcurve."+detailAria+" Neerslagkansen blijven via de details beschikbaar.").trim());
</script></body></html>`;
  const hard=hardenRuntime(bron);
  const font400='rel="preload" href="/instrument-sans-latin-400-normal.woff2"';
  const font500='rel="preload" href="/instrument-sans-latin-500-normal.woff2"';
  const news400='rel="preload" href="/newsreader-latin-400-normal.woff2"';
  const news500='rel="preload" href="/newsreader-latin-500-normal.woff2"';
  const bodoni400='rel="preload" href="/bodoni-moda-latin-400-normal.woff2"';
  assert(hard.includes(font400),"Instrument Sans 400 preload ontbreekt");
  assert(hard.includes(font500),"Instrument Sans 500 preload ontbreekt terwijl die weight in de kritieke mobiele keten staat");
  assert(hard.includes(news400)&&hard.includes(news500),"Newsreader 400/500 preload ontbreekt terwijl kop, plaatsnaam en temperatuur (G2) die letter gebruiken");
  assert(!hard.includes(bodoni400),"Bodoni wordt sinds G2 niet meer gebruikt en mag niet meer gepreload worden");
  const eersteStijl=hard.indexOf("<style>");
  assert(eersteStijl>0,"eerste stijlblok ontbreekt in geharde testartifact");
  for(const preload of [font400,font500,news400,news500])assert(hard.indexOf(preload)<eersteStijl,"kritieke fontpreload moet vóór het eerste stijlblok staan: "+preload);
  assert(hard.includes('groep.setAttribute("aria-hidden","true")'),"regenperiodegroep is niet decoratief voor accessibility tree");
  assert(!hard.includes('horizontaal.setAttribute("aria-label"'),"ongeldige aria-label op SVG-line bleef staan");
  assert(hard.includes("Neerslagperioden: "),"exacte regenperiodesamenvatting verhuist niet naar het SVG-label");

  const css=cssMinify('<style>body { color: red; margin: 0px; }</style>');
  assert(css.length<'<style>body { color: red; margin: 0px; }</style>'.length,"CSS werd niet kleiner");
  assert(css.includes("body{color:red;margin:0}"),"CSS-minificatie wijzigde onverwacht");

  const routeHtml='<script type="application/ld+json">{"x":1}</script><!-- WEATHER NOW PLAATSROUTE --><script>window.__WEATHERNOW_ROUTE_LOCATION__=Object.freeze({"slug":"almere","lat":52.35,"lon":5.26});</script><script>function publiek(){return 2 + 2;} globalThis.__deliveryTest=publiek();</script>';
  const verzameld=verzamelRuntime(routeHtml);
  assert.equal(verzameld.scripts.length,1,"routebootstrap mag geen executable inline runtime blijven");
  assert.equal(verzameld.earlyScripts.length,0,"zonder stijlblok is er geen pre-paintscript om apart te houden");
  assert.equal(verzameld.routeData.slug,"almere","routebootstrap-data ging verloren");
  assert(verzameld.html.includes('type="application/json" id="weather-now-route"'),"routebootstrap is niet naar data-script gemigreerd");
  assert(verzameld.html.includes('type="application/ld+json"'),"JSON-LD mag niet worden geëxternaliseerd");

  const min=await minifyRuntime(verzameld.scripts,verzameld.routeData);
  assert(min.code.length<min.bron.length,"Terser maakte de test-runtime niet kleiner");
  new vm.Script(min.code);
  assert(/^[0-9a-f]{12}$/.test(hash12(min.code)),"contenthash heeft niet de afgesproken vorm");

  const vroegHtml='<html><head><script>(()=>{const raw=localStorage.getItem("weerbriefing.thema");if(raw)document.documentElement.setAttribute("data-thema","donker");})();</script><style>body{color:red}</style></head><body><script>globalThis.laat=1;</script></body></html>';
  const vroeg=verzamelRuntime(vroegHtml);
  assert.equal(vroeg.earlyScripts.length,1,"echte pre-paint thema-initialisatie moet apart worden gehouden");
  assert.equal(vroeg.scripts.length,1,"gewone bodyruntime blijft in de deferred hoofdbundle");
  assert(vroeg.earlyScripts[0].body.includes('localStorage.getItem("weerbriefing.thema")'),"thema-initialisatie ging verloren");
  const vroegPos=vroeg.html.indexOf(vroeg.earlyScripts[0].token);
  const stijlPos=vroeg.html.indexOf("<style>");
  assert(vroegPos>=0&&vroegPos<stijlPos,"placeholder bewaart de pre-paintpositie vóór CSS");
  const vroegMin=await minifyRuntime([vroeg.earlyScripts[0].body],null);
  assert(vroegMin.code.includes("weerbriefing.thema"),"minificatie verwijderde de vroege themalogica");

  const publicDir=path.resolve(__dirname,"..","public");
  assert.equal(isWeatherAppBestand(path.join(publicDir,"index.html")),true,"homepage moet weather-app ownership hebben");
  assert.equal(isWeatherAppBestand(path.join(publicDir,"weer","amsterdam","index.html")),true,"plaatsroute moet weather-app ownership hebben");
  assert.equal(isWeatherAppBestand(path.join(publicDir,"privacy.html")),false,"privacy-runtime mag nooit als weather-app worden geclassificeerd");
  assert.equal(isWeatherAppBestand(path.join(publicDir,"weer","index.html")),false,"statische weerhub mag nooit als weather-app worden geclassificeerd");

  /* O1 (P32-C) permanente regressietests: per-bouwronde invoermemoisatie (F01),
     contextafhankelijke CSS/@import-uitsluiting (F02) en foutdetectiebehoud (F03). */
  {
    // Positief JS: identieke invoer met andere routeData-objecten -> exact 1 Terser-aanroep + commentaarbehoud
    const jsCache=new Map();
    const tVoor=terserCalls;
    const s=["/*! NEERSLAGPRESENTATIE V2 */\n/* weg */\nfunction hallo(x){ return x + 1; } window.__o1p1 = hallo(41);"];
    const r1=await minifyRuntime(s,{slug:"almere"},jsCache);
    const r2=await minifyRuntime(s,{slug:"zwolle"},jsCache);
    assert.equal(terserCalls-tVoor,1,"identieke JS-invoer binnen één bouwronde moet exact één Terser-aanroep doen");
    assert.equal(r1.code,r2.code,"JS cache-hit moet bit-identieke minified code leveren");
    assert.equal(r1.bron,r2.bron,"JS cache-hit moet identieke bron voor snapshot behouden");
    assert(r1.code.includes("NEERSLAGPRESENTATIE V2"),"verplicht bewaarcommentaar ging verloren");
    assert.equal(jsCache.size,1,"één unieke JS-invoer hoort exact één cache-entry te maken");

    // Sleutelgevoeligheid: 1-tekenverschil en routeData null vs object forceren cache-miss
    const tDiff=terserCalls;
    const optStart=terserOptiesLog.length;
    const d1=await minifyRuntime(["window.__o1v = 1;"],null,jsCache);
    const d2=await minifyRuntime(["window.__o1v = 2;"],null,jsCache);
    const d3=await minifyRuntime(["window.__o1v = 1;"],{slug:"amsterdam"},jsCache);
    assert.equal(terserCalls-tDiff,3,"1-tekenverschil en routeData null vs object moeten elk een cache-miss geven");
    assert.notEqual(d1.code,d2.code,"1-tekenverschil mag nooit dezelfde uitvoer geven");
    assert(!d1.code.includes("weather-now-route")&&d3.code.includes("weather-now-route"),"routePrelude moet deel uitmaken van de cachesleutel");

    // F01: elke Terser-aanroep krijgt verse vaste compileropties (geen gedeeld/gemuteerd optiesobject)
    const opt1=terserOptiesLog[optStart];
    const opt2=terserOptiesLog[optStart+1];
    assert(opt1&&opt2&&opt1!==opt2,"Terser moet per aanroep een vers hoofdoptiesobject ontvangen");
    assert(opt1.compress!==opt2.compress&&opt1.mangle!==opt2.mangle&&opt1.format!==opt2.format,"geneste Terser-opties mogen niet gedeeld worden");
    assert(opt1.format.comments!==opt2.format.comments,"format.comments RegExp moet vers per aanroep zijn");

    // Geen persistente of cross-run JS-cache
    const tNoCache=terserCalls;
    await minifyRuntime(["window.__o1noCache = 1;"],null);
    await minifyRuntime(["window.__o1noCache = 1;"],null);
    assert.equal(terserCalls-tNoCache,2,"zonder invoerCache mag er geen persistente JS-cache zijn");
    const runA=new Map();const runB=new Map();
    const tCross=terserCalls;
    await minifyRuntime(["window.__o1cross = 1;"],null,runA);
    await minifyRuntime(["window.__o1cross = 1;"],null,runB);
    assert.equal(terserCalls-tCross,2,"gescheiden per-bouwronde JS-caches mogen geen resultaten delen");

    // F01 fail-closed: ongeldig invoerCache-type gooit TypeError; ongeldige gecachete waarde wordt nooit hergebruikt
    await assert.rejects(()=>minifyRuntime(["window.__o1bad = 1;"],null,{}),TypeError,"niet-Map invoerCache moet fail-closed falen in minifyRuntime");
    assert.throws(()=>cssMinify("<style>a{color:red}</style>",{}),TypeError,"niet-Map invoerCache moet fail-closed falen in cssMinify");
    const vuileJsCache=new Map([["window.__o1vuil = 1;",""]]);
    const tVuil=terserCalls;
    const schoon=await minifyRuntime(["window.__o1vuil = 1;"],null,vuileJsCache);
    assert.equal(terserCalls-tVuil,1,"lege of ongeldige gecachete JS-waarde mag nooit worden teruggegeven");
    assert(schoon&&schoon.code.includes("__o1vuil"),"ongeldige cache-entry moet veilig opnieuw geminificeerd worden");

    // Negatief JS: syntaxfout en lege Terser-uitvoer worden nooit gecachet en blijven bij herhaling falen
    const negJsCache=new Map();
    await minifyRuntime(["function ok(){ return 1; }"],null,negJsCache);
    assert.equal(negJsCache.size,1);
    await assert.rejects(()=>minifyRuntime(["function kapot( { return 1; }"],null,negJsCache),SyntaxError,"syntaxfout moet falen");
    assert.equal(negJsCache.size,1,"syntaxfout mag niet in de cache komen");
    await assert.rejects(()=>minifyRuntime(["function kapot( { return 1; }"],null,negJsCache),SyntaxError,"herhaalde syntaxfout moet opnieuw falen");
    assert.equal(await minifyRuntime(["   \n  "],null,negJsCache),null,"lege invoer blijft null");
    assert.equal(negJsCache.size,1,"lege invoer mag niet in de cache komen");
    await assert.rejects(()=>minifyRuntime(["// alleen commentaar"],null,negJsCache),/Terser leverde geen runtime op/,"commentaar-only invoer moet falen");
    assert.equal(negJsCache.size,1,"lege Terser-uitvoer mag niet in de cache komen");
    await assert.rejects(()=>minifyRuntime(["// alleen commentaar"],null,negJsCache),/Terser leverde geen runtime op/,"herhaalde lege Terser-uitvoer moet opnieuw falen");

    // Positief CSS: cache-hit met behoud van tag-attributen, 1-tekenverschil cache-miss, geen cross-run cache
    const cssCache=new Map();
    const cVoor=cleanCssCalls;
    const hA='<style id="a">body { color: #ff0000; margin: 0px; }</style>';
    const hB='<style id="b">body { color: #ff0000; margin: 0px; }</style>';
    const hC='<style id="b">body { color: #00ff00; margin: 0px; }</style>';
    const cA=cssMinify(hA,cssCache);
    const cB=cssMinify(hB,cssCache);
    const cC=cssMinify(hC,cssCache);
    assert.equal(cleanCssCalls-cVoor,2,"identieke CSS in twee <style>-tags hoort 1 hit en 1 miss te geven; gewijzigde CSS 1 miss");
    assert(cA.includes('<style id="a">body{color:red;margin:0}</style>'));
    assert(cB.includes('<style id="b">body{color:red;margin:0}</style>'),"<style>-attributen moeten bij cache-hit behouden blijven");
    assert(cC.includes('<style id="b">body{color:#0f0;margin:0}</style>'));
    assert.equal(cssCache.size,2);
    const cNoCache=cleanCssCalls;
    cssMinify("<style>p{color:red}</style>");
    cssMinify("<style>p{color:red}</style>");
    assert.equal(cleanCssCalls-cNoCache,2,"zonder invoerCache mag er geen persistente CSS-cache zijn");

    // F02: contextafhankelijke CSS (@import, inclusief commentaarsplitsing volgens CleanCSS 5.3.3-tokenizer) wordt nooit gecachet
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),"watishetweer-o1-css-"));
    try{
      const impPad=path.join(tmpDir,"extern.css");
      const impCssPad=path.relative(process.cwd(),impPad).split(path.sep).join("/");
      const impCache=new Map();
      fs.writeFileSync(impPad,"body { color: #ff0000; }","utf8");
      const cImpVoor=cleanCssCalls;
      const imp1=cssMinify(`<style>@import "${impCssPad}";</style>`,impCache);
      assert(imp1.includes("body{color:red}"),"lokale @import moet via oorspronkelijk CleanCSS-pad werken");
      assert.equal(impCache.size,0,"@import-CSS mag nooit in cssInvoerCache komen");
      fs.writeFileSync(impPad,"body { color: #0000ff; }","utf8");
      const imp2=cssMinify(`<style>@import "${impCssPad}";</style>`,impCache);
      assert(imp2.includes("body{color:#00f}"),"gewijzigd geïmporteerd CSS-bestand moet opnieuw vanaf schijf gelezen worden");
      assert.equal(impCache.size,0,"herhaalde @import-CSS mag nooit in cssInvoerCache komen");
      assert.equal(cleanCssCalls-cImpVoor,2,"beide @import-aanroepen moeten CleanCSS echt uitvoeren");

      // CleanCSS 5.3.3-tokenizer ondersteunt commentaar binnen @import (bijv. @imp/*x*/ort en @/*x*/import)
      fs.writeFileSync(impPad,"body { color: #008000; }","utf8");
      const impSplit1=cssMinify(`<style>@imp/*x*/ort "${impCssPad}";</style>`,impCache);
      const impSplit2=cssMinify(`<style>@/*x*/import "${impCssPad}";</style>`,impCache);
      assert(impSplit1.includes("body{color:green}")&&impSplit2.includes("body{color:green}"),"commentaar-gesplitste @import moet ongecached werken");
      assert.equal(impCache.size,0,"commentaar-gesplitste @import mag nooit gecachet worden");

      // Ontbrekend lokaal @import-pad (normaal, hoofdletters zonder spatie en commentaar-gesplitst) blijft altijd falen
      const ontbrekendPad=path.join(tmpDir,"bestaat-niet.css").split(path.sep).join("/");
      for(const variant of [
        `<style>@import url(${ontbrekendPad});</style>`,
        `<style>@IMPORT"${ontbrekendPad}";</style>`,
        `<style>@imp/*x*/ort "${ontbrekendPad}";</style>`
      ]){
        assert.throws(()=>cssMinify(variant,impCache),/CSS-minificatie mislukt/,"ontbrekende @import moet falen: "+variant);
        assert.throws(()=>cssMinify(variant,impCache),/CSS-minificatie mislukt/,"herhaalde ontbrekende @import moet opnieuw falen: "+variant);
      }
      assert.equal(impCache.size,0,"foutieve @import-CSS mag nooit in de cache komen");
    }finally{fs.rmSync(tmpDir,{recursive:true,force:true});}

    // Bestaande guards blijven onverminderd actief
    assert.throws(()=>verzamelRuntime("<script>window.__WEATHERNOW_ROUTE_LOCATION__=Object.freeze({kapot:});</script>"),/Ongeldige routebootstrap/);
    assert.throws(()=>migreerCspNaarHeader('<meta http-equiv="Content-Security-Policy" content="a"><meta http-equiv="Content-Security-Policy" content="b">'),/CSP-meta komt meer dan één keer voor/);
    assert.throws(()=>hardenRuntime("<html><head></head><body><script>function q4Regenperioden(){}</script></body></html>"),/verwacht exact één bronanker/);
  }

  console.log("Platform-output-cleanup: ARIA/font/CSS/JS-hardening, echt pre-paintscriptbehoud, routebootstrap-migratie, app-versus-page ownership en O1-invoermemoisatie (F01/F02/F03) geslaagd.");
})().catch(e=>{console.error(e&&e.stack||e);process.exit(1);});
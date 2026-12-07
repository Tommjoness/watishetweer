"use strict";

const fs=require("fs");
const path=require("path");
const crypto=require("crypto");
const vm=require("vm");
const {minify}=require("terser");
const CleanCSS=require("clean-css");
const {vernieuwServiceworkerCache}=require("./postbuild-cache.js");
const {retirePressure,verifieerPressureRetired}=require("./pressure-retirement.js");
const {vroegeForecastBron,VROEGE_FORECAST_MARKER}=require("./vroege-forecast.js");

const ROOT=path.join(__dirname,"..");
const PUBLIC=path.join(ROOT,"public");
const BRON_SNAPSHOT=path.join(ROOT,".weather-runtime-source.tmp");
const RAIN_ARIA_OUD='groep.setAttribute("aria-label","Neerslagperioden met tijdvak en hoeveelheid per periode");';
const RAIN_ARIA_NIEUW='groep.setAttribute("aria-hidden","true");';
const RAIN_LINE_OUD='    horizontaal.setAttribute("aria-label",q4PeriodeTijdvak(g,p)+" · "+q4Mm(p.som)+" mm");\n';
const RAIN_SVG_OUD='  svg.setAttribute("aria-label",(oudeAria+" Meetbare neerslag staat als aaneengesloten perioden onder de temperatuurcurve."+detailAria+" Neerslagkansen blijven via de details beschikbaar.").trim());';
const RAIN_SVG_NIEUW='  const periodeAria=g.n<=25?perioden.map(p=>q4PeriodeTijdvak(g,p)+" · "+q4Mm(p.som)+" mm").join("; "):"";\n  const periodeDetail=periodeAria?" Neerslagperioden: "+periodeAria+".":"";\n  svg.setAttribute("aria-label",(oudeAria+" Meetbare neerslag staat als aaneengesloten perioden onder de temperatuurcurve."+periodeDetail+detailAria+" Neerslagkansen blijven via de details beschikbaar.").trim());';
const CSP_META=/<meta http-equiv="Content-Security-Policy" content="[^"]*">\s*/gi;
const FONT_PRELOADS=[
  {href:"/instrument-sans-latin-400-normal.woff2",tag:'<link rel="preload" href="/instrument-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>'},
  {href:"/instrument-sans-latin-500-normal.woff2",tag:'<link rel="preload" href="/instrument-sans-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin>'},
  {href:"/newsreader-latin-400-normal.woff2",tag:'<link rel="preload" href="/newsreader-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>'},
  {href:"/newsreader-latin-500-normal.woff2",tag:'<link rel="preload" href="/newsreader-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin>'}
];
const DELIVERY_META='<meta name="weather-delivery" content="external-minified-v1">';
const SCRIPT_RE=/<script([^>]*)>([\s\S]*?)<\/script>/gi;
const ROUTE_BOOTSTRAP=/^\s*window\.__WEATHERNOW_ROUTE_LOCATION__=Object\.freeze\((\{[\s\S]*\})\);\s*$/;
const BEWAAR_COMMENTS=/NEERSLAGPRESENTATIE V2|CHECKPOINT 25 Q1|GEDEELDE URL PLAATSIDENTITEIT/;
const HASHED_RUNTIME=/^(?:app|early|page)-[0-9a-f]{12}\.min\.js$|^bootstrap-[0-9a-f]{12}(?:\.min)?\.js$/;
const BOOTSTRAP_RUNTIME=/^bootstrap-[0-9a-f]{12}\.min\.js$/;
/* CleanCSS 5.3.3 gebruikt met rebase:false en sourceMap:false uitsluitend @import
   voor schijf-/externe context; de tokenizer voegt commentaar tussen letters van
   een at-rule samen, daarom dekt deze detectie ook tussenliggende CSS-commentaren. */
const CSS_IMPORT_RE=/@(?:\/\*[\s\S]*?\*\/)*i(?:\/\*[\s\S]*?\*\/)*m(?:\/\*[\s\S]*?\*\/)*p(?:\/\*[\s\S]*?\*\/)*o(?:\/\*[\s\S]*?\*\/)*r(?:\/\*[\s\S]*?\*\/)*t/i;
function heeftContextAfhankelijkeCss(css){
  const tekst=String(css||"");
  return tekst.includes("@")&&CSS_IMPORT_RE.test(tekst);
}
function valideerInvoerCache(invoerCache){
  if(invoerCache===null||invoerCache===undefined)return null;
  if(!(invoerCache instanceof Map))throw new TypeError("invoerCache moet een Map of null zijn.");
  return invoerCache;
}
function maakCleanCssOpties(){
  return {level:{1:{all:true},2:false},rebase:false};
}
function maakTerserOpties(){
  return {
    ecma:2020,
    compress:{passes:2,defaults:true},
    mangle:{toplevel:false},
    format:{comments:new RegExp(BEWAAR_COMMENTS.source,BEWAAR_COMMENTS.flags),semicolons:true}
  };
}

function htmlBestanden(dir){
  const uit=[];
  for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,ent.name);
    if(ent.isDirectory())uit.push(...htmlBestanden(p));
    else if(ent.isFile()&&ent.name.endsWith(".html"))uit.push(p);
  }
  return uit;
}
function isDataScript(attrs){
  return /\btype\s*=\s*["'](?:application\/ld\+json|application\/json)["']/i.test(String(attrs||""));
}
function isExternScript(attrs){return /\bsrc\s*=/i.test(String(attrs||""));}
function vervangExact(bron,oud,nieuw,label){
  const aantal=bron.split(oud).length-1;
  if(aantal!==1)throw new Error(label+" verwacht exact één bronanker; gevonden "+aantal);
  return bron.replace(oud,nieuw);
}
function voegFontPreloadsToe(html){
  let bron=String(html||"");
  const ontbrekend=FONT_PRELOADS.filter(x=>!bron.includes('rel="preload" href="'+x.href+'"'));
  if(!ontbrekend.length)return bron;
  const blok=ontbrekend.map(x=>x.tag).join("\n")+"\n";
  /* Zet de bekende above-the-fold fonts vóór het eerste stijlblok. Daarmee kan
     de browser hun downloads al starten voordat hij de omvangrijke inline CSS
     parseert. De 500-weight staat expliciet in de set omdat Lighthouse hem in
     de actuele mobiele kritieke keten aantrof. */
  const stijlPos=bron.search(/<style\b/i);
  if(stijlPos>=0)return bron.slice(0,stijlPos)+blok+bron.slice(stijlPos);
  const anker="</head>";
  if((bron.split(anker).length-1)!==1)throw new Error("Head-einde ontbreekt of is dubbel voor fontpreload.");
  return bron.replace(anker,blok+anker);
}
function hardenRuntime(html){
  let bron=voegFontPreloadsToe(html);
  const heeftQ4=bron.includes("function q4Regenperioden")||bron.includes(RAIN_ARIA_OUD);
  if(heeftQ4){
    bron=vervangExact(bron,RAIN_ARIA_OUD,RAIN_ARIA_NIEUW,"regenperiodegroep-ARIA");
    bron=vervangExact(bron,RAIN_LINE_OUD,"","regenperiodelijn-ARIA");
    bron=vervangExact(bron,RAIN_SVG_OUD,RAIN_SVG_NIEUW,"regenperiode-SVG-samenvatting");
  }
  return bron;
}
function cssMinify(html,invoerCache=null){
  const cache=valideerInvoerCache(invoerCache);
  let fout=null;
  const uit=String(html).replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi,(vol,attrs,css)=>{
    const magCachen=Boolean(cache)&&!heeftContextAfhankelijkeCss(css);
    if(magCachen&&cache.has(css)){
      const geraakt=cache.get(css);
      if(typeof geraakt==="string")return "<style"+attrs+">"+geraakt+"</style>";
    }
    const resultaat=new CleanCSS(maakCleanCssOpties()).minify(css);
    if(resultaat.errors&&resultaat.errors.length){fout=new Error("CSS-minificatie mislukt: "+resultaat.errors.join("; "));return vol;}
    if(magCachen&&!fout)cache.set(css,resultaat.styles);
    return "<style"+attrs+">"+resultaat.styles+"</style>";
  });
  if(fout)throw fout;
  return uit;
}
function routeDataScript(json){
  return '<script type="application/json" id="weather-now-route">'+JSON.stringify(json).replace(/</g,"\\u003c")+'</script>';
}
function verzamelRuntime(html){
  const bron=String(html);
  const eersteStijl=bron.search(/<style\b/i);
  const scripts=[];const earlyScripts=[];let routeData=null;
  const zonder=bron.replace(SCRIPT_RE,(vol,attrs,body,offset)=>{
    if(isDataScript(attrs)||isExternScript(attrs))return vol;
    const route=ROUTE_BOOTSTRAP.exec(body);
    if(route){
      try{routeData=JSON.parse(route[1]);}catch(e){throw new Error("Ongeldige routebootstrap: "+e.message);}
      return routeDataScript(routeData);
    }
    /* Een klein executable script dat bewust vóór het eerste stijlblok staat,
       heeft pre-paintsemantiek. Dat mag niet naar de deferred bodybundle worden
       verplaatst: dan kan bijvoorbeeld een opgeslagen donker thema één frame
       in het lichte thema renderen. We externaliseren zo'n script wél voor de
       strikte CSP, maar bewaren zijn exacte positie en synchrone uitvoervolgorde. */
    if(eersteStijl>=0&&offset<eersteStijl){
      const token=`<!-- WEATHER EARLY SCRIPT ${earlyScripts.length} -->`;
      earlyScripts.push({token,body});
      return token;
    }
    scripts.push(body);
    return "";
  });
  return {html:zonder,scripts,earlyScripts,routeData};
}
function routePrelude(){
  return '(function(){const el=document.getElementById("weather-now-route");if(!el)return;try{window.__WEATHERNOW_ROUTE_LOCATION__=Object.freeze(JSON.parse(el.textContent||"null"));}catch(e){window.__WEATHERNOW_ROUTE_LOCATION__=null;}})();\n';
}
async function minifyRuntime(scripts,routeData,invoerCache=null){
  const cache=valideerInvoerCache(invoerCache);
  const bron=(routeData?routePrelude():"")+scripts.join("\n;\n");
  if(!bron.trim())return null;
  if(cache&&cache.has(bron)){
    const geraakt=cache.get(bron);
    if(typeof geraakt==="string"&&geraakt.length>0)return {bron,code:geraakt};
  }
  new vm.Script(bron,{filename:"delivery-runtime-source.js"});
  const resultaat=await minify(bron,maakTerserOpties());
  if(!resultaat||!resultaat.code)throw new Error("Terser leverde geen runtime op.");
  new vm.Script(resultaat.code,{filename:"delivery-runtime-min.js"});
  if(cache)cache.set(bron,resultaat.code);
  return {bron,code:resultaat.code};
}
function hash12(v){return crypto.createHash("sha256").update(v).digest("hex").slice(0,12);}
function isWeatherAppBestand(bestand){
  const rel=path.relative(PUBLIC,bestand).split(path.sep).join("/");
  return rel==="index.html"||/^weer\/[^/]+\/index\.html$/.test(rel);
}
function bootstrapUitRoot(html){
  const gevonden=[];
  for(const m of String(html||"").matchAll(/<script\b([^>]*)><\/script>/gi)){
    const attrs=m[1]||"";
    if(!/\bdata-weather-bootstrap\b/i.test(attrs))continue;
    const src=/\bsrc=["']\/([^"']+)["']/i.exec(attrs);
    if(!src)throw new Error("Bootstrap-script mist een lokale src.");
    gevonden.push(src[1]);
  }
  if(gevonden.length!==1)throw new Error("Homepage moet vóór delivery exact één bootstrapasset hebben; gevonden "+gevonden.length+".");
  if(!BOOTSTRAP_RUNTIME.test(gevonden[0]))throw new Error("Ongeldige actuele bootstrapasset: "+gevonden[0]);
  const pad=path.join(PUBLIC,gevonden[0]);
  if(!fs.existsSync(pad))throw new Error("Actuele bootstrapasset ontbreekt op disk: "+gevonden[0]);
  return gevonden[0];
}
function verwijderOudeBundles(behoud=new Set()){
  for(const naam of fs.readdirSync(PUBLIC)){
    if(HASHED_RUNTIME.test(naam)&&!behoud.has(naam))fs.rmSync(path.join(PUBLIC,naam),{force:true});
  }
}
function migreerCspNaarHeader(html){
  let bron=String(html),aantal=(bron.match(CSP_META)||[]).length;
  if(aantal>1)throw new Error("CSP-meta komt meer dan één keer voor: "+aantal);
  if(aantal===1)bron=bron.replace(CSP_META,"");
  if(!bron.includes(DELIVERY_META)&&bron.includes("</head>"))bron=bron.replace("</head>",DELIVERY_META+"\n</head>");
  return bron;
}
function voegBundleToe(html,naam){
  let bron=migreerCspNaarHeader(html);
  if((bron.split("</body>").length-1)!==1)throw new Error("body-einde ontbreekt of is dubbel bij delivery.");
  return bron.replace("</body>",'<script src="/'+naam+'" defer></script>\n</body>');
}
async function vervangVroegeScripts(html,earlyScripts,cache,invoerCache=null){
  let bron=String(html);
  for(const vroeg of earlyScripts||[]){
    const runtime=await minifyRuntime([vroeg.body],null,invoerCache);
    if(!runtime)throw new Error("Lege vroege runtime kan pre-paintvolgorde niet bewaren.");
    let naam=cache.get(runtime.code);
    if(!naam){
      naam="early-"+hash12(runtime.code)+".min.js";
      fs.writeFileSync(path.join(PUBLIC,naam),runtime.code,"utf8");
      cache.set(runtime.code,naam);
    }
    const tag='<script src="/'+naam+'"></script>';
    bron=vervangExact(bron,vroeg.token,tag,"vroege-scriptpositie");
  }
  return bron;
}
/* Vroege weeraanvraag in de bootstrap. Pas hier is de adresopbouw van de app
   definitief (pressure-retirement en hardening zijn toegepast), dus pas hier
   wordt die letterlijk uit de onverkleinde root-runtime overgenomen. De
   bootstrap krijgt daarmee nieuwe inhoud en dus een nieuwe hashnaam; alle
   HTML-verwijzingen en de serviceworker volgen die naam. */
function voegVroegeForecastToe(bootstrapBundle,rootBron,bestanden){
  const oudPad=path.join(PUBLIC,bootstrapBundle);
  const bestaand=fs.readFileSync(oudPad,"utf8");
  if(bestaand.includes(VROEGE_FORECAST_MARKER))return bootstrapBundle;
  const bron=bestaand+vroegeForecastBron(rootBron);
  const naam="bootstrap-"+hash12(bron)+".min.js";
  fs.writeFileSync(path.join(PUBLIC,naam),bron,"utf8");
  let verwijzingen=0;
  for(const bestand of bestanden){
    const html=fs.readFileSync(bestand,"utf8");
    const aantal=html.split("/"+bootstrapBundle).length-1;
    if(!aantal)continue;
    verwijzingen+=aantal;
    fs.writeFileSync(bestand,html.split("/"+bootstrapBundle).join("/"+naam),"utf8");
  }
  if(!verwijzingen)throw new Error("Vroege weeraanvraag: geen HTML verwijst naar de bootstrap "+bootstrapBundle+".");
  if(naam!==bootstrapBundle)fs.rmSync(oudPad);
  return naam;
}
function werkServiceworkerBij(rootBundle,bootstrapBundle){
  const swPad=path.join(PUBLIC,"sw.js");
  if(!fs.existsSync(swPad)||!rootBundle||!bootstrapBundle)return;
  let sw=fs.readFileSync(swPad,"utf8");
  const shellAnker='  "./", "./index.html", "./manifest.json"';
  if((sw.split(shellAnker).length-1)!==1)throw new Error("Serviceworker-shellanker ontbreekt of is dubbel.");
  sw=sw.replace(shellAnker,'  "./", "./index.html", "./'+rootBundle+'", "./'+bootstrapBundle+'", "./manifest.json"');
  fs.writeFileSync(swPad,sw,"utf8");
}
async function optimaliseerPublic(publicDir=PUBLIC){
  if(path.resolve(publicDir)!==path.resolve(PUBLIC))throw new Error("Delivery-optimalisatie werkt uitsluitend op de definitieve public-map.");
  for(const naam of ["functions","cloudflare"])fs.rmSync(path.join(PUBLIC,naam),{recursive:true,force:true});
  const rootVoorDelivery=fs.readFileSync(path.join(PUBLIC,"index.html"),"utf8");
  const bootstrapBundle=bootstrapUitRoot(rootVoorDelivery);
  verwijderOudeBundles(new Set([bootstrapBundle]));
  const bestanden=htmlBestanden(PUBLIC).sort();
  if(!bestanden.includes(path.join(PUBLIC,"index.html")))throw new Error("public/index.html ontbreekt voor delivery-optimalisatie.");
  const bundleCache=new Map();const earlyCache=new Map();const runtimeInvoerCache=new Map();const cssInvoerCache=new Map();let rootBundle=null,rootBron=null;
  const appBundles=new Set(),pageBundles=new Set();
  for(const bestand of bestanden){
    /* Pressure-retirement hoort bewust hier: dit is de laatste deliverymutator,
       ná alle historische UI/runtimelagen en vóór bundling/minificatie. */
    let html=retirePressure(fs.readFileSync(bestand,"utf8"));
    if(!/<script/i.test(html)){fs.writeFileSync(bestand,cssMinify(migreerCspNaarHeader(html),cssInvoerCache),"utf8");continue;}
    html=hardenRuntime(html);
    const verzameld=verzamelRuntime(html);
    let geleverd=await vervangVroegeScripts(verzameld.html,verzameld.earlyScripts,earlyCache,runtimeInvoerCache);
    if(!verzameld.scripts.length){
      fs.writeFileSync(bestand,cssMinify(migreerCspNaarHeader(geleverd),cssInvoerCache),"utf8");
      continue;
    }
    const runtime=await minifyRuntime(verzameld.scripts,verzameld.routeData,runtimeInvoerCache);
    const weatherApp=isWeatherAppBestand(bestand);
    if(bestand===path.join(PUBLIC,"index.html")){rootBron=runtime.bron;fs.writeFileSync(BRON_SNAPSHOT,rootBron,"utf8");}
    const prefix=weatherApp?"app":"page";
    const sleutel=prefix+":"+runtime.code;
    let naam=bundleCache.get(sleutel);
    if(!naam){
      naam=prefix+"-"+hash12(runtime.code)+".min.js";
      fs.writeFileSync(path.join(PUBLIC,naam),runtime.code,"utf8");
      bundleCache.set(sleutel,naam);
    }
    if(weatherApp)appBundles.add(naam);else pageBundles.add(naam);
    if(bestand===path.join(PUBLIC,"index.html"))rootBundle=naam;
    let uit=voegBundleToe(geleverd,naam);
    uit=cssMinify(uit,cssInvoerCache);
    fs.writeFileSync(bestand,uit,"utf8");
  }
  if(!rootBundle||!rootBron)throw new Error("Homepage-runtime is niet verpakt.");
  if(appBundles.size!==1)throw new Error("Weather-app delivery moet exact één gedeelde app-bundle opleveren; gevonden "+appBundles.size+".");
  const bootstrapDefinitief=voegVroegeForecastToe(bootstrapBundle,rootBron,bestanden);
  werkServiceworkerBij(rootBundle,bootstrapDefinitief);
  vernieuwServiceworkerCache(PUBLIC,"delivery-pressure-retired");
  const rootHtml=fs.readFileSync(path.join(PUBLIC,"index.html"),"utf8");
  if(/<script(?![^>]*\bsrc=)(?![^>]*\btype=["'](?:application\/ld\+json|application\/json)["'])[^>]*>[\s\S]*?<\/script>/i.test(rootHtml))throw new Error("Executable inline script bleef achter op homepage.");
  if(/http-equiv="Content-Security-Policy"/i.test(rootHtml))throw new Error("CSP-meta bleef achter na header-migratie.");
  if(rootHtml.includes('horizontaal.setAttribute("aria-label"'))throw new Error("Ongeldige line-ARIA bleef achter in delivery-runtime.");
  if(!rootHtml.includes(`src="/${bootstrapDefinitief}" defer data-weather-bootstrap`))throw new Error("Deferred bootstrapasset ontbreekt na delivery.");
  for(const bestand of bestanden)verifieerPressureRetired(fs.readFileSync(bestand,"utf8"),bestand);
  verifieerPressureRetired(rootBron,"delivery runtime snapshot");
  return {htmlBestanden:bestanden.length,bundles:bundleCache.size,appBundles:appBundles.size,pageBundles:pageBundles.size,earlyBundles:earlyCache.size,rootBundle,bootstrapBundle:bootstrapDefinitief};
}

function voegPostHogNaDeliveryToe(){
  /* Analytics komt bewust pas ná de semantische runtime-/deliveryguards. Zo
     blijft de WeatherNow-runtime strikt gesloten voor onbekende scripts, terwijl
     de afzonderlijke privacygerichte analyticslaag de definitieve HTML krijgt. */
  const resultaat=require("./apply-posthog-analytics.js").pasArtifactAan(PUBLIC);
  const cache=vernieuwServiceworkerCache(PUBLIC,"delivery-posthog-analytics");
  return {...resultaat,cache};
}

async function voegTaalNaDeliveryToe(){
  /* De taallader komt, net als analytics, pas na de deliveryguards: de
     WeatherNow-runtime zelf blijft ongewijzigd en de Nederlandse pagina laadt
     alleen deze kleine lader. */
  const resultaat=await require("./apply-taal.js").pasArtifactAan(PUBLIC);
  const cache=vernieuwServiceworkerCache(PUBLIC,"delivery-taal");
  return {...resultaat,cache};
}

if(require.main===module){
  optimaliseerPublic().then(async r=>{
    const posthog=voegPostHogNaDeliveryToe();
    const taal=await voegTaalNaDeliveryToe();
    console.log(`Platform/delivery cleanup: ${r.htmlBestanden} HTML-bestanden, ${r.appBundles} gedeelde app-bundle, ${r.pageBundles} page-bundles, ${r.earlyBundles} vroege bundles; bootstrap ${r.bootstrapBundle}; pressure-retired; homepage ${r.rootBundle}; PostHog na delivery op ${posthog.scripts} HTML-bestanden; taallader ${taal.lader} op ${taal.bestanden} HTML-bestanden; cache ${taal.cache}.`);
  }).catch(e=>{console.error(e&&e.stack||e);process.exit(1);});
}

module.exports={hardenRuntime,cssMinify,verzamelRuntime,minifyRuntime,hash12,isWeatherAppBestand,bootstrapUitRoot,migreerCspNaarHeader,optimaliseerPublic,voegPostHogNaDeliveryToe,voegTaalNaDeliveryToe,BRON_SNAPSHOT};

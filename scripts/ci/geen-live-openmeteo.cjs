"use strict";

/* Geen live Open-Meteo vanuit CI (P0, 20 november 2026; fase B, december 2026).

   Open-Meteo blokkeert en beperkt IP-adressen agressief bij misbruik en vraagt
   uitdrukkelijk om in CI mocktests te gebruiken in plaats van live API-aanroepen
   (Patrick Zippenfenig, ticket #235915). GitHub-runners delen hun IP-adressen.

   Dit bestand wordt via NODE_OPTIONS="--require=…/scripts/ci/geen-live-openmeteo.cjs" in iedere
   Node-opdracht van een CI-job geladen (job- of stap-env; GitHub weigert NODE_OPTIONS via $GITHUB_ENV).
   Het doet drie dingen:
   1. Activeringsbewijs. Bij het laden schrijft ieder proces één regel {kanaal:"actief"} met versie,
      SHA-256 van dit bestand, nonce, run, poging, job en stap (GITHUB_ACTION, de `id:` van de stap) in het
      logbestand (GEEN_LIVE_OPENMETEO_LOG). Kan een regel niet worden geschreven, dan eindigt het proces met
      exitcode 1 (fail-closed).
   2. Blokkeren. Een aanvraag naar open-meteo.com of een subdomein (en naar de sentinel *.open-meteo.invalid,
      gebruikt door de canarie en de tests) bereikt het netwerk niet:
      - Node: dns.lookup/dns.promises.lookup, dns.resolve…, dns.promises.resolve…, dns.Resolver, globale
        fetch en http(s).request/get weigeren die hosts (ENOTFOUND). net/tls/http2 lopen via dns.lookup.
        Kindprocessen (spawn/execFile/fork/exec) zonder deze bewaker in NODE_OPTIONS krijgen hem erbij.
      - Playwright: Chromium start met een resolverregel (samengevoegd met een bestaande
        --host-resolver-rules) die deze hosts niet laat opzoeken; iedere context krijgt als laagste route een
        vangnet dat een verzoek afbreekt; een route van een test die voor deze hosts route.continue() of
        route.fetch() aanroept, wordt afgebroken in plaats van doorgestuurd. Fixtures (fulfill) werken
        ongewijzigd. Een WebSocket naar deze hosts vanuit een pagina of frame wordt gesloten vóór iedere verbinding.
      - WebKit en service workers (OA1): een context zonder serviceWorkers-optie krijgt "block"; met
        uitdrukkelijk "allow" krijgt hij een weigerende contextproxy van de bewaker (zie metWerkerbeleid).
      - Bewust NIET: een <link rel=preconnect|dns-prefetch> in WebKit opent DNS en TCP/TLS zonder HTTP-
        aanvraag (restpunt R1, docs/open-meteo-monitoring.md). Fase B blokkeert dus niet al het
        Open-Meteo-netwerkverkeer; wel iedere HTTP/API-aanvraag.
   3. Vastleggen. Iedere geblokkeerde poging komt als JSON-regel in hetzelfde log. De afsluitende stap
      (geen-live-openmeteo-controle.js) faalt bij één poging en bij ieder ontbrekend, onvolledig, ongeldig
      of verouderd bewijs (geen-live-openmeteo-log.cjs). Met GEEN_LIVE_OPENMETEO=streng faalt bovendien het
      proces zelf bij een poging.

   Netwerkdiagnostiek van Open-Meteo hoort niet in CI; echte beschikbaarheid wordt buiten GitHub Actions
   bewaakt (docs/open-meteo-monitoring.md). */

const fs=require("fs");
const os=require("os");
const path=require("path");
const crypto=require("crypto");

const VERSIE="fase-b-3";
const HOST=/(^|\.)open-meteo\.(com|invalid)\.?$/i;
const CANARIE_HOST="canarie.open-meteo.invalid";
const LOG=process.env.GEEN_LIVE_OPENMETEO_LOG||path.join(os.tmpdir(),"geen-live-openmeteo.jsonl");
const STRENG=process.env.GEEN_LIVE_OPENMETEO==="streng";
const RESOLVER_REGELS="MAP open-meteo.com ~NOTFOUND, MAP *.open-meteo.com ~NOTFOUND, MAP open-meteo.com. ~NOTFOUND, MAP *.open-meteo.com. ~NOTFOUND, MAP open-meteo.invalid ~NOTFOUND, MAP *.open-meteo.invalid ~NOTFOUND, MAP open-meteo.invalid. ~NOTFOUND, MAP *.open-meteo.invalid. ~NOTFOUND";
const RESOLVER="--host-resolver-rules="+RESOLVER_REGELS;
const KENMERK=Symbol.for("wiw.geenLiveOpenMeteo");
const CONTROLE=path.join(__dirname,"geen-live-openmeteo-controle.js");
const EIGEN_HASH=(()=>{try{return crypto.createHash("sha256").update(fs.readFileSync(__filename)).digest("hex");}catch(e){return "";}})();
const VERPLICHTE_REQUIRE="--require="+(/\s/.test(__filename)?JSON.stringify(__filename):__filename);

function hostSchoon(host){return typeof host==="string"?host.trim().replace(/^\[|\]$/g,""):"";}
function isOpenMeteo(host){return HOST.test(hostSchoon(host));}
function isCanarie(host){return hostSchoon(host).toLowerCase().replace(/\.$/,"")===CANARIE_HOST;}
function hostVan(invoer){
  try{
    if(invoer==null)return "";
    if(typeof invoer==="string")return new URL(invoer).hostname;
    if(invoer instanceof URL)return invoer.hostname;
    if(typeof invoer.url==="string")return new URL(invoer.url).hostname;
    if(typeof invoer.hostname==="string")return invoer.hostname;
    if(typeof invoer.host==="string")return invoer.host.split(":")[0];
  }catch(e){}
  return "";
}
const urlHost=url=>{try{return new URL(url).hostname;}catch(e){return "";}};

let aantal=0,schrijfFout=false;
function context(){
  const e=process.env;
  return {versie:VERSIE,sha256:EIGEN_HASH,nonce:e.GEEN_LIVE_OPENMETEO_NONCE||"",pid:process.pid,ppid:process.ppid,
    script:path.relative(process.cwd(),process.argv[1]||"")||process.argv[1]||"",
    stap:e.GITHUB_ACTION||"",job:e.GITHUB_JOB||"",run:e.GITHUB_RUN_ID||"",poging:e.GITHUB_RUN_ATTEMPT||""};
}
/* Schrijffouten zijn fail-closed: het proces eindigt dan niet met exitcode 0 (zie installeer). */
function schrijf(regel){
  try{fs.appendFileSync(LOG,JSON.stringify(regel)+"\n");return true;}
  catch(e){
    schrijfFout=true;
    try{process.stderr.write(`[geen-live-openmeteo] kan niet schrijven naar ${LOG}: ${e.message}\n`);}catch(x){}
    return false;
  }
}
/* Een geblokkeerde poging. Een poging naar de canariehost is geen poging maar het werkingsbewijs van de
   canarie (canarie:true); de controle telt die apart. */
function leg(kanaal,doel,host){
  const canarie=isCanarie(host!==undefined?host:urlHost(String(doel))||String(doel));
  if(!canarie)aantal++;
  const regel=Object.assign({tijd:new Date().toISOString(),kanaal,doel:String(doel).slice(0,300),canarie},context());
  schrijf(regel);
  if(!canarie)try{process.stderr.write(`[geen-live-openmeteo] geblokkeerd (${kanaal}): ${regel.doel}\n`);}catch(e){}
}
/* Informatie zonder poging (bijvoorbeeld een aangevuld kindproces). */
function info(kanaal,doel){schrijf(Object.assign({tijd:new Date().toISOString(),kanaal,doel:String(doel).slice(0,300),info:true},context()));}
function weigerFout(host){
  const e=new Error(`getaddrinfo ENOTFOUND ${host} (live Open-Meteo is in CI geblokkeerd; gebruik een fixture)`);
  e.code="ENOTFOUND";e.errno=-3008;e.syscall="getaddrinfo";e.hostname=host;
  return e;
}

const DNS_RESOLVE=["resolve","resolve4","resolve6","resolveAny","resolveCaa","resolveCname","resolveMx","resolveNaptr","resolveNs","resolvePtr","resolveSoa","resolveSrv","resolveTlsa","resolveTxt"];
function weigerResolveCallback(orig,kanaal){
  return function(host){
    if(isOpenMeteo(host)){
      leg(kanaal,host,host);
      const cb=[...arguments].reverse().find(a=>typeof a==="function");
      if(cb)process.nextTick(()=>cb(weigerFout(host)));
      return undefined;
    }
    return orig.apply(this,arguments);
  };
}
function weigerResolvePromise(orig,kanaal){
  return function(host){
    if(isOpenMeteo(host)){leg(kanaal,host,host);return Promise.reject(weigerFout(host));}
    return orig.apply(this,arguments);
  };
}

function installeerNode(){
  const dns=require("dns");
  if(dns[KENMERK])return;
  dns[KENMERK]=true;
  const lookup=dns.lookup;
  dns.lookup=function(host,opties,cb){
    if(isOpenMeteo(host)){
      leg("dns",host,host);
      const terug=typeof opties==="function"?opties:cb;
      process.nextTick(()=>terug(weigerFout(host)));
      return {};
    }
    return lookup.apply(this,arguments);
  };
  if(dns.promises&&dns.promises.lookup){
    const pl=dns.promises.lookup;
    dns.promises.lookup=function(host){
      if(isOpenMeteo(host)){leg("dns",host,host);return Promise.reject(weigerFout(host));}
      return pl.apply(this,arguments);
    };
  }
  /* dns.resolve* gebruikt c-ares (eigen UDP-sockets, niet via dns.lookup): apart weigeren, zowel de
     module-functies als de Resolver-klassen. */
  for(const naam of DNS_RESOLVE){
    if(typeof dns[naam]==="function")dns[naam]=weigerResolveCallback(dns[naam],"dns."+naam);
    if(dns.Resolver&&typeof dns.Resolver.prototype[naam]==="function")dns.Resolver.prototype[naam]=weigerResolveCallback(dns.Resolver.prototype[naam],"dns.Resolver."+naam);
    if(dns.promises&&typeof dns.promises[naam]==="function")dns.promises[naam]=weigerResolvePromise(dns.promises[naam],"dns.promises."+naam);
    if(dns.promises&&dns.promises.Resolver&&typeof dns.promises.Resolver.prototype[naam]==="function")dns.promises.Resolver.prototype[naam]=weigerResolvePromise(dns.promises.Resolver.prototype[naam],"dns.promises.Resolver."+naam);
  }
  for(const naam of ["http","https"]){
    const mod=require(naam);
    for(const fn of ["request","get"]){
      const orig=mod[fn];
      mod[fn]=function(a,b){
        const host=hostVan(a)||(b&&typeof b==="object"?hostVan(b):"");
        if(isOpenMeteo(host)){leg(naam+"."+fn,typeof a==="string"||a instanceof URL?String(a):host,host);throw weigerFout(host);}
        return orig.apply(this,arguments);
      };
    }
  }
  if(typeof globalThis.fetch==="function"){
    const f=globalThis.fetch;
    globalThis.fetch=function(invoer){
      const host=hostVan(invoer);
      if(isOpenMeteo(host)){
        const url=typeof invoer==="string"?invoer:invoer instanceof URL?invoer.href:(invoer&&invoer.url)||host;
        leg("fetch",url,host);
        const e=new TypeError("fetch failed");e.cause=weigerFout(host);
        return Promise.reject(e);
      }
      return f.apply(this,arguments);
    };
  }
}

/* Kindprocessen. Erft een kind NODE_OPTIONS niet (eigen env zonder de bewaker, of NODE_OPTIONS in dit
   proces gewist), dan krijgt het de bewaker alsnog; dat wordt vastgelegd als informatie. Uitzondering: de
   afsluitende controle naast dit bestand moet juist zonder bewaker draaien. Een shellopdracht die zelf
   NODE_OPTIONS leegmaakt (`NODE_OPTIONS= node x`) is hiermee niet af te vangen (restpunt R3). */
function heeftBewaker(no){return typeof no==="string"&&/geen-live-openmeteo\.cjs/.test(no);}
function isControle(args){return Array.isArray(args)&&args.some(a=>typeof a==="string"&&path.resolve(a)===CONTROLE);}
function metBewaker(opties,beschrijving){
  const basis=opties&&typeof opties==="object"&&opties.env&&typeof opties.env==="object"?opties.env:process.env;
  if(heeftBewaker(basis.NODE_OPTIONS))return opties;
  const env=Object.assign({},basis,{NODE_OPTIONS:(VERPLICHTE_REQUIRE+" "+(basis.NODE_OPTIONS||"")).trim()});
  for(const k of ["GEEN_LIVE_OPENMETEO_LOG","GEEN_LIVE_OPENMETEO_NONCE"])if(!env[k]&&process.env[k])env[k]=process.env[k];
  info("kind-aangevuld",beschrijving);
  return Object.assign({},opties||{},{env});
}
function installeerKindprocessen(){
  const cp=require("child_process");
  if(cp[KENMERK])return;
  cp[KENMERK]=true;
  const {promisify}=require("util");
  /* Vorm: (bestand, args?, opties?) of (opdracht, opties?) voor exec/execSync. aanpassen() geeft de nieuwe
     argumenten terug, of null als er niets te doen is. */
  const metArgs=["spawn","spawnSync","execFile","execFileSync","fork"];
  const aanpassen={};
  for(const fn of metArgs)aanpassen[fn]=(bestand,rest)=>{
    const args=Array.isArray(rest[0])?rest[0]:null;
    const idx=args?1:0;
    if(isControle([bestand].concat(args||[]))){info("kind-controle",String(bestand));return null;}
    const nieuw=rest.slice();
    if(typeof nieuw[idx]==="function")nieuw.splice(idx,0,metBewaker(undefined,fn+" "+String(bestand).slice(0,120)));
    else if(nieuw[idx]===undefined||nieuw[idx]===null||typeof nieuw[idx]==="object")nieuw[idx]=metBewaker(nieuw[idx]||undefined,fn+" "+String(bestand).slice(0,120));
    else return null;
    return [bestand,...nieuw];
  };
  for(const fn of ["exec","execSync"])aanpassen[fn]=(opdracht,rest)=>{
    const [opties,...verder]=rest;
    if(typeof opties==="function")return [opdracht,metBewaker(undefined,fn+" "+String(opdracht).slice(0,120)),opties,...verder];
    if(opties!==undefined&&(opties===null||typeof opties!=="object"))return null;
    return [opdracht,metBewaker(opties,fn+" "+String(opdracht).slice(0,120)),...verder];
  };
  for(const fn of Object.keys(aanpassen)){
    const orig=cp[fn];if(typeof orig!=="function")continue;
    const omhuld=function(eerste,...rest){
      const nieuw=aanpassen[fn](eerste,rest);
      return nieuw?orig.apply(this,nieuw):orig.apply(this,arguments);
    };
    /* exec en execFile hebben een eigen util.promisify-variant ({stdout, stderr}); die moet blijven bestaan,
       met dezelfde aanvulling, anders geeft promisify(execFile) alleen stdout terug. */
    const eigen=orig[promisify.custom];
    if(typeof eigen==="function")Object.defineProperty(omhuld,promisify.custom,{value:function(eerste,...rest){
      const nieuw=aanpassen[fn](eerste,rest);
      return nieuw?eigen.apply(this,nieuw):eigen.apply(this,arguments);
    }});
    cp[fn]=omhuld;
  }
}

/* Playwright: vangnet in iedere context, resolverregel in Chromium. */
const ROUTE=/^[a-z]+:\/\/([^/?#]+\.)?open-meteo\.(com|invalid)\.?(:\d+)?([/?#]|$)/i;
/* De bewaker registreert zijn routes met een eigen predicaat op de geparste URL: dezelfde herkenning als in Node
   (ook een afsluitende punt), en een functieobject dat een test niet kan nabootsen in unroute(). */
const IS_OM_URL=u=>{try{return isOpenMeteo(u&&u.hostname!==undefined?u.hostname:new URL(String(u)).hostname);}catch(e){return false;}};
/* Routes van een test gaan vóór het vangnet. Roept zo'n route route.continue(), route.fetch() of
   route.fallback() aan met als doel Open-Meteo (de oorspronkelijke URL, of een andere via de optie url), dan
   zou het verzoek alsnog het netwerk op gaan: in WebKit zonder resolverregel echt, en bij een url-override
   matcht het vangnet niet (Playwright matcht routes op de oorspronkelijke URL). Daarom krijgt iedere handler
   een route waarvan continue, fetch en fallback met een Open-Meteo-doel het verzoek afbreken en vastleggen;
   fulfill, abort en alle andere doelen werken ongewijzigd. */
const VEILIG=Symbol.for("wiw.geenLiveOpenMeteo.handler");
function veiligeHandler(handler){
  if(typeof handler!=="function")return handler;
  if(handler[VEILIG])return handler[VEILIG];
  const veilig=function(route,request){
    const url=request&&typeof request.url==="function"?request.url():(route&&route.request?route.request().url():"");
    const omhulsel=new Proxy(route,{get(doel,naam){
      if(naam==="continue"||naam==="fetch"||naam==="fallback"){
        const orig=doel[naam];
        return async function(opties){
          const doelUrl=opties&&typeof opties==="object"&&typeof opties.url==="string"&&opties.url?opties.url:url;
          /* fallback() gaat naar de volgende handlers (fixtures, en als laatste het vangnet, dat op de
             oorspronkelijke URL matcht). Alleen een override van een ander verzoek naar Open-Meteo ontsnapt daaraan. */
          const ontsnapt=naam==="fallback"?isOpenMeteo(urlHost(doelUrl))&&!isOpenMeteo(urlHost(url)):isOpenMeteo(urlHost(doelUrl));
          if(!ontsnapt)return orig.apply(doel,arguments);
          leg("browser-"+naam,doelUrl);
          try{await doel.abort("blockedbyclient");}catch(e){}
          if(naam==="fetch")throw weigerFout(urlHost(doelUrl));
        };
      }
      const w=doel[naam];return typeof w==="function"?w.bind(doel):w;
    }});
    return handler.call(this,omhulsel,...Array.prototype.slice.call(arguments,1));
  };
  Object.defineProperty(handler,VEILIG,{value:veilig});
  return veilig;
}
/* WebSockets (R6). Playwright vervangt via routeWebSocket de WebSocket-klasse in iedere pagina en frame van de
   context (een initscript, in alle engines gelijk). Een WebSocket naar Open-Meteo wordt daardoor gesloten vóór
   er een verbinding is, ook in WebKit (zonder resolverregel). Een WebSocket-route van een test gaat vóór die van
   de bewaker; roept zo'n route voor Open-Meteo connectToServer() aan, dan sluit de bewaker hem en weigert.
   Niet gedekt: WebSockets uit een worker (geen initscript daar; restrisico R6). In Chromium houdt de resolverregel
   ze tegen; het websocket-event hieronder legt ze vast waar de browser dat event geeft. Voor WebKit is preventie
   noch registratie aangetoond. */
const WS_REDEN="live Open-Meteo is in CI geblokkeerd";
const VEILIG_WS=Symbol.for("wiw.geenLiveOpenMeteo.wsHandler");
function veiligeWsHandler(handler){
  if(typeof handler!=="function")return handler;
  if(handler[VEILIG_WS])return handler[VEILIG_WS];
  const veilig=function(ws){
    let url="";try{url=ws.url();}catch(e){}
    if(!isOpenMeteo(urlHost(url)))return handler.apply(this,arguments);
    const omhulsel=new Proxy(ws,{get(doel,naam){
      if(naam==="connectToServer")return ()=>{
        leg("browser-websocket-verbinden",url);
        try{doel.close({code:1008,reason:WS_REDEN});}catch(e){}
        throw weigerFout(urlHost(url));
      };
      const w=doel[naam];return typeof w==="function"?w.bind(doel):w;
    }});
    return handler.call(this,omhulsel,...Array.prototype.slice.call(arguments,1));
  };
  Object.defineProperty(handler,VEILIG_WS,{value:veilig});
  return veilig;
}
function beveiligRouteMethoden(doel){
  if(!doel||doel[VEILIG])return doel;
  Object.defineProperty(doel,VEILIG,{value:true});
  for(const m of ["route","unroute"]){
    const orig=doel[m];if(typeof orig!=="function")continue;
    doel[m]=function(...a){if(typeof a[1]==="function")a[1]=veiligeHandler(a[1]);return orig.apply(this,a);};
  }
  const origWs=doel.routeWebSocket;
  if(typeof origWs==="function")doel.routeWebSocket=function(...a){if(typeof a[1]==="function")a[1]=veiligeWsHandler(a[1]);return origWs.apply(this,a);};
  /* unrouteAll() van een context verwijdert alle HTTP-routes, ook het vangnet: daarna wordt het vangnet direct
     opnieuw geregistreerd. (WebSocket-routes vallen er niet onder; page.unrouteAll() raakt het contextvangnet niet.) */
  const origAll=doel.unrouteAll;
  if(typeof origAll==="function"&&typeof doel.pages==="function")doel.unrouteAll=async function(...a){
    const uit=await origAll.apply(this,a);
    await registreerVangnet(this);
    return uit;
  };
  return doel;
}
function bewaakPagina(p){
  beveiligRouteMethoden(p);
  try{p.on("websocket",ws=>{try{if(isOpenMeteo(urlHost(ws.url())))leg("browser-websocket-netwerk",ws.url());}catch(e){}});}catch(e){}
  return p;
}
const VANGNET=route=>{leg("browser",route.request().url());return route.abort("blockedbyclient");};
async function registreerVangnet(context){
  try{await context.route(IS_OM_URL,VANGNET);}catch(e){}
}
async function beveiligContext(context){
  if(!context||context[KENMERK])return context;
  context[KENMERK]=true;
  beveiligRouteMethoden(context);
  try{for(const p of context.pages())bewaakPagina(p);}catch(e){}
  try{context.on("page",p=>bewaakPagina(p));}catch(e){}
  try{
    if(typeof context.routeWebSocket==="function")await context.routeWebSocket(IS_OM_URL,ws=>{
      let url="";try{url=ws.url();}catch(e){}
      leg("browser-websocket",url);
      try{ws.close({code:1008,reason:WS_REDEN});}catch(e){}
    });
  }catch(e){}
  try{
    await registreerVangnet(context);
    /* Wat toch het netwerk op ging (een andere browser of een gemiste route): een netwerkfout (DNS door de
       resolverregel, of tunnel/proxy/verbinding/TLS) of een antwoord van een echte server. Afbreken door een
       test (ERR_FAILED, ERR_TIMED_OUT) en fixtures (geen serveradres) tellen niet. */
    const host=req=>urlHost(req.url());
    context.on("requestfailed",req=>{
      const fout=(req.failure()&&req.failure().errorText)||"";
      if(isOpenMeteo(host(req))&&/NAME_NOT_RESOLVED|TUNNEL|PROXY|CONNECTION_(REFUSED|RESET|CLOSED|FAILED|TIMED_OUT)|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|SSL|CERT/.test(fout))leg("browser-netwerk",req.url()+" ("+fout+")",host(req));
    });
    context.on("requestfinished",async req=>{
      if(!isOpenMeteo(host(req)))return;
      try{const r=await req.response();if(r&&await r.serverAddr())leg("browser-live-antwoord",req.url());}catch(e){}
    });
  }catch(e){}
  return context;
}
/* Service workers in WebKit (OA1). Playwright-routes zien in WebKit (1.62.1) geen verzoek dat een service worker
   zelf doet, en ook geen verzoek van een pagina die door een service worker wordt gecontroleerd, zelfs niet als
   die service worker het verzoek ongemoeid laat (CI-meting op de proefbranch, december 2026). Het vangnet en
   fixtures werken daar dus niet. Daarom:
   B. Een WebKit-context zonder serviceWorkers-optie krijgt serviceWorkers:"block". register() lost dan op zonder
      registratie; de site vangt dat af. Gemeten: routes en vangnet werken weer.
   C. Een WebKit-context met uitdrukkelijk serviceWorkers:"allow" krijgt een contextproxy van de bewaker (een
      contextproxy gaat in WebKit vóór een launch-proxy; gemeten). Loopback gaat er buitenom (bypass) of wordt
      doorgestuurd; ieder ander doel wordt geweigerd zonder verbinding naar buiten. Een verbinding of aanvraag naar
      Open-Meteo via deze proxy is een geblokkeerde poging. Een eigen contextproxy van de aanroeper naast "allow"
      wordt geweigerd (fail-closed): dan zou het verkeer buiten de bewaker om kunnen gaan.
   Chromium verandert niet: routes zien daar ook service-workerverkeer (gemeten) en de resolverregel geldt. */
const LOOPBACK=/^(127\.\d+\.\d+\.\d+|::1|localhost)$/i;
const PROXY_BYPASS="127.0.0.1,localhost";
let proxyBelofte=null;
function bewakerProxy(){
  if(proxyBelofte)return proxyBelofte;
  const http=require("http"),net=require("net");
  const server=http.createServer((q,a)=>{
    let doel;try{doel=new URL(q.url);}catch(e){a.writeHead(400);return a.end();}
    const host=hostSchoon(doel.hostname);
    if(LOOPBACK.test(host)){
      const door=http.request({host,port:doel.port||80,path:doel.pathname+doel.search,method:q.method,headers:q.headers},r=>{a.writeHead(r.statusCode,r.headers);r.pipe(a);});
      door.on("error",()=>{try{a.writeHead(502);a.end();}catch(e){}});
      return q.pipe(door);
    }
    if(isOpenMeteo(host))leg("browser-proxy",q.method+" "+q.url,host);
    else info("browser-proxy-geweigerd",q.method+" "+doel.origin);
    a.writeHead(403,{"content-type":"text/plain"});a.end("geweigerd door de bewaker (geen live Open-Meteo in CI)");
  });
  server.on("connect",(q,sock,kop)=>{
    const m=/^(\[[^\]]*\]|[^:]*)(?::(\d+))?$/.exec(String(q.url))||[];
    const host=hostSchoon(m[1]||""),poort=Number(m[2])||443;
    sock.on("error",()=>{});
    if(LOOPBACK.test(host)){
      const door=net.connect(poort,host,()=>{sock.write("HTTP/1.1 200 Connection Established\r\n\r\n");if(kop&&kop.length)door.write(kop);door.pipe(sock);sock.pipe(door);});
      door.on("error",()=>sock.destroy());sock.on("close",()=>door.destroy());
      return;
    }
    if(isOpenMeteo(host))leg("browser-proxy",`CONNECT ${host}:${poort}`,host);
    else info("browser-proxy-geweigerd",`CONNECT ${host}:${poort}`);
    sock.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  server.on("connection",s=>{try{s.unref();}catch(e){}});
  proxyBelofte=new Promise((klaar,fout)=>{
    server.once("error",e=>{proxyBelofte=null;fout(e);});
    server.listen(0,"127.0.0.1",()=>{server.unref();klaar("http://127.0.0.1:"+server.address().port);});
  });
  return proxyBelofte;
}
async function metWerkerbeleid(opties,type){
  if(type!=="webkit")return opties;
  const o=Object.assign({},opties);
  if(o.serviceWorkers===undefined){o.serviceWorkers="block";return o;}
  if(o.serviceWorkers!=="allow")return o;
  if(o.proxy)throw new Error("[geen-live-openmeteo] WebKit met serviceWorkers:\"allow\" en een eigen proxy wordt geweigerd: service-workerverkeer zou dan buiten de bewaker om gaan (OA1).");
  o.proxy={server:await bewakerProxy(),bypass:PROXY_BYPASS};
  return o;
}
function engineVan(browser){try{return browser.browserType().name();}catch(e){return "";}}
function beveiligBrowser(browser){
  if(!browser||browser[KENMERK])return browser;
  browser[KENMERK]=true;
  const nc=browser.newContext.bind(browser),np=browser.newPage.bind(browser);
  /* browser.newPage() roept intern this.newContext() aan en gaat dus ook door deze omhulling. */
  browser.newContext=async function(opties,...rest){return beveiligContext(await nc(await metWerkerbeleid(opties,engineVan(browser)),...rest));};
  browser.newPage=async function(...a){const p=await np(...a);await beveiligContext(p.context());bewaakPagina(p);return p;};
  return browser;
}
/* Voegt de resolverregels samen met een bestaande --host-resolver-rules (Chromium gebruikt bij een dubbele
   switch alleen de laatste; zo blijven de regels van de aanroeper én die van de bewaker gelden). */
function metResolver(opties,type){
  if(type!=="chromium")return opties;
  const o=Object.assign({},opties);
  const args=[...(o.args||[])];
  const i=args.findIndex(a=>typeof a==="string"&&a.startsWith("--host-resolver-rules="));
  if(i>=0)args[i]="--host-resolver-rules="+RESOLVER_REGELS+", "+args[i].slice("--host-resolver-rules=".length);
  else args.push(RESOLVER);
  o.args=args;
  return o;
}
function installeerPlaywright(pw){
  if(!pw||!pw.chromium)return;
  const proto=Object.getPrototypeOf(pw.chromium);
  if(!proto||proto[KENMERK])return;
  proto[KENMERK]=true;
  const launch=proto.launch,persistent=proto.launchPersistentContext;
  proto.launch=async function(opties){return beveiligBrowser(await launch.call(this,metResolver(opties,this.name())));};
  if(persistent)proto.launchPersistentContext=async function(map,opties){return beveiligContext(await persistent.call(this,map,await metWerkerbeleid(metResolver(opties,this.name()),this.name())));};
}

function installeer(){
  installeerNode();
  installeerKindprocessen();
  /* Activeringsbewijs: één regel per proces. Zonder deze regel faalt de afsluitende controle. */
  schrijf(Object.assign({tijd:new Date().toISOString(),kanaal:"actief"},context()));
  const Module=require("module");
  if(Module[KENMERK])return;
  Module[KENMERK]=true;
  const load=Module._load;
  Module._load=function(verzoek){
    const uit=load.apply(this,arguments);
    /* Op pakketnaam (require) en op de vorm van de export: een ESM-import (import {chromium} from "playwright")
       laadt playwright-core/index.js via een absoluut pad, niet via de pakketnaam. */
    if(verzoek==="playwright"||verzoek==="playwright-core"||verzoek==="@playwright/test"||
      (uit&&typeof uit==="object"&&uit.chromium&&uit.webkit&&typeof uit.chromium.launch==="function"))installeerPlaywright(uit);
    return uit;
  };
  process.on("exit",code=>{
    if(schrijfFout&&code===0)process.exitCode=1;
    if(STRENG&&aantal>0&&code===0)process.exitCode=1;
  });
}

installeer();

module.exports={isOpenMeteo,isCanarie,RESOLVER,RESOLVER_REGELS,LOG,KENMERK,VERSIE,CANARIE_HOST,ROUTE,IS_OM_URL,metResolver,metWerkerbeleid};

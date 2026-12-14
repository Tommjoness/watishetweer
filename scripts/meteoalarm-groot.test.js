"use strict";

/* Grote MeteoAlarm-landfeed (Spanje, 4 oktober: 3,5 MB, ruim 7 s):
   - de bezoeker wacht hooguit 4 s en krijgt dan het Atom-antwoord;
   - in de Cloudflare-runtime (waitUntil) loopt de download door en komt een
     compacte kopie in de cache, zodat de volgende bezoeker plaats-specifiek is;
   - een kopie van 5–15 minuten oud wordt gebruikt terwijl op de achtergrond een
     nieuwe wordt opgehaald; ouder dan 15 minuten telt niet;
   - zonder waitUntil (Node) blijft het oude gedrag: afbreken, niets bewaren;
   - de compacte feed geeft exact dezelfde uitkomst als de volledige. */

const assert=require("assert");
const path=require("path");
const {mock}=require("node:test");
const PAD=path.join(__dirname,"..","lib","waarschuwingen.cjs");
const COMPAT="https://feeds.meteoalarm.org/api/v1/warnings/feeds-spain";
const ATOM="https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-spain";
const MADRID={lat:40.4168,lon:-3.7038};

class MemoryCache{
  constructor(){this.map=new Map();this.puts=0;}
  async match(request){const r=this.map.get(request.url);return r?r.clone():undefined;}
  async put(request,response){this.puts+=1;this.map.set(request.url,response.clone());}
}

const uur=ms=>new Date(Date.now()+ms).toISOString();
const param=(niveau,soort)=>[{valueName:"awareness_level",value:niveau},{valueName:"awareness_type",value:soort},{valueName:"iets_anders",value:"x"}];
const info=(taal,extra)=>Object.assign({language:taal,event:"Aviso",headline:"Aviso amarillo",severity:"Moderate",
  onset:uur(-3600000),expires:uur(6*3600000),parameter:param("2; yellow; Moderate","10; Rain"),
  description:"Lluvia "+taal,instruction:"Precaución",web:"https://www.aemet.es",contact:"AEMET",category:["Met"],
  area:[{areaDesc:"Metropolitana y Henares",geocode:[{valueName:"EMMA_ID",value:"ES219"},{valueName:"NUTS3",value:"ES300"}]}]},extra||{});
const feed={warnings:[
  {alert:{identifier:"madrid",info:[info("es-ES"),info("en-GB",{description:"Rain in Madrid"})]}},
  /* verlopen: valt weg */
  {alert:{info:[info("es-ES",{expires:uur(-60000)}),info("en-GB",{expires:uur(-60000)})]}},
  /* groen: valt weg */
  {alert:{info:[info("es-ES",{parameter:param("1; green; Minor","10; Rain")}),info("en-GB",{parameter:param("1; green; Minor","10; Rain")})]}},
  /* polygoon elders, Nederlands blok, lange tekst en een tekst van alleen spaties */
  {alert:{info:[info("fr-FR"),info("nl-NL",{description:"Lange tekst. ".repeat(400),area:[{areaDesc:"Elders",polygon:"38,1 39,1 39,2 38,2 38,1"}]}),
    info("en-GB",{description:"   ",area:{areaDesc:"Elders",circle:"38.5,1.5 20"}})]}}
]};
const feedTekst=JSON.stringify(feed);
const legeAtom='<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>';

function laad(){delete require.cache[PAD];return require(PAD);}
function vraag(handler,extra){
  let body=null;
  const res={setHeader(){},status(){return res;},json(v){body=v;return res;}};
  return handler(Object.assign({query:{lat:String(MADRID.lat),lon:String(MADRID.lon),land:"ES"}},extra||{}),res).then(()=>body);
}
/* Nep-fetch: de compatibiliteitsfeed levert zijn body pas na `bodyMs` en
   respecteert het AbortSignal, net als de echte runtime. */
function nepFetch(log,{bodyMs=0}={}){
  return async(url,opts)=>{
    const u=String(url);log.push(u);
    const signal=opts&&opts.signal;
    if(u===COMPAT)return{ok:true,headers:{get:n=>/content-length/i.test(n)?"3481266":null},
      text:()=>new Promise((klaar,fout)=>{
        const t=setTimeout(()=>klaar(feedTekst),bodyMs);
        if(signal)signal.addEventListener("abort",()=>{clearTimeout(t);fout(new Error("afgebroken"));});
      })};
    if(u===ATOM)return{ok:true,headers:{get:()=>"100"},text:async()=>legeAtom};
    throw new Error("onverwachte url "+u);
  };
}
async function metOmgeving(fetchImpl,cache,fn){
  const oudFetch=globalThis.fetch,oudCaches=globalThis.caches;
  globalThis.fetch=fetchImpl;
  if(cache)globalThis.caches={default:cache};else delete globalThis.caches;
  try{return await fn();}
  finally{globalThis.fetch=oudFetch;if(oudCaches===undefined)delete globalThis.caches;else globalThis.caches=oudCaches;}
}
const compatInCache=cache=>[...cache.map.keys()].filter(k=>k.startsWith(COMPAT+"?__wiw_feed_cache=v3"));

const beurt=()=>new Promise(klaar=>setImmediate(klaar));
const uitgesteld=()=>{
  let voltooi, weiger;
  const belofte=new Promise((ok,fout)=>{voltooi=ok;weiger=fout;});
  return {belofte,voltooi,weiger};
};

async function toetsPrimaireOpslag() {
  const haalPrimair=async url=>{
    assert.equal(url,COMPAT,"snelle primaire feed start geen Atom");
    return new Response(feedTekst);
  };
  const records=[], origineelLog=console.log;
  console.log=(record,...args)=>{
    if(record?.event==="wiw_waarschuwing_achtergrond") records.push(record);
    else origineelLog(record,...args);
  };
  const soortEnUitkomst=id=>records.filter(r=>r.request_id===id).map(r=>[r.soort,r.uitkomst]);
  mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  try {
    for(const mislukt of [false,true]) {
      const opslag=uitgesteld(), cache=new MemoryCache(), handler=laad();
      const taken=[], requestId="put-"+mislukt;
      let putGestart=false;
      cache.put=async(request,response)=>{
        putGestart=true;
        await opslag.belofte;
        return MemoryCache.prototype.put.call(cache,request,response);
      };
      await metOmgeving(haalPrimair,cache,async()=>{
        let antwoord;
        const bezoek=vraag(handler,{waitUntil:p=>taken.push(p),requestId})
          .then(body=>{antwoord=body;});
        await beurt();
        assert.equal(putGestart,true);
        assert.equal(antwoord?.plaatsSpecifiek,true,"geldig primair antwoord is klaar terwijl cache.put nog wacht");
        assert.equal(antwoord.lijst[0].gebied,"Metropolitana y Henares");
        assert.equal(taken.length,1,"de echte opslag zit in één waitUntil-taak");
        assert.equal(compatInCache(cache).length,0);
        assert.deepEqual(soortEnUitkomst(requestId),[],"geen succesvol opslagrecord zolang put nog wacht");
        if(mislukt) opslag.weiger(new Error("niet loggen: ruwe cachefout"));
        else opslag.voltooi();
        await Promise.all([bezoek,...taken]);
        assert.equal(compatInCache(cache).length,mislukt?0:1);
        assert.deepEqual(soortEnUitkomst(requestId),[["compat_cache_opslag",mislukt?"opslag_fout":"opgeslagen"]]);
        console.log("P35-B PASS primaire response vóór "+(mislukt?"afgewezen":"vertraagde")+" cache-put");
      });
    }

    {
      const opslag=uitgesteld(), cache=new MemoryCache(), handler=laad();
      const taken=[], requestId="put-deadline";
      let puts=0;
      cache.put=(request,response)=>++puts===1?opslag.belofte:MemoryCache.prototype.put.call(cache,request,response);
      await metOmgeving(haalPrimair,cache,async()=>{
        const extra={waitUntil:p=>taken.push(p),requestId};
        assert.equal((await vraag(handler,extra)).plaatsSpecifiek,true);
        let klaar=false;
        const wacht=taken[0].then(()=>{klaar=true;});
        mock.timers.tick(24999);
        await beurt();
        assert.equal(klaar,false);
        mock.timers.tick(1);
        await beurt();
        assert.equal(klaar,true,"waitUntil eindigt binnen het bestaande achtergrondbudget");
        await wacht;
        assert.equal((await vraag(handler,extra)).plaatsSpecifiek,true);
        await Promise.all(taken);
        assert.equal(puts,1,"geen overlappende put zolang de getimede native put loopt");
        opslag.weiger(new Error("native late fout"));
        await beurt();
        assert.equal((await vraag(handler,extra)).plaatsSpecifiek,true);
        await Promise.all(taken);
        assert.equal(puts,2,"nieuwe put pas na echte afwikkeling");
        assert.deepEqual(soortEnUitkomst(requestId),[
          ["compat_cache_opslag","opslag_timeout"],["compat_cache_opslag","opslag_bezig"],
          ["compat_cache_opslag","opgeslagen"]
        ]);
        console.log("P35-B PASS opslagdeadline, uitsluiting tijdens late put en herstel na late afwijzing");
      });
    }

    {
      const oudeBody=uitgesteld(), cache=new MemoryCache(), handler=laad();
      const taken=[], requestId="put-volgorde";
      let downloads=0;
      const fetch=async url=>{
        assert.equal(url,COMPAT);
        return ++downloads===1?{ok:true,headers:new Headers(),text:()=>oudeBody.belofte}:new Response('{"warnings":[]}');
      };
      await metOmgeving(fetch,cache,async()=>{
        const extra={waitUntil:p=>taken.push(p),requestId};
        const eerste=vraag(handler,extra);
        await beurt();
        assert.equal(downloads,1);
        const tweede=await vraag(handler,extra);
        assert.equal(tweede.lijst.length,0);
        await Promise.all(taken);
        oudeBody.voltooi(feedTekst);
        assert.equal((await eerste).lijst.length,1,"ook de oudere bezoeker krijgt zijn geldige primaire feed");
        await Promise.all(taken);
        assert.equal(cache.puts,1,"late oudere download overschrijft nieuwere cachekopie niet");
        assert.equal((await vraag(handler,extra)).lijst.length,0);
        assert.deepEqual(soortEnUitkomst(requestId),[
          ["compat_cache_opslag","opgeslagen"],["compat_cache_opslag","opslag_ouder"]
        ]);
        console.log("P35-B PASS uit-volgorde voltooide downloads");
      });
    }

    {
      const compatBody=uitgesteld(), opslag=uitgesteld(), cache=new MemoryCache(), handler=laad();
      const taken=[], urls=[];
      cache.put=(request)=>request.url.startsWith(COMPAT)?opslag.belofte:Promise.resolve();
      const fetch=async url=>{
        urls.push(url);
        return url===COMPAT?{ok:true,headers:new Headers(),text:()=>compatBody.belofte}:new Response(legeAtom);
      };
      await metOmgeving(fetch,cache,async()=>{
        let antwoord;
        const bezoek=vraag(handler,{waitUntil:p=>taken.push(p)}).then(body=>{antwoord=body;});
        await beurt();
        mock.timers.tick(1500);
        await beurt();
        assert.deepEqual(urls,[COMPAT,ATOM]);
        assert.equal(antwoord,undefined,"snelle Atom wint niet zolang de primaire deadline open is");
        mock.timers.tick(2400);
        compatBody.voltooi(feedTekst);
        await beurt();
        assert.equal(antwoord?.plaatsSpecifiek,true,"geldige compat op 3,9 s wint ondanks lopende cache-put");
        mock.timers.tick(200);
        assert.deepEqual(urls,[COMPAT,ATOM]);
        opslag.voltooi();
        await Promise.all([bezoek,...taken]);
        console.log("P35-B PASS bestaande hedge en compatvoorrang vlak vóór deadline");
      });
    }

    {
      const opslag=uitgesteld(), cache=new MemoryCache(), handler=laad();
      cache.put=()=>opslag.belofte;
      await metOmgeving(haalPrimair,cache,async()=>{
        let klaar=false;
        const bezoek=vraag(handler).then(body=>{klaar=true;return body;});
        await beurt();
        assert.equal(klaar,false,"zonder waitUntil blijft opslag in de voorgrond");
        opslag.voltooi();
        assert.equal((await bezoek).plaatsSpecifiek,true);
        console.log("P35-B PASS opslag buiten waitUntil blijft synchroon voor de aanvraag");
      });
    }
  } finally {
    mock.timers.reset();
    console.log=origineelLog;
  }
}

(async()=>{
  await toetsPrimaireOpslag();

  /* 1. Compacte feed: kleiner, zelfde uitkomst voor ieder punt en beide talen. */
  {
    const {compacteFeed,uitCap}=laad()._intern;
    const compact=compacteFeed(JSON.parse(feedTekst));
    assert.equal(compact.warnings.length,2,"verlopen en groene berichten vallen weg");
    const zonderTekst=o=>JSON.stringify(o,(k,v)=>k==="description"||k==="instruction"?undefined:v);
    assert.ok(zonderTekst(compact).length<zonderTekst(feed).length/2,"metadata blijven compact, zonder officiële tekst weg te laten");
    assert.ok(JSON.stringify(compact).length<feedTekst.length,"compacte feed blijft kleiner dan het origineel");
    const madrid=compact.warnings[0].alert.info;
    assert.deepEqual(madrid.map(i=>i.language),["en-GB"],"alleen de taalblokken die kiesInfo kiest (Spaans valt weg)");
    assert.equal(madrid[0].web,undefined,"ongebruikte velden vallen weg");
    assert.deepEqual(madrid[0].area[0].geocode,[{valueName:"EMMA_ID",value:"ES219"}],"alleen de EMMA_ID-code blijft");
    assert.deepEqual(madrid[0].parameter.map(p=>p.valueName),["awareness_level","awareness_type"]);
    assert.deepEqual(compact.warnings[1].alert.info.map(i=>i.language),["nl-NL","en-GB"],"het Franse blok kiest kiesInfo nooit");
    /* Beschrijving en apart veiligheidsadvies >1.200 tekens: geen verlies in de cache. */
    const langeBeschrijving="Gevaarlijke weersomstandigheden. "+"Blijf alert op waarschuwingen vanuit de weerdienst. ".repeat(80);
    const apartAdvies="Zoek beschutting, vermijd reizen en volg instructies van hulpdiensten.";
    const langeFeed={warnings:[{alert:{info:[info("nl-NL",{description:langeBeschrijving,instruction:apartAdvies})]}}]};
    const langeCompact=compacteFeed(langeFeed);
    assert.equal(langeCompact.warnings[0].alert.info[0].description,langeBeschrijving);
    assert.equal(langeCompact.warnings[0].alert.info[0].instruction,apartAdvies);
    for(const bron of [langeFeed,langeCompact]){
      const w=uitCap(bron,MADRID.lat,MADRID.lon,Date.now(),"nl")[0];
      assert.equal(w.tekst,langeBeschrijving.trim()+"\n"+apartAdvies,"volledige waarschuwing inclusief aparte instructie");
      assert.equal(w.tekstIngekort,false,"geen eigen tekstafbreking");
    }
    for(const [lat,lon] of [[MADRID.lat,MADRID.lon],[38.5,1.5],[38.6,1.6],[41.98,2.82],[37,-6]])
      for(const taal of ["nl","en"])
        assert.deepEqual(uitCap(compact,lat,lon,Date.now(),taal),uitCap(JSON.parse(feedTekst),lat,lon,Date.now(),taal),
          "compacte feed geeft dezelfde uitkomst ("+lat+","+lon+","+taal+")");
  }

  /* 2. Cloudflare-runtime: te trage download → Atom nu, compacte feed daarna. */
  {
    const handler=laad(),cache=new MemoryCache(),log=[],achtergrond=[];
    const waitUntil=p=>{achtergrond.push(p);};
    await metOmgeving(nepFetch(log,{bodyMs:4600}),cache,async()=>{
      const start=Date.now();
      const eerste=await vraag(handler,{waitUntil});
      const duur=Date.now()-start;
      assert.ok(duur<5000,"bezoeker wacht niet op de volledige download ("+duur+" ms)");
      assert.equal(eerste.dekking,true);
      assert.equal(eerste.plaatsSpecifiek,false,"eerste bezoeker krijgt het Atom-antwoord");
      assert.ok(log.includes(ATOM));
      assert.equal(achtergrond.length,1,"de lopende download gaat naar waitUntil");
      await Promise.all(achtergrond);
      assert.equal(compatInCache(cache).length,1,"na de achtergronddownload staat de compacte feed in de cache");
      const tweede=await vraag(handler,{waitUntil});
      assert.equal(tweede.plaatsSpecifiek,true,"volgende bezoeker krijgt plaats-specifieke waarschuwingen");
      assert.equal(tweede.lijst.length,1);
      assert.equal(tweede.lijst[0].gebied,"Metropolitana y Henares");
      assert.equal(log.filter(u=>u===COMPAT).length,1,"tweede bezoeker downloadt niets opnieuw");
    });
  }

  /* 3. Zonder waitUntil (Node): afbreken na 4 s, niets bewaren — oud gedrag. */
  {
    const handler=laad(),cache=new MemoryCache(),log=[];
    await metOmgeving(nepFetch(log,{bodyMs:6000}),cache,async()=>{
      const uit=await vraag(handler);
      assert.equal(uit.plaatsSpecifiek,false);
      assert.equal(compatInCache(cache).length,0,"zonder waitUntil komt een afgebroken download niet in de cache");
    });
  }

  /* 4. Kopie van 10 minuten: gebruiken en op de achtergrond verversen. */
  {
    const handler=laad(),cache=new MemoryCache(),log=[],achtergrond=[];
    const {compacteFeed}=handler._intern;
    const zet=(leeftijdS)=>{
      const sleutel=COMPAT+"?__wiw_feed_cache=v3";
      cache.map.set(sleutel,new Response(JSON.stringify(compacteFeed(JSON.parse(feedTekst))),{headers:{
        "Content-Type":"application/json","X-WIW-Feed-Opgeslagen":String(Date.now()-leeftijdS*1000)}}));
    };
    await metOmgeving(nepFetch(log,{bodyMs:800}),cache,async()=>{
      zet(600);
      const start=Date.now();
      const uit=await vraag(handler,{waitUntil:p=>{achtergrond.push(p);}});
      assert.equal(uit.plaatsSpecifiek,true,"kopie van 10 minuten wordt gebruikt");
      assert.ok(Date.now()-start<500,"de bezoeker wacht niet op de verversing");
      assert.equal(achtergrond.length,1,"wel één verversing op de achtergrond");
      await Promise.all(achtergrond);
      assert.equal(log.filter(u=>u===COMPAT).length,1);
      const opgeslagen=Number((await cache.match(new Request(COMPAT+"?__wiw_feed_cache=v3"))).headers.get("x-wiw-feed-opgeslagen"));
      assert.ok(Date.now()-opgeslagen<5000,"verversing bewaart een nieuwe kopie");

      /* zonder waitUntil telt een kopie van 10 minuten niet: gewone download */
      log.length=0;zet(600);
      const node=await vraag(handler);
      assert.equal(node.plaatsSpecifiek,true);
      assert.equal(log.filter(u=>u===COMPAT).length,1,"zonder waitUntil wordt een oude kopie niet gebruikt");

      /* ouder dan 15 minuten telt nooit */
      log.length=0;achtergrond.length=0;zet(1000);
      await vraag(handler,{waitUntil:p=>{achtergrond.push(p);}});
      assert.equal(log.filter(u=>u===COMPAT).length,1,"kopie van ruim 16 minuten wordt niet gebruikt");
      assert.equal(achtergrond.length,1,"snelle download heeft alleen een opslagtaak op de achtergrond");
      await Promise.all(achtergrond);

      /* een kopie zonder opslagmoment telt nooit */
      log.length=0;
      cache.map.set(COMPAT+"?__wiw_feed_cache=v3",new Response(feedTekst,{headers:{"Content-Type":"application/json"}}));
      await vraag(handler,{waitUntil:()=>{}});
      assert.equal(log.filter(u=>u===COMPAT).length,1,"kopie zonder opslagmoment wordt niet gebruikt");
    });
  }

  /* 5. Twee bezoekers in het venster van 5–15 minuten: één verversing per isolate. */
  {
    const handler=laad(),cache=new MemoryCache(),log=[],achtergrond=[];
    const {compacteFeed}=handler._intern;
    cache.map.set(COMPAT+"?__wiw_feed_cache=v3",new Response(JSON.stringify(compacteFeed(JSON.parse(feedTekst))),{headers:{
      "Content-Type":"application/json","X-WIW-Feed-Opgeslagen":String(Date.now()-600000)}}));
    await metOmgeving(nepFetch(log,{bodyMs:300}),cache,async()=>{
      const waitUntil=p=>{achtergrond.push(p);};
      const [a,b]=await Promise.all([vraag(handler,{waitUntil}),vraag(handler,{waitUntil})]);
      assert.equal(a.plaatsSpecifiek,true);assert.equal(b.plaatsSpecifiek,true);
      assert.equal(achtergrond.length,1,"twee bezoekers, één achtergrondverversing");
      await Promise.all(achtergrond);
      assert.equal(log.filter(u=>u===COMPAT).length,1);
    });
  }

  /* 6. De route geeft waitUntil van Cloudflare door aan de handler. */
  {
    /* Via een kopie van 10 minuten: die geeft direct antwoord en ververst via waitUntil. */
    const log=[],achtergrond=[],cache=new MemoryCache();
    await metOmgeving(nepFetch(log,{bodyMs:10}),cache,async()=>{
      delete require.cache[PAD];
      cache.map.set(COMPAT+"?__wiw_feed_cache=v3",new Response(feedTekst,{headers:{
        "Content-Type":"application/json","X-WIW-Feed-Opgeslagen":String(Date.now()-600000)}}));
      const worker=(await import(path.join(__dirname,"..","api","waarschuwingen.mjs"))).default;
      const r=await worker.fetch(new Request("https://watishetweer.nl/api/waarschuwingen?lat=40.4168&lon=-3.7038&land=ES"),{},{waitUntil:p=>{achtergrond.push(p);}});
      assert.equal(r.status,200);
      assert.equal(achtergrond.length,1,"api/waarschuwingen.mjs geeft ctx.waitUntil door");
      await Promise.all(achtergrond);
    });
    const fn=require("fs").readFileSync(path.join(__dirname,"..","functions","api","waarschuwingen.js"),"utf8");
    assert.ok(fn.includes("worker.fetch(context.request, context.env, context, query, requestId)"),"Pages Function geeft de context (met waitUntil) door");
  }

  console.log("MeteoAlarm grote landfeed: bezoeker wacht hooguit 4 s, download loopt door via waitUntil, compacte feed (zelfde uitkomst) in de cache, verversen op de achtergrond, Node-gedrag ongewijzigd.");
})().catch(e=>{console.error(e&&e.stack||e);process.exit(1);});

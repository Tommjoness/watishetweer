"use strict";

const assert=require("assert");
const handler=require("../lib/waarschuwingen.cjs");

const COMPAT="https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands";

class MemoryCache{
  constructor(){this.map=new Map();this.puts=0;}
  async match(request){const r=this.map.get(request.url);return r?r.clone():undefined;}
  async put(request,response){this.puts+=1;this.map.set(request.url,response.clone());}
}

/* Eén CAP-waarschuwing met een polygoon rond Noord-Holland (lat,lon-paren). */
const feed={warnings:[{info:[{
  event:"Zware windstoten",severity:"Moderate",description:"Windstoten tot 90 km/u.",
  /* Relatief aan nu: verlopen berichten tellen (terecht) niet als waarschuwing. */
  onset:new Date(Date.now()-3600000).toISOString(),expires:new Date(Date.now()+6*3600000).toISOString(),
  area:[{areaDesc:"Noord-Holland",polygon:"52.0,4.4 53.0,4.4 53.0,5.3 52.0,5.3 52.0,4.4"}]
}]}]};

function vraag(lat,lon){
  let status=null,body=null;
  const res={setHeader(){},status(c){status=c;return res;},json(v){body=v;return res;}};
  return handler({query:{lat:String(lat),lon:String(lon),land:"NL"}},res).then(()=>({status,body}));
}

(async()=>{
  const origineleFetch=globalThis.fetch;
  const origineleCaches=globalThis.caches;
  const downloads=[];
  let antwoord=()=>new Response(JSON.stringify(feed),{status:200,headers:{"Content-Type":"application/json"}});
  globalThis.fetch=async url=>{downloads.push(String(url));return antwoord();};
  try{
    /* Zonder Cloudflare-cache (Node): gedrag ongewijzigd, iedere aanvraag downloadt. */
    delete globalThis.caches;
    await vraag(52.3702,4.8952);
    await vraag(52.3874,4.6462);
    assert.equal(downloads.filter(u=>u===COMPAT).length,2,"zonder caches.default blijft iedere aanvraag de feed downloaden");

    /* Met caches.default: één download per landfeed, ook voor andere coördinaten. */
    downloads.length=0;
    const cache=new MemoryCache();
    globalThis.caches={default:cache};
    const amsterdam=await vraag(52.3702,4.8952);
    const haarlem=await vraag(52.3874,4.6462);
    const maastricht=await vraag(50.8514,5.6910);
    assert.equal(downloads.filter(u=>u===COMPAT).length,1,"tweede en derde coördinaat in hetzelfde land hergebruiken de gecachte feed");
    assert.equal(cache.puts,1);
    assert.equal(amsterdam.body.dekking,true);
    assert.equal(amsterdam.body.lijst.length,1,"punt binnen het gebied houdt zijn waarschuwing");
    assert.equal(haarlem.body.lijst.length,1);
    assert.equal(maastricht.body.dekking,true);
    assert.equal(maastricht.body.lijst.length,0,"de gecachte feed wordt per coördinaat opnieuw tegen het gebied getoetst");
    for(const [sleutel,response] of cache.map){
      assert.ok(sleutel.startsWith(COMPAT+"?__wiw_feed_cache=v3"),"feedcache gebruikt een eigen, geversioneerde sleutel");
      assert.match(response.headers.get("cache-control")||"",/max-age=900/,"feedcache bewaart maximaal een kwartier (vers: vijf minuten)");
      assert.ok(Number(response.headers.get("x-wiw-feed-opgeslagen"))>0,"feedcache bewaart het moment van opslaan");
    }

    /* Een ongeldige (niet-JSON) compatibiliteitsrespons wordt nooit gecachet. */
    downloads.length=0;
    const leeg=new MemoryCache();
    globalThis.caches={default:leeg};
    antwoord=url=>new Response("<html>storing</html>",{status:200,headers:{"Content-Type":"text/html"}});
    await vraag(52.3702,4.8952);
    assert.equal(leeg.puts,0,"een storingspagina mag de feedcache niet vullen");

    /* Een kapotte cache valt stil terug op de gewone download. */
    downloads.length=0;
    antwoord=()=>new Response(JSON.stringify(feed),{status:200,headers:{"Content-Type":"application/json"}});
    globalThis.caches={default:{async match(){throw new Error("cache stuk");},async put(){throw new Error("cache stuk");}}};
    const zonderCache=await vraag(52.3702,4.8952);
    assert.equal(zonderCache.body.dekking,true);
    assert.equal(zonderCache.body.lijst.length,1,"cachefout mag waarschuwingen niet blokkeren");
  }finally{
    globalThis.fetch=origineleFetch;
    if(origineleCaches===undefined)delete globalThis.caches;else globalThis.caches=origineleCaches;
  }
  /* Atom-fallback: verlopen items tellen niet; kleur, soort en gebied komen uit het item. */
{
  const {uitAtom,eldersSamenvatting}=handler._intern;
  const nu=Date.parse("2026-10-01T12:00:00Z");
  const item=(titel,gebied,eind)=>`<entry><cap:areaDesc>${gebied}</cap:areaDesc><cap:expires>${eind}</cap:expires><title>${titel}</title><summary>x</summary></entry>`;
  const xml="<feed>"+item("Red Flooding Warning issued for France - Gard","Gard","2026-10-01T22:00:00+00:00")
    +item("Orange Thunderstorm Warning issued for France - Var","Var","2026-10-01T08:00:00+00:00")+"</feed>";
  const lijst=uitAtom(xml,nu);
  assert.equal(lijst.length,1,"verlopen Atom-item valt weg");
  assert.deepEqual([lijst[0].kleur,lijst[0].type,lijst[0].gebied],["rood","overstroming","Gard"]);
  assert.deepEqual(eldersSamenvatting(lijst,"FR"),{land:"FR",landNaam:"Frankrijk",groepen:[{kleur:"rood",type:"overstroming",gebieden:["Gard"],meer:0}]});
  /* Nederlandse regio's: de feed is Engels en noemt elk gebied met regiocode én los met een polygoon. Nederlands
     toont de officiële Nederlandse naam (één keer per gebied), Engels de naam uit de feed. */
  const nl=(gebied,code)=>`<entry>${code?`<cap:geocode>\n<valueName>EMMA_ID</valueName>\n<value>${code}</value>\n</cap:geocode>`:"<cap:polygon>51,3</cap:polygon>"}<cap:areaDesc>${gebied}</cap:areaDesc><cap:expires>2026-10-01T22:00:00+00:00</cap:expires><title>Yellow Wind Warning issued for The Netherlands - ${gebied}</title></entry>`;
  const xmlNl="<feed>"+["Flushing|NL801","Hook of Holland|NL802","IJmuiden|NL803","Flushing","Hook of Holland","IJmuiden","Elsewhere|NL999"].map(x=>nl(...x.split("|"))).join("")+"</feed>";
  const gebieden=taal=>eldersSamenvatting(uitAtom(xmlNl,nu,taal),"NL").groepen[0];
  assert.deepEqual(gebieden("nl"),{kleur:"geel",type:"wind",gebieden:["Elsewhere","Hoek van Holland","IJmuiden"],meer:1},"Nederlandse gebiedsnamen, onbekende code houdt de feednaam");
  assert(uitAtom(xmlNl,nu,"nl").some(w=>w.gebied==="Vlissingen")&&!uitAtom(xmlNl,nu,"nl").some(w=>/Flushing|Hook of/.test(w.gebied)));
  assert.deepEqual(gebieden("en").gebieden,["Elsewhere","Flushing","Hook of Holland"],"Engels behoudt de namen uit de feed");
  /* Begintijd: wat nog moet ingaan staat apart met "vanaf"; ontbreekt de begintijd, dan telt de melding als geldend. */
  const begin=(onset,gebied)=>nl(gebied).replace("<cap:expires>",(onset?`<cap:onset>${onset}</cap:onset>`:"")+"<cap:expires>");
  const straks="<feed>"+begin("2026-10-01T18:00:00+02:00","Later")+begin("2026-10-01T06:00:00+00:00","Nu")+begin("","Onbekend")+begin("onzin","Ongeldig")+"</feed>";
  assert.deepEqual(eldersSamenvatting(uitAtom(straks,nu),"NL",nu).groepen,[
    {kleur:"geel",type:"wind",gebieden:["Nu","Ongeldig","Onbekend"].sort((a,b)=>a.localeCompare(b,"nl")),meer:0},
    {kleur:"geel",type:"wind",gebieden:["Later"],meer:0,vanaf:"2026-10-01T16:00:00.000Z"}],"aangekondigd staat apart en nooit bij wat nu geldt");
}

console.log("MeteoAlarm-landfeedcache: één download per landfeed, per-punttoetsing behouden, storing niet gecachet en cachefout faalt veilig.");
})().catch(error=>{console.error(error);process.exit(1);});

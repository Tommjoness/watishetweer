import assert from "node:assert/strict";
import { canoniekeCacheUrl, metEdgeCache, _intern } from "../lib/cloudflare-edge-cache.mjs";
import { onRequest as waarschuwingen } from "../functions/api/waarschuwingen.js";
import { onRequest as neerslag } from "../functions/api/neerslag.js";
import { onRequest as plaatsnaam } from "../functions/api/plaatsnaam.js";
import knmiNeerslag from "../lib/knmi-neerslag.cjs";

const knmiIntern = knmiNeerslag._intern;

const BASE = "https://watishetweer.nl";

class MemoryCache {
  constructor(){ this.map = new Map(); this.puts = 0; this.matches = 0; }
  async match(request){
    this.matches += 1;
    const r = this.map.get(request.url);
    return r ? r.clone() : undefined;
  }
  async put(request,response){
    this.puts += 1;
    this.map.set(request.url,response.clone());
  }
}

function jsonResponse(body, edge="s-maxage=120, stale-while-revalidate=180"){
  return new Response(JSON.stringify(body),{
    status:200,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"public, max-age=0, must-revalidate",
      "Cloudflare-CDN-Cache-Control":edge
    }
  });
}

async function run(context,route,fn){
  return metEdgeCache(context,route,fn);
}

{
  const a=canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lat=52.37020&lon=4.89520&rommel=1"),"plaatsnaam");
  const b=canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lon=4.8952&lat=52.3702"),"plaatsnaam");
  assert.equal(a,b);
  assert.match(a,/lat=52\.3702/);
  assert.match(a,/lon=4\.8952/);
  assert.doesNotMatch(a,/rommel/);
}

{
  const a=canoniekeCacheUrl(new Request(BASE+"/api/forecast?lat=52.37020&lon=4.89520"),"forecast");
  const b=canoniekeCacheUrl(new Request(BASE+"/api/forecast?lon=4.89549&lat=52.37049"),"forecast");
  const c=canoniekeCacheUrl(new Request(BASE+"/api/forecast?lon=4.8956&lat=52.3706"),"forecast");
  assert.equal(a,b,"WeatherAPI-punten binnen dezelfde driedecimalencel horen één edge-cacheobject te delen");
  assert.notEqual(a,c,"een andere driedecimalencel mag niet met de WeatherAPI-cache botsen");
  assert.equal(new URL(a).searchParams.get("__wiw_cache"),"v1","forecast behoudt zijn bestaande cacheschema");
  assert.match(a,/lat=52\.370/);
  assert.match(a,/lon=4\.895/);
}

{
  /* KNMI levert per radarvak van 1 km één waarde: punten in hetzelfde vak delen
     één cacheobject op het vakmidden, een buurvak krijgt een eigen object. */
  const { radarXY, radarLatLon, radarVak } = knmiIntern;
  const vak=radarVak(52.3702,4.8952);
  const punt=(fx,fy)=>radarLatLon(vak.kolom+fx,-3650-(vak.rij+fy));
  const url=(p,land="NL")=>canoniekeCacheUrl(new Request(`${BASE}/api/neerslag?lat=${p.lat.toFixed(6)}&lon=${p.lon.toFixed(6)}&land=${land}`),"neerslag");
  const a=url(punt(0.05,0.05)),b=url(punt(0.95,0.95),"nl"),c=url(punt(1.05,0.5)),d=url(punt(0.5,-0.05));
  assert.equal(a,b,"punten in hetzelfde KNMI-radarvak horen één cacheobject te delen");
  assert.notEqual(a,c,"het buurvak rechts mag niet botsen");
  assert.notEqual(a,d,"het buurvak boven mag niet botsen");
  assert.match(a,/land=NL/);
  const sleutel=new URL(a),xy=radarXY(Number(sleutel.searchParams.get("lat")),Number(sleutel.searchParams.get("lon")));
  assert(Math.abs(xy.x-(vak.kolom+0.5))<0.01&&Math.abs(-3650-xy.y-(vak.rij+0.5))<0.01,"cachesleutel ligt op het midden van het radarvak");
  const zonderLand=canoniekeCacheUrl(new Request(`${BASE}/api/neerslag?lat=52.370201&lon=4.895201`),"neerslag");
  assert.equal(new URL(zonderLand).searchParams.get("lat"),sleutel.searchParams.get("lat"),"oude NL-client zonder landcode deelt hetzelfde radarvak");
  const de1=canoniekeCacheUrl(new Request(BASE+"/api/neerslag?lat=52.370201&lon=4.895201&land=DE"),"neerslag");
  const de2=canoniekeCacheUrl(new Request(BASE+"/api/neerslag?lat=52.370216&lon=4.895201&land=DE"),"neerslag");
  assert.notEqual(de1,de2,"zonder KNMI-provider blijft de vijfdecimalensleutel ongewijzigd");
  assert.match(de1,/lat=52\.37020&lon=4\.89520/);
}

{
  const a=canoniekeCacheUrl(new Request(BASE+"/api/waarschuwingen?lat=52.37020&lon=4.89520&land=nl"),"waarschuwingen");
  const b=canoniekeCacheUrl(new Request(BASE+"/api/waarschuwingen?lon=4.8952&lat=52.3702&land=NL"),"waarschuwingen");
  const c=canoniekeCacheUrl(new Request(BASE+"/api/waarschuwingen?lat=52.37021&lon=4.8952&land=NL"),"waarschuwingen");
  assert.equal(a,b,"alleen numeriek equivalente waarschuwingcoördinaten worden gecanoniseerd");
  assert.notEqual(a,c,"waarschuwingpunten worden niet ruimtelijk afgerond");
}

{
  assert.equal(canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lat=91&lon=4"),"plaatsnaam"),null);
  assert.equal(canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lat=abc&lon=4"),"plaatsnaam"),null);
  assert.equal(canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lat=&lon=4"),"plaatsnaam"),null);
  assert.equal(canoniekeCacheUrl(new Request(BASE+"/api/plaatsnaam?lon=4"),"plaatsnaam"),null);
}

{
  const cache=new MemoryCache();
  let calls=0;
  const eerste=await run({request:new Request(BASE+"/api/plaatsnaam?lat=52.37020&lon=4.89520"),cache},"plaatsnaam",async()=>{
    calls+=1;return jsonResponse({naam:"Amsterdam",land:"NL",bron:"viaNominatim"},"s-maxage=86400, stale-while-revalidate=604800");
  });
  assert.equal(eerste.headers.get("x-wiw-edge-cache"),"MISS");
  assert.equal(cache.puts,1);
  assert.equal(calls,1);

  const tweede=await run({request:new Request(BASE+"/api/plaatsnaam?lon=4.8952&lat=52.3702&extra=genegeerd"),cache},"plaatsnaam",async()=>{
    calls+=1;throw new Error("cachehit had de handler niet opnieuw mogen uitvoeren");
  });
  assert.equal(tweede.headers.get("x-wiw-edge-cache"),"HIT");
  assert.equal(tweede.headers.get("cache-control"),"public, max-age=0, must-revalidate");
  assert.equal((await tweede.json()).naam,"Amsterdam");
  assert.equal(calls,1);
}

{
  const cache=new MemoryCache();
  const dagen=Array.from({length:7},(_,i)=>`2026-09-${String(6+i).padStart(2,"0")}`);
  const geldig={
    provider:"weatherapi",
    current:{temperature_2m:14},
    hourly:{time:dagen.flatMap(dag=>Array.from({length:24},(_,i)=>`${dag}T${String(i).padStart(2,"0")}:00`))},
    daily:{time:dagen}
  };
  let calls=0;
  const eerste=await run({request:new Request(BASE+"/api/forecast?lat=52.3702&lon=4.8952"),cache},"forecast",async()=>{
    calls+=1;return jsonResponse(geldig,"s-maxage=600, stale-while-revalidate=300");
  });
  assert.equal(eerste.headers.get("x-wiw-edge-cache"),"MISS");
  assert.equal(cache.puts,1);
  const tweede=await run({request:new Request(BASE+"/api/forecast?lat=52.3703&lon=4.8953"),cache},"forecast",async()=>{
    calls+=1;throw new Error("WeatherAPI cachehit had upstream niet opnieuw mogen raken");
  });
  assert.equal(tweede.headers.get("x-wiw-edge-cache"),"HIT");
  assert.equal(calls,1);
  assert.equal((await tweede.json()).provider,"weatherapi");
}

{
  /* Visual Crossing is de eerste server-fallback. Deze regressie loopt bewust
     door de echte forecastroute en normalisatie: een geldige Visual Crossing-
     response moet net als WeatherAPI één keer upstream gaan en daarna HIT zijn. */
  const { default: forecastWorker } = await import("../api/forecast.mjs");
  const cache=new MemoryCache();
  const env={VISUAL_CROSSING_API_KEY:"test-key"};
  const dagen=Array.from({length:7},(_,d)=>{
    const datum=new Date(Date.UTC(2026,8,23+d)).toISOString().slice(0,10);
    const start=Date.parse(`${datum}T00:00:00Z`)/1000;
    return {
      datetime:datum,datetimeEpoch:start,tempmax:20,tempmin:10,precip:0,precipprob:0,windgust:10,windspeed:5,winddir:180,uvindex:3,
      icon:"clear-day",conditions:"Clear",sunrise:"07:30:00",sunset:"19:30:00",sunriseEpoch:start+5.5*3600,sunsetEpoch:start+17.5*3600,
      hours:Array.from({length:24},(_,h)=>({
        datetime:`${String(h).padStart(2,"0")}:00:00`,datetimeEpoch:start+h*3600,temp:15,feelslike:15,humidity:70,dew:9,precip:0,precipprob:0,
        snow:0,windgust:10,windspeed:5,winddir:180,pressure:1015,cloudcover:20,visibility:20,uvindex:2,conditions:"Clear",icon:"clear-day"
      }))
    };
  });
  const upstream={latitude:52.3702,longitude:4.8952,timezone:"UTC",tzoffset:0,
    currentConditions:{...dagen[0].hours[12],sunrise:"07:30:00",sunset:"19:30:00"},days:dagen};
  const origineleFetch=globalThis.fetch;
  let upstreamCalls=0;
  globalThis.fetch=async()=>{upstreamCalls+=1;return new Response(JSON.stringify(upstream),{status:200,headers:{"Content-Type":"application/json"}});};
  try{
    const aanvraag=()=>{
      const request=new Request(BASE+"/api/forecast?lat=52.3702&lon=4.8952");
      return run({request,cache,env},"forecast",()=>forecastWorker.fetch(request,env));
    };
    const eerste=await aanvraag();
    assert.equal(eerste.headers.get("x-wiw-weather-source"),"visualcrossing");
    assert.equal(eerste.headers.get("x-wiw-edge-cache"),"MISS","geldige Visual Crossing-fallback moet in caches.default worden opgeslagen");
    const tweede=await aanvraag();
    assert.equal(tweede.headers.get("x-wiw-edge-cache"),"HIT");
    assert.equal((await tweede.json()).provider,"visualcrossing");
    assert.equal(upstreamCalls,1,"Visual Crossing-cachehit mag de betaalde upstream niet opnieuw raken");
  }finally{
    globalThis.fetch=origineleFetch;
  }
}

{
  const cache=new MemoryCache();
  const dagen=Array.from({length:7},(_,i)=>`2026-09-${String(6+i).padStart(2,"0")}`);
  const r=await run({request:new Request(BASE+"/api/forecast?lat=52.37&lon=4.89"),cache},"forecast",async()=>
    jsonResponse({provider:"onbekend",current:{temperature_2m:14},
      hourly:{time:dagen.flatMap(dag=>Array.from({length:24},(_,i)=>`${dag}T${String(i).padStart(2,"0")}:00`))},daily:{time:dagen}},
    "s-maxage=600, stale-while-revalidate=300")
  );
  assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS","alleen bekende forecastproviders zijn cachebaar");
  assert.equal(cache.puts,0);
}

{
  const cache=new MemoryCache();
  const dagen=Array.from({length:7},(_,i)=>`2026-09-${String(6+i).padStart(2,"0")}`);
  const incompleet={
    provider:"weatherapi",
    current:{temperature_2m:14},
    hourly:{time:dagen.flatMap((dag,dagIndex)=>Array.from({length:dagIndex===3?22:24},(_,i)=>`${dag}T${String(i).padStart(2,"0")}:00`))},
    daily:{time:dagen}
  };
  const r=await run({request:new Request(BASE+"/api/forecast?lat=52.37&lon=4.89"),cache},"forecast",async()=>jsonResponse(incompleet));
  assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS","onvolledige kalenderdag mag niet als WeatherAPI-fallback worden gecachet");
  assert.equal(cache.puts,0);
}

{
  const cache=new MemoryCache();
  const r=await run({request:new Request(BASE+"/api/neerslag?lat=52.37&lon=4.89&land=NL"),cache},"neerslag",async()=>
    jsonResponse({beschikbaar:false,provider:"knmi",reden:"KNMI-neerslag tijdelijk niet beschikbaar"},"s-maxage=15, stale-while-revalidate=15")
  );
  assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS");
  assert.equal(cache.puts,0,"tijdelijke providerfouten mogen niet in caches.default terechtkomen");
}

{
  const cache=new MemoryCache();
  const r=await run({request:new Request(BASE+"/api/waarschuwingen?lat=35.68&lon=139.76&land=JP"),cache},"waarschuwingen",async()=>
    jsonResponse({bron:null,dekking:false,lijst:[],reden:"geen waarschuwingsbron voor JP",land:"JP"},"s-maxage=600, stale-while-revalidate=1800")
  );
  assert.equal(r.headers.get("x-wiw-edge-cache"),"MISS");
  assert.equal(cache.puts,1,"stabiele providerdekking mag wel worden gecachet");
}

{
  const cache=new MemoryCache();
  cache.put=async()=>{cache.puts+=1;throw new Error("cache write stuk");};
  const r=await run({request:new Request(BASE+"/api/plaatsnaam?lat=52.37&lon=4.89"),cache},"plaatsnaam",async()=>
    jsonResponse({naam:"Amsterdam",land:"NL",bron:"viaNominatim"},"s-maxage=86400, stale-while-revalidate=604800")
  );
  assert.equal(r.status,200);
  assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS","mislukte cachewrite mag nooit als MISS worden gerapporteerd");
  assert.equal(cache.puts,1);
  assert.equal((await r.json()).naam,"Amsterdam","cachefout mag de API-response niet breken");
}

{
  const cache=new MemoryCache();
  let calls=0;
  const r=await run({request:new Request(BASE+"/api/plaatsnaam?lat=52.37&lon=4.89",{headers:{"Cache-Control":"no-cache"}}),cache},"plaatsnaam",async()=>{
    calls+=1;return jsonResponse({naam:"Amsterdam",land:"NL"});
  });
  assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS");
  assert.equal(cache.matches,0);
  assert.equal(cache.puts,0);
  assert.equal(calls,1);
}

{
  assert.equal(_intern.edgeTtl(jsonResponse({},"s-maxage=999999, stale-while-revalidate=1")),86400,"cache-TTL is defensief begrensd");
}

{
  const routes = [
    ["waarschuwingen", waarschuwingen, ["lat", "lon", "land", "taal"]],
    ["neerslag", neerslag, ["lat", "lon", "land"]],
    ["plaatsnaam", plaatsnaam, ["lat", "lon"]]
  ];
  const basis = { lat: "52.37", lon: "4.89", land: "NL", taal: "en" };
  for (const [route, handler, velden] of routes) {
    const cache = new MemoryCache();
    const url = new URL(`/api/${route}`, BASE);
    for (const veld of velden) url.searchParams.set(veld, basis[veld]);
    const sleutel = canoniekeCacheUrl(new Request(url), route);
    assert.equal(new URL(sleutel).searchParams.get("__wiw_cache"), route === "waarschuwingen" ? "v3" : "v2");
    await cache.put(new Request(sleutel), jsonResponse({ test: true }));

    for (const veld of velden) {
      const aanvraag = new URL(url);
      aanvraag.searchParams.append(veld, basis[veld]);
      for (const method of ["GET", "HEAD"]) {
        const label = `${route} ${method}, dubbel veld ${veld}`;
        const response = await handler({ request: new Request(aanvraag, { method }), cache, env: {} });
        assert.equal(response.status, 400, label);
        assert.equal(response.headers.get("Cache-Control"), "private, no-store", label);
        assert.equal(cache.matches, 0, label);
        assert.equal(cache.puts, 1, label);
        if (method === "HEAD") assert.equal(await response.text(), "", label);
      }
    }
  }
}

{
  const cache = new MemoryCache();
  const situaties = [
    { land: "NL", taal: "nl" },
    { land: "NL", taal: "en" },
    { land: "BE", taal: "nl" },
    { land: "BE", taal: "en" }
  ];

  for (const status of ["MISS", "HIT"]) {
    for (const situatie of situaties) {
      const { land, taal } = situatie;
      const request = new Request(`${BASE}/api/waarschuwingen?lat=52.37&lon=4.89&land=${land}&taal=${taal}`);
      const response = await run({ request, cache }, "waarschuwingen", async (_requestId, query) => {
        assert.equal(status, "MISS", "een warme cache mag de handler niet aanroepen");
        return jsonResponse({ dekking: true, land: query.land, lijst: [{ titel: `${query.land}/${query.taal}` }] });
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-wiw-edge-cache"), status, `${land}/${taal}`);
      const body = await response.json();
      assert.equal(body.land, land);
      assert.equal(body.lijst[0].titel, `${land}/${taal}`);
    }
  }
  assert.equal(cache.puts, situaties.length);
}

{
  const cache = new MemoryCache();
  for (const status of ["MISS", "HIT"]) {
    for (const land of ["NL", "DE"]) {
      const request = new Request(`${BASE}/api/neerslag?lat=52.37&lon=4.89&land=${land}`);
      const response = await run({ request, cache }, "neerslag", async (_requestId, query) => {
        assert.equal(status, "MISS", "een warme cache mag de handler niet aanroepen");
        return jsonResponse(query.land === "NL"
          ? { beschikbaar: true, provider: "knmi" }
          : { beschikbaar: false, provider: null, reden: "geen actuele neerslagprovider voor deze locatie" });
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-wiw-edge-cache"), status, land);
      const body = await response.json();
      assert.equal(body.beschikbaar, land === "NL");
      assert.equal(body.provider, land === "NL" ? "knmi" : null);
    }
  }
  assert.equal(cache.puts, 2);
}

console.log("Cloudflare edge-cache regressies: ok");

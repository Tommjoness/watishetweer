/* Fase 2a · AP-2a/AP-2b: foutclassificatie en diagnostiek van /api/waarschuwingen.

   AC-2.1: elk antwoord krijgt precies één pad en één klasse. Er is een
   deterministische test per klasse, en een interne exceptie wordt nooit als
   upstream_* geclassificeerd.
   AC-2.2: de header en de logrecords bevatten geen coördinaten, IP-adressen,
   foutteksten of URL's (vaste allowlist).

   Verder: de diagnose blijft juist bij een edge-cache-HIT, MISS en BYPASS en
   bij achtergrondverversing, en een ontbrekende diagnose geldt nooit als
   gezond. Alleen nep-fetch: geen providerprobes. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import api from "../api/waarschuwingen.mjs";
import { onRequest as waarschuwingenFunctie } from "../functions/api/waarschuwingen.js";
import { _intern as edgeIntern } from "../lib/cloudflare-edge-cache.mjs";
import { controleerDiagnoseGrens } from "./waarschuwing-diagnose-grens.test.mjs";

const require = createRequire(import.meta.url);
const lib = require("../lib/waarschuwingen.cjs");
const I = lib._intern;

const BASE = "https://watishetweer.nl";
const HEADER = "x-wiw-waarschuwing-pad";
const PUNT = { lat: "52.3702", lon: "4.8952" };
const IP = "203.0.113.77";
const SLUG = { NL: "netherlands", BE: "belgium", AT: "austria", DK: "denmark", FI: "finland", FR: "france", DE: "germany",
  GR: "greece", HU: "hungary", IE: "ireland", LU: "luxembourg", PL: "poland", PT: "portugal", RO: "romania", SE: "sweden",
  ES: "spain", CZ: "czechia", SK: "slovakia", SI: "slovenia", HR: "croatia", BG: "bulgaria" };
const COMPAT = land => "https://feeds.meteoalarm.org/api/v1/warnings/feeds-" + SLUG[land];
const ATOM = land => "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-" + SLUG[land];
const KLASSE = /^(ok|client|verwerkingsfout|onbekend|upstream_(timeout|netwerk|ongeldig|te_laat|http_\d{3}))$/;
const PADEN = new Set(["compat", "feedcache_vers", "feedcache_stale", "atom", "geen", "nws", "geen_bron", "land_onbekend",
  "geen_geldige_locatie", "intern", "methode_niet_toegestaan", "onbekend"]);

/* ---------- hulpmiddelen ---------- */
const records = [];
const headers = [];
const origineel = { log: console.log, warn: console.warn, error: console.error, fetch: globalThis.fetch, caches: globalThis.caches };
const vang = soort => (...args) => {
  const eerste = args[0];
  if (eerste && typeof eerste === "object" && typeof eerste.event === "string" && eerste.event.startsWith("wiw_")) records.push(eerste);
  else if (soort !== "log") return; // bekende waarschuwingsregels van de API-laag: niet herhalen in de testuitvoer
  else origineel.log(...args);
};
console.log = vang("log");
console.warn = vang("warn");
console.error = vang("error");

const slaap = ms => new Promise(klaar => setTimeout(klaar, ms));
const json = tekst => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => tekst });
const fout = status => ({ ok: false, status });
const atomOk = () => ({ ok: true, status: 200, text: async () => "<feed></feed>" });
/* Body die pas na `ms` komt en het AbortSignal respecteert, zoals de runtime. */
const trageBody = (ms, signal, tekst = '{"warnings":[]}', faal = null) => ({
  ok: true, status: 200, headers: { get: () => null },
  text: () => new Promise((klaar, weiger) => {
    const t = setTimeout(() => (faal ? weiger(faal) : klaar(tekst)), ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); weiger(new Error("afgebroken")); });
  })
});
const hangt = signal => new Promise((_, weiger) => {
  if (signal) signal.addEventListener("abort", () => weiger(signal.reason || new Error("afgebroken")));
});

let routes = new Map();
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  const signal = opts && opts.signal;
  for (const [voorvoegsel, maak] of routes) if (u.startsWith(voorvoegsel)) return maak(signal);
  throw new Error("onverwachte fetch in diagnosetest: " + u);
};

function verzoek(query, extra = {}) {
  const url = new URL(BASE + "/api/waarschuwingen");
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return new Request(url, { headers: { "CF-Connecting-IP": IP, "X-Forwarded-For": IP, ...(extra.headers || {}) }, method: extra.method || "GET" });
}

async function vraag(query, { waitUntil = false, requestId = "rid-" + Math.random().toString(36).slice(2, 10), extra } = {}) {
  const achtergrond = [];
  const ctx = waitUntil ? { waitUntil: p => { achtergrond.push(p); } } : {};
  const r = await api.fetch(verzoek(query, extra), {}, ctx, undefined, requestId);
  const header = r.headers.get(HEADER);
  headers.push(header);
  const body = await r.text();
  return { r, header, body, requestId, achtergrond };
}

const bronRecordVan = id => records.filter(x => x.event === "wiw_waarschuwing_bron" && x.request_id === id);
const achtergrondVan = id => records.filter(x => x.event === "wiw_waarschuwing_achtergrond" && x.request_id === id);

function controleerEnkelvoudig(header, naam) {
  assert.ok(typeof header === "string" && header.length > 0, naam + ": diagnoseheader ontbreekt");
  assert.match(header, /^[a-z0-9_=; ]{1,200}$/, naam + ": alleen vaste tokens");
  const delen = header.split("; ");
  assert.ok(PADEN.has(delen[0]), naam + ": onbekend pad " + delen[0]);
  const klassen = delen.filter(d => d.startsWith("klasse="));
  assert.equal(klassen.length, 1, naam + ": precies één klasse");
  assert.match(klassen[0].slice(7), KLASSE, naam + ": klasse uit de vaste lijst");
}

try {
  /* ---------- 1. Classificatie aan de bron (eenheid) ---------- */
  {
    assert.equal(I.klasseVanFout(new I.UpstreamFout("upstream_timeout")), "upstream_timeout");
    for (const e of [new Error("x"), new TypeError("x"), new SyntaxError("x"), new RangeError("x"), null, undefined, "tekst"]) {
      assert.equal(I.klasseVanFout(e), "verwerkingsfout", "een fout van buiten de upstreamhelpers is altijd intern");
    }
    // Ontbrekende of onbekende diagnose is nooit gezond.
    assert.equal(I.diagnoseKlasse({}), "onbekend");
    assert.equal(I.diagnoseKlasse(null), "onbekend");
    assert.equal(I.diagnoseKlasse({ pad: "atom" }), "onbekend");
    assert.equal(I.diagnoseKlasse({ pad: "geen" }), "onbekend");
    assert.equal(I.diagnoseKlasse({ pad: "land_onbekend" }), "onbekend");
    assert.equal(I.diagnoseKlasse({ pad: "iets_nieuws" }), "onbekend");
    // Een interne fout gaat altijd voor, ook als het antwoord zelf geldig is.
    assert.equal(I.diagnoseKlasse({ pad: "compat", compat: "ok", feedcache: "verwerkingsfout" }), "verwerkingsfout");
    assert.equal(I.diagnoseKlasse({ pad: "atom", compat: "verwerkingsfout", atom: "ok" }), "verwerkingsfout");
    // Na een interne fout in de API-laag: pad intern, bronuitkomsten blijven zichtbaar.
    const na = I.interneFoutSnapshot(I.diagnoseSnapshot({ pad: "compat", compat: "ok", land_herkomst: "query" }, "NL", Date.now()));
    assert.equal(na.header, "intern; klasse=verwerkingsfout; compat=ok; land=query");
    assert.equal(I.interneFoutSnapshot(null).header, "intern; klasse=verwerkingsfout");
    assert.ok(Object.isFrozen(na));
  }

  /* ---------- 2. MeteoAlarm-paden zonder feedcache (parallel, elk land een eigen feed) ---------- */
  {
    const r = (land, compat, atom) => { routes.set(COMPAT(land), compat); if (atom) routes.set(ATOM(land), atom); };
    r("NL", () => json('{"warnings":[]}'));
    r("BE", () => fout(500), atomOk);
    r("AT", () => { throw new TypeError("fetch failed"); }, atomOk);
    r("DK", () => { throw new DOMException("De bewerking is verlopen", "TimeoutError"); }, atomOk);
    r("FI", () => json("<html>storing</html>"), atomOk);
    r("FR", () => json("{kapot"), atomOk);
    r("DE", () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => { throw new TypeError("verbinding verbroken"); } }), atomOk);
    r("GR", signal => trageBody(60000, signal), atomOk);                    // body hangt: eigen 4 s-time-out
    r("HU", () => ({ ok: true, status: 200, headers: { get: () => { throw new TypeError("intern detail"); } }, text: async () => '{"warnings":[]}' }), atomOk);
    r("IE", () => json('{"warnings":[null]}'), atomOk);                      // geldige JSON, eigen verwerking crasht
    r("LU", () => fout(503), () => fout(503));
    r("PL", () => fout(500), () => json("<html></html>"));
    r("PT", signal => trageBody(4600, signal), atomOk);                      // waitUntil: race verloren, download slaagt later
    r("RO", signal => trageBody(4600, signal, null, new TypeError("reset")), atomOk); // waitUntil: race verloren, download faalt later
    r("SE", signal => trageBody(2000, signal), signal => hangt(signal));     // primaire feed wint, Atom loopt nog

    const verwacht = [
      ["NL", "compat; klasse=ok; compat=ok; land=query", true],
      ["BE", "atom; klasse=upstream_http_500; compat=upstream_http_500; atom=ok; land=query", true],
      ["AT", "atom; klasse=upstream_netwerk; compat=upstream_netwerk; atom=ok; land=query", true],
      ["DK", "atom; klasse=upstream_timeout; compat=upstream_timeout; atom=ok; land=query", true],
      ["FI", "atom; klasse=upstream_ongeldig; compat=upstream_ongeldig; atom=ok; land=query", true],
      ["FR", "atom; klasse=upstream_ongeldig; compat=upstream_ongeldig; atom=ok; land=query", true],
      ["DE", "atom; klasse=upstream_netwerk; compat=upstream_netwerk; atom=ok; land=query", true],
      ["GR", "atom; klasse=upstream_timeout; compat=upstream_timeout; atom=ok; land=query", true],
      ["HU", "atom; klasse=verwerkingsfout; compat=verwerkingsfout; atom=ok; land=query", true],
      ["IE", "atom; klasse=verwerkingsfout; compat=verwerkingsfout; atom=ok; land=query", true],
      ["LU", "geen; klasse=upstream_http_503; compat=upstream_http_503; atom=upstream_http_503; land=query", false],
      ["PL", "geen; klasse=upstream_http_500; compat=upstream_http_500; atom=upstream_ongeldig; land=query", false],
      ["PT", "atom; klasse=upstream_te_laat; compat=upstream_te_laat; atom=ok; land=query", true, { waitUntil: true, achtergrond: "ok" }],
      ["RO", "atom; klasse=upstream_te_laat; compat=upstream_te_laat; atom=ok; land=query", true, { waitUntil: true, achtergrond: "upstream_netwerk" }],
      ["SE", "compat; klasse=ok; compat=ok; atom=lopend; land=query", true]
    ];
    const uitkomsten = await Promise.all(verwacht.map(async ([land, , , opties = {}]) =>
      vraag({ ...PUNT, land }, { waitUntil: Boolean(opties.waitUntil) })));
    for (let i = 0; i < verwacht.length; i += 1) {
      const [land, header, dekking, opties = {}] = verwacht[i];
      const u = uitkomsten[i];
      controleerEnkelvoudig(u.header, land);
      assert.equal(u.header, header, land + ": header");
      assert.equal(u.r.status, 200, land + ": status ongewijzigd");
      assert.equal(JSON.parse(u.body).dekking, dekking, land + ": antwoord ongewijzigd");
      assert.ok(!/X-WIW|klasse|upstream_/i.test(u.body), land + ": geen diagnose in de body");
      const bron = bronRecordVan(u.requestId);
      assert.equal(bron.length, 1, land + ": precies één bronrecord per antwoord");
      assert.equal(bron[0].pad + "; klasse=" + bron[0].klasse, header.split("; ").slice(0, 2).join("; "), land + ": record = header");
      assert.equal(bron[0].land, land);
      assert.equal(bron[0].status, 200);
      if (opties.achtergrond) {
        assert.equal(u.achtergrond.length, 1, land + ": download loopt door via waitUntil");
        await Promise.all(u.achtergrond);
        const ag = achtergrondVan(u.requestId);
        assert.equal(ag.length, 1, land + ": één achtergrondrecord");
        assert.equal(ag[0].soort, "compat_doorloop");
        assert.equal(ag[0].uitkomst, opties.achtergrond, land + ": afloop van de doorlopende download");
        assert.equal(ag[0].land, land);
        // De momentopname van het antwoord verandert niet door de latere afloop.
        assert.equal(bronRecordVan(u.requestId)[0].compat, "upstream_te_laat");
      } else {
        assert.equal(achtergrondVan(u.requestId).length, 0, land + ": geen achtergrondrecord");
      }
    }
    // Interne exceptie (HU: response-headers; IE: verwerking van geldige JSON) is nooit upstream_*.
    for (const land of ["HU", "IE"]) assert.equal(bronRecordVan(uitkomsten[verwacht.findIndex(v => v[0] === land)].requestId)[0].klasse, "verwerkingsfout");
    routes = new Map();
  }

  /* ---------- 3. Feedcache: vers, stale + achtergrondverversing, te oud, mis, eigen kopie kapot ---------- */
  {
    class MemoryCache {
      constructor() { this.map = new Map(); }
      async match(request) { const r = this.map.get(request.url); return r ? r.clone() : undefined; }
      async put(request, response) { this.map.set(request.url, response.clone()); }
    }
    const cache = new MemoryCache();
    globalThis.caches = { default: cache };
    const leg = (url, tekst, leeftijdS) => cache.map.set(url + "?__wiw_feed_cache=v3", new Response(tekst, {
      headers: { "Content-Type": "application/json", "X-WIW-Feed-Opgeslagen": String(Date.now() - leeftijdS * 1000) } }));
    leg(COMPAT("ES"), '{"warnings":[]}', 60);
    leg(COMPAT("CZ"), '{"warnings":[]}', 600);
    leg(COMPAT("SK"), '{"warnings":[]}', 600);
    leg(COMPAT("HR"), "{kapot", 60);
    leg(ATOM("BG"), "<feed></feed>", 60);
    leg(COMPAT("DE"), '{"warnings":[]}', 600);
    routes.set(COMPAT("CZ"), () => json('{"warnings":[]}'));
    routes.set(COMPAT("DE"), () => fout(502));
    routes.set(COMPAT("SK"), () => json('{"warnings":[]}'));
    routes.set(COMPAT("SI"), () => json('{"warnings":[]}'));
    routes.set(COMPAT("HR"), () => json('{"warnings":[]}'));
    routes.set(COMPAT("BG"), () => fout(500));

    const es = await vraag({ ...PUNT, land: "ES" });
    assert.equal(es.header, "feedcache_vers; klasse=ok; feedcache=vers; land=query");
    assert.equal(bronRecordVan(es.requestId)[0].feedcache_leeftijd_s, 60);

    const cz = await vraag({ ...PUNT, land: "CZ" }, { waitUntil: true });
    assert.equal(cz.header, "feedcache_stale; klasse=ok; feedcache=stale; land=query");
    assert.equal(cz.achtergrond.length, 1, "stale kopie: verversing op de achtergrond");
    await Promise.all(cz.achtergrond);
    const czAg = achtergrondVan(cz.requestId);
    assert.deepEqual(czAg.map(({soort,uitkomst})=>[soort,uitkomst]), [
      ["feedcache_verversing","ok"],["compat_cache_opslag","opgeslagen"]
    ]);

    const deStale = await vraag({ ...PUNT, land: "DE" }, { waitUntil: true });
    assert.equal(deStale.header, "feedcache_stale; klasse=ok; feedcache=stale; land=query");
    await Promise.all(deStale.achtergrond);
    assert.equal(achtergrondVan(deStale.requestId)[0].uitkomst, "upstream_http_502", "mislukte verversing is zichtbaar, het antwoord blijft geldig");

    const sk = await vraag({ ...PUNT, land: "SK" });
    assert.equal(sk.header, "compat; klasse=ok; compat=ok; feedcache=te_oud; land=query");
    const si = await vraag({ ...PUNT, land: "SI" });
    assert.equal(si.header, "compat; klasse=ok; compat=ok; feedcache=mis; land=query");
    const hr = await vraag({ ...PUNT, land: "HR" });
    assert.equal(hr.header, "compat; klasse=verwerkingsfout; compat=ok; feedcache=verwerkingsfout; land=query",
      "een kapotte eigen kopie is een interne fout, geen upstreamfout");
    const bg = await vraag({ ...PUNT, land: "BG" });
    assert.equal(bg.header, "atom; klasse=upstream_http_500; compat=upstream_http_500; atom=cache; feedcache=mis; land=query");
    routes = new Map();
    globalThis.caches = origineel.caches;
  }

  /* ---------- 4. Landcode, NWS, geen bron, client- en interne fouten ---------- */
  {
    let nominatim = () => fout(503);
    routes.set("https://nominatim.openstreetmap.org/", () => nominatim());
    routes.set(COMPAT("NL"), () => json('{"warnings":[]}'));
    let nws = () => json('{"features":[]}');
    routes.set("https://api.weather.gov/", () => nws());
    const nwsJson = body => ({ ok: true, status: 200, json: async () => body });

    const geval = async (query, header, status = 200, opties) => {
      const u = await vraag(query, opties);
      controleerEnkelvoudig(u.header, header);
      assert.equal(u.header, header);
      assert.equal(u.r.status, status, header + ": status ongewijzigd");
      const bron = bronRecordVan(u.requestId);
      assert.equal(bron.length, 1, header + ": één bronrecord");
      assert.equal(bron[0].status, status);
      return u;
    };
    const lijst = r => JSON.parse(r.body);
    let u = await geval(PUNT, "land_onbekend; klasse=upstream_http_503; nominatim=upstream_http_503; land=nominatim_fout");
    assert.equal(lijst(u).reden, "land onbekend");
    nominatim = () => ({ ok: true, status: 200, json: async () => ({ address: {} }) });
    await geval(PUNT, "land_onbekend; klasse=ok; nominatim=geen_landcode; land=nominatim_geen_land");
    nominatim = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token <"); } });
    await geval(PUNT, "land_onbekend; klasse=upstream_ongeldig; nominatim=upstream_ongeldig; land=nominatim_fout");
    nominatim = () => { throw new DOMException("verlopen", "TimeoutError"); };
    await geval(PUNT, "land_onbekend; klasse=upstream_timeout; nominatim=upstream_timeout; land=nominatim_fout");
    nominatim = () => ({ ok: true, status: 200, json: async () => ({ address: { country_code: "nl" } }) });
    u = await geval(PUNT, "compat; klasse=ok; compat=ok; nominatim=ok; land=nominatim");
    assert.equal(bronRecordVan(u.requestId)[0].land, "NL");

    const VS = { lat: "40.7128", lon: "-74.0060", land: "US" };
    nws = () => nwsJson({ features: [] });
    await geval(VS, "nws; klasse=ok; nws=ok; land=query");
    nws = () => fout(503);
    u = await geval(VS, "geen; klasse=upstream_http_503; nws=upstream_http_503; land=query");
    assert.equal(lijst(u).reden, "bron onbereikbaar");
    nws = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } });
    await geval(VS, "geen; klasse=upstream_ongeldig; nws=upstream_ongeldig; land=query");
    nws = () => nwsJson({ features: [null] });         // geldige JSON, eigen verwerking crasht
    await geval(VS, "geen; klasse=verwerkingsfout; nws=verwerkingsfout; land=query");

    await geval({ lat: "35.6800", lon: "139.7600", land: "JP" }, "geen_bron; klasse=ok; land=query");
    await geval({ lat: "91", lon: "4.89" }, "geen_geldige_locatie; klasse=client", 400);
    await geval(PUNT, "methode_niet_toegestaan; klasse=client", 405, { extra: { method: "POST" } });

    // Onverwachte exceptie in de handler: 503 met pad intern, nooit upstream_*.
    const kapot = { get lat() { throw new TypeError("intern detail 52.3702"); } };
    const rid = "rid-intern";
    const r = await api.fetch(verzoek(PUNT), {}, {}, kapot, rid);
    headers.push(r.headers.get(HEADER));
    assert.equal(r.status, 503);
    assert.equal(r.headers.get(HEADER), "intern; klasse=verwerkingsfout");
    assert.equal(bronRecordVan(rid)[0].klasse, "verwerkingsfout");
    routes = new Map();
  }

  /* ---------- 5. Edge-cache: MISS, HIT (zelfde diagnose), BYPASS; ontbrekende header ---------- */
  {
    class EdgeCache {
      constructor() { this.map = new Map(); }
      async match(request) { const r = this.map.get(request.url); return r ? r.clone() : undefined; }
      async put(request, response) { this.map.set(request.url, response.clone()); }
    }
    let aanvragen = 0;
    routes.set(COMPAT("NL"), () => { aanvragen += 1; return json('{"warnings":[]}'); });
    routes.set(COMPAT("BE"), () => { aanvragen += 1; return fout(500); });
    routes.set(ATOM("BE"), () => { aanvragen += 1; return atomOk(); });
    const cache = new EdgeCache();
    const via = async (land, extraHeaders = {}) => {
      const request = verzoek({ ...PUNT, land }, { headers: extraHeaders });
      const r = await waarschuwingenFunctie({ request, env: {}, cache, waitUntil: () => {} });
      headers.push(r.headers.get(HEADER));
      const id = r.headers.get("x-wiw-request-id");
      const apiRecords = records.filter(x => x.event === "wiw_api_request" && x.request_id === id);
      assert.equal(apiRecords.length, 1, "één wiw_api_request per antwoord");
      return { r, id, header: r.headers.get(HEADER), apiRecord: apiRecords[0], bron: bronRecordVan(id) };
    };
    for (const [land, header] of [["NL", "compat; klasse=ok; compat=ok; land=query"],
      ["BE", "atom; klasse=upstream_http_500; compat=upstream_http_500; atom=ok; land=query"]]) {
      const voor = aanvragen;
      const miss = await via(land);
      assert.equal(miss.r.headers.get("x-wiw-edge-cache"), "MISS", land);
      assert.equal(miss.header, header, land + ": MISS");
      assert.equal(miss.apiRecord.waarschuwing_pad, header, land + ": wiw_api_request draagt de diagnose");
      assert.equal(miss.bron.length, 1, land + ": bronrecord met dezelfde request-ID als wiw_api_request");
      const tussen = aanvragen;
      assert.ok(tussen > voor);
      const hit = await via(land);
      assert.equal(hit.r.headers.get("x-wiw-edge-cache"), "HIT", land);
      assert.equal(aanvragen, tussen, land + ": HIT zonder upstreamaanvraag");
      assert.equal(hit.header, header, land + ": HIT behoudt de diagnose van de oorspronkelijke berekening");
      assert.equal(hit.apiRecord.waarschuwing_pad, header, land + ": HIT is in wiw_api_request geclassificeerd");
      assert.equal(hit.apiRecord.edge_cache, "HIT");
      assert.equal(hit.bron.length, 0, land + ": bij een HIT geen nieuw bronrecord (geen nieuwe berekening)");
      const bypass = await via(land, { "Cache-Control": "no-cache" });
      assert.equal(bypass.r.headers.get("x-wiw-edge-cache"), "BYPASS", land);
      assert.equal(bypass.header, header, land + ": BYPASS");
      assert.equal(bypass.apiRecord.waarschuwing_pad, header);
      assert.equal(bypass.bron.length, 1);
    }
    // Ontbrekende of afwijkende header: nooit gezond.
    const req = new Request(BASE + "/api/waarschuwingen?lat=1&lon=1");
    const zonder = edgeIntern.observabilityRecord("waarschuwingen", req, new Response("{}"), "HIT", 0, "x", 1);
    assert.equal(zonder.waarschuwing_pad, "onbekend");
    const vreemd = edgeIntern.observabilityRecord("waarschuwingen", req,
      new Response("{}", { headers: { [edgeIntern.WAARSCHUWING_PAD_HEADER]: "compat; lat=52.3702" } }), "HIT", 0, "x", 1);
    assert.equal(vreemd.waarschuwing_pad, "ongeldig", "alleen vaste tokens komen in het record");
    const anders = edgeIntern.observabilityRecord("neerslag", req, new Response("{}"), "MISS", 0, "x", 1);
    assert.ok(!("waarschuwing_pad" in anders), "andere routes houden hun allowlist");
    routes = new Map();
  }

  /* ---------- 6. AC-2.2: allowlist, geen coördinaten, IP, foutteksten of URL's ---------- */
  {
    const VELDEN = {
      wiw_waarschuwing_bron: ["event", "route", "request_id", "status", ...I.BRON_RECORD_VELDEN].sort(),
      wiw_waarschuwing_achtergrond: ["duur_ms", "event", "land", "request_id", "route", "soort", "uitkomst"],
      wiw_api_request: ["duration_ms", "edge_cache", "event", "method", "request_id", "route", "status", "waarschuwing_pad"]
    };
    const eigen = records.filter(x => VELDEN[x.event]);
    assert.ok(eigen.length > 40, "genoeg records gecontroleerd");
    for (const x of eigen) assert.deepEqual(Object.keys(x).sort(), VELDEN[x.event], x.event + ": vaste allowlist");
    for (const x of eigen.filter(x => x.event === "wiw_waarschuwing_bron")) {
      assert.match(x.klasse, KLASSE, "klasse uit de vaste lijst");
      assert.ok(PADEN.has(x.pad), "pad uit de vaste lijst");
      assert.ok(x.land === null || /^[A-Z]{2}$/.test(x.land), "land is hooguit een landcode");
    }
    assert.ok(headers.length > 30 && headers.every(h => typeof h === "string" && /^[a-z0-9_=; ]+$/.test(h)));
    const alles = JSON.stringify(eigen) + "\n" + headers.join("\n");
    for (const verboden of ["52.37", "4.895", "40.71", "-74.0", "35.68", "139.76", IP, "://", "intern detail", "storing",
      "fetch failed", "afgebroken", "Unexpected", "verbroken", "nominatim.openstreetmap", "meteoalarm.org", "weather.gov"]) {
      assert.ok(!alles.includes(verboden), "diagnose bevat geen " + verboden);
    }
  }

  await controleerDiagnoseGrens(headers);
  origineel.log("waarschuwing-diagnose: elk antwoord één pad en één klasse; upstream/intern gescheiden; HIT/MISS/BYPASS en achtergrond correct; geen coördinaten, IP of foutteksten (AC-2.1, AC-2.2)");
} finally {
  console.log = origineel.log;
  console.warn = origineel.warn;
  console.error = origineel.error;
  globalThis.fetch = origineel.fetch;
  globalThis.caches = origineel.caches;
}

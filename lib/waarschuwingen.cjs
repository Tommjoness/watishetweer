// Serverlogica achter /api/waarschuwingen (Cloudflare Pages Function). Geeft officiele weerwaarschuwingen voor een locatie.
//
// Bronnen:
//   Verenigde Staten en gebieden -> National Weather Service, exact op coordinaat
//   Europa                        -> MeteoAlarm
//   elders                        -> geen bron, lege lijst met dekking:false
//
// MeteoAlarm heeft in 2026 een moderne EDR/GeoJSON-API, maar die vereist een
// autorisatietoken en is niet algemeen publiek beschikbaar. De publieke
// compatibiliteitsfeed kan wel CAP-gebiedsinformatie bevatten en wordt daarom
// eerst geprobeerd. Alleen als die binnen de strakke latencygrens niet bruikbaar
// is, valt de route terug op de onderhouden landbrede Atom-feed. Zo'n Atom-item
// wordt nooit als plaats-specifiek voorgesteld. Voor Nederland haalt de terugval
// daarna de afzonderlijke CAP-berichten op waarnaar die feed verwijst; alleen die
// berichten bepalen of een waarschuwing voor de plaats geldt.

// MeteoAlarm awareness_level: 1 groen, 2 geel, 3 oranje, 4 rood.
// Niveau 1 is geen waarschuwing; als het toch in een bron verschijnt tonen we
// het terughoudend als geel in plaats van een zwaardere kleur te verzinnen.
const NIVEAU = { 1: "geel", 2: "geel", 3: "oranje", 4: "rood",
  Minor: "geel", Moderate: "geel", Severe: "oranje", Extreme: "rood" };

// Regiocode (EMMA_ID) naar gebiedsvorm, voor waarschuwingen zonder polygoon.
const { regioBevat, regioNaam } = require("./meteoalarm-gebieden.cjs");
// Specifieke NWS-gebeurtenis (Nederlandse titel, klasse) en bronernst.
const { nwsGebeurtenis, nwsErnst, nwsPrioriteit } = require("./nws-gebeurtenissen.cjs");

// Intrekkingen, vervangen berichten, tests en opheffingen, per bron.
const { geldendeCap, geldendeNws, isMeldingVoorBezoekers } = require("./berichttypen.cjs");

// Afzonderlijke CAP-berichten achter de landfeed.
const landfeed = require("./landfeed-meldingen.cjs");
/* Alleen landen waarvan de grote feed structureel te groot is. In andere landen
   werkt die feed; Spanje (222) en Duitsland (48) hebben bovendien meer losse
   berichten dan er binnen één aanroep mogen worden opgehaald. */
const LOSSE_MELDINGEN = new Map([["netherlands", "NL"]]);

/* ---------- gebied afbakenen ---------- */

function inPolygoon(lat, lon, punten) {
  let binnen = false;
  for (let i = 0, j = punten.length - 1; i < punten.length; j = i++) {
    const [ai, oi] = punten[i], [aj, oj] = punten[j];
    if ((oi > lon) !== (oj > lon) &&
        lat < (aj - ai) * (lon - oi) / (oj - oi) + ai) binnen = !binnen;
  }
  return binnen;
}

function leesPolygoon(p) {
  const punten = String(p).trim().split(/\s+/).map(par => {
    const [a, o] = par.split(",").map(Number);
    return (isFinite(a) && isFinite(o)) ? [a, o] : null;
  }).filter(Boolean);
  return punten.length >= 3 ? punten : null;
}

function inCirkel(lat, lon, c) {
  const m = String(c).trim().split(/\s+/);
  const [a, o] = (m[0] || "").split(",").map(Number);
  const r = Number(m[1]);
  if (!isFinite(a) || !isFinite(o) || !isFinite(r)) return null;
  const R = 6371, rad = Math.PI / 180;
  const dA = (lat - a) * rad, dO = (lon - o) * rad;
  const h = Math.sin(dA / 2) ** 2 + Math.cos(a * rad) * Math.cos(lat * rad) * Math.sin(dO / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) <= r;
}

/**
 * Bepaalt of een CAP-info het punt raakt.
 * @returns true binnen minstens één gebied; false als ieder gebied aantoonbaar elders ligt; null zodra minstens
 *   één gebied niet te bepalen is en geen enkel gebied raakt. Zo laat een zeker gebied elders een onzeker gebied
 *   nooit als "geldt hier niet" wegvallen.
 */
function raaktPunt(info, lat, lon) {
  const gebieden = Array.isArray(info.area) ? info.area : (info.area ? [info.area] : []);
  const vlakLeidend = [].concat(info.parameter || []).some(p => p &&
    /^use_polygon_over_geocode$/i.test(p.valueName) && /^true$/i.test(String(p.value).trim()));
  let elders = false, onzeker = false;
  for (const g of gebieden) {
    if (!g) continue;
    let getoetst = false;
    const polys = [].concat(g.polygon || []);
    for (const p of polys) {
      const pts = leesPolygoon(p);
      if (!pts) { onzeker = true; continue; }
      getoetst = true;
      if (inPolygoon(lat, lon, pts)) return true;
    }
    const cirkels = [].concat(g.circle || []);
    for (const c of cirkels) {
      const r = inCirkel(lat, lon, c);
      if (r === null) { onzeker = true; continue; }
      getoetst = true;
      if (r) return true;
    }
    // Alleen binnen dit CAP-gebied vervangt het vlak de ruimere regiocode.
    // Een onleesbaar vlak blijft onzeker. Andere gebieden tellen nog mee.
    if (vlakLeidend && polys.length) {
      if (getoetst) elders = true;
      continue;
    }
    /* Alleen een regiocode (EMMA_ID), zoals bij KNMI, DWD en AEMET: de vorm
       komt uit de MeteoAlarm-regiovormen. Een onbekende code bewijst niets.
       België (KMI) geeft de provincie meestal als NUTS2-code. */
    const toets = typeof regioBevat === "function" ? regioBevat : null;
    for (const gc of toets ? [].concat(g.geocode || []) : []) {
      if (!gc || !(/^EMMA_ID$/i.test(String(gc.valueName || "")) || /^NUTS2:BE\d\d$/i.test(gc.valueName + ":" + gc.value))) continue;
      const r = toets(gc.value, lat, lon);
      if (r === null) { onzeker = true; continue; }
      getoetst = true;
      if (r) return true;
    }
    if (getoetst) elders = true; else onzeker = true;
  }
  return elders && !onzeker ? false : null;
}

const METEOALARM = {
  AD:"andorra", AT:"austria", BE:"belgium", BA:"bosnia-herzegovina", BG:"bulgaria", HR:"croatia",
  CY:"cyprus", CZ:"czechia", DK:"denmark", EE:"estonia", FI:"finland", FR:"france",
  DE:"germany", GR:"greece", HU:"hungary", IS:"iceland", IE:"ireland", IL:"israel",
  IT:"italy", LV:"latvia", LT:"lithuania", LU:"luxembourg", MT:"malta", MD:"moldova",
  ME:"montenegro", NL:"netherlands", MK:"republic-of-north-macedonia", NO:"norway", PL:"poland",
  PT:"portugal", RO:"romania", RS:"serbia", SK:"slovakia", SI:"slovenia", ES:"spain",
  SE:"sweden", CH:"switzerland", UA:"ukraine", GB:"united-kingdom"
};

/*
 * Rechthoeken als snelle kandidaatfilter voor punten waarvoor api.weather.gov
 * waarschuwingen kan leveren. Ze zijn bewust ruim en vormen GEEN landsgrens:
 * de CONUS-box bevat bijvoorbeeld ook delen van Canada en Mexico. Daarom mag
 * deze geometrie nooit zelfstandig NWS-dekking bewijzen; de landcode wordt in
 * de handler apart bevestigd voordat er een NWS-request wordt gedaan.
 *
 * Een lengtegraadpaar met west <= oost is een normaal interval. Als west > oost
 * kruist het interval de internationale datumgrens en geldt dus lon >= west OF
 * lon <= oost. Daarmee kunnen geografische gebieden rond ±180° expliciet en
 * zonder wereldwijde overdekking worden gemodelleerd.
 */
const NWS_GEBIED = [
  [24.0, 49.5, -125.0, -66.5],
  [51.0, 72.0, -170.0, -129.0],
  [51.0, 54.5, 170.0, -170.0], // westelijke Aleoeten: datumgrens-overstekend
  [18.5, 22.5, -160.5, -154.5],
  [17.5, 18.6, -67.5, -64.5],
  [13.2, 15.4, 144.6, 146.1],
  [-14.6, -10.5, -171.5, -167.0]  // American Samoa
];
const NWS_LANDCODES = new Set(["US","PR","VI","GU","MP","AS"]);
function inLengtegraadBereik(lon, west, oost) {
  return west <= oost ? lon >= west && lon <= oost : lon >= west || lon <= oost;
}
const inNWS = (lat, lon) =>
  NWS_GEBIED.some(([z, n, w, o]) => lat >= z && lat <= n && inLengtegraadBereik(lon, w, o));
const isNWSLandCode = code => NWS_LANDCODES.has(String(code || "").toUpperCase());

const UA = "WatIsHetWeer/1.0 (watishetweer.nl; contact via github.com/Tommjoness/watishetweer)";
const METEO_COMPAT_TIMEOUT_MS = 4000;
const METEO_ATOM_TIMEOUT_MS = 4500;
/* Volledigheids-hedge: is de compatibiliteitsfeed na 1,5 s nog niet volledig
   verwerkt (geen headers, of headers maar nog geen complete geldige body), dan
   start de Atom-fallback alvast. Zo blijft het theoretische feedbudget op elk
   pad 1,5 + 4,5 = 6,0 s. Daar komen cachelatentie, verwerking en (alleen op het
   compatibiliteitspad) de vertaling nog bij; het is geen end-to-endgarantie.
   De naam blijft om bestaande contracttests stabiel te houden. */
const METEO_HEDGE_HEADER_MS = 1500;
const METEO_HEDGE_BYTES = 2000000;
const METEO_FEED_CACHE_TTL_S = 300;
/* Na vijf minuten is een gecachte landfeed niet meer vers, maar tot een kwartier
   oud nog bruikbaar terwijl op de achtergrond een nieuwe wordt opgehaald
   (alleen in de Cloudflare-runtime, waar waitUntil bestaat). */
const METEO_FEED_BRUIKBAAR_S = 900;
/* Een grote landfeed (Spanje: 3,5 MB, ruim 7 s) mag op de achtergrond verder
   downloaden nadat de bezoeker na 4 s al het Atom-antwoord kreeg. */
const METEO_ACHTERGROND_TIMEOUT_MS = 25000;
const FEED_CACHE_VERSIE = "v4"; // v3 miste de voorrang van CAP-vlakken
const FEED_OPGESLAGEN_HEADER = "X-WIW-Feed-Opgeslagen";

/* ---------- landfeed-cache ----------
   Een MeteoAlarm-feed geldt voor een heel land en is soms meer dan 2 MB. De
   route-cache is per coördinaat; zonder deze laag downloadde iedere nieuwe
   coördinaat de volledige landfeed opnieuw. In de Cloudflare-runtime bewaren we
   daarom per feed-URL een kopie in caches.default, met het moment van opslaan.
   Buiten die runtime (Node-tests) bestaat caches niet en blijft het gedrag
   ongewijzigd. Een cachefout valt altijd stil terug op de gewone download. */
function feedCache() {
  try { return (globalThis.caches && globalThis.caches.default) || null; }
  catch (e) { return null; }
}
function feedCacheSleutel(url) {
  return new Request(url + (url.includes("?") ? "&" : "?") + "__wiw_feed_cache=" + FEED_CACHE_VERSIE);
}
/* Geeft { tekst, leeftijdS } of null. Zonder (geldig) opslagmoment geldt de
   kopie als verlopen, zodat hij nooit als vers wordt gebruikt. */
async function leesFeedUitCache(url, nu = Date.now()) {
  const cache = feedCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(feedCacheSleutel(url));
    if (!hit) return null;
    const opgeslagen = Number(hit.headers && hit.headers.get(FEED_OPGESLAGEN_HEADER));
    const leeftijdS = Number.isFinite(opgeslagen) && opgeslagen > 0 && opgeslagen <= nu
      ? (nu - opgeslagen) / 1000 : Infinity;
    if (!(leeftijdS <= METEO_FEED_BRUIKBAAR_S)) return null;
    return { tekst: await hit.text(), leeftijdS };
  } catch (e) { return null; }
}
async function bewaarFeedInCache(url, tekst, contentType, nu = Date.now()) {
  const cache = feedCache();
  if (!cache) return false;
  try {
    await cache.put(feedCacheSleutel(url), new Response(tekst, {
      headers: {
        "Content-Type": contentType || "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=" + METEO_FEED_BRUIKBAAR_S,
        [FEED_OPGESLAGEN_HEADER]: String(nu)
      }
    }));
    return true;
  } catch (e) { return false; }
}

/* ---------- diagnostiek (fase 2a, AP-2a) ----------
   Een fout krijgt een upstream-klasse alleen op de plek waar de bron haar
   veroorzaakt: de fetch zelf, het lezen van de body of het ontleden van de
   brontekst. Elke andere exceptie is een verwerkingsfout (regressie of
   schemawijziging) en wordt nooit als upstream_* aangemerkt. Alleen de
   diagnostiek verandert; het antwoord en de terugval blijven gelijk. */
class UpstreamFout extends Error {
  constructor(klasse, oorzaak) {
    super("upstream " + klasse);
    this.name = "UpstreamFout";
    this.klasse = klasse;
    if (oorzaak !== undefined) this.cause = oorzaak;
  }
}
const isAfbreking = e => Boolean(e && (e.name === "TimeoutError" || e.name === "AbortError"));
/* Het time-outsignaal per response: een body die afbreekt omdat de eigen
   time-out verstreek, is een time-out, ook als de runtime een generieke fout geeft. */
const timeoutSignalen = new WeakMap();
const upstreamTransportFout = (e, signal) =>
  new UpstreamFout(isAfbreking(e) || (signal && signal.aborted) ? "upstream_timeout" : "upstream_netwerk", e);
const klasseVanFout = e => (e instanceof UpstreamFout ? e.klasse : "verwerkingsfout");
const signaalVan = r => (r && typeof r === "object" ? timeoutSignalen.get(r) : undefined);
async function leesUpstreamTekst(r) {
  try { return await r.text(); }
  catch (e) { throw upstreamTransportFout(e, signaalVan(r)); }
}
async function leesUpstreamJson(r) {
  try { return await r.json(); }
  catch (e) { throw (e instanceof SyntaxError ? new UpstreamFout("upstream_ongeldig", e) : upstreamTransportFout(e, signaalVan(r))); }
}
function ontleedUpstreamJson(tekst) {
  try { return JSON.parse(tekst); }
  catch (e) { throw new UpstreamFout("upstream_ongeldig", e); }
}

async function haal(url, accept, timeoutMs = 6000) {
  const signal = AbortSignal.timeout(timeoutMs);
  let r;
  try {
    r = await fetch(url, {
      headers: { "User-Agent": UA, "Accept": accept },
      signal
    });
  } catch (e) { throw upstreamTransportFout(e, signal); }
  if (!r.ok) throw new UpstreamFout("upstream_http_" + (Number.isInteger(r.status) ? r.status : "onbekend"));
  if (r && typeof r === "object") timeoutSignalen.set(r, signal);
  return r;
}

/* ---------- land bepalen ---------- */

async function landCode(lat, lon, meld = () => {}) {
  const gestart = Date.now();
  try {
    // Alleen dit providerafhankelijke pad laadt de gedeelde Nominatim-config.
    // De gebiedsfilterfuncties erboven blijven bewust puur en los uitvoerbaar.
    const { reverseUrl } = require("./nominatim.cjs");
    const r = await haal(reverseUrl(lat, lon, {zoom:3, language:"en"}), "application/json");
    const g = await leesUpstreamJson(r), a = g && g.address || {};
    const code = a.country_code ? String(a.country_code).toUpperCase() : null;
    meld(code ? "ok" : "geen_landcode", Date.now() - gestart);
    return code;
  } catch (e) { meld(klasseVanFout(e), Date.now() - gestart); return null; }
}

/* ---------- National Weather Service ---------- */

/* Laat officiële tekst volledig: juist het laatste deel kan instructies bevatten. */
function waarschuwingTekst(waarde) {
  return String(waarde || "").replace(/\s+/g, " ").trim();
}
function volledigeWaarschuwingTekst(beschrijving, instructie) {
  const tekst=waarschuwingTekst(beschrijving),advies=waarschuwingTekst(instructie);
  if(!tekst)return advies;
  return advies&&!tekst.includes(advies)?tekst+"\n"+advies:tekst;
}

/* De standaardfeed van api.weather.gov bevat naast echte meldingen ook testberichten
   (status "Test", event "Test Message"; op 25 oktober 2026 een van 360), en soms berichten die al zijn vervangen
   of beëindigd. geldendeNws houdt alleen over wat nog voor bezoekers geldt. */
async function viaNWS(lat, lon) {
  const p = lat.toFixed(4) + "," + lon.toFixed(4);
  const r = await haal("https://api.weather.gov/alerts/active?point=" + p,
    "application/geo+json");
  const g = await leesUpstreamJson(r);
  const lijst = [];
  for (const i of geldendeNws((g.features || []).map(f => f.properties || {}))) {
    const kop = i.event || i.headline;
    if (!kop) continue;
    const gebeurtenis = nwsGebeurtenis(i.event);
    const ernst = nwsErnst(i.severity);
    lijst.push({
      titel: String(kop),
      /* Titel en tekst zijn de officiële Engelse brontekst; de Engelse vertaallaag laat ze daarom letterlijk staan. */
      taal: "en-US",
      /* Nederlandse titel alleen bij een zekere vertaling; anders null en toont de site de officiële naam. */
      titelNl: gebeurtenis.titelNl,
      klasse: gebeurtenis.klasse,
      /* Ernst zoals de bron die opgeeft (CAP severity), met Nederlands woord. Geen KNMI-kleurcode. */
      ernstNl: ernst.nl,
      prioriteit: nwsPrioriteit(ernst, gebeurtenis.klasse),
      tekst: volledigeWaarschuwingTekst(i.description, i.instruction),
      tekstIngekort: false,
      /* Zonder bekende ernst geen kleur: de kleur is een afgeleide van de bronernst, nooit een verzonnen niveau. */
      niveau: NIVEAU[i.severity] || null,
      niveauIsOfficieel: false,
      bronErnst: i.severity || null,
      van: i.onset || i.effective || null,
      tot: i.ends || i.expires || null,
      gebied: i.areaDesc || null,
      plaatsSpecifiek: true,
      scope: "punt"
    });
  }
  return lijst;
}

/* ---------- MeteoAlarm ---------- */

/* De huidige MeteoAlarm-feed levert per waarschuwing { alert: { info: [...] } }
   met één info-blok per taal. Kies er één, zodat dezelfde waarschuwing niet
   meervoudig telt: de taal van de bezoeker (Nederlands, of Engels bij ?taal=en),
   anders de andere van die twee, anders het eerste. Zo krijgt een Engelse
   bezoeker de officiële Engelse tekst van de weerdienst en nooit een eigen
   vertaling van een waarschuwing. */
function kiesInfo(infos, voorkeur = "nl") {
  const lijst = (Array.isArray(infos) ? infos : [infos]).filter(Boolean);
  const taal = re => lijst.find(i => re.test(String(i.language || "")));
  const [eerst, dan] = voorkeur === "en" ? [/^en/i, /^nl/i] : [/^nl/i, /^en/i];
  return taal(eerst) || taal(dan) || lijst[0] || null;
}
/* MeteoAlarm-awareness 1 (groen) betekent "geen waarschuwing"; zulke
   blokken staan voor iedere regio in de feed en zijn geen waarschuwing. */
function bewustzijnsniveau(i) {
  const p = [].concat(i && i.parameter || []).find(x => x && /awareness_level/i.test(String(x.valueName || "")));
  const m = /^\s*(\d)/.exec(String(p && p.value || ""));
  return m ? Number(m[1]) : null;
}
/* Kleur en soort van een MeteoAlarm-waarschuwing, zodat de site een landelijke
   melding kan geven als de plaats zelf niet te bepalen is. */
const MA_KLEUR = { 2: "geel", 3: "oranje", 4: "rood" };
const MA_TYPE_NUMMER = { 1: "wind", 2: "sneeuw-ijzel", 3: "onweer", 4: "mist", 5: "hitte", 6: "kou", 7: "kust", 8: "bosbrand", 9: "lawine", 10: "regen", 12: "overstroming", 13: "regen-overstroming" };
const MA_TYPE_NAAM = { "wind": "wind", "snow-ice": "sneeuw-ijzel", "thunderstorm": "onweer", "fog": "mist", "high-temperature": "hitte", "low-temperature": "kou",
  "coastal event": "kust", "coastalevent": "kust", "forest fire": "bosbrand", "forest-fire": "bosbrand", "avalanches": "lawine", "avalanche": "lawine", "rain": "regen",
  "flooding": "overstroming", "flood": "overstroming", "rain-flood": "regen-overstroming" };
/* Kop van een MeteoAlarm-kaart uit de officiële indeling (niveau en soort), in
   elk land en voor elke soort gelijk: "Code geel: wind". De officiële titel
   staat bij veel diensten niet in de taal van de bezoeker (KNMI zet ook in het
   Nederlandse blok "Moderate wind warning"). De tekst eronder blijft altijd de
   officiële tekst. Zonder bekend niveau of soort blijft de officiële titel
   (eigenaar, 4 oktober: keuze A). */
const MA_KOP_SOORT = { "wind": "wind", "sneeuw-ijzel": "sneeuw en ijzel", "onweer": "onweer", "mist": "mist", "hitte": "hitte", "kou": "kou",
  "kust": "kustgevaar", "bosbrand": "bosbrandgevaar", "lawine": "lawinegevaar", "regen": "regen", "overstroming": "overstromingen",
  "regen-overstroming": "regen en overstromingen" };
function maKop(i, officieel) {
  const kleur = MA_KLEUR[bewustzijnsniveau(i)], soort = MA_KOP_SOORT[maType(i)];
  return kleur && soort ? "Code " + kleur + ": " + soort : String(officieel);
}
function maType(i) {
  const p = [].concat(i && i.parameter || []).find(x => x && /awareness_type/i.test(String(x.valueName || "")));
  const m = /^\s*(\d+)/.exec(String(p && p.value || ""));
  return m ? (MA_TYPE_NUMMER[Number(m[1])] || null) : null;
}
function isVerlopen(i, nu) {
  const eind = Date.parse(i && (i.expires || i.ends) || "");
  return Number.isFinite(eind) && eind <= nu;
}

/* ---------- compacte landfeed ----------
   De landfeed bevat alle berichten van de afgelopen dagen, per taal, met veel
   velden die de site niet gebruikt (Spanje: 3,5 MB). In de cache bewaren we
   alleen wat uitCap leest, zodat iedere volgende bezoeker een klein bestand
   leest. Voor elk bericht blijven precies de taalblokken die kiesInfo bij "nl"
   en bij "en" kiest, in de oorspronkelijke volgorde; berichten waarvan die
   blokken alleen "groen" of al verlopen zijn, vallen weg. uitCap geeft op de
   compacte feed daardoor exact hetzelfde als op de volledige. */
/* Behoud alle gekozen officiële teksten in de compacte feed.
   Verwijder alleen overbodige taalblokken en metadata. */
function compactGebied(g) {
  if (!g || typeof g !== "object") return g;
  const uit = {};
  if (g.areaDesc != null) uit.areaDesc = g.areaDesc;
  if (g.polygon != null) uit.polygon = g.polygon;
  if (g.circle != null) uit.circle = g.circle;
  const codes = [].concat(g.geocode || []).filter(c => c && (/^EMMA_ID$/i.test(String(c.valueName || "")) || /^NUTS2:BE\d\d$/i.test(c.valueName + ":" + c.value)));
  if (codes.length) uit.geocode = codes.map(c => ({ valueName: c.valueName, value: c.value }));
  return uit;
}
function compacteInfo(i) {
  const uit = {};
  for (const k of ["language", "event", "headline", "title", "severity", "level", "onset", "effective", "ends", "expires", "areaDesc"])
    if (i[k] != null) uit[k] = i[k];
  for (const k of ["description", "instruction"]) if (i[k] != null) uit[k] = i[k];
  const param = [].concat(i.parameter || []).filter(p => p && (/awareness_(level|type)/i.test(p.valueName) || /^use_polygon_over_geocode$/i.test(p.valueName)));
  if (param.length) uit.parameter = param.map(p => ({ valueName: p.valueName, value: p.value }));
  if (i.area != null) uit.area = Array.isArray(i.area) ? i.area.map(compactGebied) : compactGebied(i.area);
  return uit;
}
/* Laat groepen weg waarvan het bericht is ingetrokken, vervangen of geen waarschuwing voor bezoekers is. Groepen in een
   andere vorm blijven. In de compacte feed staan de velden daarvoor niet meer: die is al ontdaan van zulke berichten. */
function geldendeGroepen(groepen, nu) {
  const alerts = groepen.map(g => g && g.alert).filter(Boolean), geldig = new Set(geldendeCap(alerts, nu));
  return groepen.filter(g => !(g && g.alert) || geldig.has(g.alert));
}
function compacteFeed(json, nu = Date.now()) {
  const groepen = json && (json.warnings || json.features || json.data);
  if (!Array.isArray(groepen)) return json;
  const warnings = [];
  for (const g of geldendeGroepen(groepen, nu)) {
    const alert = g && g.alert && g.alert.info ? g.alert : null;
    if (!alert) { warnings.push(g); continue; }
    const infos = (Array.isArray(alert.info) ? alert.info : [alert.info]).filter(Boolean);
    const gekozen = new Set([kiesInfo(infos, "nl"), kiesInfo(infos, "en")].filter(Boolean));
    const bewaard = infos.filter(i => gekozen.has(i));
    if (!bewaard.some(i => bewustzijnsniveau(i) !== 1 && !isVerlopen(i, nu))) continue;
    warnings.push({ alert: { info: bewaard.map(compacteInfo) } });
  }
  return { warnings };
}

function uitCap(json, lat, lon, nu = Date.now(), voorkeur = "nl") {
  const lijst = [];
  const groepen = json.warnings || json.features || json.data || [];
  for (const g of Array.isArray(groepen) ? geldendeGroepen(groepen, nu) : []) {
    const alert = g && g.alert && g.alert.info ? g.alert : null;
    const info = alert ? kiesInfo(alert.info, voorkeur) : ((g.capData && g.capData.info) || g.info || g.properties || g);
    const items = Array.isArray(info) ? info : [info];
    for (const i of items) {
      if (!i) continue;
      if (bewustzijnsniveau(i) === 1 || isVerlopen(i, nu)) continue;
      const kop = i.event || i.headline || i.title;
      if (!kop) continue;
      const raak = raaktPunt(i, lat, lon);
      if (raak === false) continue;
      lijst.push({
        landelijk: raak === null,
        plaatsSpecifiek: raak === true,
        scope: raak === true ? "gebied" : "land",
        kleur: MA_KLEUR[bewustzijnsniveau(i)] || null,
        type: maType(i),
        titel: maKop(i, kop),
        /* Een categorievertaling is geen vertaling van de vrije officiële tekst. */
        titelIsVertaling: Boolean(MA_KLEUR[bewustzijnsniveau(i)] && MA_KOP_SOORT[maType(i)]),
        tekst: volledigeWaarschuwingTekst(i.description, i.instruction),
        tekstIngekort: false,
        taal: i.language ? String(i.language) : null,
        /* De officiële kleur is awareness_level. severity wijkt soms af: Duitsland geeft oranje met severity Moderate. */
        niveau: MA_KLEUR[bewustzijnsniveau(i)] || NIVEAU[i.severity] || NIVEAU[i.level] || "geel",
        niveauIsOfficieel: true,
        van: i.onset || i.effective || null,
        tot: i.ends || i.expires || null,
        gebied: (i.area && i.area[0] && i.area[0].areaDesc) || i.areaDesc || null
      });
    }
  }
  return lijst;
}

/* De Atom-landfeed noemt gebieden alleen in het Engels ("Flushing", "Hook of Holland"). Voor Nederlandse regio's
   staat de officiële Nederlandse naam bij de regiocode in de MeteoAlarm-metadata, voor Belgische provincies in
   belgie-provincies.cjs; een Nederlandse bezoeker krijgt
   die, net als in de CAP-feed. De feed bevat elk gebied zowel met regiocode als met alleen een polygoon; daarom
   wordt de naam per feed gekoppeld. Zonder bekende of eenduidige code blijft de naam uit de feed. */
function atomNamenNl(items) {
  const namen = new Map();
  for (const { gebied, codes } of items) for (const code of codes) {
    const nl = gebied && /^(NL|BE)/i.test(code) ? regioNaam(code) : null;
    if (nl) namen.set(gebied, namen.has(gebied) && namen.get(gebied) !== nl ? gebied : nl);
  }
  return namen;
}

function uitAtom(xml, nu = Date.now(), voorkeur = "nl") {
  const xmlTekst = waarde => String(waarde || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"}[n]));
  const gebiedVan = e => xmlTekst((e.match(/<cap:areaDesc>([\s\S]*?)<\/cap:areaDesc>/) || [])[1]).trim() || null;
  const codesVan = e => [...e.matchAll(/<valueName>\s*(?:EMMA_ID|NUTS2)\s*<\/valueName>\s*<value>([\s\S]*?)<\/value>/gi)].map(m => xmlTekst(m[1]).trim());
  const lijst = [], items = xml.split("<entry").slice(1);
  const namenNl = voorkeur === "en" ? new Map() : atomNamenNl(items.map(e => ({ gebied: gebiedVan(e), codes: codesVan(e) })));
  for (const e of items) {
    const t = (e.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1];
    const s = (e.match(/<summary[^>]*>([\s\S]*?)<\/summary>/) || [])[1];
    if (!t) continue;
    const eind = Date.parse(xmlTekst((e.match(/<cap:expires>([\s\S]*?)<\/cap:expires>/) || [])[1]));
    if (Number.isFinite(eind) && eind <= nu) continue;
    const kenmerk = naam => xmlTekst((e.match(new RegExp("<cap:" + naam + ">([\\s\\S]*?)</cap:" + naam + ">")) || [])[1]);
    if (!isMeldingVoorBezoekers(kenmerk("status"), kenmerk("message_type"))) continue;
    const kop = /^(Yellow|Orange|Red)\s+(.+?)\s+Warning\b/i.exec(xmlTekst(t).trim());
    const gebiedAtom = gebiedVan(e);
    lijst.push({
      landelijk: true,
      plaatsSpecifiek: false,
      ingang: xmlTekst((e.match(/<cap:onset>([\s\S]*?)<\/cap:onset>/) || [])[1]).trim() || null,
      scope: "land",
      titel: xmlTekst(t).trim(),
      tekst: waarschuwingTekst(xmlTekst(s)),
      niveau: /rood|red/i.test(t) ? "rood" : /oranje|orange/i.test(t) ? "oranje" : "geel",
      niveauIsOfficieel: true,
      kleur: kop ? ({ yellow: "geel", orange: "oranje", red: "rood" })[kop[1].toLowerCase()] : null,
      type: kop ? (MA_TYPE_NAAM[kop[2].toLowerCase()] || null) : null,
      van: null, tot: Number.isFinite(eind) ? new Date(eind).toISOString() : null, gebied: namenNl.get(gebiedAtom) || gebiedAtom
    });
  }
  return lijst;
}
/* Groen is geen waarschuwing. België trekt een waarschuwing in met een groene Update, die in de landfeed blijft staan tot
   hij verloopt. */
const waarschuwingenUitAtom = (xml, nu, voorkeur) => uitAtom(xml, nu, voorkeur).filter(w => !/^Green\b/i.test(w.titel));

/* Moment (ms) waarop deze isolate een achtergrondverversing per feed startte.
   Bewust alleen een getal: een lopende download (promise) delen tussen
   aanvragen is in Cloudflare Workers niet betrouwbaar. Binnen de
   achtergrondtijdslimiet start dezelfde isolate geen tweede verversing. */
const verversingGestart = new Map();

/* Alleen metadata per vaste feed-URL, omdat Cloudflare I/O niet tussen
   aanvragen gedeeld kan worden. Volgorde is die van de downloadstart. */
const primaireOpslag = new Map();
let compatVolgnummer = 0;
async function bewaarPrimaireFeed(url, tekst, contentType, volgnummer, deadline) {
  const resterend = deadline - Date.now();
  if (resterend <= 0) return "opslag_timeout";
  const toestand = primaireOpslag.get(url) || { nieuwste: 0, bezig: false };
  if (volgnummer < toestand.nieuwste) return "opslag_ouder";
  toestand.nieuwste = volgnummer;
  primaireOpslag.set(url, toestand);
  if (toestand.bezig) return "opslag_bezig";
  toestand.bezig = true;

  // Cache.put biedt geen annulering. Begrens het wachten, maar geef de sleutel
  // pas vrij bij echte afwikkeling zodat een late write geen nieuwere write inhaalt.
  const opslag = bewaarFeedInCache(url, tekst, contentType).then(ok => {
    toestand.bezig = false;
    return ok ? "opgeslagen" : "opslag_fout";
  });
  let timer;
  try {
    return await Promise.race([opslag, new Promise(klaar => {
      timer = setTimeout(() => klaar("opslag_timeout"), resterend);
    })]);
  } finally { clearTimeout(timer); }
}

async function viaMeteoAlarm(slug, lat, lon, voorkeur = "nl", opties = {}) {
  // De compatibiliteitsfeed blijft altijd leidend: alleen die bevat bruikbare
  // gebiedsinformatie. Grote of traag startende feeds krijgen wel een hedged
  // Atom-fallback, zodat een mislukte compatibiliteitsdownload niet daarna nog
  // eens volledig seriëel op de landfeed hoeft te wachten.
  const compat = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-" + slug;
  const atom = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-" + slug;
  /* waitUntil bestaat alleen in de Cloudflare-runtime. Daar mag een download
     langer doorlopen dan de bezoeker wacht; zonder waitUntil blijft alles
     binnen de aanvraag en breekt een te trage download af zoals voorheen. */
  const wacht = typeof opties.waitUntil === "function" ? opties.waitUntil : null;
  /* Diagnostiek (AP-2a): alleen vaste uitkomstcodes, nooit foutteksten of URL's.
     diag wordt door de handler op het moment van het antwoord gekopieerd; wat
     daarna nog afrondt, gaat naar het achtergrondrecord. */
  const diag = opties.diag || {};
  const achtergrond = typeof opties.achtergrond === "function" ? opties.achtergrond : () => {};
  let atomBelofte = null;
  /* Landfeed → afzonderlijke berichten → plaats. Deelt de tijdslimiet van de landfeed (tot = eindmoment).
     null betekent: een lege lijst zou onbewezen zijn. Wat niet kon worden opgehaald of gecontroleerd, blijft als
     landelijke melding staan, zodat de site nooit "geen waarschuwing" uit een onvolledige set afleidt. */
  const landIso = LOSSE_MELDINGEN.get(slug);
  const metLosseMeldingen = async (tekst, tot) => {
    const gestart = Date.now(), geladen = new Map(), uitCache = new Set();
    const haalTekst = async url => {
      const gecachet = feedCache() ? await leesFeedUitCache(url) : null;
      if (gecachet) { uitCache.add(url); return gecachet.tekst; }
      const rest = tot - Date.now();
      if (rest <= 0) throw new UpstreamFout("upstream_timeout");
      return leesUpstreamTekst(await haal(url, "*/*", rest));
    };
    /* Een bericht krijgt bij iedere wijziging een nieuwe link; een kopie van hooguit een kwartier volstaat. */
    const bewaar = async (url, xml) => {
      if (uitCache.has(url)) return;
      const opslag = bewaarFeedInCache(url, xml, "text/xml; charset=utf-8");
      if (wacht) wacht(opslag); else await opslag;
    };
    const is404 = e => e instanceof UpstreamFout && /^upstream_http_4(04|10)$/.test(e.klasse);
    const regioBekend = c => typeof regioBevat === "function" && regioBevat(c, lat, lon) !== null;
    const middelen = { haalTekst, regioBekend, is404, bewaar };
    let feed = landfeed.leesLandfeed(tekst, slug, landIso);
    let ronde = await landfeed.laadMeldingen(feed.meldingen, geladen, middelen);
    if (ronde.verdwenen && tot - Date.now() > 0) {
      /* 404: het bericht is na het ophalen van de landfeed vervangen of ingetrokken. Eén keer de actuele feed lezen. */
      try {
        const verse = await leesUpstreamTekst(await haal(atom, "*/*", tot - Date.now()));
        const nieuw = landfeed.leesLandfeed(verse, slug, landIso);
        if (/<feed(?:\s|>)/i.test(verse) && nieuw.volledig) {
          await bewaarFeedInCache(atom, verse, "application/atom+xml; charset=utf-8");
          feed = nieuw;
          ronde = await landfeed.laadMeldingen(feed.meldingen, geladen, middelen);
        }
      } catch (e) { if (!(e instanceof UpstreamFout)) throw e; }
    }
    const alerts = feed.meldingen.filter(m => geladen.has(m.url)).map(m => geladen.get(m.url));
    const lijst = uitCap({ warnings: landfeed.geldendeAlerts(alerts).map(alert => ({ alert })) }, lat, lon, Date.now(), voorkeur);
    /* Per ontbrekend bericht minstens één niet te plaatsen melding, ook als het feeditem zelf onleesbaar is. */
    const open = [...ronde.mislukt.map(m => m.items), ...feed.los.map(i => [i])];
    for (const items of open) {
      const uitFeed = waarschuwingenUitAtom("<feed>" + items.join("") + "</feed>", Date.now(), voorkeur);
      lijst.push(...(uitFeed.length ? uitFeed : [{ landelijk: true, plaatsSpecifiek: false, scope: "land", titel: "", tekst: "", niveau: null, kleur: null, type: null, van: null, tot: null, gebied: null }]));
    }
    const totaal = alerts.length + open.length;
    if (totaal) achtergrond("losse_meldingen", (open.length ? "deels_" : "volledig_") + alerts.length + "_van_" + totaal, Date.now() - gestart);
    if (!feed.volledig && !lijst.length) return null;
    const volledig = feed.volledig && !open.length;
    return { bron: atom, lijst, plaatsSpecifiek: alerts.length > 0, onvolledig: !volledig };
  };
  const startAtom = () => {
    if (!atomBelofte) atomBelofte = (async () => {
      const gestart = Date.now();
      diag.atom = "lopend";
      const klaar = uitkomst => { diag.atom = uitkomst; diag.atom_ms = Date.now() - gestart; };
      try {
        const gecachet = feedCache() ? await leesFeedUitCache(atom) : null;
        if (gecachet && gecachet.leeftijdS <= METEO_FEED_CACHE_TTL_S && /<feed(?:\s|>)/i.test(gecachet.tekst)) {
          const uit = landIso ? await metLosseMeldingen(gecachet.tekst, gestart + METEO_ATOM_TIMEOUT_MS)
            : { bron: atom, lijst: waarschuwingenUitAtom(gecachet.tekst, Date.now(), voorkeur), plaatsSpecifiek: false };
          klaar(uit ? "cache" : "upstream_ongeldig");
          return uit;
        }
        const r = await haal(atom, "*/*", METEO_ATOM_TIMEOUT_MS);
        const tekst = await leesUpstreamTekst(r);
        if (/<feed(?:\s|>)/i.test(tekst)) {
          if (!landIso || landfeed.leesLandfeed(tekst, slug, landIso).volledig)
            await bewaarFeedInCache(atom, tekst, "application/atom+xml; charset=utf-8");
          const uit = landIso ? await metLosseMeldingen(tekst, gestart + METEO_ATOM_TIMEOUT_MS)
            : { bron: atom, lijst: waarschuwingenUitAtom(tekst, Date.now(), voorkeur), plaatsSpecifiek: false };
          klaar(uit ? "ok" : "upstream_ongeldig");
          return uit;
        }
        klaar("upstream_ongeldig");
      } catch (e) { klaar(klasseVanFout(e)); }
      return null;
    })();
    return atomBelofte;
  };

  /* Geeft de compacte feed en, bij waitUntil, de afzonderlijke cache-opslag. */
  let compatVerwerkt = false;
  let volledigheidsHedge = null;
  const stopHedge = () => {
    compatVerwerkt = true;
    if (volledigheidsHedge !== null) clearTimeout(volledigheidsHedge);
    volledigheidsHedge = null;
  };
  /* melding(uitkomst, ms) krijgt precies één keer de afloop van deze download. */
  const downloadCompat = (timeoutMs, hedge, melding) => {
    const gestart = Date.now();
    const volgnummer = wacht ? ++compatVolgnummer : 0;
    const meld = uitkomst => { try { melding(uitkomst, Date.now() - gestart); } catch (e) {} };
    return (async () => {
      const r = await haal(compat, "application/json", timeoutMs);
      if (hedge) {
        const lengteTekst = r.headers && typeof r.headers.get === "function"
          ? r.headers.get("content-length") : null;
        const lengte = Number(lengteTekst);
        if (Number.isFinite(lengte) && lengte > METEO_HEDGE_BYTES) void startAtom();
      }
      const tekst = await leesUpstreamTekst(r);
      const kop = tekst.trim().charAt(0);
      if (kop !== "{" && kop !== "[") { meld("upstream_ongeldig"); return null; }
      const compact = compacteFeed(ontleedUpstreamJson(tekst));
      const cacheTekst = JSON.stringify(compact);
      const contentType = "application/json; charset=utf-8";
      let opslag;
      if (!wacht) {
        await bewaarFeedInCache(compat, cacheTekst, contentType);
      } else if (feedCache()) {
        const opslagGestart = Date.now();
        opslag = bewaarPrimaireFeed(compat, cacheTekst, contentType, volgnummer, gestart + timeoutMs)
          .then(uitkomst => achtergrond("compat_cache_opslag", uitkomst, Date.now() - opslagGestart))
          .catch(() => {});
      }
      meld("ok");
      return { json: compact, opslag };
    })().catch(e => { meld(klasseVanFout(e)); return null; });
  };
  const resultaat = json => ({ bron: compat, lijst: uitCap(json, lat, lon, Date.now(), voorkeur), plaatsSpecifiek: true });

  /* Zonder cache geen extra await: de hedged Atom-start blijft dan exact even vroeg.
     Een kopie ouder dan vijf minuten gebruiken we alleen als er op de
     achtergrond meteen een nieuwe wordt opgehaald. */
  const gecachetCompat = feedCache() ? await leesFeedUitCache(compat) : null;
  if (gecachetCompat) {
    diag.feedcache = gecachetCompat.leeftijdS <= METEO_FEED_CACHE_TTL_S ? "vers" : (wacht ? "stale" : "te_oud");
    diag.feedcache_leeftijd_s = gecachetCompat.leeftijdS;
  } else if (feedCache()) {
    diag.feedcache = "mis";
  }
  if (gecachetCompat && (gecachetCompat.leeftijdS <= METEO_FEED_CACHE_TTL_S || wacht)) {
    try {
      const uit = resultaat(JSON.parse(gecachetCompat.tekst));
      const nu = Date.now();
      if (gecachetCompat.leeftijdS > METEO_FEED_CACHE_TTL_S
          && !(nu - (verversingGestart.get(compat) || 0) < METEO_ACHTERGROND_TIMEOUT_MS)) {
        verversingGestart.set(compat, nu);
        wacht(downloadCompat(METEO_ACHTERGROND_TIMEOUT_MS, false,
          (uitkomst, ms) => achtergrond("feedcache_verversing", uitkomst, ms)).then(uit => uit?.opslag));
      }
      diag.pad = diag.feedcache === "vers" ? "feedcache_vers" : "feedcache_stale";
      return uit;
    } catch (e) {
      // Eigen opgeslagen kopie of eigen verwerking: nooit een upstreamfout.
      diag.feedcache = "verwerkingsfout";
    }
  }

  /* Headers alleen zijn geen bewijs dat de feed op tijd compleet is: ook bij een
     body die na snelle headers blijft hangen of ongeldig blijkt, loopt Atom dan
     al. startAtom is gememoïseerd: hooguit één Atom-download per aanvraag. */
  volledigheidsHedge = setTimeout(() => {
    if (!compatVerwerkt) void startAtom();
  }, METEO_HEDGE_HEADER_MS);
  /* Na een verloren race hoort de afloop van de doorlopende download niet meer
     bij dit antwoord maar bij het achtergrondrecord. */
  let compatAfgekapt = false;
  const compatGestart = Date.now();
  diag.compat = "lopend";
  const meldCompat = (uitkomst, ms) => {
    if (compatAfgekapt) achtergrond("compat_doorloop", uitkomst, ms);
    else { diag.compat = uitkomst; diag.compat_ms = ms; }
  };
  try {
    const download = downloadCompat(wacht ? METEO_ACHTERGROND_TIMEOUT_MS : METEO_COMPAT_TIMEOUT_MS, true, meldCompat)
      .then(uit => { stopHedge(); return uit; });
    let primair = null;
    if (wacht) {
      /* De bezoeker wacht hooguit METEO_COMPAT_TIMEOUT_MS; daarna krijgt hij het
         Atom-antwoord en loopt de download door, zodat de volgende bezoeker de
         plaats-specifieke feed uit de cache krijgt. */
      const TE_LAAT = {};
      let klok = null;
      const uitkomst = await Promise.race([download, new Promise(klaar => { klok = setTimeout(() => { compatAfgekapt = true; klaar(TE_LAAT); }, METEO_COMPAT_TIMEOUT_MS); })]);
      clearTimeout(klok);
      if (uitkomst === TE_LAAT) {
        diag.compat = "upstream_te_laat";
        diag.compat_ms = Date.now() - compatGestart;
        wacht(download.then(uit => uit?.opslag));
      } else {
        primair = uitkomst;
        if (primair?.opslag) wacht(primair.opslag);
      }
    } else {
      primair = await download;
    }
    if (primair) {
      const uit = resultaat(primair.json);
      diag.pad = "compat";
      return uit;
    }
  } catch (e) {
    // In dit blok doet niets een upstreamaanroep: elke exceptie is intern.
    diag.compat = "verwerkingsfout";
  } finally {
    stopHedge();
  }

  // Atom blijft uitsluitend fallback: ook wanneer de hedge al liep, wordt een
  // geldige compatibiliteitsresponse hierboven altijd als eerste gebruikt.
  const uitAtomPad = await startAtom();
  diag.pad = uitAtomPad ? "atom" : "geen";
  return uitAtomPad;
}

/* Landelijke samenvatting voor tussenstap C: actieve waarschuwingen die niet aan
   de gekozen plaats te koppelen zijn. Hoogste kleur eerst, per kleur en soort
   maximaal drie gebieden, hooguit twee regels. */
const LAND_NL = { AD:"Andorra", AT:"Oostenrijk", BE:"België", BA:"Bosnië en Herzegovina", BG:"Bulgarije", HR:"Kroatië", CY:"Cyprus", CZ:"Tsjechië",
  DK:"Denemarken", EE:"Estland", FI:"Finland", FR:"Frankrijk", DE:"Duitsland", GR:"Griekenland", HU:"Hongarije", IS:"IJsland", IE:"Ierland", IL:"Israël",
  IT:"Italië", LV:"Letland", LT:"Litouwen", LU:"Luxemburg", MT:"Malta", MD:"Moldavië", ME:"Montenegro", NL:"Nederland", MK:"Noord-Macedonië", NO:"Noorwegen",
  PL:"Polen", PT:"Portugal", RO:"Roemenië", RS:"Servië", SK:"Slowakije", SI:"Slovenië", ES:"Spanje", SE:"Zweden", CH:"Zwitserland", UA:"Oekraïne", GB:"het Verenigd Koninkrijk" };
const KLEUR_RANG = { rood: 3, oranje: 2, geel: 1 };
function eldersSamenvatting(lijst, land, nu = Date.now()) {
  const groepen = new Map();
  for (const w of Array.isArray(lijst) ? lijst : []) {
    if (!w || w.plaatsSpecifiek === true || !KLEUR_RANG[w.kleur] || !w.type) continue;
    /* Een aangekondigde melding krijgt een eigen groep met begintijd en wordt nooit bij "geldt nu" geteld. */
    const ingang = w.ingang || w.van, straks = Date.parse(ingang || "") > nu ? new Date(ingang).toISOString() : null;
    const sleutel = w.kleur + "|" + w.type + "|" + (straks || "");
    if (!groepen.has(sleutel)) groepen.set(sleutel, { kleur: w.kleur, type: w.type, straks, gebieden: new Set() });
    if (w.gebied) groepen.get(sleutel).gebieden.add(String(w.gebied).trim());
  }
  if (!groepen.size) return null;
  const lijstGroepen = [...groepen.values()]
    .sort((a, b) => KLEUR_RANG[b.kleur] - KLEUR_RANG[a.kleur] || Number(Boolean(a.straks)) - Number(Boolean(b.straks)) || b.gebieden.size - a.gebieden.size)
    .slice(0, 2)
    .map(g => {
      const alle = [...g.gebieden].sort((a, b) => a.localeCompare(b, "nl"));
      return Object.assign({ kleur: g.kleur, type: g.type, gebieden: alle.slice(0, 3), meer: Math.max(0, alle.length - 3) }, g.straks ? { vanaf: g.straks } : {});
    });
  return { land, landNaam: LAND_NL[land] || null, groepen: lijstGroepen };
}

/* ---------- diagnostiek per antwoord (AP-2a/AP-2b) ----------
   Eén pad en één klasse per antwoord, plus de uitkomst van iedere bron die is
   geprobeerd. Alle waarden komen uit vaste lijsten: geen coördinaten, IP,
   foutteksten of URL's. Een ontbrekende of onbekende klasse geldt nooit als
   gezond ("onbekend"). Logrecords zijn alleen live zichtbaar (Cloudflare
   Pages bewaart Functions-logs niet); de responseheader is per antwoord
   opvraagbaar en reist bij een edge-cache-HIT mee met het opgeslagen antwoord. */
const DIAGNOSE_HEADER = "X-WIW-Waarschuwing-Pad";
const DIAGNOSE_BRONNEN = ["compat", "atom", "feedcache", "nws", "nominatim"];
const GELDIG_PAD = ["compat", "feedcache_vers", "feedcache_stale", "nws", "geen_bron"];
const isFoutKlasse = u => typeof u === "string" && (u.startsWith("upstream_") || u === "verwerkingsfout");

function diagnoseKlasse(d) {
  if (!d || typeof d.pad !== "string") return "onbekend";
  if (d.pad === "intern") return "verwerkingsfout";
  if (d.pad === "geen_geldige_locatie" || d.pad === "methode_niet_toegestaan") return "client";
  if (DIAGNOSE_BRONNEN.some(b => d[b] === "verwerkingsfout")) return "verwerkingsfout";
  if (GELDIG_PAD.includes(d.pad)) return "ok";
  // Alleen de primaire bron bepaalt waarom de fallback (of niets) is gebruikt.
  if (d.pad === "atom") return isFoutKlasse(d.compat) ? d.compat : "onbekend";
  if (d.pad === "geen") {
    const fout = [d.nws, d.compat, d.atom].find(isFoutKlasse);
    return fout || "onbekend";
  }
  if (d.pad === "land_onbekend") {
    if (isFoutKlasse(d.nominatim)) return d.nominatim;
    return d.nominatim === "geen_landcode" ? "ok" : "onbekend";
  }
  return "onbekend";
}

function diagnoseHeader(d) {
  const delen = [typeof d.pad === "string" ? d.pad : "onbekend", "klasse=" + (d.klasse || diagnoseKlasse(d))];
  for (const b of DIAGNOSE_BRONNEN) if (d[b]) delen.push(b + "=" + d[b]);
  if (d.land_herkomst) delen.push("land=" + d.land_herkomst);
  return delen.join("; ");
}

const heleMs = v => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : null);
function diagnoseSnapshot(d, land, gestartOp, nu = Date.now()) {
  const pad = typeof d.pad === "string" ? d.pad : "onbekend";
  const snapshot = {
    pad,
    klasse: diagnoseKlasse(Object.assign({}, d, { pad })),
    land: /^[A-Z]{2}$/.test(String(land || "")) ? land : null,
    land_herkomst: d.land_herkomst || null,
    compat: d.compat || null, compat_ms: heleMs(d.compat_ms),
    atom: d.atom || null, atom_ms: heleMs(d.atom_ms),
    feedcache: d.feedcache || null, feedcache_leeftijd_s: heleMs(d.feedcache_leeftijd_s),
    nws: d.nws || null, nws_ms: heleMs(d.nws_ms),
    nominatim: d.nominatim || null, nominatim_ms: heleMs(d.nominatim_ms),
    totaal_ms: heleMs(nu - gestartOp)
  };
  snapshot.header = diagnoseHeader(snapshot);
  return Object.freeze(snapshot);
}

/* Gebruikt door de API-laag wanneer na de handler alsnog een interne fout
   optreedt (503): de bronuitkomsten blijven zichtbaar, pad en klasse niet. */
function interneFoutSnapshot(eerder) {
  const basis = Object.assign({}, eerder || {}, { pad: "intern", klasse: "verwerkingsfout" });
  basis.header = diagnoseHeader(basis);
  return Object.freeze(basis);
}

const BRON_RECORD_VELDEN = ["pad", "klasse", "land", "land_herkomst", "compat", "compat_ms", "atom", "atom_ms",
  "feedcache", "feedcache_leeftijd_s", "nws", "nws_ms", "nominatim", "nominatim_ms", "totaal_ms"];
function bronRecord(snapshot, requestId, status) {
  const record = { event: "wiw_waarschuwing_bron", route: "waarschuwingen", request_id: String(requestId || ""), status: Number(status) || 0 };
  for (const veld of BRON_RECORD_VELDEN) record[veld] = snapshot && snapshot[veld] != null ? snapshot[veld] : null;
  if (!record.pad) record.pad = "onbekend";
  if (!record.klasse) record.klasse = "onbekend";
  return Object.freeze(record);
}
function achtergrondRecord(requestId, land, soort, uitkomst, duurMs) {
  return Object.freeze({
    event: "wiw_waarschuwing_achtergrond", route: "waarschuwingen", request_id: String(requestId || ""),
    land: /^[A-Z]{2}$/.test(String(land || "")) ? land : null,
    soort: String(soort), uitkomst: String(uitkomst || "onbekend"), duur_ms: heleMs(duurMs)
  });
}
function schrijfDiagnoseLog(record) {
  try { console.log(record); } catch (e) {}
}

/* ---------- afhandeling ---------- */

module.exports = async function handler(req, res) {
  const gestartOp = Date.now();
  const diag = {};
  let code = null;
  /* Zet de header en geeft de momentopname door vlak vóór het antwoord, zodat
     een download die daarna afrondt dit antwoord niet meer verandert. */
  const antwoord = body => {
    const snapshot = diagnoseSnapshot(diag, code, gestartOp);
    res.setHeader(DIAGNOSE_HEADER, snapshot.header);
    if (typeof req.opDiagnose === "function") { try { req.opDiagnose(snapshot); } catch (e) {} }
    return res.status(200).json(body);
  };
  res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=1800");

  const q = req.query || {};
  const leesCoord = v => v == null || String(v).trim() === "" ? NaN : Number(v);
  const lat = leesCoord(q.lat);
  const lon = leesCoord(q.lon);
  if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    diag.pad = "geen_geldige_locatie";
    return antwoord({ bron: null, dekking: false, lijst: [], reden: "geen geldige locatie" });
  }

  const meegegevenLand=/^[A-Za-z]{2}$/.test(String(q.land||""))?String(q.land).toUpperCase():null;
  code=meegegevenLand;
  if(meegegevenLand)diag.land_herkomst="query";
  let landOpgevraagd=false;
  const bepaalLand=async()=>{
    if(code)return code;
    if(landOpgevraagd)return null;
    landOpgevraagd=true;
    code=await landCode(lat,lon,(uitkomst,ms)=>{
      diag.nominatim=uitkomst;diag.nominatim_ms=ms;
      diag.land_herkomst=uitkomst==="ok"?"nominatim":uitkomst==="geen_landcode"?"nominatim_geen_land":"nominatim_fout";
    });
    return code;
  };

  /* De NWS-rechthoeken zijn alleen een snelle kandidaatfilter en overlappen
     landsgrenzen. NWS mag daarom pas worden gekozen nadat de landcode bevestigt
     dat het punt in de VS of een door NWS bediend territorium ligt. Ontbreekt
     land= (bijv. eerste GPS-load), dan bepalen we die eerst. Mislukt dat, dan
     falen waarschuwingen gesloten in plaats van Canada/Mexico als NWS-dekking
     te markeren. */
  if (inNWS(lat, lon)) {
    await bepaalLand();
    if (isNWSLandCode(code)) {
      const nwsGestart = Date.now();
      try {
        const lijst = await viaNWS(lat, lon);
        diag.nws = "ok"; diag.nws_ms = Date.now() - nwsGestart; diag.pad = "nws";
        return antwoord({
          bron: "National Weather Service", dekking: true, lijst, plaatsSpecifiek: true, land: code
        });
      } catch (e) {
        diag.nws = klasseVanFout(e); diag.nws_ms = Date.now() - nwsGestart; diag.pad = "geen";
        return antwoord({ bron: "National Weather Service", dekking: false, lijst: [], reden: "bron onbereikbaar", land: code });
      }
    }
  }

  await bepaalLand();
  const slug = code ? METEOALARM[code] : null;
  if (slug) {
    const landVoorLog = code;
    const achtergrond = (soort, uitkomst, ms) =>
      schrijfDiagnoseLog(achtergrondRecord(req.requestId, landVoorLog, soort, uitkomst, ms));
    const uit = await viaMeteoAlarm(slug, lat, lon, String(q.taal || "") === "en" ? "en" : "nl", { waitUntil: req.waitUntil, diag, achtergrond });
    if (uit) {
      /* Een onvolledige set kan over een halve minuut compleet zijn: net zo kort bewaren als een onbereikbare bron. */
      if (uit.onvolledig) res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=30");
      /* Alleen waarschuwingen die niet aan de plaats te koppelen zijn. Een
         waarschuwing die aantoonbaar elders geldt, telt niet mee: de app toont
         alleen wat voor deze plaats geldt (eigenaar, 4 oktober). */
      const elders = eldersSamenvatting(uit.lijst, code);
      return antwoord(Object.assign({
        bron: "MeteoAlarm " + slug, dekking: true, lijst: uit.lijst, land: code,
        plaatsSpecifiek: uit.plaatsSpecifiek
      }, uit.onvolledig ? { onvolledig: true } : {}, elders ? { elders } : {}));
    }
    return antwoord({ bron: "MeteoAlarm " + slug, dekking: false, lijst: [], reden: "bron onbereikbaar", land: code });
  }

  diag.pad = code ? "geen_bron" : "land_onbekend";
  return antwoord({
    bron: null, dekking: false, lijst: [],
    reden: code ? ("geen waarschuwingsbron voor " + code) : "land onbekend", land: code
  });
};

/* Pure gebiedshelpers voor regressietests; geen extra runtimepad in productie. */
module.exports._intern = { NWS_GEBIED, NWS_LANDCODES, inLengtegraadBereik, inNWS, isNWSLandCode, METEO_FEED_CACHE_TTL_S, METEO_FEED_BRUIKBAAR_S, eldersSamenvatting, uitAtom, uitCap, kiesInfo, compacteFeed,
  UpstreamFout, klasseVanFout, DIAGNOSE_HEADER, diagnoseKlasse, diagnoseHeader, diagnoseSnapshot, interneFoutSnapshot, bronRecord, achtergrondRecord, BRON_RECORD_VELDEN };
import neerslagRegister from "./neerslag-provider-registry.cjs";
import { valideerWaarschuwingDiagnose } from "./waarschuwing-diagnose.mjs";
import { geldigeCoordinaat, heeftLocatieQuery, leesLocatieQuery } from "./locatie-api-query.mjs";

const CACHE_SCHEMA = "v2";
const FORECAST_CACHE_SCHEMA = "v1";
const CACHE_HEADER = "X-WIW-Edge-Cache";
const REQUEST_ID_HEADER = "X-WIW-Request-ID";
/* Diagnose van de waarschuwingsroute (AP-2b). Wordt bewust mee opgeslagen:
   bij een HIT beschrijft hij de oorspronkelijke berekening. */
const WAARSCHUWING_PAD_HEADER = "X-WIW-Waarschuwing-Pad";
/* Beide server-fallbacks van /api/forecast leveren hetzelfde genormaliseerde
   contract. Visual Crossing is de eerste keuze; zonder deze provider in de set
   ging iedere Visual Crossing-response als BYPASS opnieuw naar de betaalde API. */
const FORECAST_PROVIDERS = new Set(["visualcrossing", "weatherapi"]);

const ROUTES = Object.freeze({
  plaatsnaam: Object.freeze({
    coordDecimals: 4,
    cachebaar(body) {
      return Boolean(body && body.bron === "viaNominatim" && !body.reden);
    }
  }),
  forecast: Object.freeze({
    coordDecimals: 3,
    cachebaar(body) {
      return Boolean(
        body
        && FORECAST_PROVIDERS.has(body.provider)
        && !body.reden
        && body.current
        && body.hourly
        && Array.isArray(body.hourly.time)
        && body.hourly.time.length >= 7 * 23
        && body.daily
        && Array.isArray(body.daily.time)
        && body.daily.time.length === 7
        && volledigeForecastDekking(body.hourly.time, body.daily.time)
      );
    }
  }),
  neerslag: Object.freeze({
    coordDecimals: 5,
    /* Punten in hetzelfde KNMI-radarvak delen exact dezelfde data en dus één
       cache-entry; buiten KNMI blijft het punt ongewijzigd. */
    canoniekPunt: (lat, lon, land) => neerslagRegister.canoniekNeerslagPunt({ lat, lon, land }),
    cachebaar(body) {
      if (!body) return false;
      if (body.beschikbaar === true && body.provider === "knmi") return true;
      return body.beschikbaar === false && body.provider == null
        && body.reden === "geen actuele neerslagprovider voor deze locatie";
    }
  }),
  waarschuwingen: Object.freeze({
    schema: "v3", // Voorrang van CAP-vlakken boven regiocodes.
    coordDecimals: null,
    /* Engelse bezoekers krijgen de officiële Engelse tekst: eigen cache-entry. */
    cachebaar(body) {
      if (!body) return false;
      if (body.dekking === true) return true;
      return body.dekking === false && body.bron == null
        && typeof body.reden === "string"
        && body.reden.startsWith("geen waarschuwingsbron voor ");
    }
  })
});

function volledigeForecastDekking(uren, dagen) {
  return dagen.every(dag => {
    const aantal = uren.filter(uur => typeof uur === "string" && uur.startsWith(`${dag}T`)).length;
    return aantal >= 23 && aantal <= 25;
  });
}

function canoniekGetal(waarde, decimalen) {
  const n = Number(waarde);
  if (!Number.isFinite(n)) return null;
  if (decimalen == null) return String(Object.is(n, -0) ? 0 : n);
  return n.toFixed(decimalen);
}

function leesForecastQuery(url) {
  const lat = url.searchParams.get("lat");
  const lon = url.searchParams.get("lon");
  if (!lat?.trim() || !lon?.trim() || !geldigeCoordinaat(Number(lat), Number(lon))) return null;
  return { lat: Number(lat), lon: Number(lon) };
}

export function canoniekeCacheUrl(request, routeNaam) {
  const url = new URL(request.url);
  const query = heeftLocatieQuery(routeNaam) ? leesLocatieQuery(url, routeNaam) : leesForecastQuery(url);
  return sleutelVoorLocatie(url, routeNaam, query);
}

function sleutelVoorLocatie(url, routeNaam, query) {
  const config = ROUTES[routeNaam];
  if (!config || !query) return null;
  const { lat, lon, land, taal } = query;
  const punt = config.canoniekPunt ? config.canoniekPunt(lat, lon, land) : { lat, lon };
  if (!punt || !geldigeCoordinaat(punt.lat, punt.lon)) return null;

  const sleutel = new URL(url.origin + url.pathname);
  sleutel.searchParams.set("__wiw_cache", routeNaam === "forecast" ? FORECAST_CACHE_SCHEMA : (config.schema || CACHE_SCHEMA));
  sleutel.searchParams.set("lat", canoniekGetal(punt.lat, config.coordDecimals));
  sleutel.searchParams.set("lon", canoniekGetal(punt.lon, config.coordDecimals));
  if (land) sleutel.searchParams.set("land", land);
  if (routeNaam === "waarschuwingen" && taal === "en") sleutel.searchParams.set("taal", "en");
  return sleutel.toString();
}

function explicieteBypass(request) {
  if (String(request.method || "GET").toUpperCase() !== "GET") return true;
  if (request.headers.get("authorization") || request.headers.get("cookie")) return true;
  const cc = String(request.headers.get("cache-control") || "").toLowerCase();
  const pragma = String(request.headers.get("pragma") || "").toLowerCase();
  return /(?:^|,)\s*(?:no-cache|no-store)\b/.test(cc) || pragma.includes("no-cache");
}

function edgeTtl(response) {
  const bron = response.headers.get("cloudflare-cdn-cache-control")
    || response.headers.get("cache-control") || "";
  const match = /(?:^|,)\s*s-maxage=(\d+)/i.exec(bron);
  const ttl = match ? Number(match[1]) : 0;
  return Number.isFinite(ttl) && ttl > 0 ? Math.min(ttl, 86400) : 0;
}

async function leesJson(response) {
  try { return await response.clone().json(); }
  catch { return null; }
}

async function responseCachebaar(routeNaam, response) {
  const config = ROUTES[routeNaam];
  if (!config || response.status !== 200) return false;
  if (!/application\/json/i.test(response.headers.get("content-type") || "")) return false;
  return config.cachebaar(await leesJson(response));
}

function nieuwRequestId() {
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  } catch {}
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function klokNu() {
  try {
    if (globalThis.performance && typeof globalThis.performance.now === "function") return globalThis.performance.now();
  } catch {}
  return Date.now();
}

function observabilityRecord(routeNaam, request, response, cacheStatus, gestartOp, requestId, eindOp = klokNu(), diagnose) {
  const duur = Math.max(0, Math.round(Number(eindOp) - Number(gestartOp)));
  return Object.freeze({
    event: "wiw_api_request",
    route: String(routeNaam || "onbekend"),
    method: String(request && request.method || "GET").toUpperCase(),
    status: Number(response && response.status || 0),
    edge_cache: String(cacheStatus || "BYPASS"),
    duration_ms: Number.isFinite(duur) ? duur : 0,
    request_id: String(requestId || ""),
    ...(routeNaam === "waarschuwingen" ? { waarschuwing_pad: (diagnose || leesWaarschuwingDiagnose(response)).log } : {})
  });
}

/* Alleen de vaste tokens uit de header; ontbreekt hij, dan "onbekend" en nooit gezond. */
function leesWaarschuwingDiagnose(response) {
  let waarde = null;
  try { waarde = response && response.headers ? response.headers.get(WAARSCHUWING_PAD_HEADER) : null; } catch {}
  return valideerWaarschuwingDiagnose(waarde);
}

function waarschuwingPad(response) {
  return leesWaarschuwingDiagnose(response).log;
}

function schrijfObservability(record) {
  try { console.log(record); }
  catch {}
}

function logCacheFout(routeNaam, operation, error) {
  try {
    console.warn({
      event: "wiw_edge_cache_error",
      route: String(routeNaam || "onbekend"),
      operation: String(operation || "onbekend"),
      error_name: String(error && error.name || "Error")
    });
  } catch {}
}

function metCacheStatus(response, status, requestId) {
  const headers = new Headers(response.headers);
  headers.set(CACHE_HEADER, status);
  headers.set(REQUEST_ID_HEADER, requestId);
  if (status === "HIT") headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function cacheOps(context) {
  if (context && context.cache && typeof context.cache.match === "function") return context.cache;
  try {
    if (globalThis.caches && globalThis.caches.default) return globalThis.caches.default;
  } catch {}
  return null;
}

export async function metEdgeCache(context, routeNaam, maakResponse) {
  const request = context && context.request;
  const gestartOp = klokNu();
  const requestId = nieuwRequestId();
  const afgerond = (response, status) => {
    // Valideer vóór normalisatie: het log behoudt ontbrekend versus ongeldig.
    const diagnose = routeNaam === "waarschuwingen" ? leesWaarschuwingDiagnose(response) : undefined;
    const uit = metCacheStatus(response, status, requestId);
    if (diagnose) uit.headers.set(WAARSCHUWING_PAD_HEADER, diagnose.header);
    schrijfObservability(observabilityRecord(routeNaam, request, uit, status, gestartOp, requestId, klokNu(), diagnose));
    return uit;
  };

  const url = request ? new URL(request.url) : null;
  const query = url && heeftLocatieQuery(routeNaam) ? leesLocatieQuery(url, routeNaam) : undefined;
  const ophalen = () => maakResponse(requestId, query);

  if (!request || query === null || explicieteBypass(request)) return afgerond(await ophalen(), "BYPASS");

  const keyUrl = sleutelVoorLocatie(url, routeNaam, query ?? leesForecastQuery(url));
  const cache = cacheOps(context);
  if (!keyUrl || !cache) return afgerond(await ophalen(), "BYPASS");

  const key = new Request(keyUrl, { method: "GET" });
  try {
    const hit = await cache.match(key);
    if (hit) return afgerond(hit, "HIT");
  } catch (error) {
    logCacheFout(routeNaam, "match", error);
    return afgerond(await ophalen(), "BYPASS");
  }

  const response = await ophalen();
  const ttl = edgeTtl(response);
  if (!(ttl > 0 && await responseCachebaar(routeNaam, response))) return afgerond(response, "BYPASS");

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", `public, max-age=${ttl}`);
  headers.delete(CACHE_HEADER);
  headers.delete(REQUEST_ID_HEADER);
  const kopie = new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });

  /* De observability-header is bewijs, geen intentie. Een MISS wordt daarom pas
     teruggegeven nadat caches.default.put werkelijk is voltooid. Mislukt de
     write, dan blijft de API-response gewoon bruikbaar maar rapporteren we
     BYPASS zodat een cachepoging nooit als succesvolle opslag wordt verkocht. */
  try {
    await cache.put(key, kopie);
  } catch (error) {
    logCacheFout(routeNaam, "put", error);
    return afgerond(response, "BYPASS");
  }
  return afgerond(response, "MISS");
}

export const _intern = Object.freeze({
  CACHE_HEADER,
  REQUEST_ID_HEADER,
  CACHE_SCHEMA,
  ROUTES,
  volledigeForecastDekking,
  canoniekGetal,
  geldigeCoordinaat,
  explicieteBypass,
  edgeTtl,
  responseCachebaar,
  nieuwRequestId,
  observabilityRecord,
  WAARSCHUWING_PAD_HEADER,
  waarschuwingPad
});

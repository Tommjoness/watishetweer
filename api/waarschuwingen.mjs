import { leesLocatieQuery } from "../lib/locatie-api-query.mjs";
import legacyHandler from "../lib/waarschuwingen.cjs";
import scopeModule from "../lib/waarschuwing-scope.cjs";
import vertalingModule from "../lib/waarschuwing-vertaling.cjs";

const { alleenPlaatsgebonden } = scopeModule;
const { vertaalWaarschuwingen } = vertalingModule;
const { DIAGNOSE_HEADER, bronRecord, interneFoutSnapshot } = legacyHandler._intern;

/* AP-2b: één gestructureerd record per berekend antwoord, met dezelfde
   request-ID als wiw_api_request. Alleen live zichtbaar; niet persistent. */
function logBron(snapshot, requestId, status) {
  try { console.log(bronRecord(snapshot, requestId, status)); } catch {}
}

function methodeNietToegestaan(requestId) {
  const snapshot = Object.freeze({ pad: "methode_niet_toegestaan", klasse: "client", header: "methode_niet_toegestaan; klasse=client" });
  logBron(snapshot, requestId, 405);
  const headers = new Headers({
    "Allow": "GET, HEAD",
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json; charset=utf-8",
    [DIAGNOSE_HEADER]: snapshot.header
  });
  return new Response(JSON.stringify({ bron: null, dekking: false, lijst: [], reden: "methode niet toegestaan" }), {
    status: 405,
    headers
  });
}

export default {
  /* ctx (Cloudflare) geeft waitUntil: een grote MeteoAlarm-landfeed mag dan na
     het antwoord verder downloaden en in de cache komen. */
  async fetch(request, env, ctx, locatieQuery, requestId) {
    const method = String(request.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") return methodeNietToegestaan(requestId);

    const query = (locatieQuery === undefined
      ? leesLocatieQuery(new URL(request.url), "waarschuwingen")
      : locatieQuery) || {};
    let statusCode = 200;
    let body = null;
    let gedegradeerd = false;
    let diagnose = null;
    const headers = new Headers();
    const response = {
      setHeader(name, value) { headers.set(name, String(value)); },
      status(code) { statusCode = Number(code); return response; },
      json(value) { body = value; return response; }
    };

    try {
      const waitUntil = ctx && typeof ctx.waitUntil === "function" ? belofte => ctx.waitUntil(belofte) : undefined;
      await legacyHandler({ query, waitUntil, requestId, opDiagnose: snapshot => { diagnose = snapshot; } }, response);
      body = alleenPlaatsgebonden(body);
      /* HEAD retourneert geen inhoud en mag daarom nooit vertaalkosten veroorzaken. */
      if(method==="GET") body = await vertaalWaarschuwingen(body,env,{taal:query.taal});
    } catch (error) {
      console.error("[api/waarschuwingen] onverwachte serverfout", error);
      statusCode = 503;
      body = { bron: null, dekking: false, lijst: [], reden: "waarschuwingsservice tijdelijk niet beschikbaar" };
      diagnose = interneFoutSnapshot(diagnose);
    }

    if (body && body.reden === "geen geldige locatie") statusCode = 400;

    if (body && body.dekking === false && (body.reden === "bron onbereikbaar" || body.reden === "land onbekend")) {
      console.warn("[api/waarschuwingen] provider tijdelijk gedegradeerd:", body.bron || body.reden);
      gedegradeerd = true;
    }

    const internCache = headers.get("Cache-Control");
    if (statusCode >= 400) {
      headers.delete("Cloudflare-CDN-Cache-Control");
      headers.set("Cache-Control", "private, no-store");
    } else if (gedegradeerd) {
      headers.set("Cloudflare-CDN-Cache-Control", "s-maxage=30, stale-while-revalidate=30");
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    } else if (internCache) {
      headers.set("Cloudflare-CDN-Cache-Control", internCache);
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    }

    /* Zonder momentopname van de handler is de klasse onbekend, nooit "ok". */
    headers.set(DIAGNOSE_HEADER, diagnose ? diagnose.header : "onbekend; klasse=onbekend");
    logBron(diagnose, requestId, statusCode);

    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(method === "HEAD" ? null : JSON.stringify(body), { status: statusCode, headers });
  }
};

import { valideerWaarschuwingDiagnose, ONBEKENDE_DIAGNOSE } from "../lib/waarschuwing-diagnose.mjs";

export const EPOCH = "ap2c-response-v2";
export const UUR = 60 * 60 * 1000;
export const JOB_MS = 22 * 60 * 1000;
export const REQUEST_MS = 10000;
export const METADATA_MAX = 12;
export const HEROBSERVATIE_MS = 60000;
export const UITKOMSTEN = ["healthy", "upstream", "hard", "unknown"];
export const MARKER = "AP2c v2 ";
export const PROTOCOL_FILES = [
  ".github/workflows/production-smoke.yml", "lib/waarschuwing-diagnose.mjs",
  "scripts/production-smoke.js", "scripts/waarschuwing-responscontrole.mjs",
  "scripts/waarschuwing-historie.mjs", "scripts/waarschuwing-monitor.mjs",
  "docs/meteoalarm/pr3-protocol.md"
];

// Contractassertions worden door de bestaande smoke geleverd. Geen ruwe inhoud
// of fouttekst overnemen: uitsluitend vaste codes verlaten deze classifier.
export function classificeer(resultaat, contract) {
  try { contract(resultaat); } catch { return { uitkomst: "hard", code: "responscontract", cache: "onbekend" }; }
  const waarde = resultaat.response.headers.get("x-wiw-waarschuwing-pad");
  const geldig = valideerWaarschuwingDiagnose(waarde);
  if (geldig.log === "onbekend" || geldig.log === "ongeldig" || geldig.header === ONBEKENDE_DIAGNOSE) {
    return { uitkomst: "unknown", code: "diagnostiek_onbekend", cache: "onbekend" };
  }
  const [pad, ...velden] = waarde.split(";").map(v => v.trim());
  const d = Object.fromEntries(velden.map(v => v.split("=")));
  const cache = ["feedcache_vers", "feedcache_stale"].includes(pad) ? pad : "geen_feedcache";
  if (d.klasse === "verwerkingsfout") return { uitkomst: "hard", code: "verwerkingsfout", cache };
  // Deze sensor vraagt expliciet NL; een op zichzelf geldige diagnose voor een
  // andere route/landselectie is hier geen bewijs van een gezonde respons.
  const body = JSON.parse(resultaat.text);
  // Geldig neutraal scopeantwoord (lib/waarschuwing-scope.cjs): de bron is bereikbaar, maar geen
  // enkele kaart is bewezen plaatsgebonden. Het telt uitsluitend buiten pad "geen" (daar blijft alleen
  // "bron onbereikbaar" geldig) en alleen met precies deze vier bodykenmerken. Dit is
  // responsgezondheid, geen bewijs van plaatsgebonden dekking.
  const neutraalScope = body.dekking === false && body.reden === "geen plaats-specifieke dekking"
    && Array.isArray(body.lijst) && body.lijst.length === 0 && body.plaatsSpecifiek === false;
  if (d.land !== "query" || !["compat", "feedcache_vers", "feedcache_stale", "atom", "geen"].includes(pad)
      || body.bron !== "MeteoAlarm netherlands"
      || (pad === "geen" ? body.dekking !== false || body.lijst.length !== 0 || body.reden !== "bron onbereikbaar"
        : !neutraalScope && (body.dekking !== true || Object.hasOwn(body, "reden")))) {
    return { uitkomst: "hard", code: "diagnose_body_contract", cache };
  }
  if (d.klasse.startsWith("upstream_")) return { uitkomst: "upstream", code: d.klasse, cache };
  if (d.klasse !== "ok") return { uitkomst: "unknown", code: "diagnostiek_onbekend", cache };
  return { uitkomst: "healthy", code: "ok", cache,
    nevenWaarschuwing: Object.values(d).some(v => v.startsWith("upstream_")) };
}

export async function observeer({ haal, contract, nu = Date.now, slaap = ms => new Promise(r => setTimeout(r, ms)),
  deadline, reserveMs = (METADATA_MAX - 1) * REQUEST_MS, publiceer = () => {} }) {
  const samples = [];
  const result = () => ({ epoch: EPOCH, compleet: true, uitkomst: samples.at(-1).uitkomst,
    samples, gemetenOp: nu(), waarschuwing: samples.some(s => s.uitkomst === "upstream" || s.nevenWaarschuwing) });
  for (let i = 0; i < 3; i++) {
    if (i > 0) {
      // Reserveer alle nog benodigde herobservaties en publieke metadata. Geen
      // verkorte wachttijd, onbegrensde job of gefingeerd compleet meetvenster.
      if (nu() + (3 - i) * (HEROBSERVATIE_MS + REQUEST_MS) + reserveMs >= deadline) {
        const r = { epoch: EPOCH, compleet: false, uitkomst: "unknown", samples,
          gemetenOp: nu(), waarschuwing: true };
        publiceer(r); return r;
      }
      await slaap(HEROBSERVATIE_MS);
    }
    let sample;
    if (nu() + REQUEST_MS + reserveMs >= deadline) {
      const r = { epoch: EPOCH, compleet: false, uitkomst: "unknown", samples,
        gemetenOp: nu(), waarschuwing: samples.length > 0 };
      publiceer(r); return r;
    }
    try { sample = classificeer(await haal(), contract); }
    catch { sample = { uitkomst: "hard", code: "respons_onbereikbaar", cache: "onbekend" }; }
    samples.push(sample);
    if (["hard", "unknown"].includes(sample.uitkomst) || (i === 0 && sample.uitkomst === "healthy")) {
      const r = result(); publiceer(r); return r;
    }
    if (i === 2) { const r = result(); publiceer(r); return r; }
  }
}

export function valideerResultaat(r) {
  return r && r.epoch === EPOCH && typeof r.compleet === "boolean" && UITKOMSTEN.includes(r.uitkomst)
    && Number.isSafeInteger(r.gemetenOp) && typeof r.waarschuwing === "boolean"
    && Array.isArray(r.samples) && r.samples.length >= (r.compleet ? 1 : 0) && r.samples.length <= 3
    && r.samples.every(s => s && UITKOMSTEN.includes(s.uitkomst)
      && /^(ok|responscontract|respons_onbereikbaar|diagnose_body_contract|verwerkingsfout|diagnostiek_onbekend|upstream_(timeout|netwerk|ongeldig|te_laat|http_[1345][0-9]{2}))$/.test(s.code)
      && ["onbekend", "geen_feedcache", "feedcache_vers", "feedcache_stale"].includes(s.cache)
      && (s.uitkomst === "healthy" ? s.code === "ok" : s.uitkomst === "upstream" ? s.code.startsWith("upstream_")
        : s.uitkomst === "unknown" ? s.code === "diagnostiek_onbekend"
          : ["responscontract", "respons_onbereikbaar", "diagnose_body_contract", "verwerkingsfout"].includes(s.code)))
    && r.waarschuwing === r.samples.some(s => s.uitkomst === "upstream" || s.nevenWaarschuwing === true)
    && (!r.compleet ? r.uitkomst === "unknown" : r.uitkomst === r.samples.at(-1).uitkomst
      && (r.samples.length === 1 || r.samples[0].uitkomst === "upstream")
      && !r.samples.slice(0, -1).some(s => ["hard", "unknown"].includes(s.uitkomst))
      && (r.uitkomst !== "upstream" || r.samples.length === 3)
      && (r.uitkomst !== "healthy" || [1, 3].includes(r.samples.length)));
}

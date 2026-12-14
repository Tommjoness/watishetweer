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

const upstream = code => typeof code === "string" && /^upstream_(timeout|netwerk|ongeldig|te_laat|http_[1345][0-9]{2})$/.test(code);
const hardeCodes = ["responscontract", "respons_onbereikbaar", "diagnose_body_contract", "verwerkingsfout"];
const cachePaden = ["feedcache_vers", "feedcache_stale"];
const scopeDekking = ["gerapporteerd_plaatsspecifiek", "gerapporteerd_niet_plaatsspecifiek",
  "gerapporteerd_scope_onbekend", "neutraal_geen_plaatsspecifieke_dekking"];

function foutSample(uitkomst, code, cache = "onbekend") {
  return { uitkomst, code, cache, pad: "onbekend", primair: "onbekend", terugval: "onbekend",
    dekking: "onbekend", nevenWaarschuwing: false, duurMs: null };
}

// Contractassertions worden door de bestaande smoke geleverd. Geen ruwe inhoud
// of fouttekst overnemen: uitsluitend vaste codes verlaten deze classifier.
export function classificeer(resultaat, contract) {
  try { contract(resultaat); } catch { return foutSample("hard", "responscontract"); }
  const waarde = resultaat.response.headers.get("x-wiw-waarschuwing-pad");
  const geldig = valideerWaarschuwingDiagnose(waarde);
  if (geldig.log === "onbekend" || geldig.log === "ongeldig" || geldig.header === ONBEKENDE_DIAGNOSE) {
    return foutSample("unknown", "diagnostiek_onbekend");
  }
  const [pad, ...velden] = waarde.split(";").map(v => v.trim());
  const d = Object.fromEntries(velden.map(v => v.split("=")));
  const cache = ["feedcache_vers", "feedcache_stale"].includes(pad) ? pad : "geen_feedcache";
  if (d.klasse === "verwerkingsfout") return foutSample("hard", "verwerkingsfout", cache);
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
      || (pad === "geen" ? d.nws !== undefined || !upstream(d.compat) || !upstream(d.atom) || body.dekking !== false || body.lijst.length !== 0 || body.reden !== "bron onbereikbaar"
        : !neutraalScope && (body.dekking !== true || Object.hasOwn(body, "reden")))) {
    return foutSample("hard", "diagnose_body_contract", cache);
  }
  const gedegradeerd = upstream(d.klasse);
  if (!gedegradeerd && d.klasse !== "ok") return foutSample("unknown", "diagnostiek_onbekend");
  const dekking = pad === "geen" ? "bron_onbereikbaar" : neutraalScope ? "neutraal_geen_plaatsspecifieke_dekking"
    : body.plaatsSpecifiek === true ? "gerapporteerd_plaatsspecifiek"
      : body.plaatsSpecifiek === false ? "gerapporteerd_niet_plaatsspecifiek" : "gerapporteerd_scope_onbekend";
  const terugval = pad === "atom" ? (d.atom === "cache" ? "atom_cache" : "atom_ok")
    : pad === "geen" ? "totale_uitval" : cachePaden.includes(pad) ? pad : "geen";
  return { uitkomst: gedegradeerd ? "upstream" : "healthy", code: d.klasse, cache, pad,
    primair: d.compat ?? "onbekend", terugval, dekking,
    nevenWaarschuwing: !gedegradeerd && Object.values(d).some(upstream), duurMs: null };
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
        gemetenOp: nu(), waarschuwing: samples.some(s => s.uitkomst === "upstream" || s.nevenWaarschuwing) };
      publiceer(r); return r;
    }
    const begin = nu();
    try { sample = classificeer(await haal(), contract); }
    catch { sample = foutSample("hard", "respons_onbereikbaar"); }
    const duur = nu() - begin;
    if (geldigeDuur(duur)) sample.duurMs = duur;
    samples.push(sample);
    if (["hard", "unknown"].includes(sample.uitkomst) || (i === 0 && sample.uitkomst === "healthy")) {
      const r = result(); publiceer(r); return r;
    }
    if (i === 2) { const r = result(); publiceer(r); return r; }
  }
}

const resultaatVelden = ["epoch", "compleet", "uitkomst", "gemetenOp", "waarschuwing", "samples"];
const sampleVelden = ["uitkomst", "code", "cache", "pad", "primair", "terugval", "dekking", "nevenWaarschuwing", "duurMs"];
const gesloten = (r, velden) => r && typeof r === "object" && !Array.isArray(r)
  && Object.keys(r).length === velden.length && velden.every(v => Object.hasOwn(r, v));
const geldigeDuur = n => Number.isSafeInteger(n) && n >= 0 && n <= 60000;

function valideerSample(s) {
  if (!gesloten(s, sampleVelden) || typeof s.nevenWaarschuwing !== "boolean"
    || !(s.duurMs === null || geldigeDuur(s.duurMs))) return false;
  const {uitkomst, code, pad, primair, terugval, dekking, cache, nevenWaarschuwing} = s;
  if (uitkomst === "hard" || uitkomst === "unknown") {
    const cacheGeldig = ["verwerkingsfout", "diagnose_body_contract"].includes(code)
      ? ["geen_feedcache", ...cachePaden].includes(cache) : cache === "onbekend";
    return (uitkomst === "hard" ? hardeCodes.includes(code) : code === "diagnostiek_onbekend")
      && cacheGeldig && pad === "onbekend" && primair === "onbekend" && terugval === "onbekend"
      && dekking === "onbekend" && !nevenWaarschuwing;
  }
  if (cache !== (cachePaden.includes(pad) ? pad : "geen_feedcache")) return false;
  if (uitkomst === "healthy") {
    return code === "ok" && scopeDekking.includes(dekking)
      && (pad === "compat" ? primair === "ok" && terugval === "geen"
        : cachePaden.includes(pad) && primair === "onbekend" && terugval === pad && !nevenWaarschuwing);
  }
  return uitkomst === "upstream" && upstream(code) && primair === code && !nevenWaarschuwing
    && (pad === "atom" ? ["atom_ok", "atom_cache"].includes(terugval) && scopeDekking.includes(dekking)
      : pad === "geen" && terugval === "totale_uitval" && dekking === "bron_onbereikbaar");
}

export function valideerResultaat(r) {
  return gesloten(r, resultaatVelden) && r.epoch === EPOCH && typeof r.compleet === "boolean" && UITKOMSTEN.includes(r.uitkomst)
    && Number.isSafeInteger(r.gemetenOp) && r.gemetenOp >= 0 && r.gemetenOp <= 8640000000000000
    && typeof r.waarschuwing === "boolean"
    && Array.isArray(r.samples) && r.samples.length >= (r.compleet ? 1 : 0) && r.samples.length <= 3
    && Object.keys(r.samples).length === r.samples.length && Array.from(r.samples).every(valideerSample)
    && r.waarschuwing === r.samples.some(s => s.uitkomst === "upstream" || s.nevenWaarschuwing)
    && (!r.compleet ? r.uitkomst === "unknown" && r.samples.length < 3
      && (r.samples.length === 0 || r.samples[0].uitkomst === "upstream")
      && r.samples.every(s => s.uitkomst === "upstream" || s.uitkomst === "healthy")
      : r.uitkomst === r.samples.at(-1).uitkomst
      && (r.samples.length === 1 || r.samples[0].uitkomst === "upstream")
      && !r.samples.slice(0, -1).some(s => ["hard", "unknown"].includes(s.uitkomst))
      && (r.uitkomst !== "upstream" || r.samples.length === 3)
      && (r.uitkomst !== "healthy" || [1, 3].includes(r.samples.length)));
}

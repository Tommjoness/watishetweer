import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { EPOCH, JOB_MS, REQUEST_MS, PROTOCOL_FILES, valideerResultaat } from "./waarschuwing-responscontrole.mjs";
import { controleerMetadataToken, publiekeApi, contextControle, beoordeelHistorie, tijd, ProtocolFout, REPO, REPO_ID } from "./waarschuwing-historie.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN_ENV = "AP2C_GITHUB_TOKEN";
const git = args => {
  const env = { ...process.env };
  delete env[TOKEN_ENV];
  delete env.GITHUB_TOKEN;
  return execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
};
const bestand = naam => path.join(process.env.RUNNER_TEMP, `ap2c-${naam}.json`);
export const INIT_CODES = Object.freeze(["INIT_OK", "INIT_TOKEN_CONFIG", "INIT_GIT_PROVENANCE", "INIT_METADATA_TRANSPORT",
  "INIT_METADATA_HTTP_403", "INIT_METADATA_HTTP_429", "INIT_METADATA_HTTP_OTHER", "INIT_QUOTA_FORMAT",
  "INIT_QUOTA_INSUFFICIENT", "INIT_REQUEST_BUDGET", "INIT_METADATA_JSON", "INIT_METADATA_SIZE",
  "INIT_RUN_IDENTITY", "INIT_LOCAL_PROVENANCE", "INIT_CONTEXT_IDENTITY", "INIT_TIME",
  "INIT_CONTEXT_PERSIST", "INIT_RECORD_PERSIST", "INIT_INTERNAL"]);
const initVelden = ["epoch", "koppeling", "code", "afgerond", "pogingen", "ontvangen", "geldig", "quotum403", "retryAfter403"];
class InitRegistratieFout extends Error {}
function initKoppeling(env) {
  const keys = ["GITHUB_REPOSITORY", "GITHUB_REPOSITORY_ID", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT",
    "GITHUB_SHA", "GITHUB_EVENT_NAME", "GITHUB_REF"];
  if (!keys.every(k => typeof env[k] === "string") || env.GITHUB_REPOSITORY !== REPO
    || env.GITHUB_REPOSITORY_ID !== String(REPO_ID)
    || !["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"].every(k => /^[1-9]\d*$/.test(env[k]) && Number.isSafeInteger(Number(env[k])))
    || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || !env.GITHUB_REF.startsWith("refs/heads/")
    || !["push", "schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)) throw new ProtocolFout("context_identiteit");
  // Geen branchnaam of andere vrije tekst in het diagnostiekrecord of de summary.
  return createHash("sha256").update(JSON.stringify(keys.map(k => env[k]))).digest("hex");
}
function initFout(e, fase) {
  if (e instanceof InitRegistratieFout) return "INIT_RECORD_PERSIST";
  if (fase === "git") return "INIT_GIT_PROVENANCE";
  if (fase === "context_schrijven") return "INIT_CONTEXT_PERSIST";
  const codes = { metadata_token_config: "INIT_TOKEN_CONFIG", metadata_transport: "INIT_METADATA_TRANSPORT", metadata_http_403: "INIT_METADATA_HTTP_403",
    metadata_http_429: "INIT_METADATA_HTTP_429", metadata_quota_vorm: "INIT_QUOTA_FORMAT",
    metadata_quota: "INIT_QUOTA_FORMAT", metadata_quota_onvoldoende: "INIT_QUOTA_INSUFFICIENT",
    metadata_budget: "INIT_REQUEST_BUDGET", metadata_json: "INIT_METADATA_JSON", metadata_omvang: "INIT_METADATA_SIZE",
    run_identiteit: "INIT_RUN_IDENTITY", lokale_provenance: "INIT_LOCAL_PROVENANCE",
    context_identiteit: "INIT_CONTEXT_IDENTITY", tijd_ongeldig: "INIT_TIME", start_actualiteit: "INIT_TIME" };
  if (e instanceof ProtocolFout) return Object.hasOwn(codes, e.message) ? codes[e.message]
    : (/^metadata_http_\d{3}$/.test(e.message) ? "INIT_METADATA_HTTP_OTHER" : "INIT_INTERNAL");
  return "INIT_INTERNAL";
}
export function valideerInit(record, env = process.env) {
  try {
    if (!record || Object.keys(record).sort().join() !== [...initVelden].sort().join()
      || record.epoch !== EPOCH || record.koppeling !== initKoppeling(env) || record.afgerond !== true
      || !INIT_CODES.includes(record.code)
      || !["onbekend", "core_nul"].includes(record.quotum403)
      || !["onbekend", "aanwezig"].includes(record.retryAfter403)
      || (record.code !== "INIT_METADATA_HTTP_403" && (record.quotum403 !== "onbekend" || record.retryAfter403 !== "onbekend"))
      || ![record.pogingen, record.ontvangen, record.geldig].every(n => Number.isInteger(n) && n >= 0 && n <= 1)
      || record.geldig > record.ontvangen || record.ontvangen > record.pogingen) return false;
    if (record.code === "INIT_OK" && [record.pogingen, record.ontvangen, record.geldig].some(n => n !== 1)) return false;
    const telling = [record.pogingen, record.ontvangen, record.geldig].join("");
    const vormen = { INIT_TOKEN_CONFIG: ["000"], INIT_GIT_PROVENANCE: ["000"], INIT_METADATA_TRANSPORT: ["100", "110"],
      INIT_METADATA_HTTP_403: ["110"], INIT_METADATA_HTTP_429: ["110"], INIT_METADATA_HTTP_OTHER: ["110"],
      INIT_QUOTA_FORMAT: ["110"], INIT_QUOTA_INSUFFICIENT: ["110"], INIT_REQUEST_BUDGET: ["000"],
      INIT_METADATA_JSON: ["110"], INIT_METADATA_SIZE: ["110"], INIT_RUN_IDENTITY: ["110"],
      INIT_LOCAL_PROVENANCE: ["110"], INIT_CONTEXT_IDENTITY: ["000", "110"], INIT_TIME: ["110"],
      INIT_CONTEXT_PERSIST: ["111"] };
    if (vormen[record.code] && !vormen[record.code].includes(telling)) return false;
    return true;
  } catch { return false; }
}
export function controleerStart(record, context, env = process.env) {
  const betrouwbaar = valideerInit(record, env)
    && (record.code !== "INIT_OK" || env.MONITOR_INIT_UITKOMST === "success");
  let code = betrouwbaar ? record.code : "INIT_RECORD_ONBETROUWBAAR";
  try {
    if (!betrouwbaar || code !== "INIT_OK" || !context || context.epoch !== EPOCH || context.metadataAantal !== 1
      || context.deadline !== tijd(context.run.run_started_at) + JOB_MS) throw new Error();
    contextControle(context.run, env, context.lokaal);
  } catch {
    context = undefined;
    if (code === "INIT_OK") code = "INIT_CONTEXT_ONBETROUWBAAR";
  }
  return { context, betrouwbaar, code, record: betrouwbaar ? record : undefined };
}
function schrijfJson(pad, waarde) {
  fs.writeFileSync(pad + ".tmp", JSON.stringify(waarde));
  fs.renameSync(pad + ".tmp", pad);
}
export function leesInit(pad) {
  try {
    const info = fs.lstatSync(pad);
    if (!info.isFile() || info.size > 1024) return;
    const tekst = fs.readFileSync(pad, "utf8"), record = JSON.parse(tekst);
    // Alleen de canonieke eigen schrijver: ook dubbele JSON-sleutels zijn ongeldig.
    if (Buffer.byteLength(tekst) <= 1024 && tekst === JSON.stringify(record)) return record;
  } catch {}
}
export async function initialiseer({ env = process.env, token = env[TOKEN_ENV], provenance = lokaleProvenance, apiFactory = publiekeApi,
  schrijfInit = r => schrijfJson(bestand("init"), r), schrijfContext = c => schrijfJson(bestand("context"), c), nu = Date.now } = {}) {
  let record = { epoch: EPOCH, koppeling: "", code: "INIT_INTERNAL", afgerond: false, pogingen: 0, ontvangen: 0, geldig: 0,
    quotum403: "onbekend", retryAfter403: "onbekend" };
  let api, context, fase = "identiteit", code = "INIT_INTERNAL", vastgelegd = false;
  const bewaar = () => {
    if (api) Object.assign(record, { pogingen: api.aantal, ontvangen: api.ontvangen, geldig: context ? api.geldig : 0 });
    try { schrijfInit({ ...record }); } catch { throw new InitRegistratieFout(); }
  };
  try {
    record.koppeling = initKoppeling(env);
    bewaar();
    controleerMetadataToken(token);
    api = apiFactory({ token, bijPoging: bewaar });
    fase = "git";
    const lokaal = provenance();
    fase = "context";
    context = await begin({ env, api, lokaal, nu });
    fase = "context_schrijven";
    schrijfContext(context);
    code = "INIT_OK";
  } catch (e) { code = initFout(e, fase); }
  finally {
    record.code = code; record.afgerond = true;
    if (code === "INIT_METADATA_HTTP_403") Object.assign(record, api?.aanwijzingen403);
    try { bewaar(); vastgelegd = valideerInit(record, env); } catch { code = "INIT_RECORD_PERSIST"; }
  }
  return { ok: code === "INIT_OK" && vastgelegd, code, record: vastgelegd ? record : undefined };
}
export function lokaleProvenance() {
  return { sha: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]),
    blobs: Object.fromEntries(PROTOCOL_FILES.map(p => [p, git(["rev-parse", `HEAD:${p}`])])) };
}
export async function begin({ env = process.env, api = publiekeApi({ token: env[TOKEN_ENV] }), lokaal = lokaleProvenance(), nu = Date.now } = {}) {
  const run = (await api.get(`/actions/runs/${Number(env.GITHUB_RUN_ID)}`)).data;
  const bijdrage = contextControle(run, env, lokaal);
  const deadline = tijd(run.run_started_at) + JOB_MS;
  if (tijd(run.created_at) > nu() || deadline <= nu() + REQUEST_MS) throw new ProtocolFout("start_actualiteit");
  return { epoch: EPOCH, run, bijdrage, lokaal, deadline, metadataAantal: api.aantal };
}
export async function afronden({ context, resultaat, env = process.env, api, nu = Date.now }) {
  let compleet = false, uitkomst = "unknown", bijdrage = false;
  let oordeel = { rood: true, status: "monitor_onbekend", code: "observatie_ontbreekt", reeks: null };
  try {
    if (!context || context.epoch !== EPOCH || context.metadataAantal !== 1
      || context.deadline !== tijd(context.run.run_started_at) + JOB_MS || !valideerResultaat(resultaat)) throw new Error("resultaat");
    bijdrage = contextControle(context.run, env, context.lokaal);
    if (nu() < resultaat.gemetenOp || resultaat.gemetenOp < tijd(context.run.run_started_at)
      || nu() >= context.deadline) throw new Error("resultaat_tijd");
    compleet = resultaat.compleet;
    uitkomst = resultaat.uitkomst;
    if (!compleet || ["hard", "unknown"].includes(uitkomst)) {
      oordeel = { rood: true, status: "monitor_onbekend", code: "respons_rood", reeks: null };
    } else if (uitkomst === "healthy" && !["MONITOR_INIT_UITKOMST", "MONITOR_SHA_UITKOMST",
      "MONITOR_COLLECTOR_UITKOMST", "MONITOR_SITEMAP_UITKOMST"].every(k => env[k] === "success")) {
      compleet = false;
      oordeel = { rood: true, status: "monitor_onbekend", code: "hard_contract_voor_herstel", reeks: null };
    } else if (bijdrage) {
      oordeel = await beoordeelHistorie({ api, run: context.run, resultaat, lokaal: context.lokaal, nu });
      if (!oordeel.publiceerbaar) compleet = false;
    } else {
      oordeel = { rood: false, status: "alleen_responswaarneming", code: "geen_historische_bijdrage", reeks: null };
    }
  } catch { compleet = false; uitkomst = "unknown"; }
  return { compleet, uitkomst, bijdrage, oordeel };
}
export function rapport(r, resultaat, context, api, initialisatie) {
  const samples = valideerResultaat(resultaat) ? resultaat.samples : [];
  const tekst = ["### MeteoAlarm periodieke responscontrole", "", `- Protocol: ${EPOCH}.`,
    `- Respons: **${r.uitkomst}**; complete observatie: ${r.compleet}; samples: ${samples.length}.`,
    `- Codes: ${samples.map(s => s.code).join(", ") || "geen"}; cache: ${samples.map(s => s.cache).join(", ") || "onbekend"}.`,
    `- Meetmoment: ${valideerResultaat(resultaat) ? new Date(resultaat.gemetenOp).toISOString() : "onbekend"}.`,
    `- Diagnose per sample (pad/primair/terugval/dekking/duur ms): ${samples.map(s =>
      [s.pad, s.primair, s.terugval, s.dekking, s.duurMs ?? "onbekend"].join("/")).join(", ") || "geen"}.`,
    `- Kandidaat voor historische publicatie (uitsluitend schedule/attempt 1): ${r.bijdrage && r.compleet}.`,
    r.oordeel.code === "resetanker"
      ? "- Gezonde resetkandidaat. Definitief herstelbewijs vereist geslaagde canarie, finale guard en historische markers."
      : `- Historie: ${r.oordeel.status}; besluit: ${r.oordeel.code}; reeks: ${r.oordeel.reeks ?? "onbekend"}; resetanker: ${r.oordeel.anker ?? "geen"}.`,
    `- Initialisatie: ${initialisatie?.code ?? "INIT_RECORD_ONBETROUWBAAR"}; pogingen/HTTP-responses/geldige metadata: ${initialisatie?.betrouwbaar ? [initialisatie.record.pogingen, initialisatie.record.ontvangen, initialisatie.record.geldig].join("/") : "onbekend"}.`,
    ...(initialisatie?.record?.code === "INIT_METADATA_HTTP_403"
      ? [`- HTTP 403-aanwijzingen: core-quotum ${initialisatie.record.quotum403}; Retry-After ${initialisatie.record.retryAfter403}.`] : []),
    `- Voorlopig monitoroordeel: **${r.oordeel.rood ? "rood" : "groen"}**; metadata-GETs: ${initialisatie?.betrouwbaar ? (api?.aantal ?? initialisatie.record.pogingen) : "onbekend"}/12.`,
    `- Geauthenticeerd repository-corequotum: ${api?.quota?.at(-1)?.resterend ?? "onbekend"}/${api?.quota?.at(-1)?.limiet ?? "onbekend"} resterend bij laatste geldige metadataresponse.`,
    "- Eén NL-responslocatie; providerstatus onbekend. Geen bewijs van onafgebroken storing of continue beschikbaarheid.",
    "- Annotation/summary aangemaakt; aflevering van meldingen niet aangetoond.", ""].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, tekst);
  console.log(tekst);
  if (samples.some(s => s.uitkomst === "upstream" || s.nevenWaarschuwing)) console.log("::warning::Upstream-degradatie of nevenbronstoring waargenomen; geen bewijs van een onafgebroken storing.");
  if (r.oordeel.rood) console.log("::error::Waarschuwingsresponscontrole rood: " + r.oordeel.code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const token = process.env[TOKEN_ENV];
  delete process.env[TOKEN_ENV];
  if (process.argv[2] === "start") {
    const start = await initialiseer({ token });
    console.log("Monitorinitialisatie: " + start.code + "; pogingen/HTTP-responses/geldige metadata: "
      + (start.record ? [start.record.pogingen, start.record.ontvangen, start.record.geldig].join("/") : "onbekend"));
    if (!start.ok) { console.error("::error::Monitorcontext niet betrouwbaar vastgesteld: " + start.code); process.exitCode = 1; }
  } else if (process.argv[2] === "afronden") {
    let context, resultaat, record;
    try { context = JSON.parse(fs.readFileSync(bestand("context"), "utf8")); } catch {}
    try {
      const tekst = fs.readFileSync(bestand("resultaat"), "utf8");
      const gelezen = JSON.parse(tekst);
      if (tekst === JSON.stringify(gelezen)) resultaat = gelezen;
    } catch {}
    record = leesInit(bestand("init"));
    const initialisatie = controleerStart(record, context);
    context = initialisatie.context;
    // Onbekende init reserveert conservatief één poging; zonder context nooit verdere GETs.
    let api, r;
    try {
      controleerMetadataToken(token);
      api = publiekeApi({ token, deadline: context?.deadline || 0, verbruikt: initialisatie.record?.pogingen ?? 1 });
      r = await afronden({ context, resultaat, api });
    } catch (e) {
      if (!(e instanceof ProtocolFout) || e.message !== "metadata_token_config") throw e;
      r = { compleet: false, uitkomst: "unknown", bijdrage: false,
        oordeel: { rood: true, status: "monitor_onbekend", code: e.message, reeks: null } };
    }
    rapport(r, resultaat, context, api, initialisatie);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,
      `compleet=${r.compleet}\nuitkomst=${r.compleet ? r.uitkomst : "unknown"}\nrood=${r.oordeel.rood}\nresetanker=${r.oordeel.code === "resetanker" ? r.oordeel.anker : ""}\n`);
  } else { console.error("Gebruik: waarschuwing-monitor.mjs start|afronden"); process.exitCode = 1; }
}

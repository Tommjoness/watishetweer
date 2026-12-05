import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EPOCH, JOB_MS, REQUEST_MS, PROTOCOL_FILES, valideerResultaat } from "./waarschuwing-responscontrole.mjs";
import { publiekeApi, contextControle, beoordeelHistorie, tijd } from "./waarschuwing-historie.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const bestand = naam => path.join(process.env.RUNNER_TEMP, `ap2c-${naam}.json`);
export function lokaleProvenance() {
  return { sha: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]),
    blobs: Object.fromEntries(PROTOCOL_FILES.map(p => [p, git(["rev-parse", `HEAD:${p}`])])) };
}
export async function begin({ env = process.env, api = publiekeApi(), lokaal = lokaleProvenance(), nu = Date.now } = {}) {
  const run = (await api.get(`/actions/runs/${Number(env.GITHUB_RUN_ID)}`)).data;
  const bijdrage = contextControle(run, env, lokaal);
  const deadline = tijd(run.run_started_at) + JOB_MS;
  if (tijd(run.created_at) > nu() || deadline <= nu() + REQUEST_MS) throw new Error("start_actualiteit");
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
    } else if (bijdrage) {
      oordeel = await beoordeelHistorie({ api, run: context.run, resultaat, lokaal: context.lokaal, nu });
      if (!oordeel.publiceerbaar) compleet = false;
    } else {
      oordeel = { rood: false, status: "alleen_responswaarneming", code: "geen_historische_bijdrage", reeks: null };
    }
  } catch { compleet = false; uitkomst = "unknown"; }
  return { compleet, uitkomst, bijdrage, oordeel };
}
export function rapport(r, resultaat, context, api) {
  const samples = valideerResultaat(resultaat) ? resultaat.samples : [];
  const tekst = ["### MeteoAlarm periodieke responscontrole", "", `- Protocol: ${EPOCH}.`,
    `- Respons: **${r.uitkomst}**; complete observatie: ${r.compleet}; samples: ${samples.length}.`,
    `- Codes: ${samples.map(s => s.code).join(", ") || "geen"}; cache: ${samples.map(s => s.cache).join(", ") || "onbekend"}.`,
    `- Meetmoment: ${valideerResultaat(resultaat) ? new Date(resultaat.gemetenOp).toISOString() : "onbekend"}.`,
    `- Historische bijdrage (uitsluitend schedule/attempt 1): ${r.bijdrage && r.compleet}.`,
    `- Historie: ${r.oordeel.status}; besluit: ${r.oordeel.code}; reeks: ${r.oordeel.reeks ?? "onbekend"}; resetanker: ${r.oordeel.anker ?? "geen"}.`,
    `- Gate: **${r.oordeel.rood ? "rood" : "groen"}**; metadata-GETs: ${api?.aantal ?? context?.metadataAantal ?? 0}/12.`,
    `- Publiek gedeeld core-quota: ${api?.quota?.at(-1)?.resterend ?? "onbekend"}/${api?.quota?.at(-1)?.limiet ?? "onbekend"} resterend bij laatste geldige metadataresponse.`,
    "- Eén NL-responslocatie; providerstatus onbekend. Geen bewijs van onafgebroken storing of continue beschikbaarheid.",
    "- Annotation/summary aangemaakt; aflevering van meldingen niet aangetoond.", ""].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, tekst);
  console.log(tekst);
  if (resultaat?.waarschuwing) console.log("::warning::Upstream-degradatie of nevenbronstoring waargenomen; geen bewijs van een onafgebroken storing.");
  if (r.oordeel.code === "resetanker") console.log("::notice::Waarschuwingsrespons gezond waargenomen; responsreeks gereset. Providerherstel en meldingsaflevering niet bewezen.");
  if (r.oordeel.rood) console.log("::error::Waarschuwingsresponscontrole rood: " + r.oordeel.code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "start") {
    try { fs.writeFileSync(bestand("context"), JSON.stringify(await begin())); }
    catch { console.error("::error::Monitorcontext niet betrouwbaar vastgesteld."); process.exitCode = 1; }
  } else if (process.argv[2] === "afronden") {
    let context, resultaat;
    try { context = JSON.parse(fs.readFileSync(bestand("context"), "utf8")); } catch {}
    try { resultaat = JSON.parse(fs.readFileSync(bestand("resultaat"), "utf8")); } catch {}
    const api = publiekeApi({ deadline: context?.deadline || 0, verbruikt: context?.metadataAantal || 0 });
    const r = await afronden({ context, resultaat, api });
    rapport(r, resultaat, context, api);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,
      `compleet=${r.compleet}\nuitkomst=${r.compleet ? r.uitkomst : "unknown"}\nrood=${r.oordeel.rood}\n`);
  } else { console.error("Gebruik: waarschuwing-monitor.mjs start|afronden"); process.exitCode = 1; }
}

#!/usr/bin/env node
"use strict";

/* Uitvoerder voor de gesharde testketen (P3-4, PR B).
     node scripts/ci/run-fase.js bouw                  alle commando's van `npm test` tot en met het laatste muterende commando, in volgorde
     node scripts/ci/run-fase.js shard <n> <van>       de aan shard n (1..van) toegewezen commando's, één voor één
     node scripts/ci/run-fase.js pak                   manifest (SHA-256 per bestand) + scan op gevoelige gegevens van het artifact
     node scripts/ci/run-fase.js controleer            het artifact in de werkmap tegen het manifest (fail-closed)
     node scripts/ci/run-fase.js schoon                geen schrijfacties buiten de verwachte plekken (git status leeg; artifact apart met `controleer`)
     node scripts/ci/run-fase.js binding               shard/extra: artifactnaam, boomhash en producentpoging uit de bouwjob-outputs zijn geldig (H2)
     node scripts/ci/run-fase.js extra-rapport         shadow-checkpoint-extra: rapport van de drie extra stappen uit hun stapuitkomsten (H1)
   Elk rapport bevat `herkomst` (H1): run, poging, job, runner, event, ref, GITHUB_SHA, head/base, checkout, tree, container en
   de artifactbinding (naam, boomhash, producentpoging). Zie scripts/ci/herkomst.js.
   Omgeving: CI_FAMILIE (test|checkpoint) en CI_RESULTAAT_MAP (standaard ci-resultaat). Er draait per runner steeds één commando tegelijk:
   geen parallelle tests binnen een runner (performance-isolatie, zoals bij `npm test`). */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");
const T = require("./testketen.js");
const H = require("./herkomst.js");

const FAMILIE = process.env.CI_FAMILIE || "lokaal";
const MAP = path.resolve(T.ROOT, process.env.CI_RESULTAAT_MAP || "ci-resultaat");
const MANIFEST = path.join(MAP, "artifact-manifest.json");

function schrijf(naam, data) {
  fs.mkdirSync(MAP, { recursive: true });
  fs.writeFileSync(path.join(MAP, naam), JSON.stringify(data, null, 1) + "\n");
}

function draai(indexen, p, rapport, bestandsnaam, stopBijFout) {
  let gefaald = 0;
  for (const i of indexen) {
    const commando = p.alle[i];
    if (!T.eenvoudig(commando)) throw new Error(`geen eenvoudig node-commando (index ${i}): ${commando}`);
    console.log(`\n▶ [${i}] ${commando}`);
    const t0 = Date.now();
    const r = spawnSync("sh", ["-c", commando], { cwd: T.ROOT, stdio: "inherit", env: process.env });
    const status = r.status === null ? 1 : r.status;
    rapport.commandos.push({ index: i, commando, status, seconden: Math.round((Date.now() - t0) / 100) / 10 });
    schrijf(bestandsnaam, rapport);
    if (status !== 0) {
      gefaald++;
      console.error(`✗ [${i}] mislukt met status ${status}: ${commando}`);
      if (stopBijFout) break;
    }
  }
  rapport.klaar = true;
  rapport.eind = new Date().toISOString();
  rapport.seconden = Math.round((Date.parse(rapport.eind) - Date.parse(rapport.begin)) / 100) / 10;
  schrijf(bestandsnaam, rapport);
  return gefaald;
}

function nieuwRapport(rol, extra, manifest, artifact = {}) {
  return {
    familie: FAMILIE,
    rol,
    ...extra,
    manifestVersie: manifest.manifestVersie,
    commandosSha256: manifest.commandosSha256,
    node: process.version,
    platform: `${os.platform()}-${os.arch()}`,
    cpus: os.cpus().length,
    herkomst: H.herkomstUitOmgeving(process.env, artifact),
    begin: new Date().toISOString(),
    commandos: []
  };
}

const inActions = () => process.env.GITHUB_ACTIONS === "true";

/* H2: in CI moeten shard en extra aan het artifact van de bouwjob gebonden zijn; de boomhash van het gecontroleerde artifact
   moet gelijk zijn aan de needs-output. Lokaal (buiten GitHub Actions) blijft de artifactbinding leeg. */
let bindingFout = false;
function artifactBinding(fataal = true) {
  if (!inActions()) return {};
  const fouten = H.valideerBinding(process.env, FAMILIE);
  let m = null;
  try { m = JSON.parse(fs.readFileSync(MANIFEST, "utf8")); } catch { fouten.push("artifact-manifest.json onleesbaar"); }
  if (m && m.boomhash !== process.env.CI_VERWACHTE_BOOMHASH) fouten.push(`boomhash van het artifact (${m.boomhash}) is niet die van de bouwjob (${process.env.CI_VERWACHTE_BOOMHASH})`);
  if (fouten.length) {
    for (const x of fouten) console.error(`✗ ${x}`);
    if (fataal) process.exit(1);
    bindingFout = true; /* F-08: niet-fataal alleen om eerst het diagnoserapport te schrijven; de job eindigt daarna rood. */
    return {};
  }
  return { naam: process.env.CI_ARTIFACT_NAAM, boomhash: m.boomhash, poging: Number(process.env.CI_PRODUCENT_POGING) };
}

function laadGevalideerdPlan() {
  const manifestPad = process.env.CI_SHADOW_MANIFEST ? path.resolve(T.ROOT, process.env.CI_SHADOW_MANIFEST) : T.MANIFEST_BESTAND;
  let manifest;
  try {
    manifest = T.leesTestplanManifest(manifestPad);
  } catch (err) {
    console.error(`✗ testplanmanifest onleesbaar: ${err.message}`);
    process.exit(1);
  }
  const p = T.plan();
  const problemen = T.verifieerPlanTegenManifest(p, manifest);
  if (problemen.length) {
    for (const x of problemen.slice(0, 40)) console.error(`✗ ${x}`);
    process.exit(1);
  }
  return { p, manifest };
}

const [, , opdracht, a1, a2] = process.argv;

if (opdracht === "bouw") {
  const { p, manifest } = laadGevalideerdPlan();
  /* Net als `npm test` stoppen we bij de eerste mislukking: de latere stappen bouwen voort op de eerdere. */
  const rapport = nieuwRapport("bouw", { van: 1 }, manifest);
  const gefaald = draai(p.bouw, p, rapport, `${FAMILIE}-bouw.json`, true);
  process.exit(gefaald ? 1 : 0);
} else if (opdracht === "shard") {
  const { p, manifest } = laadGevalideerdPlan();
  const n = Number(a1), van = Number(a2);
  if (!(Number.isInteger(n) && Number.isInteger(van) && van === p.shards.length && n >= 1 && n <= van)) {
    console.error(`ongeldige shard ${a1}/${a2}; het plan kent ${p.shards.length} shards`);
    process.exit(2);
  }
  /* Een shard draait al zijn tests en rapporteert alle mislukkingen (meer diagnose); de job faalt als er één mislukt. */
  const rapport = nieuwRapport("shard", { shard: n, van }, manifest, artifactBinding());
  const gefaald = draai(p.shards[n - 1].indexen, p, rapport, `${FAMILIE}-shard-${n}.json`, false);
  process.exit(gefaald ? 1 : 0);
} else if (opdracht === "pak") {
  const treffers = T.scanGevoelig();
  if (treffers.length) {
    console.error("Gevoelige gegevens of verboden bestanden in het artifact; het wordt niet gepubliceerd:");
    for (const t of treffers) console.error(`  ${t.bestand}: ${t.soort}${t.voorbeeld ? ` (${t.voorbeeld})` : ""}`);
    process.exit(1);
  }
  const manifest = T.maakManifest();
  if (!manifest.aantal || !manifest.bestanden["public/index.html"]) {
    console.error("Het artifact is leeg of mist public/index.html.");
    process.exit(1);
  }
  schrijf("artifact-manifest.json", manifest);
  console.log(`Artifact: ${manifest.aantal} bestanden, ${(manifest.bytes / 1e6).toFixed(1)} MB, boomhash ${manifest.boomhash.slice(0, 16)}; geen gevoelige gegevens gevonden.`);
  /* H1/H2: stempel de artifactbinding in het bouwrapport en publiceer naam, boomhash en poging als step outputs (job-outputs). */
  if (inActions()) {
    const poging = Number(process.env.GITHUB_RUN_ATTEMPT);
    const bouwPad = path.join(MAP, `${FAMILIE}-bouw.json`);
    let bouw = null;
    try { bouw = JSON.parse(fs.readFileSync(bouwPad, "utf8")); } catch { /* fail-closed in stempelBouw */ }
    const { fouten, naam } = H.stempelBouw(bouw, manifest.boomhash, FAMILIE, poging);
    if (fouten.length) {
      for (const x of fouten) console.error(`✗ ${x}`);
      console.error(`Geen artifactbinding mogelijk (${bouwPad}); het artifact wordt niet gepubliceerd.`);
      process.exit(1);
    }
    schrijf(`${FAMILIE}-bouw.json`, bouw);
    if (!process.env.GITHUB_OUTPUT) { console.error("✗ GITHUB_OUTPUT ontbreekt"); process.exit(1); }
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `artifactNaam=${naam}\nboomhash=${manifest.boomhash}\npoging=${poging}\n`);
    console.log(`Artifactbinding: ${naam}, boomhash ${manifest.boomhash.slice(0, 16)}, poging ${poging}.`);
  }
} else if (opdracht === "controleer") {
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8")); } catch { /* fail-closed hieronder */ }
  const problemen = T.verifieerManifest(manifest);
  /* H2: in shard/extra is CI_VERWACHTE_BOOMHASH (needs-output van de bouwjob) gezet; leeg of afwijkend is rood. */
  if (process.env.CI_VERWACHTE_BOOMHASH !== undefined && (!manifest || manifest.boomhash !== process.env.CI_VERWACHTE_BOOMHASH)) {
    problemen.push(`boomhash van het artifact (${manifest && manifest.boomhash}) is niet die van de bouwjob (${JSON.stringify(process.env.CI_VERWACHTE_BOOMHASH)})`);
  }
  const treffers = problemen.length ? [] : T.scanGevoelig();
  if (problemen.length || treffers.length) {
    for (const x of problemen.slice(0, 30)) console.error(`✗ ${x}`);
    for (const t of treffers) console.error(`✗ ${t.bestand}: ${t.soort}`);
    console.error(`Het gedownloade artifact komt niet overeen met het gebouwde artifact (${problemen.length} afwijking(en), ${treffers.length} gevoelige treffer(s)).`);
    process.exit(1);
  }
  console.log(`Artifact gecontroleerd: ${manifest.aantal} bestanden, boomhash ${manifest.boomhash.slice(0, 16)} gelijk aan de bouwjob.`);
} else if (opdracht === "schoon") {
  /* Geen schrijfacties buiten de verwachte plekken: na afloop mag er geen gevolgd bestand gewijzigd en geen nieuw, niet-genegeerd bestand zijn
     (public/, .weather-runtime-source.tmp, ci-resultaat/ en node_modules staan in .gitignore). Het artifact zelf wordt apart met `controleer` getoetst. */
  const r = spawnSync("git", ["-c", "safe.directory=*", "status", "--porcelain", "--untracked-files=all"], { cwd: T.ROOT, encoding: "utf8" });
  if (r.status !== 0) { console.error(`git status mislukte: ${r.stderr}`); process.exit(1); }
  const regels = r.stdout.split("\n").filter(Boolean);
  if (regels.length) {
    console.error(`✗ ${regels.length} onverwachte wijziging(en) in de werkmap na afloop (tests schrijven buiten de verwachte plekken):`);
    for (const x of regels.slice(0, 40)) console.error(`  ${x}`);
    process.exit(1);
  }
  console.log("Werkmap schoon: geen gewijzigde gevolgde bestanden en geen nieuwe, niet-genegeerde bestanden.");
} else if (opdracht === "binding") {
  const fouten = H.valideerBinding(process.env, FAMILIE);
  if (fouten.length) {
    for (const x of fouten) console.error(`✗ ${x}`);
    console.error("Het artifact van de bouwjob is niet eenduidig vastgelegd (job-outputs); niets wordt gedownload.");
    process.exit(1);
  }
  console.log(`Artifactbinding: ${process.env.CI_ARTIFACT_NAAM}, boomhash ${process.env.CI_VERWACHTE_BOOMHASH.slice(0, 16)}, producentpoging ${process.env.CI_PRODUCENT_POGING}.`);
} else if (opdracht === "extra-rapport") {
  /* De drie extra stappen draaien ongewijzigd als eigen workflowstappen; hun uitkomst (steps.<id>.outcome) komt via
     CI_EXTRA_UITKOMST_1..3 binnen. Alleen "success" is status 0; failure 1; al het andere (skipped, cancelled, leeg) null = rood. */
  /* F-08: manifest fail-closed gevalideerd tegen het plan (zoals bouw en shard). */
  const { manifest } = laadGevalideerdPlan();
  const artifact = artifactBinding(false);
  const rapport = nieuwRapport("extra", {}, manifest, artifact);
  H.EXTRA_COMMANDOS.forEach((commando, i) => {
    const uitkomst = process.env[`CI_EXTRA_UITKOMST_${i + 1}`] || null;
    rapport.commandos.push({ index: i, commando, uitkomst, status: uitkomst === "success" ? 0 : uitkomst === "failure" ? 1 : null });
  });
  rapport.klaar = true;
  rapport.eind = new Date().toISOString();
  schrijf(`${FAMILIE}-extra.json`, rapport);
  const fout = rapport.commandos.filter(c => c.status !== 0);
  console.log(`Extra-rapport: ${rapport.commandos.map(c => `${c.commando} → ${c.uitkomst}`).join("; ")}`);
  if (bindingFout) console.error("✗ artifactbinding ongeldig: extra-rapport geschreven ter diagnose, job rood.");
  process.exit(fout.length || bindingFout || FAMILIE !== "checkpoint" ? 1 : 0);
} else {
  console.error("gebruik: run-fase.js bouw | shard <n> <van> | pak | controleer | schoon | binding | extra-rapport");
  process.exit(2);
}

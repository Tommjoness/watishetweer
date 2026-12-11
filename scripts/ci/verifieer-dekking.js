#!/usr/bin/env node
"use strict";

/* Dekkingsbewijs en aggregatie voor de gesharde testketen (P3-4 / P32-B).
     node scripts/ci/verifieer-dekking.js plan [--manifest <pad>]
         Vooraf: de commando's van `npm test` komen exact naar identiteit, aantal, volgorde en fasegrens overeen met het
         onafhankelijke, versiegebonden manifest (`scripts/ci/shadow-testplan-manifest.json`); elk commando zit precies één
         keer in de bouwfase of in precies één shard; geen muterend commando in een shard; alle commando's zijn eenvoudig.
     node scripts/ci/verifieer-dekking.js resultaten <map> --keten <test|checkpoint> [--jobs '{"test-plan":"success",...}'] [--manifest <pad>]
         Achteraf (inhoud): per testfamily van de keten precies één bouwrapport en shards 1..k aanwezig, alle commando's uit het
         manifest precies één keer uitgevoerd in verwachte volgorde met status 0 en bijbehorende manifestversie/hash; en
         (met --jobs) alle verwachte jobs van de keten `success`. Ontbrekende, dubbele, overgeslagen, geannuleerde of afwijkende
         resultaten en rapporten van een familie buiten de keten zijn rood.
     node scripts/ci/verifieer-dekking.js herkomst <map> --keten <test|checkpoint> --jobs '<json>' [--manifest <pad>] [--context <pad>] [--uit <pad>]
         Aggregatie in CI (H4/H5 met C143): <map> bevat jobs.json, artifacts.json en zips/<id>.zip van de GitHub-API
         (scripts/ci/herkomst-ophalen.sh). Per slot wordt uitsluitend het rapport van de werkelijk laatst uitgevoerde
         job-uitvoering geaccepteerd (geen terugval naar een oudere poging), gebonden aan run, poging, runner, artifact-ID,
         digest, checkout/tree en de bouwketen; daarna de inhoudscontroles van `resultaten` en het extra-rapport.
         Schrijft provenance (--uit) en een stapsamenvatting.
   --keten (P32-C D1/D2, verplicht bij resultaten en herkomst): `test` is de verplichte testfamilie (ci-interpretatie-v2.yml, aggregatie
   `test`), `checkpoint` de verplichte checkpointfamilie (checkpoint-eindronde.yml, aggregatie `checkpoint`, met de aanvullende verplichte
   job `checkpoint-browsers`). Een ontbrekende of onbekende keten is exit 2.
   Het plan eist bovendien dat er geen npm-lifecyclehook (pre/post) bestaat voor een script dat `npm test` uitvoert (D2). */

const fs = require("fs");
const path = require("path");
const T = require("./testketen.js");
const H = require("./herkomst.js");

function laadManifestVeilig(manifestPad = T.MANIFEST_BESTAND) {
  try {
    return { manifest: T.leesTestplanManifest(manifestPad), fout: null };
  } catch (err) {
    return { manifest: null, fout: `testplanmanifest onleesbaar (${path.basename(manifestPad)}): ${err.message}` };
  }
}

function plan(scripts = T.leesScripts(), manifestPad = T.MANIFEST_BESTAND) {
  const { manifest, fout } = laadManifestVeilig(manifestPad);
  if (fout) return { p: null, manifest: null, problemen: [fout] };
  let p = null;
  try {
    p = T.plan(scripts);
  } catch (err) {
    return { p: null, manifest, problemen: [`planopbouw mislukt: ${err.message}`] };
  }
  const problemen = T.verifieerPlanTegenManifest(p, manifest);
  return { p, manifest, problemen };
}

function leesRapporten(map) {
  const uit = [];
  if (!fs.existsSync(map) || !fs.statSync(map).isDirectory()) return { bestaat: false, rapporten: uit };
  const loop = d => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, ent.name);
      if (ent.isDirectory()) loop(f);
      else if (ent.name.endsWith(".json") && ent.name !== "artifact-manifest.json") {
        try { uit.push(JSON.parse(fs.readFileSync(f, "utf8"))); } catch { uit.push(null); }
      }
    }
  };
  loop(map);
  return { bestaat: true, rapporten: uit };
}

function parseOpties(args) {
  const opt = { jobsGegeven: false, jobsJson: undefined, manifestPad: T.MANIFEST_BESTAND, contextPad: null, uitPad: null, keten: null, fout: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--jobs") {
      opt.jobsGegeven = true;
      opt.jobsJson = args[++i];
    } else if (a === "--manifest") {
      const v = args[++i];
      if (!v) { opt.fout = "--manifest vereist een pad"; break; }
      opt.manifestPad = path.resolve(v);
    } else if (a === "--keten") {
      const v = args[++i];
      if (!v || !Object.prototype.hasOwnProperty.call(T.KETENS, v)) { opt.fout = `--keten vereist een van: ${Object.keys(T.KETENS).join(", ")}`; break; }
      opt.keten = T.KETENS[v];
    } else if (a === "--context" || a === "--uit") {
      const v = args[++i];
      if (!v) { opt.fout = `${a} vereist een pad`; break; }
      opt[a === "--context" ? "contextPad" : "uitPad"] = path.resolve(v);
    } else {
      opt.fout = `onbekend argument: ${a}`;
      break;
    }
  }
  return opt;
}

function main(argv = process.argv.slice(2)) {
  const [opdracht, ...rest] = argv;
  if (opdracht === "plan") {
    const opt = parseOpties(rest);
    if (opt.fout) { console.error(`✗ ${opt.fout}`); return 2; }
    const { p, manifest, problemen } = plan(T.leesScripts(), opt.manifestPad);
    if (problemen.length) {
      for (const x of problemen.slice(0, 60)) console.error(`✗ ${x}`);
      if (problemen.length > 60) console.error(`✗ ... en nog ${problemen.length - 60} probleem/problemen`);
      return 1;
    }
    const g = p.shards.map(s => `${s.indexen.length} (${Math.round(s.gewicht)} s)`).join(", ");
    console.log(`Plan [${manifest.manifestVersie}, sha256 ${manifest.commandosSha256.slice(0, 12)}]: ${p.alle.length} commando's = bouwfase ${p.bouw.length} (tot en met #${p.laatsteMutator}, oorspronkelijke volgorde) + ${p.shards.length} shards [${g}]; elk commando precies één keer.`);
    return 0;
  }
  if (opdracht === "resultaten") {
    const [map, ...optArgs] = rest;
    const opt = parseOpties(optArgs);
    if (opt.fout) { console.error(`✗ ${opt.fout}`); return 2; }
    if (!opt.keten) { console.error("✗ resultaten vereist --keten"); return 2; }
    const keten = opt.keten;
    const { p, manifest, problemen } = plan(T.leesScripts(), opt.manifestPad);
    if (problemen.length) {
      for (const x of problemen.slice(0, 60)) console.error(`✗ ${x}`);
      return 1;
    }
    const { bestaat, rapporten } = leesRapporten(path.resolve(map || "ci-resultaat"));
    const uit = [];
    if (!bestaat) uit.push(`resultatenmap bestaat niet of is geen map: ${map || "ci-resultaat"}`);
    if (rapporten.some(r => r === null)) uit.push("een resultaatbestand is onleesbaar");
    for (const familie of keten.families) {
      for (const x of T.beoordeelFamilie(familie, rapporten.filter(r => r && r.familie === familie), p, manifest)) uit.push(`[${familie}] ${x}`);
    }
    const vreemd = rapporten.filter(r => r && !keten.families.includes(r.familie));
    if (vreemd.length) uit.push(`${vreemd.length} rapport(en) van een familie buiten keten ${keten.naam}`);
    if (opt.jobsGegeven) {
      let jobs = null;
      try { jobs = JSON.parse(opt.jobsJson); } catch { /* fail-closed */ }
      if (!jobs || typeof jobs !== "object" || Array.isArray(jobs)) uit.push("de jobresultaten ontbreken of zijn ongeldig");
      else for (const x of T.beoordeelJobs(jobs, keten.verwachteJobs)) uit.push(x);
    }
    const regels = ["| familie | rol | seconden | commando's | status |", "|---|---|---:|---:|---|"];
    for (const r of rapporten.filter(Boolean).sort((a, b) => `${a.familie}${a.rol}${a.shard || 0}`.localeCompare(`${b.familie}${b.rol}${b.shard || 0}`))) {
      regels.push(`| ${r.familie} | ${r.rol}${r.shard ? " " + r.shard : ""} | ${r.seconden ?? "?"} | ${(r.commandos || []).length} | ${(r.commandos || []).every(c => c && c.status === 0) && r.klaar ? "ok" : "NIET ok"} |`);
    }
    console.log(regels.join("\n"));
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Gesharde testketen (${keten.naam}): uitvoering\n\n${regels.join("\n")}\n`);
    if (uit.length) {
      console.error(`\n✗ ${uit.length} probleem/problemen:`);
      for (const x of uit.slice(0, 60)) console.error(`  - ${x}`);
      return 1;
    }
    console.log(`\nAlle ${p.alle.length} commando's uit manifest ${manifest.manifestVersie} zijn per familie (${keten.families.join(", ")}) precies één keer uitgevoerd en geslaagd.`);
    return 0;
  }
  if (opdracht === "herkomst") {
    const [map, ...optArgs] = rest;
    const opt = parseOpties(optArgs);
    if (opt.fout) { console.error(`✗ ${opt.fout}`); return 2; }
    if (!map) { console.error("✗ herkomst vereist een map"); return 2; }
    if (!opt.keten) { console.error("✗ herkomst vereist --keten"); return 2; }
    const keten = opt.keten;
    const { p, manifest, problemen } = plan(T.leesScripts(), opt.manifestPad);
    if (problemen.length) {
      for (const x of problemen.slice(0, 60)) console.error(`✗ ${x}`);
      return 1;
    }
    let needs = null, context = null, opgehaald = null;
    const uit = [];
    if (!opt.jobsGegeven) uit.push("--jobs (needs-resultaten) is verplicht");
    else { try { needs = JSON.parse(opt.jobsJson); } catch { uit.push("de jobresultaten (needs) zijn geen geldige JSON"); } }
    try { context = opt.contextPad ? JSON.parse(fs.readFileSync(opt.contextPad, "utf8")) : H.contextUitOmgeving(process.env); } catch (e) { uit.push(`context onleesbaar: ${e.message}`); }
    try { opgehaald = H.leesOpgehaald(path.resolve(map)); } catch (e) { uit.push(`opgehaalde API-gegevens onleesbaar: ${e.message}`); }
    let prov = { versie: 1, keten: keten.naam, run: context, slots: [], bouwArtifacts: {} };
    if (!uit.length) {
      const r = H.beoordeelHerkomst({ context, ...opgehaald, needs, p, manifest, keten });
      uit.push(...r.problemen);
      prov = r.provenance;
    }
    prov.problemen = uit;
    prov.oordeel = uit.length ? "ROOD" : "GROEN";
    if (opt.uitPad) fs.writeFileSync(opt.uitPad, JSON.stringify(prov, null, 1) + "\n");
    const tabel = H.samenvatting(prov);
    console.log(tabel);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Gesharde testketen (${keten.naam}): herkomst en selectie per slot\n\n${tabel}\n\nOordeel: ${prov.oordeel}${uit.length ? ` (${uit.length} probleem/problemen)` : ""}\n`);
    if (uit.length) {
      console.error(`\n✗ ${uit.length} probleem/problemen:`);
      for (const x of uit.slice(0, 80)) console.error(`  - ${x}`);
      return 1;
    }
    console.log(`\nHerkomst en dekking (keten ${keten.naam}: ${keten.families.join(", ")}): alle ${p.alle.length} commando's uit manifest ${manifest.manifestVersie} per familie precies één keer geslaagd in de werkelijk laatst uitgevoerde job van elk slot (run ${context.runId}, poging ${context.runAttempt})${keten.families.includes("checkpoint") ? "; extra-rapport geslaagd" : ""}; bouwketen per familie eenduidig.`);
    return 0;
  }
  console.error("gebruik: verifieer-dekking.js plan [--manifest <pad>] | resultaten <map> --keten <test|checkpoint> [--jobs '<json>'] [--manifest <pad>] | herkomst <map> --keten <test|checkpoint> --jobs '<json>' [--manifest <pad>] [--context <pad>] [--uit <pad>]");
  return 2;
}

if (require.main === module) process.exit(main());

module.exports = { plan, leesRapporten, main };

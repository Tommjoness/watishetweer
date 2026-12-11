"use strict";

/* Eenheidstests voor herkomst en rerunselectie van de gesharde testketen (P32-C C.4-2, H7 met de aanvullingen uit C143).
   Deterministische fixtures: synthetische GitHub-jobrecords (met de vastgestelde kopie-semantiek van "Re-run failed jobs"),
   artifactlijsten, echte zip-bytes (deflate en store) met digests, en rapporten volgens het actuele plan en manifest.
   Verplicht rood: n1–n12 uit E108 §4.2 plus de C143-gevallen (maskering door een ouder rapport, kopie-inconsistentie,
   digest-, inhoud-, head/base-, runner-, container-, bouwketen-, needs- en jobsetafwijkingen). Verplicht groen: p1 en varianten.
   Daarnaast: zip-lezer, binding, stempelen, CLI (verifieer-dekking herkomst, run-fase binding/extra-rapport), het ophaalscript
   met een nep-gh (paginering, total_count, alleen resultaat-zips) en het statische workflowcontract.
   P32-C D1/D2: de generieke batterij draait op een testlokale keten met beide families; de echte ketens `test` (verplicht,
   ci-interpretatie-v2.yml) en `checkpoint` (verplicht, checkpoint-eindronde.yml, met de aanvullende job checkpoint-browsers) hebben een
   eigen batterij en een workflowcontract per bestand. */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const T = require("./testketen.js");
const H = require("./herkomst.js");

let n = 0;
const ok = (c, m) => { assert(c, m); n++; };
const gelijk = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const manifest = T.leesTestplanManifest();
const p = T.plan();
const K = p.shards.length;
const IMG = "mcr.microsoft.com/playwright:v1.62.1-noble@sha256:" + "e".repeat(64);
const G = "a".repeat(40), HEAD = "b".repeat(40), BASE = "c".repeat(40), TREE = "d".repeat(40);
const BOOM = { test: "1".repeat(64), checkpoint: "2".repeat(64) };
const RUN = 900;
const sha = b => crypto.createHash("sha256").update(b).digest("hex");

/* ---------- zip-schrijver voor fixtures (deflate of store) ---------- */
function maakZip(ingangen, methode = 8) {
  const lokaal = [], centraal = [];
  let offset = 0;
  for (const { naam, data } of ingangen) {
    const nb = Buffer.from(naam, "utf8");
    const c = methode === 8 ? zlib.deflateRawSync(data) : data;
    const crc = H.crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(methode, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(c.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(methode, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(c.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    lokaal.push(lh, nb, c); centraal.push(ch, nb);
    offset += 30 + nb.length + c.length;
  }
  const cd = Buffer.concat(centraal);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(ingangen.length, 8); eocd.writeUInt16LE(ingangen.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokaal, cd, eocd]);
}

/* ---------- Wereldbouwer: jobrecords, artifacts, zips en rapporten van één run ---------- */
const ctxBasis = (A = 1, o = {}) => ({ runId: RUN, runAttempt: A, event: "pull_request", ref: "refs/pull/7/merge", githubSha: G, headSha: HEAD, baseSha: BASE, checkoutSha: G, treeSha: TREE, container: IMG, ...o });
/* D1: de generieke batterij draait op een testlokale keten met beide families (plan- en aggregatiejob van de vroegere Shadow-workflow), zodat
   alle bestaande gevallen voor beide families blijven gelden; de echte ketens T.KETENS.test en T.KETENS.checkpoint krijgen hieronder
   een eigen D1-batterij. */
const BEIDE = T.maakKeten({ naam: "beide", families: ["test", "checkpoint"], planJob: "checkpoint-plan", aggregatieJob: "checkpoint", herkomstArtifact: "checkpoint-herkomst" });
const sleutels = H.slots(K).map(H.slotSleutel);
const slotVan = Object.fromEntries(H.slots(K).map(s => [H.slotSleutel(s), s]));

/* uitv: {slotsleutel|"plan": [{a, c}]}; standaard: alles in poging 1 geslaagd. Na de laatste uitvoering volgen kopieën tot en met A;
   vóór de eerste uitvoering staat per poging een overgeslagen record (zoals GitHub een job zonder uitvoering vastlegt).
   De aggregatie draait in poging A nog (in_progress); de context krijgt haar check_run_id en runnernaam. */
function maakWereld({ keten = BEIDE, A = 1, uitv = {}, ctx = ctxBasis(A, keten.families.includes("checkpoint") ? {} : { container: null }), methode = 8 } = {}) {
  const sleutels = H.slots(K, keten.families).map(H.slotSleutel);
  const jobs = [], artifacts = [], zips = {};
  let id = 1000, runner = 5000;
  const t0 = Date.UTC(2026, 11, 8, 10, 0, 0);
  const iso = s => new Date(t0 + s * 1000).toISOString().replace(".000Z", "Z");
  const pogingStart = a => (a - 1) * 10000;
  const aanvullend = (keten.aanvullendeJobs || []).map(j => `aanv:${j}`);
  const namen = ["plan", ...sleutels, "aggregatie", ...aanvullend];
  const uitvoeringen = {};
  for (const k of namen) uitvoeringen[k] = (uitv[k] || [{ a: 1, c: "success" }]).map(x => ({ ...x }));
  uitvoeringen.aggregatie = Array.from({ length: A }, (_, i) => ({ a: i + 1, c: "success" }));
  const jobNaamVan = k => (k === "plan" ? keten.planJob : k === "aggregatie" ? keten.aggregatieJob : k.startsWith("aanv:") ? k.slice(5) : H.jobNaam(slotVan[k]));
  for (const k of namen) {
    let vorige = null;
    for (let a = 1; a <= A; a++) {
      const u = uitvoeringen[k].find(x => x.a === a);
      if (u) {
        const start = pogingStart(a) + 60 + namen.indexOf(k);
        u.runner = `GitHub Actions ${runner++}`;
        u.rec = { id: id++, name: jobNaamVan(k), run_attempt: a, status: "completed", conclusion: u.c, head_sha: ctx.headSha, runner_id: runner, runner_name: u.runner, created_at: iso(start - 2), started_at: iso(start), completed_at: iso(start + 300) };
        jobs.push(u.rec); vorige = u;
      } else if (vorige) {
        jobs.push({ ...vorige.rec, id: id++, run_attempt: a, created_at: iso(pogingStart(a) + 5) });
      } else {
        const tt = iso(pogingStart(a) + 30);
        jobs.push({ id: id++, name: jobNaamVan(k), run_attempt: a, status: "completed", conclusion: "skipped", head_sha: ctx.headSha, runner_id: null, runner_name: null, created_at: tt, started_at: tt, completed_at: tt });
      }
    }
  }
  /* De lopende aggregatie (poging A) en de context van die job. */
  const aggA = uitvoeringen.aggregatie.find(x => x.a === A).rec;
  Object.assign(aggA, { status: "in_progress", conclusion: null, completed_at: null });
  ctx = { ...ctx };
  if (!("checkRunId" in ctx)) ctx.checkRunId = aggA.id;
  if (!("runnerNaam" in ctx)) ctx.runnerNaam = aggA.runner_name;
  const herkomst = (s, u, artifact) => ({
    runId: ctx.runId, runAttempt: u.a, jobId: H.jobSleutel(s), checkRunId: u.rec.id, runnerNaam: u.runner, event: ctx.event, ref: ctx.ref,
    githubSha: ctx.githubSha, headSha: ctx.headSha, baseSha: ctx.baseSha, checkoutSha: ctx.githubSha, treeSha: ctx.treeSha,
    container: s.familie === "checkpoint" ? IMG : null, ...artifact
  });
  const rapporten = {};
  for (const k of sleutels) {
    const s = slotVan[k];
    for (const u of uitvoeringen[k]) {
      const bouwU = uitvoeringen[`${s.familie}-bouw`].filter(x => x.c === "success" && x.a <= u.a).pop();
      const bp = bouwU ? bouwU.a : null;
      const binding = { artifactNaam: bp ? H.bouwArtifactNaam(s.familie, bp) : null, artifactBoomhash: BOOM[s.familie], artifactProducentPoging: bp };
      const indexen = s.rol === "bouw" ? p.bouw : s.rol === "shard" ? p.shards[s.shard - 1].indexen : null;
      const r = {
        familie: s.familie, rol: s.rol, ...(s.rol === "shard" ? { shard: s.shard, van: K } : s.rol === "bouw" ? { van: 1 } : {}),
        manifestVersie: manifest.manifestVersie, commandosSha256: manifest.commandosSha256, node: "v22", platform: "linux-x64", cpus: 4,
        herkomst: herkomst(s, u, s.rol === "bouw" ? { artifactNaam: H.bouwArtifactNaam(s.familie, u.a), artifactBoomhash: BOOM[s.familie], artifactProducentPoging: u.a } : binding),
        begin: "x", eind: "y", klaar: true,
        commandos: indexen
          ? indexen.map((i, j) => ({ index: i, commando: p.alle[i], status: u.c === "success" || j > 0 ? 0 : 1, seconden: 1 }))
          : H.EXTRA_COMMANDOS.map((c, j) => ({ index: j, commando: c, uitkomst: u.c === "success" || j > 0 ? "success" : "failure", status: u.c === "success" || j > 0 ? 0 : 1 }))
      };
      rapporten[`${k}-a${u.a}`] = r;
      if (s.rol === "bouw" && u.c === "success") artifacts.push({ id: id++, name: H.bouwArtifactNaam(s.familie, u.a), expired: false, digest: "sha256:" + "f".repeat(64), workflow_run: { id: ctx.runId } });
    }
  }
  const w = { context: ctx, jobs, artifacts, zips, needs: Object.fromEntries(keten.verwachteJobs.map(j => [j, "success"])), p, manifest, rapporten, methode, keten };
  return pakIn(w);
}
/* (Her)bouwt de resultaat-artifacts en zips uit w.rapporten. */
function pakIn(w, { methode = w.methode, inhoud = {} } = {}) {
  w.artifacts = w.artifacts.filter(a => !a.name.startsWith("resultaat-"));
  w.zips = {};
  let id = 50000;
  for (const [sleutelPoging, r] of Object.entries(w.rapporten)) {
    const m = /^(.*)-a(\d+)$/.exec(sleutelPoging);
    const s = slotVan[m[1]];
    const data = Object.prototype.hasOwnProperty.call(inhoud, sleutelPoging) ? inhoud[sleutelPoging] : Buffer.from(JSON.stringify(r));
    const zip = maakZip([{ naam: H.rapportBestand(s), data }], methode);
    const a = { id: id++, name: `${H.resultaatPrefix(s)}-a${m[2]}`, expired: false, digest: "sha256:" + sha(zip), workflow_run: { id: w.context.runId } };
    w.artifacts.push(a); w.zips[a.id] = zip;
  }
  return w;
}
const beoordeel = w => H.beoordeelHerkomst({ context: w.context, jobs: w.jobs, artifacts: w.artifacts, zips: w.zips, needs: w.needs, p: w.p, manifest: w.manifest, keten: w.keten });
const kloon = x => JSON.parse(JSON.stringify(x));
const groen = (w, m) => { const r = beoordeel(w); gelijk(r.problemen, [], m); return r; };
const rood = (w, m, patroon) => {
  const r = beoordeel(w);
  ok(r.problemen.length > 0, `${m}: wordt afgekeurd`);
  if (patroon) ok(r.problemen.some(x => patroon.test(x)), `${m}: reden ${patroon} (kreeg: ${r.problemen.slice(0, 4).join(" | ")})`);
  return r;
};
const wijzigRapport = (w, sleutel, f) => { f(w.rapporten[sleutel]); return pakIn(w); };

/* ---------- Positief ---------- */
{
  const r = groen(maakWereld(), "p0: volledige run in poging 1 is groen");
  gelijk(r.provenance.slots.length, sleutels.length, `p0: provenance heeft ${sleutels.length} slots`);
  ok(r.provenance.slots.every(s => s.job.poging === 1 && !s.herhaald && s.artifact && /^sha256:/.test(s.artifact.digest) && /^[0-9a-f]{64}$/.test(s.rapportSha256)), "p0: per slot poging 1, artifact-ID/digest en rapport-SHA-256");
  gelijk(Object.keys(r.provenance.bouwArtifacts).sort(), ["checkpoint", "test"], "p0: bouwartifacts per familie in provenance");
  ok(/test-shard-1/.test(H.samenvatting(r.provenance)), "p0: stapsamenvatting noemt de slots");
}
{
  const w = maakWereld({ A: 2, uitv: { "test-shard-3": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } });
  const r = groen(w, "p1: poging 1 mislukt en poging 2 geslaagd is groen");
  const s = r.provenance.slots.find(x => x.slot === "test-shard-3");
  ok(s.job.poging === 2 && s.herhaald && s.artifact.naam === "resultaat-test-shard-3-a2", "p1: gekozen rapport uit poging 2, gemarkeerd als herhaald");
  ok(s.verdrongen.length === 1 && s.verdrongen[0].poging === 1 && /mislukt/.test(s.verdrongen[0].uitkomst), "p1: poging 1 zichtbaar als verdrongen (mislukt)");
  ok(r.provenance.slots.filter(x => x.slot !== "test-shard-3").every(x => x.job.poging === 1), "p1: niet opnieuw gedraaide slots blijven poging 1 (kopieën in poging 2)");
}
groen(maakWereld({ A: 3, uitv: { "checkpoint-shard-4": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }), "p2: poging 3 met alleen kopieën (alleen aggregatie opnieuw) is groen");
groen(maakWereld({ A: 2, uitv: { "test-bouw": [{ a: 1, c: "failure" }, { a: 2, c: "success" }], ...Object.fromEntries(sleutels.filter(k => k.startsWith("test-shard")).map(k => [k, [{ a: 2, c: "success" }]])) } }), "p3: bouw-rerun met alle afhankelijke shards in poging 2 is groen");
groen(maakWereld({ ctx: ctxBasis(1, { event: "workflow_dispatch", ref: "refs/heads/proef", headSha: G, baseSha: null }) }), "p4: workflow_dispatch (head = GITHUB_SHA, base null) is groen");
groen(maakWereld({ methode: 0 }), "p5: zip zonder compressie (store) is groen");

/* ---------- E108 n1–n12 ---------- */
rood(maakWereld({ A: 2, uitv: { "test-shard-2": [{ a: 1, c: "success" }, { a: 2, c: "failure" }] } }), "n1: poging 1 geslaagd, poging 2 mislukt", /laatste uitvoering \(poging 2\) is completed\/failure/);
{
  const w = maakWereld({ A: 2, uitv: { "test-shard-2": [{ a: 1, c: "success" }, { a: 2, c: "success" }] } });
  wijzigRapport(w, "test-shard-2-a2", r => { r.commandos[0].status = 1; });
  rood(w, "n1b: jobrecord success maar rapport poging 2 mislukt", /gefaald \(status 1\)/);
}
{
  const w = maakWereld();
  const a = w.artifacts.find(x => x.name === "resultaat-test-shard-2-a1");
  w.artifacts.push({ ...a, id: 99999 }); w.zips[99999] = w.zips[a.id];
  rood(w, "n2: twee rapporten met dezelfde poging", /komt 2 keer voor/);
}
{
  const w = maakWereld({ A: 2, uitv: { "checkpoint-shard-1": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } });
  wijzigRapport(w, "checkpoint-shard-1-a2", r => { r.herkomst.artifactBoomhash = "9".repeat(64); });
  rood(w, "n3: shard uit poging 2 met andere boomhash dan het gekozen bouwrapport", /artifactBoomhash .* is niet die van het gekozen bouwrapport/);
}
{
  /* bouw herhaald in poging 2; shard-4 werd volgens de jobrecords in poging 2 uitgevoerd, maar alleen een rapport uit poging 1 bestaat */
  const shards = Object.fromEntries(sleutels.filter(k => k.startsWith("test-shard")).map(k => [k, [{ a: 1, c: "success" }, { a: 2, c: "success" }]]));
  const w = maakWereld({ A: 2, uitv: { "test-bouw": [{ a: 1, c: "success" }, { a: 2, c: "success" }], ...shards } });
  delete w.rapporten["test-shard-4-a2"]; pakIn(w);
  rood(w, "n4: bouw-rerun waarbij één shard alleen een rapport uit poging 1 heeft", /test-shard-4: 0 artifacts resultaat-test-shard-4-a2 .* geen terugval/);
}
{
  /* n4b: jobrecords tonen de shard als kopie van poging 1 terwijl de bouw in poging 2 opnieuw is uitgevoerd */
  const w = maakWereld({ A: 2, uitv: { "test-bouw": [{ a: 1, c: "success" }, { a: 2, c: "success" }], ...Object.fromEntries(sleutels.filter(k => k.startsWith("test-shard") && k !== "test-shard-4").map(k => [k, [{ a: 2, c: "success" }]])) } });
  rood(w, "n4b: shard gebonden aan een oudere bouwpoging", /test-shard-4: artifactProducentPoging 1 is niet de bouwpoging 2/);
}
rood(wijzigRapport(maakWereld(), "test-shard-1-a1", r => { r.herkomst.runId = RUN + 1; }), "n5: ander runId", /runId 901 is niet de huidige run/);
rood(wijzigRapport(maakWereld(), "test-shard-1-a1", r => { r.herkomst.checkoutSha = "e".repeat(40); }), "n6a: afwijkende checkoutSha", /checkoutSha .* wijkt af/);
rood(wijzigRapport(maakWereld(), "checkpoint-bouw-a1", r => { r.herkomst.treeSha = "e".repeat(40); }), "n6b: afwijkende treeSha", /treeSha .* wijkt af/);
{
  const w = maakWereld({ A: 2, uitv: { "test-shard-2": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } });
  w.rapporten["test-shard-2-a3"] = kloon(w.rapporten["test-shard-2-a2"]); pakIn(w);
  rood(w, "n7a: rapport uit een hogere poging dan de huidige", /poging 3, hoger dan de huidige poging 2/);
  const w2 = maakWereld({ A: 2 });
  w2.jobs.push({ ...w2.jobs.find(j => j.name === "test-shard (1)" && j.run_attempt === 2), id: 1, run_attempt: 3 });
  rood(w2, "n7b: jobrecord uit een hogere poging dan de huidige", /hoger dan de huidige poging 2/);
}
{
  const w = maakWereld();
  delete w.rapporten["checkpoint-extra-a1"]; pakIn(w);
  rood(w, "n8: ontbrekend extra-rapport", /checkpoint-extra: 0 artifacts resultaat-checkpoint-extra-a1/);
}
rood(wijzigRapport(maakWereld(), "checkpoint-extra-a1", r => { r.herkomst.artifactProducentPoging = 2; }), "n9: afwijkende artifactProducentPoging", /artifactProducentPoging 2 is niet de bouwpoging 1/);
for (const [naam, data] of [["null", "null"], ["leeg", ""], ["0", "0"], ["false", "false"], ["array", "[]"], ["geen JSON", "{kapot"]]) {
  const w = maakWereld();
  pakIn(w, { inhoud: { "test-shard-5-a1": Buffer.from(data) } });
  rood(w, `n10: leeg of falsy rapport (${naam})`, /rapport is (leeg of geen object|geen geldige JSON)/);
}
for (const veld of H.HERKOMST_VELDEN) {
  rood(wijzigRapport(maakWereld(), "test-shard-6-a1", r => { delete r.herkomst[veld]; }), `n11: ontbrekend herkomstveld ${veld}`, new RegExp(`herkomstveld ${veld} ontbreekt`));
}
rood(wijzigRapport(maakWereld(), "test-shard-6-a1", r => { delete r.herkomst; }), "n11b: rapport zonder herkomst", /rapport zonder herkomst/);
rood(wijzigRapport(maakWereld(), "test-shard-2-a1", r => { r.commandos[1].commando = "node iets-anders.js"; }), "n12a: commandotekst wijkt af van het manifest", /wijkt af van manifest/);
rood(wijzigRapport(maakWereld(), "checkpoint-shard-3-a1", r => { r.manifestVersie = "p32-b-v1"; }), "n12b: oude manifestversie", /manifestVersie "p32-b-v1"/);
rood(wijzigRapport(maakWereld(), "checkpoint-extra-a1", r => { r.commandosSha256 = "0".repeat(64); }), "n12c: extra-rapport met andere manifesthash", /andere manifestversie\/hash/);
rood(wijzigRapport(maakWereld(), "test-shard-1-a1", r => { r.van = 4; }), "n12d: shard gemaakt voor 4 shards", /hoort bij test\/shard\/1\/4|gemaakt voor 4 shards/);

/* ---------- C143-aanvullingen ---------- */
{
  /* Maskering: laatste uitvoering (poging 2) geslaagd volgens de jobrecords, maar zonder rapport; een geslaagd rapport uit poging 1 bestaat. */
  const w = maakWereld({ A: 2, uitv: { "test-shard-2": [{ a: 1, c: "success" }, { a: 2, c: "success" }] } });
  delete w.rapporten["test-shard-2-a2"]; pakIn(w);
  rood(w, "c1: geen stille terugval naar een ouder geslaagd rapport", /geen terugval naar een oudere poging/);
}
{
  const w = maakWereld({ A: 2 });
  const j = w.jobs.find(x => x.name === "test-shard (3)" && x.run_attempt === 1);
  j.created_at = "2026-12-08T11:00:00Z";
  rood(w, "c2: oorspronkelijke uitvoering met created_at na started_at", /uitgevoerde poging niet vast te stellen/);
  const w2 = maakWereld({ A: 2 });
  const k2 = w2.jobs.find(x => x.name === "test-shard (3)" && x.run_attempt === 2);
  k2.created_at = k2.started_at;
  rood(w2, "c3: record in poging 2 met dezelfde uitvoering maar geen kopie-kenmerk", /lijkt geen kopie/);
  const w3 = maakWereld({ A: 2, uitv: { "test-shard-3": [{ a: 2, c: "success" }] } });
  w3.jobs.find(x => x.name === "test-shard (3)" && x.run_attempt === 2).runner_name = "";
  rood(w3, "c4: jobrecord zonder runner_name", /zonder runner_name/);
}
{
  const w = maakWereld();
  const a = w.artifacts.find(x => x.name === "resultaat-test-shard-1-a1");
  const z = Buffer.from(w.zips[a.id]); z[z.length - 30] ^= 1; w.zips[a.id] = z;
  rood(w, "c5: zip-bytes wijken af van de digest", /wijkt af van digest/);
  const w2 = maakWereld();
  const a2 = w2.artifacts.find(x => x.name === "resultaat-test-shard-1-a1");
  a2.digest = "sha256:kapot";
  rood(w2, "c6: ongeldige digest", /geen geldige digest/);
}
for (const [naam, ingangen, patroon] of [
  ["twee bestanden", [{ naam: "test-shard-1.json", data: Buffer.from("{}") }, { naam: "x.json", data: Buffer.from("{}") }], /verwacht precies/],
  ["verkeerde bestandsnaam", [{ naam: "test-shard-2.json", data: Buffer.from("{}") }], /verwacht precies/],
  ["padsprong", [{ naam: "../test-shard-1.json", data: Buffer.from("{}") }], /ongeldige bestandsnaam/]
]) {
  const w = maakWereld();
  const a = w.artifacts.find(x => x.name === "resultaat-test-shard-1-a1");
  w.zips[a.id] = maakZip(ingangen); a.digest = "sha256:" + sha(w.zips[a.id]);
  rood(w, `c7: zip-inhoud (${naam})`, patroon);
}
{
  const w = maakWereld(); w.context = { ...w.context, headSha: "e".repeat(40) };
  const r = rood(w, "c8a: head-SHA van de aggregatie wijkt af van rapporten en jobrecords", /headSha .* wijkt af/);
  ok(r.problemen.some(x => /head_sha/.test(x)), "c8a: ook de head_sha van de jobrecords wordt vergeleken");
}
rood(wijzigRapport(maakWereld(), "test-bouw-a1", r => { r.herkomst.baseSha = "e".repeat(40); }), "c8b: afwijkende baseSha", /baseSha .* wijkt af/);
rood(wijzigRapport(maakWereld(), "test-bouw-a1", r => { r.herkomst.githubSha = "e".repeat(40); r.herkomst.checkoutSha = "e".repeat(40); }), "c8c: afwijkende GITHUB_SHA en checkout", /githubSha .* wijkt af/);
rood(maakWereld({ ctx: ctxBasis(1, { checkoutSha: "e".repeat(40) }) }), "c8d: eigen checkout van de aggregatie is niet GITHUB_SHA", /eigen checkout/);
rood(wijzigRapport(maakWereld(), "checkpoint-shard-2-a1", r => { r.herkomst.runnerNaam = "GitHub Actions 1"; }), "c9: runnerNaam niet die van de uitvoering", /runnerNaam .* is niet de runner/);
rood(wijzigRapport(maakWereld(), "checkpoint-shard-2-a1", r => { r.herkomst.container = "andere@sha256:" + "0".repeat(64); }), "c10a: checkpoint met andere container", /container .* is niet/);
rood(wijzigRapport(maakWereld(), "test-shard-2-a1", r => { r.herkomst.container = IMG; }), "c10b: test-familie met container", /container .* is niet null/);
rood(maakWereld({ ctx: ctxBasis(1, { container: null }) }), "c10c: aggregatie zonder verwachte container", /context container/);
rood(wijzigRapport(maakWereld(), "test-shard-2-a1", r => { r.herkomst.jobId = "test-bouw"; }), "c11: jobId van een andere job", /jobId test-bouw is niet test-shards/);
{
  const w = maakWereld(); w.artifacts.push({ id: 7, name: "iets-anders", expired: false, digest: "sha256:" + "0".repeat(64) });
  rood(w, "c12a: onbekend artifact in de run", /onbekend artifact/);
  const w2 = maakWereld(); delete w2.zips[w2.artifacts.find(x => x.name === "resultaat-test-shard-3-a1").id];
  rood(w2, "c12b: niet opgehaald resultaat-artifact", /niet opgehaald/);
  const w3 = maakWereld(); w3.artifacts = w3.artifacts.filter(x => x.name !== "artifact-test-a1");
  rood(w3, "c13a: ontbrekend bouwartifact", /0 bouwartifacts artifact-test-a1/);
  const w4 = maakWereld(); w4.artifacts.push({ id: 8, name: "artifact-test-a2", expired: false, digest: "sha256:" + "0".repeat(64), workflow_run: { id: RUN } });
  w4.context.runAttempt = 2; w4.jobs.push(...w4.jobs.filter(j => j.run_attempt === 1).map(j => ({ ...j, id: j.id + 100000, run_attempt: 2, created_at: "2026-12-08T13:00:00Z" })));
  rood(w4, "c13b: nieuwer bouwartifact dan de uitgevoerde bouw", /nieuwer bouwartifact artifact-test-a2/);
  const w5 = maakWereld(); w5.artifacts.find(x => x.name === "resultaat-test-shard-4-a1").expired = true;
  rood(w5, "c14: verlopen geselecteerd artifact", /verlopen/);
  const w6 = maakWereld(); w6.artifacts.find(x => x.name === "resultaat-test-shard-4-a1").workflow_run.id = 1;
  rood(w6, "c15: artifact van een andere run", /hoort bij run 1/);
}
for (const slecht of ["failure", "cancelled", "skipped", undefined]) {
  const w = maakWereld(); w.needs["checkpoint-extra"] = slecht; if (slecht === undefined) delete w.needs["checkpoint-extra"];
  rood(w, `c16: needs ${slecht}`, /checkpoint-extra/);
}
{
  const w = maakWereld(); w.jobs.push({ ...w.jobs[0], id: 3, name: "shadow-onbekend" });
  rood(w, "c17a: onverwachte job in de run", /onverwachte job/);
  const w2 = maakWereld(); w2.jobs = w2.jobs.filter(j => j.name !== "checkpoint-shard (6)");
  rood(w2, "c17b: geen jobrecord voor een slot", /checkpoint-shard \(6\): geen jobrecord/);
  const w3 = maakWereld(); w3.jobs.find(j => j.name === "test-bouw").head_sha = "e".repeat(40);
  rood(w3, "c17c: jobrecord met andere head_sha", /head_sha/);
  const w4 = maakWereld(); const j4 = w4.jobs.find(j => j.name === "test-bouw"); w4.jobs.push({ ...j4, id: 4, runner_name: "GitHub Actions 2" });
  rood(w4, "c17d: twee jobrecords in dezelfde poging", /2 jobrecords in poging 1/);
}
rood(maakWereld({ ctx: ctxBasis(1, { baseSha: null }) }), "c18: pull_request zonder baseSha in de context", /baseSha ontbreekt/);
gelijk(beoordeel({ ...maakWereld(), jobs: null }).problemen.length > 0, true, "c19: ontbrekende jobgegevens zijn rood");

/* ---------- Neon-review C.4-2 (F-01–F-09): regressietests per bevinding ---------- */
const rec = (w, naam, a) => w.jobs.find(j => j.name === naam && j.run_attempt === a);
const zonder = (w, naam, a) => { w.jobs = w.jobs.filter(j => !(j.name === naam && j.run_attempt === a)); return w; };
const P1 = () => maakWereld({ A: 2, uitv: { "test-shard-3": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } });
/* F-01: volledige en aaneengesloten pogingketen */
rood(zonder(P1(), "test-shard (2)", 2), "F01a (Neon T1): record van de huidige poging ontbreekt (hoogste 1 < A 2)", /test-shard \(2\): 0 jobrecords in poging 2/);
rood(zonder(maakWereld({ A: 3, uitv: { "test-shard-3": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }), "test-shard (2)", 2), "F01b (Neon T2): gat in de kopieketen (poging 2 ontbreekt tussen 1 en 3)", /0 jobrecords in poging 2/);
{
  const w = maakWereld({ A: 3, uitv: { "test-shard-2": [{ a: 1, c: "success" }, { a: 2, c: "failure" }] } });
  const r1 = rec(w, "test-shard (2)", 1), r3 = rec(w, "test-shard (2)", 3);
  Object.assign(r3, { started_at: r1.started_at, completed_at: r1.completed_at, runner_id: r1.runner_id, runner_name: r1.runner_name, conclusion: "success" });
  rood(w, "F01c: poging 3 gelijk aan poging 1 met een afwijkende poging 2 ertussen (niet aaneengesloten)", /keten is niet aaneengesloten/);
}
rood(zonder(maakWereld({ A: 2, uitv: { "checkpoint-shard-5": [{ a: 2, c: "success" }] } }), "checkpoint-shard (5)", 1), "F01d: record van een eerdere poging (vóór de uitvoering) ontbreekt", /checkpoint-shard \(5\): 0 jobrecords in poging 1/);
{
  const w = P1(); const r = rec(w, "test-shard (3)", 1); w.jobs.push({ ...r, id: 777 });
  rood(w, "F01e: dubbel record in een verdrongen poging", /2 jobrecords in poging 1/);
}
rood(zonder(maakWereld({ A: 2 }), "checkpoint-plan", 2), "F01f: checkpoint-plan mist de huidige poging", /checkpoint-plan: 0 jobrecords in poging 2/);
/* F-02: geldige runner-ID en chronologische tijden */
{
  const w = P1();
  for (const j of w.jobs.filter(x => x.name === "test-shard (2)")) { j.runner_id = null; j.completed_at = "2026-12-08T09:00:00Z"; }
  const r = rood(w, "F02a (Neon T7): runner_id null en completed_at vóór started_at", /geldig runner_id/);
  ok(r.problemen.some(x => /completed_at vóór started_at/.test(x)), "F02a: ook de tijdsvolgorde wordt afgekeurd");
}
for (const [naam, v] of [["0", 0], ["tekst", "abc"], ["negatief", -3], ["breuk", 1.5]]) {
  const w = maakWereld(); rec(w, "checkpoint-bouw", 1).runner_id = v;
  rood(w, `F02b: runner_id ${naam}`, /geldig runner_id/);
}
{
  const w = maakWereld(); const j = rec(w, "test-bouw", 1); j.completed_at = "2026-12-08T09:59:00Z";
  rood(w, "F02c: alleen completed_at vóór started_at", /completed_at vóór started_at/);
  const w2 = P1(); rec(w2, "test-shard (3)", 1).status = "in_progress";
  rood(w2, "F02d: verdrongen poging niet afgerond", /record poging 1 heeft status in_progress/);
}
/* F-03: unieke numerieke jobidentiteit (check_run_id) */
rood(wijzigRapport(maakWereld(), "test-shard-4-a1", r => { r.herkomst.checkRunId = r.herkomst.checkRunId + 1; }), "F03a: checkRunId van een andere job", /checkRunId \d+ is niet de job-ID van de uitvoering/);
rood(wijzigRapport(maakWereld(), "test-shard-4-a1", r => { r.herkomst.checkRunId = null; }), "F03b: checkRunId null", /checkRunId null is niet de job-ID/);
rood(wijzigRapport(maakWereld(), "test-shard-4-a1", r => { r.herkomst.checkRunId = String(r.herkomst.checkRunId); }), "F03c: checkRunId als tekst", /checkRunId .* is niet de job-ID/);
{
  /* Een kopierecord heeft een nieuw id: het rapport draagt het id van de oorspronkelijke uitvoering. */
  const w = P1();
  const r = groen(w, "F03d: niet herhaalde slot bindt aan het id van de oorspronkelijke uitvoering, niet aan het kopierecord");
  const s = r.provenance.slots.find(x => x.slot === "test-shard-1");
  ok(s.job.oorspronkelijkId === rec(w, "test-shard (1)", 1).id && s.job.laatsteId === rec(w, "test-shard (1)", 2).id && s.job.oorspronkelijkId !== s.job.laatsteId, "F03d: oorspronkelijk id ≠ kopie-id, provenance bevat beide");
  rood(wijzigRapport(P1(), "test-shard-1-a1", x => { x.herkomst.checkRunId = rec(w, "test-shard (1)", 2).id; }), "F03e: rapport met het id van het kopierecord", /checkRunId .* is niet de job-ID/);
}
/* F-05: plan- en aggregatiejobs */
{ const w = maakWereld(); rec(w, "checkpoint-plan", 1).head_sha = "e".repeat(40); rood(w, "F05a (Neon T3): checkpoint-plan met afwijkende head_sha", /checkpoint-plan: jobrecord head_sha/); }
{ const w = maakWereld(); const ag = rec(w, "checkpoint", 1); ag.run_attempt = 99; ag.head_sha = "e".repeat(40); rood(w, "F05b (Neon T4): aggregatierecord met run_attempt 99 en andere head_sha", /checkpoint: jobrecord uit poging 99 is hoger/); }
{ const w = maakWereld({ A: 2 }); rec(w, "checkpoint", 1).head_sha = "e".repeat(40); rood(w, "F05c: eerdere aggregatie met andere head_sha", /checkpoint: jobrecord poging 1 heeft head_sha/); }
{ const w = maakWereld(); Object.assign(rec(w, "checkpoint", 1), { status: "completed", conclusion: "success" }); rood(w, "F05d: aggregatierecord van de huidige poging is al afgerond", /verwacht in_progress\/null/); }
rood(maakWereld({ ctx: ctxBasis(1, { checkRunId: 1 }) }), "F05e: aggregatierecord is niet deze job (check_run_id)", /heeft id \d+, maar deze job heeft check_run_id 1/);
rood(maakWereld({ ctx: ctxBasis(1, { runnerNaam: "GitHub Actions 1" }) }), "F05f: aggregatierecord op een andere runner", /maar deze job draait op GitHub Actions 1/);
rood(maakWereld({ ctx: ctxBasis(1, { checkRunId: null }) }), "F05g: context zonder check_run_id", /context checkRunId ontbreekt/);
rood(maakWereld({ ctx: ctxBasis(1, { runnerNaam: "" }) }), "F05h: context zonder runnernaam", /context runnerNaam ontbreekt/);
rood(zonder(maakWereld({ A: 2 }), "checkpoint", 1), "F05i: eerdere aggregatiepoging ontbreekt", /checkpoint: 0 jobrecords in poging 1/);
{ const w = maakWereld({ A: 2 }); rec(w, "checkpoint", 1).status = "in_progress"; rood(w, "F05j: twee lopende aggregaties", /checkpoint: record poging 1 heeft status in_progress/); }
{
  const w = maakWereld({ A: 2 }); Object.assign(rec(w, "checkpoint", 1), { conclusion: "failure" });
  const r = groen(w, "F05k: eerdere aggregatie mislukt, huidige loopt: groen");
  ok(r.provenance.plan && r.provenance.aggregatie && r.provenance.aggregatie.poging === 2 && r.provenance.aggregatie.status === "in_progress", "F05k: plan en aggregatie in provenance");
}
/* F-06: event en ref verplicht en passend */
rood(maakWereld({ ctx: ctxBasis(1, { event: null, ref: null, baseSha: null }) }), "F06a (Neon T5): event en ref null", /context event null/);
for (const [naam, o, patroon] of [
  ["event push", { event: "push", ref: "refs/heads/main", baseSha: null }, /context event "push"/],
  ["ref null bij pull_request", { ref: null }, /context ref null/],
  ["ref leeg", { ref: "" }, /context ref ""/],
  ["branch-ref bij pull_request", { ref: "refs/heads/main" }, /past niet bij pull_request/],
  ["pull-ref bij workflow_dispatch", { event: "workflow_dispatch", ref: "refs/pull/7/merge", headSha: G, baseSha: null }, /past niet bij workflow_dispatch/],
  ["ref zonder refs/", { event: "workflow_dispatch", ref: "main", headSha: G, baseSha: null }, /past niet bij workflow_dispatch/]
]) rood(maakWereld({ ctx: ctxBasis(1, o) }), `F06b: ${naam}`, patroon);
/* F-07: binding aan de juiste run en een geldig bouwartifact */
{ const w = maakWereld(); for (const a of w.artifacts) delete a.workflow_run; rood(w, "F07a (Neon T6): artifacts zonder workflow_run", /workflow_run ontbreekt/); }
{ const w = maakWereld(); w.artifacts.find(a => a.name === "artifact-test-a1").workflow_run = null; rood(w, "F07b: bouwartifact met workflow_run null", /artifact-test-a1 hoort bij run .*onbekend/); }
{ const w = maakWereld(); w.artifacts.find(a => a.name === "resultaat-test-shard-1-a1").workflow_run.id = String(RUN); rood(w, "F07c: workflow_run.id als tekst", /resultaat-test-shard-1-a1 hoort bij run "900"/); }
{ const w = maakWereld(); w.artifacts.find(a => a.name === "artifact-test-a1").expired = true; rood(w, "F07d (Neon T8): verlopen bouwartifact", /bouwartifact artifact-test-a1 is verlopen/); }
{ const w = maakWereld(); delete w.artifacts.find(a => a.name === "artifact-checkpoint-a1").expired; rood(w, "F07e: bouwartifact zonder expired-status", /expired is geen boolean/); }
{
  /* Positief: een verlopen VERDRONGEN resultaat-artifact uit een oudere poging blijft toegestaan. */
  const w = P1(); w.artifacts.find(a => a.name === "resultaat-test-shard-3-a1").expired = true;
  const r = groen(w, "F07f: verlopen verdrongen resultaat uit poging 1 is groen");
  ok(/onleesbaar \(verlopen\)/.test(r.provenance.slots.find(x => x.slot === "test-shard-3").verdrongen[0].uitkomst), "F07f: verdrongen poging staat als verlopen in provenance");
}
/* F-09: API-invoer */
{ const w = maakWereld(); w.jobs[3].id = w.jobs[2].id; rood(w, "F09a: dubbel job-id", /job-id \d+ komt meer dan één keer voor/); }
{ const w = maakWereld(); w.jobs[0].id = "12"; rood(w, "F09b: job-id als tekst", /zonder geldig numeriek id/); }
{ const w = maakWereld(); w.artifacts[1].id = w.artifacts[0].id; rood(w, "F09c: dubbel artifact-id", /artifact-id \d+ komt meer dan één keer voor/); }
{ const w = maakWereld(); w.artifacts.push(null); rood(w, "F09d: artifactrecord null", /artifactrecord is geen object/); }
/* Positief: gedeeltelijke reruns en eerder overgeslagen jobs (o.a. Neon T13/T14) */
{
  const w = maakWereld({ A: 2, uitv: { "test-bouw": [{ a: 1, c: "failure" }, { a: 2, c: "success" }], ...Object.fromEntries(sleutels.filter(k => k.startsWith("test-shard")).map(k => [k, [{ a: 2, c: "success" }]])) } });
  ok(w.jobs.filter(j => j.conclusion === "skipped" && j.run_attempt === 1).length === K && w.jobs.filter(j => j.conclusion === "skipped").every(j => j.runner_id === null), "P-T14: fixture heeft overgeslagen shardrecords zonder runner in poging 1");
  groen(w, "P-T14: bouw faalt in poging 1, shards overgeslagen, alles in poging 2: groen");
}
{
  const w = maakWereld({ A: 3, uitv: { "test-shard-4": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } });
  const a1 = w.artifacts.find(a => a.name === "resultaat-test-shard-4-a1"), a2 = w.artifacts.find(a => a.name === "resultaat-test-shard-4-a2");
  const z1 = w.zips[a1.id], z2 = w.zips[a2.id]; delete w.zips[a1.id]; delete w.zips[a2.id];
  a1.id = 13568695635; a2.id = 13568243588; w.zips[a1.id] = z1; w.zips[a2.id] = z2;
  const r = groen(w, "P-T13: E108-geval (poging 2 heeft een lager artifact-ID dan de mislukte poging 1): groen");
  const s = r.provenance.slots.find(x => x.slot === "test-shard-4");
  ok(s.job.poging === 2 && s.artifact.id === 13568243588 && s.verdrongen.length === 1 && s.verdrongen[0].artifactId === 13568695635, "P-T13: poging 2 gekozen, poging 1 verdrongen");
}
groen(maakWereld({ A: 4, uitv: { "checkpoint-extra": [{ a: 1, c: "failure" }, { a: 3, c: "success" }], "test-shard-6": [{ a: 1, c: "failure" }, { a: 2, c: "failure" }, { a: 4, c: "success" }] } }), "P-multi: vier pogingen met verschillende herhaalde slots: groen");
/* ---------- Neon-herreview C.4-2 (T15–T17): regressietests ---------- */
/* T15: tegenstrijdige uitkomst tussen oorspronkelijk uitvoeringsrecord en kopie */
{ const w = P1(); rec(w, "test-shard (2)", 1).conclusion = "failure"; rood(w, "T15a (Neon T15): oorspronkelijk a1 failure, kopie a2 success", /test-shard \(2\): kopieketen tegenstrijdig: poging 1 is completed\/failure, poging 2 is completed\/success/); }
{ const w = maakWereld({ A: 3 }); rec(w, "test-shard (1)", 2).conclusion = "cancelled"; rood(w, "T15b: middelste kopie a2 cancelled in keten a1..a3", /test-shard \(1\): kopieketen tegenstrijdig: poging 2 is completed\/cancelled/); }
{ const w = maakWereld({ A: 2 }); rec(w, "checkpoint-plan", 1).conclusion = "neutral"; rood(w, "T15c: checkpoint-plan origineel neutral, kopie success", /checkpoint-plan: kopieketen tegenstrijdig/); }
/* T16: afwijkende head_sha in eerdere jobrecords */
{ const w = P1(); rec(w, "test-shard (2)", 1).head_sha = "e".repeat(40); rood(w, "T16a (Neon T16): oorspronkelijk a1 andere head_sha dan kopie a2", /test-shard \(2\): record poging 1 heeft head_sha e{40}, afwijkend van poging 2/); }
{ const w = P1(); rec(w, "test-shard (3)", 1).head_sha = "e".repeat(40); rood(w, "T16b: verdrongen mislukte poging a1 met andere head_sha", /test-shard \(3\): record poging 1 heeft head_sha/); }
{ const w = maakWereld({ A: 2, uitv: { "checkpoint-shard-5": [{ a: 2, c: "success" }] } }); rec(w, "checkpoint-shard (5)", 1).head_sha = "e".repeat(40); rood(w, "T16c: overgeslagen record a1 met andere head_sha", /checkpoint-shard \(5\): record poging 1 heeft head_sha/); }
{ const w = maakWereld({ A: 2 }); rec(w, "checkpoint-plan", 1).head_sha = "e".repeat(40); rood(w, "T16d: checkpoint-plan a1 andere head_sha dan a2", /checkpoint-plan: record poging 1 heeft head_sha/); }
{ const w = maakWereld({ A: 3, uitv: { "checkpoint-extra": [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }); rec(w, "checkpoint-extra", 3).head_sha = "e".repeat(40); rood(w, "T16e: huidige kopie a3 wijkt af van de eerdere records en de context", /checkpoint-extra: record poging 2 heeft head_sha b{40}, afwijkend van poging 3/); }
/* T17: actief aggregatierecord met geldig positief numeriek runner_id */
for (const [naam, v] of [["null", null], ["0", 0], ["tekst", "5001"], ["negatief", -1], ["breuk", 1.5]]) {
  const w = maakWereld(); rec(w, "checkpoint", 1).runner_id = v;
  rood(w, `T17 (Neon T17): actief aggregatierecord runner_id ${naam}`, /checkpoint: record van poging 1 zonder geldig runner_id/);
}
{ const w = maakWereld({ A: 3 }); delete rec(w, "checkpoint", 3).runner_id; rood(w, "T17: actief aggregatierecord in poging 3 zonder runner_id", /checkpoint: record van poging 3 zonder geldig runner_id/); }
/* Positief na T15–T17: kopieketens, gedeeltelijke reruns en overgeslagen records blijven groen */
groen(maakWereld({ A: 3 }), "T15–T17 positief: alle slots origineel a1 met kopieën a2 en a3: groen");
groen(maakWereld({ A: 3, uitv: { "test-shard-1": [{ a: 1, c: "failure" }, { a: 2, c: "failure" }, { a: 3, c: "success" }] } }), "T15–T17 positief: twee mislukte pogingen, uitvoering in a3: groen");
groen(maakWereld({ A: 3, uitv: { "checkpoint-shard-2": [{ a: 3, c: "success" }] } }), "T15–T17 positief: twee overgeslagen records vóór de uitvoering in a3: groen");
{ const w = maakWereld({ A: 2 }); const r = groen(w, "T15–T17 positief: aggregatie a1 afgerond, a2 actief met runner_id: groen"); ok(Number.isInteger(rec(w, "checkpoint", 2).runner_id) && r.provenance.aggregatie.poging === 2, "T15–T17 positief: actief aggregatierecord heeft numeriek runner_id"); }

/* ---------- P32-C D1: de echte ketens T.KETENS.test (vereiste check `test`) en T.KETENS.checkpoint (checkpoint) ---------- */
{
  gelijk(H.valideerKeten(T.KETENS.test), [], "D1: keten test is geldig");
  gelijk(H.valideerKeten(T.KETENS.checkpoint), [], "D2: keten checkpoint is geldig");
  gelijk(H.valideerKeten(BEIDE), [], "D1: testlokale keten met beide families is geldig");
  for (const [kn, slot, bouw] of [["test", "test-shard-4", "test-bouw"], ["checkpoint", "checkpoint-shard-4", "checkpoint-bouw"]]) {
    const keten = T.KETENS[kn], fam = keten.families[0], shardJob = `${T.JOB_PREFIX[fam]}-shards`;
    const andereKeten = kn === "test" ? T.KETENS.checkpoint : T.KETENS.test;
    const W = (o = {}) => maakWereld({ keten, ...o });
    const r = groen(W(), `D1 ${kn}: alle shards geslaagd is groen`);
    gelijk(r.provenance.keten, kn, `D1 ${kn}: provenance noemt de keten`);
    gelijk(r.provenance.slots.map(x => x.slot), H.slots(K, keten.families).map(H.slotSleutel), `D1 ${kn}: precies de slots van de eigen familie`);
    groen(W({ A: 2, uitv: { [slot]: [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }), `D1 ${kn}: shard mislukt in poging 1, geslaagd in poging 2 is groen`);
    rood(W({ uitv: { [slot]: [{ a: 1, c: "failure" }] } }), `D1 ${kn}: één shard mislukt`);
    { const w = W(); w.needs[shardJob] = "failure"; rood(w, `D1 ${kn}: needs ${shardJob} failure (o.a. canarie of controle rood)`, new RegExp(shardJob)); }
    { const w = W(); w.needs[keten.planJob] = "failure"; rood(w, `D1 ${kn}: needs ${keten.planJob} failure`, new RegExp(keten.planJob)); }
    { const w = W(); w.needs[shardJob] = "cancelled"; rood(w, `D1 ${kn}: needs ${shardJob} cancelled (verouderde head)`, new RegExp(shardJob)); }
    { const w = W(); w.needs[shardJob] = "skipped"; rood(w, `D1 ${kn}: needs ${shardJob} skipped`, new RegExp(shardJob)); }
    { const w = W(); delete w.needs[shardJob]; rood(w, `D1 ${kn}: needs zonder ${shardJob}`, new RegExp(shardJob)); }
    { const w = W(); w.needs[andereKeten.verwachteJobs[1]] = "success"; rood(w, `D1 ${kn}: needs met een job van de andere keten`); }
    { const w = W(); rec(w, H.jobNaam({ familie: fam, rol: "shard", shard: 4 }), 1).conclusion = "cancelled"; rood(w, `D1 ${kn}: jobrecord shard 4 geannuleerd`); }
    { const w = W(); w.jobs = w.jobs.filter(j => j.name !== H.jobNaam({ familie: fam, rol: "shard", shard: 6 })); rood(w, `D1 ${kn}: jobrecord shard 6 ontbreekt`, /geen jobrecord/); }
    { const w = W(); w.artifacts = w.artifacts.filter(a => a.name !== `resultaat-${slot}-a1`); rood(w, `D1 ${kn}: resultaat-artifact van shard 4 ontbreekt`); }
    { const w = W(); w.artifacts = w.artifacts.filter(a => a.name !== H.bouwArtifactNaam(fam, 1)); rood(w, `D1 ${kn}: bouwartifact ontbreekt`); }
    { const w = W(); const a = w.artifacts.find(x => x.name === `resultaat-${slot}-a1`); a.digest = "sha256:" + "0".repeat(64); rood(w, `D1 ${kn}: verkeerde artifact-digest`); }
    rood(wijzigRapport(W(), `${slot}-a1`, x => { x.herkomst.artifactBoomhash = "9".repeat(64); }), `D1 ${kn}: verkeerde boomhash in de shardbinding`);
    rood(wijzigRapport(W(), `${slot}-a1`, x => { x.herkomst.headSha = "e".repeat(40); }), `D1 ${kn}: rapport van een andere head`);
    rood(wijzigRapport(W(), `${slot}-a1`, x => { x.commandosSha256 = "0".repeat(64); }), `D1 ${kn}: verkeerde commandohash`);
    rood(wijzigRapport(W(), `${slot}-a1`, x => { x.klaar = false; }), `D1 ${kn}: onvolledig rapport (klaar false)`);
    rood(wijzigRapport(W(), `${slot}-a1`, x => { x.commandos.pop(); }), `D1 ${kn}: rapport mist een commando`);
    rood(wijzigRapport(W(), `${bouw}-a1`, x => { x.commandos[0].status = 1; }), `D1 ${kn}: bouwrapport met een mislukt commando`);
    rood(pakIn(W(), { inhoud: { [`${slot}-a1`]: Buffer.from("{") } }), `D1 ${kn}: rapport is geen geldige JSON`);
    { const w = W(); rec(w, H.jobNaam({ familie: fam, rol: "shard", shard: 2 }), 1).head_sha = "e".repeat(40); rood(w, `D1 ${kn}: jobrecord van een verouderde head`, /head_sha/); }
    { const w = W({ ctx: ctxBasis(1, { container: kn === "test" ? IMG : null }) }); rood(w, `D1 ${kn}: verkeerde container in de context`, /container/); }
    /* Artifacts en jobs van de andere familie horen niet in deze keten. */
    const ander = maakWereld({ keten: andereKeten });
    { const w = W(); w.artifacts.push({ ...ander.artifacts.find(a => a.name.startsWith("resultaat-")), id: 99999 }); rood(w, `D1 ${kn}: resultaat-artifact van de andere familie`); }
    { const w = W(); w.jobs.push({ ...ander.jobs.find(j => /-shard \(1\)$/.test(j.name)), id: 99998 }); rood(w, `D1 ${kn}: jobrecord van de andere familie`); }
    { const w = W(); w.keten = undefined; rood(w, `D1 ${kn}: zonder keten`, /keten ontbreekt/); }
    { const w = W(); w.keten = { ...keten, verwachteJobs: keten.verwachteJobs.slice(0, -1) }; rood(w, `D1 ${kn}: keten met onvolledige verwachteJobs`, /verwachteJobs wijkt af/); }
    { const w = W(); w.keten = BEIDE; rood(w, `D1 ${kn}: dezelfde run beoordeeld met beide families is rood (slots ontbreken)`); }
  }
  /* Een run met beide families (zoals de oude Shadow-run) is voor geen van beide echte ketens groen. */
  rood(Object.assign(maakWereld(), { keten: T.KETENS.test }), "D1: run met beide families als keten test");
  rood(Object.assign(maakWereld(), { keten: T.KETENS.checkpoint }), "D1: run met beide families als keten checkpoint");
}

/* ---------- P32-C D2: aanvullende verplichte job checkpoint-browsers in keten checkpoint ---------- */
{
  const keten = T.KETENS.checkpoint, BJ = "checkpoint-browsers";
  const W = (o = {}) => maakWereld({ keten, ...o });
  const r = groen(W(), "D2: keten checkpoint met geslaagde checkpoint-browsers is groen");
  gelijk(r.provenance.aanvullend.map(x => [x.job, x.status, x.conclusie, x.poging]), [[BJ, "completed", "success", 1]], "D2: provenance legt de aanvullende job vast");
  ok(H.samenvatting(r.provenance).includes(`Aanvullende verplichte job ${BJ}`), "D2: stapsamenvatting noemt de aanvullende job");
  for (const slecht of ["failure", "cancelled", "skipped", "", undefined]) {
    const w = W(); w.needs[BJ] = slecht; if (slecht === undefined) delete w.needs[BJ];
    rood(w, `D2: needs ${BJ} ${JSON.stringify(slecht)}`, new RegExp(BJ));
  }
  rood(zonder(W(), BJ, 1), "D2: geen jobrecord voor checkpoint-browsers", /checkpoint-browsers: (geen jobrecord|0 jobrecords)/);
  rood(W({ uitv: { [`aanv:${BJ}`]: [{ a: 1, c: "failure" }] } }), "D2: checkpoint-browsers mislukt (record failure), ook met needs success", /checkpoint-browsers: laatste uitvoering \(poging 1\) is completed\/failure/);
  { const w = W(); rec(w, BJ, 1).status = "in_progress"; rec(w, BJ, 1).conclusion = null; rood(w, "D2: checkpoint-browsers nog niet afgerond", /checkpoint-browsers: laatste uitvoering/); }
  { const w = W(); rec(w, BJ, 1).head_sha = "e".repeat(40); rood(w, "D2: checkpoint-browsers voor een andere head", /checkpoint-browsers: jobrecord head_sha/); }
  { const w = W(); w.jobs.push({ ...rec(w, BJ, 1), id: 77777 }); rood(w, "D2: twee records van checkpoint-browsers in dezelfde poging", /checkpoint-browsers: 2 jobrecords in poging 1/); }
  { const w = W(); w.jobs.push({ ...rec(w, "checkpoint-plan", 1), id: 77778, name: "checkpoint-npm-test" }); rood(w, "D2: de vervangen seriële job checkpoint-npm-test in de run is onverwacht", /onverwachte job in de run: checkpoint-npm-test/); }
  /* Rerun van alleen checkpoint-browsers: poging 1 mislukt, poging 2 geslaagd is groen; poging 2 mislukt of ontbrekende poging 1 is rood. */
  groen(W({ A: 2, uitv: { [`aanv:${BJ}`]: [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }), "D2: checkpoint-browsers mislukt in poging 1 en geslaagd in poging 2 is groen");
  rood(W({ A: 2, uitv: { [`aanv:${BJ}`]: [{ a: 1, c: "success" }, { a: 2, c: "failure" }] } }), "D2: checkpoint-browsers geslaagd in poging 1 maar mislukt in poging 2", /checkpoint-browsers/);
  rood(zonder(W({ A: 2 }), BJ, 1), "D2: pogingketen van checkpoint-browsers is niet aaneengesloten", /checkpoint-browsers: 0 jobrecords in poging 1/);
  /* Keten test heeft geen aanvullende jobs: een record van checkpoint-browsers is daar onverwacht. */
  { const w = maakWereld({ keten: T.KETENS.test }); w.jobs.push({ ...rec(w, "test-plan", 1), id: 77779, name: BJ }); rood(w, "D2: checkpoint-browsers in een run van keten test", /onverwachte job in de run: checkpoint-browsers/); }
  /* Ketencontract van de aanvullende jobs. */
  for (const [naam, aj] of [["geen lijst", "checkpoint-browsers"], ["lege naam", [""]], ["dubbel", [BJ, BJ]], ["botst met een slot", ["checkpoint-bouw"]], ["ontbreekt", undefined]]) {
    const k = { ...keten, aanvullendeJobs: aj };
    ok(H.valideerKeten(k).length > 0, `D2: keten met aanvullendeJobs (${naam}) is ongeldig`);
  }
  gelijk(H.valideerKeten({ ...keten, verwachteJobs: keten.verwachteJobs.filter(x => x !== BJ) }).length > 0, true, "D2: verwachteJobs zonder checkpoint-browsers wijkt af van de keten");
  { const w = W(); w.keten = { ...keten, aanvullendeJobs: [], verwachteJobs: keten.verwachteJobs.filter(x => x !== BJ) }; rood(w, "D2: keten zonder checkpoint-browsers: de job in de run is onverwacht", /onverwachte job in de run: checkpoint-browsers/); }
  /* Lifecyclehook in package.json: de herkomstbeoordeling van beide ketens is rood, ook als alles verder groen is. */
  for (const k of [T.KETENS.test, T.KETENS.checkpoint]) {
    const w = maakWereld({ keten: k }); w.p = { ...w.p, hooks: [{ hook: "pretest", voor: "test", soort: "pre" }] };
    rood(w, `D2: keten ${k.naam} met een npm-lifecyclehook pretest`, /npm-lifecyclehook pretest/);
    const w2 = maakWereld({ keten: k }); const { hooks: _h, ...zonder } = w2.p; w2.p = zonder;
    rood(w2, `D2: keten ${k.naam} met een plan zonder hookcontrole`, /hooks ontbreekt/);
  }
  /* De vroegere naam van de keten is niet meer beschikbaar (geen shadow-keten): CLI geeft exit 2. */
  gelijk(Object.keys(T.KETENS).includes("shadow"), false, "D2: keten shadow bestaat niet meer");
}

/* ---------- Zip-lezer ---------- */
{
  const data = Buffer.from('{"a":1}');
  gelijk(H.leesZip(maakZip([{ naam: "x.json", data }]))[0].data.toString(), '{"a":1}', "zip: deflate wordt gelezen");
  const z = maakZip([{ naam: "x.json", data }], 0);
  const crcFout = Buffer.from(z); crcFout.writeUInt32LE(1, 14 + 0); crcFout.writeUInt32LE(1, z.length - 22 - (46 + 6) + 16);
  assert.throws(() => H.leesZip(crcFout), /CRC/); n++;
  const versleuteld = Buffer.from(z); versleuteld.writeUInt16LE(1, z.length - 22 - (46 + 6) + 8);
  assert.throws(() => H.leesZip(versleuteld), /versleutelde/); n++;
  const methode = Buffer.from(z); methode.writeUInt16LE(99, z.length - 22 - (46 + 6) + 10);
  assert.throws(() => H.leesZip(methode), /compressiemethode/); n++;
  assert.throws(() => H.leesZip(Buffer.from("geen zip")), /geen zip/); n++;
  assert.throws(() => H.leesZip(z.subarray(0, z.length - 5)), /geen zip/); n++;
  gelijk(H.crc32(Buffer.from("123456789")), 0xcbf43926, "crc32 standaardvector");
  /* F-09: EOCD, schijven, ZIP64 en grenzen van de centrale map */
  const E = z.length - 22, C = z.length - 22 - (46 + 6);
  const met = (buf, f) => { const b = Buffer.from(buf); f(b); return b; };
  assert.throws(() => H.leesZip(Buffer.concat([z, Buffer.from("TRAILING_JUNK")])), /bytes na het einde/); n++;
  const commentaar = met(Buffer.concat([z, Buffer.from("abc")]), b => b.writeUInt16LE(3, E + 20));
  gelijk(H.leesZip(commentaar)[0].data.toString(), '{"a":1}', "F09 zip: geldig EOCD-commentaar wordt geaccepteerd");
  assert.throws(() => H.leesZip(met(Buffer.concat([z, Buffer.from("abc")]), b => b.writeUInt16LE(5, E + 20))), /bytes na het einde|einde centrale map/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt16LE(1, E + 4))), /meerdere schijven/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt16LE(1, E + 6))), /meerdere schijven/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt16LE(2, E + 8))), /meerdere schijven/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt32LE(0xffffffff, E + 12))), /zip64/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt32LE(0xffffffff, C + 20))), /zip64/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt32LE(0xffffffff, C + 24))), /zip64/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt32LE(b.readUInt32LE(E + 12) - 1, E + 12))), /sluit niet aan/); n++;
  const gat = Buffer.concat([z.subarray(0, E), Buffer.from("XX"), z.subarray(E)]);
  assert.throws(() => H.leesZip(gat), /sluit niet aan/); n++;
  assert.throws(() => H.leesZip(met(z, b => b.writeUInt32LE(b.readUInt32LE(C + 20) + 10, C + 20))), /gegevensgebied/); n++;
  /* Neon T10: zip-bom (10 MB nullen, gespoofte usize 100) */
  const bom = zlib.deflateRawSync(Buffer.alloc(10 * 1024 * 1024));
  const bz = maakZip([{ naam: "x.json", data: Buffer.from("{}") }]);
  const nb = 6, lc = 30 + nb, bc = bz.length - 22 - (46 + nb);
  const bomZip = Buffer.concat([bz.subarray(0, lc), bom, bz.subarray(lc + (bc - lc))]);
  bomZip.writeUInt32LE(bom.length, 18); bomZip.writeUInt32LE(100, 22);
  const cb = lc + bom.length; bomZip.writeUInt32LE(bom.length, cb + 20); bomZip.writeUInt32LE(100, cb + 24);
  bomZip.writeUInt32LE(cb, bomZip.length - 22 + 16);
  assert.throws(() => H.leesZip(bomZip), /larger than 5242880 bytes/); n++;
}

/* ---------- Binding, stempelen, herkomst uit de omgeving ---------- */
{
  const env = { GITHUB_RUN_ATTEMPT: "2", CI_PRODUCENT_POGING: "1", CI_ARTIFACT_NAAM: "artifact-test-a1", CI_VERWACHTE_BOOMHASH: "1".repeat(64) };
  gelijk(H.valideerBinding(env, "test"), [], "binding: geldige needs-outputs");
  for (const [naam, w] of [["lege naam", { CI_ARTIFACT_NAAM: "" }], ["andere familie", { CI_ARTIFACT_NAAM: "artifact-checkpoint-a1" }], ["naam zonder poging", { CI_ARTIFACT_NAAM: "artifact-test" }],
    ["lege boomhash", { CI_VERWACHTE_BOOMHASH: "" }], ["lege poging", { CI_PRODUCENT_POGING: "" }], ["poging hoger dan huidig", { CI_PRODUCENT_POGING: "3", CI_ARTIFACT_NAAM: "artifact-test-a3" }],
    ["poging en naam verschillen", { CI_PRODUCENT_POGING: "2" }], ["geen huidige poging", { GITHUB_RUN_ATTEMPT: undefined }]]) {
    ok(H.valideerBinding({ ...env, ...w }, "test").length > 0, `binding: ${naam} is rood`);
  }
  const bouw = { familie: "test", rol: "bouw", klaar: true, herkomst: { artifactNaam: null } };
  gelijk(H.stempelBouw(bouw, "1".repeat(64), "test", 2), { fouten: [], naam: "artifact-test-a2" }, "stempel: naam per poging");
  gelijk([bouw.herkomst.artifactNaam, bouw.herkomst.artifactProducentPoging], ["artifact-test-a2", 2], "stempel: velden in het bouwrapport");
  for (const [naam, args] of [["onafgerond", [{ ...bouw, klaar: false }, "1".repeat(64), "test", 1]], ["andere familie", [bouw, "1".repeat(64), "checkpoint", 1]],
    ["geen boomhash", [bouw, "", "test", 1]], ["geen poging", [bouw, "1".repeat(64), "test", NaN]], ["geen rapport", [null, "1".repeat(64), "test", 1]]]) {
    ok(H.stempelBouw(...args).fouten.length > 0, `stempel: ${naam} is rood`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-herkomst-"));
  try {
    const ev = path.join(tmp, "event.json");
    fs.writeFileSync(ev, JSON.stringify({ pull_request: { head: { sha: HEAD }, base: { sha: BASE } } }));
    const nep = args => (args[1] === "HEAD" ? G : TREE);
    const h = H.herkomstUitOmgeving({ GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "2", GITHUB_JOB: "test-shards", CI_CHECK_RUN_ID: "4242", CI_RUNNER_NAAM: "GitHub Actions 7", GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: ev, GITHUB_REF: "refs/pull/7/merge", GITHUB_SHA: G }, { naam: "artifact-test-a1", boomhash: BOOM.test, poging: 1 }, nep);
    gelijk(h, { runId: 900, runAttempt: 2, jobId: "test-shards", checkRunId: 4242, runnerNaam: "GitHub Actions 7", event: "pull_request", ref: "refs/pull/7/merge", githubSha: G, headSha: HEAD, baseSha: BASE, checkoutSha: G, treeSha: TREE, container: null, artifactNaam: "artifact-test-a1", artifactBoomhash: BOOM.test, artifactProducentPoging: 1 }, "herkomst uit de omgeving (pull_request)");
    gelijk(Object.keys(h), [...H.HERKOMST_VELDEN], "herkomst bevat exact de verplichte velden");
    const d = H.herkomstUitOmgeving({ GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: G }, {}, () => null);
    ok(d.headSha === G && d.baseSha === null && d.runId === null && d.checkRunId === null && d.checkoutSha === null, "herkomst bij workflow_dispatch; ontbrekende waarden worden null (aggregatie keurt af)");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/* ---------- CLI: verifieer-dekking herkomst, run-fase binding/extra-rapport ---------- */
{
  const map = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-herkomst-cli-"));
  try {
    const schrijfWereld = w => {
      fs.rmSync(path.join(map, "zips"), { recursive: true, force: true });
      fs.mkdirSync(path.join(map, "zips"), { recursive: true });
      fs.writeFileSync(path.join(map, "jobs.json"), JSON.stringify(w.jobs));
      fs.writeFileSync(path.join(map, "artifacts.json"), JSON.stringify(w.artifacts));
      for (const [id, z] of Object.entries(w.zips)) fs.writeFileSync(path.join(map, "zips", `${id}.zip`), z);
      fs.writeFileSync(path.join(map, "context.json"), JSON.stringify(w.context));
    };
    const cli = (...a) => spawnSync("node", [path.join(__dirname, "verifieer-dekking.js"), "herkomst", map, ...a], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
    const prov = path.join(map, "provenance.json");
    const ctxPad = path.join(map, "context.json");
    /* D1: de CLI beoordeelt altijd precies één keten (--keten test|checkpoint); zonder of met een onbekende keten exit 2. */
    for (const [kn, slot] of [["test", "test-shard-3"], ["checkpoint", "checkpoint-shard-3"]]) {
      const keten = T.KETENS[kn];
      const needs = JSON.stringify(Object.fromEntries(keten.verwachteJobs.map(j => [j, "success"])));
      schrijfWereld(maakWereld({ keten, A: 2, uitv: { [slot]: [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }));
      const r0 = cli("--keten", kn, "--jobs", needs, "--context", ctxPad, "--uit", prov);
      gelijk(r0.status, 0, `CLI herkomst ${kn}: groen bij p1 (${r0.stderr.slice(0, 300)})`);
      const pv = JSON.parse(fs.readFileSync(prov, "utf8"));
      ok(pv.oordeel === "GROEN" && pv.keten === kn && pv.slots.find(s => s.slot === slot).verdrongen.length === 1, `CLI herkomst ${kn}: provenance.json met oordeel, keten en verdrongen poging`);
      const shardJob = keten.verwachteJobs.find(j => j.endsWith("-shards"));
      ok(cli("--keten", kn, "--jobs", JSON.stringify({ ...JSON.parse(needs), [shardJob]: "failure" }), "--context", ctxPad, "--uit", prov).status === 1 && JSON.parse(fs.readFileSync(prov, "utf8")).oordeel === "ROOD", `CLI herkomst ${kn}: rood bij gefaalde needs, provenance ROOD`);
      ok(cli("--keten", kn, "--jobs", JSON.stringify({ ...JSON.parse(needs), [shardJob]: "cancelled" }), "--context", ctxPad).status === 1, `CLI herkomst ${kn}: rood bij geannuleerde needs`);
      const ander = kn === "test" ? "checkpoint" : "test";
      ok(cli("--keten", ander, "--jobs", JSON.stringify(Object.fromEntries(T.KETENS[ander].verwachteJobs.map(j => [j, "success"]))), "--context", ctxPad).status === 1, `CLI herkomst ${kn}: dezelfde run beoordeeld als keten ${ander} is rood`);
      ok(cli("--jobs", needs, "--context", ctxPad).status === 2, `CLI herkomst ${kn}: zonder --keten exit 2`);
      ok(cli("--keten", "beide", "--jobs", needs, "--context", ctxPad).status === 2, `CLI herkomst ${kn}: onbekende keten exit 2`);
    }
    const needs = JSON.stringify(Object.fromEntries(T.KETENS.test.verwachteJobs.map(j => [j, "success"])));
    schrijfWereld(maakWereld({ keten: T.KETENS.test }));
    ok(cli("--keten", "test", "--jobs", needs, "--context", ctxPad).status === 0, "CLI herkomst: uitgangswereld keten test groen");
    ok(cli("--keten", "test", "--context", ctxPad).status === 1, "CLI herkomst: zonder --jobs rood");
    ok(cli("--keten", "test", "--jobs", "geen-json", "--context", ctxPad).status === 1, "CLI herkomst: ongeldige needs rood");
    fs.writeFileSync(path.join(map, "zips", "niet-een-id.zip"), "x");
    ok(cli("--keten", "test", "--jobs", needs, "--context", ctxPad).status === 1, "CLI herkomst: onverwacht bestand in zips/ rood");
    fs.unlinkSync(path.join(map, "zips", "niet-een-id.zip"));
    fs.unlinkSync(path.join(map, "jobs.json"));
    ok(cli("--keten", "test", "--jobs", needs, "--context", ctxPad).status === 1, "CLI herkomst: ontbrekende jobs.json rood");
    ok(spawnSync("node", [path.join(__dirname, "verifieer-dekking.js"), "herkomst"], { encoding: "utf8" }).status === 2, "CLI herkomst: zonder map exit 2");

    /* run-fase binding en extra-rapport */
    /* H8 (C160/D92): deze kindprocessen draaien met een gesimuleerde CI-identiteit (GITHUB_RUN_ID 900 of leeg, een
       lege of afwijkende poging en job). In een bewaakte CI-stap vult de Open-Meteo-bewaker hun NODE_OPTIONS aan; zonder
       eigen log schreven zij hun activeringsregels met die nepidentiteit in het echte bewakerlog van de job, en de
       afsluitende controle wijst zulke regels terecht af. Daarom krijgen zij, zoals in geen-live-openmeteo.test.js, een
       eigen bewakerlog. De bewaker blijft in deze kinderen actief; dat log wordt na afloop fail-closed gecontroleerd. */
    const rfLog = path.join(map, "rf-bewakerlog.jsonl");
    let rfAantal = 0;
    /* C162/D94: per gestart rf-kind de werkelijke pid (spawnSync) en de doorgegeven synthetische omgeving, voor de
       binding van iedere activering aan precies dat kind. */
    const rfKinderen = [];
    const rfStart = Date.now();
    const rf = (args, env) => { rfAantal++; const r = spawnSync("node", [path.join(__dirname, "run-fase.js"), ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env, GEEN_LIVE_OPENMETEO_LOG: rfLog } }); rfKinderen.push({ pid: r.pid, env }); return r; };
    const benv = { CI_FAMILIE: "checkpoint", GITHUB_RUN_ATTEMPT: "1", CI_PRODUCENT_POGING: "1", CI_ARTIFACT_NAAM: "artifact-checkpoint-a1", CI_VERWACHTE_BOOMHASH: BOOM.checkpoint };
    gelijk(rf(["binding"], benv).status, 0, "run-fase binding: geldig is exit 0");
    gelijk(rf(["binding"], { ...benv, CI_ARTIFACT_NAAM: "" }).status, 1, "run-fase binding: lege needs-output is exit 1 (geen download)");
    const res = path.join(map, "res");
    const xenv = { CI_FAMILIE: "checkpoint", CI_RESULTAAT_MAP: res, CI_EXTRA_UITKOMST_1: "success", CI_EXTRA_UITKOMST_2: "success", CI_EXTRA_UITKOMST_3: "success" };
    gelijk(rf(["extra-rapport"], xenv).status, 0, "run-fase extra-rapport: drie geslaagde stappen exit 0");
    const xr = JSON.parse(fs.readFileSync(path.join(res, "checkpoint-extra.json"), "utf8"));
    gelijk(H.beoordeelExtra(xr, manifest), [], "extra-rapport voldoet aan beoordeelExtra (inhoud)");
    ok(xr.herkomst && Object.keys(xr.herkomst).join() === H.HERKOMST_VELDEN.join(), "extra-rapport bevat alle herkomstvelden");
    /* F-08: in CI is een ongeldige artifactbinding rood, ook als de drie stappen slaagden (Neon T9); het rapport wordt wel geschreven. */
    const cienv = { ...xenv, GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1", GITHUB_JOB: "checkpoint-extra", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/proef", GITHUB_SHA: G, CI_CHECK_RUN_ID: "123", CI_RUNNER_NAAM: "GitHub Actions 9", CI_ARTIFACT_NAAM: "artifact-checkpoint-a1", CI_VERWACHTE_BOOMHASH: BOOM.checkpoint, CI_PRODUCENT_POGING: "1" };
    fs.rmSync(res, { recursive: true, force: true });
    const t9 = rf(["extra-rapport"], cienv);
    ok(t9.status === 1 && JSON.parse(fs.readFileSync(path.join(res, "checkpoint-extra.json"), "utf8")).herkomst.artifactBoomhash === null && /artifactbinding ongeldig/.test(t9.stderr), "F08a (Neon T9): ontbrekend artifact-manifest in CI is exit 1, rapport geschreven");
    fs.writeFileSync(path.join(res, "artifact-manifest.json"), JSON.stringify({ boomhash: "9".repeat(64) }));
    ok(rf(["extra-rapport"], cienv).status === 1, "F08b: artifact met andere boomhash dan de bouwjob is exit 1");
    fs.writeFileSync(path.join(res, "artifact-manifest.json"), JSON.stringify({ boomhash: BOOM.checkpoint }));
    const t9g = rf(["extra-rapport"], cienv);
    const t9r = JSON.parse(fs.readFileSync(path.join(res, "checkpoint-extra.json"), "utf8"));
    ok(t9g.status === 0 && t9r.herkomst.artifactBoomhash === BOOM.checkpoint && t9r.herkomst.checkRunId === 123 && t9r.herkomst.artifactProducentPoging === 1, `F08c: geldige binding in CI is exit 0 met volledige binding en checkRunId (${t9g.stderr.slice(0, 200)})`);
    ok(rf(["extra-rapport"], { ...cienv, CI_VERWACHTE_BOOMHASH: "" }).status === 1, "F08d: lege needs-boomhash in CI is exit 1");
    const drift = path.join(map, "manifest-drift.json");
    fs.writeFileSync(drift, JSON.stringify({ ...manifest, commandosSha256: "0".repeat(64) }));
    ok(rf(["extra-rapport"], { ...xenv, CI_SHADOW_MANIFEST: drift }).status === 1, "F08e: manifestdrift is exit 1 (fail-closed gevalideerd)");
    fs.writeFileSync(drift, "{kapot");
    ok(rf(["extra-rapport"], { ...xenv, CI_SHADOW_MANIFEST: drift }).status === 1, "F08f: onleesbaar manifest is exit 1");
    for (const u of ["failure", "skipped", "cancelled", ""]) {
      const r = rf(["extra-rapport"], { ...xenv, CI_EXTRA_UITKOMST_2: u });
      ok(r.status === 1 && H.beoordeelExtra(JSON.parse(fs.readFileSync(path.join(res, "checkpoint-extra.json"), "utf8")), manifest).length > 0, `extra-rapport: uitkomst ${JSON.stringify(u)} is rood`);
    }
    /* H8: eigen bewakerlog van de rf-kinderen. Nooit een geblokkeerde poging (zelfde definitie als
       geen-live-openmeteo-log.cjs: geen activering, informatie, canarie of canarieresultaat). Draait deze test onder de
       bewaker, dan is ieder rf-kind aantoonbaar door de bewaker van deze job (zelfde nonce) bewaakt. */
    const rfRegels = fs.existsSync(rfLog) ? fs.readFileSync(rfLog, "utf8").split("\n").filter(r => r.trim()).map(r => JSON.parse(r)) : [];
    gelijk(rfRegels.filter(j => j.kanaal !== "actief" && !j.info && !j.canarie && j.kanaal !== "canarie-resultaat").length, 0, "H8: geen geblokkeerde Open-Meteo-poging in de rf-kinderen");
    if (/geen-live-openmeteo\.cjs/.test(process.env.NODE_OPTIONS || "")) {
      const rfActief = rfRegels.filter(j => j.kanaal === "actief" && /run-fase\.js$/.test(String(j.script)));
      gelijk(rfActief.length, rfAantal, `H8: bewaker actief in alle ${rfAantal} rf-kinderen (eigen log)`);
      ok(rfActief.every(j => j.nonce === (process.env.GEEN_LIVE_OPENMETEO_NONCE || "")), "H8: rf-kinderen bewaakt met het nonce van deze job");
      /* C162/D94 (G1–G3). Ieder rf-kind schrijft bij het starten precies één activeringsregel en spawnSync wacht tot het
         kind klaar is; regel i hoort dus bij kind i. Het rf-log moet precies die regels bevatten, in startvolgorde, elk
         gebonden aan de werkelijke pid van het gestarte kind en aan deze test als ouder (G1), met alle verplichte velden
         en de synthetische identiteit die aan dat kind is meegegeven (G2), en met de versie en SHA-256 van de bewaker
         die hier geladen is (G3). Geen bescherming tegen vervalsing binnen dezelfde job (restpunten R2/R3). */
      const bewakerPad = path.join(__dirname, "geen-live-openmeteo.cjs");
      const bewakerHash = crypto.createHash("sha256").update(fs.readFileSync(bewakerPad)).digest("hex");
      const bewakerVersie = require.cache[bewakerPad] ? require.cache[bewakerPad].exports.VERSIE : undefined;
      const rfEind = Date.now();
      ok(rfKinderen.length === rfAantal && rfKinderen.every(k => Number.isInteger(k.pid) && k.pid > 0), "H8 (C162 G1): ieder rf-kind is werkelijk gestart (pid)");
      const rfVerwacht = rfKinderen.map(k => ({ kanaal: "actief", versie: bewakerVersie, sha256: bewakerHash, nonce: process.env.GEEN_LIVE_OPENMETEO_NONCE || "",
        pid: k.pid, ppid: process.pid, script: path.join(__dirname, "run-fase.js"), tijdGeldig: true,
        stap: k.env.GITHUB_ACTION || "", job: k.env.GITHUB_JOB || "", run: k.env.GITHUB_RUN_ID || "", poging: k.env.GITHUB_RUN_ATTEMPT || "" }));
      const rfGezien = rfRegels.map(j => ({ kanaal: j.kanaal, versie: j.versie, sha256: j.sha256, nonce: j.nonce, pid: j.pid, ppid: j.ppid,
        script: typeof j.script === "string" && j.script ? path.resolve(j.script) : j.script,
        tijdGeldig: typeof j.tijd === "string" && Date.parse(j.tijd) >= rfStart - 2000 && Date.parse(j.tijd) <= rfEind + 2000,
        stap: j.stap, job: j.job, run: j.run, poging: j.poging }));
      gelijk(rfGezien, rfVerwacht, `H8 (C162 G1–G3): rf-log bevat precies één volledige activering per gestart rf-kind (${rfAantal}), in startvolgorde, met pid, ouder, identiteit, versie en bewakerhash`);
    }
  } finally { fs.rmSync(map, { recursive: true, force: true }); }
}

/* ---------- Ophaalscript met een nep-gh: paginering, total_count, alleen niet-verlopen resultaat-zips ---------- */
if (spawnSync("jq", ["--version"]).status !== 0) {
  if (process.env.CI) assert.fail("jq ontbreekt in CI");
  console.log("(jq ontbreekt lokaal: ophaalscripttest overgeslagen)");
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-ophalen-"));
  try {
    const bin = path.join(tmp, "bin"), data = path.join(tmp, "data");
    fs.mkdirSync(bin); fs.mkdirSync(data);
    fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env bash\nset -euo pipefail\n[ "$1" = api ] || exit 9\nf="$(printf '%s' "$2" | tr '/?&=' '____')"\nexec cat "${data}/$f"\n`, { mode: 0o755 });
    const jobs = Array.from({ length: 150 }, (_, i) => ({ id: i + 1, name: "j" }));
    const arts = [{ id: 11, name: "resultaat-test-bouw-a1", expired: false }, { id: 12, name: "artifact-test-a1", expired: false }, { id: 13, name: "resultaat-test-shard-1-a1", expired: true }];
    const pad = q => path.join(data, q.replace(/[/?&=]/g, "_"));
    const zet = (jobsLijst, total) => {
      fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=1&filter=all"), JSON.stringify({ total_count: total, jobs: jobsLijst.slice(0, 100) }));
      fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=2&filter=all"), JSON.stringify({ total_count: total, jobs: jobsLijst.slice(100) }));
    };
    zet(jobs, 150);
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/artifacts?per_page=100&page=1"), JSON.stringify({ total_count: 3, artifacts: arts }));
    fs.writeFileSync(pad("repos/o/r/actions/artifacts/11/zip"), "ZIP11");
    const uit = path.join(tmp, "uit");
    const draai = () => spawnSync("bash", [path.join(__dirname, "herkomst-ophalen.sh"), uit], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "5" } });
    const r = draai();
    gelijk(r.status, 0, `ophalen: slaagt (${r.stderr.slice(0, 200)})`);
    gelijk(JSON.parse(fs.readFileSync(path.join(uit, "jobs.json"), "utf8")).length, 150, "ophalen: twee pagina's jobs samengevoegd (150)");
    gelijk(fs.readdirSync(path.join(uit, "zips")), ["11.zip"], "ophalen: alleen niet-verlopen resultaat-zips");
    gelijk(fs.readFileSync(path.join(uit, "zips", "11.zip"), "utf8"), "ZIP11", "ophalen: zipbytes ongewijzigd");
    zet(jobs, 151);
    ok(draai().status !== 0, "ophalen: total_count ongelijk aan opgehaald aantal is rood");
    zet(jobs, 150);
    fs.unlinkSync(pad("repos/o/r/actions/artifacts/11/zip"));
    ok(draai().status !== 0, "ophalen: mislukte zipdownload is rood");
    ok(spawnSync("bash", [path.join(__dirname, "herkomst-ophalen.sh"), uit], { encoding: "utf8", env: { PATH: process.env.PATH } }).status !== 0, "ophalen: zonder GITHUB_REPOSITORY/GITHUB_RUN_ID rood");
    /* F-09: invoerverharding ophaalscript */
    const vers = () => { fs.rmSync(uit, { recursive: true, force: true }); };
    const draaiMet = env => { vers(); return spawnSync("bash", [path.join(__dirname, "herkomst-ophalen.sh"), uit], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "5", ...env } }); };
    fs.writeFileSync(pad("repos/o/r/actions/artifacts/11/zip"), "ZIP11");
    gelijk(draaiMet({}).status, 0, "F09 ophalen: basisgeval na herstel slaagt");
    /* Zonder de regex zou elk van deze namen slagen: de nep-gh heeft voor iedere naam dezelfde geldige gegevens. */
    const dupliceer = repo => { for (const f of fs.readdirSync(data)) if (f.startsWith("repos_o_r_")) fs.copyFileSync(path.join(data, f), path.join(data, f.replace("repos_o_r_", `repos_${repo.replace(/[/?&=]/g, "_")}_`))); };
    dupliceer("p/q");
    gelijk(draaiMet({ GITHUB_REPOSITORY: "p/q" }).status, 0, "F09 ophalen: geldige andere repo-naam met dezelfde gegevens slaagt (controle op de test zelf)");
    for (const repo of ["../x/y", "o/r;rm", "o", "o/r/extra", "o/..", "o/r x"]) {
      dupliceer(repo);
      const r = draaiMet({ GITHUB_REPOSITORY: repo });
      ok(r.status !== 0 && /ongeldige GITHUB_REPOSITORY/.test(r.stdout + r.stderr), `F09 ophalen: ongeldige GITHUB_REPOSITORY ${JSON.stringify(repo)} is rood door de invoercontrole`);
    }
    ok(draaiMet({ GITHUB_REPOSITORY: "" }).status !== 0, "F09 ophalen: lege GITHUB_REPOSITORY is rood");
    for (const id of ["0", "05", "5a", "-5"]) ok(draaiMet({ GITHUB_RUN_ID: id }).status !== 0, `F09 ophalen: ongeldige GITHUB_RUN_ID ${JSON.stringify(id)} is rood`);
    vers(); fs.mkdirSync(path.join(uit, "zips"), { recursive: true }); fs.writeFileSync(path.join(uit, "zips", "999.zip"), "oud");
    const oud = spawnSync("bash", [path.join(__dirname, "herkomst-ophalen.sh"), uit], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "5" } });
    ok(oud.status !== 0 && fs.existsSync(path.join(uit, "zips", "999.zip")), "F09 ophalen: niet-lege uitvoermap is rood en wordt niet opgeruimd");
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=1&filter=all"), JSON.stringify({ total_count: 150, jobs: jobs.slice(0, 100) }));
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=2&filter=all"), JSON.stringify({ total_count: 151, jobs: jobs.slice(100, 151) }));
    ok(draaiMet({}).status !== 0, "F09 ophalen: total_count verandert tussen pagina's is rood");
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=1&filter=all"), JSON.stringify({ total_count: 2, jobs: { a: 1, b: 2 } }));
    ok(draaiMet({}).status !== 0, "F09 ophalen: jobs is geen lijst is rood");
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=1&filter=all"), JSON.stringify({ total_count: "2", jobs: jobs.slice(0, 2) }));
    ok(draaiMet({}).status !== 0, "F09 ophalen: total_count als tekst is rood");
    /* Neon T12a: exact 100 records, pagina 2 leeg */
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=1&filter=all"), JSON.stringify({ total_count: 100, jobs: jobs.slice(0, 100) }));
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=2&filter=all"), JSON.stringify({ total_count: 100, jobs: [] }));
    const t12 = draaiMet({});
    ok(t12.status === 0 && JSON.parse(fs.readFileSync(path.join(uit, "jobs.json"), "utf8")).length === 100, "F09 ophalen (Neon T12a): exact veelvoud van 100 met lege pagina 2 slaagt");
    fs.writeFileSync(pad("repos/o/r/actions/runs/5/jobs?per_page=100&page=2&filter=all"), JSON.stringify({ total_count: 100, jobs: [{ id: 101 }] }));
    ok(draaiMet({}).status !== 0, "F09 ophalen (Neon T12b): 101 opgehaald bij total_count 100 is rood");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/* ---------- P32-C D2 herstel (Codex-bevinding PR #688): checkpoint-browsers krijgt dezelfde uitvoeringsafleiding als plan en rapportjobs ---------- */
{
  const keten = T.KETENS.checkpoint, BJ = "checkpoint-browsers";
  const W = (o = {}) => maakWereld({ keten, A: 2, ...o });
  const aanv = r => r.provenance.aanvullend.find(x => x.job === BJ);
  /* Positief: oorspronkelijke uitvoering in poging 1 */
  { const r = groen(maakWereld({ keten }), "D2h+1: geslaagde uitvoering in poging 1"); const a = aanv(r);
    ok(a.poging === 1 && a.laatstePoging === 1 && a.oorspronkelijkId === a.laatsteId, "D2h+1: oorspronkelijke en actuele uitvoering vallen samen in de provenance"); }
  /* Positief: consistente overgenomen uitvoering met nieuw weergave-ID (poging 2 en meerdere pogingen) */
  { const w = W(); const r = groen(w, "D2h+2: consistente overgenomen uitvoering met nieuw weergave-ID"); const a = aanv(r);
    ok(a.poging === 1 && a.laatstePoging === 2 && a.oorspronkelijkId === rec(w, BJ, 1).id && a.laatsteId === rec(w, BJ, 2).id && a.oorspronkelijkId !== a.laatsteId, "D2h+2: provenance legt oorspronkelijke uitvoering en actuele weergave vast");
    ok(a.id === a.laatsteId && a.runner === rec(w, BJ, 1).runner_name && a.runnerId === rec(w, BJ, 1).runner_id && a.gestart === rec(w, BJ, 1).started_at && a.klaar === rec(w, BJ, 1).completed_at && a.headSha === HEAD, "D2h+2: runner, tijden en head in de provenance");
    ok(H.samenvatting(r.provenance).includes("oorspronkelijke uitvoering poging 1") && H.samenvatting(r.provenance).includes("actuele weergave poging 2"), "D2h+2: samenvatting noemt oorspronkelijke uitvoering en actuele weergave"); }
  { const w = W({ A: 3 }); const a = aanv(groen(w, "D2h+3: meerdere consistente overgenomen pogingen")); ok(a.poging === 1 && a.laatstePoging === 3 && a.oorspronkelijkId === rec(w, BJ, 1).id && a.laatsteId === rec(w, BJ, 3).id, "D2h+3: oorspronkelijk poging 1, actueel poging 3"); }
  /* Positief: werkelijk nieuwe geslaagde uitvoering na eerder falen */
  { const w = W({ uitv: { [`aanv:${BJ}`]: [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }); const a = aanv(groen(w, "D2h+4: nieuwe geslaagde uitvoering na eerder falen")); ok(a.poging === 2 && a.laatstePoging === 2 && a.oorspronkelijkId === a.laatsteId, "D2h+4: nieuwe uitvoering is zelf de oorspronkelijke"); }
  { const w = W({ A: 3, uitv: { [`aanv:${BJ}`]: [{ a: 1, c: "failure" }, { a: 2, c: "success" }] } }); const a = aanv(groen(w, "D2h+5: nieuwe uitvoering in poging 2, kopie in poging 3")); ok(a.poging === 2 && a.laatstePoging === 3, "D2h+5: oorspronkelijk poging 2, actueel poging 3"); }
  /* Negatief (de drie door Codex bewezen onterecht groene situaties) */
  { const w = W(); rec(w, BJ, 1).head_sha = "e".repeat(40); rood(w, "D2h-1: oorspronkelijk record met afwijkende head", /checkpoint-browsers: record poging 1 heeft head_sha e{40}, afwijkend van poging 2/); }
  { const w = W(); rec(w, BJ, 1).conclusion = "failure"; rood(w, "D2h-2: dezelfde uitvoering met tegenstrijdige failure/success", /checkpoint-browsers: kopieketen tegenstrijdig: poging 1 is completed\/failure, poging 2 is completed\/success/); }
  { const w = W(); const r2 = rec(w, BJ, 2); r2.runner_id = null; r2.runner_name = null; rood(w, "D2h-3: laatste weergave zonder runner", /checkpoint-browsers: laatste jobrecord zonder geldig runner_id/); }
  { const w = W(); rec(w, BJ, 2).started_at = null; rec(w, BJ, 2).completed_at = null; rood(w, "D2h-3b: laatste weergave zonder tijden", /checkpoint-browsers: laatste jobrecord mist geldige tijden/); }
  { const w = W(); rec(w, BJ, 2).runner_name = ""; rood(w, "D2h-3c: laatste weergave met lege runnernaam", /checkpoint-browsers: laatste jobrecord zonder runner_name/); }
  { const w = W(); const r2 = rec(w, BJ, 2); r2.completed_at = new Date(Date.parse(r2.started_at) - 1000).toISOString(); rood(w, "D2h-3d: completed_at vóór started_at", /checkpoint-browsers: laatste jobrecord heeft completed_at vóór started_at/); }
  { const w = W({ A: 3 }); const r2 = rec(w, BJ, 2); r2.started_at = "2026-12-08T09:00:00Z"; rood(w, "D2h-4: onderbroken kopieketen", /checkpoint-browsers: poging 1 heeft dezelfde uitvoering .*niet aaneengesloten/); }
  { const w = W({ A: 3 }); rec(w, BJ, 2).conclusion = "cancelled"; rood(w, "D2h-4b: middelste kopie tegenstrijdig", /checkpoint-browsers: kopieketen tegenstrijdig: poging 2 is completed\/cancelled/); }
  { const w = W(); rec(w, BJ, 2).created_at = rec(w, BJ, 2).started_at; rood(w, "D2h-4c: record poging 2 zonder kopie-kenmerk", /checkpoint-browsers: record poging 2 lijkt geen kopie van poging 1/); }
  rood(zonder(W(), BJ, 1), "D2h-5: ontbrekend eerste record", /checkpoint-browsers: 0 jobrecords in poging 1/);
  rood(zonder(W(), BJ, 2), "D2h-5b: ontbrekend laatste record", /checkpoint-browsers: 0 jobrecords in poging 2/);
  { const w = W(); w.jobs.push({ ...rec(w, BJ, 2), id: 88888 }); rood(w, "D2h-5c: dubbel record in poging 2", /checkpoint-browsers: 2 jobrecords in poging 2/); }
  { const w = W(); rec(w, BJ, 2).conclusion = "failure"; rood(w, "D2h-6: laatste conclusie failure", /checkpoint-browsers: laatste uitvoering \(poging 2\) is completed\/failure/); }
  { const w = W(); rec(w, BJ, 2).status = "in_progress"; rec(w, BJ, 2).conclusion = null; rood(w, "D2h-6b: laatste status in_progress", /checkpoint-browsers: laatste uitvoering \(poging 2\)/); }
  { const w = W(); rec(w, BJ, 2).head_sha = "e".repeat(40); rood(w, "D2h-6c: actuele weergave met vreemde head", /checkpoint-browsers: (jobrecord head_sha|record poging 1 heeft head_sha)/); }
  for (const slecht of ["failure", "cancelled", "skipped", undefined]) { const w = W(); if (slecht === undefined) delete w.needs[BJ]; else w.needs[BJ] = slecht; rood(w, `D2h-7: needs ${BJ} ${JSON.stringify(slecht)} blijft een afzonderlijke poort`, new RegExp(BJ)); }
  /* Geen tweede herkomstimplementatie: de aanvullende jobs lopen door dezelfde uitvoering() als plan en slots. */
  ok(!/recordsPerPoging\(naam, jobs, A\)/.test(fs.readFileSync(path.join(__dirname, "herkomst.js"), "utf8").split("for (const naam of keten.aanvullendeJobs)")[1] || ""), "D2h: de aanvullende-jobvalidatie hergebruikt uitvoering() en heeft geen eigen recordsPerPoging-pad");
}

/* ---------- Statisch workflowcontract (aanvullend op de offline YAML-parsercontrole) ---------- */
/* D1/D2: de testfamilie staat in ci-interpretatie-v2.yml (keten test, vereiste check `test`), de checkpointfamilie in
   checkpoint-eindronde.yml (keten checkpoint, vereiste check `checkpoint`). Per familie gelden dezelfde contracteisen; de shardmatrix heeft per familie hooguit 2 shards tegelijk (C122). */
{
  const lees = f => fs.readFileSync(path.join(T.ROOT, ".github", "workflows", f), "utf8");
  const jobsVan = wf => Object.fromEntries(wf.split(/\n(?=  [a-z0-9-]+:\n)/).slice(1).map(j => [j.trim().split(":")[0], j]));
  const BESTAND = { test: "ci-interpretatie-v2.yml", checkpoint: "checkpoint-eindronde.yml" };
  const KETEN_VAN = { test: T.KETENS.test, checkpoint: T.KETENS.checkpoint };
  const reeks = `[${Array.from({ length: K }, (_, i) => i + 1).join(", ")}]`;
  for (const fam of T.FAMILIES) {
    const wf = lees(BESTAND[fam]), jobs = jobsVan(wf), px = T.JOB_PREFIX[fam];
    const sj = jobs[`${px}-shards`], bj = jobs[`${px}-bouw`];
    ok(sj.includes(`        shard: ${reeks}\n`), `${fam}: matrix ${reeks}`);
    ok(/\n    strategy:\n      fail-fast: false\n      # C122[^\n]*\n      max-parallel: 2\n      matrix:\n/.test(sj), `${fam}: shardmatrix met max-parallel: 2 (C122)`);
    ok((wf.match(/^\s*max-parallel:/gm) || []).length === 1, `${fam}: precies één max-parallel-instelling in ${BESTAND[fam]}`);
    ok(sj.includes(`run: node scripts/ci/run-fase.js shard \${{ matrix.shard }} ${K}\n`) && sj.includes(`Shard \${{ matrix.shard }} van ${K}\n`), `${fam}: shardstap voor ${K} shards`);
    const pak = /\n      - name: Artifact vastleggen[^\n]*\n        id: (bewaakt_\d+)\n        run: node scripts\/ci\/run-fase\.js pak\n/.exec(bj);
    ok(pak, `${fam}: pak-stap met id gevonden`);
    for (const o of ["artifactNaam", "boomhash", "poging"]) ok(bj.includes(`      ${o}: \${{ steps.${pak[1]}.outputs.${o} }}\n`), `${fam}-bouw: job-output ${o} komt uit de pak-stap`);
    ok(bj.includes(`          name: \${{ steps.${pak[1]}.outputs.artifactNaam }}\n`) && !/retention-days: 1\n/.test(bj), `${fam}-bouw: artifact per poging, bewaartermijn 3 dagen`);
    ok(bj.includes(`          name: resultaat-${fam}-bouw-a\${{ github.run_attempt }}\n`), `${fam}-bouw: resultaat per poging`);
    ok(sj.includes(`          name: resultaat-${fam}-shard-\${{ matrix.shard }}-a\${{ github.run_attempt }}\n`), `${fam}-shards: resultaat per poging`);
    const afh = fam === "checkpoint" ? [sj, jobs["checkpoint-extra"]] : [sj];
    for (const j of afh) {
      ok(j.includes(`          name: \${{ needs.${px}-bouw.outputs.artifactNaam }}\n`) && !j.includes("pattern:"), `${fam}: download uitsluitend via de job-output`);
      for (const [e, o] of [["CI_ARTIFACT_NAAM", "artifactNaam"], ["CI_VERWACHTE_BOOMHASH", "boomhash"], ["CI_PRODUCENT_POGING", "poging"]]) ok(j.includes(`      ${e}: \${{ needs.${px}-bouw.outputs.${o} }}\n`), `${fam}: ${e} uit needs`);
      const b = j.indexOf("run: node scripts/ci/run-fase.js binding"), d = j.indexOf("actions/download-artifact@");
      ok(b > 0 && d > b, `${fam}: bindingcontrole vóór de download`);
    }
    for (const j of [bj, sj]) ok(j.includes("          CI_RUNNER_NAAM: ${{ runner.name }}\n"), `${fam}: runnernaam doorgegeven`);
    for (const j of [bj, sj]) ok(j.includes("          CI_RUNNER_NAAM: ${{ runner.name }}\n          CI_CHECK_RUN_ID: ${{ job.check_run_id }}\n"), `F03 ${fam}: check_run_id naast de runnernaam doorgegeven`);
  }
  for (const [bestand, keten] of [["ci-interpretatie-v2.yml", T.KETENS.test], ["checkpoint-eindronde.yml", T.KETENS.checkpoint]]) {
    const wf = lees(bestand), ag = jobsVan(wf)[keten.aggregatieJob];
    ok(/\n    permissions:\n      contents: read\n(?:      #[^\n]*\n)?      actions: read\n/.test(ag) && !/:\s*write\b/.test(ag), `${keten.aggregatieJob}: alleen contents: read en actions: read`);
    ok(!/merge-multiple|download-artifact/.test(ag), `${keten.aggregatieJob}: geen download-artifact/merge-multiple (geen stil overschrijven)`);
    ok(ag.includes("run: bash scripts/ci/herkomst-ophalen.sh ci-herkomst") && ag.includes(`node scripts/ci/verifieer-dekking.js herkomst ci-herkomst --keten ${keten.naam} --jobs "$JOBS"`), `${keten.aggregatieJob}: ophalen en herkomstbeoordeling van keten ${keten.naam}`);
    ok(ag.includes(`name: ${keten.herkomstArtifact}-a\${{ github.run_attempt }}`), `${keten.aggregatieJob}: provenance per poging bewaard`);
    ok(/      - name: Herkomst, selectie per slot[^\n]*\n        env:\n          CI_RUNNER_NAAM: \$\{\{ runner\.name \}\}\n          CI_CHECK_RUN_ID: \$\{\{ job\.check_run_id \}\}\n        run: \|\n/.test(ag), `F05 ${keten.aggregatieJob}: eigen runnernaam en check_run_id in de beoordelingsstap`);
    ok(/\n    if: always\(\)\n/.test(ag), `${keten.aggregatieJob} draait altijd`);
    ok(new RegExp(`\\n    needs:\\n${keten.verwachteJobs.map(j => `      - ${j}\\n`).join("")}    runs-on:`).test(ag), `${keten.aggregatieJob}: needs precies ${keten.verwachteJobs.join(", ")}`);
    ok((wf.match(/CI_CHECK_RUN_ID: \$\{\{ job\.check_run_id \}\}/g) || []).length === (keten.families.includes("checkpoint") ? 4 : 3), `F03 ${bestand}: check_run_id in alle rapporterende of beoordelende stappen`);
    ok(!/retention-days: 1\n/.test(wf), `${bestand}: geen artifact met bewaartermijn 1 dag`);
  }
  const wf = lees("checkpoint-eindronde.yml"), jobs = jobsVan(wf);
  ok(!/\n      image: |CI_CONTAINER_IMAGE/.test(lees("ci-interpretatie-v2.yml")), "keten test: geen container en geen CI_CONTAINER_IMAGE (context container null)");
  const img = /\n      image: (\S+)\n/.exec(jobs["checkpoint-bouw"])[1];
  for (const j of ["checkpoint-bouw", "checkpoint-shards", "checkpoint-extra", "checkpoint"]) ok(jobs[j].includes(`      CI_CONTAINER_IMAGE: ${img}\n`), `${j}: CI_CONTAINER_IMAGE gelijk aan het containerimage`);
  for (const j of ["checkpoint-shards", "checkpoint-extra"]) ok(jobs[j].includes(`      image: ${img}\n`), `${j}: zelfde containerimage`);
  const ex = jobs["checkpoint-extra"];
  H.EXTRA_COMMANDOS.forEach((c, i) => {
    const m = new RegExp(`CI_EXTRA_UITKOMST_${i + 1}: \\$\\{\\{ steps\\.(bewaakt_\\d+)\\.outcome \\}\\}`).exec(ex);
    ok(m && new RegExp(`id: ${m[1]}\\n(?:        [^\\n]*\\n)*?[^\\n]*${c.replace(/[.\/]/g, "\\$&")}`).test(ex), `extra: uitkomst ${i + 1} hoort bij ${c}`);
  });
  ok(/run: node scripts\/ci\/run-fase\.js extra-rapport/.test(ex) && ex.includes("          CI_CHECK_RUN_ID: ${{ job.check_run_id }}\n"), "F03 extra: check_run_id in de rapportstap");
  ok(wf.includes("# De drie extra stappen van `checkpoint-npm-test`") && !wf.includes("De twee extra stappen"), "F10 extra: commentaar noemt drie extra stappen");
  ok(/resultaat-checkpoint-extra-a\$\{\{ github\.run_attempt \}\}/.test(ex) && /run: node scripts\/ci\/run-fase\.js extra-rapport/.test(ex), "extra: rapport en upload per poging");
}

console.log(`Herkomst en rerunselectie: ${n} controles geslaagd (k=${K}; n1–n12, p1–p5, C143-gevallen, zip, binding, CLI, ophaalscript, workflowcontract).`);

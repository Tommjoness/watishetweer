"use strict";

/* Herkomst (provenance) en rerunselectie voor de gesharde Shadow-testketen (P32-C C.4-2, ontwerp H1–H7 met de centrale
   aanvullingen C143). Doel: de aggregatie accepteert per slot uitsluitend het rapport van de werkelijk laatst uitgevoerde
   job-uitvoering, gebonden aan run, poging, runner, artifact-ID en -digest, dezelfde checkout/tree en dezelfde bouwketen.
   Er is GEEN terugval naar een ouder geslaagd rapport als het rapport van de laatste uitvoering ontbreekt.

   Werkelijke uitvoering (vastgesteld uit GitHub-jobrecords, historische run 42356313163, 3 pogingen): bij "Re-run failed jobs"
   krijgt een niet opnieuw gedraaide job in de nieuwe poging een NIEUW jobrecord met run_attempt = nieuwe poging, maar met
   dezelfde runner en dezelfde started_at/completed_at als de oorspronkelijke uitvoering; zo'n kopie heeft created_at > started_at.
   De uitgevoerde poging van een slot is daarom de laagste poging met dezelfde runner en tijden als het laatste record, en dat
   oorspronkelijke record moet created_at <= started_at hebben. Afwijkingen hiervan zijn rood (fail-closed).

   Dit bestand bevat alleen pure functies plus een minimale zip-lezer; ophalen via de GitHub-API gebeurt in
   scripts/ci/herkomst-ophalen.sh. */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
const T = require("./testketen.js");

/* De drie extra stappen van de vroegere seriële job checkpoint-npm-test, in checkpoint-extra ongewijzigd als eigen stappen uitgevoerd. */
const EXTRA_COMMANDOS = Object.freeze([
  "node browser-mobile-cls-budget.test.js",
  "node scripts/waarschuwing-status-browser.test.js",
  "node browser-staff-audit-20260826.test.js"
]);

const HERKOMST_VELDEN = Object.freeze([
  "runId", "runAttempt", "jobId", "checkRunId", "runnerNaam", "event", "ref", "githubSha", "headSha", "baseSha",
  "checkoutSha", "treeSha", "container", "artifactNaam", "artifactBoomhash", "artifactProducentPoging"
]);

const SHA40 = /^[0-9a-f]{40}$/;
const EVENTS = new Set(["pull_request", "workflow_dispatch"]);
const SHA64 = /^[0-9a-f]{64}$/;
const MAX_RAPPORT_BYTES = 5 * 1024 * 1024;

const geheel = x => (typeof x === "string" && /^[1-9][0-9]*$/.test(x) ? Number(x) : Number.isInteger(x) && x >= 1 ? x : null);
/* API-velden (id, runner_id): uitsluitend echte positieve gehele getallen, geen tekst. */
const apiId = x => Number.isInteger(x) && x >= 1;
const tekstOfNull = x => (typeof x === "string" && x.length ? x : null);
const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");

/* ---------- Slots ---------- */

/* D1/D2: een keten (T.KETENS.test of T.KETENS.checkpoint) bepaalt welke families, welke plan- en aggregatiejob, welke aanvullende
   verplichte jobs (D2: checkpoint-browsers) en welke needs in één run horen.
   Fail-closed: een onbekende of inconsistente keten is rood. */
function valideerKeten(keten) {
  if (!keten || typeof keten !== "object" || Array.isArray(keten)) return ["keten ontbreekt of is ongeldig"];
  const p = [];
  const f = keten.families;
  if (!Array.isArray(f) || !f.length || f.some(x => !T.FAMILIES.includes(x)) || new Set(f).size !== f.length) p.push(`keten ${JSON.stringify(keten.naam)}: ongeldige families ${JSON.stringify(f)}`);
  for (const v of ["naam", "planJob", "aggregatieJob", "herkomstArtifact"]) if (!tekstOfNull(keten[v])) p.push(`keten: ${v} ontbreekt`);
  const aj = keten.aanvullendeJobs;
  if (!Array.isArray(aj) || aj.some(x => !tekstOfNull(x)) || new Set(aj).size !== aj.length) p.push(`keten ${keten.naam}: aanvullendeJobs ontbreekt of is ongeldig`);
  if (!p.length && JSON.stringify(keten.verwachteJobs) !== JSON.stringify(T.maakKeten(keten).verwachteJobs)) p.push(`keten ${keten.naam}: verwachteJobs wijkt af van de families`);
  if (!p.length && new Set(keten.verwachteJobs).size !== keten.verwachteJobs.length) p.push(`keten ${keten.naam}: dubbele jobnaam in verwachteJobs`);
  if (!p.length && (keten.verwachteJobs.includes(keten.aggregatieJob) || slots(T.AANTAL_SHARDS, f).some(x => aj.includes(jobNaam(x))))) p.push(`keten ${keten.naam}: aanvullendeJobs botst met de aggregatiejob of een slot`);
  return p;
}

function slots(aantal = T.AANTAL_SHARDS, families = T.FAMILIES) {
  const uit = [];
  for (const familie of families) {
    uit.push({ familie, rol: "bouw", shard: null });
    for (let n = 1; n <= aantal; n++) uit.push({ familie, rol: "shard", shard: n });
    if (familie === "checkpoint") uit.push({ familie, rol: "extra", shard: null });
  }
  return uit;
}
const slotSleutel = s => `${s.familie}-${s.rol === "shard" ? `shard-${s.shard}` : s.rol}`;
const jobNaam = s => (s.rol === "shard" ? `${T.JOB_PREFIX[s.familie]}-shard (${s.shard})` : `${T.JOB_PREFIX[s.familie]}-${s.rol}`);
const jobSleutel = s => (s.rol === "shard" ? `${T.JOB_PREFIX[s.familie]}-shards` : `${T.JOB_PREFIX[s.familie]}-${s.rol}`);
const resultaatPrefix = s => `resultaat-${slotSleutel(s)}`;
const rapportBestand = s => `${slotSleutel(s)}.json`;
const bouwArtifactNaam = (familie, poging) => `artifact-${familie}-a${poging}`;

/* ---------- H1: herkomst in elk rapport ---------- */

function git(args, cwd = T.ROOT) {
  const r = spawnSync("git", ["-c", "safe.directory=*", ...args], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function leesEvent(env) {
  try { return JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8")); } catch { return null; }
}

/* Uit de omgeving van de uitvoerende job. Ontbrekende waarden worden null; de aggregatie keurt die af. */
function herkomstUitOmgeving(env = process.env, artifact = {}, gitFn = git) {
  const event = tekstOfNull(env.GITHUB_EVENT_NAME);
  const payload = leesEvent(env);
  const pr = event === "pull_request" && payload && payload.pull_request ? payload.pull_request : null;
  return {
    runId: geheel(env.GITHUB_RUN_ID),
    runAttempt: geheel(env.GITHUB_RUN_ATTEMPT),
    jobId: tekstOfNull(env.GITHUB_JOB),
    /* F-03: unieke numerieke job-ID (${{ job.check_run_id }} via CI_CHECK_RUN_ID). In de API-gegevens is de job-`id` gelijk aan de
       check-run-ID in check_run_url (104/104 unieke historische records uit 4 runs); dat de runtimewaarde gelijk is aan het API-record, is pas met H8 bewezen. */
    checkRunId: geheel(env.CI_CHECK_RUN_ID),
    runnerNaam: tekstOfNull(env.CI_RUNNER_NAAM),
    event,
    ref: tekstOfNull(env.GITHUB_REF),
    githubSha: tekstOfNull(env.GITHUB_SHA),
    headSha: event === "pull_request" ? tekstOfNull(pr && pr.head && pr.head.sha) : tekstOfNull(env.GITHUB_SHA),
    baseSha: event === "pull_request" ? tekstOfNull(pr && pr.base && pr.base.sha) : null,
    checkoutSha: gitFn(["rev-parse", "HEAD"]),
    treeSha: gitFn(["rev-parse", "HEAD^{tree}"]),
    container: tekstOfNull(env.CI_CONTAINER_IMAGE),
    artifactNaam: artifact.naam ?? null,
    artifactBoomhash: artifact.boomhash ?? null,
    artifactProducentPoging: artifact.poging ?? null
  };
}

/* H2: shards en extra mogen uitsluitend het artifact van de bouwjob (job-outputs) gebruiken. Leeg of afwijkend = rood. */
function valideerBinding(env, familie) {
  const p = [];
  const poging = geheel(env.GITHUB_RUN_ATTEMPT);
  const producent = geheel(env.CI_PRODUCENT_POGING);
  if (!poging) p.push("GITHUB_RUN_ATTEMPT ontbreekt of is ongeldig");
  if (!producent) p.push(`artifactProducentPoging (needs-output poging) ontbreekt of is ongeldig: ${JSON.stringify(env.CI_PRODUCENT_POGING)}`);
  if (producent && poging && producent > poging) p.push(`producentpoging ${producent} is hoger dan de huidige poging ${poging}`);
  if (!producent || env.CI_ARTIFACT_NAAM !== bouwArtifactNaam(familie, producent)) {
    p.push(`artifactNaam (needs-output) ${JSON.stringify(env.CI_ARTIFACT_NAAM)} is niet ${producent ? bouwArtifactNaam(familie, producent) : "artifact-<familie>-a<poging>"}`);
  }
  if (!SHA64.test(env.CI_VERWACHTE_BOOMHASH || "")) p.push(`boomhash (needs-output) ontbreekt of is ongeldig: ${JSON.stringify(env.CI_VERWACHTE_BOOMHASH)}`);
  return p;
}

/* H1/H2 in `pak`: stempel de artifactbinding in het (afgeronde) bouwrapport. Geeft {fouten, naam} terug. */
function stempelBouw(bouw, boomhash, familie, poging) {
  const fouten = [];
  if (!/^(test|checkpoint)$/.test(familie || "")) fouten.push(`onbekende familie ${JSON.stringify(familie)}`);
  if (!geheel(poging)) fouten.push(`ongeldige poging ${JSON.stringify(poging)}`);
  if (!SHA64.test(boomhash || "")) fouten.push("ongeldige boomhash");
  if (!bouw || typeof bouw !== "object" || bouw.klaar !== true || bouw.rol !== "bouw" || bouw.familie !== familie || !bouw.herkomst || typeof bouw.herkomst !== "object") {
    fouten.push("bouwrapport ontbreekt, is onafgerond, hoort bij een andere familie of heeft geen herkomst");
  }
  if (fouten.length) return { fouten, naam: null };
  const naam = bouwArtifactNaam(familie, geheel(poging));
  Object.assign(bouw.herkomst, { artifactNaam: naam, artifactBoomhash: boomhash, artifactProducentPoging: geheel(poging) });
  return { fouten, naam };
}

/* ---------- Minimale, fail-closed zip-lezer (geen afhankelijkheid) ---------- */

const CRC_TABEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABEL[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function leesZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error("geen zip (te kort)");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("geen zip (einde centrale map ontbreekt)");
  const aantal = buf.readUInt16LE(eocd + 10), cdGrootte = buf.readUInt32LE(eocd + 12), cdStart = buf.readUInt32LE(eocd + 16);
  /* F-09: één schijf, geen ZIP64, geen bytes na het commentaar en de centrale map sluit direct aan op het eindrecord. */
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0 || buf.readUInt16LE(eocd + 8) !== aantal) throw new Error("zip over meerdere schijven niet ondersteund");
  if (aantal === 0xffff || cdGrootte === 0xffffffff || cdStart === 0xffffffff) throw new Error("zip64 niet ondersteund");
  if (eocd + 22 + buf.readUInt16LE(eocd + 20) !== buf.length) throw new Error("bytes na het einde van de zip (commentaarlengte klopt niet)");
  if (cdStart + cdGrootte !== eocd) throw new Error("centrale map sluit niet aan op het eindrecord");
  const uit = [];
  let o = cdStart;
  for (let k = 0; k < aantal; k++) {
    if (o + 46 > buf.length || buf.readUInt32LE(o) !== 0x02014b50) throw new Error("ongeldige centrale-mapingang");
    const vlag = buf.readUInt16LE(o + 8), methode = buf.readUInt16LE(o + 10), crc = buf.readUInt32LE(o + 16);
    const csize = buf.readUInt32LE(o + 20), usize = buf.readUInt32LE(o + 24);
    const nlen = buf.readUInt16LE(o + 28), elen = buf.readUInt16LE(o + 30), clen = buf.readUInt16LE(o + 32);
    const lho = buf.readUInt32LE(o + 42);
    const naam = buf.toString("utf8", o + 46, o + 46 + nlen);
    o += 46 + nlen + elen + clen;
    if (vlag & 1) throw new Error(`versleutelde zip-ingang: ${naam}`);
    if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff) throw new Error(`zip64-ingang niet ondersteund: ${naam}`);
    if (!naam || /[\\/\0]/.test(naam) || naam === "." || naam === ".." ) throw new Error(`ongeldige bestandsnaam in zip: ${JSON.stringify(naam)}`);
    if (usize > MAX_RAPPORT_BYTES) throw new Error(`zip-ingang te groot: ${naam}`);
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw new Error(`ongeldige lokale kop: ${naam}`);
    const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
    if (buf.toString("utf8", lho + 30, lho + 30 + lnlen) !== naam) throw new Error(`lokale naam wijkt af: ${naam}`);
    const start = lho + 30 + lnlen + lelen;
    if (start + csize > cdStart) throw new Error(`gegevens buiten het gegevensgebied: ${naam}`);
    const ruw = buf.subarray(start, start + csize);
    let data;
    if (methode === 0) data = Buffer.from(ruw);
    else if (methode === 8) data = zlib.inflateRawSync(ruw, { maxOutputLength: MAX_RAPPORT_BYTES });
    else throw new Error(`onbekende compressiemethode ${methode}: ${naam}`);
    if (data.length !== usize) throw new Error(`grootte wijkt af: ${naam}`);
    if (crc32(data) !== crc) throw new Error(`CRC wijkt af: ${naam}`);
    uit.push({ naam, data });
  }
  if (o !== cdStart + cdGrootte) throw new Error("centrale map heeft een andere grootte dan opgegeven");
  return uit;
}

/* ---------- H4 (met C143): werkelijk uitgevoerde poging per slot ---------- */

const tijd = x => (typeof x === "string" ? Date.parse(x) : NaN);

/* Basisvalidatie van de records van één jobnaam (F-01/F-09): geldig numeriek id, geldige run_attempt <= huidige poging en
   precies één record voor IEDERE poging 1..poging (aaneengesloten; zo waargenomen in alle 4 historische runs, 104 unieke records). */
function recordsPerPoging(naam, jobs, poging) {
  const problemen = [];
  const rs = jobs.filter(j => j && j.name === naam);
  for (const r of rs) if (!apiId(r.id)) problemen.push(`${naam}: jobrecord zonder geldig numeriek id (${JSON.stringify(r.id)})`);
  for (const r of rs) if (!Number.isInteger(r.run_attempt) || r.run_attempt < 1) problemen.push(`${naam}: jobrecord ${r.id} zonder geldige run_attempt`);
  for (const r of rs) if (Number.isInteger(r.run_attempt) && r.run_attempt > poging) problemen.push(`${naam}: jobrecord uit poging ${r.run_attempt} is hoger dan de huidige poging ${poging}`);
  const per = new Map();
  for (const r of rs) if (Number.isInteger(r.run_attempt) && r.run_attempt >= 1 && r.run_attempt <= poging) per.set(r.run_attempt, [...(per.get(r.run_attempt) || []), r]);
  if (!rs.length) problemen.push(`${naam}: geen jobrecord`);
  else for (let a = 1; a <= poging; a++) {
    const x = per.get(a) || [];
    if (x.length !== 1) problemen.push(`${naam}: ${x.length} jobrecords in poging ${a} (verwacht 1; de pogingketen 1..${poging} moet volledig zijn)`);
  }
  return { problemen, per };
}

const geldigeTijden = r => Number.isFinite(tijd(r.created_at)) && Number.isFinite(tijd(r.started_at)) && Number.isFinite(tijd(r.completed_at));

function uitvoering(naam, jobs, poging) {
  const { problemen, per } = recordsPerPoging(naam, jobs, poging);
  if (problemen.length) return { problemen, uitgevoerd: null };
  const rec = a => per.get(a)[0];
  /* F-01: de laatste uitvoering is het record van de HUIDIGE poging, niet het hoogste aanwezige record. */
  const L = rec(poging);
  if (L.status !== "completed" || L.conclusion !== "success") problemen.push(`${naam}: laatste uitvoering (poging ${poging}) is ${L.status}/${L.conclusion} (verwacht completed/success)`);
  /* F-02: geldige runner (numeriek runner_id en niet-lege runner_name) en chronologische tijden. */
  if (!geldigeTijden(L)) return { problemen: [...problemen, `${naam}: laatste jobrecord mist geldige tijden`], uitgevoerd: null };
  if (!(tijd(L.started_at) <= tijd(L.completed_at))) problemen.push(`${naam}: laatste jobrecord heeft completed_at vóór started_at`);
  if (!apiId(L.runner_id)) problemen.push(`${naam}: laatste jobrecord zonder geldig runner_id (${JSON.stringify(L.runner_id)})`);
  if (!tekstOfNull(L.runner_name)) problemen.push(`${naam}: laatste jobrecord zonder runner_name`);
  for (let a = 1; a < poging; a++) if (rec(a).status !== "completed") problemen.push(`${naam}: record poging ${a} heeft status ${rec(a).status} (verwacht completed)`);
  /* T16: alle records van een rerun horen bij dezelfde head (historisch 39/39 rerunketens); de aanroeper eist L.head_sha = context. */
  for (let a = 1; a < poging; a++) if (rec(a).head_sha !== L.head_sha) problemen.push(`${naam}: record poging ${a} heeft head_sha ${rec(a).head_sha}, afwijkend van poging ${poging} (${L.head_sha})`);
  const zelfde = r => r.started_at === L.started_at && r.completed_at === L.completed_at && r.runner_id === L.runner_id && r.runner_name === L.runner_name;
  /* F-01: E is het begin van de aaneengesloten keten E..poging met dezelfde uitvoering; een gelijk record vóór een gat is rood. */
  let E = poging;
  while (E > 1 && zelfde(rec(E - 1))) E--;
  for (let a = 1; a < E; a++) if (zelfde(rec(a))) problemen.push(`${naam}: poging ${a} heeft dezelfde uitvoering als poging ${E}..${poging}, maar de keten is niet aaneengesloten`);
  /* T15: een kopie draagt dezelfde uitkomst als de oorspronkelijke uitvoering (historisch 45/45); tegenstrijdigheid is rood. */
  for (let a = E; a < poging; a++) if (rec(a).status !== L.status || rec(a).conclusion !== L.conclusion) problemen.push(`${naam}: kopieketen tegenstrijdig: poging ${a} is ${rec(a).status}/${rec(a).conclusion}, poging ${poging} is ${L.status}/${L.conclusion}`);
  const oorspronkelijk = rec(E);
  if (!(tijd(oorspronkelijk.created_at) <= tijd(oorspronkelijk.started_at))) {
    problemen.push(`${naam}: oorspronkelijke uitvoering (poging ${E}) heeft created_at na started_at; uitgevoerde poging niet vast te stellen`);
  }
  for (let a = E + 1; a <= poging; a++) if (!(tijd(rec(a).created_at) > tijd(rec(a).started_at))) problemen.push(`${naam}: record poging ${a} lijkt geen kopie van poging ${E}`);
  return {
    problemen,
    uitgevoerd: {
      poging: E, laatstePoging: poging, laatsteId: L.id, oorspronkelijkId: oorspronkelijk.id, runner: L.runner_name, runnerId: L.runner_id,
      headSha: L.head_sha, gestart: L.started_at, klaar: L.completed_at, status: L.status, conclusie: L.conclusion
    }
  };
}

/* F-05: de aggregatiejob draait zelf nog tijdens deze controle. Eisen: per poging 1..A precies één record, head_sha gelijk aan de
   context, eerdere pogingen afgerond, en het record van poging A is in_progress en is exact deze job (id = job.check_run_id,
   runner = runner.name). Dat de runtimewaarden gelijk zijn aan het API-record, is pas met H8 bewezen; afwijking = rood. */
function aggregatieRecords(jobs, poging, ctx, naam) {
  const { problemen, per } = recordsPerPoging(naam, jobs, poging);
  for (const lijst of per.values()) for (const r of lijst) if (r.head_sha !== ctx.headSha) problemen.push(`${naam}: jobrecord poging ${r.run_attempt} heeft head_sha ${r.head_sha} (verwacht ${ctx.headSha})`);
  if (problemen.length) return { problemen, record: null };
  for (let a = 1; a < poging; a++) if (per.get(a)[0].status !== "completed") problemen.push(`${naam}: record poging ${a} heeft status ${per.get(a)[0].status} (verwacht completed)`);
  const L = per.get(poging)[0];
  if (L.status !== "in_progress" || L.conclusion !== null) problemen.push(`${naam}: record van de huidige poging ${poging} is ${L.status}/${L.conclusion} (verwacht in_progress/null: deze job draait nog)`);
  /* T17: ook het actieve aggregatierecord heeft een geldig positief numeriek runner_id. */
  if (!apiId(L.runner_id)) problemen.push(`${naam}: record van poging ${poging} zonder geldig runner_id (${JSON.stringify(L.runner_id)})`);
  if (L.id !== geheel(ctx.checkRunId)) problemen.push(`${naam}: record van poging ${poging} heeft id ${L.id}, maar deze job heeft check_run_id ${ctx.checkRunId}`);
  if (!tekstOfNull(L.runner_name) || L.runner_name !== ctx.runnerNaam) problemen.push(`${naam}: record van poging ${poging} heeft runner ${L.runner_name}, maar deze job draait op ${ctx.runnerNaam}`);
  return { problemen, record: { poging, id: L.id, runner: L.runner_name, headSha: L.head_sha, status: L.status } };
}

/* ---------- Artifactnamen ---------- */

/* D1: alleen artifacts van de families van deze keten en het eigen herkomstartifact zijn bekend; al het andere is onbekend (rood). */
function ontleedArtifactNaam(naam, aantal, keten) {
  const families = keten.families;
  let m = /^resultaat-(test|checkpoint)-(bouw|extra|shard-([1-9][0-9]*))-a([1-9][0-9]*)$/.exec(naam);
  if (m) {
    const rol = m[2] === "bouw" || m[2] === "extra" ? m[2] : "shard";
    const shard = rol === "shard" ? Number(m[3]) : null;
    if (!families.includes(m[1])) return null;
    if (rol === "extra" && m[1] !== "checkpoint") return null;
    if (rol === "shard" && !(shard >= 1 && shard <= aantal)) return null;
    return { soort: "resultaat", slot: { familie: m[1], rol, shard }, poging: Number(m[4]) };
  }
  m = /^artifact-(test|checkpoint)-a([1-9][0-9]*)$/.exec(naam);
  if (m) return families.includes(m[1]) ? { soort: "bouw", familie: m[1], poging: Number(m[2]) } : null;
  m = /^(.+)-a([1-9][0-9]*)$/.exec(naam);
  if (m && m[1] === keten.herkomstArtifact) return { soort: "herkomst", poging: Number(m[2]) };
  return null;
}

/* ---------- Rapportinhoud ---------- */

function leesRapportUitZip(artifact, zips, verwachtBestand) {
  const buf = zips[artifact.id];
  if (!Buffer.isBuffer(buf)) return { fout: `artifact ${artifact.name} (${artifact.id}): zip niet opgehaald` };
  const zipSha = sha256(buf);
  if (!/^sha256:[0-9a-f]{64}$/.test(artifact.digest || "")) return { fout: `artifact ${artifact.name} (${artifact.id}): geen geldige digest`, zipSha };
  if (`sha256:${zipSha}` !== artifact.digest) return { fout: `artifact ${artifact.name} (${artifact.id}): zip-SHA-256 ${zipSha} wijkt af van digest ${artifact.digest}`, zipSha };
  let ingangen;
  try { ingangen = leesZip(buf); } catch (e) { return { fout: `artifact ${artifact.name}: ${e.message}`, zipSha }; }
  if (ingangen.length !== 1 || ingangen[0].naam !== verwachtBestand) {
    return { fout: `artifact ${artifact.name}: inhoud [${ingangen.map(x => x.naam).join(", ")}], verwacht precies [${verwachtBestand}]`, zipSha };
  }
  let rapport;
  try { rapport = JSON.parse(ingangen[0].data.toString("utf8")); } catch { return { fout: `artifact ${artifact.name}: rapport is geen geldige JSON`, zipSha }; }
  if (!rapport || typeof rapport !== "object" || Array.isArray(rapport)) return { fout: `artifact ${artifact.name}: rapport is leeg of geen object`, zipSha };
  return { rapport, zipSha, rapportSha: sha256(ingangen[0].data) };
}

function beoordeelExtra(r, manifest) {
  const p = [];
  if (r.familie !== "checkpoint" || r.rol !== "extra") p.push(`extra-rapport heeft familie/rol ${r.familie}/${r.rol}`);
  if (r.manifestVersie !== manifest.manifestVersie || r.commandosSha256 !== manifest.commandosSha256) p.push("extra-rapport hoort bij een andere manifestversie/hash");
  if (r.klaar !== true) p.push("extra-rapport is niet afgerond");
  const c = Array.isArray(r.commandos) ? r.commandos : null;
  if (!c) return [...p, "extra-rapport zonder commandolijst"];
  if (c.length !== EXTRA_COMMANDOS.length) p.push(`extra-rapport bevat ${c.length} commando's (verwacht ${EXTRA_COMMANDOS.length})`);
  EXTRA_COMMANDOS.forEach((cmd, i) => {
    const x = c[i];
    if (!x || typeof x !== "object") { p.push(`extra-commando ${i + 1} ontbreekt`); return; }
    if (x.commando !== cmd) p.push(`extra-commando ${i + 1} is ${JSON.stringify(x.commando)} (verwacht ${cmd})`);
    if (x.status !== 0) p.push(`extra-commando ${cmd}: status ${JSON.stringify(x.status)} (uitkomst ${JSON.stringify(x.uitkomst)})`);
  });
  return p;
}

/* ---------- H4/H5: volledige beoordeling ---------- */

/* context: {runId, runAttempt, checkRunId, runnerNaam, event, ref, githubSha, headSha, baseSha, checkoutSha, treeSha, container}
   jobs/artifacts: lijsten uit de GitHub-API (alle pagina's). zips: {artifactId: Buffer}. needs: {job: result}. */
function beoordeelHerkomst({ context, jobs, artifacts, zips, needs, p, manifest, keten }) {
  const problemen = [];
  const prov = { versie: 1, keten: keten && typeof keten === "object" ? keten.naam ?? null : null, run: context, manifest: null, slots: [], bouwArtifacts: {}, onbekendeArtifacts: [] };
  const ketenFouten = valideerKeten(keten);
  if (ketenFouten.length) return { problemen: ketenFouten, provenance: prov };
  const ctx = context || {};
  for (const veld of ["runId", "runAttempt", "checkRunId"]) if (!geheel(ctx[veld])) problemen.push(`context ${veld} ontbreekt of is ongeldig`);
  if (!tekstOfNull(ctx.runnerNaam)) problemen.push("context runnerNaam ontbreekt");
  /* F-06: alleen de twee triggers van deze workflow, met een passende ref. */
  if (!EVENTS.has(ctx.event)) problemen.push(`context event ${JSON.stringify(ctx.event)} ontbreekt of is geen pull_request/workflow_dispatch`);
  else if (!(ctx.event === "pull_request" ? /^refs\/pull\/[1-9][0-9]*\/merge$/ : /^refs\/(heads|tags)\/[^\s]+$/).test(typeof ctx.ref === "string" ? ctx.ref : "")) {
    problemen.push(`context ref ${JSON.stringify(ctx.ref)} ontbreekt of past niet bij ${ctx.event}`);
  }
  for (const veld of ["githubSha", "headSha", "checkoutSha", "treeSha"]) if (!SHA40.test(ctx[veld] || "")) problemen.push(`context ${veld} ontbreekt of is ongeldig`);
  if (ctx.event === "pull_request" && !SHA40.test(ctx.baseSha || "")) problemen.push("context baseSha ontbreekt bij pull_request");
  if (ctx.event !== "pull_request" && ctx.baseSha !== null) problemen.push("context baseSha hoort null te zijn buiten pull_request");
  if (ctx.checkoutSha !== ctx.githubSha) problemen.push(`eigen checkout ${ctx.checkoutSha} is niet GITHUB_SHA ${ctx.githubSha}`);
  /* De checkpointfamilie draait in een container (image met digest); een keten zonder checkpoint draait er niet in. */
  if (keten.families.includes("checkpoint")) {
    if (!/@sha256:[0-9a-f]{64}$/.test(ctx.container || "")) problemen.push("context container (verwacht checkpoint-image met digest) ontbreekt");
  } else if (ctx.container !== null) problemen.push(`context container ${JSON.stringify(ctx.container)} hoort null te zijn in keten ${keten.naam} (geen container)`);
  if (!Array.isArray(jobs) || !Array.isArray(artifacts) || !zips || typeof zips !== "object") {
    return { problemen: [...problemen, "jobs-, artifact- of zipgegevens ontbreken"], provenance: prov };
  }
  /* F-09: invoer uit de API: objecten met unieke numerieke id's. */
  for (const [soort, lijst] of [["job", jobs], ["artifact", artifacts]]) {
    const ids = new Set();
    for (const x of lijst) {
      if (!x || typeof x !== "object" || Array.isArray(x)) { problemen.push(`${soort}record is geen object`); continue; }
      if (!apiId(x.id)) problemen.push(`${soort} ${x.name} zonder geldig numeriek id (${JSON.stringify(x.id)})`);
      else if (ids.has(x.id)) problemen.push(`${soort}-id ${x.id} komt meer dan één keer voor`);
      else ids.add(x.id);
    }
  }
  if (problemen.length) return { problemen, provenance: prov };
  const A = geheel(ctx.runAttempt);

  const manifestFouten = T.verifieerPlanTegenManifest(p, manifest);
  if (manifestFouten.length) return { problemen: manifestFouten.map(x => `manifest/plan: ${x}`), provenance: prov };
  prov.manifest = { versie: manifest.manifestVersie, commandosSha256: manifest.commandosSha256, aantalShards: manifest.aantalShards };
  const aantal = p.shards.length;
  const alleSlots = slots(aantal, keten.families);

  /* Jobs: verwachte set, niets onverwachts. */
  const verwachteJobNamen = new Set([keten.planJob, keten.aggregatieJob, ...alleSlots.map(jobNaam), ...keten.aanvullendeJobs]);
  for (const j of jobs) if (!j || !verwachteJobNamen.has(j.name)) problemen.push(`onverwachte job in de run: ${j && j.name}`);
  /* F-05: plan- en aggregatiejob horen bij dezelfde head en dezelfde, aaneengesloten pogingketen. */
  const planU = uitvoering(keten.planJob, jobs, A);
  problemen.push(...planU.problemen);
  if (planU.uitgevoerd && planU.uitgevoerd.headSha !== ctx.headSha) problemen.push(`${keten.planJob}: jobrecord head_sha ${planU.uitgevoerd.headSha} is niet ${ctx.headSha}`);
  prov.plan = planU.uitgevoerd;
  const agg = aggregatieRecords(jobs, A, ctx, keten.aggregatieJob);
  problemen.push(...agg.problemen);
  prov.aggregatie = agg.record;
  /* D2: aanvullende verplichte jobs (checkpoint-browsers) hebben geen rapport. Naast de needs-uitkomst (afzonderlijke poort onderaan) krijgen
     ze dezelfde afleiding van de werkelijk uitgevoerde poging als plan en slots (uitvoering()): volledige pogingketen, laatste record
     completed/success met geldige runner en tijden, kopieconsistentie en één head. De provenance legt de oorspronkelijke uitvoering
     (poging, job-ID) naast de actuele weergave (laatste poging, job-ID) vast. */
  prov.aanvullend = [];
  for (const naam of keten.aanvullendeJobs) {
    const u = uitvoering(naam, jobs, A);
    problemen.push(...u.problemen);
    if (!u.uitgevoerd) continue;
    const x = u.uitgevoerd;
    if (x.headSha !== ctx.headSha) problemen.push(`${naam}: jobrecord head_sha ${x.headSha} is niet ${ctx.headSha}`);
    prov.aanvullend.push({
      job: naam, poging: x.poging, laatstePoging: x.laatstePoging, id: x.laatsteId, laatsteId: x.laatsteId, oorspronkelijkId: x.oorspronkelijkId,
      runner: x.runner, runnerId: x.runnerId, headSha: x.headSha, gestart: x.gestart, klaar: x.klaar, status: x.status, conclusie: x.conclusie
    });
  }

  /* Artifacts: alleen bekende namen, pogingen <= huidige poging. */
  const ontleed = new Map();
  for (const a of artifacts) {
    const o = a && typeof a.name === "string" ? ontleedArtifactNaam(a.name, aantal, keten) : null;
    if (!o) { problemen.push(`onbekend artifact in de run: ${a && a.name}`); prov.onbekendeArtifacts.push(a && a.name); continue; }
    if (o.poging > A) problemen.push(`artifact ${a.name} komt uit poging ${o.poging}, hoger dan de huidige poging ${A}`);
    /* F-07: elk artifact moet aantoonbaar bij deze run horen; F-09: expired is een boolean. */
    if (!a.workflow_run || typeof a.workflow_run !== "object" || a.workflow_run.id !== geheel(ctx.runId)) problemen.push(`artifact ${a.name} hoort bij run ${a.workflow_run && typeof a.workflow_run === "object" ? JSON.stringify(a.workflow_run.id) : "(onbekend: workflow_run ontbreekt)"}, niet bij run ${ctx.runId}`);
    if (typeof a.expired !== "boolean") problemen.push(`artifact ${a.name}: expired is geen boolean (${JSON.stringify(a.expired)})`);
    ontleed.set(a, o);
  }
  const namenTeller = new Map();
  for (const a of artifacts) if (a && a.name) namenTeller.set(a.name, (namenTeller.get(a.name) || 0) + 1);
  for (const [n, c] of namenTeller) if (c > 1) problemen.push(`artifactnaam ${n} komt ${c} keer voor (dubbele poging)`);
  for (const a of artifacts) {
    const o = ontleed.get(a);
    if (o && o.soort === "resultaat" && a.expired === false && !Buffer.isBuffer(zips[a.id])) problemen.push(`resultaat-artifact ${a.name} (${a.id}) is niet opgehaald`);
  }

  const gekozen = new Map();
  for (const s of alleSlots) {
    const sleutel = slotSleutel(s);
    const u = uitvoering(jobNaam(s), jobs, A);
    problemen.push(...u.problemen);
    const regel = { slot: sleutel, job: u.uitgevoerd, artifact: null, rapportSha256: null, herhaald: false, verdrongen: [] };
    prov.slots.push(regel);
    if (!u.uitgevoerd) continue;
    const E = u.uitgevoerd.poging;
    if (u.uitgevoerd.headSha !== ctx.headSha) problemen.push(`${sleutel}: jobrecord head_sha ${u.uitgevoerd.headSha} is niet ${ctx.headSha}`);
    const eigen = artifacts.filter(a => { const o = ontleed.get(a); return o && o.soort === "resultaat" && slotSleutel(o.slot) === sleutel; });
    for (const a of eigen) {
      const x = ontleed.get(a).poging;
      if (x > E) problemen.push(`${sleutel}: resultaat uit poging ${x} terwijl de laatste uitvoering poging ${E} is`);
      else if (x < E) {
        const l = a.expired === false ? leesRapportUitZip(a, zips, rapportBestand(s)) : { fout: "verlopen" };
        const r = l.rapport;
        regel.verdrongen.push({
          poging: x, artifactNaam: a.name, artifactId: a.id, digest: a.digest || null, zipSha256: l.zipSha || null,
          uitkomst: r ? (r.klaar === true && Array.isArray(r.commandos) && r.commandos.every(c => c && c.status === 0) ? "geslaagd" : "mislukt of onvolledig") : `onleesbaar (${l.fout})`
        });
      }
    }
    regel.herhaald = E > 1 || regel.verdrongen.length > 0;
    const naam = `${resultaatPrefix(s)}-a${E}`;
    const kandidaten = artifacts.filter(a => a && a.name === naam);
    if (kandidaten.length !== 1) {
      problemen.push(`${sleutel}: ${kandidaten.length} artifacts ${naam} voor de laatste uitvoering (poging ${E}); geen terugval naar een oudere poging`);
      continue;
    }
    const a = kandidaten[0];
    if (a.expired !== false) { problemen.push(`${sleutel}: artifact ${naam} is verlopen of onbekend van status`); continue; }
    const l = leesRapportUitZip(a, zips, rapportBestand(s));
    regel.artifact = { naam, id: a.id, digest: a.digest || null, zipSha256: l.zipSha || null };
    if (l.fout) { problemen.push(`${sleutel}: ${l.fout}`); continue; }
    regel.rapportSha256 = l.rapportSha;
    const r = l.rapport;
    gekozen.set(sleutel, { s, r, E, u: u.uitgevoerd });

    /* H1: herkomstvelden volledig en gelijk aan de context en de werkelijke uitvoering. */
    const h = r.herkomst;
    if (!h || typeof h !== "object" || Array.isArray(h)) { problemen.push(`${sleutel}: rapport zonder herkomst`); continue; }
    for (const v of HERKOMST_VELDEN) if (!Object.prototype.hasOwnProperty.call(h, v)) problemen.push(`${sleutel}: herkomstveld ${v} ontbreekt`);
    const eis = (ok, tekst) => { if (!ok) problemen.push(`${sleutel}: ${tekst}`); };
    eis(r.familie === s.familie && r.rol === s.rol && (s.rol !== "shard" || (r.shard === s.shard && r.van === aantal)), `rapport hoort bij ${r.familie}/${r.rol}/${r.shard}/${r.van}`);
    eis(h.runId === geheel(ctx.runId), `runId ${h.runId} is niet de huidige run ${ctx.runId}`);
    eis(h.runAttempt === E, `runAttempt ${h.runAttempt} is niet de uitgevoerde poging ${E}`);
    eis(h.jobId === jobSleutel(s), `jobId ${h.jobId} is niet ${jobSleutel(s)}`);
    eis(apiId(h.checkRunId) && h.checkRunId === u.uitgevoerd.oorspronkelijkId, `checkRunId ${h.checkRunId} is niet de job-ID van de uitvoering (${u.uitgevoerd.oorspronkelijkId})`);
    eis(tekstOfNull(h.runnerNaam) && h.runnerNaam === u.uitgevoerd.runner, `runnerNaam ${h.runnerNaam} is niet de runner van de uitvoering (${u.uitgevoerd.runner})`);
    for (const v of ["event", "ref", "githubSha", "headSha", "baseSha", "checkoutSha", "treeSha"]) eis(h[v] === ctx[v], `${v} ${h[v]} wijkt af van de aggregatie (${ctx[v]})`);
    eis(h.checkoutSha === h.githubSha, `checkoutSha ${h.checkoutSha} is niet GITHUB_SHA ${h.githubSha}`);
    eis(s.familie === "checkpoint" ? h.container === ctx.container : h.container === null, `container ${h.container} is niet ${s.familie === "checkpoint" ? ctx.container : "null"}`);
  }

  /* Bouwketen per familie (H2/H4): één bouwartifact van de uitgevoerde bouwpoging, gelijke boomhash/poging/naam overal. */
  for (const familie of keten.families) {
    const b = gekozen.get(`${familie}-bouw`);
    if (!b || !b.r.herkomst) { problemen.push(`${familie}: geen bruikbaar bouwrapport voor de bouwketen`); continue; }
    const hb = b.r.herkomst;
    const naam = bouwArtifactNaam(familie, b.E);
    if (hb.artifactNaam !== naam) problemen.push(`${familie}-bouw: artifactNaam ${hb.artifactNaam} is niet ${naam}`);
    if (hb.artifactProducentPoging !== b.E) problemen.push(`${familie}-bouw: artifactProducentPoging ${hb.artifactProducentPoging} is niet ${b.E}`);
    if (!SHA64.test(hb.artifactBoomhash || "")) problemen.push(`${familie}-bouw: artifactBoomhash ontbreekt of is ongeldig`);
    const ba = artifacts.filter(a => a && a.name === naam);
    if (ba.length !== 1) problemen.push(`${familie}: ${ba.length} bouwartifacts ${naam} (verwacht 1)`);
    else {
      if (!/^sha256:[0-9a-f]{64}$/.test(ba[0].digest || "")) problemen.push(`${familie}: bouwartifact ${naam} zonder geldige digest`);
      if (ba[0].expired !== false) problemen.push(`${familie}: bouwartifact ${naam} is verlopen of onbekend van status`);
    }
    for (const a of artifacts) {
      const o = ontleed.get(a);
      if (o && o.soort === "bouw" && o.familie === familie && o.poging > b.E) problemen.push(`${familie}: nieuwer bouwartifact ${a.name} dan de uitgevoerde bouw (poging ${b.E})`);
    }
    prov.bouwArtifacts[familie] = { naam, id: ba[0] ? ba[0].id : null, digest: ba[0] ? ba[0].digest || null : null, boomhash: hb.artifactBoomhash, poging: b.E };
    for (const [sleutel, g] of gekozen) {
      if (g.s.familie !== familie || g.s.rol === "bouw" || !g.r.herkomst) continue;
      const h = g.r.herkomst;
      if (h.artifactBoomhash !== hb.artifactBoomhash) problemen.push(`${sleutel}: artifactBoomhash ${h.artifactBoomhash} is niet die van het gekozen bouwrapport (${hb.artifactBoomhash})`);
      if (h.artifactProducentPoging !== b.E) problemen.push(`${sleutel}: artifactProducentPoging ${h.artifactProducentPoging} is niet de bouwpoging ${b.E}`);
      if (h.artifactNaam !== naam) problemen.push(`${sleutel}: artifactNaam ${h.artifactNaam} is niet ${naam}`);
    }
  }

  /* Inhoud: bestaande fail-closed regels per familie, plus het extra-rapport. */
  for (const familie of keten.families) {
    const rapporten = [...gekozen.values()].filter(g => g.s.familie === familie && g.s.rol !== "extra").map(g => g.r);
    for (const x of T.beoordeelFamilie(familie, rapporten, p, manifest)) problemen.push(`[${familie}] ${x}`);
  }
  const ex = keten.families.includes("checkpoint") ? gekozen.get("checkpoint-extra") : null;
  if (ex) for (const x of beoordeelExtra(ex.r, manifest)) problemen.push(`[checkpoint-extra] ${x}`);

  /* needs-poort (ongewijzigd): alle verwachte jobs success. */
  if (!needs || typeof needs !== "object" || Array.isArray(needs)) problemen.push("de jobresultaten (needs) ontbreken of zijn ongeldig");
  else problemen.push(...T.beoordeelJobs(needs, keten.verwachteJobs));

  prov.problemen = problemen;
  return { problemen, provenance: prov };
}

function samenvatting(prov) {
  const regels = ["| slot | uitgevoerd in poging | artifact (ID) | digest | rapport-SHA-256 | verdrongen pogingen |", "|---|---:|---|---|---|---|"];
  for (const s of prov.slots) {
    const a = s.artifact;
    const v = s.verdrongen.map(x => `a${x.poging}: ${x.uitkomst} (${x.artifactId})`).join("; ") || "–";
    regels.push(`| ${s.slot}${s.herhaald ? " (herhaald)" : ""} | ${s.job ? s.job.poging : "?"} | ${a ? `${a.naam} (${a.id})` : "ontbreekt"} | ${a && a.digest ? a.digest.slice(7, 19) + "…" : "–"} | ${s.rapportSha256 ? s.rapportSha256.slice(0, 12) + "…" : "–"} | ${v} |`);
  }
  for (const a of prov.aanvullend || []) regels.push(`\nAanvullende verplichte job ${a.job}: ${a.status}/${a.conclusie}; oorspronkelijke uitvoering poging ${a.poging} (job-ID ${a.oorspronkelijkId}), actuele weergave poging ${a.laatstePoging} (job-ID ${a.laatsteId}), runner ${a.runner}`);
  for (const [f, b] of Object.entries(prov.bouwArtifacts)) regels.push(`\nBouwartifact ${f}: ${b.naam} (${b.id}), poging ${b.poging}, boomhash ${b.boomhash ? b.boomhash.slice(0, 16) : "?"}…`);
  return regels.join("\n");
}

/* Context van de aggregatiejob zelf. */
function contextUitOmgeving(env = process.env, gitFn = git) {
  const h = herkomstUitOmgeving(env, {}, gitFn);
  return {
    runId: h.runId, runAttempt: h.runAttempt, checkRunId: h.checkRunId, runnerNaam: h.runnerNaam, event: h.event, ref: h.ref, githubSha: h.githubSha, headSha: h.headSha,
    baseSha: h.baseSha, checkoutSha: h.checkoutSha, treeSha: h.treeSha, container: tekstOfNull(env.CI_CONTAINER_IMAGE)
  };
}

/* Leest de door herkomst-ophalen.sh geschreven map: jobs.json, artifacts.json en zips/<id>.zip. */
function leesOpgehaald(map) {
  const jobs = JSON.parse(fs.readFileSync(path.join(map, "jobs.json"), "utf8"));
  const artifacts = JSON.parse(fs.readFileSync(path.join(map, "artifacts.json"), "utf8"));
  const zips = {};
  const zm = path.join(map, "zips");
  if (fs.existsSync(zm)) {
    for (const f of fs.readdirSync(zm)) {
      const m = /^([0-9]+)\.zip$/.exec(f);
      if (!m) throw new Error(`onverwacht bestand in zips/: ${f}`);
      zips[Number(m[1])] = fs.readFileSync(path.join(zm, f));
    }
  }
  return { jobs, artifacts, zips };
}

module.exports = {
  EXTRA_COMMANDOS, HERKOMST_VELDEN, valideerKeten, slots, slotSleutel, jobNaam, jobSleutel, resultaatPrefix, rapportBestand, bouwArtifactNaam,
  herkomstUitOmgeving, contextUitOmgeving, valideerBinding, stempelBouw, crc32, leesZip, uitvoering, ontleedArtifactNaam,
  leesRapportUitZip, beoordeelExtra, beoordeelHerkomst, samenvatting, leesOpgehaald
};

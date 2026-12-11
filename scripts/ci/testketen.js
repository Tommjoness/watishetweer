"use strict";

/* Gedeelde logica voor de gesharde testketen (P3-4 / P32-B).

   De bestaande keten blijft `npm test`: één lange `&&`-keten van `node`-commando's in package.json.
   De verwachte commando's, exacte volgorde, aantallen en fasegrens zijn onafhankelijk en versiegebonden vastgelegd
   in `scripts/ci/shadow-testplan-manifest.json` (geen dynamische, zelfbevestigende telling uit package.json):
     - bouwfase: alle commando's tot en met het laatste commando dat public/ muteert (apply-*, build-weather, platform-output-cleanup, enz.).
       Daarin staan ook de fase-gebonden tests: `test:built` (basisartifact) en de 14 smoke-browsertests en verify-*-scripts die tegen
       een tussentoestand van het artifact draaien en op het definitieve artifact bewezen falen (zie docs/gesharde-testketen.md). Die blijven dus
       in dezelfde volgorde in de bouwfase.
     - shardfase: alle commando's ná het laatste muterende commando. Die draaien al tegen het definitieve artifact en worden verdeeld over shards.
   Niets wordt hier aangepast of overgeslagen: elk commando uit het manifest hoort in precies één fase en wordt per testfamilie precies één keer
   uitgevoerd (verifieer-dekking.js bewijst dat vooraf en achteraf). */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..", "..");
const PUBLIC = path.join(ROOT, "public");
const RUNTIME_BRON = path.join(ROOT, ".weather-runtime-source.tmp");
const DUREN_BESTAND = path.join(__dirname, "test-duren.json");
const MANIFEST_BESTAND = path.join(__dirname, "shadow-testplan-manifest.json");
const MANIFEST_SCHEMA_VERSIE = 1;
const AANTAL_SHARDS = 6;
const FAMILIES = Object.freeze(["test", "checkpoint"]);
/* P32-C D1/D2: de aggregatie is per testfamilie gesplitst in twee ketens, elk in een eigen workflow en run.
     test        verplichte testfamilie in .github/workflows/ci-interpretatie-v2.yml; de aggregatiejob heet `test` (vereiste check)
     checkpoint  verplichte checkpointfamilie in .github/workflows/checkpoint-eindronde.yml; de aggregatiejob heet `checkpoint` (vereiste check)
   De jobnamen van een familie zijn vast (JOB_PREFIX); de verwachte needs van een keten volgen daaruit (geen losse lijst die kan afwijken).
   D2: `aanvullendeJobs` zijn jobs van dezelfde workflow die niet tot een gesharde familie horen maar wel verplicht moeten slagen
   (voor `checkpoint`: de bestaande afzonderlijke job `checkpoint-browsers`, A-02). Zij tellen mee in de needs en in de jobset van de run,
   maar hebben geen rapport of artifact. */
const JOB_PREFIX = Object.freeze({ test: "test", checkpoint: "checkpoint" });
function familieJobs(familie) {
  const p = JOB_PREFIX[familie];
  if (!p) throw new Error(`onbekende familie ${JSON.stringify(familie)}`);
  return [`${p}-bouw`, `${p}-shards`, ...(familie === "checkpoint" ? [`${p}-extra`] : [])];
}
function maakKeten({ naam, families, planJob, aggregatieJob, herkomstArtifact, aanvullendeJobs = [] }) {
  return Object.freeze({
    naam, families: Object.freeze([...families]), planJob, aggregatieJob, herkomstArtifact,
    aanvullendeJobs: Object.freeze([...aanvullendeJobs]),
    verwachteJobs: Object.freeze([planJob, ...families.flatMap(familieJobs), ...aanvullendeJobs])
  });
}
const KETENS = Object.freeze({
  test: maakKeten({ naam: "test", families: ["test"], planJob: "test-plan", aggregatieJob: "test", herkomstArtifact: "test-herkomst" }),
  checkpoint: maakKeten({
    naam: "checkpoint", families: ["checkpoint"], planJob: "checkpoint-plan", aggregatieJob: "checkpoint", herkomstArtifact: "checkpoint-herkomst",
    aanvullendeJobs: ["checkpoint-browsers"]
  })
});
/* Verwachte needs van de aggregatie `checkpoint` (gesharde checkpointfamilie, aanvullende checkpointtests en checkpoint-browsers). */
const VERWACHTE_CHECKPOINT_JOBS = KETENS.checkpoint.verwachteJobs;

/* Scripts die public/ schrijven of tijdelijk vervangen. Alles wat apply-*.js heet (behalve .test.js) hoort er ook bij. */
const MUTATOR_BESTANDEN = Object.freeze(new Set([
  "build-weather.js", "inject-extra-neerslagproviders.js", "postbuild-pipeline.js", "desktop-refinement-20260829.js",
  "release-recovery-finalize.js", "platform-output-cleanup.js"
]));

function leesScripts() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts;
}

/* Expandeert een npm-script naar de platte lijst commando's, in dezelfde volgorde als npm ze uitvoert. */
function expandeer(scripts, tekst) {
  const uit = [];
  for (const onderdeel of tekst.split(" && ")) {
    const c = onderdeel.trim();
    const m = /^npm run (\S+)$/.exec(c);
    if (m) {
      if (!Object.prototype.hasOwnProperty.call(scripts, m[1])) throw new Error(`npm-script ${m[1]} bestaat niet`);
      uit.push(...expandeer(scripts, scripts[m[1]]));
    } else uit.push(c);
  }
  return uit;
}

/* P32-C D2: npm voert bij `npm test` en bij ieder (geneste) `npm run <naam>` ook de lifecyclehooks `pre<naam>` en `post<naam>` uit.
   De gesharde ketens lopen over de geëxpandeerde lijst `node`-commando's en zouden zo'n hook ongemerkt overslaan, terwijl een lokale
   `npm test` hem wel draait. Daarom is het bestaan van zo'n hook voor een uitgevoerd script fail-closed rood in beide families
   (plan, run-fase, resultaten en herkomst gebruiken allemaal verifieerPlanTegenManifest). Een hook voor een script dat niet in de
   testketen zit (bijvoorbeeld `postbuild` bij `npm run build` in checkpoint-browsers) valt er niet onder. */
function uitgevoerdeScriptNamen(scripts, naam = "test", uit = new Set()) {
  if (uit.has(naam)) return uit;
  if (!Object.prototype.hasOwnProperty.call(scripts, naam)) throw new Error(`npm-script ${naam} bestaat niet`);
  uit.add(naam);
  for (const onderdeel of String(scripts[naam]).split(" && ")) {
    const m = /^npm run (\S+)$/.exec(onderdeel.trim());
    if (m) uitgevoerdeScriptNamen(scripts, m[1], uit);
  }
  return uit;
}

function lifecycleHooks(scripts = leesScripts()) {
  const hooks = [];
  for (const naam of uitgevoerdeScriptNamen(scripts)) {
    for (const soort of ["pre", "post"]) {
      const hook = `${soort}${naam}`;
      if (Object.prototype.hasOwnProperty.call(scripts, hook)) hooks.push({ hook, voor: naam, soort });
    }
  }
  return hooks;
}

function origineleKeten(scripts = leesScripts()) {
  return expandeer(scripts, scripts.test);
}

function bestandVan(commando) {
  const m = /^node (\S+)/.exec(commando);
  if (!m) throw new Error(`geen eenvoudig node-commando: ${commando}`);
  return m[1];
}

function eenvoudig(commando) {
  return typeof commando === "string" && /^node [A-Za-z0-9_./@-]+(?: [A-Za-z0-9_./=:@-]+)*$/.test(commando);
}

function isMutator(commando) {
  const b = path.basename(bestandVan(commando));
  return (/^apply-.*\.js$/.test(b) && !b.endsWith(".test.js")) || MUTATOR_BESTANDEN.has(b);
}

function hashCommandos(commandos) {
  return crypto.createHash("sha256").update(`${commandos.join("\n")}\n`, "utf8").digest("hex");
}

function leesTestplanManifest(pad = MANIFEST_BESTAND) {
  return JSON.parse(fs.readFileSync(pad, "utf8"));
}

/* Fail-closed validatie van het onafhankelijke, geordende en versiegebonden testplanmanifest zelf. */
function valideerTestplanManifest(manifest) {
  const problemen = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return ["testplanmanifest ontbreekt of is geen JSON-object"];
  }
  if (manifest.schemaVersie !== MANIFEST_SCHEMA_VERSIE) {
    problemen.push(`onbekende manifest-schemaVersie ${JSON.stringify(manifest.schemaVersie)} (verwacht ${MANIFEST_SCHEMA_VERSIE})`);
  }
  if (typeof manifest.manifestVersie !== "string" || !manifest.manifestVersie.trim()) {
    problemen.push("manifestVersie ontbreekt of is leeg");
  }
  if (typeof manifest.gebaseerdOpCommit !== "string" || !/^[0-9a-f]{40}$/.test(manifest.gebaseerdOpCommit)) {
    problemen.push("gebaseerdOpCommit ontbreekt of is geen volledige 40-tekens commit-SHA");
  }
  if (manifest.aantalShards !== AANTAL_SHARDS) {
    problemen.push(`manifest aantalShards is ${JSON.stringify(manifest.aantalShards)} (verwacht ${AANTAL_SHARDS})`);
  }
  if (!Array.isArray(manifest.families) || manifest.families.join(",") !== FAMILIES.join(",")) {
    problemen.push(`manifest families wijkt af (verwacht ${FAMILIES.join(",")})`);
  }
  if (!Array.isArray(manifest.commandos) || manifest.commandos.length === 0) {
    problemen.push("manifest.commandos ontbreekt of is leeg");
    return problemen;
  }
  if (!Number.isInteger(manifest.verwachtTotaal) || manifest.verwachtTotaal !== manifest.commandos.length) {
    problemen.push(`manifest verwachtTotaal (${manifest.verwachtTotaal}) komt niet overeen met aantal opdrachten (${manifest.commandos.length})`);
  }
  const gezien = new Map();
  let alleGeldig = true;
  for (let i = 0; i < manifest.commandos.length; i++) {
    const c = manifest.commandos[i];
    if (!eenvoudig(c)) {
      alleGeldig = false;
      problemen.push(`manifest bevat geen eenvoudig node-commando op #${i}: ${JSON.stringify(c)}`);
    } else if (gezien.has(c)) {
      problemen.push(`dubbele opdracht in manifest op #${gezien.get(c)} en #${i}: ${c}`);
    } else {
      gezien.set(c, i);
    }
  }
  if (alleGeldig) {
    const berekend = hashCommandos(manifest.commandos);
    if (manifest.commandosSha256 !== berekend) {
      problemen.push(`manifest commandosSha256 komt niet overeen (verwacht ${berekend}, gevonden ${JSON.stringify(manifest.commandosSha256)})`);
    }
  }
  if (!Number.isInteger(manifest.laatsteMutatorIndex) || manifest.laatsteMutatorIndex < 0 || manifest.laatsteMutatorIndex >= manifest.commandos.length) {
    problemen.push(`manifest laatsteMutatorIndex ongeldig: ${JSON.stringify(manifest.laatsteMutatorIndex)}`);
  } else {
    const mutCmd = manifest.commandos[manifest.laatsteMutatorIndex];
    if (mutCmd !== manifest.laatsteMutatorCommando) {
      problemen.push(`manifest laatsteMutatorCommando (${JSON.stringify(manifest.laatsteMutatorCommando)}) wijkt af van #${manifest.laatsteMutatorIndex} (${JSON.stringify(mutCmd)})`);
    } else if (eenvoudig(mutCmd) && !isMutator(mutCmd)) {
      problemen.push(`manifest laatsteMutatorCommando op #${manifest.laatsteMutatorIndex} is geen mutator: ${mutCmd}`);
    }
    for (let i = manifest.laatsteMutatorIndex + 1; i < manifest.commandos.length; i++) {
      const c = manifest.commandos[i];
      if (eenvoudig(c) && isMutator(c)) {
        problemen.push(`manifest bevat mutator ná laatsteMutatorIndex op #${i}: ${c}`);
      }
    }
    if (manifest.verwachtBouwAantal !== manifest.laatsteMutatorIndex + 1) {
      problemen.push(`manifest verwachtBouwAantal (${manifest.verwachtBouwAantal}) klopt niet met laatsteMutatorIndex + 1 (${manifest.laatsteMutatorIndex + 1})`);
    }
    const verwShardbaar = manifest.commandos.length - (manifest.laatsteMutatorIndex + 1);
    if (manifest.verwachtShardbaarAantal !== verwShardbaar || verwShardbaar <= 0) {
      problemen.push(`manifest verwachtShardbaarAantal (${manifest.verwachtShardbaarAantal}) klopt niet (verwacht ${verwShardbaar})`);
    }
  }
  return problemen;
}

/* Fail-closed vergelijking van het uit package.json opgebouwde plan tegen het onafhankelijke, geordende manifest.
   Detecteert ontbrekende, dubbele, extra, gewijzigde en verkeerd geordende opdrachten, fasegrensdrift en shardfouten. */
function verifieerPlanTegenManifest(p, manifest = leesTestplanManifest()) {
  const manifestFouten = valideerTestplanManifest(manifest);
  if (manifestFouten.length) return manifestFouten.map(x => `manifestfout: ${x}`);
  const problemen = [];
  if (!p || !Array.isArray(p.alle) || !Array.isArray(p.bouw) || !Array.isArray(p.shardbaar) || !Array.isArray(p.shards)) {
    return ["plan ontbreekt of is ongeldig"];
  }

  for (let i = 0; i < p.alle.length; i++) {
    if (!eenvoudig(p.alle[i])) problemen.push(`geen eenvoudig node-commando op #${i}: ${p.alle[i]}`);
  }
  /* D2: npm-lifecyclehooks (pre/post) van uitgevoerde scripts vallen buiten de gesharde dekking en zijn daarom rood. */
  if (!Array.isArray(p.hooks)) problemen.push("plan bevat geen lifecyclehookcontrole (hooks ontbreekt)");
  else for (const h of p.hooks) problemen.push(`npm-lifecyclehook ${h.hook} (${h.soort} van ${h.voor}) draait bij npm test maar niet in de gesharde keten; verwijder de hook of neem zijn commando's expliciet op in het manifest`);

  const manifestIndex = new Map();
  manifest.commandos.forEach((c, i) => manifestIndex.set(c, i));

  const actueelIndexen = new Map();
  for (let i = 0; i < p.alle.length; i++) {
    const c = p.alle[i];
    if (!actueelIndexen.has(c)) actueelIndexen.set(c, []);
    actueelIndexen.get(c).push(i);
  }
  for (const [c, idxs] of actueelIndexen.entries()) {
    if (idxs.length > 1) problemen.push(`dubbele testopdracht in package.json op indexen [${idxs.join(", ")}]: ${c}`);
  }

  for (const c of manifest.commandos) {
    if (!actueelIndexen.has(c)) problemen.push(`ontbrekende testopdracht t.o.v. manifest: ${c}`);
  }
  for (const c of actueelIndexen.keys()) {
    if (!manifestIndex.has(c)) problemen.push(`extra/gewijzigde testopdracht niet in manifest: ${c}`);
  }

  if (p.alle.length !== manifest.verwachtTotaal) {
    problemen.push(`verwacht ${manifest.verwachtTotaal} commando's volgens manifest ${manifest.manifestVersie}, gevonden ${p.alle.length} (werk het manifest en de verwachting bewust bij)`);
  }

  const maxIdx = Math.min(p.alle.length, manifest.commandos.length);
  for (let i = 0; i < maxIdx; i++) {
    if (p.alle[i] !== manifest.commandos[i]) {
      const staatElders = manifestIndex.has(p.alle[i]);
      problemen.push(
        staatElders
          ? `verkeerde volgorde op #${i}: verwacht ${manifest.commandos[i]}, gevonden ${p.alle[i]} (manifestpositie #${manifestIndex.get(p.alle[i])})`
          : `gewijzigde testopdracht op #${i}: verwacht ${manifest.commandos[i]}, gevonden ${p.alle[i]}`
      );
    }
  }

  if (p.laatsteMutator !== manifest.laatsteMutatorIndex || p.alle[p.laatsteMutator] !== manifest.laatsteMutatorCommando) {
    problemen.push(`fasegrens wijkt af van manifest: verwacht #${manifest.laatsteMutatorIndex} (${manifest.laatsteMutatorCommando}), gevonden #${p.laatsteMutator} (${p.alle[p.laatsteMutator]})`);
  }
  if (p.bouw.length !== manifest.verwachtBouwAantal) {
    problemen.push(`bouwfase telt ${p.bouw.length} commando's (verwacht ${manifest.verwachtBouwAantal} volgens manifest)`);
  }
  if (p.shardbaar.length !== manifest.verwachtShardbaarAantal) {
    problemen.push(`shardfase telt ${p.shardbaar.length} commando's (verwacht ${manifest.verwachtShardbaarAantal} volgens manifest)`);
  }

  const geteld = new Array(p.alle.length).fill(0);
  for (const i of p.bouw) {
    if (Number.isInteger(i) && i >= 0 && i < p.alle.length) geteld[i]++;
    else problemen.push(`ongeldige bouwindex ${i}`);
  }
  p.shards.forEach((s, k) => {
    for (const i of s.indexen) {
      if (Number.isInteger(i) && i >= 0 && i < p.alle.length) geteld[i]++;
      else problemen.push(`ongeldige shardindex ${i} in shard ${k + 1}`);
    }
  });
  geteld.forEach((n, i) => {
    if (n !== 1) problemen.push(`commando #${i} zit ${n} keer in het plan: ${p.alle[i]}`);
  });
  if (p.bouw.join(",") !== Array.from({ length: p.laatsteMutator + 1 }, (_, i) => i).join(",")) {
    problemen.push("de bouwfase is geen aaneengesloten voorvoegsel van de oorspronkelijke volgorde");
  }
  for (const i of p.shardbaar) {
    if (eenvoudig(p.alle[i]) && isMutator(p.alle[i])) problemen.push(`muterend commando in een shard: #${i} ${p.alle[i]}`);
  }
  if (p.shards.length !== manifest.aantalShards) {
    problemen.push(`plan heeft ${p.shards.length} shards (verwacht ${manifest.aantalShards})`);
  }
  const alleShards = p.shards.flatMap(s => s.indexen);
  if (new Set(alleShards).size !== alleShards.length) problemen.push("een commando staat in meer dan één shard");
  if (p.shards.some(s => !s.indexen.length)) problemen.push("een shard is leeg");
  return problemen;
}

function leesDuren() {
  try { return JSON.parse(fs.readFileSync(DUREN_BESTAND, "utf8")); } catch { return {}; }
}

/* Deterministische LPT-verdeling (zwaarste eerst, steeds naar de minst beladen shard). Gelijke gewichten: op volgorde van index.
   Onbekende commando's krijgen de mediaan van de bekende, zodat een nieuwe test nooit gewicht 0 heeft. */
function verdeel(indexen, commandos, aantal = AANTAL_SHARDS, duren = leesDuren()) {
  const bekend = Object.values(duren).filter(Number.isFinite).sort((a, b) => a - b);
  const mediaan = bekend.length ? bekend[Math.floor(bekend.length / 2)] : 1;
  const gewicht = i => (Number.isFinite(duren[commandos[i]]) ? duren[commandos[i]] : mediaan);
  const volgorde = [...indexen].sort((a, b) => gewicht(b) - gewicht(a) || a - b);
  const shards = Array.from({ length: aantal }, () => ({ indexen: [], gewicht: 0 }));
  for (const i of volgorde) {
    let k = 0;
    for (let j = 1; j < aantal; j++) if (shards[j].gewicht < shards[k].gewicht) k = j;
    shards[k].indexen.push(i);
    shards[k].gewicht += gewicht(i);
  }
  for (const s of shards) s.indexen.sort((a, b) => a - b);
  return shards;
}

/* Het plan: bouwfase (voorvoegsel van de originele keten) en shards (de rest), met alle indexen van de originele keten. */
function plan(scripts = leesScripts(), aantal = AANTAL_SHARDS, duren = leesDuren()) {
  const alle = origineleKeten(scripts);
  const laatste = alle.reduce((m, c, i) => (eenvoudig(c) && isMutator(c) ? i : m), -1);
  if (laatste < 0) throw new Error("geen muterend commando gevonden");
  const bouw = alle.map((_, i) => i).filter(i => i <= laatste);
  const shardbaar = alle.map((_, i) => i).filter(i => i > laatste);
  return { alle, laatsteMutator: laatste, bouw, shardbaar, shards: verdeel(shardbaar, alle, aantal, duren), hooks: lifecycleHooks(scripts) };
}

/* ---------- Artifact: inhoud, checksums, scan op gevoelige gegevens ---------- */

function bestandenIn(map, voorvoegsel, uit = []) {
  if (!fs.existsSync(map)) return uit;
  for (const ent of fs.readdirSync(map, { withFileTypes: true })) {
    const p = path.join(map, ent.name);
    if (ent.isSymbolicLink()) throw new Error(`symlink in artifact niet toegestaan: ${voorvoegsel}${ent.name}`);
    if (ent.isDirectory()) bestandenIn(p, `${voorvoegsel}${ent.name}/`, uit);
    else if (ent.isFile()) uit.push({ rel: `${voorvoegsel}${ent.name}`, abs: p });
  }
  return uit;
}

/* Het artifact bestaat uit precies public/ en .weather-runtime-source.tmp (door release-bundle-consistency gelezen). */
function artifactBestanden(root = ROOT) {
  const lijst = bestandenIn(path.join(root, "public"), "public/");
  const bron = path.join(root, ".weather-runtime-source.tmp");
  if (fs.existsSync(bron)) lijst.push({ rel: ".weather-runtime-source.tmp", abs: bron });
  return lijst.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function sha256(abs) {
  return crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
}

function maakManifest(root = ROOT) {
  const bestanden = {};
  let bytes = 0;
  for (const { rel, abs } of artifactBestanden(root)) {
    bestanden[rel] = sha256(abs);
    bytes += fs.statSync(abs).size;
  }
  const boom = crypto.createHash("sha256");
  for (const rel of Object.keys(bestanden)) boom.update(`${rel}\0${bestanden[rel]}\n`);
  return { versie: 1, aantal: Object.keys(bestanden).length, bytes, boomhash: boom.digest("hex"), bestanden };
}

/* Fail-closed: ieder ontbrekend, extra of afwijkend bestand is een probleem; een leeg artifact ook. */
function verifieerManifest(manifest, root = ROOT) {
  const problemen = [];
  if (!manifest || manifest.versie !== 1 || !manifest.bestanden) return ["manifest ontbreekt of is ongeldig"];
  if (!manifest.aantal) problemen.push("manifest bevat geen bestanden");
  if (!manifest.bestanden["public/index.html"]) problemen.push("public/index.html ontbreekt in het manifest");
  const nu = maakManifest(root);
  for (const rel of Object.keys(manifest.bestanden)) {
    if (!(rel in nu.bestanden)) problemen.push(`ontbreekt: ${rel}`);
    else if (nu.bestanden[rel] !== manifest.bestanden[rel]) problemen.push(`afwijkend: ${rel}`);
  }
  for (const rel of Object.keys(nu.bestanden)) if (!(rel in manifest.bestanden)) problemen.push(`extra: ${rel}`);
  if (!problemen.length && nu.boomhash !== manifest.boomhash) problemen.push("boomhash komt niet overeen");
  return problemen;
}

const VERBODEN_NAMEN = [/(^|\/)\.env(\.|$)/i, /\.pem$/i, /\.p12$/i, /\.pfx$/i, /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, /(^|\/)\.npmrc$/i, /(^|\/)\.git(\/|$)/, /(^|\/)node_modules(\/|$)/, /\.key$/i];
const GEVOELIGE_INHOUD = [
  ["privésleutel", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----/],
  ["AWS-toegangssleutel", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub-token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ["Slack-token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ["Google-API-sleutel", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Stripe-sleutel", /\b[sr]k_live_[0-9A-Za-z]{16,}\b/],
  ["Cloudflare API-token", /\bcf[a-z]{0,3}_[A-Za-z0-9_-]{36,}\b/],
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._~+/-]{30,}={0,2}/],
  ["URL met wachtwoord", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"']+:[^\s/@"']{6,}@[^\s/"']+/i],
  ["toegewezen geheim", /\b(?:client[_-]?secret|api[_-]?secret|secret[_-]?key|access[_-]?token|auth[_-]?token|password|passwd)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{16,}["']/i]
];

/* Scant op bestandsnamen en inhoud van gevoelige gegevens. Tekstbestanden worden volledig gelezen; binaire bestanden alleen op naam. */
function scanGevoelig(root = ROOT) {
  const treffers = [];
  const TEKST = /\.(?:html?|js|mjs|cjs|css|json|txt|xml|svg|webmanifest|map|tmp|md|csv)$/i;
  for (const { rel, abs } of artifactBestanden(root)) {
    for (const re of VERBODEN_NAMEN) if (re.test(rel)) treffers.push({ bestand: rel, soort: "verboden bestandsnaam" });
    if (!TEKST.test(rel) && rel !== ".weather-runtime-source.tmp") continue;
    const inhoud = fs.readFileSync(abs, "utf8");
    for (const [soort, re] of GEVOELIGE_INHOUD) {
      const m = re.exec(inhoud);
      if (m) treffers.push({ bestand: rel, soort, voorbeeld: m[0].slice(0, 6) + "…" });
    }
  }
  return treffers;
}

/* ---------- Beoordeling van uitvoerresultaten: fail-closed ---------- */

/* resultaten: array van uitvoerrapporten ({familie, rol, shard, van, manifestVersie, commandosSha256, commandos:[{index,commando,status}]})
   van één testfamily. Verwacht: precies één bouwrapport en precies shards 1..aantal; alle commando's van het manifest precies één keer,
   allemaal status 0, in de verwachte volgorde en gebonden aan dezelfde manifestversie/hash (indien manifest meegegeven). */
function beoordeelFamilie(familie, resultaten, p = plan(), manifest = null) {
  const problemen = [];
  if (manifest !== null) {
    for (const x of verifieerPlanTegenManifest(p, manifest)) problemen.push(x);
    if (problemen.length) return problemen;
  }
  if (!Array.isArray(resultaten)) return ["resultatenlijst ontbreekt of is geen array"];
  const bouw = resultaten.filter(r => r && r.rol === "bouw");
  const shards = resultaten.filter(r => r && r.rol === "shard");
  const vreemd = resultaten.filter(r => !r || (r.rol !== "bouw" && r.rol !== "shard"));
  if (vreemd.length) problemen.push(`${vreemd.length} onherkenbaar(e) resultaatbestand(en)`);
  for (const r of resultaten) if (r && r.familie !== familie) problemen.push(`rapport met familie ${r.familie} in de familie ${familie}`);
  if (bouw.length !== 1) problemen.push(`${bouw.length} bouwrapporten (verwacht 1)`);
  const aantal = p.shards.length;
  for (let n = 1; n <= aantal; n++) {
    const s = shards.filter(r => r.shard === n);
    if (s.length !== 1) problemen.push(`${s.length} rapporten voor shard ${n} (verwacht 1)`);
    else if (s[0].van !== aantal) problemen.push(`shard ${n} is gemaakt voor ${s[0].van} shards (verwacht ${aantal})`);
  }
  for (const r of shards) if (!(Number.isInteger(r.shard) && r.shard >= 1 && r.shard <= aantal)) problemen.push(`onverwachte shard ${r.shard}`);
  const geteld = new Map();
  for (const r of [...bouw, ...shards]) {
    const label = `${r.rol}${r.shard ? ` ${r.shard}` : ""}`;
    if (manifest !== null) {
      if (r.manifestVersie !== manifest.manifestVersie) {
        problemen.push(`rapport ${label} gebruikt manifestVersie ${JSON.stringify(r.manifestVersie)} (verwacht ${manifest.manifestVersie})`);
      }
      if (r.commandosSha256 !== manifest.commandosSha256) {
        problemen.push(`rapport ${label} gebruikt afwijkende commandosSha256 ${JSON.stringify(r.commandosSha256)}`);
      }
    }
    if (!Array.isArray(r.commandos)) { problemen.push(`rapport zonder commandolijst (${label})`); continue; }
    if (r.klaar !== true) problemen.push(`rapport ${label} is niet afgerond (de job is onderbroken of afgebroken)`);
    const rapportIndexen = [];
    for (const c of r.commandos) {
      if (!c || typeof c !== "object" || Array.isArray(c) || !Number.isInteger(c.index)) {
        problemen.push(`ongeldig commandorecord in rapport ${label}`);
        continue;
      }
      rapportIndexen.push(c.index);
      geteld.set(c.index, (geteld.get(c.index) || 0) + 1);
      if (c.status !== 0) problemen.push(`gefaald (status ${c.status}): #${c.index} ${c.commando}`);
      if (c.commando !== p.alle[c.index]) problemen.push(`commando #${c.index} wijkt af van manifest/package.json: ${c.commando}`);
    }
    if (r.rol === "bouw") {
      const verwacht = p.bouw.join(",");
      if (rapportIndexen.join(",") !== verwacht) problemen.push("bouwfase is niet precies de verwachte reeks commando's in de oorspronkelijke volgorde");
    } else if (r.rol === "shard" && Number.isInteger(r.shard) && r.shard >= 1 && r.shard <= aantal) {
      if (rapportIndexen.join(",") !== p.shards[r.shard - 1].indexen.join(",")) problemen.push(`shard ${r.shard} voerde niet precies de toegewezen commando's in de verwachte volgorde uit`);
    }
  }
  for (let i = 0; i < p.alle.length; i++) {
    const n = geteld.get(i) || 0;
    if (n !== 1) problemen.push(`commando #${i} is ${n} keer uitgevoerd (verwacht 1): ${p.alle[i]}`);
  }
  for (const i of geteld.keys()) if (!(i >= 0 && i < p.alle.length)) problemen.push(`onbekend commando-index ${i}`);
  return problemen;
}

/* Aggregatie over jobresultaten van GitHub (needs.<job>.result): alleen "success" telt; skipped, cancelled, failure en ontbrekend zijn rood.
   Met verwachteJobs worden tevens ontbrekende en onverwachte jobnamen fail-closed afgekeurd. */
function beoordeelJobs(jobs, verwachteJobs = null) {
  const problemen = [];
  if (!jobs || typeof jobs !== "object" || Array.isArray(jobs)) return ["jobresultaten ontbreken of zijn ongeldig"];
  const namen = Object.keys(jobs);
  if (!namen.length) problemen.push("geen jobresultaten ontvangen");
  if (Array.isArray(verwachteJobs)) {
    const verwachtSet = new Set(verwachteJobs);
    for (const v of verwachteJobs) {
      if (!Object.prototype.hasOwnProperty.call(jobs, v)) problemen.push(`verwachte job ontbreekt in jobresultaten: ${v}`);
    }
    for (const n of namen) {
      if (!verwachtSet.has(n)) problemen.push(`onverwachte job in jobresultaten: ${n}`);
    }
  }
  for (const n of namen) if (jobs[n] !== "success") problemen.push(`job ${n}: ${jobs[n] === undefined || jobs[n] === "" ? "geen resultaat" : jobs[n]} (verwacht success)`);
  return problemen;
}

module.exports = {
  ROOT, PUBLIC, RUNTIME_BRON, AANTAL_SHARDS, FAMILIES, DUREN_BESTAND,
  MANIFEST_BESTAND, MANIFEST_SCHEMA_VERSIE, VERWACHTE_CHECKPOINT_JOBS, JOB_PREFIX, KETENS, familieJobs, maakKeten,
  leesScripts, expandeer, uitgevoerdeScriptNamen, lifecycleHooks, origineleKeten, bestandVan, eenvoudig, isMutator,
  hashCommandos, leesTestplanManifest, valideerTestplanManifest, verifieerPlanTegenManifest,
  leesDuren, verdeel, plan,
  artifactBestanden, maakManifest, verifieerManifest, scanGevoelig, beoordeelFamilie, beoordeelJobs
};

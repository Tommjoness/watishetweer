"use strict";

/* Eenheidstests voor de gesharde testketen (P3-4 / P32-B):
   - onafhankelijk, geordend en versiegebonden manifest (302 commando's = 227 bouw + 75 shardbaar, laatste mutator #226);
   - statische afdwinging zonder dynamische, zelfbevestigende telling;
   - negatieve tegenproeven: ontbrekende, dubbele, extra, gewijzigde en verkeerd geordende testopdrachten, fasegrensdrift,
     corrupt/ongeldig manifest, onvolledige/afwijkende resultaten, ontbrekende/onverwachte/gefaalde/overgeslagen/geannuleerde jobs;
   - P32-C D1/D2: twee verplichte ketens (testfamilie in ci-interpretatie-v2.yml met aggregatie `test`, checkpointfamilie in
     checkpoint-eindronde.yml met aggregatie `checkpoint` en de aanvullende job `checkpoint-browsers`), needs-pariteit per keten, geen
     paths-filter, exact één job met de naam `test` en exact één met de naam `checkpoint`, geen seriële `npm test` meer in `test` en
     `checkpoint`, geen Shadow-workflow meer;
   - D2: npm-lifecyclehooks (pre/post) van uitgevoerde scripts zijn fail-closed rood voor beide families;
   - artifact (manifest, wijzigingen, gevoelige gegevens, symlinks) en `run-fase schoon`. */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const T = require("./testketen.js");

let n = 0;
const ok = (c, m) => { assert(c, m); n++; };
const gelijk = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const VERWACHT_TOTAAL = 302;
const VERWACHT_BOUW = 227;
const VERWACHT_SHARDBAAR = 75;
const VERWACHT_LAATSTE_MUTATOR = 226;
const VERWACHT_LAATSTE_MUTATOR_CMD = "node scripts/apply-tekstgrootte-desktop-g2d-20261125.js";

/* ---------- Onafhankelijk, geordend en versiegebonden manifest ---------- */
const manifest = T.leesTestplanManifest();
gelijk(T.valideerTestplanManifest(manifest), [], "shadow-testplan-manifest.json is intern geldig");
gelijk(manifest.schemaVersie, 1, "manifest schemaVersie is 1");
gelijk(manifest.manifestVersie, "p32-c-v2", "manifest manifestVersie is p32-c-v2 (C.4-2: zes shards)");
gelijk(manifest.aantalShards, 6, "manifest aantalShards is 6");
gelijk(T.AANTAL_SHARDS, 6, "testketen.js AANTAL_SHARDS is 6");
gelijk(manifest.verwachtTotaal, VERWACHT_TOTAAL, "manifest verwacht exact 302 top-level commando's");
gelijk(manifest.commandos.length, VERWACHT_TOTAAL, "manifest.commandos bevat exact 302 commando's");
gelijk(manifest.verwachtBouwAantal, VERWACHT_BOUW, "manifest verwacht exact 227 bouwcommando's");
gelijk(manifest.verwachtShardbaarAantal, VERWACHT_SHARDBAAR, "manifest verwacht exact 75 shardbare commando's");
gelijk(manifest.laatsteMutatorIndex, VERWACHT_LAATSTE_MUTATOR, "manifest laatsteMutatorIndex is 226");
gelijk(manifest.laatsteMutatorCommando, VERWACHT_LAATSTE_MUTATOR_CMD, "manifest laatsteMutatorCommando klopt");
gelijk(manifest.commandosSha256, T.hashCommandos(manifest.commandos), "manifest commandosSha256 klopt met geordende lijst");

/* ---------- Plan tegen manifest en actuele package.json ---------- */
const p = T.plan();
gelijk(T.verifieerPlanTegenManifest(p, manifest), [], "actuele package.json komt exact overeen met het manifest");
gelijk(p.alle.length, VERWACHT_TOTAAL, "de oorspronkelijke keten telt 302 commando's");
gelijk(new Set(p.alle).size, VERWACHT_TOTAAL, "alle 302 commando's zijn uniek");
ok(p.alle.every(T.eenvoudig), "alle commando's zijn eenvoudige node-commando's");
const geteld = new Array(VERWACHT_TOTAAL).fill(0);
p.bouw.forEach(i => geteld[i]++);
p.shards.forEach(s => s.indexen.forEach(i => geteld[i]++));
ok(geteld.every(x => x === 1), "elk commando zit in precies één fase of shard");
gelijk(p.bouw, Array.from({ length: p.laatsteMutator + 1 }, (_, i) => i), "de bouwfase is het voorvoegsel van de oorspronkelijke volgorde");
gelijk(p.bouw.length, VERWACHT_BOUW, "bouwfase telt 227 commando's");
gelijk(p.shardbaar.length, VERWACHT_SHARDBAAR, "shardfase telt 75 commando's");
ok(p.shardbaar.every(i => !T.isMutator(p.alle[i])), "geen muterend commando in de shards");
ok(T.isMutator(p.alle[p.laatsteMutator]), "het laatste muterende commando is een mutator");
gelijk(p.alle[p.laatsteMutator], VERWACHT_LAATSTE_MUTATOR_CMD, "laatste mutator is apply-tekstgrootte-desktop-g2d-20261125.js");
gelijk(p.shards.length, 6, "zes shards");
ok(p.shards.every(s => s.indexen.length > 0), "geen lege shard");
gelijk(p.bouw.length + p.shardbaar.length, VERWACHT_TOTAAL, "bouw en shardbaar tellen op tot 302");
ok(p.alle.slice(0, p.laatsteMutator + 1).some(c => /run-prelaunch-isolated/.test(c)), "run-prelaunch-isolated (herstelt public/ tijdelijk) zit in de bouwfase");
for (const c of ["node scripts/platform-output-cleanup.js", "node scripts/apply-voet.js", "node scripts/apply-kleur-20261012.js runtime", "node build-weather.js"]) ok(T.isMutator(c), `${c} is een mutator`);
for (const c of ["node scripts/apply-voet.test.js", "node scripts/verify-final-27.js", "node browser-final-desktop-ui-20260902.test.js"]) ok(!T.isMutator(c), `${c} is geen mutator`);

/* ---------- Negatieve manifest-validatie (fail-closed op corrupt/verouderd manifest) ---------- */
const kloonManifest = wijzig => {
  const m = JSON.parse(JSON.stringify(manifest));
  wijzig(m);
  return m;
};
const manifestMutaties = {
  "null manifest": () => null,
  "array manifest": () => [],
  "verkeerde schemaVersie": () => kloonManifest(m => { m.schemaVersie = 99; }),
  "lege manifestVersie": () => kloonManifest(m => { m.manifestVersie = ""; }),
  "ongeldige gebaseerdOpCommit": () => kloonManifest(m => { m.gebaseerdOpCommit = "niet-een-sha"; }),
  "verkeerd aantalShards": () => kloonManifest(m => { m.aantalShards = 3; }),
  "verkeerde families": () => kloonManifest(m => { m.families = ["test"]; }),
  "lege commandos": () => kloonManifest(m => { m.commandos = []; }),
  "afwijkend verwachtTotaal": () => kloonManifest(m => { m.verwachtTotaal = 300; }),
  "vervalste commandosSha256": () => kloonManifest(m => { m.commandosSha256 = "0".repeat(64); }),
  "dubbele opdracht in manifest": () => kloonManifest(m => { m.commandos[1] = m.commandos[0]; m.commandosSha256 = T.hashCommandos(m.commandos); }),
  "niet-eenvoudig commando in manifest": () => kloonManifest(m => { m.commandos[0] = "node a.js && rm -rf /"; m.commandosSha256 = T.hashCommandos(m.commandos); }),
  "verkeerde laatsteMutatorIndex": () => kloonManifest(m => { m.laatsteMutatorIndex = 225; m.verwachtBouwAantal = 226; m.verwachtShardbaarAantal = 76; }),
  "mutator na laatsteMutatorIndex": () => kloonManifest(m => {
    m.commandos[m.commandos.length - 1] = "node scripts/apply-extra.js";
    m.commandosSha256 = T.hashCommandos(m.commandos);
  }),
  "verkeerd verwachtBouwAantal": () => kloonManifest(m => { m.verwachtBouwAantal = 226; }),
  "verkeerd verwachtShardbaarAantal": () => kloonManifest(m => { m.verwachtShardbaarAantal = 74; })
};
for (const [naam, maak] of Object.entries(manifestMutaties)) {
  const fouten = T.valideerTestplanManifest(maak());
  ok(fouten.length > 0, `manifest fail-closed: ${naam} wordt afgekeurd`);
}

/* ---------- Negatieve plan-tegen-manifest proeven (ontbrekend, dubbel, extra, gewijzigd, verkeerd geordend, fasegrens) ---------- */
const planUitLijst = lijst => T.plan({ test: lijst.join(" && ") });
{
  /* 1. Ontbrekende testopdracht */
  const mist = manifest.commandos.filter((_, i) => i !== 44);
  const fMist = T.verifieerPlanTegenManifest(planUitLijst(mist), manifest);
  ok(fMist.some(x => x.includes("ontbrekende testopdracht") && x.includes(manifest.commandos[44])), "ontbrekende testopdracht wordt gedetecteerd");

  /* 2. Extra testopdracht */
  const extra = [...manifest.commandos, "node scripts/extra-onbekend.test.js"];
  const fExtra = T.verifieerPlanTegenManifest(planUitLijst(extra), manifest);
  ok(fExtra.some(x => x.includes("extra/gewijzigde testopdracht") && x.includes("extra-onbekend.test.js")), "extra testopdracht wordt gedetecteerd");

  /* 3. Dubbele testopdracht (zowel bij groeiend totaal als bij gelijkblijvend totaal 302) */
  const dubbelGroei = [...manifest.commandos, manifest.commandos[0]];
  const fDubbelGroei = T.verifieerPlanTegenManifest(planUitLijst(dubbelGroei), manifest);
  ok(fDubbelGroei.some(x => x.includes("dubbele testopdracht")), "dubbele testopdracht (303) wordt gedetecteerd");

  const dubbelGelijk = [...manifest.commandos];
  dubbelGelijk[5] = dubbelGelijk[4];
  const fDubbelGelijk = T.verifieerPlanTegenManifest(planUitLijst(dubbelGelijk), manifest);
  ok(fDubbelGelijk.some(x => x.includes("dubbele testopdracht")) && fDubbelGelijk.some(x => x.includes("ontbrekende testopdracht")), "dubbele testopdracht bij gelijk totaal (302) wordt gedetecteerd");

  /* 4. Gewijzigde / vervangen testopdracht bij gelijk totaal (302) */
  const gewijzigd = [...manifest.commandos];
  gewijzigd[10] = "node scripts/vervangen-door-andere.test.js";
  const fGewijzigd = T.verifieerPlanTegenManifest(planUitLijst(gewijzigd), manifest);
  ok(fGewijzigd.some(x => x.includes("gewijzigde testopdracht op #10")) && fGewijzigd.some(x => x.includes("ontbrekende testopdracht")), "gewijzigde testopdracht bij gelijk totaal (302) wordt gedetecteerd");

  /* 5. Verkeerd geordende testopdrachten (gelijke set en gelijk totaal 302): zowel in bouwfase als in shardfase */
  const wisselBouw = [...manifest.commandos];
  [wisselBouw[2], wisselBouw[3]] = [wisselBouw[3], wisselBouw[2]];
  const fWisselBouw = T.verifieerPlanTegenManifest(planUitLijst(wisselBouw), manifest);
  ok(fWisselBouw.some(x => x.includes("verkeerde volgorde op #2")), "verkeerde volgorde in bouwfase wordt gedetecteerd");

  const wisselShard = [...manifest.commandos];
  [wisselShard[230], wisselShard[231]] = [wisselShard[231], wisselShard[230]];
  const fWisselShard = T.verifieerPlanTegenManifest(planUitLijst(wisselShard), manifest);
  ok(fWisselShard.some(x => x.includes("verkeerde volgorde op #230")), "verkeerde volgorde in shardfase wordt gedetecteerd");

  /* 6. Nieuwe mutator in staart verschuift fasegrens */
  const nieuweMutator = [...manifest.commandos];
  nieuweMutator[290] = "node scripts/apply-nieuwe-mutatie.js";
  const fMut = T.verifieerPlanTegenManifest(planUitLijst(nieuweMutator), manifest);
  ok(fMut.some(x => x.includes("fasegrens wijkt af van manifest")), "verschuivende fasegrens door nieuwe mutator wordt gedetecteerd");

  /* 7. Synthetische reproductie van oude 285- en 300-manifesten op actuele 302-keten */
  const oud300 = kloonManifest(m => {
    const zonder = m.commandos.filter(c => c !== "node scripts/p29-maantekstuur.test.js" && c !== "node scripts/p32-a-diagnostiek.test.mjs");
    m.commandos = zonder;
    m.verwachtTotaal = 300;
    m.laatsteMutatorIndex = 224;
    m.verwachtBouwAantal = 225;
    m.verwachtShardbaarAantal = 75;
    m.commandosSha256 = T.hashCommandos(zonder);
  });
  gelijk(T.valideerTestplanManifest(oud300), [], "synthetisch C065-300-manifest is zelf intern geldig");
  const fOud300 = T.verifieerPlanTegenManifest(p, oud300);
  ok(fOud300.some(x => x.includes("verwacht 300 commando's") && x.includes("gevonden 302")), "oud 300-manifest faalt deterministisch op actuele 302-keten");
}

/* ---------- Verdeling: deterministisch, gebalanceerd, elk commando één keer ---------- */
const duren = T.leesDuren();
const v1 = T.verdeel(p.shardbaar, p.alle, T.AANTAL_SHARDS, duren), v2 = T.verdeel(p.shardbaar, p.alle, T.AANTAL_SHARDS, duren);
gelijk(v1, v2, "de verdeling is deterministisch");
const gewichten = v1.map(s => s.gewicht), zwaarste = Math.max(...Object.values(duren));
ok(Math.max(...gewichten) - Math.min(...gewichten) <= zwaarste, `shards zijn gebalanceerd (verschil ${Math.max(...gewichten) - Math.min(...gewichten)} s <= zwaarste test ${zwaarste} s)`);
const onbekend = T.verdeel(p.shardbaar, p.alle, T.AANTAL_SHARDS, {});
ok(onbekend.every(s => s.indexen.length > 0) && onbekend.flatMap(s => s.indexen).length === VERWACHT_SHARDBAAR, "zonder duren worden alle 75 commando's toch verdeeld");

/* ---------- Fail-closed beoordeling van uitvoerrapporten ---------- */
const rapport = (familie, rol, shard, indexen, wijzig = {}) => ({
  familie,
  rol,
  shard,
  van: rol === "bouw" ? 1 : T.AANTAL_SHARDS,
  manifestVersie: manifest.manifestVersie,
  commandosSha256: manifest.commandosSha256,
  klaar: true,
  seconden: 1,
  node: "v22",
  platform: "linux-x64",
  cpus: 4,
  begin: "x",
  eind: "y",
  commandos: indexen.map(i => ({ index: i, commando: p.alle[i], status: 0, seconden: 1 })),
  ...wijzig
});
const volledig = familie => [rapport(familie, "bouw", undefined, p.bouw), ...p.shards.map((s, k) => rapport(familie, "shard", k + 1, s.indexen))];
gelijk(T.beoordeelFamilie("test", volledig("test"), p, manifest), [], "een volledige, geslaagde familie heeft geen problemen");

const mutaties = {
  "ontbrekende shard": r => r.filter(x => x.shard !== 3),
  "ontbrekend bouwrapport": r => r.filter(x => x.rol !== "bouw"),
  "dubbele shard": r => [...r, r[2]],
  "dubbel bouwrapport": r => [...r, r[0]],
  "mislukt commando": r => r.map((x, i) => (i === 2 ? { ...x, commandos: x.commandos.map((c, k) => (k === 0 ? { ...c, status: 1 } : c)) } : x)),
  "commando met ontbrekende status": r => r.map((x, i) => (i === 2 ? { ...x, commandos: x.commandos.map((c, k) => (k === 0 ? { ...c, status: undefined } : c)) } : x)),
  "onafgeronde shard": r => r.map((x, i) => (i === 1 ? { ...x, klaar: false } : x)),
  "onafgeronde bouwfase": r => r.map((x, i) => (i === 0 ? { ...x, klaar: false } : x)),
  "shard mist een commando": r => r.map((x, i) => (i === 4 ? { ...x, commandos: x.commandos.slice(1) } : x)),
  "commando in twee shards": r => r.map((x, i) => (i === 1 ? { ...x, commandos: [...x.commandos, r[2].commandos[0]] } : x)),
  "dubbel commando binnen dezelfde shard": r => r.map((x, i) => (i === 1 ? { ...x, commandos: [...x.commandos, x.commandos[0]] } : x)),
  "shard in verkeerde volgorde": r => r.map((x, i) => (i === 1 ? { ...x, commandos: [...x.commandos].reverse() } : x)),
  "bouwfase in andere volgorde": r => r.map((x, i) => (i === 0 ? { ...x, commandos: [...x.commandos].reverse() } : x)),
  "bouwfase mist het laatste commando": r => r.map((x, i) => (i === 0 ? { ...x, commandos: x.commandos.slice(0, -1) } : x)),
  "afwijkend commando": r => r.map((x, i) => (i === 3 ? { ...x, commandos: x.commandos.map((c, k) => (k === 0 ? { ...c, commando: "node iets-anders.js" } : c)) } : x)),
  "extra out-of-range commando-index": r => r.map((x, i) => (i === 3 ? { ...x, commandos: [...x.commandos, { index: 999, commando: "node extra.js", status: 0, seconden: 1 }] } : x)),
  "corrupt commandorecord (null)": r => r.map((x, i) => (i === 2 ? { ...x, commandos: [null, ...x.commandos.slice(1)] } : x)),
  "afwijkende manifestVersie in rapport": r => r.map((x, i) => (i === 1 ? { ...x, manifestVersie: "oud-v0" } : x)),
  "afwijkende commandosSha256 in rapport": r => r.map((x, i) => (i === 1 ? { ...x, commandosSha256: "f".repeat(64) } : x)),
  "extra shard voorbij het aantal shards": r => [...r, rapport("test", "shard", T.AANTAL_SHARDS + 1, [])],
  "rapport van andere familie": r => [...r, rapport("checkpoint", "shard", 1, p.shards[0].indexen)],
  "onleesbaar rapport": r => [...r, null],
  "rapport zonder commandolijst": r => r.map((x, i) => (i === 2 ? { ...x, commandos: undefined } : x)),
  "shard voor een ander aantal shards": r => r.map((x, i) => (i === 2 ? { ...x, van: 4 } : x)),
  "alles leeg": () => []
};
for (const [naam, f] of Object.entries(mutaties)) {
  ok(T.beoordeelFamilie("test", f(volledig("test")), p, manifest).length > 0, `fail-closed: ${naam} wordt afgekeurd`);
}

/* ---------- Ketens (P32-C D1): vaste jobnamen per familie, verwachte needs per keten ---------- */
gelijk(Object.keys(T.KETENS), ["test", "checkpoint"], "twee ketens: test en checkpoint");
gelijk(T.KETENS.test.families, ["test"], "keten test bevat alleen de familie test");
gelijk(T.KETENS.checkpoint.families, ["checkpoint"], "keten checkpoint bevat alleen de familie checkpoint");
gelijk([...T.KETENS.test.verwachteJobs], ["test-plan", "test-bouw", "test-shards"], "keten test: needs van de aggregatie `test`");
gelijk([...T.KETENS.checkpoint.verwachteJobs], ["checkpoint-plan", "checkpoint-bouw", "checkpoint-shards", "checkpoint-extra", "checkpoint-browsers"], "keten checkpoint: needs van de aggregatie `checkpoint` (gesharde familie, extra en checkpoint-browsers)");
gelijk([...T.KETENS.checkpoint.aanvullendeJobs], ["checkpoint-browsers"], "keten checkpoint: checkpoint-browsers is de aanvullende verplichte job (A-02)");
gelijk([...T.KETENS.test.aanvullendeJobs], [], "keten test: geen aanvullende jobs");
gelijk(T.KETENS.test.aggregatieJob, "test", "keten test: de aggregatiejob heet test (vereiste check)");
ok(T.VERWACHTE_CHECKPOINT_JOBS === T.KETENS.checkpoint.verwachteJobs, "VERWACHTE_CHECKPOINT_JOBS is de needs-lijst van keten checkpoint");
ok(T.KETENS.test.families.concat(T.KETENS.checkpoint.families).sort().join() === [...T.FAMILIES].sort().join(), "samen dekken de ketens elke familie precies één keer");
assert.throws(() => T.familieJobs("onbekend"), /onbekende familie/); n++;

/* ---------- npm-lifecyclehooks (P32-C D2): pre/post van uitgevoerde scripts vallen buiten de gesharde dekking en zijn rood ---------- */
{
  const echt = T.leesScripts();
  gelijk(T.lifecycleHooks(echt), [], "D2: de huidige package.json heeft geen lifecyclehook voor een uitgevoerd script");
  gelijk(T.plan().hooks, [], "D2: het plan meldt geen hooks");
  gelijk([...T.uitgevoerdeScriptNamen(echt)].sort(), ["artifact:base", "test", "test:browser-smoke", "test:built", "test:prebuild"], "D2: uitgevoerde scripts = test en de genest aangeroepen npm-scripts");
  ok(Object.prototype.hasOwnProperty.call(echt, "postbuild") && !T.uitgevoerdeScriptNamen(echt).has("build"), "D2: postbuild bestaat, maar hoort bij `build` (checkpoint-browsers) en niet bij de testketen");
  ok(T.verifieerPlanTegenManifest(T.plan(), manifest).length === 0, "D2: huidig plan klopt nog met het manifest (hookcontrole groen)");
  const metHook = h => ({ ...echt, [h]: "node scripts/ci/hook-proef.js" });
  for (const h of ["pretest", "posttest", "pretest:built", "posttest:built", "pretest:prebuild", "posttest:prebuild", "preartifact:base", "postartifact:base", "pretest:browser-smoke", "posttest:browser-smoke"]) {
    const sc = metHook(h);
    gelijk(T.lifecycleHooks(sc).map(x => x.hook), [h], `D2: hook ${h} wordt gevonden`);
    const pl = T.plan(sc);
    const probs = T.verifieerPlanTegenManifest(pl, manifest);
    ok(probs.some(x => x.includes(`npm-lifecyclehook ${h}`)), `D2: hook ${h} maakt het plan rood`);
    for (const fam of T.FAMILIES) ok(T.beoordeelFamilie(fam, volledig(fam), pl, manifest).some(x => x.includes(`npm-lifecyclehook ${h}`)), `D2: hook ${h} maakt familie ${fam} rood, ook met volledige rapporten`);
    const vd = require("./verifieer-dekking.js").plan(sc);
    ok(vd.problemen.some(x => x.includes(`npm-lifecyclehook ${h}`)), `D2: verifieer-dekking plan keurt hook ${h} af`);
  }
  /* Hooks van scripts die niet in de testketen zitten, zijn geen onderdeel van de gesharde dekking. */
  for (const h of ["prebuild", "postbuild", "prebuild:cloudflare", "postartifact:onbekend", "pretest:onbekend"]) {
    gelijk(T.lifecycleHooks(metHook(h)).map(x => x.hook), [], `D2: hook ${h} hoort niet bij een uitgevoerd script`);
  }
  /* Een hook van een script dat alleen via een andere hook of een diepere npm run wordt aangeroepen, wordt via de expansie gevonden. */
  gelijk(T.lifecycleHooks({ ...echt, "test:built": "node live-polish-v2.test.js && npm run extra", extra: "node x.js", preextra: "node y.js" }).map(x => x.hook), ["preextra"], "D2: hook van een dieper genest script wordt gevonden");
  assert.throws(() => T.lifecycleHooks({ test: "npm run bestaatniet" }), /bestaat niet/); n++;
  /* Zonder hookcontrole in het plan is het plan zelf rood (fail-closed). */
  const { hooks: _weg, ...zonderHooks } = T.plan();
  ok(T.verifieerPlanTegenManifest(zonderHooks, manifest).some(x => x.includes("hooks ontbreekt")), "D2: een plan zonder hookcontrole is rood");
  /* Beide ketens vertrouwen op dezelfde plancontrole: run-fase (bouw en shards) en verifieer-dekking roepen hem aan. */
  for (const f of ["run-fase.js", "verifieer-dekking.js", "herkomst.js"]) ok(/verifieerPlanTegenManifest/.test(fs.readFileSync(path.join(__dirname, f), "utf8")), `D2: ${f} gebruikt verifieerPlanTegenManifest (hookcontrole voor beide families)`);
}

/* ---------- Jobresultaten van GitHub: alleen volledig + exacte set + alle success telt ---------- */
const alleCheckpointJobs = Object.fromEntries(T.VERWACHTE_CHECKPOINT_JOBS.map(j => [j, "success"]));
gelijk(T.beoordeelJobs(alleCheckpointJobs, T.VERWACHTE_CHECKPOINT_JOBS), [], "alle 5 verwachte checkpoint-jobs success is groen");
const alleTestJobs = Object.fromEntries(T.KETENS.test.verwachteJobs.map(j => [j, "success"]));
gelijk(T.beoordeelJobs(alleTestJobs, T.KETENS.test.verwachteJobs), [], "alle 3 verwachte jobs van keten test success is groen");
ok(T.beoordeelJobs({ ...alleTestJobs, "checkpoint-extra": "success" }, T.KETENS.test.verwachteJobs).some(x => x.includes("onverwachte job")), "keten test: job van een andere keten is rood");
ok(T.beoordeelJobs(alleCheckpointJobs, T.KETENS.test.verwachteJobs).length > 0, "keten test: needs van keten checkpoint zijn rood");
for (const slecht of ["failure", "cancelled", "skipped", "", null, undefined]) {
  ok(T.beoordeelJobs({ ...alleCheckpointJobs, "checkpoint-shards": slecht }, T.VERWACHTE_CHECKPOINT_JOBS).length > 0, `job met resultaat ${JSON.stringify(slecht)} is rood`);
  ok(T.beoordeelJobs({ ...alleTestJobs, "test-shards": slecht }, T.KETENS.test.verwachteJobs).length > 0, `keten test: test-shards met resultaat ${JSON.stringify(slecht)} is rood`);
}
{
  const zonderExtra = { ...alleCheckpointJobs };
  delete zonderExtra["checkpoint-extra"];
  ok(T.beoordeelJobs(zonderExtra, T.VERWACHTE_CHECKPOINT_JOBS).some(x => x.includes("verwachte job ontbreekt")), "ontbrekende verwachte job is rood");
  ok(T.beoordeelJobs({ ...alleCheckpointJobs, "checkpoint-onbekend": "success" }, T.VERWACHTE_CHECKPOINT_JOBS).some(x => x.includes("onverwachte job")), "onverwachte jobnaam is rood");
  ok(T.beoordeelJobs({}, T.VERWACHTE_CHECKPOINT_JOBS).length > 0, "lege jobresultaten zijn rood");
  ok(T.beoordeelJobs([], T.VERWACHTE_CHECKPOINT_JOBS).length > 0, "array als jobresultaten is rood");
  ok(T.beoordeelJobs(null, T.VERWACHTE_CHECKPOINT_JOBS).length > 0, "null als jobresultaten is rood");
  /* D2: checkpoint-browsers telt mee: ontbrekend of niet success is rood, ook als alle andere jobs slagen. */
  const zonderBrowsers = { ...alleCheckpointJobs };
  delete zonderBrowsers["checkpoint-browsers"];
  ok(T.beoordeelJobs(zonderBrowsers, T.VERWACHTE_CHECKPOINT_JOBS).some(x => x.includes("verwachte job ontbreekt") && x.includes("checkpoint-browsers")), "D2: ontbrekende job checkpoint-browsers is rood");
  for (const slecht of ["failure", "cancelled", "skipped", "", null, undefined]) {
    ok(T.beoordeelJobs({ ...alleCheckpointJobs, "checkpoint-browsers": slecht }, T.VERWACHTE_CHECKPOINT_JOBS).some(x => x.includes("checkpoint-browsers")), `D2: checkpoint-browsers met resultaat ${JSON.stringify(slecht)} is rood`);
  }
  ok(T.beoordeelJobs({ ...alleTestJobs, "checkpoint-browsers": "success" }, T.KETENS.test.verwachteJobs).some(x => x.includes("onverwachte job")), "D2: checkpoint-browsers hoort niet bij keten test");
  ok(T.beoordeelJobs({ ...alleCheckpointJobs, "checkpoint-npm-test": "success" }, T.VERWACHTE_CHECKPOINT_JOBS).some(x => x.includes("onverwachte job")), "D2: de vervangen seriële job checkpoint-npm-test is als need rood");
}

/* ---------- Verplichte checkpointfamilie (P32-C D2): checkpoint-eindronde.yml ---------- */
{
  const WF = path.join(T.ROOT, ".github", "workflows");
  const wf = fs.readFileSync(path.join(WF, "checkpoint-eindronde.yml"), "utf8");
  const kop = wf.slice(0, wf.indexOf("\njobs:\n"));
  ok(!fs.existsSync(path.join(WF, "test-shadow.yml")), "D2: de Shadow-workflow is vervangen (geen dubbele uitvoering van de checkpointfamilie)");
  ok(/^name: WeatherNow eindronde checkpoint$/m.test(kop), "D2: workflownaam ongewijzigd");
  ok(kop.includes("\non:\n  pull_request:\n    branches: [main]\n\npermissions:\n  contents: read\n") && !/^\s+paths(-ignore)?:/m.test(kop) && !/workflow_dispatch/.test(kop), "D2: trigger pull_request naar main zonder paths-filter, contents: read");
  /* K3: concurrencygroep per PR, annuleren uitsluitend bij pull_request; groep verschilt van die van de testfamilie. */
  const conc = /\nconcurrency:\n  group: ([^\n]*)\n  cancel-in-progress: ([^\n]*)\n(?! )/.exec(wf);
  ok(conc && (wf.match(/^concurrency:/gm) || []).length === 1 && !/^    concurrency:/m.test(wf), "K3: precies één concurrencyblok, op workflowniveau");
  ok(conc && conc[1] === "testketen-checkpoint-${{ github.event.pull_request.number || github.ref }}", "D2/K3: eigen groep per PR, anders dan die van de testfamilie");
  ok(conc && conc[2] === "${{ github.event_name == 'pull_request' }}", "D2/K3: cancel-in-progress alleen bij pull_request");
  const testWf = fs.readFileSync(path.join(WF, "ci-interpretatie-v2.yml"), "utf8");
  ok(/group: testketen-test-/.test(testWf) && !/group: testketen-test-/.test(wf), "D2: concurrencygroepen van test en checkpoint verschillen");
  const jobs = Object.fromEntries(wf.split(/\n(?=  [a-z0-9-]+:\n)/).slice(1).map(j => [j.trim().split(":")[0], j]));
  gelijk(Object.keys(jobs), ["checkpoint-plan", "checkpoint-bouw", "checkpoint-shards", "checkpoint-extra", "checkpoint-browsers", "checkpoint"], "D2: precies de jobs checkpoint-plan, -bouw, -shards, -extra, checkpoint-browsers en checkpoint");
  ok(!/checkpoint-npm-test:/.test(wf) && !/needs\.checkpoint-npm-test/.test(wf), "D2: de seriële job checkpoint-npm-test is vervangen");
  const ag = jobs.checkpoint;
  ok(/^  checkpoint:\n    name: checkpoint\n    if: always\(\)\n    needs:\n      - checkpoint-plan\n      - checkpoint-bouw\n      - checkpoint-shards\n      - checkpoint-extra\n      - checkpoint-browsers\n    runs-on:/.test(ag), "D2: `checkpoint` draait altijd en heeft precies de needs van keten checkpoint, incl. checkpoint-browsers");
  ok(ag.includes("node scripts/ci/verifieer-dekking.js herkomst ci-herkomst --keten checkpoint --jobs"), "D2: `checkpoint` beoordeelt keten checkpoint");
  ok(!/npm (test|run)\b/.test(ag) && !/continue-on-error/.test(wf), "D2: `checkpoint` draait zelf geen tests en nergens continue-on-error");
  ok(!/run: npm test\b/.test(wf), "D2: geen seriële `npm test` meer in de verplichte checkpointworkflow");
  /* Een gesharde familie heeft hooguit 2 gelijktijdige shards (C122); alleen de checkpoint-shards hebben een matrix. */
  ok((wf.match(/^\s*max-parallel: 2$/gm) || []).length === 1 && (wf.match(/^\s*max-parallel:/gm) || []).length === 1, "D2: precies één max-parallel-instelling, met waarde 2");
  /* A-02: checkpoint-browsers blijft de bestaande, afzonderlijke job: zelfde bouw en dezelfde browsercontroles, zonder needs. */
  const br = jobs["checkpoint-browsers"];
  ok(!/^    needs:/m.test(br) && br.includes("run: npm run build") && br.includes("run: node browser-q4-checkpoint.test.js") && br.includes("timeout-minutes: 45"), "D2/A-02: checkpoint-browsers is behouden (npm run build, browsercontroles, 45 minuten, geen needs)");
  ok((br.match(/^      - name: /gm) || []).length >= 30, "D2/A-02: checkpoint-browsers behoudt al zijn stappen");
  /* De drie aanvullende checkpointtests zitten in checkpoint-extra, de bewakers in iedere job. */
  for (const c of ["browser-mobile-cls-budget.test.js", "scripts/waarschuwing-status-browser.test.js", "browser-staff-audit-20260826.test.js"]) ok(jobs["checkpoint-extra"].includes(c), `D2: aanvullende checkpointtest ${c} in checkpoint-extra`);
  for (const [naam, j] of Object.entries(jobs)) {
    if (naam === "checkpoint") continue;
    ok(j.includes("geen-live-openmeteo-canarie.cjs") && j.includes("geen-live-openmeteo-controle.js") && j.includes("--require=./scripts/ci/geen-live-openmeteo.cjs"), `D2: bewaker, canarie en controle in ${naam}`);
  }
  /* Exact één job in de hele repository met de checknaam `checkpoint` (en geen dubbele jobnamen van de checkpointfamilie). */
  const namen = [], ids = [];
  for (const bestand of fs.readdirSync(WF).filter(x => /\.ya?ml$/.test(x))) {
    const tekst = fs.readFileSync(path.join(WF, bestand), "utf8");
    for (const job of tekst.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/).slice(1)) {
      const id = job.trim().split(":")[0];
      const nm = (/^    name: (.+)$/m.exec(job) || [])[1];
      ids.push(id);
      namen.push(nm !== undefined ? nm.trim().replace(/^["']|["']$/g, "") : id);
    }
  }
  gelijk(namen.filter(x => x === "checkpoint").length, 1, "D2: exact één job met de checknaam `checkpoint` in alle workflows");
  gelijk(namen.filter(x => x === "test").length, 1, "D2: nog steeds exact één job met de checknaam `test`");
  gelijk(namen.filter(x => x === "quality").length, 1, "D2: nog steeds exact één job met de checknaam `quality`");
  for (const x of T.KETENS.checkpoint.verwachteJobs) gelijk(ids.filter(y => y === x).length, 1, `D2: job-id ${x} komt in alle workflows precies één keer voor`);
  gelijk(namen.filter(x => x === "checkpoint-shard").length, 1, "D2: de naam checkpoint-shard komt precies één keer voor (matrix: checkpoint-shard (1..6))");
  ok(!namen.some(x => /^shadow-/.test(x)) && !namen.includes("checkpoint-npm-test"), "D2: geen shadow-jobs en geen checkpoint-npm-test meer");
}

/* ---------- Verplichte testfamilie (P32-C D1): ci-interpretatie-v2.yml ---------- */
{
  const WF = path.join(T.ROOT, ".github", "workflows");
  const wf = fs.readFileSync(path.join(WF, "ci-interpretatie-v2.yml"), "utf8");
  const kop = wf.slice(0, wf.indexOf("\njobs:\n"));
  ok(/^name: Test WeatherNow$/m.test(kop), "D1: workflownaam ongewijzigd (Test WeatherNow)");
  ok(kop.includes("\non:\n  pull_request:\n    branches:\n      - main\n\npermissions:") && !/^\s+paths(-ignore)?:/m.test(kop), "D1: trigger ongewijzigd, pull_request naar main zonder paths-filter");
  const conc = /\nconcurrency:\n  group: ([^\n]*)\n  cancel-in-progress: ([^\n]*)\n(?! )/.exec(wf);
  ok(conc && conc[1] === "testketen-test-${{ github.event.pull_request.number || github.ref }}", "D1/K3: eigen groep per PR, anders dan de checkpoint-groep");
  ok(conc && conc[2] === "${{ github.event_name == 'pull_request' }}", "D1/K3: cancel-in-progress alleen bij pull_request");
  const jobs = Object.fromEntries(wf.split(/\n(?=  [a-z0-9-]+:\n)/).slice(1).map(j => [j.trim().split(":")[0], j]));
  gelijk(Object.keys(jobs), ["test-plan", "test-bouw", "test-shards", "test"], "D1: precies de jobs test-plan, test-bouw, test-shards en test");
  const ag = jobs.test;
  ok(/^  test:\n    name: test\n    if: always\(\)\n    needs:\n      - test-plan\n      - test-bouw\n      - test-shards\n    runs-on:/.test(ag), "D1: `test` draait altijd en heeft precies de needs van keten test");
  ok(ag.includes("node scripts/ci/verifieer-dekking.js herkomst ci-herkomst --keten test --jobs"), "D1: `test` beoordeelt keten test");
  ok(!/npm (test|run)\b/.test(ag) && !/continue-on-error/.test(wf), "D1: `test` draait zelf geen tests en nergens continue-on-error");
  ok(!/^\s*- run: npm test\s*$/m.test(wf) && !/run: npm test\b/.test(wf), "D1: geen seriële `npm test` meer in de verplichte workflow");
  ok(/node scripts\/ci\/geen-live-openmeteo-e2e\.js/.test(jobs["test-bouw"]), "D1: de e2e-isolatieproef van de oude job `test` zit in test-bouw");
  /* Exact één job in de hele repository met de naam (of id zonder naam) `test`; de vereiste check heeft daardoor één bron. */
  let aantalTest = 0;
  for (const naam of fs.readdirSync(WF).filter(x => /\.ya?ml$/.test(x))) {
    const tekst = fs.readFileSync(path.join(WF, naam), "utf8");
    const delen = tekst.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/).slice(1);
    for (const job of delen) {
      const id = job.trim().split(":")[0];
      const nm = (/^    name: (.+)$/m.exec(job) || [])[1];
      if ((nm !== undefined ? nm.trim().replace(/^["']|["']$/g, "") : id) === "test") aantalTest++;
    }
  }
  gelijk(aantalTest, 1, "D1: exact één job met de checknaam `test` in alle workflows");
}

/* ---------- Artifact ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-ci-artifact-"));
try {
  fs.mkdirSync(path.join(tmp, "public", "sub"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "public", "index.html"), "<html>ok</html>");
  fs.writeFileSync(path.join(tmp, "public", "sub", "a.js"), "var a=1;");
  fs.writeFileSync(path.join(tmp, ".weather-runtime-source.tmp"), "bron");
  const m = T.maakManifest(tmp);
  gelijk(m.aantal, 3, "manifest telt drie bestanden");
  gelijk(T.verifieerManifest(m, tmp), [], "ongewijzigd artifact klopt met het manifest");
  fs.writeFileSync(path.join(tmp, "public", "sub", "a.js"), "var a=2;");
  ok(T.verifieerManifest(m, tmp).some(x => x.startsWith("afwijkend: public/sub/a.js")), "gewijzigd bestand wordt gezien");
  fs.writeFileSync(path.join(tmp, "public", "sub", "a.js"), "var a=1;");
  fs.writeFileSync(path.join(tmp, "public", "extra.txt"), "x");
  ok(T.verifieerManifest(m, tmp).some(x => x === "extra: public/extra.txt"), "extra bestand wordt gezien");
  fs.unlinkSync(path.join(tmp, "public", "extra.txt"));
  fs.unlinkSync(path.join(tmp, ".weather-runtime-source.tmp"));
  ok(T.verifieerManifest(m, tmp).some(x => x === "ontbreekt: .weather-runtime-source.tmp"), "ontbrekend bestand wordt gezien");
  ok(T.verifieerManifest(null, tmp).length > 0 && T.verifieerManifest({ versie: 1, aantal: 0, bestanden: {} }, tmp).length > 0, "ontbrekend of leeg manifest is rood");
  fs.writeFileSync(path.join(tmp, ".weather-runtime-source.tmp"), "bron");
  gelijk(T.scanGevoelig(tmp), [], "schoon artifact heeft geen gevoelige treffers");
  /* geplante geheimen */
  const gevaar = {
    "public/a1.js": "const k='-----BEGIN RSA PRIVATE KEY-----';",
    "public/a2.js": "var s='AKIAABCDEFGHIJKLMNOP';",
    "public/a3.js": "x='ghp_" + "a".repeat(36) + "';",
    "public/a4.json": '{"client_secret":"' + "q".repeat(24) + '"}',
    "public/a5.html": "<a href='https://gebruiker:wachtwoord123@host.example/pad'>",
    "public/.env": "A=1"
  };
  for (const [f, inh] of Object.entries(gevaar)) fs.writeFileSync(path.join(tmp, f), inh);
  const tr = T.scanGevoelig(tmp);
  for (const f of Object.keys(gevaar)) ok(tr.some(x => x.bestand === f), `gevoelige inhoud/naam in ${f} wordt gevonden`);
  for (const f of Object.keys(gevaar)) fs.unlinkSync(path.join(tmp, f));
  fs.symlinkSync("/etc/hostname", path.join(tmp, "public", "link.txt"));
  assert.throws(() => T.maakManifest(tmp), /symlink/, "symlink in het artifact wordt geweigerd"); n++;
  fs.unlinkSync(path.join(tmp, "public", "link.txt"));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

/* ---------- Command-line: dekkingsbewijs, negatieve manifests en aggregatie ---------- */
const cli = (...args) => spawnSync("node", [path.join(__dirname, "verifieer-dekking.js"), ...args], { encoding: "utf8" });
gelijk(cli("plan").status, 0, "verifieer-dekking plan slaagt op de echte keten en het manifest");
const map = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-ci-res-"));
try {
  /* Negatieve CLI-proef met gemanipuleerd en onleesbaar manifest */
  const foutManifestPad = path.join(map, "manifest-fout.json");
  fs.writeFileSync(foutManifestPad, JSON.stringify(kloonManifest(m => { m.commandosSha256 = "0".repeat(64); })));
  gelijk(cli("plan", "--manifest", foutManifestPad).status, 1, "CLI plan met vervalst manifest is rood");
  gelijk(cli("plan", "--manifest", path.join(map, "bestaat-niet.json")).status, 1, "CLI plan met ontbrekend manifest is rood");
  gelijk(cli("plan", "--onbekend").status, 2, "CLI plan met onbekende vlag geeft exit 2");
  fs.unlinkSync(foutManifestPad);

  /* Negatieve run-fase-proef met ongeldig manifest (faalt fail-closed vóór uitvoering) */
  const kapotManifest = path.join(map, "kapot-manifest.json");
  fs.writeFileSync(kapotManifest, "{kapot");
  const rfFail = spawnSync("node", [path.join(__dirname, "run-fase.js"), "shard", "1", String(T.AANTAL_SHARDS)], {
    encoding: "utf8",
    env: { ...process.env, CI_SHADOW_MANIFEST: kapotManifest }
  });
  gelijk(rfFail.status, 1, "run-fase shard weigert te starten bij onleesbaar manifest");
  fs.unlinkSync(kapotManifest);

  const schrijf = (naam, o) => fs.writeFileSync(path.join(map, naam), JSON.stringify(o));
  const zet = fams => { fs.rmSync(map, { recursive: true, force: true }); fs.mkdirSync(map); for (const fam of fams) volledig(fam).forEach((r, i) => schrijf(`${fam}-${i}.json`, r)); };
  /* Keten checkpoint */
  zet(["checkpoint"]);
  const alleSuccess = JSON.stringify(alleCheckpointJobs);
  gelijk(cli("resultaten", map, "--keten", "checkpoint", "--jobs", alleSuccess).status, 0, "keten checkpoint: volledige resultaten met alle 5 checkpoint-jobs success zijn groen");
  gelijk(cli("resultaten", map, "--keten", "checkpoint").status, 0, "zonder --jobs worden alleen de uitvoerresultaten beoordeeld");
  gelijk(cli("resultaten", map, "--jobs", alleSuccess).status, 2, "D1: resultaten zonder --keten geeft exit 2");
  gelijk(cli("resultaten", map, "--keten", "beide", "--jobs", alleSuccess).status, 2, "D1: onbekende keten geeft exit 2");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", JSON.stringify({ ...alleCheckpointJobs, "checkpoint-shards": "skipped" })).status === 1, "een overgeslagen job is rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", JSON.stringify({ ...alleCheckpointJobs, "checkpoint-bouw": "cancelled" })).status === 1, "een geannuleerde job is rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", JSON.stringify({ "checkpoint-plan": "success" })).status === 1, "een onvolledige jobset is rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", "geen-json").status === 1, "ongeldige jobresultaten zijn rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", "[]").status === 1, "array als jobresultaten is rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs").status === 1, "ontbrekende jobresultaten zijn rood");
  ok(cli("resultaten", map, "--keten", "test", "--jobs", JSON.stringify(alleTestJobs)).status === 1, "D1: checkpointresultaten onder keten test zijn rood (familie test ontbreekt, vreemde familie)");
  fs.unlinkSync(path.join(map, "checkpoint-3.json"));
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", alleSuccess).status === 1, "een ontbrekend shardresultaat is rood, ook als alle jobs success meldden");
  fs.writeFileSync(path.join(map, "checkpoint-3.json"), "{kapot");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", alleSuccess).status === 1, "een onleesbaar resultaatbestand is rood");
  /* Keten test (verplichte testfamilie) */
  zet(["test"]);
  const testSuccess = JSON.stringify(alleTestJobs);
  gelijk(cli("resultaten", map, "--keten", "test", "--jobs", testSuccess).status, 0, "D1 keten test: volledige resultaten met test-plan, test-bouw en test-shards success zijn groen");
  ok(cli("resultaten", map, "--keten", "test", "--jobs", JSON.stringify({ ...alleTestJobs, "test-shards": "failure" })).status === 1, "D1 keten test: een gefaalde shardjob is rood");
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", alleSuccess).status === 1, "D1: testresultaten onder keten checkpoint zijn rood");
  fs.unlinkSync(path.join(map, "test-4.json"));
  ok(cli("resultaten", map, "--keten", "test", "--jobs", testSuccess).status === 1, "D1 keten test: een ontbrekend shardresultaat is rood");
  zet(["test", "checkpoint"]);
  ok(cli("resultaten", map, "--keten", "test", "--jobs", testSuccess).status === 1, "D1 keten test: een extra rapport van de checkpointfamilie is rood");
  fs.rmSync(map, { recursive: true, force: true });
  fs.mkdirSync(map);
  ok(cli("resultaten", map, "--keten", "checkpoint", "--jobs", alleSuccess).status === 1, "een lege resultatenmap is rood");
  ok(cli("resultaten", map, "--keten", "test", "--jobs", testSuccess).status === 1, "D1: een lege resultatenmap is rood (keten test)");
  ok(cli("resultaten", path.join(map, "bestaat-niet"), "--keten", "checkpoint", "--jobs", alleSuccess).status === 1, "een niet-bestaande resultatenmap is rood");
} finally { fs.rmSync(map, { recursive: true, force: true }); }

/* ---------- run-fase schoon: schrijfacties buiten de verwachte plekken ---------- */
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "wiw-ci-schoon-"));
  try {
    const g = (...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" });
    g("init", "-q"); fs.writeFileSync(path.join(repo, ".gitignore"), "public/\nci-resultaat/\n"); fs.writeFileSync(path.join(repo, "a.txt"), "1");
    g("add", "-A"); g("commit", "-q", "-m", "x");
    const schoon = () => spawnSync("git", ["-c", "safe.directory=*", "status", "--porcelain", "--untracked-files=all"], { cwd: repo, encoding: "utf8" }).stdout.trim();
    fs.mkdirSync(path.join(repo, "public")); fs.writeFileSync(path.join(repo, "public", "x.html"), "g");
    gelijk(schoon(), "", "genegeerde bestanden (public/) tellen niet als schrijfactie");
    fs.writeFileSync(path.join(repo, "a.txt"), "2");
    ok(schoon() !== "", "een gewijzigd gevolgd bestand wordt gezien");
    fs.writeFileSync(path.join(repo, "a.txt"), "1"); fs.writeFileSync(path.join(repo, "nieuw.txt"), "n");
    ok(schoon() !== "", "een nieuw niet-genegeerd bestand wordt gezien");
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
}
const schoonCli = spawnSync("node", [path.join(__dirname, "run-fase.js"), "schoon"], { cwd: path.join(__dirname, "..", ".."), encoding: "utf8" });
ok([0, 1].includes(schoonCli.status), "run-fase schoon draait (0 = schoon, 1 = er staan wijzigingen in de werkmap)");

console.log(`Gesharde testketen: ${n} controles geslaagd (manifest ${manifest.manifestVersie} van ${VERWACHT_TOTAAL} commando's = ${VERWACHT_BOUW} bouw + ${VERWACHT_SHARDBAAR} shardbaar, identiteit, volgorde, verdeling, artifact, gevoelige gegevens, fail-closed aggregatie).`);

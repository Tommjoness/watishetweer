/* AC-2.3–2.5. Uitsluitend fake HTTP, tijd en GitHub-metadata. Geen live probes. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const {haal:smokeHaal,controleerWaarschuwingenContract:contract}=createRequire(import.meta.url)("./production-smoke.js");
import { classificeer, observeer, valideerResultaat, EPOCH, UUR, JOB_MS, REQUEST_MS, MARKER, PROTOCOL_FILES } from "./waarschuwing-responscontrole.mjs";
import { beoordeelHistorie, publiekeApi, contextControle, REPO, REPO_ID, WORKFLOW_ID, WORKFLOW_PATH, vak } from "./waarschuwing-historie.mjs";
import { afronden, begin } from "./waarschuwing-monitor.mjs";
import { onRequest } from "../functions/api/waarschuwingen.js";

let aantal = 0;
const ok = (label, fn) => { fn(); aantal++; console.log("PASS " + label); };
const asyncOk = async (label, fn) => { await fn(); aantal++; console.log("PASS " + label); };
const H = "compat; klasse=ok; compat=ok; land=query";
const D = "geen; klasse=upstream_timeout; compat=upstream_timeout; atom=upstream_netwerk; land=query";
const A = "atom; klasse=upstream_te_laat; compat=upstream_te_laat; atom=cache; land=query";
const body = { land: "NL", bron: "MeteoAlarm netherlands", dekking: true, lijst: [] };
const response = (header = H, overrides = {}, status = 200) => ({ response: new Response("", { status,
  headers: {"x-wiw-edge-cache":"BYPASS",server:"cloudflare", "cf-ray":"fixture", "strict-transport-security":"max-age=31536000", ...(header === null ? {} : { "x-wiw-waarschuwing-pad": header })} }), text: JSON.stringify({ ...body, ...overrides }) });

const sample = code => code === "H" ? response() : code === "D" ? response(D, { dekking: false, reden: "bron onbereikbaar" })
  : code === "I" ? response("intern; klasse=verwerkingsfout") : response(null);
for (const [naam, r, verwacht] of [
  ["gezonde lege officiële lijst", response(), "healthy"],
  ["verse cache", response("feedcache_vers; klasse=ok; feedcache=vers; land=query"), "healthy"],
  ["stale cache is responsgezond", response("feedcache_stale; klasse=ok; feedcache=stale; land=query"), "healthy"],
  ["Atomfallback", response(A), "upstream"],
  ["lege veilige terugval", sample("D"), "upstream"],
  ["verliezende hedge", response(H.replace("; land", "; atom=upstream_timeout; land")), "healthy"],
  ["lopende achtergrond", response(H.replace("; land", "; atom=lopend; land")), "healthy"],
  ["interne nevenbron", response("compat; klasse=verwerkingsfout; compat=ok; atom=verwerkingsfout; land=query"), "hard"],
  ["intern", sample("I"), "hard"], ["ontbrekend", response(null), "unknown"],
  ["leeg", response(""), "unknown"], ["expliciet onbekend", response("onbekend; klasse=onbekend"), "unknown"],
  ["onzin", response("onzin; klasse=ok"), "unknown"],
  ["dubbele HTTPwaarden", response(H + ", " + H), "unknown"],
  ["dubbele klasse", response(H + "; klasse=ok"), "unknown"],
  ["tegenstrijdige klasse", response(D.replace("upstream_timeout;", "ok;")), "unknown"],
  ["te lange header", response(H.replace(";", " ".repeat(201) + ";")), "unknown"],
  ["HTTP503", response(H, {}, 503), "hard"], ["slechte JSON", { ...response(), text: "{" }, "hard"],
  ["verkeerd land", response(H, { land: "BE" }), "hard"],
  ["verkeerde bron", response(H, { bron: "National Weather Service" }), "hard"],
  ["diagnose/body tegenspraak", response(H, { dekking: false }), "hard"],
  ["geen met lijst", response(D, { dekking: false, reden: "bron onbereikbaar", lijst: [{ plaatsSpecifiek: true }] }), "hard"],
  ["geldig vreemd pad", response("geen_bron; klasse=ok; land=query"), "hard"],
  ["nietplaatsgebonden", response(H, { lijst: [{}] }), "hard"]
]) ok(naam, () => assert.equal(classificeer(r, contract).uitkomst, verwacht));
ok("lengtegrens 200 exact behouden", () => assert.equal(classificeer(response(H.replace(";", " ".repeat(200-H.length) + ";")), contract).uitkomst, "healthy"));

/* P32-C -052: geldig neutraal scopeantwoord (dekking:false, reden "geen plaats-specifieke dekking", lege lijst,
   plaatsSpecifiek:false). De bodies van de eerste groep komen uit de echte API-scopefunctie met synthetische
   invoer; de rest is handmatig opgebouwd met telkens precies één afwijking. Geen live aanvragen. */
{
  const { alleenPlaatsgebonden } = createRequire(import.meta.url)("../lib/waarschuwing-scope.cjs");
  const KOP = { compat: H, vers: "feedcache_vers; klasse=ok; feedcache=vers; land=query", stale: "feedcache_stale; klasse=ok; feedcache=stale; land=query",
    atom: "atom; klasse=upstream_timeout; compat=upstream_timeout; atom=ok; land=query", atomCache: A, geen: D,
    geenBron: "geen_bron; klasse=ok; land=query", nws: "nws; klasse=ok; nws=ok; land=query",
    landOnbekend: "land_onbekend; klasse=ok; nominatim=geen_landcode; land=nominatim_geen_land",
    nominatim: "compat; klasse=ok; compat=ok; nominatim=ok; land=nominatim", intern: "intern; klasse=verwerkingsfout",
    nevenIntern: "compat; klasse=verwerkingsfout; compat=ok; atom=verwerkingsfout; land=query",
    strijdig: "compat; klasse=upstream_timeout; compat=upstream_timeout; land=query" };
  const N = { bron: "MeteoAlarm netherlands", land: "NL", dekking: false, reden: "geen plaats-specifieke dekking", lijst: [], plaatsSpecifiek: false };
  const zonder = k => { const o = { ...N }; delete o[k]; return o; };
  const met = o => ({ ...N, ...o });
  const kaart = (plaats, landelijk) => ({ landelijk, plaatsSpecifiek: plaats, scope: plaats ? "gebied" : "land", kleur: "geel", type: "mist", titel: "x" });
  const elders = { land: "NL", landNaam: "Nederland", groepen: [{ kleur: "geel", type: "mist", gebieden: ["Utrecht"], meer: 0 }] };
  const api = d => alleenPlaatsgebonden({ bron: N.bron, land: "NL", ...d });
  const maak = (kop, b, { status = 200, hdr = {}, tekst } = {}) => ({ response: new Response("", { status, headers: {
    "x-wiw-edge-cache": "BYPASS", server: "cloudflare", "cf-ray": "fixture", "strict-transport-security": "max-age=31536000",
    ...(kop === undefined ? {} : { "x-wiw-waarschuwing-pad": kop }), ...hdr } }), text: tekst ?? JSON.stringify(b) });
  const HARD = c => ["hard", c], BODY = HARD("diagnose_body_contract"), CONTRACT = HARD("responscontract");
  // [naam, kop, body, opties, [verwachte uitkomst, verwachte code]]
  const fixtures = [
    // A. Geldige neutrale responsen via de echte scopefunctie (reproductie van de uitgangsfout)
    ["scope-API compat: alleen landelijke kaarten", KOP.compat, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: true }), {}, ["healthy", "ok"]],
    ["scope-API compat: landelijke kaart met elders-samenvatting", KOP.compat, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: true, elders }), {}, ["healthy", "ok"]],
    ["scope-API feedcache_vers: alleen onbewezen kaarten", KOP.vers, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: true }), {}, ["healthy", "ok"]],
    ["scope-API feedcache_stale: alleen onbewezen kaarten", KOP.stale, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: true }), {}, ["healthy", "ok"]],
    ["scope-API atom (compat-timeout), niet-lege lijst: blijft upstream", KOP.atom, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: false }), {}, ["upstream", "upstream_timeout"]],
    ["scope-API atom uit cache, niet-lege lijst: blijft upstream", KOP.atomCache, api({ dekking: true, lijst: [kaart(false, true)], plaatsSpecifiek: false }), {}, ["upstream", "upstream_te_laat"]],
    // B. Referenties die niet mogen veranderen
    ["referentie compat: lege lijst, dekking true", KOP.compat, api({ dekking: true, lijst: [], plaatsSpecifiek: true }), {}, ["healthy", "ok"]],
    ["referentie compat: bewezen plaatskaart", KOP.compat, api({ dekking: true, lijst: [kaart(true, false)], plaatsSpecifiek: true }), {}, ["healthy", "ok"]],
    ["referentie atom: lege lijst, dekking true", KOP.atom, api({ dekking: true, lijst: [], plaatsSpecifiek: false }), {}, ["upstream", "upstream_timeout"]],
    ["referentie pad geen: bron onbereikbaar", KOP.geen, { ...N, reden: "bron onbereikbaar", plaatsSpecifiek: undefined }, {}, ["upstream", "upstream_timeout"]],
    // C. Positieve varianten met extra velden (het contract kijkt er niet naar)
    ["neutraal + elders-object", KOP.compat, met({ elders }), {}, ["healthy", "ok"]],
    ["neutraal + onbekend extra veld", KOP.compat, met({ extra: 1 }), {}, ["healthy", "ok"]],
    // D. plaatsSpecifiek: true, null, ontbrekend en andere waarden
    ["plaatsSpecifiek=true", KOP.compat, met({ plaatsSpecifiek: true }), {}, BODY],
    ["plaatsSpecifiek=null", KOP.compat, met({ plaatsSpecifiek: null }), {}, BODY],
    ["plaatsSpecifiek ontbreekt", KOP.compat, zonder("plaatsSpecifiek"), {}, BODY],
    ["plaatsSpecifiek='false' (string)", KOP.compat, met({ plaatsSpecifiek: "false" }), {}, BODY],
    ["plaatsSpecifiek=0", KOP.compat, met({ plaatsSpecifiek: 0 }), {}, BODY],
    ["plaatsSpecifiek={}", KOP.compat, met({ plaatsSpecifiek: {} }), {}, BODY],
    ["plaatsSpecifiek=true @atom", KOP.atom, met({ plaatsSpecifiek: true }), {}, BODY],
    ["plaatsSpecifiek=null @feedcache_vers", KOP.vers, met({ plaatsSpecifiek: null }), {}, BODY],
    ["plaatsSpecifiek ontbreekt @feedcache_stale", KOP.stale, zonder("plaatsSpecifiek"), {}, BODY],
    // E. reden
    ["reden leeg", KOP.compat, met({ reden: "" }), {}, BODY],
    ["reden met hoofdletter", KOP.compat, met({ reden: "Geen plaats-specifieke dekking" }), {}, BODY],
    ["reden met spatie erachter", KOP.compat, met({ reden: "geen plaats-specifieke dekking " }), {}, BODY],
    ["reden andere tekst", KOP.compat, met({ reden: "land onbekend" }), {}, BODY],
    ["reden null", KOP.compat, met({ reden: null }), {}, BODY],
    ["reden array", KOP.compat, met({ reden: ["geen plaats-specifieke dekking"] }), {}, BODY],
    ["reden 'bron onbereikbaar' bij compat", KOP.compat, met({ reden: "bron onbereikbaar" }), {}, BODY],
    ["reden ontbreekt", KOP.compat, zonder("reden"), {}, BODY],
    // F. dekking
    ["dekking=true met scope-reden", KOP.compat, met({ dekking: true }), {}, BODY],
    ["dekking='false' (string)", KOP.compat, met({ dekking: "false" }), {}, CONTRACT],
    ["dekking=null", KOP.compat, met({ dekking: null }), {}, CONTRACT],
    ["dekking ontbreekt", KOP.compat, zonder("dekking"), {}, CONTRACT],
    // G. lijst
    ["lijst met bewezen plaatskaart", KOP.compat, met({ lijst: [{ plaatsSpecifiek: true }] }), {}, BODY],
    ["lijst met onbewezen kaart", KOP.compat, met({ lijst: [{ plaatsSpecifiek: false }] }), {}, CONTRACT],
    ["lijst met kaart zonder plaatsSpecifiek", KOP.compat, met({ lijst: [{}] }), {}, CONTRACT],
    ["lijst=null", KOP.compat, met({ lijst: null }), {}, CONTRACT],
    ["lijst ontbreekt", KOP.compat, zonder("lijst"), {}, CONTRACT],
    ["lijst is object", KOP.compat, met({ lijst: {} }), {}, CONTRACT],
    // H. bron en land
    ["bron=null", KOP.compat, met({ bron: null }), {}, BODY],
    ["bron=NWS", KOP.compat, met({ bron: "National Weather Service" }), {}, BODY],
    ["bron kleine letters", KOP.compat, met({ bron: "meteoalarm netherlands" }), {}, BODY],
    ["bron ander land", KOP.compat, met({ bron: "MeteoAlarm belgium" }), {}, BODY],
    ["bron ontbreekt", KOP.compat, zonder("bron"), {}, BODY],
    ["land=BE", KOP.compat, met({ land: "BE" }), {}, CONTRACT],
    ["land=nl (klein)", KOP.compat, met({ land: "nl" }), {}, CONTRACT],
    ["land ontbreekt", KOP.compat, zonder("land"), {}, CONTRACT],
    // I. pad en diagnosekop
    ["pad geen met scope-reden", KOP.geen, N, {}, BODY],
    ["pad geen met dekking=true", KOP.geen, met({ dekking: true, reden: undefined }), {}, BODY],
    ["pad geen_bron", KOP.geenBron, N, {}, BODY],
    ["pad nws", KOP.nws, N, {}, BODY],
    ["pad land_onbekend", KOP.landOnbekend, N, {}, BODY],
    ["land=nominatim i.p.v. query", KOP.nominatim, N, {}, BODY],
    ["pad intern", KOP.intern, N, {}, HARD("verwerkingsfout")],
    ["compat met interne nevenbron", KOP.nevenIntern, N, {}, HARD("verwerkingsfout")],
    ["tegenstrijdige kop", KOP.strijdig, N, {}, ["unknown", "diagnostiek_onbekend"]],
    ["kop ontbreekt", undefined, N, {}, ["unknown", "diagnostiek_onbekend"]],
    ["kop leeg", "", N, {}, ["unknown", "diagnostiek_onbekend"]],
    ["kop onbekend", "onbekend; klasse=onbekend", N, {}, ["unknown", "diagnostiek_onbekend"]],
    ["dubbele kopwaarden", KOP.compat + ", " + KOP.compat, N, {}, ["unknown", "diagnostiek_onbekend"]],
    // J. transport en contract
    ["HTTP 503", KOP.compat, N, { status: 503 }, CONTRACT],
    ["HTTP 400", KOP.compat, N, { status: 400 }, CONTRACT],
    ["edge-cache HIT", KOP.compat, N, { hdr: { "x-wiw-edge-cache": "HIT" } }, CONTRACT],
    ["geen Cloudflare-kop", KOP.compat, N, { hdr: { server: "nginx" } }, CONTRACT],
    ["ongeldige JSON", KOP.compat, N, { tekst: "{" }, CONTRACT],
    ["JSON-array i.p.v. object", KOP.compat, N, { tekst: "[]" }, CONTRACT]
  ];
  for (const [naam, kop, b, opties, [uitkomst, code]] of fixtures) {
    ok("neutraal-contract: " + naam, () => {
      const c = classificeer(maak(kop, b, opties), contract);
      assert.deepEqual([c.uitkomst, c.code], [uitkomst, code]);
    });
  }
}

for (const [codes, uitkomst, calls] of [["H", "healthy", 1], ["DDD", "upstream", 3], ["DHD", "upstream", 3],
  ["DDH", "healthy", 3], ["DHH", "healthy", 3], ["DIH", "hard", 2], ["DUH", "unknown", 2], ["IHH", "hard", 1]]) {
  await asyncOk("venster " + codes, async () => {
    let t = 0, c = 0; const tijden = [];
    const r = await observeer({ haal: async () => { tijden.push(t); return sample(codes[c++]); }, contract,
      nu: () => t, slaap: async ms => { t += ms; }, deadline: JOB_MS });
    assert.equal(r.uitkomst, uitkomst); assert.equal(c, calls); assert(valideerResultaat(r));
    assert.deepEqual(tijden, [0, 60000, 120000].slice(0, calls));
    assert.equal(r.waarschuwing, codes.startsWith("D"));
  });
}
await asyncOk("daadwerkelijke smoke-helper retry:false houdt eerste 503", async () => {
  const origineel=globalThis.fetch; let calls=0;
  try { globalThis.fetch=async()=>new Response("{}",{status:++calls===1?503:200});
    const r=await smokeHaal("https://example.invalid/fixture",{retry:false});
    assert.equal(r.response.status,503); assert.equal(calls,1);
  } finally { globalThis.fetch=origineel; }
});
await asyncOk("503 nooit verborgen door klaargezette 200", async () => {
  let calls = 0; const r = await observeer({ haal: async () => ++calls === 1 ? response(H, {}, 503) : response(), contract, deadline: Date.now() + JOB_MS });
  assert.equal(calls, 1); assert.equal(r.uitkomst, "hard");
});
await asyncOk("onvoldoende budget geen fictief compleet venster", async () => {
  let t = 0, calls = 0; const r = await observeer({ haal: async () => { calls++; return sample("D"); }, contract,
    nu: () => t, deadline: 200000, slaap: async ms => { t += ms; } });
  assert.equal(calls, 1); assert.equal(r.compleet, false); assert.equal(r.uitkomst, "unknown");
});

const SHA = "a".repeat(40), TREE = "b".repeat(40), ANDER = "c".repeat(40);
const ISO = t => new Date(t).toISOString();
const START = Date.parse("2026-12-04T15:17:00Z"), NU = START + 10 * 60000;
const run = (nr = 100, event = "schedule") => ({ id: nr * 10, run_number: nr, run_attempt: 1,
  repository: { id: REPO_ID }, head_repository: { id: REPO_ID }, workflow_id: WORKFLOW_ID, path: WORKFLOW_PATH,
  event, head_branch: "main", head_sha: SHA, head_commit: { id: SHA, tree_id: TREE },
  created_at: ISO(START - (100 - nr) * UUR), run_started_at: ISO(START - (100 - nr) * UUR + 60000) });
const lokaal = { sha: SHA, tree: TREE, blobs: Object.fromEntries(PROTOCOL_FILES.map(p => [p, ANDER])) };
const env = { GITHUB_REPOSITORY: REPO, GITHUB_REPOSITORY_ID: String(REPO_ID), GITHUB_RUN_ID: "1000", GITHUB_RUN_ATTEMPT: "1",
  GITHUB_SHA: SHA, GITHUB_EVENT_NAME: "schedule", GITHUB_REF: "refs/heads/main",
  MONITOR_INIT_UITKOMST: "success", MONITOR_SHA_UITKOMST: "success",
  MONITOR_COLLECTOR_UITKOMST: "success", MONITOR_SITEMAP_UITKOMST: "success" };
const resultaat = uitkomst => ({ epoch: EPOCH, compleet: true, uitkomst, gemetenOp: NU - 1000, waarschuwing: uitkomst === "upstream",
  samples: (uitkomst === "upstream" ? ["D", "D", "D"] : ["H"]).map(code => classificeer(sample(code), contract)) });
ok("NWS-fout kan geen MeteoAlarm-uitval bewijzen",()=>{
  const s=classificeer(response("geen; klasse=upstream_timeout; nws=upstream_timeout; land=query",
    {dekking:false,reden:"bron onbereikbaar"}),contract);
  assert.equal(s.uitkomst,"hard");assert.equal(s.code,"diagnose_body_contract");assert.equal(s.terugval,"onbekend");
});
for (const [naam,r,terugval,dekking] of [
  ["lege Atom",response(A,{plaatsSpecifiek:false}),"atom_cache","gerapporteerd_niet_plaatsspecifiek"],
  ["Atom scope onbekend",response(A),"atom_cache","gerapporteerd_scope_onbekend"],
  ["verse Atom neutraal",response(A.replace("atom=cache","atom=ok"),{dekking:false,plaatsSpecifiek:false,reden:"geen plaats-specifieke dekking"}),
    "atom_ok","neutraal_geen_plaatsspecifieke_dekking"],
  ["totale uitval",sample("D"),"totale_uitval","bron_onbereikbaar"]
]) ok(naam,()=>{
  const s=classificeer(r,contract);
  assert.equal(s.uitkomst,"upstream");assert.equal(s.primair,s.code);
  assert.equal(s.terugval,terugval);assert.equal(s.dekking,dekking);
});
for (const [naam,wijzig] of [
  ["extra resultaatveld",r=>{r.extra=true;}],["extra sampleveld",r=>{r.samples[0].extra=true;}],
  ["fout primair",r=>{r.samples[0].primair="ok";}],["fout pad",r=>{r.samples[0].pad="compat";}],
  ["fout terugval",r=>{r.samples[0].terugval="atom_ok";}],["fout dekking",r=>{r.samples[0].dekking="gerapporteerd_plaatsspecifiek";}],
  ["fout cache",r=>{r.samples[0].cache="feedcache_vers";}],["onjuist boolean",r=>{r.samples[0].nevenWaarschuwing="false";}],
  ["te hoge duur",r=>{r.samples[0].duurMs=60001;}],["negatieve duur",r=>{r.samples[0].duurMs=-1;}],
  ["decimale duur",r=>{r.samples[0].duurMs=1.5;}],["ontbrekend sample",r=>{delete r.samples[1];}],
  ["ongeldig meetmoment",r=>{r.gemetenOp=Number.MAX_SAFE_INTEGER;}],["compleet D als incompleet",r=>{r.compleet=false;r.uitkomst="unknown";}]
]) ok("gesloten resultaat: "+naam,()=>{
  const r=resultaat("upstream");assert(valideerResultaat(r));wijzig(r);assert.equal(valideerResultaat(r),false);
});
await asyncOk("duur begrensd en verandert gezonde uitkomst niet",async()=>{
  for (const duur of [0,60000,60001,-1]) {
    let klok=100; const r=await observeer({haal:async()=>{klok+=duur;return response();},contract,nu:()=>klok,deadline:300000});
    assert.equal(r.uitkomst,"healthy");assert(valideerResultaat(r));assert.equal(r.samples[0].duurMs,duur<0||duur>60000?null:duur);
  }
});
for(const wijzig of ["afgekapt_DH","klasse_tegenstrijdig","warning_vermist","D_met_twee_samples"])ok("onbetrouwbaar resultaat "+wijzig,()=>{
  const r=resultaat("upstream");
  if(wijzig==="afgekapt_DH"){r.samples=[r.samples[0],resultaat("healthy").samples[0]];r.uitkomst="healthy";}
  if(wijzig==="klasse_tegenstrijdig"){r.uitkomst="healthy";r.samples=[{uitkomst:"healthy",code:"upstream_timeout",cache:"geen_feedcache"}];}
  if(wijzig==="warning_vermist")r.waarschuwing=false;
  if(wijzig==="D_met_twee_samples")r.samples.pop();
  assert.equal(valideerResultaat(r),false);
});
const extraHerstelstappen = [
  ["Controleer de verwachte productie-SHA", 1],
  ["Initialiseer begrensde waarschuwingsmonitor", 2],
  ["Controleer exact live sitemapcontract", 4],
  ["Classificeer respons en controleer geplande historie", 5],
  ["Canarie geen live Open-Meteo", 6],
  ["Controle geen live Open-Meteo", 7]
];
function jobs(r, uitkomst = "upstream") {
  const start = tijdVan(r) + 60000, eind = start + 5 * 60000;
  const stap = (name, conclusion, offset) => ({ name, conclusion, status: "completed", number: offset,
    started_at: conclusion === "skipped" ? null : ISO(start + offset * 1000),
    completed_at: conclusion === "skipped" ? null : ISO(start + (offset + 1) * 1000) });
  return { total_count: 1, jobs: [{ name: "production-contract", run_id: r.id, run_attempt: 1, head_sha: r.head_sha,
    status: "completed", conclusion: "success", started_at: ISO(start), completed_at: ISO(eind), steps: [
      stap("Controleer exacte productie, routes, redirects en API-contracten", "success", 3),
      stap(MARKER + "observation-complete", "success", 10),
      ...["healthy", "upstream", "hard", "unknown"].map((u, i) => stap(MARKER + u, u === uitkomst ? "success" : "skipped", i + 12)),
      ...extraHerstelstappen.map(([naam, nr]) => stap(naam, "success", nr))] }] };
}
const tijdVan = r => Date.parse(r.created_at);
function fixture({ uitkomsten = ["upstream", "upstream"], current = run(), verander = () => {}, pagina2 = false } = {}) {
  const runs = [current, run(99), run(98)];
  const gegevens = new Map([
    [`/actions/runs/${current.id}`, { data: current }],
    [`/git/ref/heads/main`, { data: { object: { type: "commit", sha: SHA } } }],
    [`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=1`, { data: { workflow_runs: pagina2 ? runs.slice(0, 2) : runs }, volgende: pagina2 }],
    [`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=2`, { data: { workflow_runs: runs.slice(2) } }],
    ...runs.slice(1).map((r, i) => [`/actions/runs/${r.id}/attempts/1/jobs?per_page=100&page=1`, { data: jobs(r, uitkomsten[i]) }])
  ]);
  verander(gegevens, runs);
  const calls = [];
  const api = { calls, async get(p) { calls.push(p); assert(calls.length <= 11); const v = gegevens.get(p); if (!v) throw new Error("niet vastgelegd " + p); return structuredClone(v); } };
  return { api, run: current, resultaat: resultaat("upstream"), lokaal, nu: () => NU, gegevens, runs };
}
for (const [u, status, rood, reeks] of [[ ["healthy", "upstream"], "respons_gedegradeerd_waargenomen", false, 1],
  [["upstream", "healthy"], "respons_gedegradeerd_waargenomen", false, 2],
  [["upstream", "upstream"], "herhaalde_degradatie", true, 3]]) {
  await asyncOk("historie " + u.join(","), async () => { const r = await beoordeelHistorie(fixture({ uitkomsten: u }));
    assert.equal(r.status, status); assert.equal(r.rood, rood); assert.equal(r.reeks, reeks); });
}
for (const naam of ["Controleer exacte productie, routes, redirects en API-contracten", ...extraHerstelstappen.map(([n])=>n)]) {
  for (const toestand of ["failure", "skipped", "cancelled", "ontbreekt", "dubbel", "na marker"]) {
    await asyncOk(`historisch H vereist ${naam}: ${toestand}`, async () => {
      const f=fixture({uitkomsten:["healthy","upstream"]});
      const j=f.gegevens.get(`/actions/runs/${f.runs[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0];
      const index=j.steps.findIndex(s=>s.name===naam), stap=j.steps[index];
      if(toestand==="ontbreekt") j.steps.splice(index,1);
      else if(toestand==="dubbel") j.steps.push({...stap,number:8});
      else if(toestand==="na marker") stap.completed_at=ISO(tijdVan(f.runs[1])+72000);
      else stap.conclusion=toestand;
      assert((await beoordeelHistorie(f)).rood);
    });
  }
}
for (const [reden, wijzig] of [
  ["herstel_stap", (canarie, guard) => { [canarie.number, guard.number] = [guard.number, canarie.number]; }],
  ["herstel_staptijd", (canarie, guard) => { guard.started_at = ISO(Date.parse(canarie.completed_at) - 1000); }]
]) {
  const naam = `F1 historische herstelvolgorde: ${reden}`;
  await asyncOk(naam, async () => {
    const f = fixture({ uitkomsten: ["healthy", "upstream"] });
    const voorganger = f.runs[1];
    const { steps } = f.gegevens.get(`/actions/runs/${voorganger.id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0];
    const canarie = steps.find(s => s.name === "Canarie geen live Open-Meteo");
    const guard = steps.find(s => s.name === "Controle geen live Open-Meteo");
    wijzig(canarie, guard);
    const oordeel = await beoordeelHistorie(f);
    assert.equal(oordeel.code, reden, naam);
    assert.equal(oordeel.rood, true);
    assert.equal(oordeel.reeks, null);
    assert.equal(oordeel.anker, undefined);
  });
}
await asyncOk("historisch H vereist geslaagde native job",async()=>{
  const f=fixture({uitkomsten:["healthy","upstream"]});
  f.gegevens.get(`/actions/runs/${f.runs[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].conclusion="failure";
  assert((await beoordeelHistorie(f)).rood);
});
for (const stap of ["INIT","SHA","COLLECTOR","SITEMAP"]) for (const uitkomst of [undefined,"failure","cancelled","skipped"]) {
  await asyncOk(`schrijver blokkeert H na ${stap}: ${uitkomst}`,async()=>{
    const f=fixture(), context={epoch:EPOCH,run:run(),lokaal,deadline:Date.parse(run().run_started_at)+JOB_MS,metadataAantal:1};
    const r=await afronden({context,resultaat:resultaat("healthy"),env:{...env,[`MONITOR_${stap}_UITKOMST`]:uitkomst},api:f.api,nu:()=>NU});
    assert.equal(r.compleet,false); assert(r.oordeel.rood); assert.equal(r.oordeel.anker,undefined); assert.equal(f.api.calls.length,0);
  });
}
await asyncOk("pagination zonder overslaan", async () => assert.equal((await beoordeelHistorie(fixture({ pagina2: true }))).reeks, 3));
await asyncOk("bootstrap H zonder fictief oud H", async () => {
  const f = fixture({ verander: m => { m.set(`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=1`, { data: { workflow_runs: [run()] } }); } });
  f.resultaat = resultaat("healthy"); const r = await beoordeelHistorie(f); assert.equal(r.code, "resetanker"); assert.equal(r.anker, 1000);
});
await asyncOk("v1-markers nooit v2 historisch resetanker",async()=>{
  const f=fixture({uitkomsten:["healthy","upstream"]});
  const steps=f.gegevens.get(`/actions/runs/${f.runs[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps;
  for(const s of steps)s.name=s.name.replace(MARKER,"AP2c v1 ");
  assert((await beoordeelHistorie(f)).rood);
});
ok("v1-resultaat nooit v2 respons",()=>assert.equal(valideerResultaat({...resultaat("healthy"),epoch:"ap2c-response-v1"}),false));
const fouten = [
  ["missing historie", (m, r) => m.delete(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`)],
  ["unknown voorganger", (m, r) => m.set(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`, { data: jobs(r[1], "unknown") })],
  ["hard voorganger", (m, r) => m.set(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`, { data: jobs(r[1], "hard") })],
  ["dubbele ID", (m, r) => r[2].id = r[1].id],
  ["runnummergat", (m, r) => r[2].run_number = 97],
  ["tijdvakgat", (m, r) => r[1].created_at = ISO(START - 2 * UUR)],
  ["toekomstig record", (m, r) => r[1].created_at = ISO(START + UUR)],
  ["verkeerde repo", (m, r) => r[1].repository.id = 1],
  ["fork", (m, r) => r[1].head_repository.id = 1],
  ["verkeerde workflow", (m, r) => r[1].workflow_id = 1],
  ["verkeerde path", (m, r) => r[1].path = "andere.yml"],
  ["ander event", (m, r) => r[1].event = "pull_request"],
  ["andere branch", (m, r) => r[1].head_branch = "proef"],
  ["onbekende codeprovenance", (m, r) => { r[1].head_sha = ANDER; r[1].head_commit.id = ANDER; }],
  ["jobs pagination vereist", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).volgende = true],
  ["laatste attempt ten onrechte", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].run_attempt = 2],
  ["onvoltooide job", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].status = "in_progress"],
  ["marker ontbreekt", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps.splice(5,1)],
  ["dubbele actieve marker", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps[2].conclusion = "success"],
  ["geen complete", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps[1].conclusion = "skipped"],
  ["oude job", (m, r) => m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].completed_at = ISO(START)],
  ["omgekeerde collectortijd", (m,r)=>m.get(`/actions/runs/${r[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps[0].started_at=ISO(START)],
  ["main veranderde", m => m.get("/git/ref/heads/main").data.object.sha = ANDER]
];
for (const [naam, verander] of fouten) await asyncOk("fail-closed " + naam, async () => {
  assert.equal((await beoordeelHistorie(fixture({ verander }))).status, "monitor_onbekend");
});
await asyncOk("H bij mislukte mainprovenance nooit historisch resetanker",async()=>{
  const f=fixture({verander:m=>m.get("/git/ref/heads/main").data.object.sha=ANDER});
  const r=await afronden({context:{epoch:EPOCH,run:run(),lokaal,deadline:Date.parse(run().run_started_at)+JOB_MS,metadataAantal:1},resultaat:resultaat("healthy"),env,api:f.api,nu:()=>NU});
  assert(r.oordeel.rood);assert.equal(r.uitkomst,"healthy");assert.equal(r.compleet,false);
});
await asyncOk("eerste D bootstrap onbekend maar echt D bewaard",async()=>{
  const f=fixture();f.gegevens.get(`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=1`).data.workflow_runs=[run()];
  const r=await afronden({context:{epoch:EPOCH,run:run(),lokaal,deadline:Date.parse(run().run_started_at)+JOB_MS,metadataAantal:1},resultaat:resultaat("upstream"),env,api:f.api,nu:()=>NU});
  assert(r.oordeel.rood);assert.equal(r.uitkomst,"upstream");assert.equal(r.compleet,true);
});
await asyncOk("attempt1 blijft D ondanks groene rerun", async () => {
  const f = fixture(); f.runs[1].run_attempt = 2;
  assert.equal((await beoordeelHistorie(f)).reeks, 3);
  assert(f.api.calls.every(p => !p.includes("/jobs") || p.includes("/attempts/1/")));
});
for (const [naam, current] of [["push", run(100, "push")], ["dispatch", run(100, "workflow_dispatch")], ["rerun", { ...run(), run_attempt: 2 }]]) {
  await asyncOk("geen bijdrage/reset door " + naam, async () => {
    const e = { ...env, GITHUB_EVENT_NAME: current.event, GITHUB_RUN_ATTEMPT: String(current.run_attempt) };
    const r = await afronden({ context: { epoch: EPOCH, run: current, lokaal, deadline: Date.parse(current.run_started_at)+JOB_MS, metadataAantal:1 }, resultaat: resultaat("healthy"), env: e, api: { get() { throw new Error("historie mag niet gelezen"); } }, nu: () => NU });
    assert.equal(r.bijdrage, false); assert.equal(r.oordeel.code, "geen_historische_bijdrage"); assert.equal(r.oordeel.reeks, null);
  });
}
await asyncOk("compatibele andere SHAs + pagination volledig twaalf-GET-budget",async()=>{
  const f=fixture({pagina2:true});
  for(const [i,r] of f.runs.slice(1).entries()){
    r.head_sha=String(i+1).repeat(40);r.head_commit.id=r.head_sha;
    f.gegevens.set(`/compare/${r.head_sha}...${SHA}`,{data:{base_commit:{sha:r.head_sha},merge_base_commit:{sha:r.head_sha},status:"ahead"}});
    f.gegevens.set(`/git/trees/${r.head_commit.tree_id}?recursive=1`,{data:{sha:r.head_commit.tree_id,truncated:false,tree:Object.entries(lokaal.blobs).map(([path,sha])=>({path,sha,type:"blob"}))}});
    f.gegevens.set(`/actions/runs/${r.id}/attempts/1/jobs?per_page=100&page=1`,{data:jobs(r)});
  }
  const r=await beoordeelHistorie(f);assert.equal(r.reeks,3);assert.equal(f.api.calls.length+1,12);
});
await asyncOk("P35-A bootstrap bij oudere monitorblob, vervolgens natuurlijke H",async()=>{
  const f=fixture({uitkomsten:["healthy","upstream"]});
  const oud=f.runs[1];oud.head_sha=ANDER;oud.head_commit.id=ANDER;
  f.gegevens.set(`/compare/${ANDER}...${SHA}`,{data:{
    base_commit:{sha:ANDER},merge_base_commit:{sha:ANDER},status:"ahead"}});
  f.gegevens.set(`/git/trees/${TREE}?recursive=1`,{data:{sha:TREE,truncated:false,
    tree:Object.entries(lokaal.blobs).map(([path,sha])=>({
      path,sha:path==="scripts/waarschuwing-monitor.mjs"?SHA:sha,type:"blob"}))}});
  f.gegevens.set(`/actions/runs/${oud.id}/attempts/1/jobs?per_page=100&page=1`,{data:jobs(oud,"healthy")});
  const d=await beoordeelHistorie(f);
  assert(d.rood);assert.equal(d.code,"protocol_onbekend");assert.equal(d.reeks,null);assert(d.publiceerbaar);
  f.resultaat=resultaat("healthy");
  const h=await beoordeelHistorie(f);
  assert.equal(h.code,"resetanker");assert.equal(h.reeks,0);assert.equal(h.rood,false);
});
await asyncOk("revert met identieke blobs en zonder tussenliggend venster behoudt H",async()=>{
  const f=fixture({uitkomsten:["healthy","upstream"]}), oud=f.runs[1];
  oud.head_sha=ANDER;oud.head_commit.id=ANDER;
  f.gegevens.set(`/compare/${ANDER}...${SHA}`,{data:{base_commit:{sha:ANDER},merge_base_commit:{sha:ANDER},status:"ahead"}});
  f.gegevens.set(`/git/trees/${TREE}?recursive=1`,{data:{sha:TREE,truncated:false,
    tree:Object.entries(lokaal.blobs).map(([path,sha])=>({path,sha,type:"blob"}))}});
  f.gegevens.set(`/actions/runs/${oud.id}/attempts/1/jobs?per_page=100&page=1`,{data:jobs(oud,"healthy")});
  const h=await beoordeelHistorie(f);
  assert.equal(h.reeks,1);assert.equal(h.anker,oud.id);assert.equal(h.rood,false);
});
await asyncOk("revert kan tussenliggend incompatibel venster niet overslaan",async()=>{
  const f=fixture({uitkomsten:["upstream","healthy"]}), tussen=f.runs[1];
  tussen.head_sha=ANDER;tussen.head_commit.id=ANDER;
  f.gegevens.set(`/compare/${ANDER}...${SHA}`,{data:{base_commit:{sha:ANDER},merge_base_commit:{sha:ANDER},status:"ahead"}});
  f.gegevens.set(`/git/trees/${TREE}?recursive=1`,{data:{sha:TREE,truncated:false,tree:[]}});
  f.gegevens.set(`/actions/runs/${tussen.id}/attempts/1/jobs?per_page=100&page=1`,{data:jobs(tussen)});
  const d=await beoordeelHistorie(f);
  assert.equal(d.code,"protocol_onbekend");assert.equal(d.reeks,null);assert(d.rood);
  assert(!f.api.calls.some(p=>p.includes(`/runs/${f.runs[2].id}/attempts`)));
});
for(const wijzig of ["truncated","blob","ancestry"])await asyncOk("ongeldige codeprovenance "+wijzig,async()=>{
  const f=fixture(); const r=f.runs[1];r.head_sha=ANDER;r.head_commit.id=ANDER;
  f.gegevens.set(`/compare/${ANDER}...${SHA}`,{data:{base_commit:{sha:ANDER},merge_base_commit:{sha:wijzig==="ancestry"?SHA:ANDER},status:"ahead"}});
  f.gegevens.set(`/git/trees/${TREE}?recursive=1`,{data:{sha:TREE,truncated:wijzig==="truncated",tree:Object.entries(lokaal.blobs).map(([path,sha])=>({path,sha:wijzig==="blob"?SHA:sha,type:"blob"}))}});
  assert((await beoordeelHistorie(f)).rood);
});
for(const remaining of [null,"","NaN","-1","0"])await asyncOk("quota fail-closed "+remaining,async()=>{
  const headers={"x-ratelimit-resource":"core","x-ratelimit-limit":"60"};if(remaining!==null)headers["x-ratelimit-remaining"]=remaining;
  const api=publiekeApi({ token: "synthetisch-token",fetcher:async()=>new Response("{}",{headers})});await assert.rejects(api.get("/actions/runs/1000"));
});
await asyncOk("gedeeld start/afrondbudget exact quotarest",async()=>{
  const api=publiekeApi({ token: "synthetisch-token",verbruikt:11,fetcher:async()=>new Response("{}",{headers:{"x-ratelimit-resource":"core","x-ratelimit-limit":"60","x-ratelimit-remaining":"0"}})});
  await api.get("/actions/runs/1000");assert.equal(api.aantal,12);await assert.rejects(api.get("/actions/runs/1000"));
});
await asyncOk("startcontext publieke identiteit en conservatieve deadline",async()=>{
  const f=fixture();f.api.aantal=1;const c=await begin({env,api:f.api,lokaal,nu:()=>NU});
  assert(c.bijdrage);assert.equal(c.deadline,Date.parse(run().run_started_at)+JOB_MS);
  await assert.rejects(begin({env:{...env,GITHUB_REPOSITORY_ID:"1"},api:f.api,lokaal,nu:()=>NU}));
});
await asyncOk("gezonde bootstrap onafhankelijk van oude retentiegaten",async()=>{
  const f=fixture();f.runs[2].run_number=50;f.resultaat=resultaat("healthy");
  assert.equal((await beoordeelHistorie(f)).code,"resetanker");
});
await asyncOk("D na H negeert irrelevant ouder retentiegat",async()=>{
  const f=fixture({uitkomsten:["healthy","upstream"]});f.runs[2].run_number=50;
  const r=await beoordeelHistorie(f);assert.equal(r.rood,false);assert.equal(r.reeks,1);
});
await asyncOk("push/dispatch tussen schedules tellen noch resetten",async()=>{
  const f=fixture(); const p=run(99,"push"),d=run(98,"workflow_dispatch"),r1=run(97),r2=run(96);
  r1.created_at=ISO(START-UUR);r1.run_started_at=ISO(START-UUR+60000);r2.created_at=ISO(START-2*UUR);r2.run_started_at=ISO(START-2*UUR+60000);
  f.gegevens.get(`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=1`).data.workflow_runs=[run(),p,d,r1,r2];
  for(const r of [r1,r2])f.gegevens.set(`/actions/runs/${r.id}/attempts/1/jobs?per_page=100&page=1`,{data:jobs(r)});
  assert.equal((await beoordeelHistorie(f)).reeks,3);
});
for(const wijzig of ["budget","deadline","blobs"])await asyncOk("onbetrouwbare context "+wijzig,async()=>{
  const context={epoch:EPOCH,run:run(),lokaal:structuredClone(lokaal),metadataAantal:1,deadline:Date.parse(run().run_started_at)+JOB_MS};
  if(wijzig==="budget")context.metadataAantal=-1;
  if(wijzig==="deadline")context.deadline+=UUR;
  if(wijzig==="blobs")context.lokaal.blobs={};
  const r=await afronden({context,resultaat:resultaat("healthy"),env,nu:()=>NU});
  assert(r.oordeel.rood);assert.equal(r.compleet,false);assert.equal(r.uitkomst,"unknown");
});
await asyncOk("ontbrekende collector nooit H", async () => {
  const r = await afronden({ context: { epoch: EPOCH, run: run(), lokaal, deadline: Date.parse(run().run_started_at)+JOB_MS, metadataAantal:1 }, env, nu: () => NU });
  assert.equal(r.uitkomst, "unknown"); assert.equal(r.compleet, false); assert(r.oordeel.rood);
});
await asyncOk("API kapot bij gezonde respons blijft rood", async () => {
  const f = fixture(); f.api.get = async () => { throw new Error("403"); }; f.resultaat = resultaat("healthy");
  assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("nieuwe geplande run maakt oude run stale", async () => {
  const f = fixture(); f.gegevens.get(`/actions/workflows/${WORKFLOW_ID}/runs?per_page=100&page=1`).data.workflow_runs.unshift(run(101));
  assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("herlezen huidige run moet hetzelfde run_id hebben",async()=>{
  const f=fixture();f.gegevens.set(`/actions/runs/${f.run.id}`,{data:{...run(),id:12345}});
  assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("zelfde commit met andere tree fail-closed",async()=>{
  const f=fixture();f.runs[1].head_commit.tree_id=ANDER;assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("marker mag niet vóór complete beginnen",async()=>{
  const f=fixture();f.gegevens.get(`/actions/runs/${f.runs[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps[3].started_at=ISO(START-UUR+60000);
  assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("gelijke seconden verbergen omgekeerde stapnummers niet",async()=>{
  const f=fixture();const steps=f.gegevens.get(`/actions/runs/${f.runs[1].id}/attempts/1/jobs?per_page=100&page=1`).data.jobs[0].steps;
  const complete=steps[1],active=steps[3];complete.started_at=complete.completed_at=active.started_at=active.completed_at=ISO(START-UUR+65000);
  complete.number=8;active.number=3;assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("snapshotrace fail-closed", async () => {
  const f = fixture(); const origineel = f.api.get; let n = 0;
  f.api.get = async p => { const r = await origineel(p); if (p.includes("workflows") && ++n === 2) r.data.workflow_runs.shift(); return r; };
  assert((await beoordeelHistorie(f)).rood);
});
await asyncOk("verouderde huidige run rood", async () => { const f = fixture(); f.nu = () => START + UUR; assert((await beoordeelHistorie(f)).rood); });
await asyncOk("metadata-API Bearer, geen redirect/retry en vaste host", async () => {
  let calls = 0; const api = publiekeApi({ token: "synthetisch-token", fetcher: async (url, opt) => {
    calls++; assert.equal(url, `https://api.github.com/repos/${REPO}/actions/runs/1000`);
    assert.equal(opt.redirect, "error"); assert.equal(opt.credentials, "omit"); assert.equal(opt.headers.Authorization, "Bearer synthetisch-token");
    return new Response("{}", { headers: { "x-ratelimit-resource": "core", "x-ratelimit-limit": "60", "x-ratelimit-remaining": "50" } });
  } });
  for (let i = 0; i < 12; i++) await api.get("/actions/runs/1000");
  await assert.rejects(api.get("/actions/runs/1000")); assert.equal(calls, 12);
  await assert.rejects(api.get("https://evil.invalid")); assert.equal(calls, 12);
});
for (const status of [403, 429, 500]) await asyncOk("metadata HTTP" + status + " geen retry", async () => {
  let n = 0; const api = publiekeApi({ token: "synthetisch-token", fetcher: async () => { n++; return new Response("{}", { status }); } });
  await assert.rejects(api.get("/actions/runs/1000")); assert.equal(n, 1);
});

// Daadwerkelijke Pages Function + bestaande edgecache. Geen nieuw fetch-/write-/achtergrondwerk.
await asyncOk("Pages Function oude edge-HIT geen gezonde no-cache-sensor; header behouden", async () => {
  const origineel = { caches: globalThis.caches, fetch: globalThis.fetch };
  try {
    let fetches = 0, writes = 0, achtergrond = 0;
    globalThis.fetch = async () => { fetches++; throw new Error("geen netwerk"); };
    const opgeslagen = new Map();
    globalThis.caches = { default: { match: async k => opgeslagen.get(k.url)?.clone(), put: async () => { writes++; } } };
    for (const header of [null, H]) {
      const request = new Request("https://watishetweer.nl/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL");
      const sleutel = {url:"https://watishetweer.nl/api/waarschuwingen?__wiw_cache=v2&lat=52.3508&lon=5.2647&land=NL"};
      const h = new Headers({ "content-type": "application/json" }); if (header) h.set("X-WIW-Waarschuwing-Pad", header);
      opgeslagen.set(sleutel.url, new Response(JSON.stringify(body), { headers: h }));
      const r = await onRequest({ request, cache:globalThis.caches.default, env: {}, waitUntil: () => { achtergrond++; } });
      r.headers.set("server","cloudflare"); r.headers.set("cf-ray","fixture"); r.headers.set("strict-transport-security","max-age=31536000");
      assert.equal(classificeer({ response: r, text: await r.text() }, contract).uitkomst, "hard");
      if (header) assert.equal(r.headers.get("X-WIW-Waarschuwing-Pad"), header);
    }
    assert.equal(fetches, 0); assert.equal(writes, 0); assert.equal(achtergrond, 0);
  } finally { globalThis.caches = origineel.caches; globalThis.fetch = origineel.fetch; }
});
await asyncOk("Pages Function daadwerkelijke no-cache BYPASS en verse feedcache", async () => {
  const origineel=globalThis.fetch,oudeCaches=globalThis.caches; let fetches=0,writes=0,matches=0;
  const feeds=new Map();globalThis.caches={default:{match:async r=>feeds.get(r.url)?.clone(),put:async(r,v)=>{feeds.set(r.url,v.clone());}}};
  try { globalThis.fetch=async url=>{fetches++;assert.equal(String(url),"https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands"); return new Response('{"warnings":[]}',{headers:{"content-type":"application/json"}});};
    const cache={match:async()=>{matches++;throw new Error("sensor mag geen edgecache lezen");},put:async()=>{writes++;}};
    for(let i=0;i<2;i++){
      const r=await onRequest({request:new Request("https://watishetweer.nl/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL",{headers:{"cache-control":"no-cache"}}),env:{},cache});
      assert.equal(r.headers.get("x-wiw-edge-cache"),"BYPASS");
      r.headers.set("server","cloudflare"); r.headers.set("cf-ray","fixture");r.headers.set("strict-transport-security","max-age=31536000");
      const c=classificeer({response:r,text:await r.text()},contract);assert.equal(c.uitkomst,"healthy");
      assert.equal(c.cache,i===0?"geen_feedcache":"feedcache_vers");
    }
    assert.equal(fetches,1); assert.equal(matches,0); assert.equal(writes,0);
  }finally{globalThis.fetch=origineel;globalThis.caches=oudeCaches;}
});
for(const cache of [null,"HIT","MISS","onzin"]) ok("sensor cachecontract "+cache,()=>{
  const r=response(); if(cache===null)r.response.headers.delete("x-wiw-edge-cache");else r.response.headers.set("x-wiw-edge-cache",cache);
  assert.equal(classificeer(r,contract).uitkomst,"hard");
});
console.log(`AP-2c: ${aantal} deterministische controles geslaagd; 0 live aanvragen.`);

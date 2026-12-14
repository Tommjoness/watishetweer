/* Negatieve tegenproeven: iedere bewuste protocolfout moet deterministisch rood
   worden in dezelfde offline regressies. Geen wijziging van de werkboom. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const map = fs.mkdtempSync(path.join(os.tmpdir(), "ap2c-mutaties-"));
const bestanden = ["production-smoke.js", "waarschuwing-responscontrole.mjs", "waarschuwing-historie.mjs",
  "waarschuwing-monitor.mjs", "waarschuwing-responscontrole.test.mjs", "p32-a-diagnostiek.test.mjs"];
try {
  for (const dir of ["api", "functions", "lib"]) fs.cpSync(path.join(root, dir), path.join(map, dir), { recursive: true });
  fs.mkdirSync(path.join(map, "scripts"));
  for (const b of bestanden) fs.copyFileSync(path.join(root, "scripts", b), path.join(map, "scripts", b));
  const draai = () => spawnSync(process.execPath, [path.join(map, "scripts", "waarschuwing-responscontrole.test.mjs")],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, RUNNER_TEMP: "", NODE_OPTIONS: "" } });
  const basis = draai(); assert.equal(basis.status, 0, basis.stdout + basis.stderr);
  const mutaties = [
    ["herstelnummercontrole verwijderd", "waarschuwing-historie.mjs", "s.number > laatstNummer && ", "", "herstel_stap"],
    ["hersteltijdcontrole verwijderd", "waarschuwing-historie.mjs", "begin >= laatstTijd && ", "", "herstel_staptijd"],
    ["NWS als totale NL-uitval", "waarschuwing-responscontrole.mjs", 'd.nws !== undefined || !upstream(d.compat) || !upstream(d.atom) || ', ''],
    ["onbegrensde duur", "waarschuwing-responscontrole.mjs", 'n <= 60000', 'n <= 60001'],
    ["gezond na harde collector/sitemap", "waarschuwing-monitor.mjs", '.every(k => env[k] === "success")', '.every(() => true)'],
    ["historisch H zonder succesvolle job", "waarschuwing-historie.mjs", 'eis(j.conclusion === "success", "herstel_job");', ''],
    ["historisch H zonder geslaagde finale guard", "waarschuwing-historie.mjs", ', "Controle geen live Open-Meteo"];', '];'],
    ["unknown als gezond", "waarschuwing-responscontrole.mjs", 'return foutSample("unknown", "diagnostiek_onbekend");', 'return foutSample("healthy", "ok");'],
    ["interne nevenbron niet rood", "waarschuwing-responscontrole.mjs", 'if (d.klasse === "verwerkingsfout")', 'if (d.klasse === "nooit")'],
    ["eerste 503 verborgen retry", "production-smoke.js", 'const maxPogingen=opt.retry===false?1:2;', 'const maxPogingen=2;'],
    ["latest attempt", "waarschuwing-historie.mjs", '/attempts/1/jobs?per_page=100&page=1`);', '/jobs?per_page=100&page=1`);'],
    ["sampletelling in plaats van vensters", "waarschuwing-historie.mjs", 'let reeks = 1, anker', 'let reeks = 3, anker'],
    ["runnummergaten vergeten", "waarschuwing-historie.mjs", 'eis(prefix.every((r, i) => i === 0 || prefix[i - 1].run_number === r.run_number + 1), "runnummer_gat");', '// gate verwijderd'],
    ["D,H,D onterecht resetten", "waarschuwing-responscontrole.mjs", '(i === 0 && sample.uitkomst === "healthy")', '(sample.uitkomst === "healthy")'],
    ["gezonde marker na mislukte provenance", "waarschuwing-monitor.mjs", 'if (!oordeel.publiceerbaar) compleet = false;', '// eligibility verwijderd'],
    ["afgekapt D,H gezond verklaard", "waarschuwing-responscontrole.mjs", '&& (r.uitkomst !== "healthy" || [1, 3].includes(r.samples.length))', ''],
    ["edge-HIT gezond verklaard", "production-smoke.js", 'assert.equal(waarschuwingen.response.headers.get("x-wiw-edge-cache"),"BYPASS","waarschuwingen-sensor moet met no-cache de edge-routecache omzeilen");', '// cachecontract verwijderd']
  ];
  for (const [naam, b, zoek, vervang, f1Reden] of mutaties) {
    const p = path.join(map, "scripts", b), origineel = fs.readFileSync(p, "utf8");
    assert(origineel.includes(zoek), "mutatie-anker ontbreekt: " + naam);
    fs.writeFileSync(p, origineel.replace(zoek, vervang));
    const r = draai(); fs.writeFileSync(p, origineel);
    assert.notEqual(r.status, 0, "mutatie overleeft: " + naam);
    assert(/AssertionError/.test(r.stdout + r.stderr), "geen betekenisvolle assertie: " + naam + "\n" + r.stdout + r.stderr);
    if (f1Reden) {
      assert.ifError(r.error);
      assert.equal(r.status, 1);
      assert(r.stderr.includes("AssertionError [ERR_ASSERTION]: F1 historische herstelvolgorde: " + f1Reden),
        "F1-mutatie moet falen op de overeenkomstige fixture: " + naam + "\n" + r.stderr);
    }
    console.log("MUTATIE GEVANGEN: " + naam + (f1Reden ? " (" + f1Reden + ")" : ""));
  }
  console.log("AP-2c: 17 negatieve tegenproeven gevangen; 0 live aanvragen.");
  const p32Draai=()=>spawnSync(process.execPath,[path.join(map,"scripts","p32-a-diagnostiek.test.mjs")],
    {encoding:"utf8",timeout:10000,env:{...process.env,RUNNER_TEMP:"",NODE_OPTIONS:""}});
  const p32Basis=p32Draai();assert.equal(p32Basis.status,0,p32Basis.stdout+p32Basis.stderr);
  const p32Mutaties=[
    ["init-teller verliest poging","waarschuwing-historie.mjs","get aantal() { return aantal; }","get aantal() { return 0; }"],
    ["oude epoch geaccepteerd","waarschuwing-monitor.mjs","record.epoch !== EPOCH || ",""],
    ["onafgerond record geaccepteerd","waarschuwing-monitor.mjs","record.afgerond !== true","false"],
    ["ruwe SHA gelekt","production-smoke.js","waargenomen:veiligeSha(gevonden)","waargenomen:gevonden"],
    ["SHA-mismatch niet rood","production-smoke.js","assert.fail(d.code);","/* gate verwijderd */"],
    ["ruwe initfoutcode","waarschuwing-monitor.mjs",'return "INIT_INTERNAL";',"return e.message;"],
    ["dubbele JSON-sleutels toegelaten","waarschuwing-monitor.mjs","tekst === JSON.stringify(record)","true"],
    ["response als geldige metadata geteld","waarschuwing-historie.mjs","ontvangen++;","ontvangen++; geldig++;"],
    ["tegenstrijdige init-telling toegelaten","waarschuwing-monitor.mjs","if (vormen[record.code] && !vormen[record.code].includes(telling)) return false;",""],
    ["attempt niet gebonden","waarschuwing-monitor.mjs","keys.map(k => env[k])",'keys.filter(k => k !== "GITHUB_RUN_ATTEMPT").map(k => env[k])'],
    ["prototypecode buiten enum","waarschuwing-monitor.mjs","Object.hasOwn(codes, e.message)","e.message in codes"]
  ];
  for(const [naam,b,zoek,vervang] of p32Mutaties){
    const p=path.join(map,"scripts",b),origineel=fs.readFileSync(p,"utf8");assert(origineel.includes(zoek),"P32-mutatieanker: "+naam);
    fs.writeFileSync(p,origineel.replace(zoek,vervang));const r=p32Draai();fs.writeFileSync(p,origineel);
    assert.notEqual(r.status,0,"P32-mutatie overleeft: "+naam);assert(/AssertionError/.test(r.stdout+r.stderr),"geen betekenisvolle P32-assertie: "+naam);
    console.log("P32-A MUTATIE GEVANGEN: "+naam);
  }
  console.log("P32-A: 11 negatieve tegenproeven gevangen; 0 live aanvragen.");
  // P32-C (-052): het neutrale scopeantwoord. Iedere essentiële voorwaarde moet door de fixtures worden bewaakt.
  const neutraalMutaties=[
    ["neutraal zonder plaatsSpecifiek-eis","waarschuwing-responscontrole.mjs"," && body.plaatsSpecifiek === false",""],
    ["neutraal ook bij pad geen","waarschuwing-responscontrole.mjs",'(pad === "geen" ? d.nws','(pad === "geen" && !neutraalScope ? d.nws'],
    ["neutraal met willekeurige reden","waarschuwing-responscontrole.mjs",'body.reden === "geen plaats-specifieke dekking"','typeof body.reden === "string"']
  ];
  for(const [naam,b,zoek,vervang] of neutraalMutaties){
    const p=path.join(map,"scripts",b),origineel=fs.readFileSync(p,"utf8");assert(origineel.includes(zoek),"P32-C-mutatieanker: "+naam);
    fs.writeFileSync(p,origineel.replace(zoek,vervang));const r=draai();fs.writeFileSync(p,origineel);
    assert.notEqual(r.status,0,"P32-C-mutatie overleeft: "+naam);assert(/AssertionError/.test(r.stdout+r.stderr),"geen betekenisvolle P32-C-assertie: "+naam);
    console.log("P32-C MUTATIE GEVANGEN: "+naam);
  }
  console.log("P32-C: 3 negatieve tegenproeven op het neutrale scopeantwoord gevangen; 0 live aanvragen.");
} finally { fs.rmSync(map, { recursive: true, force: true }); }

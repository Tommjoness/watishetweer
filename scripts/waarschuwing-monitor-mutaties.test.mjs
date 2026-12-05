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
  "waarschuwing-monitor.mjs", "waarschuwing-responscontrole.test.mjs"];
try {
  for (const dir of ["api", "functions", "lib"]) fs.cpSync(path.join(root, dir), path.join(map, dir), { recursive: true });
  fs.mkdirSync(path.join(map, "scripts"));
  for (const b of bestanden) fs.copyFileSync(path.join(root, "scripts", b), path.join(map, "scripts", b));
  const draai = () => spawnSync(process.execPath, [path.join(map, "scripts", "waarschuwing-responscontrole.test.mjs")],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, RUNNER_TEMP: "", NODE_OPTIONS: "" } });
  const basis = draai(); assert.equal(basis.status, 0, basis.stdout + basis.stderr);
  const mutaties = [
    ["unknown als gezond", "waarschuwing-responscontrole.mjs", 'return { uitkomst: "unknown", code: "diagnostiek_onbekend", cache: "onbekend" };', 'return { uitkomst: "healthy", code: "ok", cache: "onbekend" };'],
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
  for (const [naam, b, zoek, vervang] of mutaties) {
    const p = path.join(map, "scripts", b), origineel = fs.readFileSync(p, "utf8");
    assert(origineel.includes(zoek), "mutatie-anker ontbreekt: " + naam);
    fs.writeFileSync(p, origineel.replace(zoek, vervang));
    const r = draai(); fs.writeFileSync(p, origineel);
    assert.notEqual(r.status, 0, "mutatie overleeft: " + naam);
    assert(/AssertionError/.test(r.stdout + r.stderr), "geen betekenisvolle assertie: " + naam + "\n" + r.stdout + r.stderr);
    console.log("MUTATIE GEVANGEN: " + naam);
  }
  console.log("AP-2c: 10 negatieve tegenproeven gevangen; 0 live aanvragen.");
} finally { fs.rmSync(map, { recursive: true, force: true }); }

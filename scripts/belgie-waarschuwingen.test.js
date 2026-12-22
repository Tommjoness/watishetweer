"use strict";
/*
 * Belgische waarschuwingen per plaats, zonder netwerk en met een echte MeteoAlarm-feed (opgehaald 22 december 2026):
 *   - het KMI geeft bijna elke provincie een NUTS2-code in plaats van een EMMA_ID; ook daarmee hoort een
 *     waarschuwing bij de plaatsen in die provincie en bij geen andere;
 *   - de MeteoAlarm-vormen van België zijn te grof (15-30 punten): Mechelen en Aarlen vielen buiten hun provincie;
 *   - dicht bij een grens, of buiten elke bekende provincie, blijft een waarschuwing onbewezen en valt zij nooit weg;
 *   - de Engelstalige landfeed (terugval) toont in het Nederlands de Nederlandse provincienaam.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { regioBevat, regioNaam } = require("../lib/meteoalarm-gebieden.cjs");
const { uitCap, uitAtom, compacteFeed, eldersSamenvatting } = require("../lib/waarschuwingen.cjs")._intern;
const { alleenPlaatsgebonden } = require("../lib/waarschuwing-scope.cjs");
const lees = n => fs.readFileSync(path.join(__dirname, "fixtures", "belgie-20261222", n), "utf8");

/* 1. Plaatsen in de juiste provincie: [breedte, lengte, NUTS2, EMMA_ID]. */
const PLAATS = {
  Aarlen: [49.683, 5.817, "BE34", "BE001"], Bastenaken: [50.0, 5.715, "BE34", "BE001"], "Marche-en-Famenne": [50.227, 5.344, "BE34", "BE001"],
  Virton: [49.568, 5.532, "BE34", "BE001"], Messancy: [49.592, 5.816, "BE34", "BE001"], Vielsalm: [50.285, 5.915, "BE34", "BE001"],
  Antwerpen: [51.22, 4.40, "BE21", "BE002"], Mechelen: [51.028, 4.48, "BE21", "BE002"], Turnhout: [51.322, 4.944, "BE21", "BE002"], Essen: [51.468, 4.468, "BE21", "BE002"],
  Gent: [51.05, 3.72, "BE23", "BE003"], Aalst: [50.938, 4.04, "BE23", "BE003"], "Sint-Niklaas": [51.165, 4.14, "BE23", "BE003"], Ronse: [50.747, 3.6, "BE23", "BE003"],
  Brussel: [50.85, 4.35, "BE10", "BE004"], Leuven: [50.88, 4.70, "BE24", "BE004"], Diest: [50.984, 5.05, "BE24", "BE004"], Halle: [50.734, 4.235, "BE24", "BE004"],
  Waver: [50.717, 4.61, "BE31", "BE004"], Nijvel: [50.598, 4.328, "BE31", "BE004"],
  Bergen: [50.454, 3.952, "BE32", "BE005"], Charleroi: [50.411, 4.444, "BE32", "BE005"], Doornik: [50.606, 3.388, "BE32", "BE005"], Moeskroen: [50.744, 3.206, "BE32", "BE005"], Komen: [50.765, 3.0, "BE32", "BE005"],
  Namen: [50.467, 4.867, "BE35", "BE006"], Dinant: [50.26, 4.912, "BE35", "BE006"], Couvin: [50.052, 4.495, "BE35", "BE006"],
  Hasselt: [50.93, 5.338, "BE22", "BE007"], Tongeren: [50.781, 5.464, "BE22", "BE007"], Maaseik: [51.095, 5.79, "BE22", "BE007"], Voeren: [50.75, 5.78, "BE22", "BE007"],
  Luik: [50.633, 5.567, "BE33", "BE008"], Verviers: [50.59, 5.862, "BE33", "BE008"], Eupen: [50.63, 6.036, "BE33", "BE008"], "Sankt Vith": [50.28, 6.127, "BE33", "BE008"], Raeren: [50.67, 6.115, "BE33", "BE008"],
  Brugge: [51.21, 3.22, "BE25", "BE009"], Oostende: [51.226, 2.92, "BE25", "BE009"], Knokke: [51.345, 3.287, "BE25", "BE009"], Zeebrugge: [51.33, 3.2, "BE25", "BE009"], Kortrijk: [50.828, 3.265, "BE25", "BE009"], Ieper: [50.851, 2.886, "BE25", "BE009"]
};
const NUTS2 = ["BE10", "BE21", "BE22", "BE23", "BE24", "BE25", "BE31", "BE32", "BE33", "BE34", "BE35"];
const EMMA = ["BE001", "BE002", "BE003", "BE004", "BE005", "BE006", "BE007", "BE008", "BE009"];
for (const [naam, [lat, lon, nuts, emma]] of Object.entries(PLAATS)) {
  for (const [codes, eigen] of [[NUTS2, nuts], [EMMA, emma]]) {
    assert.strictEqual(regioBevat(eigen, lat, lon), true, `${naam} ligt in ${eigen}`);
    for (const code of codes) if (code !== eigen) assert.notStrictEqual(regioBevat(code, lat, lon), true, `${naam} ligt niet in ${code}`);
  }
}

/* 2. Ver weg is bewezen elders; bij een grens en in de enclave Baarle-Hertog blijft het onbewezen. */
assert.strictEqual(regioBevat("BE33", 51.05, 3.72), false, "Gent ligt aantoonbaar niet in Luik");
assert.strictEqual(regioBevat("BE008", 51.05, 3.72), false, "ook niet via de EMMA_ID");
for (const code of NUTS2) assert.strictEqual(regioBevat(code, 51.44, 4.93), null, `Baarle-Hertog ligt in geen bekende vorm: ${code} bewijst niets`);
assert.strictEqual(regioBevat("BE32", ...PLAATS.Ronse.slice(0, 2)), null, "Ronse ligt vlak bij de grens met Henegouwen: onbewezen, niet weggelaten");
assert.strictEqual(regioBevat("BE22", 50.755, 5.08), null, "Landen ligt vlak bij de grens met Limburg: onbewezen, niet weggelaten");
/* Zwijndrecht hoort sinds 2025 bij Oost-Vlaanderen; de vorm legt het nog in Antwerpen. De marge vangt dat op. */
for (const [lat, lon] of [[51.234, 4.342], [51.218, 4.348], [51.238, 4.348], [51.242, 4.342], [50.754, 5.692]]) for (const code of ["BE23", "BE22"])
  if ((code === "BE22") === (lat < 51)) assert.notStrictEqual(regioBevat(code, lat, lon), false, `${lat}, ${lon}: niet bewezen buiten ${code}`);
assert.strictEqual(regioBevat("BE99", 51.05, 3.72), null, "een onbekende provinciecode bewijst niets");
assert.strictEqual(regioBevat("BE33", NaN, 5.5), null, "zonder geldig punt geen uitspraak");
assert.strictEqual(regioBevat("BE801", 51.226, 2.92), true, "de kustvorm van MeteoAlarm blijft gelden");

/* 3. Echte feed, op het moment dat code geel voor mist gold in Luik, Namen en Luxemburg. */
const feed = JSON.parse(lees("feeds-belgium.json")), nu = Date.parse("2026-12-21T09:30:00+01:00");
for (const [soort, bron] of [["volledige feed", feed], ["compacte feed uit de cache", compacteFeed(feed, nu)]]) {
  const voor = (naam, taal = "nl") => uitCap(bron, ...PLAATS[naam].slice(0, 2), nu, taal);
  for (const [naam, gebied] of [["Luik", "Luik"], ["Namen", "Namen"], ["Aarlen", "Luxemburg"], ["Raeren", "Luik"], ["Bastenaken", "Luxemburg"]]) {
    const lijst = voor(naam), hier = lijst.filter(w => w.plaatsSpecifiek);
    assert(hier.length > 0 && hier.every(w => w.gebied === gebied && w.kleur === "geel" && w.titel === "Code geel: mist"), `${soort}: ${naam} krijgt de waarschuwing voor ${gebied}`);
  }
  for (const naam of ["Gent", "Antwerpen", "Brussel", "Mechelen", "Oostende"]) {
    const lijst = voor(naam);
    assert.deepEqual(lijst, [], `${soort}: ${naam} krijgt geen waarschuwing van een andere provincie`);
    const uit = alleenPlaatsgebonden({ bron: "MeteoAlarm belgium", dekking: true, plaatsSpecifiek: true, land: "BE", lijst });
    assert.equal(uit.dekking, true, `${soort}: ${naam} heeft dekking`);
  }
  const baarle = uitCap(bron, 51.44, 4.93, nu, "nl");
  assert(baarle.length > 0 && baarle.every(w => !w.plaatsSpecifiek), `${soort}: in Baarle-Hertog blijft de waarschuwing als onbewezen staan`);
  assert.equal(voor("Luik", "en").find(w => w.plaatsSpecifiek).gebied, "Liège", `${soort}: Engels houdt de Engelse naam`);
}
/* Andere landen: een NUTS2-code zonder Belgische provincie bewijst nog steeds niets. */
{
  const vreemd = JSON.parse(JSON.stringify(feed));
  for (const w of vreemd.warnings) for (const i of w.alert.info) for (const a of i.area) a.geocode = [{ valueName: "NUTS2", value: "FR10" }];
  const lijst = uitCap(vreemd, ...PLAATS.Luik.slice(0, 2), nu, "nl");
  assert(lijst.length > 0 && lijst.every(w => !w.plaatsSpecifiek), "een NUTS2-code van een ander land blijft onbewezen");
}

/* 3b. Eén bericht met meer gebieden. Ronse ligt vlak bij Henegouwen (BE32, onzeker) en ver van Luik (BE33, bewezen elders).
       Zolang geen gebied raakt, wint onzekerheid van "elders"; een gebied dat wel raakt wint altijd. */
const MEER_GEBIEDEN = (() => {
  const code = (areaDesc, valueName, value) => ({ areaDesc, geocode: [{ valueName, value }] });
  const luik = code("Luik", "NUTS2", "BE33"), henegouwen = code("Henegouwen", "NUTS2", "BE32"), eigen = code("Oost-Vlaanderen", "NUTS2", "BE23");
  const vlakElders = { areaDesc: "Vlak elders", polygon: "50.5,5.4 50.5,5.8 50.8,5.8 50.8,5.4 50.5,5.4" }, vlakHier = { areaDesc: "Vlak hier", polygon: "50.7,3.5 50.7,3.7 50.8,3.7 50.8,3.5 50.7,3.5" };
  const cirkelElders = { areaDesc: "Cirkel elders", circle: "50.63,5.57 10" };
  return [
    ["onzeker en elders", [henegouwen, luik], null], ["elders en onzeker", [luik, henegouwen], null],
    ["met EMMA_ID", [code("Luik", "EMMA_ID", "BE008"), code("Henegouwen", "EMMA_ID", "BE005")], null],
    ["polygoon elders en onzekere code", [vlakElders, henegouwen], null], ["onzekere code en polygoon elders", [henegouwen, vlakElders], null],
    ["cirkel elders en onzekere code", [cirkelElders, henegouwen], null],
    ["polygoon elders en onzekere code in één gebied", [{ ...henegouwen, polygon: vlakElders.polygon }], null],
    ["twee codes in één gebied, onzeker en elders", [{ areaDesc: "Beide", geocode: [...henegouwen.geocode, ...luik.geocode] }], null],
    ["polygoon elders en onbekende code", [vlakElders, code("Onbekend", "EMMA_ID", "BE999")], null],
    ["elders en gebied zonder vorm", [luik, { areaDesc: "Naamloos" }], null], ["elders en gebied met alleen een niet te lezen codesoort", [luik, code("Anders", "NUTS3", "BE323")], null],
    ["elders en onleesbare polygoon", [luik, { areaDesc: "Rommel", polygon: "rommel" }], null],
    ["code elders met onleesbare polygoon in één gebied", [{ ...luik, polygon: "rommel" }], null], ["code elders met onleesbare cirkel in één gebied", [{ ...luik, circle: "rommel" }], null],
    ["alles elders", [luik, vlakElders, cirkelElders], false], ["elders met extra codesoort", [{ ...luik, geocode: [...luik.geocode, { valueName: "NUTS3", value: "BE332" }] }], false],
    ["raak na onzeker en elders", [henegouwen, luik, eigen], true], ["raak vóór onzeker", [eigen, henegouwen, luik], true], ["polygoon raakt, code onzeker", [henegouwen, vlakHier], true]
  ];
})();
const berichtMet = area => ({ warnings: [{ alert: { info: [{ language: "nl-BE", event: "Mist", description: "Officiële tekst.", severity: "Moderate", expires: new Date(Date.now() + 36e5).toISOString(),
  parameter: [{ valueName: "awareness_level", value: "2; yellow; Moderate" }, { valueName: "awareness_type", value: "4; Fog" }], area }] } }] });
for (const [naam, area, raak] of MEER_GEBIEDEN) for (const [soort, bron] of [["volledige feed", berichtMet(area)], ["compacte feed", compacteFeed(berichtMet(area))]])
  assert.deepEqual(uitCap(bron, 50.747, 3.6, Date.now(), "nl").map(w => w.plaatsSpecifiek), raak === false ? [] : [raak === true], `${soort}, ${naam}`);

/* 4. Namen in de Engelstalige landfeed (terugval). */
{
  const xml = lees("landfeed-belgium.xml"), begin = Date.parse("2026-12-21T05:00:00Z");
  const namen = taal => [...new Set(uitAtom(xml, begin, taal).map(w => w.gebied))].sort();
  assert.deepEqual(namen("nl"), ["Antwerpen", "Brabant", "Henegouwen", "Limburg", "Luik", "Luxemburg", "Namen", "Oost-Vlaanderen"]);
  assert.deepEqual(namen("en"), ["Antwerp", "Brabant", "East Flanders", "Hainaut", "Limburg", "Liège", "Luxembourg", "Namur"], "Engels behoudt de namen uit de feed");
  assert(eldersSamenvatting(uitAtom(xml, begin, "nl"), "BE").groepen.every(g => !g.gebieden.some(n => /East Flanders|Antwerp$|Hainaut/.test(n))));
}
assert.equal(regioNaam("BE009"), "West-Vlaanderen");
assert.equal(regioNaam("BE33"), "Luik");
assert.equal(regioNaam("NL801"), "Vlissingen", "Nederland ongewijzigd");

/* 5. Dezelfde gevallen door de volledige route (functions/api/waarschuwingen.js) in een eigen proces, zonder netwerk. */
{
  const code = `
    const gevallen = JSON.parse(process.env.GEVALLEN), uit = [], schrijf = console.log; let feed;
    for (const k of ["log", "warn", "error"]) console[k] = () => {};
    globalThis.fetch = async u => /\\/warnings\\/feeds-belgium$/.test(String(u)) ? new Response(JSON.stringify(feed)) : new Response("", { status: 503 });
    const { onRequest } = await import(process.env.ROUTE);
    for (const [i, g] of gevallen.entries()) { feed = g;
      const r = await onRequest({ request: new Request("https://watishetweer.nl/api/waarschuwingen?lat=50.747&lon=" + (3.6 + i * 1e-6).toFixed(6) + "&land=BE"), env: {}, waitUntil() {} }), b = await r.json();
      uit.push([b.dekking, b.lijst.length, Boolean(b.elders)]); }
    schrijf(JSON.stringify(uit)); process.exit(0);`;
  const r = require("child_process").spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8",
    env: { ...process.env, GEVALLEN: JSON.stringify(MEER_GEBIEDEN.map(([, area]) => berichtMet(area))), ROUTE: require("url").pathToFileURL(path.join(__dirname, "..", "functions", "api", "waarschuwingen.js")).href } });
  assert.equal(r.status, 0, r.stderr);
  const uit = JSON.parse(r.stdout);
  MEER_GEBIEDEN.forEach(([naam, , raak], i) => assert.deepEqual(uit[i], raak === true ? [true, 1, false] : raak === false ? [true, 0, false] : [false, 0, true],
    `route, ${naam}: ${raak === null ? "nooit bevestigd \"geen waarschuwing\"" : raak ? "waarschuwing voor deze plaats" : "bewezen elders"}`));
}

console.log("Belgische waarschuwingen: provincie per plaats, grensgevallen onbewezen (ook met meer gebieden per bericht en via de route), Nederlandse namen: geslaagd.");

/* Intrekkingen, vervangen berichten en kleur per bron, via de volledige route. Geen netwerk.
   Betekenis van de velden en de gekozen regels: docs/meteoalarm/berichttypen.md. fixtures/berichttypen-20261222 bevat echte
   MeteoAlarm-berichten van 22 december 2026 (CC BY 4.0), beperkt tot de Duitse, Engelse en Nederlandse tekstblokken. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { onRequest } from "../functions/api/waarschuwingen.js";
import { valideerWaarschuwingDiagnose } from "../lib/waarschuwing-diagnose.mjs";
const require = createRequire(import.meta.url);
const { uitCap, uitAtom, compacteFeed } = require("../lib/waarschuwingen.cjs")._intern;
const lees = n => fs.readFileSync(new URL("./fixtures/berichttypen-20261222/" + n, import.meta.url), "utf8"), ECHT = JSON.parse(lees("berichten.json"));

const NU = Date.parse("2026-12-23T12:00:00Z"); let klok = NU; Date.now = () => klok;
const iso = min => new Date(NU + min * 60000).toISOString().replace(".000Z", "+00:00");
const HIER = { lat: 52.5, lon: 5.5 }, VLAK = "52,5 53,5 53,6 52,6 52,5", AFZENDER = "dienst@voorbeeld";
const NIVEAU = { groen: "1; green; Minor", geel: "2; yellow; Moderate", oranje: "3; orange; Severe", rood: "4; red; Extreme" };
const info = ({ kleur = "geel", ernst = "Moderate", van = -60, tot = 600, actie = ["Monitor"], ...rest } = {}) => ["nl-NL", "en-GB"].map(language => ({ language, event: "Wind", description: "Tekst " + language, severity: ernst, onset: iso(van), expires: iso(tot), responseType: actie,
  parameter: [...(kleur ? [{ valueName: "awareness_level", value: NIVEAU[kleur] }] : []), { valueName: "awareness_type", value: "1; Wind" }], area: [{ areaDesc: "Gebied", polygon: [VLAK] }], ...rest }));
/* Een Alert is om -60 verstuurd, een Update of Cancel om -30. Een verwijzing noemt afzender, identifier en verzendtijd van
   het oude bericht; van en wanneer wijken daar in de foutgevallen van af. Getallen zijn minuten, tekst gaat letterlijk mee. */
const metWaarde = o => Object.fromEntries(Object.entries(o).filter(([, w]) => w !== null)); // null: het veld ontbreekt
const tijd = t => typeof t === "number" ? iso(t) : t;
const cap = (identifier, { type = "Alert", status = "Actual", vervangt = [], sent = type === "Alert" ? -60 : -30, sender = AFZENDER, van = AFZENDER, wanneer = -60, ...i } = {}) => ({ alert: { ...metWaarde({ identifier, sender, sent: tijd(sent), status, msgType: type }),
  ...(vervangt.length ? { references: vervangt.map(v => `${van},${v},${tijd(wanneer)}`).join(" ") } : {}), info: info(i) } });

let teller = 0; // iedere vraag een eigen coördinaat, anders antwoordt de routecache
/* Vraagt de route op. feed: grote MeteoAlarm-feed; atom: landfeed; nws: NWS-features. */
async function vraag({ feed, atom, nws, land = "DE", taal = "", punt = HIER, cache = new Map() }) {
  const oud = { fetch: globalThis.fetch, caches: globalThis.caches, log: console.log }, wacht = []; let opgehaald = 0;
  globalThis.caches = { default: { match: async r => { const h = cache.get(r.url); return h && new Response(h.t, { headers: h.h }); }, put: async (r, a) => { cache.set(r.url, { t: await a.text(), h: [...a.headers] }); } } };
  globalThis.fetch = async u => { opgehaald++; u = String(u);
    if (u.includes("api.weather.gov")) return new Response(JSON.stringify({ features: nws }));
    if (u.includes("/warnings/feeds-")) return feed ? new Response(JSON.stringify({ warnings: feed })) : new Response("", { status: 503 });
    return atom ? new Response(atom) : new Response("", { status: 503 }); };
  console.log = () => {};
  try {
    const q = new URLSearchParams({ lat: (punt.lat + ++teller * 1e-7).toFixed(7), lon: String(punt.lon), land }); if (taal) q.set("taal", taal);
    const r = await onRequest({ request: new Request("https://watishetweer.nl/api/waarschuwingen?" + q), env: {}, waitUntil: b => wacht.push(b) });
    await Promise.all(wacht); const pad = r.headers.get("x-wiw-waarschuwing-pad"), body = await r.json();
    assert.equal(valideerWaarschuwingDiagnose(pad).header, pad); return { body, pad, cache, opgehaald, titels: body.lijst.map(w => w.titel), n: body.lijst.length };
  } finally { Object.assign(globalThis, { fetch: oud.fetch, caches: oud.caches }); console.log = oud.log; }
}
let n = 0, fout = 0;
async function test(naam, f) { klok = NU; try { await f(); n++; } catch (e) { fout++; console.error("FOUT: " + naam + " :: " + String(e.message).split("\n")[0]); } }
/* Zelfde uitkomst via de volledige feed, de compacte feed en de route uit de cache. */
async function kleuren(naam, warnings, verwacht) {
  await test(naam, async () => {
    const volledig = uitCap({ warnings }, HIER.lat, HIER.lon, NU), compact = uitCap(compacteFeed({ warnings }, NU), HIER.lat, HIER.lon, NU);
    assert.deepEqual(volledig.map(w => w.kleur), verwacht, "volledige feed"); assert.deepEqual(compact, volledig, "compacte feed");
    for (const taal of ["", "en"]) { const a = await vraag({ feed: warnings, taal }), b = await vraag({ feed: null, taal, cache: a.cache });
      assert.deepEqual(a.body.lijst.map(w => w.kleur), verwacht, "route"); assert.equal(a.body.dekking, true); assert.match(a.pad, /^compat;/); assert.deepEqual(b.body, a.body, "uit de cache"); assert.match(b.pad, /^feedcache_vers;/); }
  });
}

/* ---------- MeteoAlarm: intrekken en vervangen ---------- */
const a = cap("a"), los = cap("los", { kleur: "oranje" });
await kleuren("gewone Alert blijft", [a], ["geel"]);
await kleuren("Cancel is zelf geen waarschuwing", [cap("c", { type: "Cancel", vervangt: ["x"] })], []);
await kleuren("Cancel verwijdert alleen het bericht waarnaar hij verwijst", [a, los, cap("c", { type: "Cancel", vervangt: ["a"] })], ["oranje"]);
await kleuren("Cancel zonder verwijzing verwijdert niets anders", [a, cap("c", { type: "Cancel" })], ["geel"]);
await kleuren("Update vervangt het oude bericht", [a, los, cap("b", { type: "Update", vervangt: ["a"], kleur: "rood" })], ["oranje", "rood"]);
await kleuren("volgorde in de feed maakt niet uit", [cap("b", { type: "Update", vervangt: ["a"], kleur: "rood" }), a], ["rood"]);
await kleuren("keten van updates: alleen de laatste", [a, cap("b", { type: "Update", vervangt: ["a"], kleur: "oranje", sent: -20 }), { alert: { ...cap("d", { type: "Update", kleur: "rood", sent: -10 }).alert, references: `${AFZENDER},b,${iso(-20)} ${AFZENDER},a,${iso(-60)}` } }], ["rood"]);
await kleuren("één Update vervangt twee berichten", [a, cap("a2"), cap("b", { type: "Update", vervangt: ["a", "a2"], kleur: "oranje" })], ["oranje"]);
await kleuren("groene, al verlopen Update (KNMI, zachte intrekking) haalt het oude bericht weg", [a, los, cap("b", { type: "Update", vervangt: ["a"], kleur: "groen", tot: -31, actie: ["AllClear"], urgency: "Past" })], ["oranje"]);
await kleuren("Update met AllClear die geel blijft (Duitsland) is geen waarschuwing en haalt het oude bericht weg", [a, los, cap("b", { type: "Update", vervangt: ["a"], actie: ["AllClear"] })], ["oranje"]);

/* ---------- niet te snel weghalen ---------- */
await kleuren("Alert met AllClear is tegenstrijdig en blijft staan", [cap("b", { actie: ["AllClear"] })], ["geel"]);
await kleuren("Update met AllClear én een andere actie blijft staan", [cap("b", { type: "Update", vervangt: ["x"], actie: ["AllClear", "Monitor"] })], ["geel"]);
await test("AllClear in maar één taal is tegenstrijdig en blijft staan", async () => {
  const b = cap("b", { type: "Update", vervangt: ["x"] }); b.alert.info[0].responseType = ["AllClear"];
  for (const taal of ["", "en"]) assert.equal((await vraag({ feed: [b], taal })).n, 1);
});
await kleuren("urgency Past alleen is in Europa geen intrekking", [cap("b", { type: "Update", vervangt: ["x"], urgency: "Past" })], ["geel"]);

await test("testhulp: null laat een veld echt weg", () => assert.deepEqual(Object.keys(cap("a", { sender: null, sent: null, status: null, type: null }).alert), ["identifier", "info"]));
/* ---------- identiteit en tijd van een verwijzing ---------- */
/* Verdringen mag alleen als afzender (drie keer), identifier en verzendtijd kloppen. Ieder geval als Update en als Cancel. */
const VERWIJZING = {
  "Update van een andere afzender": { sender: "iemand@anders" }, "verwijzing naar een andere afzender": { van: "iemand@anders" }, "beide van een andere afzender dan het oude bericht": { sender: "iemand@anders", van: "iemand@anders" },
  "eigen afzender ontbreekt": { sender: null }, "afzender in de verwijzing ontbreekt": { van: "" }, "eigen afzender is leeg": { sender: " " },
  "eigen verzendtijd ongeldig": { sent: "gisteren" }, "eigen verzendtijd ontbreekt": { sent: null }, "eigen verzendtijd zonder tijdzone": { sent: "2026-12-23T11:30:00" }, "eigen verzendtijd bestaat niet": { sent: "2026-12-32T11:30:00+00:00" },
  "eigen verzendtijd in de toekomst": { sent: 60 }, "ouder dan het bericht waarnaar het verwijst": { sent: -61 },
  "tijd in de verwijzing wijkt af": { wanneer: -59 }, "tijd in de verwijzing ongeldig": { wanneer: "gisteren" }, "tijd in de verwijzing zonder tijdzone": { wanneer: "2026-12-23T11:00:00" }, "tijd in de verwijzing ontbreekt": { wanneer: "" },
  "status ontbreekt": { status: null }, "status onbekend": { status: "Nieuw" }, "status Test": { status: "Test" }
};
for (const [naam, afwijking] of Object.entries(VERWIJZING)) {
  const getoond = afwijking.status === "Test" ? ["geel"] : ["geel", "oranje"];
  await kleuren("Update verdringt niet: " + naam, [a, cap("b", { type: "Update", vervangt: ["a"], kleur: "oranje", ...afwijking })], getoond);
  await kleuren("Cancel verdringt niet: " + naam, [a, cap("b", { type: "Cancel", vervangt: ["a"], ...afwijking })], ["geel"]);
}
for (const [naam, ref] of [["alleen een identifier", "a"], ["zonder tijd", `${AFZENDER},a`], ["vier delen", `${AFZENDER},a,extra,${iso(-60)}`], ["andere hoofdletters in de identifier", `${AFZENDER},A,${iso(-60)}`], ["leeg", ""]])
  await kleuren("onvolledige verwijzing verdringt niet: " + naam, [a, { alert: { ...cap("c", { type: "Cancel" }).alert, references: ref } }], ["geel"]);
for (const [naam, oud] of [["afzender", { sender: null }], ["verzendtijd", { sent: null }], ["geldige verzendtijd", { sent: "gisteren" }]]) await kleuren("oud bericht zonder " + naam + " blijft staan", [cap("a", oud), cap("c", { type: "Cancel", vervangt: ["a"] })], ["geel"]);
await test("oud bericht zonder identifier blijft staan", async () => { const o = cap("a"); delete o.alert.identifier; assert.equal((await vraag({ feed: [o, cap("c", { type: "Cancel", vervangt: ["undefined", ""] })] })).n, 1); });
await test("bericht zonder eigen identifier verdringt niet", async () => { const c = cap("c", { type: "Cancel", vervangt: ["a"] }); delete c.alert.identifier; assert.equal((await vraag({ feed: [a, c] })).n, 1); });
/* Dat moet juist wel werken. */
await kleuren("zelfde moment in een andere tijdzone is dezelfde tijd", [a, cap("c", { type: "Cancel", vervangt: ["a"], wanneer: "2026-12-23T12:00:00+01:00" })], []);
await kleuren("hoofdletters en spaties in de afzender maken niet uit", [a, cap("c", { type: "Cancel", vervangt: ["a"], sender: " Dienst@Voorbeeld ", van: "DIENST@voorbeeld" })], []);
await kleuren("meerdere verwijzingen, één fout: alleen de juiste telt", [a, cap("a2", { kleur: "oranje" }), { alert: { ...cap("c", { type: "Cancel" }).alert, references: `${AFZENDER},a,${iso(-60)}\n  ${AFZENDER},a2,${iso(-5)}` } }], ["oranje"]);
await kleuren("België: Update houdt de verzendtijd van het oude bericht", [a, cap("b", { type: "Update", vervangt: ["a"], kleur: "groen", sent: -60 })], []);
await kleuren("een kleine klokafwijking van de bron is toegestaan", [a, cap("c", { type: "Cancel", vervangt: ["a"], sent: 3 })], []);
await kleuren("twee berichten met dezelfde tijd die naar elkaar verwijzen blijven allebei", [cap("a", { type: "Update", vervangt: ["b"], sent: -60 }), cap("b", { type: "Update", vervangt: ["a"], kleur: "oranje", sent: -60 })], ["geel", "oranje"]);
await kleuren("kring van drie met dezelfde tijd: allemaal blijven", [cap("a", { type: "Update", vervangt: ["b"], sent: -60 }), cap("b", { type: "Update", vervangt: ["c"], kleur: "oranje", sent: -60 }), cap("c", { type: "Update", vervangt: ["a"], kleur: "rood", sent: -60 })], ["geel", "oranje", "rood"]);
await kleuren("keten met dezelfde tijd zonder kring: alleen de laatste", [a, cap("b", { type: "Update", vervangt: ["a"], kleur: "oranje", sent: -60 }), cap("c", { type: "Update", vervangt: ["b"], kleur: "rood", sent: -60 })], ["rood"]);
await kleuren("bericht dat naar zichzelf verwijst blijft staan", [cap("a", { type: "Update", vervangt: ["a"], sent: -60 })], ["geel"]);
await kleuren("Alert met een verwijzing vervangt niets", [a, cap("b", { vervangt: ["a"], kleur: "oranje" })], ["geel", "oranje"]);
await kleuren("verwijzing naar een onbekend bericht heeft geen gevolg", [a, cap("b", { type: "Update", vervangt: ["weg"], kleur: "oranje" })], ["geel", "oranje"]);
await test("onbruikbare Update verdringt een bruikbare waarschuwing niet", async () => {
  for (const kapot of [{ info: [] }, { info: undefined }, { info: [{ language: "nl-NL" }] }]) { const b = cap("b", { type: "Update", vervangt: ["a"] }); Object.assign(b.alert, kapot); assert.equal((await vraag({ feed: [a, b] })).n, 1, JSON.stringify(kapot)); }
});
await kleuren("onbekend of ontbrekend berichttype blijft zichtbaar", [cap("a", { type: "Nieuw" }), cap("b", { type: null, kleur: "oranje" })], ["geel", "oranje"]);

/* ---------- status ---------- */
for (const status of ["Test", "Exercise", "System", "Draft"]) await kleuren(`status ${status} is geen waarschuwing en trekt niets in`, [a, cap("t", { status, kleur: "rood" }), cap("tc", { status, type: "Cancel", vervangt: ["a"] })], ["geel"]);
await kleuren("ontbrekende, lege en onbekende status blijven zichtbaar", [cap("a", { status: null }), cap("b", { status: "", kleur: "oranje" }), cap("c", { status: "Nieuw", kleur: "rood" })], ["geel", "oranje", "rood"]);
for (const type of ["Ack", "Error"]) await kleuren(`${type} is een bericht tussen systemen en trekt niets in`, [a, cap("s", { type, vervangt: ["a"], kleur: "rood" })], ["geel"]);

/* ---------- kleur ---------- */
await test("kaartkleur volgt awareness_level, ook als severity anders is", async () => {
  for (const [kleur, ernst] of [["geel", "Minor"], ["geel", "Severe"], ["oranje", "Moderate"], ["oranje", "Extreme"], ["rood", "Severe"]]) {
    const { body } = await vraag({ feed: [cap("a", { kleur, ernst })] }); assert.deepEqual([body.lijst[0].titel, body.lijst[0].niveau, body.lijst[0].kleur], [`Code ${kleur}: wind`, kleur, kleur], kleur + "/" + ernst);
  }
});
await test("zonder awareness_level blijft severity de kleur bepalen", async () => {
  for (const [ernst, niveau] of [["Moderate", "geel"], ["Severe", "oranje"], ["Extreme", "rood"]]) assert.equal((await vraag({ feed: [cap("a", { kleur: null, ernst })] })).body.lijst[0].niveau, niveau);
});

/* ---------- echte berichten ---------- */
const tijdens = b => Math.max(Date.parse(b.sent), Date.parse(b.info[0].onset)) + 1000;
await test("Duitsland: oranje met severity Moderate wordt een oranje kaart", async () => {
  const b = ECHT["duitsland-oranje-moderate"]; assert.equal(b.info[0].severity, "Moderate"); klok = tijdens(b);
  const w = (await vraag({ feed: [{ alert: b }], punt: { lat: 47.55, lon: 7.65 }, taal: "en" })).body.lijst; assert.deepEqual(w.map(x => [x.titel, x.niveau]), [["Code oranje: wind", "oranje"]]);
});
await test("Duitsland: echte opheffing houdt kleur geel en is toch geen waarschuwing, ook niet als hij langer geldig zou zijn", () => {
  const b = structuredClone(ECHT["duitsland-opheffing-geel"]); for (const i of b.info) i.expires = "2026-12-18T00:00:00+01:00";
  const nu = Date.parse(b.sent) + 60000, oud = structuredClone(ECHT["duitsland-oranje-moderate"]), [, , verzonden] = b.references.split(/\s+/)[0].split(","); assert.match(b.info[0].parameter.find(p => p.valueName === "awareness_level").value, /^2/);
  const [, id] = b.references.split(/\s+/)[0].split(","); Object.assign(oud, { identifier: id, sent: verzonden }); for (const i of oud.info) Object.assign(i, { onset: "2026-12-15T18:52:00+01:00", expires: "2026-12-18T00:00:00+01:00" });
  const toon = l => uitCap({ warnings: l.map(alert => ({ alert })) }, 47.55, 7.65, nu, "en").length; assert.deepEqual([toon([oud]), toon([oud, b]), toon([b])], [1, 0, 0]);
});
for (const naam of ["knmi-opheffing-groen", "spanje-opheffing-groen", "belgie-opheffing-groen"]) await test("echte opheffing haalt alleen het genoemde bericht weg: " + naam, () => {
  const b = ECHT[naam], [afz, id, verzonden] = b.references.split(/\s+/)[0].split(","), nu = Date.parse(b.sent) + 60000, op = t => new Date(nu + t * 60000).toISOString();
  const oud = i => { const c = cap(i, { sender: afz }); c.alert.sent = verzonden; for (const x of c.alert.info) Object.assign(x, { onset: op(-400), expires: op(400) }); return c; };
  const toon = l => uitCap({ warnings: l }, HIER.lat, HIER.lon, nu).length; assert.deepEqual([toon([oud(id)]), toon([oud(id), { alert: b }]), toon([oud(id), oud("ander"), { alert: b }])], [1, 0, 1]);
});

/* ---------- landfeed als terugval (andere landen) ---------- */
const item = (titel, { type = "Alert", status = "Actual" } = {}) => `<entry><cap:areaDesc>Namur</cap:areaDesc><cap:onset>${iso(-60)}</cap:onset><cap:expires>${iso(600)}</cap:expires><cap:message_type>${type}</cap:message_type><cap:status>${status}</cap:status><title>${titel}</title></entry>`;
const atom = (...items) => `<feed xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">${items.join("")}</feed>`, GEEL = item("Yellow Fog Warning issued for Belgium - Namur");
await test("België: echte groene berichten in de landfeed zijn geen waarschuwing", async () => {
  const x = lees("landfeed-belgie-groen.xml"); klok = Date.parse("2026-12-21T05:00:00Z"); assert.equal((x.match(/<title>Green/g) || []).length, 2);
  const v = await vraag({ atom: x, land: "BE" }); assert.deepEqual([v.body.dekking, v.n, v.body.reden, v.body.elders], [true, 0, undefined, undefined]); assert.match(v.pad, /^atom;/);
});
await test("landfeed: groen, intrekking en test vallen weg, de gele melding blijft genoemd", async () => {
  const v = await vraag({ atom: atom(item("Green Fog Warning issued for Belgium - Luxembourg"), item("Red Wind Warning issued for Belgium - Namur", { type: "Cancel" }), item("Red Wind Warning issued for Belgium - Namur", { status: "Test" }), GEEL), land: "BE" });
  assert.equal(v.body.dekking, false); assert.deepEqual(v.body.elders.groepen.map(g => [g.kleur, g.type]), [["geel", "mist"]]);
});
await test("landfeed: Update, onbekend type en onbekende titel blijven zichtbaar", () => {
  assert.equal(uitAtom(atom(item("Yellow Fog Warning issued for Belgium - Namur", { type: "Update" }), item("Yellow Fog Warning issued for Belgium - Namur", { type: "Nieuw" }), item("Greenland storm")), NU).length, 3);
});

/* ---------- NWS ---------- */
const nws = (id, o = {}) => ({ properties: { id, identifier: undefined, sender: "w-nws.webmaster@noaa.gov", sent: iso(o.messageType === "Update" || o.messageType === "Cancel" ? -30 : -90), status: "Actual", messageType: "Alert", event: "Winter Storm Warning", severity: "Severe", urgency: "Expected", onset: iso(-60), expires: iso(300), ends: iso(600), references: [], ...o } });
const naar = (...ids) => ids.map(i => ({ "@id": "https://api.weather.gov/alerts/" + i, identifier: i, sender: "w-nws.webmaster@noaa.gov", sent: iso(-90) })), vtec = (...c) => ({ VTEC: c.map(x => `/O.${x}.KIWX.WS.A.0008.000000T0000Z-251111T0000Z/`) });
const vs = async (naam, F, verwacht) => test("NWS: " + naam, async () => { for (const taal of ["", "en"]) { const v = await vraag({ nws: F, land: "US", taal, punt: { lat: 41.68, lon: -86.25 } }); assert.deepEqual(v.titels, verwacht); assert.equal(v.body.dekking, true); assert.match(v.pad, /^nws;/); } });
const W = "Winter Storm Warning", K = "Winter Storm Watch";
await vs("Watch die is opgewaardeerd (Past, UPG) verdwijnt, de Warning blijft", [nws("k", { event: K, urgency: "Past", parameters: vtec("UPG") }), nws("w")], [W]);
await vs("beëindigd voor deze plaats (Past, CAN)", [nws("k", { event: K, urgency: "Past", parameters: vtec("CAN") })], []);
await vs("Past zonder VTEC is beëindigd", [nws("k", { event: K, urgency: "Past" })], []);
await vs("EXP is nog van kracht tot het einde", [nws("k", { urgency: "Past", parameters: vtec("EXP"), ends: iso(20) })], [W]);
await vs("EXP na het einde is voorbij", [nws("k", { urgency: "Past", parameters: vtec("EXP"), ends: iso(-5) })], []);
await vs("Past met een code die nog loopt is tegenstrijdig en blijft staan", [nws("k", { urgency: "Past", parameters: vtec("UPG", "CON") })], [W]);
await vs("Past met een onleesbare code blijft staan", [nws("k", { urgency: "Past", parameters: { VTEC: ["onbekend"] } })], [W]);
await vs("CAN zonder Past is tegenstrijdig en blijft staan", [nws("k", { parameters: vtec("CAN") })], [W]);
await vs("Cancel is geen waarschuwing en haalt alleen het genoemde bericht weg", [nws("a"), nws("b", { event: K }), nws("c", { messageType: "Cancel", references: naar("a") })], [K]);
await vs("Update vervangt het oude bericht dat nog in het antwoord staat", [nws("a", { event: K }), nws("b", { messageType: "Update", references: naar("a") })], [W]);
await vs("Update verwijst via expiredReferences", [nws("a", { event: K }), nws("b", { messageType: "Update", parameters: { expiredReferences: [`w-nws.webmaster@noaa.gov,a,${iso(-90)}`] } })], [W]);
for (const [naam, eigen, ref] of [["Update van een andere afzender", { sender: "iemand@anders" }], ["verwijzing naar een andere afzender", {}, { sender: "iemand@anders" }], ["afzender ontbreekt in de verwijzing", {}, { sender: undefined }], ["eigen afzender ontbreekt", { sender: undefined }],
  ["eigen verzendtijd ongeldig", { sent: "gisteren" }], ["eigen verzendtijd ontbreekt", { sent: undefined }], ["eigen verzendtijd in de toekomst", { sent: iso(60) }], ["ouder dan het oude bericht", { sent: iso(-91) }],
  ["tijd in de verwijzing wijkt af", {}, { sent: iso(-89) }], ["tijd in de verwijzing ontbreekt", {}, { sent: undefined }], ["tijd in de verwijzing zonder tijdzone", {}, { sent: "2026-12-23T10:30:00" }], ["identifier wijkt af", {}, { identifier: "x" }], ["status onbekend", { status: "Nieuw" }], ["status ontbreekt", { status: undefined }]]) {
  await vs("Update verdringt niet: " + naam, [nws("a", { event: K }), nws("b", { messageType: "Update", references: [{ ...naar("a")[0], ...ref }], ...eigen })], [K, W]);
  await vs("Cancel verdringt niet: " + naam, [nws("a", { event: K }), nws("b", { messageType: "Cancel", references: [{ ...naar("a")[0], ...ref }], ...eigen })], [K]);
}
await vs("expiredReferences met een andere tijd telt niet", [nws("a", { event: K }), nws("b", { messageType: "Update", parameters: { expiredReferences: [`w-nws.webmaster@noaa.gov,a,${iso(-80)}`] } })], [K, W]);
await vs("onbekende status blijft zichtbaar", [nws("a", { status: "Nieuw" })], [W]);
await vs("onbruikbare Update verdringt niets", [nws("a"), nws("b", { messageType: "Update", event: "", headline: "", references: naar("a") })], [W]);
await vs("Test trekt niets in", [nws("a"), nws("t", { status: "Test", messageType: "Cancel", references: naar("a") })], [W]);
await vs("ontbrekende velden: blijft zichtbaar", [nws("a", { messageType: undefined, urgency: undefined, references: undefined, parameters: undefined, id: undefined })], [W]);
await test("NWS: kleur en ernst ongewijzigd", async () => { const [w] = (await vraag({ nws: [nws("a")], land: "US", punt: { lat: 41.68, lon: -86.25 } })).body.lijst; assert.deepEqual([w.niveau, w.niveauIsOfficieel, w.bronErnst, w.ernstNl], ["oranje", false, "Severe", w.ernstNl]); });

/* ---------- cache ---------- */
await test("ingetrokken bericht komt niet terug uit de cache; na verversing geldt de nieuwe feed", async () => {
  const eerst = await vraag({ feed: [a] }); assert.equal(eerst.n, 1); klok += 6 * 60000;
  const oud = await vraag({ feed: [a, cap("c", { type: "Cancel", vervangt: ["a"], sent: 0 }), cap("d", { type: "Cancel", vervangt: ["los"], wanneer: -59 }), los], cache: eerst.cache }); assert.match(oud.pad, /^feedcache_stale;/); assert.equal(oud.n, 1, "bestaand gedrag: één keer de vorige kopie, terwijl de nieuwe wordt opgehaald");
  const nieuw = await vraag({ feed: null, cache: eerst.cache }); assert.match(nieuw.pad, /^feedcache_vers;/); assert.deepEqual(nieuw.body.lijst.map(w => w.kleur), ["oranje"], "juiste intrekking verwerkt, onjuiste genegeerd");
});

console.log(`Berichttypen: ${n} controles geslaagd${fout ? ", " + fout + " mislukt" : ""} (intrekkingen, vervangen berichten, status, kleur, landfeed, NWS en cache).`);
if (fout) process.exit(1);

/* Landfeed plus afzonderlijke CAP-berichten (Nederland): volledige bestaande route (functions/api, edge-cache,
   API-laag, handler, plaatsfilter, diagnosegrens, P35-classificatie) met nagebootste antwoorden. Geen netwerk.
   De fixtures zijn echte MeteoAlarm-antwoorden van 22 december 2026 (CC BY 4.0); zie docs/meteoalarm/landfeed-proef.md. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { ongeldigeFeeds } from "./fixtures/ongeldige-xml.mjs";
import { onRequest } from "../functions/api/waarschuwingen.js";
import { valideerWaarschuwingDiagnose } from "../lib/waarschuwing-diagnose.mjs";
import { classificeer, valideerResultaat, EPOCH } from "./waarschuwing-responscontrole.mjs";

const require = createRequire(import.meta.url);
const L = require("../lib/landfeed-meldingen.cjs");
const { uitCap, compacteFeed } = require("../lib/waarschuwingen.cjs")._intern;
const fixture = n => fs.readFileSync(new URL("./fixtures/landfeed-20261222/" + n, import.meta.url), "utf8");

/* Vaste klok: vlak na de echte landfeed van 22 december, 06:10 UTC. Timers lopen gewoon door. */
const START = Date.parse("2026-12-22T06:13:00Z");
let klok = START - performance.now();
Date.now = () => Math.round(performance.now() + klok);
const iso = min => new Date(START + min * 60000).toISOString().replace(".000Z", "+00:00");
const stil = { log: console.log, warn: console.warn, error: console.error };
const BASIS = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands";
const ATOM = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-netherlands";
const ALMERE = { lat: 52.35, lon: 5.26 }, GRONINGEN = { lat: 53.22, lon: 6.57 }, ZEE = { lat: 51.6, lon: 3.2 };

/* ---------- synthetische meldingen in exact de vorm van de echte ---------- */
const vlak = (z, w, n, o) => `${z},${w} ${z},${o} ${n},${o} ${n},${w} ${z},${w}`;
const BIJ = { almere: vlak(52.2, 5.0, 52.5, 5.5), groningen: vlak(53.0, 6.2, 53.4, 7.0), zee: vlak(51.4, 2.9, 51.8, 3.4) };
const uuid = n => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const KLEUR = { 2: ["Yellow", "yellow", "Moderate"], 3: ["Orange", "orange", "Severe"], 4: ["Red", "red", "Extreme"] };
const SOORT = { 1: "Wind", 2: "Snow-ice", 4: "Fog" };
function melding(n, { niveau = 2, soort = 1, gebieden = [BIJ.almere], emma = "NL801", van = -60, tot = 600, type = "Alert", status = "Actual", vervangt = [], id = `2.49.0.0.528.0.NL.20261222.${uuid(n)}_1` } = {}) {
  const [K, k, ernst] = KLEUR[niveau], link = `${BASIS}/${uuid(n)}`;
  const area = (naam, g) => `<area><areaDesc>${naam}</areaDesc>${g ? `<polygon>${g}</polygon>` : ""}${emma && !g ? `<geocode><valueName>EMMA_ID</valueName><value>${emma}</value></geocode>` : ""}</area>`;
  const info = (taal, tekst) => `<info><language>${taal}</language><category>Met</category><event>${SOORT[soort]}</event><urgency>Expected</urgency><severity>${ernst}</severity><certainty>Observed</certainty><onset>${iso(van)}</onset><expires>${iso(tot)}</expires><headline>${tekst} ${n}</headline><description>${tekst} &amp; meer ${n}.</description><instruction></instruction>`
    + `<parameter><valueName>awareness_level</valueName><value>${niveau}; ${k}; ${ernst}</value></parameter><parameter><valueName>awareness_type</valueName><value>${soort}; ${SOORT[soort]}</value></parameter>${gebieden.map((g, i) => area("Gebied " + n + "." + i, g)).join("")}</info>`;
  const xml = `<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${id}</identifier><sender>noreply@knmi.nl</sender><sent>${iso(-60)}</sent><status>${status}</status><msgType>${type}</msgType><scope>Public</scope>`
    + `${vervangt.length ? `<references>${vervangt.map(v => `noreply@knmi.nl,${v},${iso(-60)}`).join(" ")}</references>` : ""}${info("en-GB", "English text") + info("nl-NL", "Nederlandse tekst")}</alert>`;
  const items = gebieden.map((g, i) => `<entry><id>${link}?index_area=${i}</id><updated>${iso(-60)}</updated><cap:areaDesc>Gebied ${n}.${i}</cap:areaDesc><cap:expires>${iso(tot)}</cap:expires><cap:message_type>${type}</cap:message_type><cap:status>${status}</cap:status><cap:identifier>${id}</cap:identifier><link type="application/cap+xml" href="${link}"/><title>${K} ${SOORT[soort]} Warning issued for The Netherlands - Gebied ${n}.${i}</title></entry>`).join("");
  return { n, id, link, xml, items };
}
const landfeed = (meldingen, { updated = iso(-3), id = "tag:meteoalarm.org,2021-02-19:NL", einde = "</feed>" } = {}) =>
  `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">${id ? `<id>${id}</id>` : ""}<title>MeteoAlarm</title><author><name>meteoalarm.org</name></author>${updated ? `<updated>${updated}</updated>` : ""}${meldingen.map(m => m.items).join("")}${einde}`;

/* ---------- nagebootste bron ---------- */
const wacht = (ms, signal) => new Promise((klaar, nee) => { const t = setTimeout(klaar, ms); signal?.addEventListener("abort", () => { clearTimeout(t); nee(signal.reason); }, { once: true }); });
const ok = t => new Response(t);
/* De grote feed zoals nu: snelle headers met content-length 37 MB, body die niet op tijd binnen is. */
const TE_GROOT = async signal => { await wacht(500, signal); return { ok: true, status: 200, headers: new Headers({ "content-length": "36711788" }), text: () => wacht(60000, signal) }; };
let teller = 0;
async function vraag({ punt = ALMERE, land = "NL", taal = "", compat = () => new Response("", { status: 503 }), feed = "", bericht = {}, meldingen = [], atom, cache = new Map(), rust = false } = {}) {
  const urls = [], achtergrond = [], logs = [], oud = { fetch: globalThis.fetch, caches: globalThis.caches };
  let tegelijk = 0, piek = 0, atomBeurt = 0;
  const bron = new Map(meldingen.map(m => [m.link, m.xml]));
  globalThis.caches = { default: { match: async r => { const h = cache.get(r.url); return h && new Response(h.t, { headers: h.h }); }, put: async (r, a) => { cache.set(r.url, { t: await a.text(), h: [...a.headers] }); } } };
  globalThis.fetch = async (url, { signal } = {}) => {
    const u = String(url); urls.push(u); tegelijk++; piek = Math.max(piek, tegelijk);
    try {
      if (/\/warnings\/feeds-[a-z-]+$/.test(u)) return await compat(signal);
      if (u.includes("legacy-atom")) return atom ? await atom(signal, ++atomBeurt) : ok(feed);
      if (bericht[u]) return await bericht[u](signal);
      if (bericht.alle) return await bericht.alle(signal, bron.get(u));
      return bron.has(u) ? ok(bron.get(u)) : new Response("", { status: 404 });
    } finally { tegelijk--; }
  };
  for (const k of Object.keys(stil)) console[k] = (...a) => logs.push(...a);
  const start = performance.now();
  try {
    const q = new URLSearchParams({ lat: (punt.lat + ++teller * 1e-7).toFixed(7), lon: String(punt.lon), land }); if (taal) q.set("taal", taal);
    const r = await onRequest({ request: new Request("https://watishetweer.nl/api/waarschuwingen?" + q), env: {}, waitUntil: b => achtergrond.push(Promise.resolve(b).catch(() => {})) });
    const ms = Math.round(performance.now() - start), text = await r.text(), pad = r.headers.get("x-wiw-waarschuwing-pad");
    if (rust) await Promise.all(achtergrond);
    assert.equal(valideerWaarschuwingDiagnose(pad).header, pad, "bestaande diagnosegrens laat de header ongewijzigd door: " + pad);
    const los = urls.filter(u => /feeds-netherlands\/./.test(u));
    return { r, text, body: JSON.parse(text), pad, urls, los, ms, piek, cache, log: logs.filter(l => l && l.soort === "losse_meldingen").map(l => l.uitkomst), ttl: r.headers.get("cloudflare-cdn-cache-control") };
  } finally { Object.assign(globalThis, oud); Object.assign(console, stil); }
}
const p35 = v => classificeer({ response: v.r, text: v.text }, () => {});
const geldigSample = s => valideerResultaat({ epoch: EPOCH, compleet: true, uitkomst: "upstream", gemetenOp: Date.now(), waarschuwing: true, samples: [s, s, s] });
const bevestigtGeen = v => v.body.dekking === true && v.body.lijst.length === 0;
let geslaagd = 0;
const levend = setInterval(() => {}, 1000);
async function test(naam, f) { try { await f(); geslaagd++; } catch (e) { stil.error("FOUT: " + naam); throw e; } }

/* ---------- echte berichten ---------- */
await test("echt bericht: losse XML geeft op elk punt hetzelfde als de grote feed", () => {
  const los = L.capNaarAlert(fixture("cap-520b0b00.xml")), groot = JSON.parse(fixture("groot-520b0b00.json")), nu = Date.now();
  assert.deepEqual(compacteFeed({ warnings: [{ alert: los }] }, nu), compacteFeed(groot, nu));
  let raak = 0;
  for (let lat = 50.7; lat < 53.7; lat += 0.1) for (let lon = 2.3; lon < 7.3; lon += 0.1) for (const t of ["nl", "en"]) {
    const a = uitCap({ warnings: [{ alert: los }] }, lat, lon, nu, t); raak += a.length; assert.deepEqual(a, uitCap(groot, lat, lon, nu, t));
  }
  assert(raak > 0);
});
const ECHT = { feed: fixture("landfeed-0610.xml"), bericht: { [BASIS + "/520b0b00-db73-44a4-99cc-b8687afda283"]: () => ok(fixture("cap-520b0b00.xml")) } };
await test("echte landfeed van 06:10: Vlissingen heeft de waarschuwing, Almere bewezen niet", async () => {
  const zee = await vraag({ ...ECHT, punt: ZEE }), [k] = zee.body.lijst;
  assert.deepEqual([zee.body.lijst.length, k.titel, k.taal, k.gebied, k.plaatsSpecifiek], [1, "Code geel: wind", "nl-NL", "Vlissingen", true]);
  assert(k.tekst.includes("Deze weersituatie is nog onzeker"));
  assert.equal(zee.body.onvolledig, undefined, "volledige set: geen voorbehoud");
  const almere = await vraag(ECHT); assert(bevestigtGeen(almere)); assert.equal(almere.body.elders, undefined);
  assert.deepEqual([almere.urls.length, almere.los.length, almere.log], [3, 1, ["volledig_1_van_1"]]);
  assert.equal((await vraag({ ...ECHT, punt: ZEE, taal: "en" })).body.lijst[0].taal, "en-GB");
});
await test("echte landfeed van 00:02: acht items zijn vier berichten; drie zijn weg, dus geen bevestiging", async () => {
  const f = L.leesLandfeed(fixture("landfeed-0002.xml"), "netherlands", "NL", Date.parse("2026-12-22T00:05:00Z"));
  assert.deepEqual([f.volledig, f.meldingen.length, f.meldingen.flatMap(m => m.items).length, f.los.length], [true, 4, 8, 0]);
  const v = await vraag({ feed: fixture("landfeed-0002.xml").replace("2026-12-22T00:02:41.893243Z", iso(-3)), bericht: { [BASIS + "/6c0f6e22-302a-4262-abe4-448648192e42"]: () => ok(fixture("cap-6c0f6e22.xml")) } });
  assert(!bevestigtGeen(v)); assert.equal(v.body.reden, "geen plaats-specifieke dekking"); assert(v.log[0].startsWith("deels_1_van_4"), v.log[0]);
});
await test("echte lege landfeed heeft land-ID, tijdstempel en afsluiting", () => {
  const f = L.leesLandfeed(fixture("landfeed-leeg-malta.xml"), "malta", "MT", START); assert.deepEqual([f.volledig, f.meldingen.length], [true, 0]);
  assert.equal(L.leesLandfeed(fixture("landfeed-leeg-malta.xml"), "netherlands", "NL", START).volledig, false, "feed van een ander land bewijst niets");
});

/* ---------- bericht en landfeed spreken elkaar tegen ---------- */
/* De site toont per taal één tekstblok. Wat alleen in een ander blok staat, of afwijkt van de landfeed, mag nooit
   als "geldt hier niet" wegvallen: dan is het bericht niet te bepalen. */
const TEGENSTRIJDIG = {
  "tweede Nederlands blok voor een ander gebied": m => { const [en, nl] = m.xml.match(/<info>[\s\S]*?<\/info>/g); return m.xml.replace(nl, nl.replace(BIJ.almere, BIJ.zee) + nl); },
  "Nederlands blok noemt een ander gebied dan het Engelse": m => { const [, nl] = m.xml.match(/<info>[\s\S]*?<\/info>/g); return m.xml.replace(nl, nl.replace(BIJ.almere, BIJ.zee)); },
  "bericht groen, landfeed geel": m => m.xml.replaceAll("2; yellow; Moderate", "1; green; Minor"),
  "alleen het Nederlandse blok groen": m => { const [, nl] = m.xml.match(/<info>[\s\S]*?<\/info>/g); return m.xml.replace(nl, nl.replace("2; yellow; Moderate", "1; green; Minor")); },
  "bericht al verlopen, landfeed nog geldig": m => m.xml.replaceAll(iso(600), iso(-5)),
  "alleen het Nederlandse blok verlopen": m => { const [, nl] = m.xml.match(/<info>[\s\S]*?<\/info>/g); return m.xml.replace(nl, nl.replace(iso(600), iso(-5))); },
  "alleen het Nederlandse blok gaat later in": m => { const [, nl] = m.xml.match(/<info>[\s\S]*?<\/info>/g); return m.xml.replace(nl, nl.replace(iso(-60), iso(120))); },
  "gebied uit de landfeed ontbreekt in het bericht": m => m.xml.replaceAll("Gebied 1.0", "Heel ander gebied").replaceAll(BIJ.almere, BIJ.zee),
  "bericht is een test, landfeed niet": m => m.xml.replace("<status>Actual<", "<status>Test<"),
  "bericht is een intrekking, landfeed niet": m => m.xml.replace("<msgType>Alert<", "<msgType>Cancel<")
};
for (const [naam, maak] of Object.entries(TEGENSTRIJDIG)) await test("tegenstrijdig: " + naam, async () => {
  const m = melding(1), xml = maak(m); assert.notEqual(xml, m.xml);
  for (const taal of ["", "en"]) {
    const v = await vraag({ feed: landfeed([m]), bericht: { [m.link]: () => ok(xml) }, taal });
    assert(!bevestigtGeen(v), (taal || "nl") + " bevestigt ten onrechte geen waarschuwing"); assert(![...v.cache.keys()].some(k => k === m.link), "tegenstrijdig bericht niet in de cache");
    assert.equal(v.body.elders.groepen[0].kleur, "geel", "de melding uit de landfeed blijft genoemd");
  }
});
await test("bericht lager dan de landfeed: de hogere kleur uit de landfeed blijft genoemd", async () => {
  const m = melding(1, { niveau: 3 }), v = await vraag({ feed: landfeed([m]), bericht: { [m.link]: () => ok(m.xml.replaceAll("3; orange; Severe", "2; yellow; Moderate")) } });
  assert(!bevestigtGeen(v)); assert.equal(v.body.elders.groepen[0].kleur, "oranje");
});
await test("bericht hoger dan de landfeed: de waarschuwing voor deze plaats blijft gewoon zichtbaar", async () => {
  const m = melding(1), v = await vraag({ feed: landfeed([m]), bericht: { [m.link]: () => ok(m.xml.replaceAll("2; yellow; Moderate", "3; orange; Severe")) } });
  assert.deepEqual(v.body.lijst.map(w => w.titel), ["Code oranje: wind"]);
});
await test("groen bericht dat de landfeed ook groen noemt, is geen waarschuwing", async () => {
  const m = melding(1), groen = { ...m, xml: m.xml.replaceAll("2; yellow; Moderate", "1; green; Minor"), items: m.items.replaceAll("Yellow", "Green") };
  assert(bevestigtGeen(await vraag({ feed: landfeed([groen]), meldingen: [groen] })));
});

/* ---------- landfeed met geldige kop en afsluiting, maar kapotte binnenkant ---------- */
/* Alle gevallen beginnen met een geldig land-ID en een recente tijdstempel en eindigen op </feed>. */
const LEEG = landfeed([]), voor = x => LEEG.replace("</feed>", x + "</feed>"), M9 = melding(9), OUD = melding(8, { tot: -5 });
const KAPOT = {
  "niet gesloten element": voor("<author><name>x</name>"), "verkeerd gesloten element": voor("<author><name>x</author></name>"),
  "sluittag zonder begin": voor("</entry>"), "dubbele afsluiting": LEEG + "</feed>", "tweede feed erachter": LEEG + LEEG,
  "afgekapte tag": voor("<ent"), "losse &": voor("<rights>a & b</rights>"), "onbekende entiteit": voor("<rights>&foo;</rights>"),
  "losse & in een attribuut": voor('<link href="a?b=1&c=2"/>'), "DOCTYPE": LEEG.replace("<feed", '<!DOCTYPE feed [<!ENTITY x "y">]><feed'),
  "tekst na de feed": LEEG.replace("</feed>", "</feed>storing</feed>"), "kop niet rechtstreeks in de feed": LEEG.replace("<id>", "<wrap><id>").replace("</feed>", "</wrap></feed>"),
  "melding in commentaar": voor("<!--" + M9.items + "-->"), "melding in CDATA": voor("<rights><![CDATA[" + M9.items + "]]></rights>"),
  "melding een laag te diep": voor("<wrap>" + OUD.items + "</wrap>"), "melding met voorvoegsel": voor(M9.items.replaceAll("<entry", "<atom:entry").replaceAll("</entry", "</atom:entry")),
  "vervallen melding met geneste melding": voor(OUD.items.replace("</entry>", M9.items + "</entry>")),
  "vervallen melding verkeerd gesloten": voor(OUD.items.replace("</title>", "</titel>"))
};
for (const [naam, feed] of Object.entries(KAPOT)) await test("kapotte landfeed: " + naam, async () => {
  const v = await vraag({ feed, meldingen: [M9] });
  assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert.equal(L.leesLandfeed(feed, "netherlands", "NL").volledig, false, "niet volledig"); assert(![...v.cache.keys()].some(k => k.includes("legacy-atom")), "niet in de cache");
});
await test("meegeleverde XML-parser is gelijk aan saxes 6.0.0 en xmlchars 2.2.0 van npm", () => {
  /* sha256 van de bestanden uit de npm-pakketten; alleen de licentiekop en de drie verwijzingen zijn aangepast. */
  const namen = { "./xmlchars-xml10-ed5.cjs": "xmlchars/xml/1.0/ed5", "./xmlchars-xml11-ed2.cjs": "xmlchars/xml/1.1/ed2", "./xmlchars-xmlns10-ed3.cjs": "xmlchars/xmlns/1.0/ed3" };
  for (const [bestand, som] of Object.entries({
    "saxes": "d00e2ba27ed7d6ac961d03ff14d6b8c0eb5bf063ed2c996c22c6df06ac121423", "xmlchars-xml10-ed5": "ea350479ab6f6553c0c3395c30ec440fb39821f6902081939831ddf1b5e8fd0f",
    "xmlchars-xml11-ed2": "461d5c71cc6076dc16aebbfd2d3c506481df5a74f43631d82372a6ffdc239d69", "xmlchars-xmlns10-ed3": "ff14ffa3a2cdfdd1b6077c4a8443dc949f53d5bb56de5ed89d4dbc5d9fdf08f7" })) {
    let t = fs.readFileSync(new URL(`../lib/extern/${bestand}.cjs`, import.meta.url), "utf8"); t = t.slice(t.indexOf("\n*/\n") + 4);
    for (const [hier, npm] of Object.entries(namen)) t = t.replace(`require("${hier}")`, `require("${npm}")`);
    assert.equal(createHash("sha256").update(t).digest("hex"), som, bestand);
  }
});
const X = ongeldigeFeeds(iso(-3));
await test("ongeldige XML, ijkpunt: hetzelfde document zonder fout is wel bewijs", async () => assert(bevestigtGeen(await vraag({ feed: X.goed }))));
for (const [naam, feed] of Object.entries(X.goedeKop)) await test("geldige feedkop: " + naam, async () => assert(bevestigtGeen(await vraag({ feed }))));
for (const [soort, lijst] of [["ongeldige XML", X.ongeldig], ["niet te beoordelen XML", X.nietBeoordeelbaar], ["verkeerde feedkop", X.verkeerdeKop]])
  for (const [naam, feed] of Object.entries(lijst)) await test(soort + ": " + naam, async () => {
    for (const taal of ["", "en"]) {
      const v = await vraag({ feed, taal });
      assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert.equal(v.body.reden, "bron onbereikbaar");
      assert(v.ttl.startsWith("s-maxage=30")); assert(![...v.cache.keys()].some(k => k.includes("legacy-atom")), "niet in de cache"); assert.equal(p35(v).terugval, "totale_uitval");
    }
    assert.deepEqual([L.leesLandfeed(feed, "netherlands", "NL").volledig, L.leesLandfeed(feed, "netherlands", "NL").meldingen.length], [false, 0]);
  });
await test("ongeldige UTF-8 in de landfeed: geen bewijs", async () => {
  const [a, b] = X.goed.split("</feed>"), bytes = Buffer.concat([Buffer.from(a + "<rights>"), Buffer.from([0xff, 0xc3]), Buffer.from("</rights></feed>" + b)]);
  assert(!bevestigtGeen(await vraag({ atom: () => new Response(bytes) })));
});
await test("vervallen melding met velden die alleen in commentaar staan: geen bewijs", async () => {
  const items = OUD.items.replace(/<cap:expires>.*?<\/cap:expires>/, x => `<!--${x}-->`); assert.notEqual(items, OUD.items);
  assert(!bevestigtGeen(await vraag({ feed: landfeed([{ items }]) })));
});
await test("item in commentaar telt niet mee tegen een echt item met voorvoegsel", async () => {
  const echt = M9.items.replaceAll("entry>", "atom:entry>"), feed = landfeed([{ items: `<!--${OUD.items}-->` + echt }]).replace("<feed ", '<feed xmlns:atom="http://www.w3.org/2005/Atom" ');
  assert(!bevestigtGeen(await vraag({ feed, meldingen: [M9] })));
});
await test("ongeldig CAP-bericht wordt afgekeurd: dubbel attribuut, stuurteken, ]]>", async () => {
  const m = melding(1);
  for (const xml of [m.xml.replace("<alert ", '<alert a="1" a="2" '), m.xml.replace("Nederlandse tekst", "\u0001"), m.xml.replace("Nederlandse tekst", "]]>")]) {
    const v = await vraag({ punt: GRONINGEN, feed: landfeed([m]), bericht: { [m.link]: () => ok(xml) } }); assert(!bevestigtGeen(v)); assert.equal(v.body.elders.groepen[0].kleur, "geel");
  }
});
await test("kapotte landfeed met een leesbare melding: die waarschuwing blijft zichtbaar, met voorbehoud", async () => {
  const v = await vraag({ feed: landfeed([M9]).replace("</feed>", "<author></feed>"), meldingen: [M9] });
  assert.deepEqual([v.body.lijst.map(w => w.titel), v.body.onvolledig], [["Code geel: wind"], true]);
});
const verloop = melding(1), TIJDEN = { "twee vervaltijden": `<cap:expires>${iso(-5)}</cap:expires><cap:expires>${iso(600)}</cap:expires>`, "vervaltijd zonder tijdzone": "<cap:expires>2026-12-22T05:00:00</cap:expires>", "vervaltijd onleesbaar": "<cap:expires>straks</cap:expires>" };
for (const [naam, x] of Object.entries(TIJDEN)) await test("landfeeditem met " + naam + " verdwijnt niet", async () => {
  const v = await vraag({ feed: landfeed([{ items: verloop.items.replace(/<cap:expires>.*?<\/cap:expires>/, x) }]) });
  assert(!bevestigtGeen(v));
});

for (const naam of ["cap:areaDesc", "cap:expires", "cap:onset", "cap:status", "cap:message_type"]) await test("landfeeditem met onleesbare " + naam + ": niet te bepalen", async () => {
  const m = melding(1), leeg = `<${naam}><!-- weg --></${naam}>`, items = m.items.includes("<" + naam + ">") ? m.items.replace(new RegExp(`<${naam}>.*?</${naam}>`), leeg) : m.items.replace("<title>", leeg + "<title>");
  assert(!bevestigtGeen(await vraag({ punt: GRONINGEN, feed: landfeed([{ items }]), meldingen: [m] })));
});

/* ---------- begintijd: landfeed naast bericht ---------- */
/* CAP 1.2: onset is optioneel en is het verwachte begin van de gebeurtenis. Ontbreekt het, dan toont de site effective; ontbreekt
   ook dat, dan geldt het bericht vanaf verzending en dus nu. */
const metOnset = (m, t) => ({ ...m, items: m.items.replaceAll("<cap:expires>", `<cap:onset>${t}</cap:onset><cap:expires>`) });
const begin = async (m, xml = m.xml, taal = "") => vraag({ feed: landfeed([m]), bericht: { [m.link]: () => ok(xml) }, taal });
const wachtNog = m => m.xml.replaceAll(iso(-60) + "</onset>", iso(300) + "</onset>");
for (const taal of ["", "en"]) await test("begintijd: beide taalblokken later, landfeed al actief " + (taal || "nl"), async () => {
  const m = metOnset(melding(1), iso(-60)), xml = wachtNog(m); assert.equal(xml.split(iso(300)).length, 3, "beide blokken gewijzigd");
  const v = await begin(m, xml, taal), g = v.body.elders?.groepen[0];
  assert.equal(v.body.lijst.length, 0, "niet als pas later ingaand tonen: " + JSON.stringify(v.body.lijst.map(w => w.van)));
  assert(!bevestigtGeen(v)); assert.deepEqual([g.kleur, g.vanaf], ["geel", undefined], "genoemd als nu geldend");
  assert(v.ttl.startsWith("s-maxage=30")); assert(![...v.cache.keys()].some(k => k === m.link));
});
await test("begintijd: bericht later dan een ook nog komende landfeedtijd telt als tegenstrijdig", async () => {
  const m = metOnset(melding(1), iso(120)), v = await begin(m, wachtNog(m));
  assert.equal(v.body.lijst.length, 0); assert.equal(Date.parse(v.body.elders.groepen[0].vanaf), Date.parse(iso(120)), "de vroegste tijd blijft genoemd");
});
await test("begintijd: bericht eerder dan de landfeed wordt gewoon getoond als geldend", async () => {
  const m = metOnset(melding(1), iso(300)), v = await begin(m); assert.deepEqual(v.body.lijst.map(w => w.van), [iso(-60)]);
});
await test("begintijd: gelijke toekomstige tijd, ook in een andere tijdzone, blijft een aankondiging", async () => {
  const m = metOnset(melding(1), new Date(START + 360 * 60000).toISOString().replace(".000Z", "+01:00")), v = await begin(m, wachtNog(m));
  assert.deepEqual(v.body.lijst.map(w => w.van), [iso(300)]); assert.equal(v.body.onvolledig, undefined);
});
await test("begintijd ontbreekt in de landfeed: de tijd uit het bericht telt", async () => {
  const m = melding(1), v = await begin(m, wachtNog(m)); assert.deepEqual(v.body.lijst.map(w => w.van), [iso(300)]);
});
for (const [naam, t] of [["onleesbaar", "straks"], ["zonder tijdzone", "2026-12-22T05:00:00"], ["dubbel", `${iso(-60)}</cap:onset><cap:onset>${iso(300)}`]]) await test("begintijd in de landfeed " + naam + ": niet te bepalen", async () => {
  const m = metOnset(melding(1), t), v = await begin(m, wachtNog(m)); assert.equal(v.body.lijst.length, 0); assert(!bevestigtGeen(v));
});
const zonder = m => m.xml.replaceAll(/<onset>.*?<\/onset>/g, "");
await test("begintijd ontbreekt in het bericht: telt als nu geldend", async () => {
  const m = metOnset(melding(1), iso(300)), v = await begin(m, zonder(m)); assert.deepEqual([v.body.lijst.length, v.body.lijst[0]?.van], [1, null]);
});
await test("begintijd ontbreekt in één taalblok: niet te bepalen", async () => {
  const m = metOnset(melding(1), iso(-60)), v = await begin(m, m.xml.replace(/<onset>.*?<\/onset>/, "")); assert.equal(v.body.lijst.length, 0); assert(!bevestigtGeen(v));
});
for (const [naam, t] of [["later dan de landfeed", iso(300)], ["onleesbaar", "straks"]]) await test("zonder onset maar met effective " + naam + ": niet te bepalen", async () => {
  const m = metOnset(melding(1), iso(-60)), v = await begin(m, m.xml.replaceAll(/<onset>.*?<\/onset>/g, `<effective>${t}</effective>`));
  assert.equal(v.body.lijst.length, 0); assert(!bevestigtGeen(v));
});

/* ---------- na een 404: eerder geladen bericht opnieuw naast de nieuwe landfeed ---------- */
/* In beide feeds staat dezelfde link. Alleen de gegevens in het landfeeditem zijn in de tweede feed anders. */
const vast = metOnset(melding(1), iso(-60)), weg = melding(2, { gebieden: [BIJ.groningen] }), komt = metOnset(melding(1, { van: 300 }), iso(300));
const TWEEDE = {
  "hogere kleur": [vast, m => m.items.replaceAll("Yellow", "Red"), "rood"],
  "eerdere begintijd": [komt, m => m.items.replaceAll(iso(300), iso(-60)), "geel"],
  "latere vervaltijd": [vast, m => m.items.replaceAll(iso(600), iso(900)), "geel"],
  "ander gebied": [vast, m => m.items.replaceAll("Gebied 1.0", "Heel ander gebied"), "geel"],
  "extra regiocode": [vast, m => m.items.replaceAll("<cap:areaDesc>", "<cap:geocode><valueName>EMMA_ID</valueName><value>NL804</value></cap:geocode><cap:areaDesc>"), "geel"],
  "ander berichttype": [vast, m => m.items.replaceAll(">Alert<", ">Update<"), "geel"],
  "andere identifier": [vast, m => m.items.replaceAll(m.id, m.id + "9"), "geel"]
};
for (const [naam, [m, maak, kleur]] of Object.entries(TWEEDE)) await test("na 404 gewijzigd landfeeditem: " + naam, async () => {
  const items = maak(m); assert.notEqual(items, m.items);
  for (const punt of [GRONINGEN, ALMERE]) {
    const v = await vraag({ punt, atom: (s, n) => ok(landfeed(n === 1 ? [m, weg] : [{ items }])), meldingen: [m] });
    assert.equal(v.urls.filter(u => u === ATOM).length, 2, "landfeed opnieuw gelezen");
    assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert.equal(v.body.lijst.length, 0, "oud oordeel niet hergebruikt");
    assert.equal(v.body.elders.groepen[0].kleur, kleur); assert(v.ttl.startsWith("s-maxage=30"));
  }
});
const metVlak = (m, g) => ({ ...m, items: m.items.replaceAll("<cap:areaDesc>", `<cap:polygon>${g}</cap:polygon><cap:areaDesc>`) });
await test("na 404 gewijzigde polygoon bij dezelfde gebiedsnaam: niet te bepalen", async () => {
  const m = metVlak(vast, BIJ.almere), v = await vraag({ punt: GRONINGEN, atom: (s, n) => ok(landfeed(n === 1 ? [m, weg] : [metVlak(vast, BIJ.groningen)])), meldingen: [m] });
  assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert.equal(v.body.elders.groepen[0].kleur, "geel");
});
await test("polygoon in de landfeed: gelijk is goed, anders of onleesbaar niet te bepalen", async () => {
  const vorm = async g => vraag({ punt: GRONINGEN, feed: landfeed([metVlak(vast, g)]), meldingen: [vast] });
  assert(bevestigtGeen(await vorm(BIJ.almere)), "zelfde vorm"); assert(bevestigtGeen(await vorm(BIJ.almere.replaceAll(" ", "\n").replaceAll("52.5,", "52.50000,"))), "zelfde getallen");
  for (const g of [BIJ.groningen, "", "x"]) assert(!bevestigtGeen(await vorm(g)), "afwijkende polygoon " + g);
});
await test("cirkel in de landfeed: gelijk is goed, anders niet te bepalen", async () => {
  const c = "52.35,5.26 10", m = { ...vast, xml: vast.xml.replaceAll("</polygon>", `</polygon><circle>${c}</circle>`) };
  const vorm = x => vraag({ punt: GRONINGEN, feed: landfeed([{ items: vast.items.replace("<cap:areaDesc>", `<cap:circle>${x}</cap:circle><cap:areaDesc>`) }]), meldingen: [m] });
  assert(bevestigtGeen(await vorm("52.350,5.26 10.0"))); assert(!bevestigtGeen(await vorm("53.22,6.57 10"))); assert(!bevestigtGeen(await vorm("")));
});
await test("lege waarde van een parameter keurt een bericht niet af; een ontbrekende wel", async () => {
  const met = x => vraag({ feed: landfeed([vast]), bericht: { [vast.link]: () => ok(vast.xml.replaceAll("</info>", `<parameter><valueName>extra</valueName>${x}</parameter></info>`)) } });
  assert.equal((await met("<value></value>")).body.lijst.length, 1); assert.equal((await met("")).body.lijst.length, 0);
});
await test("na 404 een kapotte tweede landfeed: geen bewijs van geen waarschuwing", async () => {
  assert(!bevestigtGeen(await vraag({ atom: (s, n) => ok(n === 1 ? landfeed([vast, weg]) : KAPOT["verkeerd gesloten element"]), meldingen: [vast], punt: GRONINGEN })));
});
await test("bericht uit de cache wordt ook met een nieuwere landfeed vergeleken", async () => {
  const cache = new Map(), voorKlok = klok; await vraag({ cache, feed: landfeed([vast]), meldingen: [vast], rust: true });
  assert([...cache.keys()].some(k => k === vast.link || k.includes(vast.link.slice(-36))), "bericht staat in de cache");
  klok += 6 * 60000;
  try {
    const v = await vraag({ cache, punt: GRONINGEN, feed: landfeed([{ items: TWEEDE["hogere kleur"][1](vast) }]), meldingen: [vast] });
    assert(!bevestigtGeen(v)); assert.equal(v.body.elders.groepen[0].kleur, "rood");
  } finally { klok = voorKlok; }
});
await test("na 404 ongewijzigd landfeeditem: bericht blijft bruikbaar en wordt niet opnieuw opgehaald", async () => {
  const v = await vraag({ atom: (s, n) => ok(landfeed(n === 1 ? [vast, weg] : [vast])), meldingen: [vast] });
  assert.deepEqual([v.body.lijst.length, v.body.onvolledig, v.los.filter(u => u === vast.link).length], [1, undefined, 1]);
});

/* ---------- naamruimten per melding en in het bericht ---------- */
const VREEMD = 'xmlns:x="urn:vreemd"', CAPNS = "urn:oasis:names:tc:emergency:cap:1.2", vervang = (t, a, b) => { const n = t.replaceAll(a, b); assert.notEqual(n, t, "proef verandert niets"); return n; };
/* De melding is volgens het landfeeditem vervallen. Klopt een naamruimte of verplicht veld niet, dan bewijst dat niets. */
const VERVALLEN = {
  "cap hoort bij een andere naamruimte": f => vervang(f, `xmlns:cap="${CAPNS}"`, 'xmlns:cap="urn:vreemd"'), "cap is versie 1.1": f => vervang(f, `xmlns:cap="${CAPNS}"`, 'xmlns:cap="urn:oasis:names:tc:emergency:cap:1.1"'),
  "expires uit een andere naamruimte": f => vervang(f, "<cap:expires>", '<cap:expires xmlns:cap="urn:vreemd">'), "melding uit een andere naamruimte": f => vervang(f, "<entry>", '<entry xmlns="urn:vreemd">'),
  "expires tegengesproken via ander voorvoegsel": f => vervang(f, "<cap:expires>", `<c:expires xmlns:c="${CAPNS}">${iso(600)}</c:expires><cap:expires>`), "expires tegengesproken uit vreemde naamruimte": f => vervang(f, "<cap:expires>", `<x:expires ${VREEMD}>${iso(600)}</x:expires><cap:expires>`),
  "identifier tegengesproken": f => vervang(f, "<cap:identifier>", `<x:identifier ${VREEMD}>9</x:identifier><cap:identifier>`), "title uit een andere naamruimte": f => vervang(f, "<title>Yellow", '<title xmlns="urn:vreemd">Yellow'),
  "id van de melding ontbreekt": f => vervang(f, /<id>https.*?<\/id>/g, ""), "updated van de melding ontbreekt": f => vervang(f, `<updated>${iso(-60)}</updated>`, ""), "link uit een andere naamruimte": f => vervang(f, "<link ", '<link xmlns="urn:vreemd" ')
};
await test("vervallen melding met juiste naamruimten: wel bewijs", async () => assert(bevestigtGeen(await vraag({ feed: landfeed([OUD]) }))));
for (const [naam, maak] of Object.entries(VERVALLEN)) await test("vervallen melding, " + naam + ": geen bewijs", async () => {
  const v = await vraag({ feed: maak(landfeed([OUD])) }); assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert(![...v.cache.keys()].some(k => k.includes("legacy-atom")), "niet in de cache");
});
await test("link: alleen href en type zonder naamruimte tellen", () => {
  const goed = landfeed([vast]), lees = (a, b) => L.leesLandfeed(vervang(goed, a, b), "netherlands", "NL");
  const href = lees('href="', `${VREEMD} x:href="${weg.link}" href="`); assert.deepEqual([href.volledig, href.meldingen.map(m => m.url), href.los.length], [true, [vast.link], 0]);
  const type = lees('type="application/cap+xml"', `${VREEMD} x:type="application/cap+xml"`); assert.deepEqual([type.meldingen.length, type.los.length], [0, 1], "geen bruikbare link: blijft open");
});
await test("losse & binnen een item: feed is geen bewijs en de waarschuwing blijft genoemd", async () => {
  for (const punt of [ALMERE, GRONINGEN]) {
    const v = await vraag({ punt, feed: vervang(landfeed([vast]), "Gebied 1.0", "Gebied & 1.0"), meldingen: [vast] });
    assert(!bevestigtGeen(v)); assert.equal(v.r.status, 200); assert.equal(v.body.elders.groepen[0].kleur, "geel");
  }
});
/* Het bericht geldt voor Almere; de vraag komt uit Groningen. Een onjuist bericht mag dan niet als "geldt hier niet" tellen. */
const inInfo = (m, naam) => vervang(m.xml, `<${naam}>`, `<${naam} xmlns="urn:vreemd">`), zonderVeld = naam => m => vervang(m.xml, new RegExp(`<${naam}>.*?</${naam}>`, "g"), "");
const BERICHT = {
  "zonder naamruimte": m => vervang(m.xml, ` xmlns="${CAPNS}"`, ""), "andere naamruimte": m => vervang(m.xml, CAPNS, "urn:vreemd"), "CAP 1.1": m => vervang(m.xml, "cap:1.2", "cap:1.1"),
  ...Object.fromEntries(["identifier", "status", "msgType", "info", "expires", "onset", "language", "parameter", "area", "polygon"].map(n => [n + " uit een andere naamruimte", m => inInfo(m, n)])),
  "polygoon tegengesproken uit vreemde naamruimte": m => vervang(m.xml, "<polygon>", `<x:polygon ${VREEMD}>${BIJ.groningen}</x:polygon><polygon>`), "expires tegengesproken uit vreemde naamruimte": m => vervang(m.xml, "<expires>", `<x:expires ${VREEMD}>${iso(900)}</x:expires><expires>`),
  "extra gebied uit vreemde naamruimte": m => vervang(m.xml, "</info>", `<x:area ${VREEMD}><x:areaDesc>Groningen</x:areaDesc></x:area></info>`), "element binnen polygon": m => vervang(m.xml, "</polygon>", "<b/></polygon>"),
  ...Object.fromEntries(["sender", "sent", "scope", "category", "event", "urgency", "severity", "certainty", "areaDesc"].map(n => ["verplicht veld ontbreekt: " + n, zonderVeld(n)])),
  "sent zonder tijdzone": m => vervang(m.xml, /<sent>.*?<\/sent>/g, "<sent>2026-12-22T05:00:00</sent>")
};
await test("bericht met juiste naamruimten: ook met voorvoegsel bruikbaar", async () => {
  const metVoorvoegsel = vast.xml.replace(/<(\/?)(?=[a-zA-Z])/g, "<$1c:").replace("xmlns=", "xmlns:c=");
  for (const xml of [vast.xml, metVoorvoegsel, vervang(vast.xml, "</info>", `<x:extra ${VREEMD}/></info>`)]) for (const [punt, n] of [[ALMERE, 1], [GRONINGEN, 0]]) {
    const v = await vraag({ punt, feed: landfeed([vast]), bericht: { [vast.link]: () => ok(xml) } }); assert.deepEqual([v.body.dekking, v.body.lijst.length, v.body.onvolledig], [true, n, undefined]);
  }
});
for (const [naam, maak] of Object.entries(BERICHT)) await test("bericht, " + naam + ": niet te bepalen", async () => {
  const xml = maak(vast), v = await vraag({ punt: GRONINGEN, feed: landfeed([vast]), bericht: { [vast.link]: () => ok(xml) } });
  assert(!bevestigtGeen(v), "bevestigt ten onrechte geen waarschuwing"); assert.equal(v.body.elders.groepen[0].kleur, "geel"); assert(![...v.cache.keys()].some(k => k === vast.link), "niet in de cache");
});
await test("echte bronvoorbeelden: feeds en berichten voldoen aan de naamruimten en verplichte velden", () => {
  for (const [f, slug, land, t, n] of [["landfeed-0610", "netherlands", "NL", "2026-12-22T06:13:00Z", 1], ["landfeed-0002", "netherlands", "NL", "2026-12-22T00:05:00Z", 4], ["landfeed-leeg-malta", "malta", "MT", "2026-12-22T06:13:00Z", 0]]) {
    const r = L.leesLandfeed(fixture(f + ".xml"), slug, land, Date.parse(t)); assert.deepEqual([r.volledig, r.meldingen.length, r.los.length], [true, n, 0], f);
  }
  for (const c of ["cap-520b0b00.xml", "cap-6c0f6e22.xml"]) assert.equal(L.capNaarAlert(fixture(c)).info.length, 2, c);
});

/* ---------- meerdere meldingen, updates, intrekkingen ---------- */
await test("meerdere gelijktijdige meldingen: alle voor de plaats, geen van elders, juiste kleuren", async () => {
  const m = [melding(1), melding(2, { niveau: 3, soort: 2 }), melding(3, { niveau: 4, gebieden: [BIJ.groningen] }), melding(4, { soort: 4, gebieden: [BIJ.zee, BIJ.almere, BIJ.groningen] })];
  const a = await vraag({ feed: landfeed(m), meldingen: m }), g = await vraag({ feed: landfeed(m), meldingen: m, punt: GRONINGEN });
  assert.deepEqual(a.body.lijst.map(w => w.titel).sort(), ["Code geel: mist", "Code geel: wind", "Code oranje: sneeuw en ijzel"]);
  assert.deepEqual(g.body.lijst.map(w => w.titel).sort(), ["Code geel: mist", "Code rood: wind"]); assert.equal(a.los.length, 4, "één verzoek per bericht, niet per gebied");
  assert.equal(a.body.lijst.find(w => w.type === "wind").tekst, "Nederlandse tekst & meer 1.");
});
await test("update vervangt de oude melding, ook als beide nog in de feed staan", async () => {
  const oud = melding(1), nieuw = melding(2, { niveau: 3, type: "Update", vervangt: [oud.id] });
  assert.deepEqual((await vraag({ feed: landfeed([oud, nieuw]), meldingen: [oud, nieuw] })).body.lijst.map(w => w.titel), ["Code oranje: wind"]);
});
await test("opheffing in de landfeed (Update met AllClear) is geen waarschuwing en haalt alleen het genoemde bericht weg", async () => {
  const oud = melding(1), ander = melding(2, { niveau: 3 }), b = melding(3, { type: "Update", vervangt: [oud.id] }), weg = { ...b, xml: b.xml.replaceAll("<urgency>", "<responseType>AllClear</responseType><urgency>") };
  const v = await vraag({ feed: landfeed([oud, ander, weg]), meldingen: [oud, ander, weg] }); assert.deepEqual([v.body.lijst.map(w => w.titel), v.body.onvolledig], [["Code oranje: wind"], undefined]);
  const half = { ...b, xml: b.xml.replace("<urgency>", "<responseType>AllClear</responseType><urgency>") };
  assert.equal((await vraag({ feed: landfeed([half]), meldingen: [half] })).body.lijst.length, 1, "alleen in één taal: tegenstrijdig, blijft staan");
});
await test("intrekking van een andere afzender haalt niets weg", async () => {
  const oud = melding(1), c = melding(2, { type: "Cancel", vervangt: [oud.id] }), vreemd = { ...c, xml: c.xml.replaceAll("noreply@knmi.nl,", "iemand@anders,") }; assert.notEqual(vreemd.xml, c.xml);
  assert.equal((await vraag({ feed: landfeed([oud, vreemd]), meldingen: [oud, vreemd] })).body.lijst.length, 1); assert(bevestigtGeen(await vraag({ feed: landfeed([oud, c]), meldingen: [oud, c] })));
});
await test("intrekking met een onjuiste afzender of tijd haalt in de landfeed niets weg", async () => {
  const oud = melding(1), c = melding(2, { type: "Cancel", vervangt: [oud.id] }), T = iso(-60);
  for (const [naam, van, naar] of [["eigen afzender", "<sender>noreply@knmi.nl", "<sender>iemand@anders"], ["tijd in de verwijzing", `,${T}</references>`, `,${iso(-59)}</references>`], ["onleesbare tijd in de verwijzing", `,${T}</references>`, ",gisteren</references>"], ["eigen tijd ouder", `<sent>${T}`, `<sent>${iso(-61)}`], ["eigen tijd in de toekomst", `<sent>${T}`, `<sent>${iso(60)}`]]) {
    const xml = c.xml.replace(van, naar); assert.notEqual(xml, c.xml, naam);
    const v = await vraag({ feed: landfeed([oud, c]), meldingen: [oud, { ...c, xml }] }); assert.deepEqual(v.body.lijst.map(w => w.titel), ["Code geel: wind"], naam);
  }
});
await test("intrekking en testbericht zijn geen waarschuwing", async () => {
  const oud = melding(1), weg = melding(2, { type: "Cancel", vervangt: [oud.id] }), proef = melding(3, { status: "Test", niveau: 4 });
  assert(bevestigtGeen(await vraag({ feed: landfeed([oud, weg, proef]), meldingen: [oud, weg, proef] })));
});
await test("vervallen melding wordt niet opgehaald; aangekondigde melding houdt haar begintijd", async () => {
  const oud = melding(1, { tot: -5 }), straks = melding(2, { van: 300 }), v = await vraag({ feed: landfeed([oud, straks]), meldingen: [oud, straks] });
  assert.equal(v.los.length, 1); assert.deepEqual(v.body.lijst.map(w => w.van), [iso(300)]);
});
await test("gebied alleen via bekende regiocode wordt bepaald; onbekende code blijft open", async () => {
  const bekend = melding(1, { gebieden: [null] }); assert(bevestigtGeen(await vraag({ feed: landfeed([bekend]), meldingen: [bekend] })));
  const onbekend = melding(2, { gebieden: [BIJ.groningen, null], emma: "NL999" }), v = await vraag({ feed: landfeed([onbekend]), meldingen: [onbekend] });
  assert(!bevestigtGeen(v), "één onbepaalbaar gebied naast een bekend gebied mag niet als elders gelden"); assert.equal(v.body.lijst.length, 0);
});

/* ---------- vervangen tijdens het ophalen ---------- */
await test("404 op een vervangen bericht: één keer de actuele landfeed, daarna volledig", async () => {
  const oud = melding(1), nieuw = melding(2, { niveau: 3, type: "Update", vervangt: [oud.id] }), blijft = melding(3, { soort: 4 });
  const v = await vraag({ atom: (s, n) => ok(landfeed(n === 1 ? [oud, blijft] : [nieuw, blijft])), meldingen: [nieuw, blijft] });
  assert.deepEqual(v.body.lijst.map(w => w.titel).sort(), ["Code geel: mist", "Code oranje: wind"]);
  assert.equal(v.los.filter(u => u === blijft.link).length, 1, "al opgehaald bericht niet opnieuw"); assert.equal(v.urls.filter(u => u === ATOM).length, 2);
});
await test("ingetrokken tijdens het ophalen: actuele feed is leeg, dus bewezen geen waarschuwing", async () => {
  assert(bevestigtGeen(await vraag({ atom: (s, n) => ok(landfeed(n === 1 ? [melding(1)] : [])) })));
});
await test("blijvende 404: geen eindeloze herhaling en geen bevestiging", async () => {
  const v = await vraag({ feed: landfeed([melding(1)]) }); assert(!bevestigtGeen(v)); assert.deepEqual([v.los.length, v.urls.filter(u => u === ATOM).length], [2, 2]);
});

/* ---------- één link kapot ---------- */
const A = melding(1, { gebieden: [BIJ.groningen] }), B = melding(2, { niveau: 3, soort: 2 });
const kapot = {
  "503": () => new Response("", { status: 503 }), "406": () => new Response("Not Acceptable", { status: 406 }), "429": () => new Response("", { status: 429 }),
  "netwerkfout": () => { throw new TypeError("fetch failed"); }, "lege body": () => ok(""), "HTML": () => ok("<html><body>storing</body></html>"), "JSON": () => ok("{}"),
  "afgekapt": () => ok(B.xml.slice(0, -40)), "afgekapt in tekst": () => ok(B.xml.slice(0, 900)), "DOCTYPE": () => ok(B.xml.replace("<alert", '<!DOCTYPE a [<!ENTITY x "y">]><alert')),
  "onbekende entiteit": () => ok(B.xml.replace("&amp;", "&xyz;")), "ander bericht": () => ok(melding(9).xml), "geen info": () => ok(B.xml.replace(/<info>[\s\S]*<\/info>/, "")),
  "geen gebied": () => ok(B.xml.replace(/<area>[\s\S]*?<\/area>/g, "")), "leeg gebied": () => ok(B.xml.replace(/<polygon>[\s\S]*?<\/polygon>/g, "")),
  "polygoon open": () => ok(B.xml.replaceAll(" 52.2,5</polygon>", "</polygon>")), "onleesbaar polygoonpunt": () => ok(B.xml.replaceAll("52.5,5.5", "52.5,x")),
  "geen niveau": () => ok(B.xml.replaceAll("awareness_level", "iets")), "geen eindtijd": () => ok(B.xml.replace(/<expires>[^<]*<\/expires>/g, "")),
  "tijd zonder zone": () => ok(B.xml.replace(/(<expires>[^<+]*)\+00:00/g, "$1")), "onbekende status": () => ok(B.xml.replace("<status>Actual", "<status>Iets"))
};
for (const [naam, f] of Object.entries(kapot)) await test("één link kapot: " + naam, async () => {
  const v = await vraag({ feed: landfeed([A, B]), meldingen: [A], bericht: { [B.link]: f } });
  assert(!bevestigtGeen(v)); assert.deepEqual([v.body.dekking, v.body.lijst.length, v.body.reden], [false, 0, "geen plaats-specifieke dekking"]);
  assert.deepEqual(v.body.elders.groepen.map(g => g.kleur + "|" + g.type), ["oranje|sneeuw-ijzel"], "alleen de onbepaalde melding wordt genoemd");
  assert(v.ttl.startsWith("s-maxage=30"), "onvolledig antwoord hooguit kort in de cache"); assert.deepEqual(v.log, ["deels_1_van_2"]);
  assert(![...v.cache.keys()].some(k => k.includes(uuid(2))), "afgekeurd bericht niet in de cache");
  const s = p35(v); assert.deepEqual([s.uitkomst, s.pad, s.dekking], ["upstream", "atom", "neutraal_geen_plaatsspecifieke_dekking"]); assert(geldigSample(s));
});
await test("één link kapot, andere geldt hier: die waarschuwing blijft zichtbaar", async () => {
  const v = await vraag({ feed: landfeed([A, B]), meldingen: [A], bericht: { [B.link]: kapot["503"] }, punt: GRONINGEN });
  assert.deepEqual(v.body.lijst.map(w => w.titel), ["Code geel: wind"]); assert.equal(v.body.elders.groepen[0].kleur, "oranje"); assert.equal(v.body.onvolledig, true); assert(v.ttl.startsWith("s-maxage=30"));
});
await test("ontbrekend bericht: gebiedsnaam in de taal van de bezoeker", async () => {
  const kaal = { feed: ECHT.feed, bericht: { alle: () => new Response("", { status: 503 }) } };
  assert.deepEqual((await vraag(kaal)).body.elders.groepen.map(g => g.gebieden), [["Vlissingen"]]);
  assert.deepEqual((await vraag({ ...kaal, taal: "en" })).body.elders.groepen.map(g => g.gebieden), [["Flushing"]]);
});
await test("ontbrekend bericht dat nog moet ingaan: met begintijd, niet als geldend", async () => {
  const metBegin = m => ({ ...m, items: m.items.replaceAll("<cap:expires>", `<cap:onset>${iso(m.van)}</cap:onset><cap:expires>`) });
  const straks = metBegin({ ...melding(2, { niveau: 3, soort: 2, van: 600, tot: 900 }), van: 600 }), nu = metBegin({ ...B, van: -60 });
  const groep = async m => (await vraag({ feed: landfeed([m]), bericht: { [m.link]: kapot["503"] } })).body.elders.groepen[0];
  assert.equal(Date.parse((await groep(straks)).vanaf), START + 600 * 60000); assert.equal((await groep(nu)).vanaf, undefined);
  assert.equal((await groep(B)).vanaf, undefined, "zonder begintijd in de landfeed telt de melding als geldend");
});
await test("alle links kapot: zelfde antwoord als de bestaande landfeedterugval", async () => {
  const v = await vraag({ feed: landfeed([A, B]), bericht: { [A.link]: kapot["503"], [B.link]: kapot["503"] } });
  assert.deepEqual([v.body.dekking, v.body.reden, v.body.elders.groepen.length], [false, "geen plaats-specifieke dekking", 2]);
});

/* ---------- landfeed zelf ---------- */
const slecht = {
  "kaal": "<feed></feed>", "kaal met naamruimte": '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>', "zonder land-ID": landfeed([], { id: "" }),
  "leeg land-ID": landfeed([], { id: " " }), "land-ID van een andere organisatie": landfeed([], { id: "tag:example.org,2021-02-19:NL" }), "twee land-ID's": landfeed([]).replace("<title>", "<id>tag:meteoalarm.org,2021-02-19:BE</id><title>"),
  "twee tijdstempels": landfeed([]).replace("</feed>", `<updated>${iso(-90)}</updated></feed>`),
  "ongeldige tijdstempel": landfeed([], { updated: "gisteren" }), "tijdstempel zonder tijdzone": landfeed([], { updated: iso(-3).slice(0, 19) }),
  "verouderd": landfeed([], { updated: iso(-31) }), "tijd in de toekomst": landfeed([], { updated: iso(20) }), "zonder tijdstempel": landfeed([], { updated: "" }),
  "ander land": landfeed([], { id: "tag:meteoalarm.org,2021-02-19:BE" }), "afgekapt": landfeed([], { einde: "" }), "afgekapt na vervallen melding": landfeed([melding(1, { tot: -5 })], { einde: "" })
};
for (const [naam, feed] of Object.entries(slecht)) await test("onbetrouwbare landfeed zonder meldingen: " + naam, async () => {
  const v = await vraag({ feed }); assert(!bevestigtGeen(v)); assert.equal(v.body.reden, "bron onbereikbaar"); assert.match(v.pad, /^geen; .*atom=upstream_ongeldig/);
  assert(![...v.cache.keys()].some(k => k.includes("legacy-atom")), "niet in de cache"); assert.equal(p35(v).terugval, "totale_uitval");
});
await test("landfeed breekt midden in een melding af: niet te bepalen, niet in de cache", async () => {
  const v = await vraag({ feed: landfeed([A], { einde: "<entry><cap:areaDesc>Geb" }), meldingen: [A] });
  assert(!bevestigtGeen(v)); assert.equal(v.body.reden, "geen plaats-specifieke dekking"); assert(![...v.cache.keys()].some(k => k.includes("legacy-atom")));
});
await test("lege, recente landfeed: bewezen geen waarschuwing", async () => { const v = await vraag({ feed: landfeed([]) }); assert(bevestigtGeen(v)); assert.equal(v.los.length, 0); });
await test("verouderde landfeed met een melding voor deze plaats: melding blijft zichtbaar", async () => {
  const v = await vraag({ feed: landfeed([B], { updated: iso(-40) }), meldingen: [B] }); assert.equal(v.body.lijst.length, 1); assert(v.ttl.startsWith("s-maxage=30"));
});
await test("item zonder bruikbare of met vreemde link wordt niet opgehaald en blijft open", async () => {
  for (const w of [s => s.replace(/<link[^>]*>/, ""), s => s.replaceAll("https://feeds.meteoalarm.org", "https://feeds.meteoalarm.org.example.net"), s => s.replaceAll("feeds-netherlands/", "feeds-netherlands/../"), s => s.replace(/<cap:identifier>[^<]*<\/cap:identifier>/, ""), s => s.replace(/<title>[\s\S]*?<\/title>/, "").replace(/<link[^>]*>/, "")]) {
    const v = await vraag({ feed: landfeed([{ items: w(B.items) }]), meldingen: [B] }); assert(!bevestigtGeen(v)); assert.equal(v.los.length, 0); assert.equal(v.body.dekking, false);
  }
});
await test("meer dan het maximum: niets stil weglaten", async () => {
  const veel = Array.from({ length: L.MAX_MELDINGEN + 1 }, (_, i) => melding(100 + i, { gebieden: [BIJ.groningen] })), v = await vraag({ feed: landfeed(veel), meldingen: veel });
  assert(!bevestigtGeen(v)); assert.equal(v.los.length, L.MAX_MELDINGEN); assert.equal(v.log[0], "deels_20_van_21");
});

/* ---------- voorrang, cache en andere landen ---------- */
await test("werkende grote feed blijft leidend en vraagt geen landfeed of losse berichten", async () => {
  const v = await vraag({ compat: () => ok(fixture("groot-520b0b00.json")), punt: ZEE, feed: landfeed([B]), meldingen: [B] });
  assert.equal(v.urls.length, 1); assert.match(v.pad, /^compat; klasse=ok/); assert.equal(v.body.lijst.length, 1); assert.equal(p35(v).uitkomst, "healthy");
});
await test("tweede plaats binnen vijf minuten: niets opnieuw opgehaald behalve de grote feed", async () => {
  const cache = new Map(), m = [A, B]; await vraag({ feed: landfeed(m), meldingen: m, cache, rust: true });
  const v = await vraag({ feed: landfeed(m), meldingen: m, cache, punt: GRONINGEN }); assert.equal(v.urls.length, 1); assert.match(v.pad, /atom=cache/); assert.deepEqual(v.body.lijst.map(w => w.titel), ["Code geel: wind"]);
  assert.equal(p35(v).terugval, "atom_cache");
});
await test("gecachte landfeed verwijst naar vervangen bericht: actuele feed volgt", async () => {
  const cache = new Map(), nieuw = melding(5, { niveau: 4, type: "Update", vervangt: [B.id] });
  await vraag({ feed: landfeed([B]), cache, rust: true, meldingen: [], bericht: { [B.link]: kapot["503"] } });
  const v = await vraag({ feed: landfeed([nieuw]), cache, meldingen: [nieuw] }); assert.deepEqual(v.body.lijst.map(w => w.titel), ["Code rood: wind"]);
});
await test("andere landen: ongewijzigd, nooit losse berichten", async () => {
  const be = landfeed([B]).replaceAll("netherlands", "belgium").replace(":NL<", ":BE<");
  const v = await vraag({ land: "BE", punt: { lat: 51, lon: 4.4 }, feed: be }); assert.equal(v.urls.length, 2); assert.deepEqual([v.body.dekking, v.body.reden, v.body.bron], [false, "geen plaats-specifieke dekking", "MeteoAlarm belgium"]);
  for (const [land, punt] of [["DE", { lat: 51, lon: 10 }], ["BE", { lat: 51, lon: 4.4 }], ["ES", { lat: 40.4, lon: -3.7 }], ["FR", { lat: 47, lon: 2 }]]) {
    const w = await vraag({ land, punt, feed: "<feed></feed>" });
    assert(bevestigtGeen(w), "bestaand contract voor een lege landfeed elders: " + land); assert.equal(w.body.onvolledig, undefined);
  }
});
await test("P35: plaatsgebonden via landfeed blijft een degradatie van de grote feed", async () => {
  const v = await vraag({ feed: landfeed([B]), meldingen: [B] }), s = p35(v);
  assert.deepEqual([s.uitkomst, s.code, s.pad, s.terugval, s.dekking], ["upstream", "upstream_http_503", "atom", "atom_ok", "gerapporteerd_plaatsspecifiek"]); assert(geldigSample(s));
  assert(!geldigSample({ ...s, uitkomst: "healthy", code: "ok" }));
});

/* ---------- responstijd en aantal verzoeken; grote feed zoals nu: 37 MB, niet op tijd ---------- */
const metingen = [];
const na = ms => async (signal, xml) => { await wacht(ms, signal); return ok(xml); };
async function meet(naam, opties, max, controle) {
  await test("tijd: " + naam, async () => {
    const v = await vraag({ compat: TE_GROOT, ...opties });
    metingen.push([naam, v.ms, v.urls.length, v.piek, v.body.dekking ? v.body.lijst.length + " kaart(en)" : v.body.reden]);
    assert(v.ms <= max, `${v.ms} ms > ${max}`); assert(v.urls.length <= 24); assert(v.piek <= 6, "hooguit zes verzoeken tegelijk"); controle(v);
  });
}
const atomNa = (ms, m) => async s => { await wacht(ms, s); return ok(landfeed(m)); };
const reeks = n => Array.from({ length: n }, (_, i) => melding(200 + i, i ? { gebieden: [BIJ.groningen] } : {}));
for (const n of [0, 1, 5, 20]) { const m = reeks(n); await meet(`${n} berichten, 500 ms per verzoek`, { atom: atomNa(500, m), meldingen: m, bericht: { alle: na(500) } }, 4400, v => assert(n ? v.body.lijst.length === 1 : bevestigtGeen(v))); }
{ const m = reeks(3), traag = { alle: na(500), [m[2].link]: na(2500) }; traag[m[2].link] = async s => { await wacht(2500, s); return ok(m[2].xml); };
  await meet("3 berichten, één traag (2,5 s)", { atom: atomNa(500, m), meldingen: m, bericht: traag }, 4400, v => assert.equal(v.log[0], "volledig_3_van_3")); }
{ const m = reeks(3); await meet("3 berichten, één hangt, melding geldt hier", { atom: atomNa(500, m), meldingen: m, bericht: { alle: na(500), [m[2].link]: s => wacht(60000, s) } }, 6100, v => assert.equal(v.body.lijst.length, 1));
  await meet("3 berichten, één hangt, hier geen bekende melding", { punt: { lat: 51, lon: 6 }, atom: atomNa(500, m), meldingen: m, bericht: { alle: na(500), [m[2].link]: s => wacht(60000, s) } }, 6100, v => { assert(!bevestigtGeen(v)); assert.equal(v.body.reden, "geen plaats-specifieke dekking"); }); }
{ const m = reeks(20); await meet("20 berichten, alles 1,5 s", { atom: atomNa(1500, m), meldingen: m, bericht: { alle: na(1500) } }, 6100, v => assert(!v.log[0].startsWith("volledig"))); }
await meet("landfeed hangt", { atom: s => wacht(60000, s) }, 6100, v => assert.equal(v.body.reden, "bron onbereikbaar"));
await meet("grote feed zonder headers, 3 berichten", { compat: s => wacht(60000, s), atom: atomNa(500, reeks(3)), meldingen: reeks(3), bericht: { alle: na(500) } }, 4400, v => assert.equal(v.body.lijst.length, 1));
clearInterval(levend);
console.log("Situatie | antwoord na ms | verzoeken | tegelijk | uitkomst"); for (const m of metingen) console.log("  " + m.join(" | "));
console.log(`Landfeed en losse berichten: ${geslaagd} controles geslaagd (echte berichten, meerdere meldingen, updates, intrekkingen, uitval, cache, P35, andere landen en tijd).`);
process.exit(0); // de nagebootste grote feed loopt anders nog 25 s op de achtergrond door

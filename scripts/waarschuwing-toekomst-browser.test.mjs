/* Aangekondigde waarschuwingen op het finale artifact (public/): van MeteoAlarm via de echte route
   (functions/api/waarschuwingen.js) tot kaart, statusregel en briefing. Nederlands en Engels, telefoon en desktop.
   Bewaakt: nooit als nu geldend gepresenteerd, begintijd in plaatstijd zichtbaar, overgang naar geldend zonder
   herladen, ook als de waarschuwing niet aan de plaats te koppelen is. Geen netwerk. */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { bouw } = require("../data.js");
const { vindBrowser } = require("./vind-browser.js");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

/* Eén gedeelde klok voor route en pagina: 22 juli 2026 14:00 Nederlandse tijd. */
const EchteDatum = Date, START = EchteDatum.parse("2026-07-22T12:00:00Z");
let verschuiving = START - EchteDatum.now();
Date.now = () => Math.round(performance.timeOrigin + performance.now() + verschuiving);
const { onRequest } = await import("../functions/api/waarschuwingen.js");
const iso = min => new Date(START + min * 60000).toISOString();

const KLEUR = { yellow: ["2; yellow; Moderate", "Moderate", "Yellow"], orange: ["3; orange; Severe", "Severe", "Orange"] };
const SOORT = { fog: ["4; Fog", "Fog"], wind: ["1; Wind", "Wind"] };
/* meldingen: { van, tot (minuten), kleur, fenomeen, code }. CAP koppelt aan de plaats, de landfeed (Atom) niet. */
const CAP = lijst => JSON.stringify({ warnings: lijst.map(m => ({ alert: { info: [["nl-NL", "Officiële tekst."], ["en-GB", "Official text."]].map(([language, description]) => ({
  language, description, event: SOORT[m.fenomeen || "fog"][1], severity: KLEUR[m.kleur || "yellow"][1], onset: iso(m.van), expires: iso(m.tot),
  parameter: [{ valueName: "awareness_level", value: KLEUR[m.kleur || "yellow"][0] }, { valueName: "awareness_type", value: SOORT[m.fenomeen || "fog"][0] }],
  area: [{ areaDesc: "Flevoland", geocode: [{ valueName: "EMMA_ID", value: m.code || "NL008" }] }] })) } })) });
const ATOM = lijst => `<feed xmlns="http://www.w3.org/2005/Atom"><id>tag:meteoalarm.org,2021-02-19:NL</id><updated>${iso(-1)}</updated>${lijst.map(m => `<entry><cap:geocode><valueName>EMMA_ID</valueName><value>NL008</value></cap:geocode><cap:areaDesc>Flevoland</cap:areaDesc>${m.van === null ? "" : `<cap:onset>${iso(m.van)}</cap:onset>`}<cap:expires>${iso(m.tot)}</cap:expires><title>${KLEUR[m.kleur || "yellow"][2]} ${SOORT[m.fenomeen || "fog"][1]} Warning issued for The Netherlands - Flevoland</title></entry>`).join("")}</feed>`;
let bron = { cap: null, atom: null };
const antwoord = (t, status = 200) => new Response(t, { status });
globalThis.fetch = async url => {
  const u = String(url);
  if (/reverse/.test(u) && /nominatim/i.test(u)) return antwoord(JSON.stringify({ address: { country_code: bron.land || "nl" } }));
  if (u.includes("/warnings/feeds-")) return bron.cap ? antwoord(bron.cap) : antwoord("", 503);
  if (u.includes("legacy-atom")) return bron.atom ? antwoord(bron.atom) : antwoord("", 503);
  if (u.includes("api.weather.gov") && bron.nws) return antwoord(JSON.stringify({ features: bron.nws }));
  throw new Error("onverwachte fetch: " + u);
};
const stel = lijst => { bron = { cap: CAP(lijst), atom: ATOM(lijst) }; };
const stelAtom = lijst => { bron = { cap: null, atom: ATOM(lijst) }; };

const forecast = (() => {
  const d = bouw({ temp: u => 4 + 2 * Math.sin(u / 24 * Math.PI * 2), pp: () => 5, pr: () => 0, som: 0 }), h = d.hourly;
  h.rain = h.precipitation.slice(); h.showers = Array(h.time.length).fill(0); h.snowfall = Array(h.time.length).fill(0);
  Object.assign(d.current, { rain: 0, showers: 0, snowfall: 0, visibility: 15000 }); d.latitude = 52.35; d.longitude = 5.26;
  d.daily.sunshine_duration = d.daily.time.map(() => 3 * 3600);
  return d;
})();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/api/waarschuwingen") {
    const r = await onRequest({ request: new Request("https://watishetweer.nl" + req.url), env: {}, waitUntil: () => {} });
    res.writeHead(r.status, { "content-type": "application/json" }); res.end(await r.text()); return;
  }
  const file = path.join(ROOT, u.pathname === "/" ? "index.html" : u.pathname);
  if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" }); fs.createReadStream(file).pipe(res); }
  else { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const pad = vindBrowser(), browser = await chromium.launch({ headless: true, ...(pad ? { executablePath: pad } : {}) });
const beelden = process.env.WIW_BEELDEN || "";

async function open({ taal = "nl", breed = 390, minuten = 0, plek = "lat=52.35&lon=5.26&plaats=Almere&land=NL" } = {}) {
  verschuiving = START + minuten * 60000 - (performance.timeOrigin + performance.now());
  const context = await browser.newContext({ viewport: { width: breed, height: 900 }, serviceWorkers: "block", timezoneId: "America/New_York" });
  const page = await context.newPage(), fouten = [];
  page.on("pageerror", e => fouten.push(String(e)));
  await page.addInitScript(({ forecast, start, taal }) => {
    const Echt = Date, begin = Echt.now(); window.__sprong = 0;
    window.Date = class extends Echt { constructor(...a) { super(...(a.length ? a : [start + window.__sprong + Echt.now() - begin])); } static now() { return start + window.__sprong + Echt.now() - begin; } };
    try { if (taal === "en") localStorage.setItem("weerbriefing.taal.v1", JSON.stringify(taal)); } catch (e) {}
    const eigen = window.fetch.bind(window), ok = x => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
    window.fetch = (url, o) => { const u = String(url);
      if (u.includes("/api/waarschuwingen")) return eigen(url, o);
      if (u.includes("api.open-meteo.com/v1/forecast")) return Promise.resolve(ok(forecast));
      return Promise.resolve(ok(u.includes("/api/neerslag") ? { nowcast: null, actueel: null, bron: "test" } : {})); };
  }, { forecast, start: START + minuten * 60000, taal });
  await page.goto(`http://127.0.0.1:${server.address().port}/?${plek}${taal === "en" ? "&taal=en" : ""}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => { const s = document.getElementById("waarschuwingstatus"); return s && s.textContent.trim() && !document.querySelector("[data-ui-warning-loading]") && document.getElementById("brief").textContent.trim(); }, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  return { context, page, fouten };
}
const lees = page => page.evaluate(() => {
  const t = e => e ? e.textContent.replace(/\s+/g, " ").trim() : "";
  const st = document.getElementById("waarschuwingstatus");
  return { taal: document.documentElement.getAttribute("data-taal") || "nl", status: t(st), alleenStraks: !!st.querySelector("[data-waarsch-alleen-straks]"), ernst: st.querySelector(".waarsch-status-regel")?.getAttribute("data-ui-severity") ?? null,
    kaarten: [...document.querySelectorAll("#waarschuwingen .waarsch")].map(k => t(k.querySelector("h3")) + " | " + t(k.querySelector(".waarsch-meta"))), blok: t(document.getElementById("waarschuwingen")),
    brief: t(document.getElementById("brief")), overloop: document.documentElement.scrollWidth - innerWidth,
    buiten: [...st.querySelectorAll("*")].some(e => e.getBoundingClientRect().right > innerWidth + 1) };
});
const NL_NU = /Code geel 1 officiële|geldt nu|voorrang op de modelverwachting/, EN_NU = /Code yellow 1 official|takes precedence/;
let n = 0;
async function geval(naam, opties, controle) {
  const { context, page, fouten } = await open(opties);
  try {
    const r = await lees(page); await controle(r, page);
    assert.deepEqual(fouten, [], naam); assert(r.overloop <= 0 && !r.buiten, naam + ": geen overloop"); n++;
    if (beelden) await page.screenshot({ path: path.join(beelden, naam.replace(/[^a-z0-9]+/gi, "-") + ".png") });
  } catch (e) { console.error("FOUT bij " + naam, JSON.stringify(await lees(page), null, 1)); throw e; }
  finally { await context.close(); }
}

try {
  for (const breed of [320, 390, 1440]) {
    stel([{ van: 180, tot: 600 }]);
    await geval("nl vandaag later " + breed, { breed }, r => {
      assert.match(r.status, /^Vanaf vandaag 17:00: code geel voor mist\. Bekijk de waarschuwing$/); assert(r.alleenStraks); assert.equal(r.ernst, "");
      assert.match(r.kaarten[0], /^Code geel: mist \| Nog niet van kracht\. Gaat in: vandaag 17:00\. Geldig tot morgen 00:00\./);
      assert.match(r.brief, /^Aangekondigde officiële weerwaarschuwing: code geel voor mist, vanaf vandaag 17:00\./); assert(!NL_NU.test(r.status + r.brief));
    });
    await geval("en vandaag later " + breed, { breed, taal: "en" }, r => {
      assert.equal(r.taal, "en"); assert.match(r.status, /^From today 17:00: yellow warning for fog\. View the warning$/);
      assert.match(r.kaarten[0], /^Yellow warning for fog \| Not yet in effect\. Starts: today 17:00\. Valid until tomorrow 00:00\./);
      assert.match(r.brief, /^Announced official weather warning: yellow warning for fog, from today 17:00\./); assert(!EN_NU.test(r.status + r.brief));
      assert(!/\b(vanaf|van kracht|aangekondigd|morgen|vandaag)\b/i.test(r.status + r.brief + r.kaarten[0]), "volledig Engels");
    });
  }
  stel([{ van: 960, tot: 1500 }]);
  await geval("nl morgen", {}, r => assert.match(r.status, /^Vanaf morgen 06:00: /));
  await geval("en morgen", { taal: "en" }, r => assert.match(r.status, /^From tomorrow 06:00: /));
  stel([{ van: 2880, tot: 3500 }]);
  await geval("nl overmorgen", {}, r => { assert.match(r.status, /^Vanaf vr 24 jul, 14:00: code geel voor mist\./); assert.match(r.brief, /vanaf vr 24 jul, 14:00\./); });
  await geval("en overmorgen", { taal: "en" }, r => { assert.match(r.status, /^From Fri 24 Jul, 14:00: yellow warning for fog\./); assert.match(r.brief, /from Fri 24 Jul, 14:00\./); });

  /* Nu geel, straks oranje: de hoofdregel en briefing noemen wat nu geldt; oranje staat er met begintijd bij. */
  stel([{ van: -60, tot: 600 }, { van: 960, tot: 1500, kleur: "orange", fenomeen: "wind" }]);
  await geval("nl nu geel straks oranje", {}, r => {
    assert.match(r.status, /^Code geel 1 officiële waarschuwing: mist\. Vanaf morgen 06:00: code oranje voor wind\. Bekijk de waarschuwingen$/); assert.equal(r.ernst, "geel");
    assert.match(r.brief, /^Officiële weerwaarschuwing: code geel voor mist\./); assert.equal(r.kaarten.length, 2); assert.equal(r.kaarten.filter(k => /Nog niet van kracht/.test(k)).length, 1);
  });
  await geval("en nu geel straks oranje", { taal: "en" }, r => assert.match(r.status, /^Code yellow 1 official warning: fog\. From tomorrow 06:00: orange warning for wind\. View the warnings$/));

  /* Overgang van aangekondigd naar geldend in een open pagina, zonder herladen: ingang is 4 seconden na het laden. */
  for (const taal of ["nl", "en"]) {
    stel([{ van: 180, tot: 600 }]);
    await geval("overgang " + taal, { taal, minuten: 180 - 6 / 60 }, async (r, page) => {
      assert.match(r.status, taal === "nl" ? /^Vanaf vandaag 17:00/ : /^From today 17:00/);
      await page.waitForFunction(() => !document.querySelector("[data-waarsch-vanaf]"), null, { timeout: 15000 }); await page.waitForTimeout(400);
      const na = await lees(page);
      assert.match(na.status, taal === "nl" ? /^Code geel 1 officiële waarschuwing: mist\. Bekijk/ : /^Code yellow 1 official warning: fog\. View/);
      assert.match(na.brief, taal === "nl" ? /^Officiële weerwaarschuwing: code geel voor mist\./ : /^Official weather warning: yellow warning for fog\./);
      assert(!/Nog niet van kracht|Not yet in effect/.test(na.blok)); assert.equal(na.ernst, "geel");
    });
  }

  /* Niet aan de plaats te koppelen (landfeed): "geldt nu" alleen voor wat al is ingegaan. */
  const NIET = { nl: "Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen.", en: "We cannot yet tell whether this applies to this place." };
  for (const [naam, lijst, nl, en] of [
    ["elders later", [{ van: 960, tot: 1500, kleur: "orange", fenomeen: "wind" }], "In Nederland is aangekondigd: code oranje voor wind (Flevoland) vanaf morgen 06:00.", "In the Netherlands: announced: orange warning for wind (Flevoland) from tomorrow 06:00."],
    ["elders nu", [{ van: -60, tot: 600 }], "In Nederland geldt nu code geel voor mist (Flevoland).", "In the Netherlands: yellow warning for fog (Flevoland)."],
    ["elders zonder begintijd", [{ van: null, tot: 600 }], "In Nederland geldt nu code geel voor mist (Flevoland).", "In the Netherlands: yellow warning for fog (Flevoland)."],
    ["elders nu en later", [{ van: -60, tot: 600 }, { van: 960, tot: 1500, kleur: "orange", fenomeen: "wind" }], "In Nederland geldt nu code geel voor mist (Flevoland). Aangekondigd: code oranje voor wind (Flevoland) vanaf morgen 06:00.", "In the Netherlands: yellow warning for fog (Flevoland). Announced: orange warning for wind (Flevoland) from tomorrow 06:00."]
  ]) { stelAtom(lijst); for (const taal of ["nl", "en"]) await geval(naam + " " + taal, { taal }, r => assert.equal(r.status, (taal === "nl" ? nl : en) + " " + NIET[taal])); }
  /* Verenigde Staten: zwaarste melding blijft leidend (bestaand contract), met begintijd in kaart, statusregel en briefing. */
  const nws = globalThis.fetch;
  globalThis.fetch = async url => /nominatim/i.test(String(url)) ? antwoord(JSON.stringify({ address: { country_code: "us" } })) : String(url).includes("api.weather.gov") ? antwoord(JSON.stringify({ features: [{ properties: { event: "Winter Storm Watch", severity: "Severe", status: "Actual", description: "Heavy snow possible.", onset: iso(960), ends: iso(1500), areaDesc: "Miami" } }] })) : nws(url);
  for (const taal of ["nl", "en"]) await geval("vs aangekondigd " + taal, { taal, plek: "lat=25.76&lon=-80.19&plaats=Miami&land=US" }, r => {
    assert.match(r.brief, taal === "nl" ? /^Officiële weerwaarschuwing: [^.]+\. Gaat in: morgen 06:00\. / : /^Official weather warning: Winter Storm Watch\. Starts: tomorrow 06:00\. /);
    assert.match(r.status, taal === "nl" ? /^Vanaf morgen 06:00: code oranje voor / : /^From tomorrow 06:00: /); assert.match(r.kaarten[0], taal === "nl" ? /Gaat in: morgen 06:00\./ : /Starts: tomorrow 06:00\./);
  });
  console.log(`Aangekondigde waarschuwingen (route tot browser): ${n} situaties geslaagd (NL/EN, 320 tot 1440px): begintijd zichtbaar, nooit als nu geldend, overgang zonder herladen, ook zonder plaatskoppeling.`);

  /* Berichttypen (docs/meteoalarm/berichttypen.md): intrekking, vervanging en officiële kleur tot op het scherm. */
  globalThis.fetch = nws; // weer de gewone nagebootste bron
  const GEEN = /^(Geen officiële weerwaarschuwingen|No official weather warnings)/, voor = n;
  const alert = (m, velden, wijzig = {}) => { const { alert: a } = JSON.parse(CAP([m])).warnings[0]; for (const i of a.info) Object.assign(i, wijzig); return { alert: { sender: "dienst", sent: iso(-30), status: "Actual", msgType: "Alert", ...velden, info: a.info } }; };
  const verwijs = (id, afzender = "dienst") => `${afzender},${id},${iso(-30)}`, geel = { van: -60, tot: 600 }, oranje = { ...geel, kleur: "orange", fenomeen: "wind" }, oud = alert(geel, { identifier: "a" });
  const groenItem = `<entry><cap:areaDesc>Namur</cap:areaDesc><cap:expires>${iso(600)}</cap:expires><cap:message_type>Update</cap:message_type><cap:status>Actual</cap:status><title>Green Fog Warning issued for Belgium - Namur</title></entry>`;
  const usMelding = (id, event, o) => ({ properties: { id, event, sender: "w-nws", sent: iso(-30), status: "Actual", messageType: "Alert", severity: "Severe", urgency: "Expected", onset: iso(-60), expires: iso(300), ends: iso(600), description: "Official text.", ...o } });
  const GEVALLEN = [
    ["oranje met lagere severity", { cap: [alert(oranje, { identifier: "a" }, { severity: "Moderate" })] }, [/^Code oranje 1 officiële waarschuwing: wind\./, /^Code orange 1 official warning: wind\./], "oranje", 1],
    ["ingetrokken", { cap: [oud, alert(geel, { identifier: "c", msgType: "Cancel", references: verwijs("a") })] }, [GEEN, GEEN], null, 0],
    ["intrekking met onjuiste afzender", { cap: [oud, alert(geel, { identifier: "c", msgType: "Cancel", references: verwijs("a", "ander") })] }, [/^Code geel 1 officiële waarschuwing: mist\./, /^Code yellow 1 official warning: fog\./], "geel", 1],
    ["opgeheven met groene update, andere blijft", { cap: [oud, alert(oranje, { identifier: "b" }), alert({ ...geel, tot: -31 }, { identifier: "c", msgType: "Update", references: verwijs("a") }, { responseType: ["AllClear"], parameter: [{ valueName: "awareness_level", value: "1; green; Minor" }] })] }, [/^Code oranje 1 officiële waarschuwing: wind\./, /^Code orange 1 official warning: wind\./], "oranje", 1],
    ["vervangen door oranje", { cap: [oud, alert(oranje, { identifier: "b", msgType: "Update", references: verwijs("a") })] }, [/^Code oranje 1 officiële waarschuwing: wind\./, /^Code orange 1 official warning: wind\./], "oranje", 1],
    ["groene landfeed België", { atom: `<feed>${groenItem}</feed>` }, [GEEN, GEEN], null, 0, "lat=50.46&lon=4.86&plaats=Namen&land=BE"],
    ["NWS watch opgewaardeerd", { nws: [usMelding("k", "Winter Storm Watch", { urgency: "Past", parameters: { VTEC: ["/O.UPG.KIWX.WS.A.0008.000000T0000Z-251111T0000Z/"] } }), usMelding("w", "Winter Storm Warning")] }, [/ 1 officiële waarschuwing/, / 1 official warning/], undefined, 1, "lat=41.68&lon=-86.25&plaats=South+Bend&land=US"]
  ];
  for (const [naam, b, verwacht, ernst, kaarten, plek] of GEVALLEN) for (const taal of ["nl", "en"]) for (const breed of [390, 1440]) {
    bron = { cap: b.cap ? JSON.stringify({ warnings: b.cap }) : null, atom: b.atom || null, nws: b.nws, land: (/land=(\w\w)/.exec(plek || "") || ["", "nl"])[1].toLowerCase() };
    await geval(`${naam} ${taal} ${breed}`, { taal, breed, ...(plek ? { plek } : {}) }, (r, page) => page.evaluate(() => [...document.querySelectorAll("#waarschuwingen .waarsch")].map(k => k.getAttribute("data-ui-severity"))).then(kleur => {
      assert.match(r.status, verwacht[taal === "en" ? 1 : 0]); assert.equal(r.kaarten.length, kaarten); if (ernst !== undefined) { assert.equal(r.ernst, ernst); assert.deepEqual(kleur, ernst ? [ernst] : [], "kaartkleur gelijk aan de kop"); }
      assert(!/Watch|waakzaamheid/i.test(r.status + r.blok), "vervangen melding is nergens zichtbaar");
    }));
  }
  console.log(`Berichttypen op het scherm: ${n - voor} situaties geslaagd (NL/EN, 390 en 1440px): intrekking, opheffing, vervanging, kleur, groene landfeed en NWS.`);
} finally { await browser.close(); server.close(); }

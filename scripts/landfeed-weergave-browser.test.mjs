/* Landfeed en losse berichten op het finale artifact (public/): van nagebootste bron via de echte route tot de
   zichtbare tekst. Bewaakt dat een onvolledige set nooit als "geen waarschuwing" verschijnt. Geen netwerk. */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ongeldigeFeeds } from "./fixtures/ongeldige-xml.mjs";
import { onRequest } from "../functions/api/waarschuwingen.js";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { bouw } = require("../data.js");
const { vindBrowser } = require("./vind-browser.js");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

const START = Date.parse("2026-07-22T12:00:00Z"), klok = START - performance.now();
Date.now = () => Math.round(performance.now() + klok);
const iso = min => new Date(START + min * 60000).toISOString(), BASIS = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands/";
const uuid = n => `0000000${n}-0000-4000-8000-000000000000`, HIER = "52.2,5 52.2,5.5 52.5,5.5 52.5,5 52.2,5", ELDERS = "53,6.2 53,7 53.4,7 53.4,6.2 53,6.2";
function melding(n, gebied, niveau, kleur, tot = 600, van = null) {
  const info = (t, d) => `<info><language>${t}</language><category>Met</category><event>Wind</event><urgency>Expected</urgency><severity>Moderate</severity><certainty>Observed</certainty><onset>${iso(van ?? -60)}</onset><expires>${iso(tot)}</expires><description>${d}</description><parameter><valueName>awareness_level</valueName><value>${niveau}; x; x</value></parameter><parameter><valueName>awareness_type</valueName><value>1; Wind</value></parameter><area><areaDesc>Flevoland</areaDesc><polygon>${gebied}</polygon></area></info>`;
  return { url: BASIS + uuid(n), xml: `<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>id${n}</identifier><sender>noreply@knmi.nl</sender><sent>${iso(-60)}</sent><status>Actual</status><msgType>Alert</msgType><scope>Public</scope>${info("en-GB", "Official English text.")}${info("nl-NL", "Officiële tekst.")}</alert>`,
    item: `<entry><id>${BASIS + uuid(n)}</id><updated>${iso(-60)}</updated><cap:areaDesc>Flevoland</cap:areaDesc>${van === null ? "" : `<cap:onset>${iso(van)}</cap:onset>`}<cap:expires>${iso(tot)}</cap:expires><cap:identifier>id${n}</cap:identifier><link type="application/cap+xml" href="${BASIS + uuid(n)}"/><title>${kleur} Wind Warning issued for The Netherlands - Flevoland</title></entry>` };
}
const OPEN = '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2"><title>MeteoAlarm</title><author><name>meteoalarm.org</name></author>';
const feed = (m, min = -3) => `${OPEN}<id>tag:meteoalarm.org,2021-02-19:NL</id><updated>${iso(min)}</updated>${m.map(x => x.item).join("")}</feed>`;
let bron = {};
const A = t => new Response(t), WEG = () => new Response("", { status: 503 });
globalThis.fetch = async url => { const u = String(url);
  if (/nominatim/i.test(u)) return A('{"address":{"country_code":"nl"}}');
  if (u.includes("legacy-atom")) return A(bron.feed);
  const m = (bron.meldingen || []).find(x => x.url === u); return m ? A(m.xml) : WEG(); };

const forecast = (() => { const d = bouw({ temp: u => 14 + 4 * Math.sin(u / 24 * Math.PI * 2), pp: () => 5, pr: () => 0, som: 0 }), h = d.hourly;
  h.rain = h.precipitation.slice(); h.showers = Array(h.time.length).fill(0); h.snowfall = Array(h.time.length).fill(0);
  Object.assign(d.current, { rain: 0, showers: 0, snowfall: 0, visibility: 15000 }); d.latitude = 52.35; d.longitude = 5.26; d.daily.sunshine_duration = d.daily.time.map(() => 10800); return d; })();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
const log = console.log; for (const k of ["log", "warn"]) console[k] = () => {};
const server = http.createServer(async (req, res) => { const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/api/waarschuwingen") { const r = await onRequest({ request: new Request("https://watishetweer.nl" + req.url), env: {}, waitUntil: () => {} }); res.writeHead(r.status, { "content-type": "application/json" }); res.end(await r.text()); return; }
  const file = path.join(ROOT, u.pathname === "/" ? "index.html" : u.pathname);
  if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }); fs.createReadStream(file).pipe(res); } else { res.writeHead(404); res.end(); } });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const pad = vindBrowser(), browser = await chromium.launch({ headless: true, ...(pad ? { executablePath: pad } : {}) });
const GEEN = /Geen officiële weerwaarschuwingen|No official weather warnings/;
const hier = melding(1, HIER, 2, "Yellow"), kort = melding(3, HIER, 2, "Yellow", 1), elders = melding(2, ELDERS, 3, "Orange");
const hierStraks = melding(4, HIER, 2, "Yellow", 1500, 960), eldersStraks = melding(5, ELDERS, 3, "Orange", 1500, 960);
const SITUATIES = [
  ["waarschuwing hier", { feed: feed([hier, elders]), meldingen: [hier, elders] }, [/^Code geel 1 officiële waarschuwing: wind\./, /^Code yellow 1 official warning: wind\./], 1],
  ["alleen elders, volledig opgehaald", { feed: feed([elders]), meldingen: [elders] }, [GEEN, GEEN], 0],
  ["lege recente landfeed", { feed: feed([]) }, [GEEN, GEEN], 0],
  ["één link onbereikbaar", { feed: feed([elders]) }, [/^In Nederland geldt nu code oranje voor wind \(Flevoland\)\. Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen\./, /^In the Netherlands: orange warning for wind \(Flevoland\)/], 0],
  ...[["kale landfeed", "<feed></feed>"], ["landfeed zonder land-ID", `${OPEN}<updated>${iso(-3)}</updated></feed>`], ["landfeed zonder tijdstempel", `${OPEN}<id>tag:meteoalarm.org,2021-02-19:NL</id></feed>`]]
    .map(([k, f]) => [k, { feed: f }, [/^Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald\.$/, /^Official weather warnings are temporarily unavailable\.$/], 0]),
  ["hier bekend, ander bericht onbereikbaar", { feed: feed([hier, elders]), meldingen: [hier] },
    [/^Code geel 1 officiële waarschuwing: wind\. Mogelijk niet compleet\. Bekijk de waarschuwing$/, /^Code yellow 1 official warning: wind\. May be incomplete\. View the warning$/], 1,
    [/Deze lijst is mogelijk niet compleet: we konden niet alle officiële waarschuwingen controleren\. In Nederland geldt nu code oranje voor wind \(Flevoland\)\. Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen\. Kijk voor de zekerheid op knmi\.nl\.\s*Code geel: wind/,
      /This list may be incomplete: we could not check all official warnings\. In the Netherlands: orange warning for wind \(Flevoland\)\. We cannot yet tell whether this applies to this place\. Check knmi\.nl to be sure\.\s*Yellow warning for wind/]],
  ["hier bekend maar net verlopen, ander bericht onbereikbaar", { feed: feed([kort, elders]), meldingen: [kort], sprong: 2 * 60000 },
    [/^Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald\.$/, /^Official weather warnings are temporarily unavailable\.$/], 0],
  /* Aangekondigd (START is 14:00 Nederlandse tijd; +960 minuten is morgen 06:00): nooit "geldt nu". */
  ["aangekondigd voor hier", { feed: feed([hierStraks]), meldingen: [hierStraks] }, [/^Vanaf morgen 06:00: code geel voor wind\. Bekijk de waarschuwing$/, /^From tomorrow 06:00: yellow warning for wind\. View the warning$/], 1],
  ["aangekondigd bericht onbereikbaar", { feed: feed([eldersStraks]) }, [/^In Nederland is aangekondigd: code oranje voor wind \(Flevoland\) vanaf morgen 06:00\. Of dit ook/, /^In the Netherlands: announced: orange warning for wind \(Flevoland\) from tomorrow 06:00\. We cannot/], 0],
  ["aangekondigd voor hier, ander aangekondigd bericht onbereikbaar", { feed: feed([hierStraks, eldersStraks]), meldingen: [hierStraks] },
    [/^Vanaf morgen 06:00: code geel voor wind\. Mogelijk niet compleet\. Bekijk de waarschuwing$/, /^From tomorrow 06:00: yellow warning for wind\. May be incomplete\. View the warning$/], 1,
    [/controleren\. In Nederland is aangekondigd: code oranje voor wind \(Flevoland\) vanaf morgen 06:00\. Of dit ook/, /warnings\. In the Netherlands: announced: orange warning for wind \(Flevoland\) from tomorrow 06:00\. We cannot/]],
  ["geldt hier, een geldend en een aangekondigd bericht onbereikbaar", { feed: feed([hier, elders, eldersStraks]), meldingen: [hier] },
    [/^Code geel 1 officiële waarschuwing: wind\. Mogelijk niet compleet\./, /^Code yellow 1 official warning: wind\. May be incomplete\./], 1,
    [/In Nederland geldt nu code oranje voor wind \(Flevoland\)\. Aangekondigd: code oranje voor wind \(Flevoland\) vanaf morgen 06:00\. Of dit ook/, /In the Netherlands: orange warning for wind \(Flevoland\)\. Announced: orange warning for wind \(Flevoland\) from tomorrow 06:00\. We cannot/]],
  /* Landfeed: al actief. Bericht: in beide talen pas morgen. Nooit als aankondiging en nooit als "geen waarschuwing". */
  ["bericht gaat later in dan de landfeed zegt", { feed: feed([{ item: hierStraks.item.replace(iso(960), iso(-60)) }]), meldingen: [hierStraks] },
    [/^In Nederland geldt nu code geel voor wind \(Flevoland\)\. Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen\./, /^In the Netherlands: yellow warning for wind \(Flevoland\)/], 0],
  ["lege landfeed met kapotte XML", { feed: feed([]).replace("</feed>", "<author><name>x</author></name></feed>") }, [/konden tijdelijk niet worden opgehaald/, /temporarily unavailable/], 0],
  ["lege landfeed met dubbel attribuut", { feed: ongeldigeFeeds(iso(-3)).ongeldig["dubbel attribuut op feed"] }, [/konden tijdelijk niet worden opgehaald/, /temporarily unavailable/], 0],
  ["lege landfeed met id en updated uit een andere naamruimte", { feed: ongeldigeFeeds(iso(-3)).verkeerdeKop["id en updated uit een andere naamruimte"] }, [/konden tijdelijk niet worden opgehaald/, /temporarily unavailable/], 0],
  ["verouderde lege landfeed", { feed: feed([], -45) }, [/konden tijdelijk niet worden opgehaald/, /temporarily unavailable/], 0]
];
let n = 0;
try {
  /* Onafhankelijk oordeel: de XML-lezer van de browser zelf noemt ieder document in de lijst ongeldig en het ijkpunt geldig. */
  const X = ongeldigeFeeds(iso(-3)), toets = await browser.newPage(), oordeel = await toets.evaluate(lijst => lijst.map(([naam, x]) => {
    const d = new DOMParser().parseFromString(x, "application/xml"); return [naam, d.getElementsByTagName("parsererror").length > 0]; }), Object.entries({ ijkpunt: X.goed, ...X.ongeldig }));
  assert.deepEqual(oordeel.filter(([naam, fout]) => fout === (naam === "ijkpunt")).map(([naam]) => naam), [], "de browser oordeelt anders over deze documenten");
  /* Ook voor de naamruimten: volgens de browser zijn deze documenten welgevormd, maar is de verplichte Atom-kop niet eenduidig. */
  const koppen = await toets.evaluate(lijst => lijst.map(([naam, x]) => { const A = "http://www.w3.org/2005/Atom", d = new DOMParser().parseFromString(x, "application/xml"), k = [...d.documentElement.children], van = n => k.filter(e => e.localName === n);
    const atom = l => l.every(e => e.namespaceURI === A), een = n => van(n).length === 1 && atom(van(n)) && !van(n)[0].children.length;
    return [naam, d.getElementsByTagName("parsererror").length === 0, een("id") && een("title") && een("updated") && van("author").length > 0 && atom(van("author")) && atom(van("entry")) && !k.some(e => e.namespaceURI.includes(":cap:"))]; }), Object.entries({ ijkpunt: X.goed, ...X.goedeKop, ...X.verkeerdeKop }));
  assert.deepEqual(koppen.filter(([naam, welgevormd, eenduidig]) => !welgevormd || eenduidig !== !Object.hasOwn(X.verkeerdeKop, naam)).map(([naam]) => naam), [], "de browser oordeelt anders over deze feedkoppen");
  await toets.close(); const documenten = oordeel.length - 1, verkeerd = Object.keys(X.verkeerdeKop).length;
  for (const [naam, b, verwacht, kaarten, blok] of SITUATIES) for (const taal of ["nl", "en"]) for (const breed of [390, 1440]) {
    bron = b;
    const context = await browser.newContext({ viewport: { width: breed, height: 900 }, serviceWorkers: "block" }), page = await context.newPage(), fouten = [];
    page.on("pageerror", e => fouten.push(String(e)));
    await page.addInitScript(({ forecast, start, taal }) => { const Echt = Date, begin = Echt.now();
      window.Date = class extends Echt { constructor(...a) { super(...(a.length ? a : [start + Echt.now() - begin])); } static now() { return start + Echt.now() - begin; } };
      try { if (taal === "en") localStorage.setItem("weerbriefing.taal.v1", JSON.stringify(taal)); } catch (e) {}
      const eigen = window.fetch.bind(window), ok = x => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
      window.fetch = (url, o) => { const u = String(url); return u.includes("/api/waarschuwingen") ? eigen(url, o) : Promise.resolve(ok(u.includes("api.open-meteo.com/v1/forecast") ? forecast : u.includes("/api/neerslag") ? { nowcast: null, actueel: null, bron: "test" } : {})); };
    }, { forecast, start: START + (b.sprong || 0), taal });
    await page.goto(`http://127.0.0.1:${server.address().port}/?lat=52.35&lon=5.26&plaats=Almere&land=NL${taal === "en" ? "&taal=en" : ""}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => { const s = document.getElementById("waarschuwingstatus"); return s && s.textContent.trim() && !document.querySelector("[data-ui-warning-loading]"); }, null, { timeout: 15000 });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => ({ status: document.getElementById("waarschuwingstatus").textContent.replace(/\s+/g, " ").trim(), blok: document.getElementById("waarschuwingen").textContent.replace(/\s+/g, " ").trim(), voorbehoud: !!document.querySelector("#waarschuwingen .waarsch-onvolledig, .waarsch-status-onvolledig"), kaarten: document.querySelectorAll("#waarschuwingen .waarsch").length, over: document.documentElement.scrollWidth - innerWidth }));
    const L = `${naam} (${taal}, ${breed} px): ${JSON.stringify(r)}`;
    assert.match(r.status, verwacht[taal === "en" ? 1 : 0], L); assert.equal(r.kaarten, kaarten, L); assert.equal(r.voorbehoud, !!blok, L + " voorbehoud alleen bij een onvolledige set met kaart"); if (blok) assert.match(r.blok, blok[taal === "en" ? 1 : 0], L);
    if (process.env.WIW_BEELDEN) await page.screenshot({ path: path.join(process.env.WIW_BEELDEN, `${naam.replace(/[^a-z]+/gi, "-")}-${taal}-${breed}.png`) });
    if (blok && process.env.WIW_BEELDEN) await page.locator("#waarschuwingen").screenshot({ path: path.join(process.env.WIW_BEELDEN, `blok-${taal}-${breed}.png`) }); if (!verwacht.includes(GEEN)) assert.doesNotMatch(r.status, GEEN, L);
    assert(r.over <= 0, L); assert.deepEqual(fouten, [], L); n++; await context.close();
  }
  log(`Landfeed in de browser: ${n} situaties geslaagd (NL/EN, 390 en 1440 px): kaart, bewezen geen waarschuwing, onvolledig en verouderd elk met de juiste tekst; ${documenten} ongeldige XML-documenten en ${verkeerd} verkeerde feedkoppen ook door de browser zelf afgekeurd.`);
} finally { await browser.close(); server.close(); }
process.exit(0);

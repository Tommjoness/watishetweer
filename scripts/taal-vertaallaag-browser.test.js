"use strict";

/*
 * Browsertest van de vertaallaag zelf, los van de weerapp: zinsblokken met
 * opmaak, losse labels, attributen, documenttitel, latere updates door de
 * app, getallen, translate="no" en de rem tegen heen-en-weer schrijven.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const TAAL = path.join(__dirname, "..", "taal");
const bron = ["vertaalkern.js", "eenheden.js", "vertaallaag.js"].map(f => fs.readFileSync(path.join(TAAL, f), "utf8")).join("\n;\n");

const woordenboek = `window.WeatherNowWoordenboekEn = {
  exact: { "Beschrijving van de pagina.": "Description of the page.", "Deeltitel": "Share title", "Neerslag": "Precipitation", "Droog": "Dry", "Zoek een plaats": "Search for a place", "Weer vandaag": "Weather today", "Morgen": "Tomorrow", "Vragen of feedback?": "Questions or feedback?", "Mail naar": "Email", "Mail naar support@watishetweer.nl": "Email support@watishetweer.nl" },
  patronen: [
    [/^Vannacht koelt het af naar ongeveer (\\d+) graden\\.$/, (m) => "Tonight it cools to about " + m[1] + " degrees."],
    [/^Deel het weer voor (.+)$/, (m) => "Share the weather for " + m[1]],
    [/^(\\d+) graden$/, (m) => m[1] + " degrees"],
    [/^Officiële titel: (.+) · Bron: (.+)$/, (m) => "Official title: " + m[1] + " · Source: " + m[2]]
  ],
  eigennamen: ["Almere"]
};`;

const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Weer vandaag</title>
<meta name="description" content="Beschrijving van de pagina."><meta property="og:title" content="Deeltitel"><meta property="og:description" content="Beschrijving van de pagina.">
<meta name="twitter:title" content="Deeltitel"><meta name="twitter:description" content="Beschrijving van de pagina.">
<meta name="robots" content="Neerslag"><meta property="og:site_name" content="Neerslag"><link rel="canonical" href="https://watishetweer.nl/">
<script type="application/ld+json">{"name":"Neerslag"}</script></head><body>
<h2 id="kop">Neerslag</h2>
<p id="zin">Vannacht koelt het af naar ongeveer <b id="vet">12 graden</b>.</p>
<div id="tegel"><span>Neerslag</span><span>0,4 mm</span></div>
<button id="knop" aria-label="Deel het weer voor Almere">Almere</button>
<input id="zoek" placeholder="Zoek een plaats">
<p id="vast" translate="no">Neerslag</p>
<p id="onbekend">Dit staat niet in het woordenboek.</p>
<p id="later">Droog</p>
<p id="officieel">Officiële titel: <span lang="en" id="titel">Flood Watch</span> · Bron: National Weather Service</p>
<p id="bron" lang="en">Heavy rain may cause flooding.</p>
<p id="contact"><span>Vragen of feedback?</span> <span id="mail">Mail naar <a id="mailto" href="mailto:support@watishetweer.nl">support@watishetweer.nl</a></span></p>
</body></html>`;

(async () => {
  const browser = await chromium.launch({ executablePath: require("./vind-browser.js").vindBrowser() || undefined });
  const page = await browser.newPage();
  const fouten = [];
  page.on("pageerror", e => fouten.push(e.message));
  await page.setContent(html);
  await page.addScriptTag({ content: bron + "\n" + woordenboek });
  await page.evaluate(() => {
    window.__staat = window.WeatherNowVertaallaag.start({ kern: window.WeatherNowVertaalkern, eenheden: window.WeatherNowTaalEenheden, woordenboek: window.WeatherNowWoordenboekEn, taal: "en-GB" });
  });

  const lees = () => page.evaluate(() => ({
    lang: document.documentElement.lang,
    titel: document.title,
    kop: document.getElementById("kop").textContent,
    zin: document.getElementById("zin").textContent,
    vet: document.getElementById("vet") && document.getElementById("vet").textContent,
    vetInZin: !!document.querySelector("#zin > b#vet"),
    tegel: [...document.querySelectorAll("#tegel span")].map(s => s.textContent),
    knopLabel: document.getElementById("knop").getAttribute("aria-label"),
    knop: document.getElementById("knop").textContent,
    zoek: document.getElementById("zoek").getAttribute("placeholder"),
    vast: document.getElementById("vast").textContent,
    onbekend: document.getElementById("onbekend").textContent,
    officieel: document.getElementById("officieel").textContent,
    titelBlijftEn: document.getElementById("titel") && document.getElementById("titel").getAttribute("lang") === "en" && document.getElementById("titel").parentElement.id === "officieel",
    bron: document.getElementById("bron").textContent,
    contact: document.getElementById("contact").textContent,
    mailtoInZin: !!document.querySelector("#contact #mail > a#mailto[href='mailto:support@watishetweer.nl']"),
    ontbreekt: [...window.__WIW_TAAL_ONTBREEKT__]
  }));

  let r = await lees();
  assert.equal(r.lang, "en-GB");
  assert.equal(r.titel, "Weather today", "documenttitel wordt vertaald");
  assert.equal(r.kop, "Precipitation");
  assert.equal(r.zin, "Tonight it cools to about 12 degrees.", "zin met vet getal wordt als geheel vertaald");
  assert(r.vetInZin && r.vet === "12 degrees", "het vette deel blijft hetzelfde element met Engelse inhoud");
  assert.deepEqual(r.tegel, ["Precipitation", "0.4 mm"], "label en waarde apart; decimaalkomma wordt punt");
  assert.equal(r.knopLabel, "Share the weather for Almere", "aria-label wordt vertaald");
  assert.equal(r.knop, "Almere", "eigennaam blijft staan");
  assert.equal(r.zoek, "Search for a place", "placeholder wordt vertaald");
  assert.equal(r.vast, "Neerslag", "translate=no blijft onaangeroerd");
  assert.equal(r.onbekend, "Dit staat niet in het woordenboek.", "zonder vertaling blijft de tekst heel en Nederlands");
  assert.deepEqual(r.ontbreekt, ["Dit staat niet in het woordenboek."], "alleen de onvertaalde tekst wordt gemeld");
  assert.equal(r.officieel, "Official title: Flood Watch · Source: National Weather Service", "zin rond officiële Engelse titel wordt vertaald");
  assert(r.titelBlijftEn, "de officiële titel (lang=en) blijft hetzelfde element");
  assert.equal(r.bron, "Heavy rain may cause flooding.", "officiële Engelse brontekst blijft onaangeroerd en wordt niet gemeld");
  assert.equal(r.contact, "Questions or feedback? Email support@watishetweer.nl", "contactregel wordt vertaald");
  assert(r.mailtoInZin, "de mailto-link blijft een klikbare link na het vertalen (audit F03)");

  /* Latere updates door de app. */
  await page.evaluate(() => {
    document.getElementById("later").textContent = "Morgen";
    document.getElementById("zin").innerHTML = "Vannacht koelt het af naar ongeveer <b>7 graden</b>.";
    document.getElementById("knop").setAttribute("aria-label", "Deel het weer voor Oss");
    document.title = "Neerslag";
    const nieuw = document.createElement("p"); nieuw.id = "nieuw"; nieuw.textContent = "Droog"; document.body.appendChild(nieuw);
  });
  await page.waitForTimeout(50);
  r = await page.evaluate(() => ({
    later: document.getElementById("later").textContent,
    zin: document.getElementById("zin").textContent,
    knopLabel: document.getElementById("knop").getAttribute("aria-label"),
    titel: document.title,
    nieuw: document.getElementById("nieuw").textContent
  }));
  assert.deepEqual(r, { later: "Tomorrow", zin: "Tonight it cools to about 7 degrees.", knopLabel: "Share the weather for Oss", titel: "Precipitation", nieuw: "Dry" }, "updates na het laden worden direct vertaald");

  /* App-code die haar eigen tekst bewaakt ("staat er niet X, zet X"): door
     vertalen-bij-schrijven ontstaat geen heen-en-weer en blijft het Engels. */
  const bewaakt = await page.evaluate(async () => {
    const el = document.createElement("p"); el.id = "bewaakt"; document.body.appendChild(el);
    let schrijfacties = 0;
    const zet = () => { if (el.textContent !== "Droog") { schrijfacties++; el.textContent = "Droog"; } };
    const obs = new MutationObserver(zet);
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    zet();
    await new Promise(r => setTimeout(r, 300));
    obs.disconnect();
    return { tekst: el.textContent, schrijfacties, ontbreekt: [...window.__WIW_TAAL_ONTBREEKT__].filter(t => t.startsWith("↻")) };
  });
  assert.equal(bewaakt.tekst, "Dry", "bewaakte tekst staat in het Engels");
  assert(bewaakt.schrijfacties <= 25, `geen eindeloze lus (${bewaakt.schrijfacties} schrijfacties)`);

  /* Een app die de Nederlandse tekst steeds terugzet, laat de pagina niet vastlopen. */
  const duur = await page.evaluate(async () => {
    const el = document.getElementById("later");
    const obs = new MutationObserver(() => { if (el.textContent !== "Droog") el.textContent = "Droog"; });
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    const t0 = performance.now();
    el.textContent = "Droog";
    await new Promise(r => setTimeout(r, 300));
    obs.disconnect();
    return performance.now() - t0;
  });
  assert(duur < 2000, `heen-en-weer schrijven wordt geremd (duurde ${Math.round(duur)} ms)`);

  /* Metadata in de head: alleen description, og:title, og:description en twitter:*; de rest blijft staan. */
  const metaLees = () => page.evaluate(() => {
    const c = s => document.querySelector(s).getAttribute("content");
    return { d: c('meta[name="description"]'), ogt: c('meta[property="og:title"]'), ogd: c('meta[property="og:description"]'), twt: c('meta[name="twitter:title"]'), twd: c('meta[name="twitter:description"]'),
      robots: c('meta[name="robots"]'), site: c('meta[property="og:site_name"]'), canonical: document.querySelector('link[rel="canonical"]').getAttribute("href"),
      ld: document.querySelector('script[type="application/ld+json"]').textContent, ontbreekt: [...window.__WIW_TAAL_ONTBREEKT__] };
  });
  let mr = await metaLees();
  assert.deepEqual([mr.d, mr.ogt, mr.ogd, mr.twt, mr.twd], ["Description of the page.", "Share title", "Description of the page.", "Share title", "Description of the page."], "beschrijvende metadata wordt vertaald");
  assert.deepEqual([mr.robots, mr.site, mr.canonical, mr.ld], ["Neerslag", "Neerslag", "https://watishetweer.nl/", '{"name":"Neerslag"}'], "andere metatags, canonical en JSON-LD blijven onaangeroerd");
  /* De app zet de Nederlandse tekst terug (zoals herstelRouteSeo) of voegt een tag toe zonder vertaling. */
  await page.evaluate(() => {
    document.querySelector('meta[name="description"]').setAttribute("content", "Beschrijving van de pagina.");
    const m = document.createElement("meta"); m.setAttribute("property", "og:description"); m.setAttribute("content", "Geen vertaling voor deze beschrijving."); m.id = "extra"; document.head.appendChild(m);
  });
  await page.waitForTimeout(50);
  mr = await metaLees();
  const extra = await page.evaluate(() => document.getElementById("extra").getAttribute("content"));
  assert.equal(mr.d, "Description of the page.", "teruggezette Nederlandse metadata wordt opnieuw vertaald");
  assert.equal(extra, "Geen vertaling voor deze beschrijving.", "metadata zonder vertaling blijft heel en Nederlands");
  assert(mr.ontbreekt.includes("Geen vertaling voor deze beschrijving."), "metadata zonder vertaling wordt gemeld aan de taalbewaker");

  /* C422: de finale dagneerslag-runtime leest een al vertaalde hoeveelheid
     terug. Test de echte runtime en het echte woordenboek, niet de teststub. */
  for (const width of [390, 1440]) for (const taal of ["nl", "en"]) {
    const dagPage = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      dagPage.on("pageerror", e => fouten.push(e.message));
      await dagPage.setContent('<html lang="nl"><body><div id="days"></div></body></html>');
      await dagPage.evaluate(() => {
        window.S = { d: { current: { time: "2026-12-26T14:00" }, daily: { time: ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"] } } };
        window.tekenTestDagen = () => {
          document.getElementById("days").innerHTML = ["40%", "40%", '40%<small class="q1-dag-mm">2,4 mm</small>', "0%", "–", '80%<small class="wiw-dag-onzeker">hoeveelheid onzeker</small>', '20%<small class="q1-dag-mm">0,1 mm</small>']
            .map((inhoud, i) => '<div class="row day" data-i="' + i + '"><div class="drain">' + inhoud + '</div></div>').join("");
        };
        window.tekenTestDagen();
      });
      for (const f of ["final-audit-20260901.js", "final-audit-runtime-20260901.js"]) {
        await dagPage.addScriptTag({ path: path.join(__dirname, f) });
      }
      if (taal === "en") {
        await dagPage.addScriptTag({ content: bron });
        await dagPage.addScriptTag({ path: path.join(TAAL, "en.js") });
        await dagPage.evaluate(() => window.WeatherNowVertaallaag.start({ kern: window.WeatherNowVertaalkern, eenheden: window.WeatherNowTaalEenheden, woordenboek: window.WeatherNowWoordenboekEn, taal: "en-GB" }));
      }
      const verwacht = taal === "en" ? [
        "Highest hourly chance of precipitation for the rest of today 40 per cent; amount uncertain",
        "Highest hourly chance of precipitation 40 per cent; amount uncertain",
        "Highest hourly chance of precipitation 40 per cent; expected precipitation for the whole day 2.4 mm",
        "Highest hourly chance of precipitation 0 per cent", "Precipitation data unknown",
        "Highest hourly chance of precipitation 80 per cent; amount uncertain",
        "Highest hourly chance of precipitation 20 per cent; expected precipitation for the whole day 0.1 mm"
      ] : [
        "Hoogste neerslagkans in één uur in de rest van vandaag 40 procent; hoeveelheid onzeker",
        "Hoogste neerslagkans in één uur 40 procent; hoeveelheid onzeker",
        "Hoogste neerslagkans in één uur 40 procent; verwachte neerslag over de hele dag 2,4 mm",
        "Hoogste neerslagkans in één uur 0 procent", "Neerslaggegevens onbekend",
        "Hoogste neerslagkans in één uur 80 procent; hoeveelheid onzeker",
        "Hoogste neerslagkans in één uur 20 procent; verwachte neerslag over de hele dag 0,1 mm"
      ];
      for (const ronde of [0, 1, 2, 3]) {
        if (ronde) await dagPage.evaluate(herbouw => {
          if (herbouw) window.tekenTestDagen();
          window.WeatherNowWeekNeerslagLabel();
        }, ronde === 2);
        // Wacht op de echte MutationObserver, daarna moet iedere naam exact kloppen.
        await dagPage.waitForFunction(verwacht => JSON.stringify([...document.querySelectorAll("#days .drain")].map(el => el.getAttribute("aria-label"))) === JSON.stringify(verwacht), verwacht, { timeout: 5000 });
        const staat = await dagPage.evaluate(() => ({
          onzeker: [...document.querySelectorAll("#days .wiw-dag-onzeker")].map(el => el.textContent.trim()),
          tijdvak: document.querySelectorAll("#days .wiw-vanaf-nu").length
        }));
        assert.deepEqual(staat.onzeker, Array(3).fill(taal === "en" ? "amount uncertain" : "hoeveelheid onzeker"), `C422 ${width}px ${taal} render ${ronde}: onzekerheidsklasse en tekst`);
        assert.equal(staat.tijdvak, 1, "C422: vandaag heeft precies één tijdvaklabel");
      }
    } finally { await dagPage.close(); }
  }

  assert.deepEqual(fouten, [], "geen paginafouten");
  await browser.close();
  console.log("Vertaallaag-browsertest geslaagd: zinsblokken met opmaak, losse labels, attributen, titel, metadata in de head, latere updates, getallen, translate=no en lusrem.");
})().catch(e => { console.error(e); process.exit(1); });

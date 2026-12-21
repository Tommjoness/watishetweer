"use strict";

/* Voorjaars-, mei- en zomervakantie (soort "vakantie") in de echte build, plus
   de zie-ook-links tussen de kerstpagina's (eigenaar, 12 oktober). Per pagina
   één moment vóór en één tijdens de vakantie, mobiel en desktop, Nederlands en
   Engels; in het Engels mag geen tekst onvertaald blijven. */

const fs = require("fs");
const path = require("path");
const http = require("http");
const assert = require("assert");
const { chromium } = require("playwright");
const { SEIZOENSPAGINAS } = require("./seizoenspagina.config.js");

const PUBLIC = path.join(__dirname, "..", "public");
for (const slug of ["voorjaarsvakantie", "meivakantie", "zomervakantie"]) if (!fs.existsSync(path.join(PUBLIC, slug, "index.html"))) throw new Error(`public/${slug}/index.html ontbreekt; draai eerst de build.`);

const mime = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".css": "text/css; charset=utf-8" };
const server = http.createServer((req, res) => {
  const pathname = (req.url || "/").split("?")[0];
  const rel = (pathname.endsWith("/") ? pathname + "index.html" : pathname).replace(/^\//, "");
  const file = path.join(PUBLIC, rel);
  if (file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { "content-type": mime[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res); return;
  }
  res.writeHead(404); res.end("not found");
});

/* Open-Meteo: 7 droge dagen met zon vanaf `start`, voor alle plaatsen. */
function antwoord(cfg, start) {
  const dagen = []; const t0 = Date.parse(start + "T00:00:00Z");
  for (let i = 0; i < 7; i++) dagen.push(new Date(t0 + i * 864e5).toISOString().slice(0, 10));
  return cfg.plaatsen.map(p => ({
    latitude: p.lat, longitude: p.lon, timezone: "Europe/Amsterdam", utc_offset_seconds: 3600,
    daily: { time: dagen, temperature_2m_min: dagen.map(() => 4.1), temperature_2m_max: dagen.map(() => 11.3), precipitation_sum: dagen.map(() => 0), snowfall_sum: dagen.map(() => 0), precipitation_probability_max: dagen.map(() => 10), sunshine_duration: dagen.map(() => 6 * 3600) }
  }));
}

const GEVALLEN = [
  { slug: "voorjaarsvakantie", nu: "2026-10-12T10:00:00Z", kop: "Voorjaarsvakantie 2027", aftellen: "124 dagen tot de voorjaarsvakantie in regio zuid", tabellen: 0, en: { kop: "Spring school holiday 2027", aftellen: "124 days to go until the spring school holiday in the southern region" },
    /* SEO-03: vooraf per regio de eerste verwachtingsdatum en de carnavalstoelichting bij de data van 2027. */
    melding: "In regio zuid begint de voorjaarsvakantie op zaterdag 13 februari 2027; de eerste weersverwachting voor die vakantiedagen verschijnt hier vanaf zondag 7 februari. In regio noord en midden begint de voorjaarsvakantie op zaterdag 20 februari 2027; de eerste weersverwachting voor die vakantiedagen verschijnt hier vanaf zondag 14 februari. De verwachting kan daarna nog veranderen.",
    enMelding: "In the southern region, the spring school holiday starts on Saturday 13 February 2027; the first forecast for those holiday days will appear here from Sunday 7 February. In the northern and central regions, the spring school holiday starts on Saturday 20 February 2027; the first forecast for those holiday days will appear here from Sunday 14 February. The forecast may still change after that.",
    jaaruitleg: [/^In 2027 vallen de adviesdata voor regio zuid niet samen met carnaval\. .*schoolgids/, /^In 2027, the recommended dates for the southern region do not coincide with carnival\. /] },
  { slug: "voorjaarsvakantie", nu: "2026-12-10T10:00:00Z", plaats: { lat: 52.351, lon: 5.265, land: "NL", label: "Almere" }, kop: "Voorjaarsvakantie 2027", aftellen: "72 dagen tot de voorjaarsvakantie in regio noord", tabellen: 0, en: { aftellen: "72 days to go until the spring school holiday in the northern region" },
    melding: "In regio noord begint de voorjaarsvakantie op zaterdag 20 februari 2027; de eerste weersverwachting voor die vakantiedagen verschijnt hier vanaf zondag 14 februari. De verwachting kan daarna nog veranderen.",
    enMelding: "In the northern region, the spring school holiday starts on Saturday 20 February 2027; the first forecast for those holiday days will appear here from Sunday 14 February. The forecast may still change after that." },
  { slug: "voorjaarsvakantie", nu: "2027-02-20T10:00:00Z", start: "2027-02-20", kop: "Voorjaarsvakantie 2027", aftellen: "Het is overal voorjaarsvakantie.", tabellen: 7, koppen: ["Zaterdag 20 februari alle regio's", "Maandag 22 februari regio noord en midden"], en: { aftellen: "It is the spring school holiday everywhere." } },
  { slug: "meivakantie", nu: "2026-10-12T10:00:00Z", kop: "Meivakantie 2027", aftellen: "194 dagen tot de meivakantie", tabellen: 0, en: { kop: "May school holiday 2027", aftellen: "194 days to go until the May school holiday" },
    jaaruitleg: [/^Scholen kunnen de meivakantie 2027 met een week uitbreiden\. Het ministerie van OCW geeft daarvoor de adviesdata 1 t\/m 9 mei 2027\. Die extra week is niet verplicht/, /^Schools can extend the 2027 May school holiday by one week\. .*1 to 9 May 2027.*optional/] },
  { slug: "meivakantie", nu: "2027-04-27T09:00:00Z", start: "2027-04-27", kop: "Meivakantie 2027", aftellen: "Het is meivakantie.", tabellen: 6, koppen: ["Dinsdag 27 april alle regio's", "Zondag 2 mei alle regio's"], en: { aftellen: "It is the May school holiday." } },
  { slug: "zomervakantie", nu: "2026-12-10T10:00:00Z", kop: "Zomervakantie 2027", aftellen: "212 dagen tot de zomervakantie in regio noord", tabellen: 0, en: { kop: "Summer school holiday 2027", aftellen: "212 days to go until the summer school holiday in the northern region" },
    intro: [/^Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen, voor de vakantiedagen binnen de 7-daagse verwachting\. De zomervakantie duurt zes weken/, /^For each day, .* within the 7-day forecast\. The summer school holiday lasts six weeks, but the forecast on this page only looks seven days ahead\./] },
  { slug: "zomervakantie", nu: "2027-08-25T09:00:00Z", start: "2027-08-25", kop: "Zomervakantie 2027", aftellen: "Het is zomervakantie in regio midden en zuid.", tabellen: 7, koppen: ["Woensdag 25 augustus regio midden en zuid", "Maandag 30 augustus regio zuid"], en: { aftellen: "It is the summer school holiday in the central and southern regions." } }
];

server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: require("./vind-browser.js").vindBrowser() || undefined });
  let gemeten = 0;
  try {
    for (const g of GEVALLEN) for (const taal of ["nl", "en"]) for (const breedte of [390, 1366]) {
      const cfg = SEIZOENSPAGINAS.find(p => p.slug === g.slug);
      const context = await browser.newContext({ viewport: { width: breedte, height: breedte < 700 ? 844 : 900 } });
      const page = await context.newPage();
      const fouten = [];
      page.on("pageerror", e => fouten.push(e.message));
      await page.addInitScript(({ t, plaats }) => { try { localStorage.clear(); if (t === "en") localStorage.setItem("weerbriefing.taal.v1", "en"); if (plaats) localStorage.setItem("weerbriefing.plaats", JSON.stringify(plaats)); } catch (e) { } }, { t: taal, plaats: g.plaats || null });
      await page.clock.setFixedTime(new Date(g.nu));
      await page.route("https://api.open-meteo.com/**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(antwoord(cfg, g.start || g.nu.slice(0, 10))) }));
      await page.goto(`${base}/${g.slug}/`, { waitUntil: "load" });
      await page.waitForTimeout(900);
      const m = await page.evaluate(() => ({
        kop: document.getElementById("seizoen-kop").textContent.trim(),
        aftellen: document.getElementById("seizoen-aftellen").hidden ? "" : document.getElementById("seizoen-aftellen").textContent.replace(/\s+/g, " ").trim(),
        tabellen: document.querySelectorAll("#seizoen-verwachting .seizoen-dag").length,
        melding: document.getElementById("seizoen-melding").hidden ? "" : document.getElementById("seizoen-melding").textContent.replace(/\s+/g, " ").trim(),
        jaaruitleg: [...document.querySelectorAll(".seizoen-perioden:not([hidden]) .seizoen-jaaruitleg")].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\s+/g, " ").trim()),
        intro: (() => { const p = document.querySelector("#seizoen-kop + p"); return p ? p.textContent.replace(/\s+/g, " ").trim() : ""; })(),
        koppen: [...document.querySelectorAll("#seizoen-verwachting .seizoen-dag h3")].map(h => h.textContent.replace(/\s+/g, " ").trim()),
        overloop: document.documentElement.scrollWidth - innerWidth,
        ontbreekt: window.__WIW_TAAL_ONTBREEKT__ ? [...window.__WIW_TAAL_ONTBREEKT__] : null,
        uitleg: (() => {
          const r = s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
          return { kaart: r("main.kaart"), tekst: r(".seizoen-uitleg-tekst"), data: r(".seizoen-uitleg-data"), tabel: r(".seizoen-uitleg-data .seizoen-perioden:not([hidden])"), bron: r("#seizoen-regio-bron") };
        })()
      }));
      const label = `${g.slug} ${g.nu.slice(0, 10)} ${taal} ${breedte}px`;
      assert.deepEqual(fouten, [], `${label}: scriptfouten`);
      assert(m.overloop <= 0, `${label}: horizontale overloop ${m.overloop}px`);
      if (taal === "nl") {
        assert.equal(m.kop, g.kop, `${label}: kop`);
        assert.equal(m.aftellen, g.aftellen, `${label}: aftellen`);
        assert.equal(m.tabellen, g.tabellen, `${label}: aantal dagtabellen`);
        for (const k of g.koppen || []) assert(m.koppen.includes(k), `${label}: dagkop "${k}" ontbreekt (${m.koppen.join(" | ")})`);
      } else {
        assert.deepEqual(m.ontbreekt, [], `${label}: onvertaalde teksten`);
        if (g.en.kop) assert.equal(m.kop, g.en.kop, `${label}: kop`);
        assert.equal(m.aftellen, g.en.aftellen, `${label}: aftellen`);
      }
      const i = taal === "nl" ? 0 : 1;
      if (g.melding) assert.equal(m.melding, taal === "nl" ? g.melding : g.enMelding, `${label}: melding`);
      if (g.jaaruitleg) assert(m.jaaruitleg.length === 1 && g.jaaruitleg[i].test(m.jaaruitleg[0]), `${label}: jaarspecifieke toelichting ${JSON.stringify(m.jaaruitleg)}`);
      else if (g.slug === "zomervakantie") assert.deepEqual(m.jaaruitleg, [], `${label}: onverwachte jaarspecifieke toelichting`);
      if (g.intro) assert(g.intro[i].test(m.intro), `${label}: intro "${m.intro}"`);
      /* Brede opmaak zoals Witte kerst (eigenaar 25 november): op 1366px uitleg links en vakantiedata met bronnen
         rechts, samen over de volle kaartbreedte; op de telefoon onder elkaar in dezelfde volgorde. */
      const u = m.uitleg;
      assert(u.kaart && u.tekst && u.data && u.tabel && u.bron, `${label}: uitlegblok, vakantietabel of bronvermelding ontbreekt ${JSON.stringify(u)}`);
      if (breedte >= 1366) {
        assert(u.data.l >= u.tekst.r + 24 && Math.abs(u.data.t - u.tekst.t) <= 2, `${label}: vakantiedata staan niet rechts naast de uitleg ${JSON.stringify(u)}`);
        assert(u.data.r >= u.kaart.r - 80 && u.tekst.l <= u.kaart.l + 80, `${label}: uitleg en data vullen de kaartbreedte niet ${JSON.stringify(u)}`);
      } else {
        assert(u.data.t >= u.tekst.b - 1 && Math.abs(u.data.l - u.tekst.l) <= 2, `${label}: op de telefoon staan uitleg en data niet onder elkaar ${JSON.stringify(u)}`);
      }
      gemeten++;
      await context.close();
    }

    for (const taal of ["nl", "en"]) {
      const cfg = SEIZOENSPAGINAS.find(p => p.slug === "voorjaarsvakantie");
      const context = await browser.newContext({ viewport: { width: taal === "nl" ? 390 : 1366, height: 900 } });
      try {
        let aanvragen=0;
        await context.route("https://api.open-meteo.com/**", route => {aanvragen++;return route.fulfill({json:antwoord(cfg,"2027-02-17")});});
        const plaatsTab = await context.newPage();
        await plaatsTab.goto(base + "/locatie-fixture");
        const plaats = p => plaatsTab.evaluate(value => {
          if (value) localStorage.setItem("weerbriefing.plaats", JSON.stringify(value));
          else localStorage.removeItem("weerbriefing.plaats");
        }, p);
        if (taal === "en") await plaatsTab.evaluate(() => localStorage.setItem("weerbriefing.taal.v1", "en"));
        await plaats({lat:52.351,lon:5.265,land:"NL",label:"Almere"});
        const page = await context.newPage();
        const fouten = [];
        page.on("pageerror", e => fouten.push(e.message));
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "geolocation", {get(){throw Error("Vakantiepagina mag geen nieuwe locatie opvragen");}});
        });
        await page.clock.setFixedTime(new Date("2027-02-17T11:00:00Z"));
        await page.goto(base + "/voorjaarsvakantie/");
        async function controleer(regio, dagen, melding) {
          await page.waitForFunction(({regio,dagen,melding}) => {
            const rijen = [...document.querySelectorAll(".seizoen-perioden:not([hidden]) tbody tr:not([hidden])")].map(r => r.dataset.regio);
            const zichtbaar = [...document.querySelectorAll("#seizoen-verwachting [data-datum]")].map(e => Number(e.dataset.datum.slice(-2)));
            return JSON.stringify(rijen) === JSON.stringify(regio) &&
              JSON.stringify(zichtbaar) === JSON.stringify(dagen) &&
              document.getElementById("seizoen-regio").textContent === melding;
          }, {regio,dagen,melding});
        }
        const meld = (nl,en) => taal === "nl" ? nl : en;
        await controleer(["noord"],[20,21,22,23],meld("Schoolvakantie voor je gekozen plaats in regio noord.","School holiday for your selected location in the northern region."));
        await plaats({lat:52.331,lon:5.543,land:"NL",label:"Zeewolde"});
        await controleer(["midden"],[20,21,22,23],meld("Schoolvakantie voor je gekozen plaats in regio midden.","School holiday for your selected location in the central region."));
        await plaats({lat:51.442,lon:5.470,land:"NL",label:"Eindhoven"});
        await controleer(["zuid"],[17,18,19,20,21],meld("Schoolvakantie voor je gekozen plaats in regio zuid.","School holiday for your selected location in the southern region."));
        await plaats({lat:51.440,lon:4.927,land:"BE",label:"Baarle-Hertog"});
        const landelijk=meld("Landelijk overzicht van alle schoolvakantieregio's.","National overview of all school holiday regions.");
        await controleer(["noord","midden","zuid"],[17,18,19,20,21,22,23],landelijk);
        await plaats({lat:52.330,lon:5.361,land:"NL",label:"Grenspunt"});
        await controleer(["noord","midden","zuid"],[17,18,19,20,21,22,23],landelijk);
        await plaats(null);
        await controleer(["noord","midden","zuid"],[17,18,19,20,21,22,23],landelijk);
        /* UX-03: handmatig overschrijven, zonder wijziging van de weerplaats. */
        const kies = async (keuze) => {
          const knop=page.locator(`#seizoen-regiokeuze button[data-regiokeuze="${keuze}"]`);
          await knop.click();
          assert.equal(await knop.getAttribute("aria-pressed"),"true");
          assert.equal(await page.locator('#seizoen-regiokeuze button[aria-pressed="true"]').count(),1);
          assert.equal(await page.evaluate(()=>sessionStorage.getItem("weerbriefing.vakantieregio.sessie")),keuze);
        };
        const noord={lat:52.351,lon:5.265,land:"NL",label:"Almere"};
        await plaats(noord);
        await controleer(["noord"],[20,21,22,23],meld("Schoolvakantie voor je gekozen plaats in regio noord.","School holiday for your selected location in the northern region."));
        await kies("zuid");
        await controleer(["zuid"],[17,18,19,20,21],meld("Schoolvakantie voor regio zuid.","School holiday for the southern region."));
        assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("weerbriefing.plaats"))),noord,"handkeuze verandert weerplaats niet");
        await plaats({lat:52.331,lon:5.543,land:"NL",label:"Zeewolde"});
        await controleer(["zuid"],[17,18,19,20,21],meld("Schoolvakantie voor regio zuid.","School holiday for the southern region."));
        await kies("alle");
        await controleer(["noord","midden","zuid"],[17,18,19,20,21,22,23],landelijk);
        await kies("auto");
        await controleer(["midden"],[20,21,22,23],meld("Schoolvakantie voor je gekozen plaats in regio midden.","School holiday for your selected location in the central region."));
        const voorGelijkeRegio=aanvragen;
        await kies("midden");
        await controleer(["midden"],[20,21,22,23],meld("Schoolvakantie voor regio midden.","School holiday for the central region."));
        assert.equal(aanvragen,voorGelijkeRegio,"gelijke effectieve regio veroorzaakt geen nieuwe aanvraag");
        await page.reload();
        await controleer(["midden"],[20,21,22,23],meld("Schoolvakantie voor regio midden.","School holiday for the central region."));
        assert.equal(await page.locator('#seizoen-regiokeuze button[data-regiokeuze="midden"]').getAttribute("aria-pressed"),"true");
        await kies("alle");
        await kies("zuid");
        await kies("noord");
        await controleer(["noord"],[20,21,22,23],meld("Schoolvakantie voor regio noord.","School holiday for the northern region."));
        /* Regiokeuze blijft dezelfde tab volgen, ook bij identieke vakantiedatums. */
        for(const slug of ["herfstvakantie","kerstvakantie","meivakantie","zomervakantie","voorjaarsvakantie"]){
          await page.goto(base+"/"+slug+"/");
          await page.waitForFunction(()=>document.querySelector('#seizoen-regiokeuze button[data-regiokeuze="noord"]')?.getAttribute("aria-pressed")==="true");
          await page.waitForFunction(tekst=>document.getElementById("seizoen-regio").textContent===tekst,meld("Schoolvakantie voor regio noord.","School holiday for the northern region."));
          if(taal==="en")await page.waitForFunction(()=>document.documentElement.lang==="en-GB");
          assert.deepEqual(await page.locator("#seizoen-regiokeuze button").allTextContents(),taal==="nl"?["Automatisch","Alle regio's","Noord","Midden","Zuid"]:["Automatic","All regions","North","Central","South"]);
          for(const breedte of [320,390,768,1366]){
            await page.setViewportSize({width:breedte,height:900});
            const maat=await page.locator("#seizoen-regiokeuze").evaluate(g=>[...g.querySelectorAll(".seizoen-regiokeuze-rij")].map(r=>[...r.children].map(b=>{const x=b.getBoundingClientRect();return {w:x.width,h:x.height,t:x.top,l:x.left,r:x.right};})));
            assert.deepEqual(maat.map(r=>r.length),[2,3]);
            for(const rij of maat){assert(rij.every(b=>Math.abs(b.w-rij[0].w)<1&&Math.abs(b.t-rij[0].t)<1&&b.h>=44),slug+": even brede en hoge knoppen per rij");}
            assert(Math.abs(maat[0][0].l-maat[1][0].l)<1&&Math.abs(maat[0][1].r-maat[1][2].r)<1,slug+": gelijke buitenranden");
            assert(await page.evaluate(l=>Math.abs(l-document.querySelector("h1").getBoundingClientRect().left)<=1,maat[0][0].l),`${slug} ${breedte}px: regiokeuze begint niet op de linkerlijn van de titel`);
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),slug+": geen overloop");
          }
        }
        await page.locator('#seizoen-regiokeuze button[data-regiokeuze="alle"]').focus();
        await page.keyboard.press("Space");
        await controleer(["noord","midden","zuid"],[17,18,19,20,21,22,23],landelijk);
        await page.evaluate(()=>sessionStorage.setItem("weerbriefing.vakantieregio.sessie","ongeldig"));
        await page.reload();
        await controleer(["midden"],[20,21,22,23],meld("Schoolvakantie voor je gekozen plaats in regio midden.","School holiday for your selected location in the central region."));
        assert.equal(await page.locator('#seizoen-regiokeuze button[data-regiokeuze="auto"]').getAttribute("aria-pressed"),"true");
        assert.deepEqual(fouten, [], taal + ": regiowissels zonder scriptfouten");
        const bron = await page.evaluate(() => { const p = document.getElementById("seizoen-regio-bron"); return p && { tekst: p.textContent.replace(/\s+/g, " ").trim(), links: [...p.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]) }; });
        assert.equal(bron && bron.tekst, meld("Schoolvakantieregio bij je plaats: gemeentegrenzen uit BRK Bestuurlijke Gebieden (Kadaster, CC BY 4.0) en de Wijk- en buurtkaart (CBS en Kadaster), bewerkt door watishetweer.nl.", "School holiday region for your location: municipal boundaries from BRK Bestuurlijke Gebieden (Kadaster, CC BY 4.0) and the Wijk- en buurtkaart (CBS and Kadaster), adapted by watishetweer.nl."), taal + ": bronvermelding regiokaart");
        assert.deepEqual(bron.links.map(l => l[0]), ["BRK Bestuurlijke Gebieden", "CC BY 4.0", "Wijk- en buurtkaart"], taal + ": links in de bronvermelding blijven staan");
        if (taal === "en") assert.deepEqual(await page.evaluate(() => [...window.__WIW_TAAL_ONTBREEKT__]),[]);
      } finally { await context.close(); }
    }

    /* Zie-ook-links tussen de kerstpagina's, ook in het Engels. */
    for (const [slug, verwacht] of [["kerstvakantie", ["/witte-kerst/", "/oud-en-nieuw/"]], ["witte-kerst", ["/kerstvakantie/", "/oud-en-nieuw/"]], ["oud-en-nieuw", ["/witte-kerst/", "/kerstvakantie/"]]]) for (const taal of ["nl", "en"]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.addInitScript(t => { try { localStorage.clear(); if (t === "en") localStorage.setItem("weerbriefing.taal.v1", "en"); } catch (e) { } }, taal);
      await page.clock.setFixedTime(new Date("2026-10-12T10:00:00Z"));
      await page.route("https://api.open-meteo.com/**", route => route.fulfill({ status: 503, body: "{}" }));
      await page.goto(`${base}/${slug}/`, { waitUntil: "load" });
      await page.waitForTimeout(700);
      const z = await page.evaluate(() => { const p = document.querySelector(".seizoen-zieook"); return p ? { tekst: p.textContent.replace(/\s+/g, " ").trim(), links: [...p.querySelectorAll("a")].map(a => a.getAttribute("href")) } : null; });
      assert(z, `${slug} ${taal}: zie-ook ontbreekt`);
      assert.deepEqual(z.links, verwacht, `${slug} ${taal}: zie-ook-links`);
      assert(taal === "nl" ? /^Zie ook /.test(z.tekst) : /^See also /.test(z.tekst) && !/Zie ook|Kerstvakantie|Witte kerst|Oud en nieuw/.test(z.tekst), `${slug} ${taal}: zie-ook-tekst "${z.tekst}"`);
      await context.close();
    }
    console.log(`Vakanties: ${gemeten} weergaven (voorjaar, mei, zomer; vóór en tijdens; NL/EN; 390/1366 px) kloppen; zie-ook-links tussen de kerstpagina's in NL en EN.`);
  } finally {
    await browser.close();
    server.close();
  }
});

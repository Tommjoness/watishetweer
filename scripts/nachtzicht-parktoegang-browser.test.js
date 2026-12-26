"use strict";

/* De uitklapbare parkrijen en de parktoegang op /nachtzicht/ (P26), op het finale artifact met de echte runtime.
   Gecontroleerd in NL en EN, licht en donker, 320 tot 1920 px, met muis, aanraking en toetsenbord:
   - parknaam is de directe link, de uitklapknop staat er los naast; hoogstens één park open; de knop blijft op zijn plek;
   - Enter, spatie en Escape werken, de focus blijft zichtbaar en gaat nooit naar <body>;
   - score en kijkvenster in het uitklapdeel zijn gelijk aan de rij; parktoegang staat er los van;
   - een hoge score zonder kijkvenster wordt uitgelegd, en alleen dan;
   - zonder verwachting of zonder JavaScript blijft de toegangsinformatie leesbaar;
   - geen horizontale overloop met welk park dan ook open, genoeg contrast, niets onvertaald. Geen netwerk. */

const fs = require("fs"), path = require("path"), http = require("http"), assert = require("assert");
const { chromium } = require("playwright");
const { bouw } = require("../data.js");
const { PARKTOEGANG } = require("./parktoegang.config.js");

const PUBLIC = path.join(__dirname, "..", "public"), BEELD = process.env.P26_BEELD || "";
if (!fs.existsSync(path.join(PUBLIC, "nachtzicht", "index.html"))) throw new Error("public/nachtzicht/index.html ontbreekt; draai eerst de build.");
const mime = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".css": "text/css; charset=utf-8" };
const server = http.createServer((req, res) => {
  const p = (req.url || "/").split("?")[0], file = path.join(PUBLIC, p.endsWith("/") ? p + "index.html" : p);
  if (file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { "content-type": mime[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res); return;
  }
  res.writeHead(404); res.end("not found");
});

/* Zelfde opzet als nachtzicht-antwoord-browser.test.js: 22 juli 2026, 21:30 lokaal. "hoog" wisselt per uur: gemiddeld weinig
   bewolking, nooit twee uur achter elkaar goed. "leeg" heeft geen bruikbare zichtgegevens. */
const SOORT = { goed: { cc: () => 8 }, hoog: { cc: u => u % 3 === 0 ? 36 : 0 }, slecht: { cc: () => 95, pr: () => 0.6, zicht: 1500, wc: () => 61 } };
function nacht(lat, lon, soort) {
  const d = bouw({ geenKwartier: true, ...(SOORT[soort] || SOORT.goed) }), h = d.hourly, c = d.current, i = h.time.indexOf("2026-07-22T21:00");
  c.time = "2026-07-22T21:30";
  for (const v of ["temperature_2m", "relative_humidity_2m", "precipitation", "weather_code", "cloud_cover", "wind_gusts_10m", "is_day"]) c[v] = h[v][i];
  c.visibility = h.visibility ? h.visibility[i] : null;
  if (soort === "leeg") { h.visibility = h.time.map(() => null); h.cloud_cover = h.time.map(() => null); c.visibility = c.cloud_cover = null; }
  d.latitude = lat; d.longitude = lon; d.elevation = 2;
  return d;
}
/* Rij 0 goed, 1 hoog zonder venster, 2 slecht, 3 zonder gegevens, daarna herhaald. */
const gemengd = i => ["goed", "hoog", "slecht", "leeg"][i % 4];

async function open(browser, { breedte, taal = "nl", thema = "light", soort = gemengd, fout = false, js = true, hoogte = 900 }) {
  const telefoon = breedte < 768;
  const context = await browser.newContext({ viewport: { width: breedte, height: hoogte }, locale: taal === "en" ? "en-GB" : "nl-NL", timezoneId: "Europe/Amsterdam", serviceWorkers: "block", colorScheme: thema, hasTouch: telefoon, isMobile: telefoon, javaScriptEnabled: js });
  const page = await context.newPage(), fouten = [], stand = { fout };
  page.on("pageerror", e => fouten.push(String(e)));
  if (js) await page.clock.setFixedTime(new Date("2026-07-22T19:30:00Z"));
  await page.route("**/*", r => {
    const u = new URL(r.request().url());
    if (u.hostname === "api.open-meteo.com") {
      if (stand.fout) return r.fulfill({ status: 503, body: "{}" });
      const A = String(u.searchParams.get("latitude")).split(",").map(Number), B = String(u.searchParams.get("longitude")).split(",").map(Number);
      return r.fulfill({ json: A.map((x, i) => nacht(x, B[i], soort(i))) });
    }
    if (u.pathname.startsWith("/api/")) return r.fulfill({ status: 503, json: { beschikbaar: false } });
    if (u.hostname !== "127.0.0.1") return r.fulfill({ status: 204, body: "" });
    return r.continue();
  });
  await page.goto("http://127.0.0.1:" + server.address().port + "/nachtzicht/" + (taal === "en" ? "?taal=en" : ""), { waitUntil: "load" });
  if (js) {
    if (fout) await page.waitForSelector("#nz-status .nz-opnieuw", { timeout: 20000 });
    else await page.waitForFunction(() => { const a = document.getElementById("nz-antwoord"); return a && !a.hidden && a.textContent.trim(); }, null, { timeout: 20000 });
    if (taal === "en") await page.waitForFunction(() => document.documentElement.hasAttribute("data-taal-klaar"), null, { timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
  }
  return { context, page, fouten, stand };
}
const slugs = Object.keys(PARKTOEGANG);
const knop = slug => `button[aria-controls="nz-d-${slug}"]`;
const overloop = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const staat = page => page.evaluate(() => ({
  open: [...document.querySelectorAll('button.nz-uitklap[aria-expanded="true"]')].map(b => b.getAttribute("aria-controls").slice(5)),
  zichtbaar: [...document.querySelectorAll("tr.nz-detail")].filter(r => r.getClientRects().length).map(r => r.id.slice(5)),
  focus: (a => !a || a === document.body ? "BODY" : a.getAttribute("aria-controls") || a.getAttribute("href") || a.id || a.tagName)(document.activeElement)
}));

/* Laagste contrast van zichtbare tekst in een deel van de pagina (WCAG-formule, op de eerste dekkende achtergrond). */
const contrast = (page, sel) => page.evaluate(s => {
  const rgb = t => (t.match(/[\d.]+/g) || []).map(Number), lum = c => { const f = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  let laagst = 99, waar = "";
  for (const el of document.querySelectorAll(s + "," + s + " *")) {
    if (!el.getClientRects().length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    let a = el, bg = [0, 0, 0, 0];
    while (a) { bg = rgb(getComputedStyle(a).backgroundColor); if (bg.length === 3 || bg[3] === 1) break; a = a.parentElement; }
    if (!a) bg = [255, 255, 255];
    const x = lum(rgb(getComputedStyle(el).color)), y = lum(bg), c = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    if (c < laagst) { laagst = c; waar = el.textContent.trim().slice(0, 40); }
  }
  return { laagst, waar };
}, sel);

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ headless: true, executablePath: require("./vind-browser.js").vindBrowser() || undefined });
  let gemeten = 0;
  try {
    /* ----- indeling: talen, thema's en breedtes, met ieder park een keer open ----- */
    for (const taal of ["nl", "en"]) for (const thema of ["light", "dark"]) for (const breedte of [320, 390, 768, 1024, 1440, 1920]) {
      const L = `${taal} ${thema} ${breedte}px`, { context, page, fouten } = await open(browser, { breedte, taal, thema });
      try {
        assert(await overloop(page) <= 0, `${L}: overloop met alles dicht`);
        const m = await page.evaluate(() => ({
          rijen: [...document.querySelectorAll("tr[data-park]")].map(r => ({ h: r.getBoundingClientRect().height, link: r.querySelector("th a").getBoundingClientRect().toJSON(), knop: r.querySelector("button").getBoundingClientRect().toJSON(), n: r.querySelector(".nz-n").getBoundingClientRect().toJSON(), t: r.querySelector(".nz-toegang").getBoundingClientRect().toJSON(), tekst: r.querySelector(".nz-toegang").innerText.replace(/\s+/g, " ").trim() })),
          verschilOpen: document.getElementById("nz-verschil").open }));
        for (const r of m.rijen) {
          assert(r.knop.right <= r.link.left + 0.5 || r.knop.top >= r.link.bottom - 0.5, `${L}: uitklapknop overlapt de parklink`);
          assert(r.knop.width >= (breedte < 768 ? 44 : 32) && r.knop.height >= (breedte < 768 ? 44 : 32), `${L}: uitklapknop te klein (${r.knop.width}×${r.knop.height})`);
          assert(breedte < 768 || r.t.right <= r.n.left + 0.5, `${L}: parktoegang en score overlappen`);
        }
        /* De Nederlandse grens van nachtzicht-antwoord-browser.test.js; Engels heeft langere redenen en mag één regel meer. */
        const max = breedte >= 1024 ? (taal === "nl" && breedte >= 1440 ? 48 : 72) : breedte === 768 ? 75 : breedte === 390 ? 125 : 190;
        const hoogst = Math.max(...m.rijen.map(r => r.h));
        assert(hoogst <= max, `${L}: hoogste rij ${Math.round(hoogst)}px (hoogstens ${max})`);
        assert.equal(m.verschilOpen, breedte >= 768, `${L}: uitleg van de drie begrippen`);
        const label = taal === "en" ? "Park access" : "Parktoegang";
        assert(m.rijen.every(r => r.tekst.startsWith(label) === (breedte < 768)), `${L}: label ${label} hoort er alleen te staan zonder kolomkop: ${m.rijen[0].tekst}`);
        for (const slug of slugs) {
          await page.locator(knop(slug)).click();
          assert(await overloop(page) <= 0, `${L}: overloop met ${slug} open`);
          const d = await page.evaluate(s => { const deel = document.getElementById("nz-d-" + s), k = deel.getBoundingClientRect(); return { h: k.height, buiten: [...deel.querySelectorAll("*")].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > k.right + 0.5).length }; }, slug);
          assert(d.h > 100 && d.buiten === 0, `${L}: uitklapdeel van ${slug} valt buiten de rij`);
        }
        /* De route opent Google Maps met het getoonde adres; de aanraakhoogte is 44px op een telefoon. */
        const route = await page.evaluate(s => { const a = document.querySelector(`#nz-d-${s} .nz-route`); return { h: a.getBoundingClientRect().height, href: a.href, tekst: a.textContent }; }, slugs[slugs.length - 1]);
        assert(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/.test(route.href) && (breedte >= 768 || route.h >= 44), `${L}: routelink ${JSON.stringify(route)}`);
        const c = await contrast(page, ".nz-tabel"), c2 = await contrast(page, ".nz-verschil");
        assert(c.laagst >= 4.5 && c2.laagst >= 4.5, `${L}: te weinig contrast (${c.laagst.toFixed(2)} "${c.waar}", ${c2.laagst.toFixed(2)})`);
        if (taal === "en") {
          await page.locator(knop("hoge-veluwe")).click();
          await page.waitForTimeout(250);
          assert.deepEqual(await page.evaluate(() => [...(window.__WIW_TAAL_ONTBREEKT__ || [])]), [], `${L}: onvertaalde tekst`);
          /* Losse Nederlandse woorden, ook als de vertaallaag ze niet als onvertaald meldt ("0/10 Ongunstig"). */
          const resten = await page.evaluate(() => [...document.querySelectorAll("tr[data-park], tr.nz-detail, .nz-verschil")].flatMap(e => { const k = e.cloneNode(true); k.querySelectorAll("[translate=no]").forEach(x => x.remove()); return (k.textContent.match(/\b(Uitstekend|Ongunstig|Redelijk|Matig|Goed|Onvoldoende|laag|geen|vannacht|zonsopgang|zonsondergang|parkeren|openingstijden|natuurgebied(en)?|gebied|overdag|wandelen|gesloten|uur)\b/gi) || []); }));
          assert.deepEqual(resten, [], `${L}: Nederlandse resten: ${[...new Set(resten)].join(", ")}`);
          const tekst = await page.locator("#nz-d-hoge-veluwe").innerText();
          assert(/Why a high score but no viewing window\?/.test(tekst) && /none \(/i.test(tekst) && !/\b(vannacht|geen|kijkvenster|zonsondergang|parkeren)\b/i.test(tekst), `${L}: ${tekst}`);
        }
        if (BEELD && [390, 768, 1440].includes(breedte)) {
          await page.evaluate(() => scrollTo(0, 0));
          if (await page.locator(knop("hoge-veluwe")).getAttribute("aria-expanded") !== "true") await page.locator(knop("hoge-veluwe")).click();
          await page.screenshot({ path: path.join(BEELD, `${taal}-${thema}-${breedte}.png`), fullPage: true });
        }
        assert.deepEqual(fouten, [], `${L}: scriptfouten`);
        gemeten++;
      } finally { await context.close(); }
    }
    console.log(`  indeling: ${gemeten} combinaties van taal, thema en breedte, met alle 19 parken een keer open.`);

    /* ----- inhoud: rij en uitklapdeel gelijk, uitleg alleen bij hoge score zonder venster ----- */
    {
      const { context, page, fouten } = await open(browser, { breedte: 1440 });
      const r = await page.evaluate(() => [...document.querySelectorAll("tr[data-park]")].map(rij => {
        const d = document.getElementById("nz-d-" + rij.dataset.park), t = (e, s) => { const x = e.querySelector(s); return x ? x.textContent.replace(/\s+/g, " ").trim() : ""; };
        return { slug: rij.dataset.park, score: t(rij, ".nz-n .nz-w"), venster: t(rij, ".nz-venster .nz-w"), geen: rij.querySelector(".nz-venster").classList.contains("nz-geen"), dScore: t(d, ".nz-d-score"), dVenster: t(d, ".nz-d-venster"), hoog: !d.querySelector(".nz-hoog").hidden, uitleg: t(d, ".nz-hoog"), toegang: t(d, ".nz-dtoegang"), kort: t(rij, ".nz-toegang") };
      }));
      const punten = s => { const m = /^(\d+)\/10/.exec(s); return m ? Number(m[1]) : null; };
      for (const x of r) {
        assert.equal(x.dScore, x.score, `${x.slug}: score in rij en uitklapdeel`);
        assert.equal(x.dVenster, x.venster, `${x.slug}: kijkvenster in rij en uitklapdeel`);
        assert.equal(x.hoog, punten(x.score) >= 7 && x.geen, `${x.slug}: uitleg hoort alleen bij een hoge score zonder kijkvenster (${x.score}, ${x.venster})`);
        assert(x.toegang.includes(PARKTOEGANG[x.slug].tekst) && x.kort.endsWith(PARKTOEGANG[x.slug].kort), `${x.slug}: toegangstekst`);
      }
      assert(r.some(x => x.hoog) && r.some(x => punten(x.score) >= 7 && !x.geen) && r.some(x => punten(x.score) < 4) && r.some(x => punten(x.score) === null), "fixture dekt niet alle vier de gevallen");
      const hoog = r.find(x => x.hoog);
      assert.match(hoog.uitleg, /Waarom wel een hoge score, maar geen kijkvenster\?.*minstens twee uur achter elkaar/);
      const leeg = r.find(x => punten(x.score) === null);
      assert(/onvoldoende data/.test(leeg.dVenster) && !leeg.hoog, `zonder gegevens: ${leeg.dScore} / ${leeg.dVenster}`);
      assert.deepEqual(fouten, []);
      await context.close();
    }

    /* ----- muis en toetsenbord ----- */
    for (const breedte of [1440, 390]) {
      const L = `${breedte}px`, { context, page, fouten } = await open(browser, { breedte });
      const url = page.url();
      await page.locator(knop("alde-feanen")).click();
      assert.deepEqual((await staat(page)).open, ["alde-feanen"], `${L}: klik opent het park`);
      assert.equal(page.url(), url, `${L}: uitklappen verlaat de pagina`);
      /* Een lager park openen sluit het hogere; de knop onder de vinger blijft staan. */
      await page.locator(knop("maasduinen")).scrollIntoViewIfNeeded();
      const voor = (await page.locator(knop("maasduinen")).boundingBox()).y;
      await page.locator(knop("maasduinen")).click();
      const na = (await page.locator(knop("maasduinen")).boundingBox()).y, s = await staat(page);
      assert.deepEqual([s.open, s.zichtbaar], [["maasduinen"], ["maasduinen"]], `${L}: hoogstens één park open`);
      assert(Math.abs(na - voor) <= 1.5, `${L}: knop verspringt ${Math.round(na - voor)}px`);

      await page.locator(knop("maasduinen")).click();
      assert.deepEqual((await staat(page)).zichtbaar, [], `${L}: tweede klik sluit`);
      await page.focus(knop("lauwersmeer"));
      await page.keyboard.press("Enter");
      assert.deepEqual((await staat(page)).open, ["lauwersmeer"], `${L}: Enter opent`);
      await page.keyboard.press("Space");
      assert.deepEqual((await staat(page)).open, [], `${L}: spatie sluit`);
      await page.keyboard.press("Space");
      const omlijning = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2; });
      assert(omlijning, `${L}: focus op de uitklapknop is niet zichtbaar`);
      /* Tabvolgorde: knop, parknaam, dan het open uitklapdeel. WebKit slaat links met Tab standaard over; dan alleen de knoppen. */
      await page.keyboard.press("Tab");
      const eerste = (await staat(page)).focus;
      if (eerste === "/nachtzicht/lauwersmeer/") {
        await page.keyboard.press("Tab");
        assert.match((await staat(page)).focus, /google\.com\/maps/, `${L}: na de parknaam volgt het uitklapdeel`);
      } else assert(process.env.P26_BROWSER === "webkit", `${L}: na de knop volgt de parknaam, niet ${eerste}`);
      await page.locator("#nz-d-lauwersmeer .nz-dtoegang a").first().focus();
      await page.keyboard.press("Escape");
      const dicht = await staat(page);
      assert.deepEqual([dicht.open, dicht.focus], [[], "nz-d-lauwersmeer"], `${L}: Escape sluit en zet de focus op de knop`);
      /* Escape elders verandert niets (de beoordeling van 3 december vond daar een sprong). */
      await page.keyboard.press("Enter");
      await page.locator('main a[href="https://open-meteo.com"]').first().focus();
      /* Eerst laten uitscrollen na het focussen (WebKit doet dat een beeld later), dan pas meten. */
      await page.waitForTimeout(300);
      const y = await page.evaluate(() => scrollY);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const daarna = [(await staat(page)).open, await page.evaluate(() => scrollY)];
      assert.deepEqual(daarna, [["lauwersmeer"], y], `${L}: Escape buiten het park sluit of verspringt: ${JSON.stringify(daarna)}, was ${y}`);
      /* De parknaam blijft de directe link. */
      await Promise.all([page.waitForURL("**/nachtzicht/lauwersmeer/"), page.locator('tr[data-park="lauwersmeer"] th a').click()]);
      assert.deepEqual(fouten, [], `${L}: scriptfouten`);
      await context.close();
    }

    /* ----- verversen laat een open park open en de focus staan; bronuitval laat toegang leesbaar ----- */
    {
      const { context, page, stand } = await open(browser, { breedte: 1440, fout: true });
      await page.locator(knop("nieuw-land")).click();
      const tekst = await page.locator("#nz-d-nieuw-land").innerText();
      assert.equal((tekst.match(/Niet beschikbaar/g) || []).length, 2, `bronuitval: score en kijkvenster allebei expliciet: ${tekst}`);
      assert(tekst.includes(PARKTOEGANG["nieuw-land"].letOp) && !/hoge score/.test(tekst), "bronuitval: toegang blijft leesbaar, geen uitleg over een score");
      stand.fout = false;
      await page.locator("#nz-status .nz-opnieuw").click();
      await page.waitForFunction(() => !document.getElementById("nz-antwoord").hidden, null, { timeout: 20000 });
      const s = await staat(page);
      assert.deepEqual(s.open, ["nieuw-land"], "herstel: het open park blijft open");
      assert.match(await page.locator("#nz-d-nieuw-land .nz-d-score").innerText(), /\/10|–/);
      await context.close();
    }

    /* ----- zonder JavaScript ----- */
    for (const breedte of [390, 1440]) {
      const { context, page } = await open(browser, { breedte, js: false });
      for (const slug of slugs) assert(await page.locator(`#nz-d-${slug}`).isVisible(), `zonder JavaScript ${breedte}px: ${slug} verborgen`);
      assert(await overloop(page).catch(() => 0) <= 0, `zonder JavaScript ${breedte}px: overloop`);
      await context.close();
    }
    console.log(`Parktoegang op /nachtzicht/: indeling, inhoud, muis, toetsenbord, focus, bronuitval en zonder JavaScript kloppen.`);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });

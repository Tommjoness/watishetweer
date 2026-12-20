"use strict";

/*
 * Browsertest van de taallader zoals de build hem maakt:
 *   - Nederlands is standaard en laadt geen vertaalbundel;
 *   - ?taal=en zet Engels, bewaart dat en laadt precies één bundel;
 *   - een bewaarde keuze blijft gelden bij het volgende bezoek; ?taal=nl zet terug;
 *   - geblokkeerde opslag breekt niets;
 *   - de schakelaar verschijnt alleen als taal/instellingen.json dat zegt, en dan
 *     bovenin: in de hoek van de kop (smal), in de zoekbalk (breed), naast de
 *     terug-link (subpagina) of bovenaan de inhoud.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { bouwBundels } = require("./apply-taal.js");

const PAGINA = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Test</title></head><body>
<main><footer><span class="bron"><a href="/over/">Over deze site</a></span><span class="bron"><a href="/privacy">Privacy &amp; gegevens</a></span></footer></main>
<script src="/LADER" defer data-taal-lader></script></body></html>`;
const WEERPAGINA = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Weer</title>
<style>.mast{display:flex;justify-content:space-between;flex-wrap:wrap;gap:14px}.mast h1{font-size:21px;margin:0}
@media(max-width:900px){.mastright{width:100%}}</style></head><body>
<main><div class="mast" role="banner"><div><h1>Weer in Capelle aan den IJssel vandaag</h1><h2 id="place">Capelle aan den IJssel</h2></div>
<div class="mastright"><div class="tools"><input type="text" id="q"><button id="here">Locatie</button><button id="ververs">Ververs</button><div class="results" id="res"></div></div></div></div></main>
<script src="/LADER" defer data-taal-lader></script></body></html>`;
const SUBPAGINA = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Privacy</title></head><body>
<main><p><a href="/">← Terug naar het weer</a></p><h1>Privacy</h1></main>
<script src="/LADER" defer data-taal-lader></script></body></html>`;

async function open(browser, { lader, bundelNaam, bundel }, url, voorbereiding, html = PAGINA, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport, hasTouch: viewport.width < 760 } : {});
  const page = await ctx.newPage();
  const geladen = [], aangevraagd = [];
  await ctx.route("**/*", route => {
    const u = new URL(route.request().url());
    aangevraagd.push(u.href);
    if (u.pathname === "/LADER") return route.fulfill({ contentType: "application/javascript", body: lader });
    if (u.pathname === "/" + bundelNaam) { geladen.push(u.pathname); return route.fulfill({ contentType: "application/javascript", body: bundel }); }
    return route.fulfill({ contentType: "text/html", body: html });
  });
  if (voorbereiding) await ctx.addInitScript(voorbereiding);
  await page.goto("http://test.local" + url);
  await page.waitForTimeout(150);
  return { ctx, page, geladen, aangevraagd };
}

(async () => {
  const b = await bouwBundels();
  const browser = await chromium.launch({ executablePath: require("./vind-browser.js").vindBrowser() || undefined });

  let t = await open(browser, b, "/");
  assert.equal(await t.page.evaluate(() => document.documentElement.lang), "nl", "standaard Nederlands");
  assert.equal(await t.page.evaluate(() => window.WeatherNowTaal.taal), "nl");
  assert.deepEqual(t.geladen, [], "Nederlands laadt geen vertaalbundel");
  await t.ctx.close();

  t = await open(browser, b, "/?taal=en");
  assert.equal(await t.page.evaluate(() => document.documentElement.lang), "en-GB", "?taal=en zet Engels");
  assert.deepEqual(t.geladen, ["/" + b.bundelNaam], "precies één vertaalbundel");
  assert.equal(await t.page.evaluate(() => localStorage.getItem("weerbriefing.taal.v1")), '"en"', "keuze bewaard");
  assert.equal(await t.page.evaluate(() => document.title), "Test", "onbekende tekst blijft staan");
  /* In het Engels komen plaatsnamen in het Engels binnen (Paris, niet Parijs). */
  await t.page.evaluate(() => Promise.all([
    fetch("https://geocoding-api.open-meteo.com/v1/search?name=Parijs&count=6&language=nl&format=json").catch(() => null),
    fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=48.85&longitude=2.35&localityLanguage=nl").catch(() => null),
    fetch("/api/waarschuwingen?lat=51.05&lon=3.72&land=BE").catch(() => null)
  ]));
  assert(t.aangevraagd.some(u => u.includes("/api/waarschuwingen") && u.includes("taal=en")), "waarschuwingen in het Engels: officiële Engelse tekst");
  assert(t.aangevraagd.some(u => u.includes("geocoding-api.open-meteo.com") && u.includes("language=en") && !u.includes("language=nl")), "zoeken vraagt Engelse plaatsnamen");
  assert(t.aangevraagd.some(u => u.includes("bigdatacloud") && u.includes("localityLanguage=en")), "Mijn locatie vraagt een Engelse plaatsnaam");
  await t.page.goto("http://test.local/");
  await t.page.waitForTimeout(150);
  assert.equal(await t.page.evaluate(() => document.documentElement.lang), "en-GB", "bewaarde keuze geldt bij volgend bezoek");
  await t.page.goto("http://test.local/?taal=nl");
  await t.page.waitForTimeout(150);
  assert.equal(await t.page.evaluate(() => document.documentElement.lang), "nl", "?taal=nl zet terug");
  assert.equal(await t.page.evaluate(() => localStorage.getItem("weerbriefing.taal.v1")), '"nl"');
  await t.ctx.close();

  t = await open(browser, b, "/", () => { Object.defineProperty(window, "localStorage", { get() { throw new Error("geblokkeerd"); } }); });
  assert.equal(await t.page.evaluate(() => window.WeatherNowTaal.taal), "nl", "geblokkeerde opslag: gewoon Nederlands");
  await t.ctx.close();

  const instellingen = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "taal", "instellingen.json"), "utf8"));
  /* Waar staat de schakelaar en hoe ziet hij eruit? */
  async function schakelaar(html, viewport, url = "/") {
    const t = await open(browser, b, url, null, html, viewport);
    const info = await t.page.evaluate(() => {
      const a = document.querySelector("[data-taal-keuze]");
      if (!a) return null;
      const r = a.getBoundingClientRect(), m = document.querySelector(".mast");
      return {
        tekst: a.textContent, label: a.getAttribute("aria-label"), lang: a.getAttribute("lang"),
        ouder: a.parentElement.className || a.parentElement.tagName.toLowerCase(),
        hoek: a.classList.contains("taal-keuze-hoek"),
        /* Geen regel van de kop mag onder de knop doorlopen. */
        overlap: m ? (() => { const reeks = document.createRange(); reeks.selectNodeContents(m.querySelector("h1"));
          return [...reeks.getClientRects()].some(k => k.right > r.left && k.left < r.right && k.bottom > r.top && k.top < r.bottom); })() : null,
        rechtsboven: m ? Math.abs(m.getBoundingClientRect().right - r.right) < 1 && Math.abs(m.getBoundingClientRect().top - r.top) < 1 : null,
        hoogte: r.height
      };
    });
    return { t, info };
  }
  let s = await schakelaar(WEERPAGINA, { width: 390, height: 844 });
  if (instellingen.schakelaarZichtbaar === true) {
    assert.deepEqual(
      { tekst: s.info.tekst, label: s.info.label, lang: s.info.lang, hoek: s.info.hoek, rechtsboven: s.info.rechtsboven, overlap: s.info.overlap },
      { tekst: "EN", label: "EN – English", lang: "en-GB", hoek: true, rechtsboven: true, overlap: false },
      "smal scherm: EN rechtsboven in de kop");
    assert(s.info.hoogte >= 24, "tikdoel minstens 24px hoog");
    /* Breder venster: de knop verhuist naar de zoekbalk, terug naar de hoek bij smal. */
    await s.t.page.setViewportSize({ width: 1366, height: 900 });
    await s.t.page.waitForFunction(() => document.querySelector("[data-taal-keuze]").parentElement.classList.contains("tools"), null, { timeout: 2000 }).catch(() => {});
    assert.equal(await s.t.page.evaluate(() => document.querySelector("[data-taal-keuze]").parentElement.className), "tools", "breed scherm: laatste vakje in de zoekbalk");
    assert.equal(await s.t.page.evaluate(() => document.querySelector("[data-taal-keuze]").nextElementSibling.id), "res", "vóór de zoekresultaten");
    await s.t.page.setViewportSize({ width: 390, height: 844 });
    await s.t.page.waitForFunction(() => document.querySelector("[data-taal-keuze]").classList.contains("taal-keuze-hoek"), null, { timeout: 2000 }).catch(() => {});
    assert.equal(await s.t.page.evaluate(() => document.querySelector("[data-taal-keuze]").classList.contains("taal-keuze-hoek")), true, "terug naar de hoek");
    assert.equal(await s.t.page.evaluate(() => document.querySelectorAll("[data-taal-keuze]").length), 1, "precies één schakelaar");
    await s.t.page.click("[data-taal-keuze]");
    await s.t.page.waitForTimeout(300);
    assert.equal(await s.t.page.evaluate(() => document.documentElement.lang), "en-GB", "klik op de schakelaar zet Engels");
    await s.t.ctx.close();

    s = await schakelaar(WEERPAGINA, { width: 1366, height: 900 }, "/?taal=en");
    assert.deepEqual({ tekst: s.info.tekst, label: s.info.label, lang: s.info.lang, ouder: s.info.ouder },
      { tekst: "NL", label: "NL – Nederlands", lang: "nl", ouder: "tools" }, "Engelse site: NL in de zoekbalk");
    await s.t.ctx.close();

    s = await schakelaar(SUBPAGINA, { width: 390, height: 844 });
    assert.deepEqual({ tekst: s.info.tekst, ouder: s.info.ouder }, { tekst: "EN", ouder: "taal-keuze-rij" }, "subpagina: naast de terug-link");
    await s.t.ctx.close();

    /* Engelse subpagina: de knop "NL" blijft Nederlands en telt niet als
       onvertaalde tekst (hij hoort niet in het zinsblok van de terug-link). */
    s = await schakelaar(SUBPAGINA, { width: 390, height: 844 }, "/?taal=en");
    await s.t.page.waitForFunction(() => document.documentElement.hasAttribute("data-taal-klaar"), null, { timeout: 5000 });
    await s.t.page.waitForTimeout(200);
    const ontbreekt = await s.t.page.evaluate(() => [...(window.__WIW_TAAL_ONTBREEKT__ || [])]);
    assert.deepEqual(ontbreekt.filter(x => x === "NL" || x === "Nederlands" || x === "NL – Nederlands"), [], "NL-knop telt niet als onvertaald: " + ontbreekt.join(" | "));
    assert.deepEqual(await s.t.page.evaluate(() => { const a = document.querySelector("[data-taal-keuze]"); return [a.textContent, a.getAttribute("aria-label")]; }), ["NL", "NL – Nederlands"], "NL-knop blijft Nederlands");
    await s.t.ctx.close();

    s = await schakelaar(PAGINA, { width: 390, height: 844 });
    assert.deepEqual({ tekst: s.info.tekst, ouder: s.info.ouder }, { tekst: "EN", ouder: "taal-keuze-boven" }, "andere pagina: bovenaan de inhoud");
    assert.equal(await s.t.page.evaluate(() => document.querySelector("main").firstElementChild.className), "taal-keuze-boven");
  } else {
    assert.equal(s.info, null, "schakelaar blijft verborgen zolang instellingen.json dat zegt");
  }
  await s.t.ctx.close();

  /* Echte contact-HTML met dezelfde gebouwde taallader, inclusief statusupdates. */
  const contactBron = fs.readFileSync(path.join(__dirname, "..", "contact", "index.html"), "utf8");
  assert.equal(contactBron.split("</body>").length, 2, "contactbron heeft precies één body-einde");
  const contactHtml = contactBron.replace("</body>", '<script src="/LADER" defer data-taal-lader></script></body>');
  t = await open(browser, b, "/contact/?taal=en", null, contactHtml, { width: 390, height: 844 });
  await t.page.waitForFunction(() => document.documentElement.hasAttribute("data-taal-klaar"), null, { timeout: 5000 });
  const contact = await t.page.evaluate(() => ({
    lang: document.documentElement.lang,
    intro: document.getElementById("contact-adres").parentElement.textContent.trim(),
    mailto: document.getElementById("contact-adres").getAttribute("href"),
    open: document.querySelector(".contact-actions a").textContent.trim(),
    copy: document.getElementById("kopieer-adres").textContent.trim(),
    uitleg: document.querySelector("#kopie-status + p").textContent.trim(),
    privacy: document.querySelector('a[href="/privacy"]')?.textContent.trim(),
    meta: document.querySelector('meta[name="description"]').content,
    statusRole: document.getElementById("kopie-status").getAttribute("role"),
    statusLive: document.getElementById("kopie-status").getAttribute("aria-live"),
    onbekend: [...(window.__WIW_TAAL_ONTBREEKT__ || [])]
  }));
  assert.equal(contact.lang, "en-GB", "contact: Engelse documenttaal");
  assert.equal(contact.intro, "Do you have a question, comment or idea for watishetweer.nl? You can email support@watishetweer.nl.", "contact: complete introductie met behouden link");
  assert.equal(contact.mailto, "mailto:support@watishetweer.nl", "contact: mailto blijft bestaan");
  assert.equal(contact.open, "Open email", "contact: Engelse e-mailactie");
  assert.equal(contact.copy, "Copy email address", "contact: Engelse kopieerknop");
  assert.equal(contact.uitleg, "If your email app does not open automatically, you can select or copy the address above.", "contact: Engelse terugvaluitleg");
  assert.equal(contact.privacy, "Privacy & data", "contact: correcte privacylink");
  assert.equal(contact.meta, "Questions or feedback about watishetweer.nl? Find the contact email address here and copy it easily.", "contact: Engelse metabeschrijving");
  assert.equal(contact.statusRole, "status", "contact: kopieerfeedback is een status");
  assert.equal(contact.statusLive, "polite", "contact: kopieerfeedback is voor schermlezers aangekondigd");
  assert.deepEqual(contact.onbekend, [], "contact: geen onvertaalde Nederlandse tekst: " + contact.onbekend.join(" | "));
  await t.page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }));
  await t.page.locator("#kopieer-adres").click();
  await t.page.waitForFunction(() => document.getElementById("kopie-status").textContent.trim() === "Could not copy the email address. Select the address above to copy it manually.");
  await t.page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async text => { window.__contactGekopieerd = text; } }
  }));
  await t.page.locator("#kopieer-adres").click();
  await t.page.waitForFunction(() => document.getElementById("kopie-status").textContent.trim() === "Email address copied.");
  assert.equal(await t.page.evaluate(() => window.__contactGekopieerd), "support@watishetweer.nl", "contact: kopieeractie geeft exact het adres door");
  await t.ctx.close();

  /* UX-14: Nederlandse fallback via touch op mobiel en toetsenbord op desktop. */
  for(const width of [390,1366]){
    t=await open(browser,b,"/contact/?taal=nl",null,contactHtml,{width,height:844});
    const p=t.page,knop=p.locator("#kopieer-adres");
    assert.equal(await p.locator("#contact-adres").getAttribute("href"),"mailto:support@watishetweer.nl");
    assert.equal(await p.locator(".contact-actions a").getAttribute("href"),"mailto:support@watishetweer.nl");
    assert.equal(await knop.textContent(),"Kopieer e-mailadres");
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:undefined}));
    if(width===390)await knop.tap();else await knop.press("Enter");
    await p.waitForFunction(()=>document.getElementById("kopie-status").textContent==="Kopiëren lukte niet. Selecteer het e-mailadres hierboven om het handmatig te kopiëren.");
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__contactGekopieerd=text;}}}));
    if(width===390)await knop.tap();else await knop.press("Space");
    await p.waitForFunction(()=>document.getElementById("kopie-status").textContent==="E-mailadres gekopieerd.");
    assert.equal(await p.evaluate(()=>window.__contactGekopieerd),"support@watishetweer.nl");
    await t.ctx.close();
  }
  await browser.close();
  console.log(`Taallader-browsertest geslaagd: standaard Nederlands zonder bundel, ?taal=en/nl, bewaarde keuze, geblokkeerde opslag en schakelaar ${instellingen.schakelaarZichtbaar ? "zichtbaar" : "verborgen"}.`);
})().catch(e => { console.error(e); process.exit(1); });

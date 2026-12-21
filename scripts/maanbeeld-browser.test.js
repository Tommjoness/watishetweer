"use strict";

/* De maan op /maan/ (eigenaar 12 oktober 2026: "akkoord als het overal ter
   wereld klopt"), gemeten op het definitieve artifact:
   1. de maan is de NASA-foto met de belichting erover, geen tekening;
   2. het licht zit aan de goede kant: in Nederland wassend rechts en afnemend
      links, op het zuidelijk halfrond (referentie Sydney) precies andersom;
   3. ook een sikkel van 2% is zichtbaar;
   4. de stand volgt de breedte: rond de evenaar (Quito) draait hij mee met de
      maan die ten noorden of ten zuiden van het zenit staat;
   5. laadt de foto niet, dan blijft er een tekening staan;
   6. het maanicoon van de app staat op het zuidelijk halfrond ondersteboven;
   7. stand, op- en ondergang en tijdzone gelden voor de eigen plaats uit de
      app (wereldwijd), anders voor De Bilt. */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright");
const { maanFaseSvgV2 } = require("./mobile-screenshot-polish.js");
const { laadKern } = require("./nachtzicht-bron.js");

const PUBLIC = path.join(__dirname, "..", "public");
const K = laadKern();
let referentie = null;

/* Onafhankelijke controle: de richting van de maan naar de zon aan de hemel, in
   het horizonstelsel van de waarnemer, als hoek tegen de klok in vanaf "boven". */
const { zonMaanBron } = require("./nachtzicht-bron.js");
const H = new Function(zonMaanBron() + ";return {zonPositie,maanPositie,gmstVan};")();
const GR = Math.PI / 180;
function horizon(pos, D, lat, lon) {
  const u = ((H.gmstVan(D) + lon - pos.ra) % 360 + 360) % 360 * GR, d = pos.dec * GR, f = lat * GR;
  const alt = Math.asin(Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(u));
  const az = Math.atan2(Math.sin(u), Math.cos(u) * Math.sin(f) - Math.tan(d) * Math.cos(f)) + Math.PI;
  return { alt, az, v: [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)] };
}
function zonRichting(ms, lat, lon) {
  const D = ms / 86400000 + 2440587.5 - 2451545.0, m = horizon(H.maanPositie(D), D, lat, lon), z = horizon(H.zonPositie(D), D, lat, lon);
  const boven = [-Math.sin(m.alt) * Math.sin(m.az), -Math.sin(m.alt) * Math.cos(m.az), Math.cos(m.alt)], rechts = [Math.cos(m.az), -Math.sin(m.az), 0];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return (Math.atan2(-dot(z.v, rechts), dot(z.v, boven)) / GR + 360) % 360;
}
const hoekVerschil = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

const TYPES = { ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const pad = decodeURIComponent(req.url.split("?")[0]);
  const f = path.join(PUBLIC, pad.endsWith("/") ? pad + "index.html" : pad);
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  if (f.endsWith(".html")) {
    let html = fs.readFileSync(f, "utf8");
    if (referentie) html = html.replace(/(<script type="application\/json" id="nz-config">)([\s\S]*?)(<\/script>)/, (_, a, json, b) => {
      const cfg = JSON.parse(json); cfg.referentie = { ...cfg.referentie, ...referentie };
      return a + JSON.stringify(cfg).replace(/</g, "\\u003c") + b;
    });
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(html);
  }
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

/* Helderheid van de grote maan: links tegen rechts en de helderste rand. */
async function meet(browser, port, iso, opties = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "dark" });
  const page = await ctx.newPage();
  const fouten = [];
  page.on("pageerror", e => fouten.push(e.message));
  if (opties.zonderFoto) await page.route("**/maan.webp", r => r.abort());
  await page.clock.setFixedTime(new Date(iso));
  await page.goto(`http://127.0.0.1:${port}/maan/`, { waitUntil: "load" });
  await page.waitForFunction(zonder => {
    const el = document.querySelector("#nz-maan-schijf");
    if (zonder) return !!(el && el.querySelector("svg.nz-maan-svg"));
    const c = el && el.querySelector("canvas");
    if (!c) return false;
    const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return d[3] > 0;
  }, !!opties.zonderFoto, { timeout: 15000 });
  const m = await page.evaluate(() => {
    const el = document.querySelector("#nz-maan-schijf"), c = el.querySelector("canvas");
    const iconen = [...document.querySelectorAll("#nz-maan-fasen .nz-maan-beeld")].map(x => x.firstElementChild && x.firstElementChild.tagName.toLowerCase());
    if (!c) return { canvas: false, svg: !!el.querySelector("svg"), iconen };
    const n = c.width, d = c.getContext("2d").getImageData(0, 0, n, n).data, r = n / 2;
    const draai = Number(c.getAttribute("data-draai")), rand = Number(c.getAttribute("data-rand"));
    /* Richting van het licht: zwaartepunt van de helderheid, als hoek tegen de klok
       in vanaf boven; en de helderste rand aan de lichte en de donkere kant. */
    const p = (rand - draai) * Math.PI / 180, ux = -Math.sin(p), uy = -Math.cos(p);
    let sx = 0, sy = 0, som = 0, randLicht = 0, randDonker = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - r, dy = y + 0.5 - r, afst = Math.hypot(dx, dy) / r;
      if (afst > 0.97) continue;
      const i = (y * n + x) * 4, l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sx += dx * l; sy += dy * l; som += l;
      if (afst > 0.85) { const lang = (dx * ux + dy * uy) / (afst * r); if (lang > 0.9) randLicht = Math.max(randLicht, l); if (lang < -0.9) randDonker = Math.max(randDonker, l); }
    }
    const lichtHoek = ((Math.atan2(-sx / som, -sy / som) * 180 / Math.PI) + 360) % 360;
    const hoek = d[3];
    return { canvas: true, lichtHoek, randLicht, randDonker, hoek, draai, rand, iconen };
  });
  await ctx.close();
  assert.deepStrictEqual(fouten, [], `${iso}: scriptfouten`);
  return m;
}

server.listen(0, async () => {
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: require("./vind-browser.js").vindBrowser() || undefined });
  try {
    const MOMENTEN = [
      ["2026-10-09T11:20:00+02:00", "afnemend", 2],
      ["2026-10-15T21:00:00+02:00", "wassend", 23],
      ["2026-10-19T21:00:00+02:00", "wassend", 62],
      ["2026-10-30T06:00:00+01:00", "afnemend", 79]
    ];
    for (const [plaats, ref, zuid] of [["De Bilt", null, false], ["Sydney", { naam: "Sydney", lat: -33.87, lon: 151.21 }, true]]) {
      referentie = ref;
      for (const [iso, soort, pct] of MOMENTEN) {
        const m = await meet(browser, port, iso), label = `${plaats} ${iso} (${soort} ${pct}%)`;
        assert(m.canvas, `${label}: geen maanfoto getekend`);
        assert.strictEqual(m.hoek, 0, `${label}: hoek buiten de schijf is niet doorzichtig`);
        assert.deepStrictEqual(m.iconen, ["canvas", "canvas", "canvas", "canvas"], `${label}: fase-icoontjes`);
        /* De stand is die van de kern op het moment dat de maan daar te zien is,
           en het licht wijst op het scherm naar de zon (onafhankelijk berekend
           in het horizonstelsel). */
        const plek = ref || { lat: 52.1009, lon: 5.1801 }, st = K.maanStand(Date.parse(iso), plek.lat, plek.lon);
        assert(Math.abs(m.draai - st.draai) < 0.06, `${label}: stand ${m.draai}, verwacht ${st.draai}`);
        assert(hoekVerschil(m.rand - m.draai, zonRichting(st.moment, plek.lat, plek.lon)) < 2, `${label}: lichte rand wijst niet naar de zon`);
        if (pct >= 10) assert(hoekVerschil(m.lichtHoek, m.rand - m.draai) < 25, `${label}: licht op het beeld staat op ${m.lichtHoek.toFixed(0)}°, verwacht ${(m.rand - m.draai).toFixed(0)}°`);
        /* Een smalle sikkel: de verlichte rand is duidelijk lichter dan de tegenoverliggende. */
        assert(m.randLicht > m.randDonker + 25, `${label}: sikkel niet zichtbaar (licht ${m.randLicht.toFixed(0)}, donker ${m.randDonker.toFixed(0)})`);
      }
    }
    console.log("Maanbeeld: NASA-foto met belichting; licht wijst naar de zon in De Bilt en Sydney, ook bij 2%.");

    /* Rond de evenaar staat de maan ondersteboven als hij ten noorden van het zenit culmineert. */
    referentie = { naam: "Quito", lat: -0.18, lon: -78.47 };
    for (const iso of ["2026-10-15T21:00:00+02:00", "2026-10-26T06:00:00+01:00"]) {
      const m = await meet(browser, port, iso), verwacht = K.maanStand(Date.parse(iso), -0.18, -78.47).draai;
      assert(Math.abs(m.draai - verwacht) < 0.06, `Quito ${iso}: stand ${m.draai}, verwacht ${verwacht}`);
    }
    referentie = null;
    console.log("Maanbeeld: rond de evenaar volgt de stand de echte hoek (sikkel op zijn kant).");

    const zonder = await meet(browser, port, "2026-10-19T21:00:00+02:00", { zonderFoto: true });
    assert(!zonder.canvas && zonder.svg, "zonder foto blijft de tekening staan");
    assert.deepStrictEqual(zonder.iconen, ["svg", "svg", "svg", "svg"], "zonder foto tekeningen als fase-icoontjes");
    console.log("Maanbeeld: zonder foto blijft de tekening staan.");

    /* Het maanicoon van de app. */
    const noord = maanFaseSvgV2(0.2, 14, false), zuidIcoon = maanFaseSvgV2(0.2, 14, true), volZuid = maanFaseSvgV2(0.5, 14, true);
    assert(!noord.includes("rotate(180") && !noord.includes("data-halfrond"), "noordelijk icoon ongedraaid");
    assert(zuidIcoon.includes('<g transform="rotate(180 12 12)">') && zuidIcoon.includes('data-halfrond="zuid"'), "zuidelijk icoon een halve slag gedraaid");
    assert(volZuid.includes("rotate(180"), "ook de volle maan krijgt dezelfde stand");
    console.log("Maanbeeld: app-icoon staat op het zuidelijk halfrond ondersteboven.");

    /* Eigen plaats (eigenaar, 12 oktober, wereldwijd): de plaats uit de app
       (zelfde browseropslag) bepaalt stand, op- en ondergang en tijdzone. Buiten
       Nederland komt de tijdzone uit de bewaarde verwachting van die plaats;
       ontbreekt die, dan blijft het De Bilt. */
    const iso = "2026-10-12T17:30:00+02:00";
    const sydneyData = { d: { timezone: "Australia/Sydney" }, lat: -33.87, lon: 151.21, label: "Sydney", land: "AU" };
    /* M1: datum en plaats boven het antwoord; een ontbrekende opkomst of ondergang staat er expliciet. */
    const DAGEN_NL = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"], MAANDEN_NL = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
    const datumNL = d => { const p = d.split("-").map(Number); return DAGEN_NL[new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)).getUTCDay()] + " " + p[2] + " " + MAANDEN_NL[p[1] - 1]; };
    const tijdenNL = (op, onder) => { if (!op && !onder) return "De maan komt vandaag niet op en gaat niet onder."; const t = [["Maanopkomst", op], ["Maanondergang", onder]].filter(x => x[1]).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).map(x => x[0] + " " + x[1]); if (!op) t.push("geen maanopkomst vandaag"); if (!onder) t.push("geen maanondergang vandaag"); return t.join("\u00a0· "); };
    for (const [label, plaats, data, naam, lat, lon, tz, zone, isoGeval = iso] of [
      ["Almere uit de app", { lat: 52.351, lon: 5.265, label: "Almere", land: "NL" }, null, "Almere", 52.351, 5.265, "Europe/Amsterdam", "Nederlandse tijd"],
      ["plaats met provincie", { lat: 50.851, lon: 5.691, label: "Maastricht, Limburg", land: "NL" }, null, "Maastricht", 50.851, 5.691, "Europe/Amsterdam", "Nederlandse tijd"],
      ["Sydney met tijdzone", { lat: -33.87, lon: 151.21, label: "Sydney", land: "AU" }, sydneyData, "Sydney", -33.87, 151.21, "Australia/Sydney", "plaatselijke tijd van Sydney"],
      ["buitenland zonder tijdzone", { lat: -33.87, lon: 151.21, label: "Sydney", land: "AU" }, null, "De Bilt", 52.1009, 5.1801, "Europe/Amsterdam", "Nederlandse tijd"],
      ["geen plaats", null, null, "De Bilt", 52.1009, 5.1801, "Europe/Amsterdam", "Nederlandse tijd"],
      ["kapotte opslag", "{kapot", null, "De Bilt", 52.1009, 5.1801, "Europe/Amsterdam", "Nederlandse tijd"],
      /* 1 december 2026: in De Bilt geen maanopkomst (USNO en JPL Horizons, zie het Moon 2.0-protocol). */
      ["De Bilt zonder maanopkomst", null, null, "De Bilt", 52.1009, 5.1801, "Europe/Amsterdam", "Nederlandse tijd", "2026-12-01T12:00:00+01:00"]
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      const fouten = []; page.on("pageerror", e => fouten.push(e.message));
      await page.addInitScript(([p, d]) => { try { localStorage.clear(); if (p !== null) localStorage.setItem("weerbriefing.plaats", typeof p === "string" ? p : JSON.stringify(p)); if (d) localStorage.setItem("weerbriefing.data", JSON.stringify(d)); } catch (e) { } }, [plaats, data]);
      await page.clock.setFixedTime(new Date(isoGeval));
      await page.goto(`http://127.0.0.1:${port}/maan/`, { waitUntil: "load" });
      await page.waitForFunction(() => /^Vandaag, /.test((document.getElementById("nz-maan-wanneer") || {}).textContent || "") && document.querySelector("#nz-maan-schijf canvas"), null, { timeout: 15000 });
      const m = await page.evaluate(() => ({ wanneer: document.getElementById("nz-maan-wanneer").textContent, tijden: document.getElementById("nz-maan-tijden").textContent, plaats: document.getElementById("nz-maan-plaats").textContent, stand: document.getElementById("nz-maan-standplaats").textContent, zone: document.getElementById("nz-maan-tijdzone").textContent, elders: document.getElementById("nz-maan-elders").hidden, draai: Number(document.querySelector("#nz-maan-schijf canvas").getAttribute("data-draai")) }));
      const ref = K.maanOverzicht(Date.parse(isoGeval), lat, lon, tz);
      assert.strictEqual(m.wanneer, `Vandaag, ${datumNL(ref.datum)}, in ${naam}`, `${label}: datum en plaats boven het antwoord`);
      assert.strictEqual(m.tijden, tijdenNL(ref.op, ref.onder), `${label}: maantijden`);
      if (label === "De Bilt zonder maanopkomst") assert.strictEqual(m.tijden, "Maanondergang 13:18\u00a0· geen maanopkomst vandaag", `${label}: ontbrekende opkomst expliciet`);
      assert.strictEqual(m.plaats, naam, `${label}: kleine letters noemen de plaats`);
      assert.strictEqual(m.stand, naam, `${label}: stand vanuit de plaats`);
      assert.strictEqual(m.zone, zone, `${label}: tijdzone in de kleine letters`);
      assert.strictEqual(m.elders, tz !== "Europe/Amsterdam", `${label}: zin over elders in Nederland`);
      assert(Math.abs(m.draai - ref.draai) < 0.06, `${label}: stand ${m.draai}, verwacht ${ref.draai}`);
      assert.deepStrictEqual(fouten, [], `${label}: scriptfouten`);
      await ctx.close();
    }
    console.log("Maanbeeld: stand, op- en ondergang en tijdzone voor de eigen plaats uit de app, wereldwijd; anders De Bilt.");
    /* De nieuwe vormgeving is een laag boven de onveranderde maankern.
       Verifieer vier breedtes, M1-layout/maanformaten, sessiethema, systeem-Auto en bereikbare disclosure. */
    const M1_MAAT = { 320: [160, 36, 1], 390: [184, 36, 1], 768: [220, 40, 2], 1366: [260, 44, 4] };
    for(const width of [320,390,768,1366]){
      const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:2,colorScheme:"light",serviceWorkers:"block"});
      const page=await ctx.newPage(),fouten=[];
      page.on("pageerror",e=>fouten.push(String(e)));
      await page.goto(`http://127.0.0.1:${port}/maan/`,{waitUntil:"load"});
      await page.waitForFunction(()=>document.querySelector("#nz-maan-schijf canvas")&&document.querySelectorAll("#nz-maan-fasen canvas").length===4,null,{timeout:15000});
      const first=await page.evaluate(()=>{
        const schijf=document.getElementById("nz-maan-schijf"),hc=schijf&&schijf.querySelector("canvas");
        const geg=document.querySelector(".nz-maan-gegevens"),vis=document.querySelector(".nz-maan-visueel");
        const fc=[...document.querySelectorAll("#nz-maan-fasen canvas")];
        const fli=[...document.querySelectorAll("#nz-maan-fasen li")];
        const hr=schijf&&schijf.getBoundingClientRect(),gr=geg&&geg.getBoundingClientRect(),vr=vis&&vis.getBoundingClientRect();
        const uniekeRijen=[...new Set(fli.map(li=>Math.round(li.getBoundingClientRect().top/10)))].length;
        return {
          buttons:document.querySelectorAll("#wiw-sitekop #thema [data-keuze]").length,
          oudeKnoppen:document.querySelectorAll("[data-maan-thema]").length,
          main:document.querySelectorAll("main.nz-maan-pagina").length,
          uitleg:!!document.querySelector("details.nz-maan-uitleg > summary"),
          overflow:document.documentElement.scrollWidth-innerWidth,
          auto:document.querySelector('#thema [data-keuze="auto"]')?.getAttribute("aria-pressed"),
          heroCss:hr?Math.round(hr.width):0,
          heroStore:hc?hc.width:0,
          faseCss:fc.map(c=>Math.round(c.getBoundingClientRect().width)),
          faseStore:fc.map(c=>c.width),
          faseKolommen:uniekeRijen===1?4:uniekeRijen===2?2:uniekeRijen===4?1:uniekeRijen,
          gestapeldEerst:!!(gr&&vr&&gr.bottom<=vr.top+2),
          linksRechts:!!(gr&&vr&&gr.right<=vr.left+2)
        };
      });
      const [expHero,expFase,expKol]=M1_MAAT[width];
      /* Sinds K1 staat de weergavekeuze in het gedeelde menu (zonder herladen); de eigen maanknoppen zijn weg. */
      assert.strictEqual(first.buttons,3,`${width}px: precies drie themaknoppen in het menu`);
      assert.strictEqual(first.oudeKnoppen,0,`${width}px: geen eigen maanknoppen meer`);
      assert.strictEqual(first.main,1,`${width}px: precies één maanhoofdinhoud`);
      assert(first.uitleg,`${width}px: technische toelichting blijft bereikbaar`);
      assert(first.overflow<=1,`${width}px: geen horizontale paginaoverflow (${first.overflow}px)`);
      assert.strictEqual(first.auto,"true",`${width}px: nieuwe bezoeker kiest Auto`);
      assert.strictEqual(first.heroCss,expHero,`${width}px: M1 hero-maan CSS-maat ${first.heroCss}px verwacht ${expHero}px`);
      assert.strictEqual(first.heroStore,expHero*2,`${width}px: M1 hero-maan DPR2 backing-store ${first.heroStore}px verwacht ${expHero*2}px`);
      assert.deepStrictEqual(first.faseCss,[expFase,expFase,expFase,expFase],`${width}px: M1 fase-iconen CSS-maat`);
      assert.deepStrictEqual(first.faseStore,[expFase*2,expFase*2,expFase*2,expFase*2],`${width}px: M1 fase-iconen DPR2 backing-store`);
      assert.strictEqual(first.faseKolommen,expKol,`${width}px: M1 fasen in ${expKol} kolom(men)`);
      if(width<700)assert(first.gestapeldEerst,`${width}px: mobiel gestapeld met gegevens eerst`);
      else assert(first.linksRechts,`${width}px: gegevens links, grote maan rechts`);
      /* Vanaf 1440px staat het menu op subpagina's al open als zijbalk "Snel naar" (K2); anders eerst openen. */
      if(!await page.locator("#wiw-menu").evaluate(d=>d.open))await page.locator("#wiw-menu > summary").click();
      await page.locator('#thema [data-keuze="donker"]').click();
      await page.waitForFunction(()=>document.documentElement.getAttribute("data-thema")==="donker");
      assert.strictEqual(await page.locator('#thema [data-keuze="donker"]').getAttribute("aria-pressed"),"true",`${width}px: Donker is geselecteerd`);
      await page.locator('#thema [data-keuze="licht"]').click();
      await page.waitForFunction(()=>document.documentElement.getAttribute("data-thema")==="licht");
      assert.strictEqual(await page.locator('#thema [data-keuze="licht"]').getAttribute("aria-pressed"),"true",`${width}px: Licht is geselecteerd`);
      await page.locator('#thema [data-keuze="auto"]').click();
      await page.keyboard.press("Escape");
      await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-thema"));
      await page.emulateMedia({colorScheme:"dark"});
      await page.waitForFunction(()=>document.documentElement.getAttribute("data-thema")==="donker");
      await page.locator(".nz-maan-uitleg > summary").focus();
      await page.keyboard.press("Enter");
      assert(await page.locator(".nz-maan-uitleg").evaluate(el=>el.open),`${width}px: disclosure opent met Enter`);
      assert.deepStrictEqual(fouten,[],`${width}px: geen JS-fouten`);
      await ctx.close();
    }
    console.log("Maanpagina UX: vier breedtes, M1-layout/formaten, themakeuze, systeem-Auto, disclosure, overflow en foutvrij geslaagd.");

    /* De toelichting volgt beide randen van het fasenoverzicht, ook op brede schermen. */
    for (const width of [320, 390, 768, 1366, 1920]) for (const taal of ["nl", "en"]) {
      const ctx = await browser.newContext({viewport:{width,height:900},colorScheme:"light",serviceWorkers:"block",locale:taal==="en"?"en-GB":"nl-NL"});
      try {
        const page = await ctx.newPage();
        await page.goto(`http://127.0.0.1:${port}/maan/?taal=${taal}`, {waitUntil:"load"});
        await page.waitForFunction(lang=>document.documentElement.lang===lang,taal==="en"?"en-GB":"nl");
        await page.waitForFunction(()=>document.querySelectorAll("#nz-maan-fasen li").length===4);
        await page.evaluate(()=>document.fonts.ready);
        for (const theme of ["light", "dark"]) {
          await page.emulateMedia({colorScheme:theme});
          await page.waitForFunction(dark=>(document.documentElement.getAttribute("data-thema")==="donker")===dark,theme==="dark");
          const label = `${width}px ${taal} ${theme}`;
          const m = await page.evaluate(()=>{
            const raster = document.querySelector("#nz-maan-fasen").getBoundingClientRect();
            const selectors = [".nz-maan-inleiding", ".nz-maan-tijdregel", ".nz-maan-uitleg", ".nz-sterren-sectie", ".nz-sterren-sectie p", ".nz-maan-footer", ".nz-maan-footer nav"];
            return {overflow:document.documentElement.scrollWidth-innerWidth, edges:selectors.map(selector=>{
              const r=document.querySelector(selector).getBoundingClientRect();
              return {selector,left:r.left-raster.left,right:r.right-raster.right};
            })};
          });
          assert(m.overflow<=1,`${label}: geen horizontale overflow (${m.overflow}px)`);
          for (const e of m.edges) assert(Math.abs(e.left)<=1&&Math.abs(e.right)<=1,`${label}: ${e.selector} uitlijning ${e.left}/${e.right}px`);
        }
      } finally { await ctx.close(); }
    }
    console.log("Maanpagina uitlijning: 20 combinaties van breedte, taal en thema geslaagd.");

    const url = `http://127.0.0.1:${port}/maan/`;
    const overgang = await browser.newPage();
    try {
      await overgang.clock.setFixedTime(new Date("2026-10-25T12:00:00Z"));
      await overgang.addInitScript(() => {
        Object.defineProperty(window, "WeatherNowNachtzichtKern", {
          configurable: true,
          set(kern) {
            Object.defineProperty(window, "WeatherNowNachtzichtKern", { value: kern, configurable: true });
            const origineel = kern.maanOverzicht;
            kern.maanOverzicht = (...args) => {
              const opMs = Date.parse("2026-10-25T00:55:00Z"), onderMs = Date.parse("2026-10-25T01:05:00Z");
              return { ...origineel(...args), opMs, onderMs, op: kern.naarLokaal(opMs, args[3]), onder: kern.naarLokaal(onderMs, args[3]) };
            };
          }
        });
      });
      await overgang.goto(url);
      assert.strictEqual(await overgang.locator("#nz-maan-tijden").textContent(), "Maanopkomst 02:55\u00a0· Maanondergang 02:05",
        "eerste 02:55 (CEST) komt vóór tweede 02:05 (CET)");
    } finally { await overgang.close(); }

    const zonderJs = await browser.newContext({ javaScriptEnabled: false });
    try {
      const pagina = await zonderJs.newPage();
      await pagina.goto(url);
      const statisch = await pagina.locator(".nz-maan noscript").innerText();
      const stempel = /momentopname van (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/.exec(statisch);
      assert(stempel, "no-JS toont de datum en tijd van de build");
      const m = K.maanOverzicht(Date.parse(stempel[1] + "T" + stempel[2] + "Z"), 52.1009, 5.1801, "Europe/Amsterdam");
      const tijdregel = [["op", m.opMs, m.op], ["onder", m.onderMs, m.onder]]
        .filter(([, ms]) => ms !== null).sort((a, b) => a[1] - b[1]).map(([type, , tijd]) => type + " " + tijd).join(", ");
      assert(statisch.includes("Voor De Bilt op " + m.datum + ": " + (tijdregel || "geen opkomst of ondergang op deze dag")));
      assert.strictEqual(await pagina.locator("noscript li").count(), 4, "hoofdfasen staan ook in de no-JS-weergave");
    } finally { await zonderJs.close(); }
    console.log("Maanpagina: dubbel klokuur chronologisch en gedateerde momentopname zonder JavaScript.");


  } finally {
    await browser.close();
    server.close();
  }
});

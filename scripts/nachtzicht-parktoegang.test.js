"use strict";

/* Parktoegang en uitklapbare parkrijen op het Nachtzicht-overzicht (P26), zonder browser:
   - alle 19 geselecteerde parken hebben toegangsinformatie met officiële bron en controledatum, en geen enkel ander;
   - nergens een algemene toezegging over nachttoegang; onbekend staat er als onbekend;
   - de parknaam blijft de directe link naar de parkpagina, met een aparte uitklapknop;
   - toegang staat los van de weerwaarden (eigen kolom, eigen blok) en verandert niets aan de rij die de runtime vult;
   - iedere tekst heeft een Engelse vertaling;
   - park- en maanpagina's krijgen hier niets van mee. */

const assert = require("assert");
const { PARKTOEGANG, GECONTROLEERD, KORT } = require("./parktoegang.config.js");
const { parkenMetLicht, parkPagina, overzichtPagina, maanPagina } = require("./generate-nachtzicht.js");
const { BASIS } = require("./nachtzicht.config.js");
const { kernBron } = require("./nachtzicht-bron.js");
const vertaler = require("../taal/vertaalkern.js").maakVertaler(require("../taal/en.js"));

const parken = parkenMetLicht();
assert.deepStrictEqual(Object.keys(PARKTOEGANG).sort(), parken.map(p => p.slug).sort(), "toegangsinformatie hoort bij precies de geselecteerde parken");

/* ---------- inhoud per park ---------- */
const TOEZEGGING = /24\/7|dag en nacht|dag én nacht|altijd (?:open|toegankelijk)|(?:vrije|onbeperkte) (?:nacht)?toegang|vrij toegankelijk/i;
for (const p of parken) {
  const t = PARKTOEGANG[p.slug], alles = [t.tekst, t.parkeren, t.letOp].join(" ");
  assert(KORT.includes(t.kort), `${p.slug}: onbekend kort label "${t.kort}"`);
  for (const veld of ["tekst", "parkeren", "letOp"]) assert(/[.]$/.test(t[veld]) && t[veld].length > 30, `${p.slug}: ${veld} ontbreekt of is geen zin`);
  assert(!TOEZEGGING.test(alles), `${p.slug}: algemene toezegging over toegang: ${alles}`);
  assert(!/—|–/.test(alles), `${p.slug}: gedachtestreep in lopende tekst`);
  assert(t.bronnen.length >= 1 && t.bronnen.every(([naam, url]) => naam && /^https:\/\/[^\s?#]+$/.test(url)), `${p.slug}: officiële bron ontbreekt of heeft een volgparameter`);
  /* Openingstijden als vaste tekst; adres van een officieel startpunt met postcode of plaats. */
  assert(/[.]$/.test(t.open) && !TOEZEGGING.test(t.open), `${p.slug}: openingstijden ontbreken of beloven te veel: ${t.open}`);
  assert(/zonsopgang tot zonsondergang|Geen vaste openingstijden|\d\.00 tot \d|behalve op Marnewaard/.test(t.open), `${p.slug}: openingstijden zijn onduidelijk: ${t.open}`);
  assert.strictEqual(t.kort === "Verschilt per gebied", /^Geen vaste openingstijden/.test(t.open), `${p.slug}: label en openingstijden spreken elkaar tegen`);
  const [naam, adres, bron] = t.startpunt;
  assert(naam && /^[^,]+ \d+[a-z]?, (?:\d{4} [A-Z]{2} )?[A-Z]/.test(adres) && /^https:\/\/[^\s?#]+$/.test(bron), `${p.slug}: startpunt onvolledig: ${t.startpunt}`);
  /* Alleen Lauwersmeer heeft een bron voor nachtelijk wandelen in het gebied als geheel. */
  assert.strictEqual(t.kort === "Deels ook 's nachts", p.slug === "lauwersmeer", `${p.slug}: nachtlabel zonder bron`);
}
/* Parkeren: onbekend is expliciet onbekend; alleen parken met een eigen bronregel wijken af. */
const metParkeerregel = parken.filter(p => !/We vonden geen regels voor parkeren/.test(PARKTOEGANG[p.slug].parkeren)).map(p => p.slug).sort();
assert.deepStrictEqual(metParkeerregel, ["schiermonnikoog", "zuid-kennemerland"], "onbekende parkeerregels staan niet expliciet als onbekend");
/* Dragende bronclaims die een bezoeker in het donker raken. */
const bevat = (slug, veld, deel) => assert(PARKTOEGANG[slug][veld].includes(deel), `${slug}: ${veld} mist "${deel}"`);
bevat("lauwersmeer", "tekst", "Marnewaard geldt deze nachtregeling niet");
bevat("nieuw-land", "letOp", "Op Marker Wadden mag je het natuurgebied tussen zonsondergang en zonsopgang niet in.");
bevat("veluwezoom", "parkeren", "tussen zonsondergang en zonsopkomst altijd dicht voor gemotoriseerd verkeer");
bevat("schiermonnikoog", "letOp", "niet bewegwijzerd en geeft geen nachtelijke toegang tot het hele park");
bevat("biesbosch", "letOp", "geen toestemming om overal 's nachts te varen");
bevat("hoge-veluwe", "tekst", "Het kan al donker zijn terwijl het park nog open is");
bevat("zuid-kennemerland", "tekst", "slagbomen");
bevat("hoge-veluwe", "open", "november en december 9.00 tot 18.00 uur");
bevat("drentsche-aa", "tekst", "verschillen per gebied");
assert(!/Homanshof/.test(JSON.stringify(PARKTOEGANG)), "informatiecentrum Homanshof is sinds 2021 gesloten");

/* ---------- opbouw van het overzicht ---------- */
const kern = kernBron(), html = overzichtPagina(parken, kern);
const esc = v => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
for (const p of parken) {
  const t = PARKTOEGANG[p.slug];
  const rij = new RegExp(`<tr data-park="${p.slug}"[^>]*>([\\s\\S]*?)</tr>`).exec(html)[1];
  const detail = new RegExp(`<tr class="nz-detail" id="nz-d-${p.slug}" hidden>([\\s\\S]*?)</tr>`).exec(html);
  assert(detail, `${p.slug}: uitklapdeel ontbreekt of staat niet dicht`);
  assert(rij.includes(`<a href="${BASIS}${p.slug}/" translate="no">${p.kort}</a>`), `${p.slug}: de parknaam is geen directe link meer`);
  assert(rij.includes(`<button type="button" class="nz-uitklap" aria-expanded="false" aria-controls="nz-d-${p.slug}" aria-label="Details van ${p.kort}">`), `${p.slug}: aparte uitklapknop ontbreekt`);
  assert(!/<a [^>]*>(?:(?!<\/a>)[\s\S])*<button/.test(rij) && !/<button[^>]*>(?:(?!<\/button>)[\s\S])*<a /.test(rij), `${p.slug}: link en knop zitten in elkaar`);
  assert(rij.includes(`<td class="nz-toegang"><span class="nz-lbl-t">Parktoegang</span>${esc(t.kort)}</td>`), `${p.slug}: korte parktoegang ontbreekt in de rij`);
  for (const veld of ["tekst", "parkeren", "letOp"]) assert(detail[1].includes(esc(t[veld])), `${p.slug}: ${veld} staat niet in het uitklapdeel`);
  for (const [, url] of t.bronnen) assert(detail[1].includes(`href="${url}"`), `${p.slug}: bronlink ${url} ontbreekt`);
  const route = /<a class="nz-route" href="([^"]+)" rel="noopener noreferrer">Plan je route in Google Maps<\/a>/.exec(detail[1]);
  assert(route, `${p.slug}: routelink ontbreekt`);
  const doel = new URL(route[1].replace(/&amp;/g, "&"));
  assert.strictEqual(doel.origin + doel.pathname + "?api=" + doel.searchParams.get("api"), "https://www.google.com/maps/dir/?api=1", `${p.slug}: routelink`);
  assert(doel.searchParams.get("destination").endsWith(", " + t.startpunt[1]) && t.startpunt[0].startsWith(doel.searchParams.get("destination").split(", ")[0]), `${p.slug}: route gaat niet naar het getoonde adres`);
  for (const deel of [t.open, ...t.startpunt.slice(0, 2)]) assert(detail[1].includes(esc(deel)), `${p.slug}: "${deel}" staat niet in het uitklapdeel`);
  assert(detail[1].includes(`Gecontroleerd op ${GECONTROLEERD}.`), `${p.slug}: controledatum ontbreekt`);
  assert(!/score|kijkvenster|bewolk/i.test(detail[1].slice(detail[1].indexOf('<div class="nz-dtoegang">'), detail[1].indexOf('<p class="klein">')).replace("ook niet bij een hoge zichtscore", "")), `${p.slug}: weer en toegang lopen door elkaar`);
}
assert(!/Toegankelijkheid/.test(html.slice(html.indexOf("<main"), html.indexOf("</main>"))), "de kolom heet Parktoegang, niet Toegankelijkheid");
/* Kolomvolgorde: vaste parkgegevens eerst, daarna vannacht; de weerkolommen blijven de laatste twee. */
assert.deepStrictEqual([...html.slice(0, html.indexOf("<tbody>")).matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map(m => m[1]), ["Park", "Lichtvervuiling", "Parktoegang", "Vannacht", "Beste periode"]);
/* Uitleg van de drie begrippen en van een hoge score zonder kijkvenster, ook zonder uitklappen of JavaScript bereikbaar. */
const uitleg = /<details class="nz-verschil"[^>]*>([\s\S]*?)<\/details>/.exec(html)[1];
assert(uitleg.includes("Lichtvervuiling en parktoegang tellen niet mee in de zichtscore."), "Zichtscore moet lichtvervuiling en parktoegang uitsluiten");
const voorSamenvatting = html.slice(html.indexOf("<main"), html.indexOf('<div class="nz-antwoordkader">'));
assert(voorSamenvatting.includes("De beste parken in de samenvatting zijn gekozen op kijkomstandigheden, niet op lichtvervuiling of parktoegang. Controleer de parktoegang vóór vertrek."), "Zichtbare uitleg vóór de samenvatting ontbreekt");
for (const deel of ["<dt>Zichtscore</dt>", "<dt>Kijkvenster</dt>", "<dt>Parktoegang</dt>", "Een park kan dus een hoge score hebben zonder kijkvenster.", "geen toestemming om een gebied of parkeerplaats te betreden"]) assert(uitleg.includes(deel), `uitleg mist: ${deel}`);
assert(/<noscript><style>[^<]*\.nz-detail\[hidden\][^<]*<\/style><\/noscript>/.test(html), "zonder JavaScript blijft de toegangsinformatie verborgen");

/* ---------- andere pagina's ---------- */
for (const anders of [parkPagina(parken[0], kern), maanPagina(kern, Date.UTC(2026, 9, 6, 12))]) {
  const zonderScript = anders.replace(/<script>[\s\S]*?<\/script>/g, "");
  assert(!/nz-uitklap|nz-detail|nz-toegang|nz-verschil/.test(zonderScript), "opmaak van het overzicht lekt naar een andere pagina");
}

/* ---------- Engels ---------- */
const eng = nl => { const en = vertaler.vertaal(nl); assert(en && en !== nl, `zonder Engelse vertaling: ${nl}`); return en; };
for (const p of parken) {
  const t = PARKTOEGANG[p.slug];
  for (const nl of [t.kort, t.open, t.tekst, t.parkeren, t.letOp]) eng(nl);
  assert.strictEqual(eng(`Details van ${p.kort}`), `Details for ${p.kort}`);
}
assert.strictEqual(eng("Parktoegang"), "Park access");
assert.strictEqual(eng("Lichtvervuiling en parktoegang tellen niet mee in de zichtscore."), "Light pollution and park access are not included in the stargazing score.");
assert.strictEqual(eng("De beste parken in de samenvatting zijn gekozen op kijkomstandigheden, niet op lichtvervuiling of parktoegang."), "The best parks in the summary are selected by viewing conditions, not by light pollution or park access.");
assert.strictEqual(eng("Controleer de parktoegang vóór vertrek."), "Check park access before setting off.");
assert.strictEqual(eng(PARKTOEGANG.lauwersmeer.tekst), "In the Lauwersmeer area, walking on roads and paths is also permitted at night. This night-access arrangement does not apply to the Marnewaard military training area, where separate rules and closures may apply.");
assert(eng(PARKTOEGANG["nieuw-land"].letOp).startsWith("On Marker Wadden, you may not enter the nature reserve between sunset and sunrise."));
assert.strictEqual(eng(`Gecontroleerd op ${GECONTROLEERD}.`), "Checked on 23 December 2026.");
/* De Melkweg hangt niet alleen af van lichtvervuiling: naast de score van vannacht noemt iedere zin de voorwaarde. */
for (const p of parken) {
  const zin = new RegExp(`id="nz-d-${p.slug}"[\\s\\S]*?<dt>Lichtvervuiling</dt><dd class="nz-waarde">[^<]*</dd><dd>([^<]*)</dd>`).exec(html)[1];
  if (!/Melkweg/.test(zin)) continue;
  assert(/heldere, donkere en maanloze nacht/.test(zin), `${p.slug}: Melkwegzin zonder voorwaarde: ${zin}`);
  assert(/on a clear, dark, moonless night/i.test(eng(zin)) && /Milky Way/.test(eng(zin)), `${p.slug}: Engelse Melkwegzin zonder voorwaarde: ${eng(zin)}`);
}
const uitlegTekst = uitleg.replace(/<\/(?:dt|dd|p|summary)>/g, "\n").replace(/<[^>]+>/g, "").split("\n").map(s => s.trim()).filter(Boolean);
for (const nl of uitlegTekst) eng(nl.replace(/&amp;/g, "&"));

console.log(`Parktoegang: ${parken.length} parken met korte status, openingstijden, bezoekerstekst, adres en route, parkeren, aandachtspunt, officiële bron en controledatum; geen algemene nachttoezegging; volledig vertaald.`);

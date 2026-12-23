"use strict";

/* Plaatsgebonden waarschuwingen uit de kleine MeteoAlarm-landfeed plus de afzonderlijke CAP-berichten.

   Aanleiding (22 december 2026): de grote Nederlandse feed is 37 tot 42 MB door duizenden groene berichten en past
   niet meer binnen de tijdslimieten. De landfeed (circa 5 kB) noemt alleen de geldende meldingen, met per melding
   een link naar het volledige CAP-bericht (XML) met teksten en gebieden.

   Uitgangspunt: "geen waarschuwing" mag alleen volgen uit een bewezen volledige set. Daarom:
   - de landfeed is compleet (hele document welgevormd), van het juiste land en recent bijgewerkt (feed-updated; de feed
     wordt ook zonder waarschuwingen ongeveer elke tien minuten bijgewerkt);
   - ieder genoemd bericht is opgehaald, is het genoemde bericht (zelfde identifier) en heeft leesbare gebieden;
   - bericht en landfeed spreken elkaar niet tegen, en alle talen in het bericht gaan over hetzelfde;
   - wat daar niet aan voldoet, blijft als niet te plaatsen melding in het antwoord staan. */

const { SaxesParser } = require("./extern/saxes.cjs");
const { isNCNameStartChar } = require("./extern/xmlchars-xmlns10-ed3.cjs");

const BASIS = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-";
const FEED_MAX_LEEFTIJD_MS = 30 * 60000;
const MAX_KLOKVERSCHIL_MS = 5 * 60000;
/* Cloudflare Free: 50 externe verzoeken per aanroep en zes tegelijk wachtend op headers. */
const MAX_MELDINGEN = 20;
const MAX_TEGELIJK = 5;
const MAX_XML_TEKENS = 2000000;
const ATOM = "http://www.w3.org/2005/Atom";

class CapFout extends Error {
  constructor(reden) { super("CAP-bericht onbruikbaar: " + reden); this.name = "CapFout"; }
}
const eis = (ok, reden) => { if (!ok) throw new CapFout(reden); };

/* ---------- XML ---------- */

const NAMEN = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function ontsnap(s) {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|\w+);|&/g, (heel, n) => {
    eis(n, "losse &");
    if (n[0] !== "#") { eis(Object.hasOwn(NAMEN, n), "onbekende entiteit"); return NAMEN[n]; }
    const punt = n[1] === "x" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10);
    eis(punt > 0 && punt <= 0x10ffff, "ongeldig teken");
    return String.fromCodePoint(punt);
  });
}
/* Alleen welgevormde XML 1.0 met kloppende naamruimten. Dat oordeel is van saxes, een strikte bestaande parser zonder
   netwerk of externe entiteiten. Daarbovenop weigeren we wat saxes doorlaat of niet beoordeelt, en wat de bron niet
   gebruikt: DTD, verwerkingsinstructies, XML 1.1, een andere codering dan UTF-8 en losse surrogaten. */
function leesXml(xml) {
  eis(typeof xml === "string" && xml.length > 0 && xml.length <= MAX_XML_TEKENS, "lengte");
  eis(!/\p{Surrogate}/u.test(xml), "los surrogaat");
  const wortel = { naam: "", kinderen: [], tekst: "" }, stapel = [wortel], top = () => stapel[stapel.length - 1];
  const lokaal = q => eis(isNCNameStartChar(q.slice(q.indexOf(":") + 1).codePointAt(0)), "naam");
  const lezer = new SaxesParser({ xmlns: true, position: false });
  lezer.on("error", e => { throw new CapFout(e.message); });
  lezer.on("doctype", () => eis(false, "DTD"));
  lezer.on("processinginstruction", () => eis(false, "verwerkingsinstructie"));
  lezer.on("xmldecl", d => eis(d.version === "1.0" && (d.encoding === undefined || /^utf-8$/i.test(d.encoding)), "declaratie"));
  lezer.on("opentag", tag => {
    lokaal(tag.name); Object.keys(tag.attributes).forEach(lokaal);
    const knoop = { naam: tag.local, kwalificatie: tag.name, ruimte: tag.uri, kinderen: [], tekst: "" };
    top().kinderen.push(knoop); stapel.push(knoop); eis(stapel.length < 20, "te diep");
  });
  lezer.on("closetag", () => stapel.pop());
  lezer.on("text", t => { top().tekst += t; });
  lezer.on("cdata", t => { top().tekst += t; });
  lezer.write(xml).close();
  return wortel.kinderen[0];
}
const alle = (k, naam) => k.kinderen.filter(x => x.naam === naam);
const een = (k, naam) => { const l = alle(k, naam); eis(l.length <= 1, "dubbel " + naam); return l.length ? l[0].tekst.trim() : undefined; };
const paren = (k, naam) => alle(k, naam).map(p => ({ value: een(p, "value"), valueName: een(p, "valueName") }));
const metInhoud = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));

/* CAP-XML → dezelfde vorm als "alert" in de grote JSON-feed, zodat uitCap ongewijzigd blijft. */
function capNaarAlert(xml) {
  const a = leesXml(xml);
  eis(a.naam === "alert", "geen alert");
  return metInhoud({
    identifier: een(a, "identifier"), status: een(a, "status"), msgType: een(a, "msgType"), references: een(a, "references"),
    info: alle(a, "info").map(i => metInhoud({
      language: een(i, "language"), event: een(i, "event"), headline: een(i, "headline"), severity: een(i, "severity"),
      effective: een(i, "effective"), onset: een(i, "onset"), expires: een(i, "expires"),
      description: een(i, "description"), instruction: een(i, "instruction"),
      parameter: paren(i, "parameter"),
      area: alle(i, "area").map(g => metInhoud({
        areaDesc: een(g, "areaDesc"), polygon: alle(g, "polygon").map(p => p.tekst.trim()),
        circle: alle(g, "circle").map(p => p.tekst.trim()), geocode: paren(g, "geocode")
      }))
    }))
  });
}

/* ---------- controle van één bericht ---------- */

const metZone = t => typeof t === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(t) && Number.isFinite(Date.parse(t));
function eisPolygoon(tekst) {
  const punten = tekst.split(/\s+/).map(p => p.split(",").map(x => x === "" ? NaN : Number(x)));
  eis(punten.length >= 4 && punten.every(p => p.length === 2 && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180), "polygoon");
  const a = punten[0], z = punten[punten.length - 1];
  eis(a[0] === z[0] && a[1] === z[1], "polygoon niet gesloten");
}
function eisCirkel(tekst) {
  const m = /^(-?[\d.]+),(-?[\d.]+) ([\d.]+)$/.exec(tekst);
  eis(m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180 && Number(m[3]) >= 0, "cirkel");
}
const emmaCodes = g => (g.geocode || []).filter(c => /^EMMA_ID$/i.test(c.valueName || "")).map(c => c.value);

const niveauVan = i => parseInt(i.parameter.find(p => /^awareness_level$/i.test(p.valueName || "")).value, 10);
/* Zelfde keuze als uitCap: onset is optioneel in CAP. null = geen begintijd, dus geldig vanaf verzending. */
const beginVan = i => i.onset || i.effective ? Date.parse(i.onset || i.effective) : null;
const KLEUR_NIVEAU = { Green: 1, Yellow: 2, Orange: 3, Red: 4 };

/* regioBekend(code): kennen wij de vorm van deze EMMA-regio? Zonder polygoon, cirkel of bekende regio is niet te
   bewijzen dat een plaats erbuiten ligt. */
function controleerAlert(alert, melding, regioBekend) {
  eis(alert.identifier && alert.identifier === melding.id, "ander bericht dan de landfeed noemt");
  eis(["Actual", "Exercise", "System", "Test", "Draft"].includes(alert.status), "status");
  eis(["Alert", "Update", "Cancel"].includes(alert.msgType), "berichttype");
  for (const item of melding.items) {
    eis([alert.status, ""].includes(veld(item, "cap:status")), "andere status dan de landfeed");
    eis([alert.msgType, ""].includes(veld(item, "cap:message_type")), "ander berichttype dan de landfeed");
  }
  if (alert.status !== "Actual" || alert.msgType === "Cancel") return alert;
  eis(Array.isArray(alert.info) && alert.info.length > 0, "geen info");
  const codes = new Set();
  for (const i of alert.info) {
    eis(i.language && i.event, "taal of gebeurtenis");
    eis(metZone(i.expires) && [i.onset, i.effective].every(t => t === undefined || metZone(t)), "tijd");
    const niveau = (i.parameter || []).filter(p => /^awareness_level$/i.test(p.valueName || ""));
    eis(niveau.length === 1 && /^\s*[1-4]\s*(?:;|$)/.test(niveau[0].value || ""), "niveau");
    eis(Array.isArray(i.area) && i.area.length > 0, "geen gebied");
    for (const g of i.area) {
      (g.polygon || []).forEach(eisPolygoon);
      (g.circle || []).forEach(eisCirkel);
      const emma = emmaCodes(g);
      emma.forEach(c => codes.add(c));
      eis((g.polygon || []).length || (g.circle || []).length || (emma.length && emma.every(regioBekend)), "gebied niet te bepalen");
    }
  }
  for (const c of melding.emma) eis(codes.has(c), "gebied uit de landfeed ontbreekt");
  eisZelfdeInAlleTalen(alert.info);
  eisZelfdeAlsLandfeed(alert, melding);
  return alert;
}
/* De site toont één tekstblok, in de taal van de bezoeker. Dat mag alleen als ieder blok over hetzelfde gaat: anders
   kan een gebied, tijd of kleur die alleen in een ander blok staat ongemerkt wegvallen. */
function eisZelfdeInAlleTalen(info) {
  const talen = info.map(i => i.language.slice(0, 2).toLowerCase());
  eis(new Set(talen).size === talen.length, "meer blokken in dezelfde taal");
  const kern = i => JSON.stringify([niveauVan(i), Date.parse(i.expires), beginVan(i),
    i.area.map(g => JSON.stringify([g.polygon, g.circle, g.geocode])).sort()]);
  eis(info.every(i => kern(i) === kern(info[0])), "talen verschillen");
}
const getallen = polygoon => polygoon.split(/[\s,]+/).map(Number).join();
/* De landfeed noemt deze melding. Is het bericht lager, later ingaand, korter geldig of zonder dat gebied, dan is niet vast
   te stellen wat klopt. Een hogere kleur, eerder begin of langere duur in het bericht verbergt niets en blijft dus bruikbaar.
   Ontbreekt een tijd in de landfeed, dan is er niets om te vergelijken en telt het bericht zelf; een onleesbare tijd keurt af. */
function eisZelfdeAlsLandfeed(alert, melding) {
  const info = alert.info[0], namen = new Set(alert.info.flatMap(i => i.area.map(g => g.areaDesc)));
  const vormen = new Set(info.area.flatMap(g => (g.polygon || []).map(getallen)));
  for (const item of melding.items) {
    const kleur = (/^(Green|Yellow|Orange|Red)\b/.exec(veld(item, "title")) || [])[1];
    eis(niveauVan(info) >= (KLEUR_NIVEAU[kleur] || 2), "lager dan de landfeed");
    const eind = tijdUit(item, "cap:expires"), begin = tijdUit(item, "cap:onset");
    eis(eind === null || Date.parse(info.expires) >= eind, "eerder verlopen dan de landfeed");
    eis(begin === null || beginVan(info) <= begin, "later ingaand dan de landfeed");
    const gebied = ontsnap(veld(item, "cap:areaDesc"));
    eis(!gebied || namen.has(gebied), "gebied uit de landfeed ontbreekt");
    for (const p of item.match(/<cap:polygon[\s\S]*?<\/cap:polygon>/g) || []) eis(vormen.has(getallen(veld(p, "cap:polygon"))), "andere polygoon dan de landfeed");
  }
}

/* ---------- landfeed ---------- */

const veld = (item, naam) => {
  const m = new RegExp("<" + naam + "(?:\\s[^>]*)?>([^<]*)</" + naam + ">").exec(item);
  return m ? m[1].trim() : "";
};
/* null = staat er niet; NaN = staat er, maar is geen tijd met tijdzone. */
const tijdUit = (item, naam) => { const t = veld(item, naam); return t ? (metZone(t) ? Date.parse(t) : NaN) : null; };
const aantal = (tekst, naam) => (tekst.match(new RegExp("<" + naam + "[\\s/>]", "g")) || []).length;
const EENMALIG = ["title", "cap:identifier", "cap:status", "cap:message_type", "cap:onset", "cap:expires", "cap:areaDesc"];
const telEntries = k => k.kinderen.reduce((n, x) => n + (x.naam === "entry") + telEntries(x), 0);
/* De items worden hieronder als tekst gelezen. Dat mag alleen als de XML-lezer precies dezelfde items en velden ziet:
   dus niets in commentaar, CDATA, een ander voorvoegsel of een dieper niveau. */
const zelfdeItem = (tekst, k) => k.kwalificatie === "entry" && EENMALIG.every(n => aantal(tekst, n) === k.kinderen.filter(x => x.kwalificatie === n).length);
/* Land-ID en tijdstempel, alleen als het hele document welgevormd is en iedere melding rechtstreeks in de feed staat en ook
   als item is gelezen. Anders null: een kop en een sluittag bewijzen niet dat er niets ontbreekt. */
function leesKop(tekst, items) {
  try {
    eis(!tekst.includes("\uFFFD"), "onleesbare bytes"); // zo toont Response.text() ongeldige UTF-8
    const feed = leesXml(tekst), entries = alle(feed, "entry");
    eis(feed.naam === "feed" && feed.ruimte === ATOM && entries.length === items.length && telEntries(feed) === items.length, "opbouw");
    eis(entries.every((k, i) => zelfdeItem(items[i], k)), "items");
    return { id: een(feed, "id"), bijgewerkt: een(feed, "updated") };
  } catch (e) { if (e instanceof CapFout) return null; throw e; }
}
/* Geeft { volledig, meldingen, los }. volledig = de feed zelf is heel, van dit land en recent. los = items zonder
   bruikbare link; die kunnen nooit aan een plaats worden gekoppeld. Vervallen items tellen niet mee. */
function leesLandfeed(tekst, slug, land, nu = Date.now()) {
  const stukken = tekst.split("<entry");
  /* Zonder precies één geldig land-ID en precies één tijdstempel met tijdzone bewijst de feed niets, ook niet als hij
     leeg en welgevormd is. Echte MeteoAlarm-feeds hebben beide altijd, ook zonder meldingen. */
  const kop = leesKop(tekst, stukken.slice(1)), leeftijd = kop ? nu - Date.parse(kop.bijgewerkt) : NaN;
  const volledig = kop !== null && new RegExp("^tag:meteoalarm\\.org,\\d{4}-\\d{2}-\\d{2}:" + land + "$").test(kop.id)
    && metZone(kop.bijgewerkt) && leeftijd <= FEED_MAX_LEEFTIJD_MS && leeftijd >= -MAX_KLOKVERSCHIL_MS;
  const perLink = new Map(), los = [];
  for (const s of stukken.slice(1)) {
    const item = "<entry" + s.replace(/<\/entry>[\s\S]*$/, "</entry>");
    /* Dubbel, of aanwezig maar leeg of onleesbaar: niet te bepalen, ook niet als vervallen. */
    if (EENMALIG.some(n => aantal(item, n) > (veld(item, n) ? 1 : 0))) { los.push(item); continue; }
    const eind = tijdUit(item, "cap:expires");
    if (eind !== null && eind <= nu) continue;
    const links = (item.match(/<link\s[^>]*>/g) || []).filter(l => /type="application\/cap\+xml"/.test(l))
      .map(l => (/href="([^"]*)"/.exec(l) || [])[1] || "");
    const berichtId = veld(item, "cap:identifier");
    const goed = links.length === 1 && links[0].startsWith(BASIS + slug + "/")
      && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(links[0].slice((BASIS + slug + "/").length)) && berichtId;
    if (!goed) { los.push(item); continue; }
    const m = perLink.get(links[0]) || { url: links[0], id: berichtId, emma: new Set(), items: [] };
    if (m.id !== berichtId) { los.push(item); continue; }
    for (const g of item.match(/<cap:geocode>[\s\S]*?<\/cap:geocode>/g) || [])
      if (/^EMMA_ID$/i.test(veld(g, "valueName")) && veld(g, "value")) m.emma.add(veld(g, "value"));
    m.items.push(item);
    perLink.set(links[0], m);
  }
  return { volledig, meldingen: [...perLink.values()], los };
}

/* Haalt alle berichten op, hooguit MAX_TEGELIJK tegelijk. haalTekst(url) bewaakt zelf de gezamenlijke tijdslimiet en
   gooit bij iedere fout; is404(fout) herkent een bericht dat inmiddels is vervangen of ingetrokken.
   geladen (Map url → alert) wordt aangevuld. Bij een tweede poging hoort een nieuwe landfeed: een al geladen bericht wordt
   dan opnieuw met de nieuwe itemgegevens vergeleken en telt bij tegenspraak als mislukt. bewaar(url, xml) krijgt
   uitsluitend berichten die volledig zijn goedgekeurd. */
async function laadMeldingen(meldingen, geladen, { haalTekst, regioBekend, is404, bewaar }) {
  const mislukt = [];
  let verdwenen = false;
  const rij = [];
  for (const m of meldingen) {
    if (!geladen.has(m.url)) { rij.push(m); continue; }
    try { controleerAlert(geladen.get(m.url), m, regioBekend); }
    catch (e) { if (!(e instanceof CapFout)) throw e; geladen.delete(m.url); mislukt.push(m); }
  }
  mislukt.push(...rij.splice(MAX_MELDINGEN)); // meer dan het maximum: nooit stil weglaten
  const werker = async () => {
    for (let m; (m = rij.shift());) {
      try {
        const xml = await haalTekst(m.url);
        geladen.set(m.url, controleerAlert(capNaarAlert(xml), m, regioBekend));
        await bewaar(m.url, xml);
      } catch (e) { mislukt.push(m); if (is404(e)) verdwenen = true; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_TEGELIJK, rij.length) }, werker));
  return { mislukt, verdwenen };
}

/* Echte, niet ingetrokken en niet door een ander opgehaald bericht vervangen berichten. */
function geldendeAlerts(alerts) {
  const echt = alerts.filter(a => a.status === "Actual");
  const vervangen = new Set(echt.filter(a => a.msgType !== "Alert")
    .flatMap(a => String(a.references || "").split(/\s+/).map(r => r.split(",")[1]).filter(Boolean)));
  return echt.filter(a => a.msgType !== "Cancel" && !vervangen.has(a.identifier));
}

module.exports = { BASIS, FEED_MAX_LEEFTIJD_MS, MAX_MELDINGEN, MAX_TEGELIJK, CapFout, leesXml, capNaarAlert, controleerAlert, leesLandfeed, laadMeldingen, geldendeAlerts };

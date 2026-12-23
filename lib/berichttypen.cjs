"use strict";

/* Welke berichten zijn een waarschuwing voor bezoekers? Betekenis per bron en voorbeelden: docs/meteoalarm/berichttypen.md.

   Uitgangspunten:
   - een bericht verdwijnt alleen als de bron dat zelf zegt; velden die elkaar tegenspreken, ontbreken of onbekend zijn,
     laten het bericht staan;
   - een Update of Cancel mag een ander bericht alleen verdringen als de verwijzing volledig klopt (zie verdringt);
   - dat geldt ook als de Update zelf groen of al verlopen is: zo trekt het KNMI een lopende waarschuwing in. */

const klein = v => String(v == null ? "" : v).trim().toLowerCase();
/* Alleen deze waarden zeggen dat een bericht niet voor bezoekers is. Een onbekende of ontbrekende status blijft zichtbaar. */
const NIET_VOOR_BEZOEKERS = ["test", "exercise", "system", "draft"];
/* Cancel, Ack en Error zijn door hun type nooit zelf een waarschuwing, wat er verder ook in staat. */
const GEEN_WAARSCHUWING = ["cancel", "ack", "error"];
const MAX_KLOKVERSCHIL_MS = 5 * 60000;

/* Tijdstip met datum, tijd en tijdzone; anders NaN. */
function tijdstip(v) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.exec(String(v == null ? "" : v).trim());
  return m && new Date(Date.UTC(m[1], m[2] - 1, m[3])).getUTCDate() === Number(m[3]) ? Date.parse(m[0]) : NaN;
}
/* Een CAP-verwijzing is precies "afzender,identifier,verzendtijd"; meerdere staan met witruimte achter elkaar. */
const leesVerwijzingen = v => [].concat(v || []).flatMap(t => String(t).split(/\s+/)).filter(Boolean)
  .map(t => t.split(",")).filter(d => d.length === 3).map(([sender, id, sent]) => ({ sender, id, sent }));

/* Mag bericht m, met verwijzing r, bericht o verdringen? Alleen als alles klopt:
   - m is uitdrukkelijk echt (Actual) en een Cancel, of een Update met leesbare inhoud;
   - m, de verwijzing en o hebben dezelfde afzender;
   - identifier en verzendtijd in de verwijzing zijn die van o;
   - m is niet ouder dan o en niet in de toekomst verstuurd. Gelijk mag: België laat in een Update de verzendtijd van het
     oorspronkelijke bericht staan. */
function verdringt(m, r, o, nu) {
  const eigen = tijdstip(m.sent), oud = tijdstip(o.sent);
  return klein(m.status) === "actual" && (m.type === "cancel" || (m.type === "update" && m.bruikbaar))
    && Boolean(m.id) && Boolean(o.id) && m.id !== o.id && r.id === o.id
    && klein(o.sender) !== "" && klein(m.sender) === klein(o.sender) && klein(r.sender) === klein(o.sender)
    && tijdstip(r.sent) === oud && eigen >= oud && eigen <= nu + MAX_KLOKVERSCHIL_MS;
}

/* m: { id, sender, sent, status, type, verwijst: [{ sender, id, sent }], bruikbaar, einde }. Geeft de berichten die blijven. */
function geldendeBerichten(berichten, nu) {
  const verwijzers = berichten.filter(m => m.verwijst.length), opId = new Map(verwijzers.flatMap(m => m.verwijst.map(r => [r.id, []])));
  for (const m of berichten) if (opId.has(m.id)) opId.get(m.id).push(m);
  const verdrongen = new Map(verwijzers.map(m => [m, m.verwijst.flatMap(r => opId.get(r.id).filter(o => verdringt(m, r, o, nu)))]));
  /* Een kring kan alleen bij gelijke verzendtijden. Dan is onduidelijk wat het laatste bericht is: geen van de berichten in
     de kring verdringt er een ander uit die kring. */
  const bereikt = (van, doel, gezien = new Set()) => (verdrongen.get(van) || []).some(o => o === doel || (!gezien.has(o) && bereikt(o, doel, gezien.add(o))));
  const weg = new Set();
  for (const [m, lijst] of verdrongen) for (const o of lijst) if (tijdstip(m.sent) > tijdstip(o.sent) || !bereikt(o, m)) weg.add(o);
  return berichten.filter(m => !weg.has(m) && !m.einde && !GEEN_WAARSCHUWING.includes(m.type) && !NIET_VOOR_BEZOEKERS.includes(klein(m.status)));
}

/* ---------- MeteoAlarm (CAP 1.2) ---------- */

/* AllClear: volgens CAP geen gevaar meer. Diensten gebruiken dat met msgType Update; Duitsland laat de kleur dan geel of
   oranje. Alleen als ieder taalblok uitsluitend AllClear zegt. */
const acties = i => [].concat(i.responseType || []).map(klein).filter(Boolean);
const isOpheffing = (type, infos) => type === "update" && infos.length > 0 && infos.every(i => acties(i).length > 0 && acties(i).every(a => a === "allclear"));
/* alerts: de alert-objecten uit een MeteoAlarm-feed of uit losse berichten. */
function geldendeCap(alerts, nu = Date.now()) {
  const berichten = alerts.map(alert => {
    const infos = [].concat(alert.info || []).filter(Boolean), type = klein(alert.msgType);
    return { alert, id: alert.identifier, sender: alert.sender, sent: alert.sent, status: alert.status, type, verwijst: leesVerwijzingen(alert.references),
      bruikbaar: infos.some(i => i.event || i.headline), einde: isOpheffing(type, infos) };
  });
  return geldendeBerichten(berichten, nu).map(m => m.alert);
}

/* ---------- National Weather Service ---------- */

/* urgency Past: beëindigd voor dit gebied, bijvoorbeeld een Watch die een Warning werd (UPG). De VTEC-code zegt of het
   evenement toch nog loopt: EXP betekent tot het einde nog van kracht. CAN en UPG zijn nooit meer van kracht. */
function isBeeindigd(p, nu) {
  if (klein(p.urgency) !== "past") return false;
  const codes = [].concat(p.parameters && p.parameters.VTEC || []).map(v => (/^\/?[A-Z]\.([A-Z]{3})\./.exec(String(v).trim()) || [])[1]);
  if (!codes.length || codes.every(c => c === "CAN" || c === "UPG")) return true;
  return codes.every(c => ["CAN", "UPG", "EXP"].includes(c)) && Date.parse(p.ends || p.expires) <= nu;
}
/* eigenschappen: de properties van de features voor één punt. Een Update in dat antwoord geldt dus voor dezelfde plaats. */
function geldendeNws(eigenschappen, nu = Date.now()) {
  const berichten = eigenschappen.map(p => ({ p, id: p.id, sender: p.sender, sent: p.sent, status: p.status, type: klein(p.messageType),
    verwijst: [...[].concat(p.references || []).map(r => ({ sender: r && r.sender, id: r && r.identifier, sent: r && r.sent })), ...leesVerwijzingen(p.parameters && p.parameters.expiredReferences)],
    bruikbaar: Boolean(p.event || p.headline), einde: isBeeindigd(p, nu) }));
  return geldendeBerichten(berichten, nu).map(m => m.p);
}

/* De landfeed (Atom) noemt per melding alleen status en berichttype, geen verwijzingen. */
const isMeldingVoorBezoekers = (status, type) => !NIET_VOOR_BEZOEKERS.includes(klein(status)) && !GEEN_WAARSCHUWING.includes(klein(type));

module.exports = { geldendeCap, geldendeNws, isMeldingVoorBezoekers };

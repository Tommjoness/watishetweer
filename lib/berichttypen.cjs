"use strict";

/* Welke berichten zijn een waarschuwing voor bezoekers? Betekenis per bron en voorbeelden: docs/meteoalarm/berichttypen.md.

   Uitgangspunten:
   - een bericht verdwijnt alleen als de bron dat zelf zegt; velden die elkaar tegenspreken, ontbreken of onbekend zijn,
     laten het bericht staan;
   - een Update of Cancel raakt alleen de berichten waarnaar hij verwijst, van dezelfde afzender en niet nieuwer;
   - dat geldt ook als de Update zelf groen of al verlopen is: zo trekt het KNMI een lopende waarschuwing in. */

const klein = v => String(v == null ? "" : v).trim().toLowerCase();
/* Test, Exercise, System en Draft zijn niet voor bezoekers en trekken ook niets in. */
const isEcht = m => !klein(m.status) || klein(m.status) === "actual";
/* Een CAP-verwijzing is "afzender,identifier,verzendtijd"; meerdere staan met witruimte achter elkaar. */
const leesVerwijzingen = v => [].concat(v || []).flatMap(t => String(t).split(/\s+/)).filter(Boolean)
  .map(t => t.split(",")).filter(d => d.length >= 3).map(d => ({ sender: d[0], id: d.slice(1, -1).join(",") }));

/* m: { id, sender, sent, status, type, verwijst: [{ sender, id }], bruikbaar, einde }. Geeft de berichten die blijven. */
function geldendeBerichten(berichten) {
  const door = new Map();
  for (const m of berichten) {
    /* Een onleesbare Update mag een leesbare waarschuwing niet verdringen. */
    if (!isEcht(m) || !(m.type === "cancel" || (m.type === "update" && m.bruikbaar))) continue;
    for (const r of m.verwijst) if (r.id) door.set(r.id, [...(door.get(r.id) || []), { m, sender: klein(r.sender) }]);
  }
  const vervangen = o => (door.get(o.id) || []).some(({ m, sender }) => m !== o && m.id !== o.id
    && (!sender || !klein(o.sender) || sender === klein(o.sender)) && !(Date.parse(m.sent) < Date.parse(o.sent)));
  return berichten.filter(m => isEcht(m) && !["cancel", "ack", "error"].includes(m.type) && !m.einde && !vervangen(m));
}

/* ---------- MeteoAlarm (CAP 1.2) ---------- */

/* AllClear: volgens CAP geen gevaar meer. Diensten gebruiken dat met msgType Update; Duitsland laat de kleur dan geel of
   oranje. Alleen als ieder taalblok uitsluitend AllClear zegt. */
const acties = i => [].concat(i.responseType || []).map(klein).filter(Boolean);
const isOpheffing = (type, infos) => type === "update" && infos.length > 0 && infos.every(i => acties(i).length > 0 && acties(i).every(a => a === "allclear"));
/* alerts: de alert-objecten uit een MeteoAlarm-feed of uit losse berichten. */
function geldendeCap(alerts) {
  const berichten = alerts.map(alert => {
    const infos = [].concat(alert.info || []).filter(Boolean), type = klein(alert.msgType);
    return { alert, id: alert.identifier, sender: alert.sender, sent: alert.sent, status: alert.status, type, verwijst: leesVerwijzingen(alert.references),
      bruikbaar: infos.some(i => i.event || i.headline), einde: isOpheffing(type, infos) };
  });
  return geldendeBerichten(berichten).map(m => m.alert);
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
    verwijst: [...[].concat(p.references || []).map(r => ({ sender: r && r.sender, id: r && r.identifier })), ...leesVerwijzingen(p.parameters && p.parameters.expiredReferences)],
    bruikbaar: Boolean(p.event || p.headline), einde: isBeeindigd(p, nu) }));
  return geldendeBerichten(berichten).map(m => m.p);
}

/* De landfeed (Atom) noemt per melding alleen status en berichttype, geen verwijzingen. */
const isMeldingVoorBezoekers = (status, type) => isEcht({ status }) && !["cancel", "ack", "error"].includes(klein(type));

module.exports = { geldendeCap, geldendeNws, isMeldingVoorBezoekers };

"use strict";

/* Belgische provincies: vorm en Nederlandse naam per NUTS2-code en per MeteoAlarm-regiocode (EMMA_ID).
   Het KMI geeft in MeteoAlarm bijna elke provincie een NUTS2-code. De MeteoAlarm-vormen van België tellen
   15 tot 30 punten per provincie: Mechelen en Aarlen vielen daarmee buiten hun eigen provincie. Daarom
   komen de grenzen uit Natural Earth (publiek domein).

   provincieBevat(code, lat, lon):
     true  - de plaats ligt in de provincie;
     false - de plaats ligt aantoonbaar in een andere provincie;
     null  - onbekende code, vlak bij de grens van deze provincie, of in geen enkele vorm (zoals de enclave
             Baarle-Hertog). Dan bewijst de code niets en mag een waarschuwing niet wegvallen. */
const data = require("./belgie-provincies-data.cjs");

/* De vormen wijken tot ruim 3 km af van de gemeentegrenzen (gemeten met een raster over heel België). */
const GRENSMARGE_KM = 3.5;
const NUTS2_NAAM = { BE10: "Brussel", BE21: "Antwerpen", BE22: "Limburg", BE23: "Oost-Vlaanderen", BE24: "Vlaams-Brabant", BE25: "West-Vlaanderen",
  BE31: "Waals-Brabant", BE32: "Henegouwen", BE33: "Luik", BE34: "Luxemburg", BE35: "Namen" };
/* De MeteoAlarm-regio Brabant omvat Vlaams-Brabant, Waals-Brabant en Brussel. */
const EMMA = { BE001: ["BE34"], BE002: ["BE21"], BE003: ["BE23"], BE004: ["BE10", "BE24", "BE31"], BE005: ["BE32"],
  BE006: ["BE35"], BE007: ["BE22"], BE008: ["BE33"], BE009: ["BE25"] };

let vormen = null;
const provincies = code => EMMA[code] || (NUTS2_NAAM[code] ? [code] : null);

function inRing(lon, lat, ring) {
  let binnen = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) binnen = !binnen;
  }
  return binnen;
}
const inVorm = (delen, lat, lon) => delen.some(d => inRing(lon, lat, d[0]) && !d.slice(1).some(gat => inRing(lon, lat, gat)));

function afstandKm(delen, lat, lon) {
  const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 111.2;
  let min = Infinity;
  for (const deel of delen) for (const ring of deel) for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * ky;
    const dx = (ring[i][0] - lon) * kx - ax, dy = (ring[i][1] - lat) * ky - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

function provincieBevat(code, lat, lon) {
  const eigen = provincies(code);
  if (!eigen) return null;
  vormen = vormen || JSON.parse(data.vormen);
  if (eigen.some(c => inVorm(vormen[c], lat, lon))) return true;
  if (!Object.values(vormen).some(v => inVorm(v, lat, lon))) return null;
  return eigen.some(c => afstandKm(vormen[c], lat, lon) <= GRENSMARGE_KM) ? null : false;
}

const isProvincie = code => Boolean(provincies(code));
const provincieNaam = code => code === "BE004" ? "Brabant" : (provincies(code) ? NUTS2_NAAM[provincies(code)[0]] : null);

module.exports = { provincieBevat, provincieNaam, isProvincie };

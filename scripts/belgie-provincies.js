"use strict";
/*
 * Bouwt lib/belgie-provincies-data.cjs: de grenzen van de tien Belgische provincies en Brussel uit
 * Natural Earth (publiek domein). Alleen nodig om dat bestand opnieuw te maken; de build gebruikt het niet.
 *   node scripts/belgie-provincies.js <ne_10m_admin_1_states_provinces.geojson>
 */
const fs = require("fs");
const path = require("path");
const NUTS2 = { "BE-BRU": "BE10", "BE-VAN": "BE21", "BE-VLI": "BE22", "BE-VOV": "BE23", "BE-VBR": "BE24", "BE-VWV": "BE25",
  "BE-WBR": "BE31", "BE-WHT": "BE32", "BE-WLG": "BE33", "BE-WLX": "BE34", "BE-WNA": "BE35" };
const vormen = {};
for (const f of JSON.parse(fs.readFileSync(process.argv[2], "utf8")).features) {
  const code = f.properties.iso_a2 === "BE" && NUTS2[f.properties.iso_3166_2];
  if (!code) continue;
  const delen = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  vormen[code] = delen.map(d => d.map(ring => ring.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))])));
}
if (Object.keys(vormen).length !== 11) throw new Error("verwacht 11 gebieden, gevonden: " + Object.keys(vormen).join(", "));
const uit = { bron: "Natural Earth 1:10m, admin 1 (states, provinces)", licentie: "publiek domein", vormen: JSON.stringify(Object.fromEntries(Object.entries(vormen).sort())) };
fs.writeFileSync(path.join(__dirname, "..", "lib", "belgie-provincies-data.cjs"),
  "\"use strict\";\n/* Gegenereerd met scripts/belgie-provincies.js; niet met de hand wijzigen. */\nmodule.exports = " + JSON.stringify(uit) + ";\n");

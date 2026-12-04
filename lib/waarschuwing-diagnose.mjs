/* Dezelfde grens voor de publieke header en het API-log. Geen broninhoud
   overnemen; alleen volledige, onderling consistente diagnostiek toelaten. */
export const ONBEKENDE_DIAGNOSE = "onbekend; klasse=onbekend";
const PADEN = new Set(["compat", "feedcache_vers", "feedcache_stale", "atom", "geen",
  "nws", "geen_bron", "land_onbekend", "geen_geldige_locatie", "intern",
  "methode_niet_toegestaan", "onbekend"]);
const BRONNEN = ["compat", "atom", "feedcache", "nws", "nominatim"];
const fout = v => typeof v === "string" && /^(verwerkingsfout|upstream_(timeout|netwerk|ongeldig|te_laat|http_[1345][0-9]{2}))$/.test(v);
const bronFout = v => fout(v) && v !== "upstream_te_laat";
const WAARDEN = {
  klasse: v => ["ok", "client", "onbekend"].includes(v) || fout(v),
  compat: v => v === "ok" || fout(v),
  atom: v => ["ok", "cache", "lopend"].includes(v) || bronFout(v),
  feedcache: v => ["vers", "stale", "te_oud", "mis", "verwerkingsfout"].includes(v),
  nws: v => v === "ok" || bronFout(v),
  nominatim: v => ["ok", "geen_landcode"].includes(v) || bronFout(v),
  land: v => ["query", "nominatim", "nominatim_geen_land", "nominatim_fout"].includes(v)
};

function consistent(pad, d) {
  const bronnen = BRONNEN.filter(b => d[b] !== undefined);
  const alleen = toegelaten => bronnen.every(b => toegelaten.includes(b));
  if (pad === "onbekend") return d.klasse === "onbekend" && Object.keys(d).length === 1;
  if (pad === "geen_geldige_locatie" || pad === "methode_niet_toegestaan") {
    return d.klasse === "client" && Object.keys(d).length === 1;
  }
  // Een API-exceptie kan vóór de eerste snapshot of na ieder geldig pad optreden.
  if (pad === "intern") {
    if (d.klasse !== "verwerkingsfout") return false;
    if (Object.keys(d).length === 1) return true;
    // De API bewaart de bronvelden van de eerdere snapshot. Die moeten nog
    // bij een bestaand pad passen; alleen pad en klasse worden overschreven.
    const klassen = ["ok", ...bronnen.map(b => d[b])];
    return [...PADEN].some(p => p !== "intern" && klassen.some(klasse =>
      consistent(p, { ...d, klasse })));
  }
  if (!d.land) return false;
  if (d.land === "query" && d.nominatim !== undefined) return false;
  if (d.land === "nominatim" && d.nominatim !== "ok") return false;
  if (d.land === "nominatim_geen_land" && d.nominatim !== "geen_landcode") return false;
  if (d.land === "nominatim_fout" && !bronFout(d.nominatim)) return false;
  if (pad !== "land_onbekend" && !["query", "nominatim"].includes(d.land)) return false;
  const intern = bronnen.some(b => d[b] === "verwerkingsfout");
  let klasse = "ok";
  switch (pad) {
    case "compat":
      if (d.compat !== "ok" || !alleen(["compat", "atom", "feedcache", "nominatim"])) return false;
      if (["vers", "stale"].includes(d.feedcache)) return false;
      break;
    case "feedcache_vers":
    case "feedcache_stale":
      if (d.feedcache !== (pad === "feedcache_vers" ? "vers" : "stale")
          || !alleen(["feedcache", "nominatim"])) return false;
      break;
    case "atom":
      if (!fout(d.compat) || !["ok", "cache"].includes(d.atom)
          || !alleen(["compat", "atom", "feedcache", "nominatim"])) return false;
      if (["vers", "stale"].includes(d.feedcache)) return false;
      klasse = d.compat;
      break;
    case "nws":
      if (d.nws !== "ok" || !alleen(["nws", "nominatim"])) return false;
      break;
    case "geen":
      if (d.nws !== undefined) {
        if (!bronFout(d.nws) || !alleen(["nws", "nominatim"])) return false;
        klasse = d.nws;
      } else {
        if (!fout(d.compat) || !bronFout(d.atom)
            || !alleen(["compat", "atom", "feedcache", "nominatim"])) return false;
        if (["vers", "stale"].includes(d.feedcache)) return false;
        klasse = d.compat;
      }
      break;
    case "geen_bron":
      if (!alleen(["nominatim"])) return false;
      break;
    case "land_onbekend":
      if (!alleen(["nominatim"]) || !["nominatim_geen_land", "nominatim_fout"].includes(d.land)) return false;
      klasse = d.nominatim === "geen_landcode" ? "ok" : d.nominatim;
      break;
    default: return false;
  }
  return d.klasse === (intern ? "verwerkingsfout" : klasse);
}

export function valideerWaarschuwingDiagnose(waarde) {
  const terugval = log => ({ header: ONBEKENDE_DIAGNOSE, log });
  if (waarde == null || (typeof waarde === "string" && waarde.trim() === "")) return terugval("onbekend");
  if (typeof waarde !== "string" || !/^[a-z0-9_=; ]{1,200}$/.test(waarde)) return terugval("ongeldig");
  const [pad, ...velden] = waarde.split(";").map(v => v.trim());
  if (!PADEN.has(pad)) return terugval("ongeldig");
  const d = Object.create(null);
  for (const veld of velden) {
    const m = /^([a-z]+)=([a-z0-9_]+)$/.exec(veld);
    if (!m || !Object.hasOwn(WAARDEN, m[1]) || Object.hasOwn(d, m[1])
        || !WAARDEN[m[1]](m[2])) return terugval("ongeldig");
    d[m[1]] = m[2];
  }
  if (!Object.hasOwn(d, "klasse") || !consistent(pad, d)) return terugval("ongeldig");
  return { header: waarde, log: waarde };
}

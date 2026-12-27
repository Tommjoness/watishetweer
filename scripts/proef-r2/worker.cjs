"use strict";
const L = require("../../lib/landfeed-meldingen.cjs");
const { regioBevat } = require("../../lib/meteoalarm-gebieden.cjs");
const { uitCap } = require("../../lib/waarschuwingen.cjs")._intern;
// Alleen de bestaande Nederlandse landfeed. De aanroeper levert de transportfunctie.
const index = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-netherlands";
function worker(get, now = Date.now, budget = 25000, seed = null) {
  let state = seed?.state ?? null,
    flight,
    failed = seed?.failed ?? false;
  async function build() {
    const signal = AbortSignal.timeout(budget);
    const raw = await get(index, signal);
    const f = L.leesLandfeed(raw, "netherlands", "NL", now());
    const stamp = Date.parse(raw.match(/<updated>([^<]+)<\/updated>/)?.[1]);
    if (
      !f.volledig ||
      f.los.length ||
      !Number.isFinite(stamp) ||
      stamp > now() ||
      (state && (stamp < state.stamp || (stamp === state.stamp && raw !== state.raw)))
    )
      throw Error("invalid index");
    // Een te grote index kan nooit volledig worden gepubliceerd.
    if (f.meldingen.length > L.MAX_MELDINGEN) throw Error("too many alerts");
    const loaded = new Map();
    const result = await L.laadMeldingen(f.meldingen, loaded, {
      // De URL alleen bewijst niet dat gebied en ernst ongewijzigd zijn.
      haalTekst: (url) => get(url, signal),
      regioBekend: (c) => regioBevat(c, 52, 5) !== null,
      is404: (e) => e.status === 404 || e.status === 410,
      bewaar: async () => {},
    });
    if (
      signal.aborted ||
      result.mislukt.length ||
      loaded.size !== f.meldingen.length ||
      now() - stamp > L.FEED_MAX_LEEFTIJD_MS
    )
      throw Error("incomplete");
    const alerts = L.geldendeAlerts(f.meldingen.map((m) => loaded.get(m.url)));
    state = { raw, stamp, at: now(), warnings: alerts.map((alert) => ({ alert })) };
    failed = false;
    return {
      ok: true,
      count: alerts.length,
      bytes: new TextEncoder().encode(JSON.stringify(state.warnings)).length,
    };
  }
  function refresh() {
    return (flight ??= build()
      .catch((e) => {
        failed = true;
        return { ok: false, reason: e.message };
      })
      .finally(() => {
        flight = null;
      }));
  }
  function read(lat, lon, lang = "nl") {
    const t = now();
    if (!state || t < state.at || t - state.at >= 300000 || t - state.stamp > L.FEED_MAX_LEEFTIJD_MS)
      return { status: "onbekend", list: [] };
    const all = uitCap(state, lat, lon, t, lang),
      list = all.filter((a) => a.plaatsSpecifiek).sort(volgorde);
    return {
      status: failed || all.length !== list.length ? "onvolledig" : list.length ? "melding" : "geen",
      list,
    };
  }
  return { snapshot: () => ({ state, failed }), refresh, read };
}
module.exports = worker;

// Eén volgorde voor beide bronnen, onafhankelijk van de aanlevervolgorde.
function volgorde(a, b) {
  const rang = { rood: 3, oranje: 2, geel: 1 };
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  return (
    (rang[b.kleur] || 0) - (rang[a.kleur] || 0) ||
    cmp(Date.parse(a.van) || 0, Date.parse(b.van) || 0) ||
    cmp(a.gebied || "", b.gebied || "") ||
    cmp(JSON.stringify(a), JSON.stringify(b))
  );
}
module.exports.volgorde = volgorde;

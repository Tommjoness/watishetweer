"use strict";
/* AP-1 (fase 2a MeteoAlarm): deterministisch tijdsbudget van de waarschuwingsroute.

   Nep-fetch zonder netwerk die AbortSignal respecteert, zowel tijdens de headers als
   tijdens het lezen van de body, zoals echte fetch. Elk scenario gebruikt een eigen
   land en dus een eigen feed-URL, zodat alle scenario's parallel lopen in één
   module-instantie (looptijd ≈ het traagste scenario).

   Dit test het THEORETISCHE FEEDBUDGET (1,5 s hedge + 4,5 s Atom = 6,0 s) op elk
   pad. Het is geen end-to-endgarantie: route- en feedcache, verwerking, vertaling
   en netwerk-RTT komen er in productie nog bij. Daarvoor blijft 1 s marge tot de
   client-time-out van 7 s.

   Acceptatiegrens AC-1.1 (fase 2a): serverantwoord ≤ 6 100 ms op elk pad. De
   tolerantie van 100 ms boven het theoretische budget is die grens zelf; bij
   timerjitter wordt de oorzaak onderzocht, de grens wordt niet verruimd.
   Dekking AC-1.1: scenario's A–G uit de fase 2a-analyse (A ≈ BE/AT, B = DK,
   C = FI, D = FR, E = GR, F = HU, G = RO) en compat faalt op t ∈ {0,1; 1,4; 1,6;
   3,9} s × {HTTP 500, ongeldige body na snelle headers} × {Atom traag 4,4 s,
   Atom faalt} (16 gegenereerde scenario's).

   Afgedwongen:
   - de server antwoordt op elk upstreampad binnen het feedbudget, ook als headers
     snel komen maar de body hangt of ongeldig blijkt (vroeger tot 8,5 s);
   - Atom start uiterlijk op 1,5 s als de primaire feed dan nog niet volledig
     verwerkt is, en direct als die eerder faalt;
   - geen Atom-aanvraag als de primaire feed binnen 1,5 s compleet is;
   - een geldige primaire feed blijft leidend, ook als Atom eerder klaar is;
   - hooguit één Atom-download per aanvraag, één primaire download per aanvraag. */
const assert = require("assert");
const PAD = require.resolve("../lib/waarschuwingen.cjs");

const FEED_BUDGET_MS = 1500 + 4500;
const TOLERANTIE_MS = 100;     // AC-1.1: ≤ 6 100 ms; niet verruimen bij jitter
const HEDGE_MS = 1500;
const HEDGE_TOLERANTIE_MS = 250;
const NOOIT = 60000;

const verlopen = new Date(Date.now() + 6 * 3600e3).toISOString();
const atomZonder = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>';
const atomMet = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">'
  + '<entry><title>Yellow Wind Warning</title><summary>Landelijke melding</summary><cap:areaDesc>Ergens</cap:areaDesc>'
  + '<cap:expires>' + verlopen + '</cap:expires></entry></feed>';
const compatMet = JSON.stringify({ warnings: [{ event: "Storm", severity: "Moderate",
  expires: verlopen, area: [{ polygon: "52.0,5.0 52.0,6.0 53.0,6.0 53.0,5.0" }] }] });
const compatLeeg = JSON.stringify({ warnings: [] });

function wacht(ms, signal) {
  return new Promise((ok, nee) => {
    if (signal && signal.aborted) return nee(signal.reason || new Error("aborted"));
    const t = setTimeout(ok, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); nee(signal.reason || new Error("aborted")); }, { once: true });
  });
}
const kop = len => ({ get: n => /content-length/i.test(String(n)) && len != null ? String(len) : null });

/* Scenario: gedrag van de primaire (compat) feed en van Atom, in ms vanaf de aanvraag. */
const SCENARIOS = [
  { land: "BE", naam: "compat snel compleet", compat: { header: 50, body: 50, tekst: compatLeeg }, atom: { na: 300, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: true, dekking: true, atom: 0, maxMs: 600 } },
  { land: "AT", naam: "compat compleet op 1,2 s (vóór de hedge)", compat: { header: 100, body: 1100, tekst: compatLeeg }, atom: { na: 300, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: true, dekking: true, atom: 0, maxMs: 1600 } },
  { land: "DK", naam: "geen headers; Atom 4,4 s", compat: { header: NOOIT }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "FI", naam: "headers 0,3 s, body hangt; Atom 4,4 s (vroeger 8,4 s)", compat: { header: 300, body: NOOIT, len: 118000 }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "FR", naam: "headers 0,3 s, body hangt; Atom faalt op 4,4 s", compat: { header: 300, body: NOOIT, len: 118000 }, atom: { na: 4400, status: 503 },
    verwacht: { dekking: false, reden: "bron onbereikbaar", atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "DE", naam: "headers 0,3 s, body hangt; Atom hangt (eigen time-out 4,5 s)", compat: { header: 300, body: NOOIT, len: 118000 }, atom: { na: NOOIT },
    verwacht: { dekking: false, reden: "bron onbereikbaar", atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "GR", naam: "headers 1,4 s, ongeldige body op 3,8 s; Atom 4,4 s", compat: { header: 1400, body: 2400, tekst: "<html>" }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "HU", naam: "HTTP 500 op 1,0 s; Atom start direct", compat: { header: 1000, status: 500 }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: 1000 } },
  { land: "IE", naam: "HTTP 503 op 0,1 s; Atom start direct", compat: { header: 100, status: 503 }, atom: { na: 500, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: 100, maxMs: 1200 } },
  { land: "NL", naam: "prioriteit: Atom (met meldingen) klaar op 1,8 s, geldige compat op 3,0 s", compat: { header: 300, body: 2700, tekst: compatMet }, atom: { na: 300, tekst: atomMet },
    verwacht: { plaatsSpecifiek: true, dekking: true, lijst: 1, atom: 1, atomStartUiterlijk: HEDGE_MS } },
  { land: "LU", naam: "prioriteit: geldige compat op 3,9 s terwijl Atom nog hangt", compat: { header: 300, body: 3600, tekst: compatLeeg }, atom: { na: NOOIT },
    verwacht: { plaatsSpecifiek: true, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS, maxMs: 4400 } },
  { land: "PL", naam: "grote feed (> 2 MB): Atom direct, en niet nogmaals op 1,5 s", compat: { header: 200, body: NOOIT, len: 3481266 }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: 200 } },
  { land: "PT", naam: "zonder waitUntil (Node): body hangt, compat-time-out 4 s; Atom 4,4 s", zonderWaitUntil: true, compat: { header: 300, body: NOOIT, len: 118000 }, atom: { na: 4400, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS } },
  /* AC-1.1 scenario G (fase 2a-analyse): Atom is snel klaar, de primaire feed blijft tot de 4 s-race leidend. */
  { land: "RO", naam: "G: headers 0,3 s, body hangt; Atom 1,0 s", compat: { header: 300, body: NOOIT, len: 118000 }, atom: { na: 1000, tekst: atomZonder },
    verwacht: { plaatsSpecifiek: false, dekking: true, atom: 1, atomStartUiterlijk: HEDGE_MS } }
];

/* AC-1.1: compat faalt op t ∈ {0,1; 1,4; 1,6; 3,9} s, als HTTP 500 (geen headers vóór t) en als ongeldige body
   na snelle headers (de defectklasse van AP-1), elk met Atom traag (4,4 s) en met Atom faalt. Atom start direct bij
   een fout vóór de hedge en anders op 1,5 s; een fout ná de hedge mag geen tweede Atom-download starten. */
const FAAL_LANDEN = ["ES", "IT", "SE", "NO", "CZ", "SK", "SI", "HR", "BG", "CY", "EE", "LV", "LT", "MT", "RS", "ME"];
for (const t of [100, 1400, 1600, 3900]) {
  for (const fout of ["http", "body"]) {
    for (const atomFaalt of [false, true]) {
      SCENARIOS.push({
        land: FAAL_LANDEN.shift(),
        naam: "AC-1.1: compat faalt op " + t + " ms (" + (fout === "http" ? "HTTP 500" : "headers 50 ms, ongeldige body") + "); "
          + (atomFaalt ? "Atom faalt" : "Atom traag 4,4 s"),
        compat: fout === "http" ? { header: t, status: 500 } : { header: 50, body: t - 50, tekst: "<html>", len: 118000 },
        atom: atomFaalt ? { na: 4400, status: 503 } : { na: 4400, tekst: atomZonder },
        verwacht: Object.assign(atomFaalt ? { dekking: false, reden: "bron onbereikbaar" } : { plaatsSpecifiek: false, dekking: true },
          { atom: 1, atomStartUiterlijk: Math.min(t, HEDGE_MS) })
      });
    }
  }
}
assert.equal(FAAL_LANDEN.length, 0, "elk AC-1.1-faalscenario heeft een eigen land");

function nepRes() {
  return { statusCode: 200, headers: {}, body: null, setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}

(async () => {
  const oud = global.fetch;
  delete require.cache[PAD];
  const telling = new Map();
  const perSlug = new Map();
  const handler = require(PAD);
  global.fetch = async (url, opt) => {
    const u = String(url), signal = opt && opt.signal;
    const m = /feeds-([a-z-]+)$|meteoalarm-legacy-atom-([a-z-]+)$/.exec(u);
    assert.ok(m, "onverwachte URL in de budgettest (geen netwerk toegestaan): " + u);
    const slug = m[1] || m[2], isAtom = Boolean(m[2]);
    const s = perSlug.get(slug);
    assert.ok(s, "geen scenario voor " + slug);
    const t = telling.get(slug);
    if (isAtom) {
      t.atom++; t.atomStart.push(Date.now() - s.t0);
      await wacht(s.atom.na, signal);
      if (s.atom.status) return { ok: false, status: s.atom.status, headers: kop(null), text: async () => "" };
      return { ok: true, status: 200, headers: kop(100), text: async () => s.atom.tekst };
    }
    t.compat++;
    await wacht(s.compat.header, signal);
    if (s.compat.status) return { ok: false, status: s.compat.status, headers: kop(null), text: async () => "" };
    return { ok: true, status: 200, headers: kop(s.compat.len != null ? s.compat.len : 1000),
      text: async () => { await wacht(s.compat.body, signal); return s.compat.tekst; } };
  };
  const SLUG = { BE: "belgium", AT: "austria", DK: "denmark", FI: "finland", FR: "france", DE: "germany", GR: "greece",
    HU: "hungary", IE: "ireland", NL: "netherlands", LU: "luxembourg", PL: "poland", PT: "portugal",
    RO: "romania", ES: "spain", IT: "italy", SE: "sweden", NO: "norway", CZ: "czechia", SK: "slovakia", SI: "slovenia",
    HR: "croatia", BG: "bulgaria", CY: "cyprus", EE: "estonia", LV: "latvia", LT: "lithuania", MT: "malta",
    RS: "serbia", ME: "montenegro" };
  try {
    const uitkomsten = await Promise.all(SCENARIOS.map(async s => {
      const slug = SLUG[s.land];
      assert.ok(slug && !perSlug.has(slug), "uniek land per scenario: " + s.land);
      telling.set(slug, { atom: 0, compat: 0, atomStart: [] });
      s.t0 = Date.now();
      perSlug.set(slug, s);
      const r = nepRes();
      const req = { query: { lat: "52.35", lon: "5.26", land: s.land } };
      if (!s.zonderWaitUntil) req.waitUntil = p => { Promise.resolve(p).catch(() => {}); };
      await handler(req, r);
      return { s, slug, r, duur: Date.now() - s.t0 };
    }));
    const regels = [];
    for (const { s, slug, r, duur } of uitkomsten) {
      const v = s.verwacht, t = telling.get(slug), b = r.body;
      const label = s.land + " — " + s.naam;
      const max = v.maxMs != null ? v.maxMs : FEED_BUDGET_MS + TOLERANTIE_MS;
      assert.ok(duur <= max, label + ": serverantwoord " + duur + " ms > " + max + " ms");
      assert.equal(t.compat, 1, label + ": precies één primaire download per aanvraag");
      assert.equal(t.atom, v.atom, label + ": aantal Atom-downloads " + t.atom + " ≠ " + v.atom);
      assert.ok(t.atom <= 1, label + ": nooit dubbele Atom-download binnen één aanvraag");
      if (v.atomStartUiterlijk != null) {
        const grens = v.atomStartUiterlijk + HEDGE_TOLERANTIE_MS;
        assert.ok(t.atomStart[0] <= grens, label + ": Atom startte pas op " + t.atomStart[0] + " ms (grens " + grens + " ms)");
      }
      assert.equal(b.dekking, v.dekking, label + ": dekking");
      if ("plaatsSpecifiek" in v) assert.equal(b.plaatsSpecifiek, v.plaatsSpecifiek, label + ": plaatsSpecifiek (primaire feed leidend)");
      if (v.reden) assert.equal(b.reden, v.reden, label + ": reden");
      if (v.lijst != null) {
        assert.equal(b.lijst.length, v.lijst, label + ": lijst uit de primaire feed");
        assert.ok(b.lijst.every(w => w.plaatsSpecifiek === true), label + ": alleen plaatsgebonden kaarten uit de primaire feed");
      }
      if (b.plaatsSpecifiek === true) assert.equal(b.bron, "MeteoAlarm " + slug, label + ": bron");
      regels.push(s.land + " " + duur + " ms" + (t.atom ? " (Atom op " + t.atomStart[0] + " ms)" : ""));
    }
    console.log("MeteoAlarm feedbudget: alle " + SCENARIOS.length + " upstreampaden ≤ " + (FEED_BUDGET_MS + TOLERANTIE_MS)
      + " ms (AC-1.1), primaire feed leidend, hooguit één Atom-download. " + regels.join("; "));
  } finally {
    global.fetch = oud;
    delete require.cache[PAD];
  }
  /* Openstaande nep-timers (hangende bodies) mogen het proces niet openhouden. */
  process.exit(process.exitCode || 0);
})().catch(err => { console.error(err && err.stack || err); process.exit(1); });

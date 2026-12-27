const assert = require("node:assert/strict"),
  worker = require("./worker.cjs");
const start = Date.parse("2026-12-22T06:13Z"),
  iso = (m) => new Date(start + m * 60000).toISOString();
const BASIS = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands";
const ATOM = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-netherlands";
const ALMERE = { lat: 52.35, lon: 5.26 },
  GRONINGEN = { lat: 53.22, lon: 6.57 },
  ZEE = { lat: 51.6, lon: 3.2 };

/* ---------- synthetische meldingen in exact de vorm van de echte ---------- */
const vlak = (z, w, n, o) => `${z},${w} ${z},${o} ${n},${o} ${n},${w} ${z},${w}`;
const BIJ = {
  almere: vlak(52.2, 5.0, 52.5, 5.5),
  groningen: vlak(53.0, 6.2, 53.4, 7.0),
  zee: vlak(51.4, 2.9, 51.8, 3.4),
};
const uuid = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const KLEUR = {
  2: ["Yellow", "yellow", "Moderate"],
  3: ["Orange", "orange", "Severe"],
  4: ["Red", "red", "Extreme"],
};
const SOORT = { 1: "Wind", 2: "Snow-ice", 4: "Fog" };
function melding(
  n,
  {
    niveau = 2,
    soort = 1,
    gebieden = [BIJ.almere],
    emma = "NL801",
    van = -60,
    tot = 600,
    type = "Alert",
    status = "Actual",
    vervangt = [],
    id = `2.49.0.0.528.0.NL.20261222.${uuid(n)}_1`,
  } = {},
) {
  const [K, k, ernst] = KLEUR[niveau],
    link = `${BASIS}/${uuid(n)}`;
  const area = (naam, g) =>
    `<area><areaDesc>${naam}</areaDesc>${g ? `<polygon>${g}</polygon>` : ""}${emma && !g ? `<geocode><valueName>EMMA_ID</valueName><value>${emma}</value></geocode>` : ""}</area>`;
  const info = (taal, tekst) =>
    `<info><language>${taal}</language><category>Met</category><event>${SOORT[soort]}</event><urgency>Expected</urgency><severity>${ernst}</severity><certainty>Observed</certainty><onset>${iso(van)}</onset><expires>${iso(tot)}</expires><headline>${tekst} ${n}</headline><description>${tekst} &amp; meer ${n}.</description><instruction></instruction>` +
    `<parameter><valueName>awareness_level</valueName><value>${niveau}; ${k}; ${ernst}</value></parameter><parameter><valueName>awareness_type</valueName><value>${soort}; ${SOORT[soort]}</value></parameter>${gebieden.map((g, i) => area("Gebied " + n + "." + i, g)).join("")}</info>`;
  const xml =
    `<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${id}</identifier><sender>noreply@knmi.nl</sender><sent>${iso(-60)}</sent><status>${status}</status><msgType>${type}</msgType><scope>Public</scope>` +
    `${vervangt.length ? `<references>${vervangt.map((v) => `noreply@knmi.nl,${v},${iso(-60)}`).join(" ")}</references>` : ""}${info("en-GB", "English text") + info("nl-NL", "Nederlandse tekst")}</alert>`;
  const items = gebieden
    .map(
      (g, i) =>
        `<entry><id>${link}?index_area=${i}</id><updated>${iso(-60)}</updated><cap:areaDesc>Gebied ${n}.${i}</cap:areaDesc><cap:expires>${iso(tot)}</cap:expires><cap:message_type>${type}</cap:message_type><cap:status>${status}</cap:status><cap:identifier>${id}</cap:identifier><link type="application/cap+xml" href="${link}"/><title>${K} ${SOORT[soort]} Warning issued for The Netherlands - Gebied ${n}.${i}</title></entry>`,
    )
    .join("");
  return { n, id, link, xml, items };
}
const landfeed = (
  meldingen,
  { updated = iso(-3), id = "tag:meteoalarm.org,2021-02-19:NL", einde = "</feed>" } = {},
) =>
  `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">${id ? `<id>${id}</id>` : ""}<title>MeteoAlarm</title><author><name>meteoalarm.org</name></author>${updated ? `<updated>${updated}</updated>` : ""}${meldingen.map((m) => m.items).join("")}${einde}`;
// Synthetische CAP-berichten volgens scripts/landfeed-meldingen.test.mjs.
const a = melding(1),
  b = melding(2, { type: "Update", niveau: 3, vervangt: [a.id] }),
  c = melding(3, { type: "Cancel", vervangt: [a.id, b.id] });
const key = "nl/current";
class LocalR2 {
  #row;
  #rev = 0;
  reads = 0;
  writes = 0;
  conflicts = 0;
  async get(k) {
    if (k !== key) throw Error("key");
    this.reads++;
    const row = this.#row;
    return row ? { etag: row.etag, json: async () => JSON.parse(row.body) } : null;
  }
  async put(k, body, { onlyIf }) {
    if (k !== key) throw Error("key");
    const match = this.#row ? onlyIf.etagMatches === this.#row.etag : onlyIf.etagDoesNotMatch === "*";
    if (!match) {
      this.conflicts++;
      return null;
    }
    const etag = String(++this.#rev);
    this.#row = { etag, body };
    this.writes++;
    return { etag };
  }
}
const { writer, edge, shadow } = require("./r2.cjs");
const now = () => t,
  point = [52.35, 5.26];
let t = start;
const source =
  (rows, stamp, missing = false) =>
  async (url) => {
    if (url === ATOM) return landfeed(rows, { updated: iso(stamp) });
    if (missing) throw Error("missing");
    return rows.find((x) => x.link === url).xml;
  };
async function race(existing, newLast) {
  t = start;
  const db = new LocalR2();
  if (existing) assert((await writer(db, source([a], -4), now)()).ok);
  let unblock;
  const wait = new Promise((r) => (unblock = r));
  const one = source([a], -3),
    two = source([a, b], -2);
  const slow = writer(
    db,
    async (u) => {
      await wait;
      return (newLast ? two : one)(u);
    },
    now,
  )();
  await new Promise((r) => setImmediate(r));
  t += 5;
  assert((await writer(db, newLast ? one : two, now)()).ok);
  unblock();
  const result = await slow;
  assert.equal(result.ok, newLast);
  assert.equal(db.conflicts, 1);
  assert.equal((await edge(db, now)(...point)).list[0].kleur, "oranje");
}
(async () => {
  // Tel unieke links. Een dubbele vermelding mag de grens niet activeren.
  {
    const db = new LocalR2();
    const rows = Array.from({ length: 30 }, (_, i) => melding(i + 1));
    for (const [minute, count, status, requests] of [
      [0, 20, "melding", 21],
      [1, 21, "onvolledig", 1],
      [5, 30, "onbekend", 1],
      [6, 20, "melding", 21],
    ]) {
      t = start + minute * 60000;
      let calls = 0;
      const feed = source([...rows.slice(0, count), rows[0]], minute - 1);
      const result = await writer(db, async url => {
        calls++;
        return feed(url);
      }, now)();
      assert.equal(calls, requests);
      assert.equal(result.ok, count <= 20);
      assert.equal((await edge(db, now)(...point)).status, status);
    }
    t = start;
    console.log("20/21/30 unique links: request limit, expiry and recovery passed");
  }
  // Dezelfde URL en bericht-ID, maar het waarschuwingsgebied verandert.
  {
    const db = new LocalR2(), read = edge(db, now);
    const elders = melding(1, { gebieden: [BIJ.groningen] });
    const rood = melding(1, { niveau: 4 });
    for (const [minuut, bericht, status, kleur] of [
      [0, elders, "geen"],
      [1, a, "melding", "geel"],
      [2, rood, "melding", "rood"],
      [3, elders, "geen"],
    ]) {
      t = start + minuut * 60000;
      assert.equal(bericht.link, a.link);
      assert((await writer(db, source([bericht], minuut - 1), now)()).ok);
      const antwoord = await read(...point);
      assert.equal(antwoord.status, status);
      assert.equal(antwoord.list[0]?.kleur, kleur);
    }
    t += 60000;
    assert.equal((await writer(db, source([elders], 3, true), now)()).ok, false);
    assert.equal((await read(...point)).status, "onvolledig");
    console.log("same URL: changed area, severity, removal and failed refresh passed");
  }
  for (const seed of [false, true]) for (const last of [false, true]) await race(seed, last);
  console.log("4 races passed");
  t = start;
  const db = new LocalR2(),
    read = edge(db, now);
  assert.equal((await read(...point)).status, "onbekend");
  const write = writer(db, source([a], -3), now);
  await Promise.all(Array.from({ length: 100 }, write));
  assert.equal(db.writes, 1);
  const n = db.reads;
  const visits = await Promise.all(Array.from({ length: 1000 }, () => read(...point)));
  assert(visits.every((v) => v.list[0].kleur === "geel"));
  assert.equal(db.reads - n, 1);
  assert.equal((await read(53.22, 6.57)).status, "geen");
  const en = (await read(...point, "en")).list[0];
  assert.equal(en.taal, "en-GB");
  assert.equal(en.tekst, "English text & meer 1.");
  assert.equal(en.titelIsVertaling, true);
  assert.equal(visits[0].list[0].tekst, "Nederlandse tekst & meer 1.");
  t += 1;
  const cancel = writer(db, source([a, c], -2), now);
  assert((await cancel()).ok);
  assert.equal((await edge(db, now)(...point)).status, "geen");
  t = start + 29999;
  assert.equal((await read(...point)).status, "melding");
  t++;
  assert.equal((await read(...point)).status, "geen");
  console.log("cache boundary and 1000 readers passed");
  assert(!(await writer(db, source([a, b], -1, true), now)()).ok);
  assert.equal((await edge(db, now)(...point)).status, "onvolledig");
  assert((await writer(db, source([a, b], -1), now)()).ok);
  const last = t;
  assert(
    !(
      await writer(
        db,
        async () => {
          throw Error("offline");
        },
        now,
      )()
    ).ok,
  );
  t = last + 299999;
  const remote = edge(db, now),
    old = await remote(...point);
  assert.equal(old.status, "onvolledig");
  assert.equal(old.list[0].kleur, "oranje");
  t++;
  assert.equal((await remote(...point)).status, "onbekend");
  assert.equal(
    (
      await edge(
        {
          get: async () => {
            throw Error("offline");
          },
        },
        now,
      )(...point)
    ).status,
    "onbekend",
  );
  assert.equal(await shadow()({ land: "NL" }), null);
  const pair = [a, melding(4, { niveau: 4, soort: 2 })];
  t = start;
  const fresh = new LocalR2();
  assert((await writer(fresh, source(pair, -1), now)()).ok);
  const compare = shadow({ enabled: true, bucket: fresh, now });
  const input = { land: "NL", lat: point[0], lon: point[1], lang: "nl" };
  assert.equal(await compare({ ...input, land: "BE" }), null);
  const cards = (await edge(fresh, now)(...point)).list;
  assert.deepEqual(
    cards.map((x) => x.kleur),
    ["rood", "geel"],
  );
  const reversed = cards.slice().reverse();
  assert((await compare({ ...input, lijst: reversed })).match);
  assert.equal(reversed[0].kleur, "geel");
  assert(!(await compare({ ...input, lijst: cards.slice(1) })).match);
  console.log("partial, outage, expiry, order and shadow opt-in passed");
})();

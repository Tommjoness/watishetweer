"use strict";
const worker = require("./worker.cjs");
const key = "nl/current";
function unpack(record) {
  if (!record) return null;
  const { state, failed } = record;
  if (
    typeof failed !== "boolean" ||
    (state && (!Array.isArray(state.warnings) || !Number.isFinite(state.at) || !Number.isFinite(state.stamp)))
  )
    throw Error("invalid snapshot");
  return { failed, state: state && { ...state, xml: new Map(state.xml) } };
}
function writer(bucket, get, now = Date.now) {
  let flight;
  async function run() {
    const started = now();
    let row = await bucket.get(key),
      old = await row?.json();
    const w = worker(get, now, 25000, unpack(old));
    const result = await w.refresh();
    const { state, failed } = w.snapshot();
    for (let i = 0; i < 3; i++) {
      // A concurrent failure must never replace a completed publication.
      if (i && failed) return { ok: false, reason: "superseded" };
      const prev = old?.state;
      if (i && old?.failed && started <= old.started) return { ok: false, reason: "newer failure" };
      if (
        !failed &&
        prev &&
        (state.stamp < prev.stamp ||
          (state.stamp === prev.stamp && (state.raw !== prev.raw || started < old.started)))
      )
        return { ok: false, reason: "superseded" };
      if (!failed && now() - started >= 25000) return { ok: false, reason: "deadline" };
      const body = JSON.stringify({ started, failed, state: state && { ...state, xml: [...state.xml] } });
      const saved = await bucket.put(key, body, {
        onlyIf: row ? { etagMatches: row.etag } : { etagDoesNotMatch: "*" },
      });
      if (saved) return { ...result, bytes: new TextEncoder().encode(body).length };
      row = await bucket.get(key);
      old = await row?.json();
    }
    return { ok: false, reason: "conflict" };
  }
  return () =>
    (flight ??= run().finally(() => {
      flight = null;
    }));
}
function edge(bucket, now = Date.now) {
  let cached, flight;
  async function load() {
    const at = now(),
      row = await bucket.get(key);
    if (!row) throw Error("empty");
    const seed = unpack(await row.json());
    if (now() - at >= 30000) throw Error("slow read");
    cached = { at, read: worker(null, now, 25000, seed).read };
    return cached;
  }
  return async (lat, lon, lang = "nl") => {
    try {
      const t = now();
      if (!cached || t < cached.at || t - cached.at >= 30000)
        await (flight ??= load().finally(() => {
          flight = null;
        }));
      // Cache the snapshot only. Re-evaluate time, location and language on every request.
      return cached.read(lat, lon, lang);
    } catch {
      return { status: "onbekend", list: [] };
    }
  };
}
// Expliciete opt-in voor een lokale schaduwvergelijking. De oorspronkelijke
// respons wordt nooit vervangen. Geen import vanuit de productieroute.
function shadow({ enabled = false, bucket, now = Date.now } = {}) {
  if (enabled !== true) return async () => null;
  const read = edge(bucket, now);
  return async ({ land, lat, lon, lang, lijst }) => {
    if (land !== "NL") return null;
    const candidate = await read(lat, lon, lang);
    const reference = [...lijst].sort(worker.volgorde);
    return {
      candidate,
      reference,
      match:
        ["melding", "geen"].includes(candidate.status) &&
        JSON.stringify(reference) === JSON.stringify(candidate.list),
    };
  };
}
module.exports = { writer, edge, shadow };

"use strict";

/* Deterministische contracttest voor P29 / UX-15 (800×800 NASA-maantekstuur):
   1. maan.webp is een geldige WebP van exact 800×800 px (geen opschaling);
   2. scripts/maanfoto.js handhaaft MAAT=800, weigert te kleine bronnen (geen
      opschaling) en documenteert de officiële NASA SVS 5587-herkomst;
   3. scripts/nachtzicht-runtime.js bewaakt echte DPR-/zoomwissels op /maan/
      en behoudt de bestaande minuutactualisering en SVG-terugval;
   4. de bronvermelding naar NASA's Scientific Visualization Studio blijft
      intact in zowel NL als EN. */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function leesWebpAfmetingen(buf) {
  assert(buf.length >= 30, "maan.webp is te klein om een geldige WebP te zijn");
  assert.strictEqual(buf.slice(0, 4).toString("ascii"), "RIFF", "maan.webp mist RIFF-header");
  assert.strictEqual(buf.slice(8, 12).toString("ascii"), "WEBP", "maan.webp mist WEBP-header");
  const chunk = buf.slice(12, 16).toString("ascii");
  if (chunk === "VP8 ") {
    assert(buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a, "ongeldige VP8-frameheader");
    return {
      formaat: "VP8",
      breedte: buf.readUInt16LE(26) & 0x3fff,
      hoogte: buf.readUInt16LE(28) & 0x3fff
    };
  }
  if (chunk === "VP8L") {
    const bits = buf.readUInt32LE(21);
    return {
      formaat: "VP8L",
      breedte: (bits & 0x3fff) + 1,
      hoogte: ((bits >> 14) & 0x3fff) + 1
    };
  }
  if (chunk === "VP8X") {
    return {
      formaat: "VP8X",
      breedte: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      hoogte: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    };
  }
  throw new Error(`Onbekend WebP-formaat: ${chunk}`);
}

const webpPad = path.join(ROOT, "maan.webp");
const webpBytes = fs.readFileSync(webpPad);
const meta = leesWebpAfmetingen(webpBytes);
assert.strictEqual(meta.breedte, 800, `maan.webp breedte verwacht 800, gevonden ${meta.breedte}`);
assert.strictEqual(meta.hoogte, 800, `maan.webp hoogte verwacht 800, gevonden ${meta.hoogte}`);
assert(webpBytes.length > 25000, `maan.webp verdacht klein voor 800×800 (${webpBytes.length} B)`);

const maanfoto = require("./maanfoto.js");
const maanfotoBron = fs.readFileSync(path.join(ROOT, "scripts", "maanfoto.js"), "utf8");
assert.strictEqual(maanfoto.MAAT, 800, "scripts/maanfoto.js MAAT moet 800 zijn");
assert(maanfotoBron.includes("https://svs.gsfc.nasa.gov/5587/"), "NASA SVS 5587 bronvermelding ontbreekt in maanfoto.js");
assert(maanfotoBron.includes("moon.8571.tif"), "exacte NASA SVS bronframe ontbreekt in maanfoto.js");
assert(/snede < MAAT|snede < maat/.test(maanfotoBron), "anti-opschalingsbewaker ontbreekt in maanfoto.js");

const runtimeBron = fs.readFileSync(path.join(ROOT, "scripts", "nachtzicht-runtime.js"), "utf8");
assert(runtimeBron.includes("function actueleDpr()"), "actueleDpr-helper ontbreekt in nachtzicht-runtime.js");
assert(runtimeBron.includes("function volgDpr("), "DPR-/zoombewaker ontbreekt in nachtzicht-runtime.js");
assert(runtimeBron.includes("volgDpr(maanPagina)"), "DPR-/zoombewaker niet gekoppeld op /maan/");
assert(runtimeBron.includes('img.src = "/maan.webp"'), "lokaal /maan.webp-laadpad gewijzigd");
assert(runtimeBron.includes("houdBij(() => { maanPagina(); return true; }, null, true)"), "minuutactualisering op /maan/ mag niet veranderen");

const genBron = fs.readFileSync(path.join(ROOT, "scripts", "generate-nachtzicht.js"), "utf8");
const enBron = fs.readFileSync(path.join(ROOT, "taal", "en.js"), "utf8");
assert(genBron.includes("Maanfoto: NASA's Scientific Visualization Studio."), "NL NASA-bronvermelding ontbreekt");
assert(enBron.includes("Moon photo: NASA's Scientific Visualization Studio."), "EN NASA-bronvermelding ontbreekt");

console.log(`P29 maantekstuur ok: maan.webp ${meta.breedte}×${meta.hoogte} (${meta.formaat}, ${webpBytes.length} B), generator/runtime/bronvermelding geverifieerd.`);

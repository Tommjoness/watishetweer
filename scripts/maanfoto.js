"use strict";

/* Maakt maan.webp (800×800 px), de maantekstuur van /maan/, uit een originele
   hoog-resolutie bron van NASA's Scientific Visualization Studio:
     https://svs.gsfc.nasa.gov/5587/ (Moon Phase and Libration, 2026)
     frames/5760x3240_16x9_30p/plain/moon.8571.tif
     (5760×3240 RGBA TIFF, 24 dec 2026 02:00 UT, fase 99,89%, positiehoek +0,02°,
     sub-Earth libratie -0,41°/-5,05°, schijfdiameter 3116 px; datasets LRO
     LOLA/LROC en JPL DE421/DE440; NASA publiek domein, bronvermelding vereist,
     geen NASA-endorsement).
   Het bronbestand staat niet in de repository:
     node scripts/maanfoto.js pad/naar/moon.8571.tif
   De maanschijf wordt uit het origineel gesneden met een minimale rand-inset
   (0,19% ≈ 6 px op 3117 px) tegen zwarte randbloeding en met één Lanczos3-stap
   verkleind naar 800×800 WebP (q=82, effort/method=6), zonder opschaling of
   kunstmatige verscherping. De runtime legt daar de fase, schaduwgrens en
   aardschijn overheen. */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const MAAT = 800;
const KWALITEIT = 82;
const INSPANNING = 6;
const RAND_INSET_FRACTIE = 0.0019;

function laadSharp() {
  try { return require("sharp"); } catch (e) { return null; }
}

async function converteerMetSharp(sharp, bron, doel) {
  const meta = await sharp(bron).metadata();
  const heeftAlpha = Boolean(meta.hasAlpha);
  const { data, info } = heeftAlpha
    ? await sharp(bron).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
    : await sharp(bron).greyscale().raw().toBuffer({ resolveWithObject: true });
  const drempel = heeftAlpha ? 127 : 24;
  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[y * info.width + x] > drempel) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const zijde = Math.max(x1 - x0, y1 - y0) + 1;
  if (x1 < x0 || zijde < Math.min(info.width, info.height) * 0.5) {
    throw new Error(`Geen volle maanschijf gevonden (${zijde} px).`);
  }
  const inset = Math.round(zijde * RAND_INSET_FRACTIE);
  const snede = zijde - 2 * inset;
  if (snede < MAAT) {
    throw new Error(`Bronschijf te klein voor ${MAAT}×${MAAT} zonder opschaling (${snede} px).`);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const links = Math.round(cx - snede / 2), boven = Math.round(cy - snede / 2);
  await sharp(bron)
    .extract({ left: links, top: boven, width: snede, height: snede })
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .resize(MAAT, MAAT, { kernel: "lanczos3" })
    .webp({ quality: KWALITEIT, effort: INSPANNING })
    .toFile(doel);
  return { breedte: info.width, hoogte: info.height, zijde, snede, inset, motor: "sharp" };
}

function converteerMetPillow(bron, doel) {
  const py = [
    "import json, sys",
    "from PIL import Image",
    "bron, doel, maat, q, eff, inset_f = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6])",
    "im = Image.open(bron)",
    "w, h = im.size",
    "heeft_alpha = 'A' in im.getbands()",
    "kanaal = im.getchannel('A') if heeft_alpha else im.convert('L')",
    "drempel = 127 if heeft_alpha else 24",
    "bb = kanaal.point(lambda v: 255 if v > drempel else 0).getbbox()",
    "if not bb: raise SystemExit('Geen volle maanschijf gevonden (lege bounding box).')",
    "x0, y0, x1, y1 = bb[0], bb[1], bb[2] - 1, bb[3] - 1",
    "zijde = max(x1 - x0, y1 - y0) + 1",
    "if zijde < min(w, h) * 0.5: raise SystemExit(f'Geen volle maanschijf gevonden ({zijde} px).')",
    "inset = round(zijde * inset_f)",
    "snede = zijde - 2 * inset",
    "if snede < maat: raise SystemExit(f'Bronschijf te klein voor {maat}x{maat} zonder opschaling ({snede} px).')",
    "cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0",
    "links, boven = round(cx - snede / 2.0), round(cy - snede / 2.0)",
    "crop = im.crop((links, boven, links + snede, boven + snede))",
    "if heeft_alpha:",
    "    bg = Image.new('RGB', (snede, snede), (0, 0, 0))",
    "    bg.paste(crop, mask=crop.getchannel('A'))",
    "else:",
    "    bg = crop.convert('RGB')",
    "uit = bg.resize((maat, maat), Image.Resampling.LANCZOS)",
    "uit.save(doel, format='WEBP', quality=q, method=eff)",
    "print(json.dumps({'breedte': w, 'hoogte': h, 'zijde': zijde, 'snede': snede, 'inset': inset, 'motor': 'pillow'}))"
  ].join("\n");
  const out = execFileSync("python3", ["-c", py, bron, doel, String(MAAT), String(KWALITEIT), String(INSPANNING), String(RAND_INSET_FRACTIE)], { encoding: "utf8" });
  return JSON.parse(out.trim());
}

async function main(bron) {
  if (!bron || !fs.existsSync(bron)) {
    throw new Error("Gebruik: node scripts/maanfoto.js pad/naar/moon.8571.tif");
  }
  const doel = path.join(__dirname, "..", "maan.webp");
  const sharp = laadSharp();
  const r = sharp ? await converteerMetSharp(sharp, bron, doel) : converteerMetPillow(bron, doel);
  console.log(`maan.webp geschreven (${MAAT}×${MAAT}, ${fs.statSync(doel).size} B; schijf ${r.zijde} px, snede ${r.snede} px, inset ${r.inset} px uit ${r.breedte}×${r.hoogte} via ${r.motor}).`);
}

if (require.main === module) {
  main(process.argv[2]).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { MAAT, KWALITEIT, INSPANNING, RAND_INSET_FRACTIE, main };


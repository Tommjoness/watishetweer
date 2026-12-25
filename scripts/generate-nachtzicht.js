"use strict";

/* Bouwt de Nachtzicht-pagina's als losse subpagina's in de stijl van /over/:
   - /nachtzicht/: geselecteerde nationale parken per lichtvervuilingsklasse, met de
     indicatie voor vannacht;
   - /nachtzicht/<park>/: per park de komende nachten, bewolking per uur en maan;
   - /maan/: maanfase, op- en ondergang en de komende hoofdfasen.
   De statische HTML bevat alles wat niet per nacht verandert (lichtvervuiling,
   uitleg, bronnen); de runtime vult de verwachting bij ieder bezoek in. */

const fs = require("fs");
const path = require("path");
const SEO = require("./seo-foundation.config.js");
const { SHARE_IMAGE } = require("./seo-foundation.js");
const { THEMA_SCRIPT, STIJL } = require("./generate-seizoenspaginas.js");
const { PARKEN, BASIS, MAAN, MAAN_REFERENTIE, TIJDZONE, parkUrl } = require("./nachtzicht.config.js");
const { PARKTOEGANG, GECONTROLEERD } = require("./parktoegang.config.js");
const { kernBron, laadKern } = require("./nachtzicht-bron.js");
const { vernieuwServiceworkerCache } = require("./postbuild-cache.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "public");
const LICHT = JSON.parse(fs.readFileSync(path.join(ROOT, "lichtvervuiling-nl.json"), "utf8"));
const RUNTIME_BRON = fs.readFileSync(path.join(__dirname, "nachtzicht-runtime.js"), "utf8");

const esc = v => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonInHtml = v => JSON.stringify(v).replace(/</g, "\\u003c");

/* Dezelfde klassen en teksten als de regel Lichtvervuiling in Nachtzicht op de plaatspagina's. */
const LICHT_KLASSEN = [null,
  { naam: "laag", tekst: "Weinig kunstlicht: de Melkweg is goed te zien.", volgorde: 1 },
  { naam: "matig", tekst: "De Melkweg is zwak of niet te zien.", volgorde: 3 },
  { naam: "hoog", tekst: "Veel kunstlicht: vooral heldere sterren en planeten zijn te zien.", volgorde: 5 },
  { naam: "laag tot matig", tekst: "De Melkweg is zwak tot goed te zien.", volgorde: 2 },
  { naam: "matig tot hoog", tekst: "De Melkweg is waarschijnlijk niet te zien; heldere sterren wel.", volgorde: 4 }];
const lichtBytes = Buffer.from(LICHT.klassen, "base64");
function lichtCode(lat, lon) {
  const R = LICHT.raster, r = Math.floor((lat - R.lat0) / R.dlat), k = Math.floor((lon - R.lon0) / R.dlon);
  if (r < 0 || k < 0 || r >= R.rijen || k >= R.kolommen) return 0;
  const i = r * R.kolommen + k, c = (lichtBytes[i >> 1] >> ((i & 1) * 4)) & 15;
  return c >= 1 && c <= 5 ? c : 0;
}
/* Een park telt alleen mee als de kaart het vak én alle acht buurvakken dekt.
   Aan de landsgrens ontbreekt licht uit het buitenland in de RIVM-kaart, en zou
   de schatting te donker uitvallen. */
function lichtVoorPark(p) {
  const R = LICHT.raster;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!lichtCode(p.lat + a * R.dlat, p.lon + b * R.dlon)) return null;
  return LICHT_KLASSEN[lichtCode(p.lat, p.lon)];
}
function parkenMetLicht() {
  return PARKEN.map(p => ({ ...p, licht: lichtVoorPark(p) })).filter(p => p.licht)
    .sort((a, b) => a.licht.volgorde - b.licht.volgorde || a.kort.localeCompare(b.kort, "nl"));
}

const EXTRA_STIJL = `
.nz-terug{margin-top:0}
.nz-licht{margin:18px 0 0;padding:14px 16px;border:1px solid var(--rule);background:var(--paper)}
.nz-licht b{color:var(--ink)}
#nz-vannacht{margin:22px 0 0;padding:18px 0 0;border-top:1px solid var(--rule)}
.nz-n .nz-w{color:var(--ink)}.nz-lbl{display:none}.nz-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}tr.nz-niet td.nz-n{padding-right:20px}@media(max-width:600px){.nz-park-kop{font-size:30px;line-height:1.15}}
.nz-opnieuw{display:block;margin-top:8px;min-height:44px;padding:8px 16px;font:inherit;color:var(--ink);background:transparent;border:1px solid var(--ink);cursor:pointer}
.nz-score{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
.nz-cijfer{font:500 44px/1 var(--sans);letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--ink)}
.nz-oordeel{display:grid;gap:2px}.nz-oordeel b{font-size:18px;font-weight:600;color:var(--ink)}.nz-oordeel span{color:var(--ink-70)}
.nz-feiten{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px;margin:18px 0 0}
.nz-feiten div{border:1px solid var(--rule);padding:10px 12px}
.nz-feiten dt{font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.nz-feiten dd{margin:2px 0 0;color:var(--ink);font-variant-numeric:tabular-nums}
.nz-grafiek{margin:20px 0 0}
.nz-grafiek figcaption{display:flex;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;font-size:14px;line-height:1.4;color:var(--muted);margin-bottom:6px}
.nz-legenda{display:flex;gap:12px;flex-wrap:wrap}.nz-legenda i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px;background:var(--rule)}
.nz-legenda i.goed{background:var(--ink)}.nz-legenda i.maan{height:3px;vertical-align:2px;background:var(--muted)}
.nz-staven,.nz-maanrij,.nz-tijden{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:3px}
.nz-staven{height:96px;align-items:end;border-bottom:1px solid var(--rule)}
.nz-uur{height:var(--h);background:var(--rule)}.nz-uur.goed{background:var(--ink)}
.nz-maanrij{margin-top:4px}.nz-maanrij i{height:3px}.nz-maanrij i.op{background:var(--muted)}
.nz-gegevens{margin:6px 0 0}
.nz-gegevens summary{cursor:pointer;padding:10px 0;color:var(--ink-70);font-size:14px}
.nz-gegevens summary:hover{color:var(--ink)}
.nz-gegevens table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.nz-gegevens th,.nz-gegevens td{text-align:left;padding:7px 12px 7px 0;border-bottom:1px solid var(--rule);vertical-align:top;color:var(--ink-70)}
.nz-gegevens thead th{font-size:14px;font-weight:500;color:var(--muted);padding-top:0}
.nz-gegevens tbody th{font-weight:500;color:var(--ink)}
.nz-tijden{margin-top:4px;font-size:13px;color:var(--muted);text-align:center;font-variant-numeric:tabular-nums}
.nz-tabel table,#nz-nachten table{width:100%;border-collapse:collapse;font-size:15px}
.nz-tabel th,.nz-tabel td,#nz-nachten th,#nz-nachten td{text-align:left;padding:9px 10px 9px 0;border-bottom:1px solid var(--rule);vertical-align:top}
.nz-tabel thead th,#nz-nachten thead th{font-size:14px;font-weight:500;color:var(--muted);padding-top:0}
.nz-tabel tbody th,#nz-nachten tbody th{font-weight:500;color:var(--ink)}
.nz-tabel td,#nz-nachten td{color:var(--ink-70)}
.nz-licht-mob{display:none;font-size:14px;font-weight:400;color:var(--muted)}
.nz-n{white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--ink)!important}.nz-n span{color:var(--muted)}
.nz-tabel a{text-decoration:none;border-bottom:1px solid var(--rule)}.nz-tabel a:hover,.nz-tabel a:focus-visible{border-bottom-color:var(--ink)}
/* Aanraakschermen (G2-C, eigenaar 23 november): de parknaam krijgt een aanraakvlak van 44px hoog (onzichtbaar,
   binnen de rij van ruim 90px), zonder dat de tekst of de onderstreping verschuift. */
@media (pointer:coarse){.nz-tabel tbody th a{position:relative}.nz-tabel tbody th a::after{content:"";position:absolute;left:0;right:0;top:50%;height:44px;transform:translateY(-50%)}}
/* Score: een korte meter (alleen sieraad, de score staat ook als tekst) naast cijfer en oordeel, en een lichte scheiding waar de lichtvervuilingsklasse wisselt. */
.nz-n .nz-w{display:flex;align-items:center;gap:0 8px;font-weight:500}.nz-n .nz-w span{order:2;font-weight:400}.nz-n .nz-w .nz-meter{order:1}
.nz-meter{display:block;position:relative;flex:none;width:52px;height:4px;background:var(--rule)}
.nz-meter::after{content:"";position:absolute;top:0;bottom:0;left:0;width:calc(var(--s,0)*100%);background:var(--ink)}
.nz-meter.mid::after{background:var(--ink-70)}.nz-meter.laag::after{background:var(--muted)}
.nz-venster{font-variant-numeric:tabular-nums;color:var(--ink)!important}.nz-venster.nz-geen{color:var(--muted)!important}
.nz-tabel tr.nz-groep th,.nz-tabel tr.nz-groep td{border-top:2px solid var(--muted)}
@media(min-width:768px){.nz-tabel thead th:first-child{width:26%}.nz-tabel thead th.nz-licht-kol{width:17%}.nz-venster:not(.nz-geen){white-space:nowrap}.nz-venster.nz-geen .nz-w{text-wrap:balance}}
/* Smal (tot 767 px): de meter komt onder score en oordeel. */
@media(max-width:767px){.nz-n .nz-w{display:block}.nz-n .nz-w .nz-meter{width:100%;margin-top:5px}}
/* Telefoons en kleine tablets (tot 767 px): vier kolommen passen niet naast elkaar, zeker niet met een lange reden ("geen (beperkt zicht, neerslag en bewolking)") in de kolom Beste periode: die werd dan een smalle strook van tien regels. Iedere rij is daarom een kaartje: parknaam met lichtvervuiling links, score rechts en daaronder de beste periode over de volle breedte. De kolomkoppen vervallen; het label bij de periode neemt die rol over (bij Vannacht is de score zelf duidelijk en blijft het label alleen voor schermlezers). */
@media(max-width:767px){.nz-licht-mob{display:block}.nz-tabel thead{display:none}.nz-tabel table,.nz-tabel tbody{display:block}.nz-tabel tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:9px 0;border-bottom:1px solid var(--rule)}.nz-tabel tbody th{grid-column:1;grid-row:1;border:0;padding:0}.nz-tabel tbody td{border:0;padding:0}.nz-tabel tbody td.nz-licht-kol{display:none}.nz-tabel tbody td.nz-n,.nz-tabel tbody tr.nz-niet td.nz-n{grid-column:2;grid-row:1;padding-right:0}.nz-tabel tbody td.nz-venster{grid-column:1/-1;grid-row:2;display:flex;align-items:baseline;gap:12px}.nz-tabel .nz-lbl{display:inline-block;flex:none;min-width:92px;font-size:13px;color:var(--muted)}.nz-tabel td.nz-n .nz-lbl{position:absolute;width:1px;height:1px;min-width:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.nz-tabel tr.nz-groep th,.nz-tabel tr.nz-groep td{border-top:0}.nz-tabel tr.nz-groep{border-top:2px solid var(--muted)}}
/* Maanpagina: de maan van vandaag en de komende fasen staan op een brede kaart naast elkaar. */
.nz-maan-raster{margin:22px 0 0;padding:18px 0 0;border-top:1px solid var(--rule)}
.nz-maan-raster .nz-maan{margin:0;padding:0;border-top:0}
@media(min-width:1000px){.nz-maan-raster{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:0 56px;align-items:start}.nz-maan-raster h2{margin-top:0}}
/* Direct antwoord boven het overzicht: zelfde plek als de laadmelding, zodat de tabel niet verschuift. */
.nz-antwoordkader{min-height:5.6rem}
.nz-antwoord{margin:10px 0 0;color:var(--ink);line-height:1.55;max-width:43rem}
.nz-antwoord a{text-decoration:none;border-bottom:1px solid var(--muted)}.nz-antwoord a:hover,.nz-antwoord a:focus-visible{border-bottom-color:var(--ink)}
@media(max-width:600px){.nz-antwoordkader{min-height:9.4rem}}
@media(max-width:340px){.nz-antwoordkader{min-height:12.6rem}}
#nz-nachten{margin-top:22px}
.nz-maan{display:flex;gap:20px;align-items:center;margin:22px 0 0;padding:18px 0 0;border-top:1px solid var(--rule)}
.nz-maan .nz-maan-svg{width:120px;height:120px;flex:none;display:block}#nz-maan-schijf{flex:none;width:120px;height:120px}
.nz-maan p{margin:4px 0}.nz-maan .groot{font:400 24px/1.25 var(--serif);color:var(--ink);margin:0 0 4px}
#nz-maan-fasen{margin:10px 0 0;padding:0;list-style:none;color:var(--ink-70)}#nz-maan-fasen li{display:flex;gap:12px;align-items:center;padding:6px 0}#nz-maan-fasen .nz-maan-svg{flex:none}.nz-maan-beeld{flex:none;display:block;width:26px;height:26px}canvas.nz-maan-svg{display:block}#nz-maan-fasen b{color:var(--ink);font-weight:500}
@media(max-width:600px){#nz-nachten thead{display:none}#nz-nachten tr{display:grid;grid-template-columns:auto 1fr;column-gap:12px;padding:9px 0;border-bottom:1px solid var(--rule)}#nz-nachten th,#nz-nachten td{border:0;padding:0}#nz-nachten td.nz-zin{grid-column:1/-1;margin-top:3px}.nz-tabel table{font-size:14px}.nz-cijfer{font-size:38px}.nz-tijden span:nth-child(even){visibility:hidden}}

/* Afzonderlijke, gedempte maanpresentatie (M1 / UX-15 v2); Nachtzicht en parken ongewijzigd. */
body.nz-maan-body{padding:0 0 40px}
main.nz-maan-pagina{max-width:1140px;margin:0 auto;padding:12px clamp(20px,4vw,48px) 44px;font-size:1rem;line-height:1.65}
.nz-maan-bovenbalk{display:flex;align-items:center;flex-wrap:wrap;gap:12px 24px;padding:0 0 20px;margin:0 0 22px;border-bottom:1px solid var(--rule)}
.nz-maan-merk{font-size:16px;font-weight:700;color:var(--ink);text-decoration:none;white-space:nowrap}
.nz-maan-bovenbalk nav{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-right:auto}
.nz-maan-bovenbalk nav a{font-size:15px;min-height:44px;display:inline-flex;align-items:center}
.nz-maan-thema{display:flex;gap:2px;padding:3px;border:1px solid var(--rule);border-radius:5px}
.nz-maan-thema button{min-width:54px;min-height:42px;font:500 14px/1.2 var(--sans);padding:9px;color:var(--ink-70);background:transparent;border:0;border-radius:3px;cursor:pointer}
.nz-maan-thema button[aria-pressed="true"]{background:var(--sheet);color:var(--ink);box-shadow:inset 0 0 0 1px var(--rule);font-weight:700}
.nz-maan-thema button:focus-visible,.nz-maan-bovenbalk a:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.nz-maan-pagina .taal-keuze-rij{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 12px;margin:2px 0 8px}
.nz-maan-pagina .nz-terug{margin:0;font-size:.9375rem;line-height:1.4;color:var(--ink-70)}
.nz-maan-pagina .nz-terug a{display:inline-flex;align-items:center;min-height:44px;text-underline-offset:3px}
.nz-maan-pagina .nz-terug a:hover{color:var(--ink)}
.nz-maan-pagina>h1{font-size:2.25rem;line-height:1.08;letter-spacing:-.015em;margin:0 0 clamp(22px,3vw,30px);overflow-wrap:break-word}
/* M1 / UX-15 Hero: actuele maangegevens links, grotere realistische maan rechts; op mobiel gestapeld met gegevens eerst. */
.nz-maan-pagina .nz-maan-raster{display:block;margin:0;padding:0;border-top:0}
.nz-maan-pagina .nz-maan-hero{display:grid;grid-template-columns:minmax(0,1.15fr) auto;gap:24px clamp(28px,5vw,72px);align-items:center;border-top:1px solid var(--rule);padding:clamp(26px,3.8vw,44px) 0 clamp(28px,4vw,46px);margin:0}
.nz-maan-pagina .nz-maan-gegevens{min-width:0}
.nz-maan-pagina .nz-maan-hero p{max-width:none}
.nz-maan-pagina .nz-maan-wanneer{margin:0 0 10px;font-size:.96875rem;line-height:1.45;color:var(--ink-70);overflow-wrap:break-word}
.nz-maan-pagina .nz-maan .groot{margin:0 0 18px;font-size:1.75rem;line-height:1.16;letter-spacing:-.015em;color:var(--ink);overflow-wrap:break-word;hyphens:auto}
.nz-maan-pagina #nz-maan-tijden{margin:0;font-size:1.03125rem;line-height:1.55;color:var(--ink-70);font-variant-numeric:tabular-nums;overflow-wrap:break-word}
.nz-maan-pagina #nz-maan-tijden .tijd-waarde{color:var(--ink);font-weight:500}
.nz-maan-pagina #nz-maan-tijden .tijd-sep{color:var(--muted);margin:0 4px;user-select:none}
.nz-maan-pagina #nz-maan-tijden .tijd-afwezig{color:var(--ink-70)}
.nz-maan-pagina .nz-maan-visueel{display:flex;align-items:center;justify-content:center;justify-self:end;padding:4px clamp(0px,1.5vw,18px) 4px 0}
.nz-maan-pagina #nz-maan-schijf{display:block;flex:none;width:260px;height:260px;max-width:100%;aspect-ratio:1/1;line-height:0}
.nz-maan-pagina #nz-maan-schijf .nz-maan-svg{display:block;width:100%!important;height:100%!important}
/* M1 / UX-15 Komende vier fasen: horizontaal onder de hero (4 kolommen desktop, 2x2 tablet, 1 kolom mobiel). */
.nz-maan-pagina .nz-fasen-sectie{border-top:1px solid var(--rule);padding-top:clamp(24px,3vw,32px)}
.nz-maan-pagina .nz-fasen-sectie>h2{margin:0 0 18px;max-width:none;font:600 1.125rem/1.3 var(--sans);color:var(--ink);overflow-wrap:break-word}
.nz-maan-pagina #nz-maan-fasen{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.nz-maan-pagina #nz-maan-fasen li{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:20px;min-width:0;min-height:0;border-right:1px solid var(--rule);border-bottom:0;font-size:1rem;line-height:1.45}
.nz-maan-pagina #nz-maan-fasen li:first-child{padding-left:0}
.nz-maan-pagina #nz-maan-fasen li:last-child{border-right:0;padding-right:0}
.nz-maan-pagina .nz-maan-beeld{flex:none;display:block;width:44px;height:44px;line-height:0}
.nz-maan-pagina .nz-maan-beeld .nz-maan-svg{display:block;width:100%!important;height:100%!important}
.nz-maan-pagina .nz-fase-tekst{display:flex;flex-direction:column;gap:3px;min-width:0;max-width:100%}
.nz-maan-pagina .nz-fase-naam{color:var(--ink);font-weight:600;font-size:1rem;line-height:1.3;overflow-wrap:break-word;hyphens:auto}
.nz-maan-pagina .nz-fase-moment{color:var(--ink-70);font-size:.9375rem;line-height:1.45;font-variant-numeric:tabular-nums;overflow-wrap:break-word;hyphens:auto}
.nz-maan-pagina .nz-fase-komma{font-size:0;line-height:0}
.nz-maan-pagina .nz-fase-tijd{display:block;color:var(--ink);font-weight:500;margin-top:1px}
/* Toelichting, uitklapbare uitleg en Sterren kijken in rem voor echte 200%-tekstvergroting. */
.nz-maan-pagina .nz-maan-inleiding{margin:clamp(28px,3.8vw,38px) 0 0;font-size:1.0625rem;line-height:1.65;color:var(--ink-70);max-width:100%;overflow-wrap:break-word}
.nz-maan-pagina .nz-maan-tijdregel{margin:20px 0 0;font-size:.9375rem;line-height:1.6;color:var(--ink-70);max-width:100%;overflow-wrap:break-word}
.nz-maan-pagina .nz-maan-uitleg{margin:22px 0 0;max-width:100%;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);padding:0}
.nz-maan-pagina .nz-maan-uitleg summary{list-style:none;cursor:pointer;min-height:48px;padding:10px 0;display:flex;align-items:center;justify-content:space-between;gap:12px;font:600 .9375rem/1.35 var(--sans);color:var(--ink);overflow-wrap:break-word}
.nz-maan-pagina .nz-maan-uitleg summary::-webkit-details-marker{display:none}
.nz-maan-pagina .nz-maan-uitleg summary::marker{content:""}
.nz-maan-pagina .nz-maan-uitleg summary::after{content:"";flex:none;width:7px;height:7px;margin-right:4px;border-right:1.5px solid var(--ink-70);border-bottom:1.5px solid var(--ink-70);transform:translateY(-2px) rotate(45deg);transition:transform .15s ease}
.nz-maan-pagina .nz-maan-uitleg[open] summary::after{transform:translateY(2px) rotate(-135deg)}
@media(prefers-reduced-motion:reduce){.nz-maan-pagina .nz-maan-uitleg summary::after{transition:none}}
.nz-maan-pagina .nz-maan-uitleg p{margin:0 0 16px;max-width:none;font-size:.9375rem;line-height:1.65;color:var(--ink-70);overflow-wrap:break-word}
.nz-maan-pagina .nz-sterren-sectie{margin-top:30px;max-width:100%}
.nz-maan-pagina .nz-sterren-sectie h2{margin:0 0 8px;max-width:none;font:600 1.125rem/1.3 var(--sans);color:var(--ink);overflow-wrap:break-word}
.nz-maan-pagina .nz-sterren-sectie p{margin:0;max-width:none;font-size:1rem;line-height:1.65;color:var(--ink-70);overflow-wrap:break-word}
.nz-maan-pagina .nz-sterren-sectie a{text-underline-offset:3px}
.nz-maan-pagina .nz-sterren-sectie a:hover{color:var(--ink)}
@media(min-width:900px){.nz-maan-pagina>h1{font-size:2.75rem}.nz-maan-pagina .nz-maan .groot{font-size:2.1875rem}}
@media(min-width:1100px){main.nz-maan-pagina{font-size:1.0625rem}.nz-maan-pagina .nz-maan-wanneer{font-size:1.03125rem}.nz-maan-pagina #nz-maan-tijden{font-size:1.09375rem}.nz-maan-pagina .nz-fasen-sectie>h2,.nz-maan-pagina .nz-sterren-sectie h2{font-size:1.1875rem}.nz-maan-pagina .nz-fase-naam{font-size:1.0625rem}.nz-maan-pagina .nz-fase-moment{font-size:.96875rem}.nz-maan-pagina .nz-maan-inleiding{font-size:1.125rem}.nz-maan-pagina .nz-maan-tijdregel,.nz-maan-pagina .nz-maan-uitleg summary,.nz-maan-pagina .nz-maan-uitleg p{font-size:1rem}.nz-maan-pagina .nz-sterren-sectie p{font-size:1.0625rem}footer.nz-maan-footer a{font-size:.9375rem}}
@media(min-width:1200px){.nz-maan-pagina>h1{font-size:3.375rem}.nz-maan-pagina .nz-maan .groot{font-size:2.625rem}}
@media(min-width:1350px){.nz-maan-pagina>h1{font-size:3.5rem}}
@media(max-width:999px){.nz-maan-pagina .nz-maan-hero{grid-template-columns:minmax(0,1fr) auto;gap:20px 32px}.nz-maan-pagina .nz-maan-visueel{padding-right:0}.nz-maan-pagina #nz-maan-schijf{width:220px;height:220px}}
@media(max-width:959px){.nz-maan-pagina #nz-maan-fasen{grid-template-columns:repeat(2,minmax(0,1fr))}.nz-maan-pagina #nz-maan-fasen li{flex-direction:row;align-items:center;gap:14px;padding:16px 18px;border-right:0;border-bottom:1px solid var(--rule)}.nz-maan-pagina #nz-maan-fasen li:nth-child(odd){padding-left:0;border-right:1px solid var(--rule)}.nz-maan-pagina #nz-maan-fasen li:nth-child(even){padding-right:0}.nz-maan-pagina #nz-maan-fasen li:nth-last-child(-n+2){border-bottom:0}.nz-maan-pagina .nz-maan-beeld{width:40px;height:40px}}
@media(max-width:699px){.nz-maan-pagina .nz-maan-hero{grid-template-columns:minmax(0,1fr);gap:22px;padding:20px 0 26px}.nz-maan-pagina .nz-maan .groot{margin-bottom:12px}.nz-maan-pagina .nz-maan-visueel{justify-self:center;padding:4px 0 0}.nz-maan-pagina #nz-maan-schijf{width:184px;height:184px}}
@media(max-width:599px){main.nz-maan-pagina{padding:10px 16px 32px}.nz-maan-pagina #nz-maan-fasen{grid-template-columns:minmax(0,1fr)}.nz-maan-pagina #nz-maan-fasen li,.nz-maan-pagina #nz-maan-fasen li:nth-child(odd),.nz-maan-pagina #nz-maan-fasen li:nth-child(even),.nz-maan-pagina #nz-maan-fasen li:first-child,.nz-maan-pagina #nz-maan-fasen li:last-child{flex-direction:row;align-items:center;gap:14px;padding:13px 0;border-right:0;border-bottom:1px solid var(--rule)}.nz-maan-pagina #nz-maan-fasen li:last-child{border-bottom:0}.nz-maan-pagina .nz-maan-beeld{width:36px;height:36px}.nz-maan-pagina .nz-fase-komma{font-size:inherit;line-height:inherit}.nz-maan-pagina .nz-fase-tijd{display:inline;margin-top:0}}
/* F-01: smalle schermen tonen elk tijdstip op een eigen regel (flexkolom). De vertaallaag laat bij ?taal=en een losse harde spatie als tekstnode staan; in een
   flexkolom zou die een eigen lege regel vormen. Alleen wanneer het blok tijdsregels (spans) bevat krijgt de container lettergrootte 0, zodat die losse tekstnode
   geen hoogte heeft; de tijdsregels erven hun gewone lettergrootte terug. Een blok met alleen tekst (de poolzin "De maan komt vandaag niet op…" of de laadtekst)
   blijft ongewijzigd. Zonder :has()-ondersteuning blijft het eerdere gedrag bestaan. */
@media(max-width:380px){.nz-maan-merk{font-size:14px}.nz-maan-thema button{min-width:43px;padding:7px}.nz-maan-pagina #nz-maan-tijden{display:flex;flex-direction:column;align-items:flex-start;gap:2px}.nz-maan-pagina #nz-maan-tijden .tijd-sep{display:none}.nz-maan-pagina #nz-maan-tijden:has(>span){gap:0;font-size:0;line-height:0}.nz-maan-pagina #nz-maan-tijden:has(>span)>span:not(.tijd-sep){font-size:1.03125rem;line-height:1.55}.nz-maan-pagina #nz-maan-tijden:has(>span)>span:not(.tijd-sep)+.tijd-sep+span{margin-top:2px}}
@media(max-width:360px){.nz-maan-pagina>h1{font-size:2rem}.nz-maan-pagina .nz-maan .groot{font-size:1.625rem}.nz-maan-pagina #nz-maan-schijf{width:160px;height:160px}}

/* Landmarks staan buiten de hoofdinhoud, maar behouden dezelfde contentbreedte: die van .kaart.breed (1080px met
   clamp(22px,4.5vw,48px) binnenmarge en 1px rand), want die regel wint van main.nz-maan-pagina. */
header.nz-maan-bovenbalk{max-width:1140px;margin:0 auto 18px;padding:18px clamp(20px,4vw,48px);background:var(--sheet);border:1px solid var(--rule)}
footer.nz-maan-footer{width:calc(min(100%,1080px) - 2*(clamp(22px,4.5vw,48px) + 1px));margin:12px auto 0;padding:14px 0 0;border-top:1px solid var(--rule)}
.nz-maan-footer nav{display:flex;gap:4px 24px;align-items:center;flex-wrap:wrap}
.nz-maan-footer a{display:inline-flex;align-items:center;min-height:44px;font-size:.875rem;color:var(--ink-70);text-underline-offset:3px}
.nz-maan-footer a:hover{color:var(--ink)}
.nz-maan-footer a:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
@media(max-width:599px){header.nz-maan-bovenbalk{padding:14px 16px;margin-bottom:14px}footer.nz-maan-footer{padding-top:12px}}
`;

function kop({ titel, beschrijving, canonical, extra = "", breed = false, paginaClass = "" }) {
  const maanHeader = paginaClass === "nz-maan-pagina" ? `<header class="nz-maan-bovenbalk">
<a class="nz-maan-merk" href="/" translate="no">watishetweer.nl</a>
<nav aria-label="Navigatie"><a href="/">Het weer</a><a href="${BASIS}">Sterren kijken</a></nav>
<div class="nz-maan-thema" role="group" aria-label="Weergave"><button type="button" data-maan-thema="licht" aria-pressed="false">Licht</button><button type="button" data-maan-thema="auto" aria-pressed="false">Auto</button><button type="button" data-maan-thema="donker" aria-pressed="false">Donker</button></div>
</header>` : "";
  const structured = [
    { "@context": "https://schema.org", "@type": "WebSite", name: SEO.siteName, url: SEO.canonical },
    { "@context": "https://schema.org", "@type": "WebPage", name: titel, url: canonical, isPartOf: { "@type": "WebSite", name: SEO.siteName, url: SEO.canonical } }
  ];
  return `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titel)} | watishetweer.nl</title>
<meta name="description" content="${esc(beschrijving)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${canonical}">
<link rel="icon" href="/icon-192.png" sizes="192x192" type="image/png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SEO.siteName)}">
<meta property="og:title" content="${esc(titel)}">
<meta property="og:description" content="${esc(beschrijving)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SHARE_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F4F5F3">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.open-meteo.com; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<script type="application/ld+json">${jsonInHtml(structured)}</script>
${THEMA_SCRIPT}
${STIJL.replace("</style>", EXTRA_STIJL + "</style>")}
${extra}</head>
<body${paginaClass === "nz-maan-pagina" ? ' class="nz-maan-body"' : ""}>${maanHeader}<main class="kaart${breed ? " breed" : ""}${paginaClass ? " " + esc(paginaClass) : ""}">
`;
}
function staart(config, kern) {
  const maanFooter = config.soort === "maan" ? `<footer class="nz-maan-footer"><nav aria-label="Informatie"><a href="/over/">Over deze site</a><a href="/privacy.html">Privacy &amp; gegevens</a><a href="/">Terug naar het weer</a></nav></footer>` : "";
  return `</main>${maanFooter}
<script type="application/json" id="nz-config">${jsonInHtml(config)}</script>
<script>
${kern}
${RUNTIME_BRON}
</script>
</body>
</html>
`;
}

const BRONNEN = `<p class="klein">Bronnen: de verwachting komt van het weermodel via <a href="https://open-meteo.com" rel="noopener">Open-Meteo</a>; de lichtvervuiling is geschat uit de RIVM-kaart "Berekende hemelhelderheid in de nacht, zonder bewolking" (2015); de ligging van de parken komt uit <a href="https://www.wikidata.org" rel="noopener">Wikidata</a>. Meer over de schatting staat op <a href="/over/#lichtvervuiling">Over deze site</a>.</p>`;
const SCORE_UITLEG = `<h2>Hoe de indicatie werkt</h2>
<p>De indicatie van 0 tot 10 is precies die van het blok Nachtzicht op watishetweer.nl, voor de rest van de nacht vanaf nu. Ze telt vooral de bewolking, en trekt er punten af voor slecht zicht, mist, neerslag, hoge luchtvochtigheid, kans op dauw, harde windstoten en maanlicht. Hoe hoger de maan staat en hoe voller hij is, hoe meer hij meetelt.</p>
<p>Het kijkvenster is het langste aaneengesloten stuk van minstens twee uur met weinig bewolking (minder dan 35%), goed zicht, geen neerslag of mist en weinig maanlicht. Voor nachten verder vooruit staat er een dagdeel in plaats van kloktijden, omdat die verwachting nog onzeker is. Lichtvervuiling zit niet in de indicatie, want die verandert niet per nacht.</p>`;

/* Uitsluitend brongeverifieerde bezoekersinformatie voor dit ene park. Andere parkpagina's blijven HTML-identiek. */
function parkVerdieping(p) {
  if(p.slug!=="lauwersmeer")return "";
  return `<h2>Waar kun je sterren kijken in Nationaal Park Lauwersmeer?</h2>\n<p>Nationaal Park Lauwersmeer is sinds oktober 2016 officieel erkend als Dark Sky Park. Bij helder weer en weinig storende verlichting kun je er veel sterren zien en soms ook de Melkweg. De parkorganisatie noemt drie geschikte plekken: Activiteitencentrum Lauwersnest, hemelplatform Achter de Zwarten bij Suyderoogh en hemelplatform Vlinderbalg aan de Strandweg.</p>\n<p>Op de wegen en paden gelden volgens de parkorganisatie 's nachts in beginsel dezelfde toegangsregels als overdag; militair oefenterrein Marnewaard is uitgezonderd. Controleer vóór je bezoek de actuele informatie van het park en blijf op toegankelijke routes. De verwachting en lichtvervuilingsklasse hierboven gelden voor een representatief punt in het park; plaatselijke omstandigheden kunnen afwijken.</p>\n<p class="klein">Bron: <a href="https://www.np-lauwersmeer.nl/het-lauwersmeer/dark-sky-park/" rel="noopener" translate="no">Nationaal Park Lauwersmeer</a>.</p>\n`;
}

function parkPagina(p, kern) {
  const canonical = parkUrl(p);
  const titel = `Sterren kijken in ${p.naam}`;
  const beschrijving = `Kun je vannacht sterren zien in ${p.naam}? Indicatie per nacht met de beste periode, bewolking per uur, de maan en de lichtvervuiling.`;
  const weerUrl = "/?" + new URLSearchParams({ lat: p.lat.toFixed(3), lon: p.lon.toFixed(3), plaats: p.kort, land: "NL" }).toString();
  return kop({ titel, beschrijving, canonical }) + `<p class="nz-terug"><a href="${BASIS}">← Alle Nationale Parken</a></p>
<h1 class="nz-park-kop">${esc(titel)}</h1>
<p>Kun je vannacht sterren zien in ${esc(p.naam)}? Hieronder staat per nacht hoe goed het zicht op de sterrenhemel naar verwachting is, met de beste periode om te kijken.</p>
<section id="nz-vannacht" aria-live="polite" hidden></section>
<p id="nz-status" class="klein">De verwachting wordt geladen.</p>
<p class="nz-licht">Lichtvervuiling: <b>${esc(p.licht.naam)}</b> (geschat). <span class="klein">Voor een heldere, maanloze nacht, rond het midden van het park; waar je precies staat maakt uit.</span> ${esc(p.licht.tekst)}</p>
<section id="nz-nachten" aria-label="Komende nachten" hidden></section>
<p id="nz-bijgewerkt" class="klein" hidden></p>
<p><a href="${esc(weerUrl)}">Het weer per uur voor deze plek</a></p>
${parkVerdieping(p)}${SCORE_UITLEG}
${BRONNEN}
` + staart({ soort: "park", tz: TIJDZONE, park: { slug: p.slug, lat: p.lat, lon: p.lon } }, kern);
}

/* Alleen op het overzicht (P26): de uitklapbare parkrijen, de kolom Parktoegang en de uitleg van de drie begrippen.
   Vaste parkgegevens (lichtvervuiling, toegang) staan vóór de weerkolommen Vannacht en Beste periode. */
const OVERZICHT_STIJL = `<style>
.nz-verschil{margin:14px 0 18px;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.nz-verschil summary,.nz-uitklap{-webkit-tap-highlight-color:transparent}
.nz-verschil summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:6px 0;list-style:none;cursor:pointer;font-size:15px;font-weight:600;line-height:1.35;color:var(--ink)}
.nz-verschil summary::-webkit-details-marker{display:none}
.nz-verschil summary::after,.nz-uitklap::before{content:"";flex:none;width:7px;height:7px;border-right:1.5px solid var(--ink-70);border-bottom:1.5px solid var(--ink-70);transform:translateY(-2px) rotate(45deg)}
.nz-verschil summary::after{margin-right:4px}
.nz-verschil[open] summary::after,.nz-uitklap[aria-expanded="true"]::before{transform:translateY(2px) rotate(-135deg)}
.nz-verschil summary:focus-visible,.nz-uitklap:focus-visible{outline:2px solid var(--ink);outline-offset:-2px}
.nz-verschil dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 32px;margin:4px 0 0}
.nz-verschil dt,.nz-dtoegang dt,.nz-hoog b{font-size:15px;font-weight:600;line-height:1.4;color:var(--ink)}
.nz-verschil dd,.nz-verschil p,.nz-detail dd,.nz-detail p{margin:2px 0 0;max-width:none;font-size:15px;line-height:1.5;color:var(--ink-70)}
.nz-verschil p{margin:10px 0 16px}
.nz-uitklap{display:flex;align-items:center;justify-content:center;width:44px;height:42px;margin:0 0 0 -14px;padding:0;background:transparent;border:0;border-radius:0;cursor:pointer}
.nz-tabel td.nz-knop,.nz-tabel thead td{width:32px;padding:0}.nz-tabel thead td{border-bottom:1px solid var(--rule)}
.nz-tabel td.nz-toegang{padding-right:14px}.nz-lbl-t{display:none}
.nz-tabel tr.nz-open th,.nz-tabel tr.nz-open td{border-bottom-color:transparent}
.nz-tabel tr.nz-detail[hidden]{display:none}
.nz-tabel tr.nz-detail>td{padding:2px 0 22px 32px}
.nz-feitjes,.nz-dtoegang dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 32px;margin:0}
.nz-feitjes dt{font-size:14px;font-weight:500;color:var(--muted)}
.nz-feitjes .nz-waarde{margin:0;color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}.nz-feitjes .nz-waarde::first-letter{text-transform:uppercase}
.nz-tabel .nz-hoog{margin:16px 0 0;padding:0 0 0 14px;border-left:2px solid var(--ink)}
.nz-dtoegang .nz-breed{grid-column:span 2}
.nz-dtoegang{margin:16px 0 0;padding:14px 0 0;border-top:1px solid var(--rule)}
.nz-tabel .nz-dtoegang .klein{margin:12px 0 0;font-size:14px}
.nz-tabel .nz-naarpark{margin:14px 0 0}
/* Vijf kolommen naast elkaar: alles behalve de periode krijgt precies zijn eigen breedte, de periode de rest. */
@media(min-width:768px){.nz-tabel thead th:not(:last-child),.nz-tabel thead th.nz-licht-kol{width:1%}.nz-tabel tbody th,.nz-tabel td.nz-toegang,.nz-tabel td.nz-licht-kol{white-space:nowrap}.nz-tabel tbody td.nz-venster{padding-right:0}.nz-tabel tbody td.nz-geen{padding-top:10px;font-size:14px}.nz-tabel .nz-meter{width:36px}}
@media (pointer:coarse){.nz-tabel .nz-naarpark a,.nz-dtoegang .klein a,.nz-tabel .nz-route{display:inline-flex;align-items:center;min-height:44px}}
/* Tablet: lichtvervuiling onder de parknaam en de meter onder de score, zodat geen rij uitloopt. */
@media(min-width:768px) and (max-width:1023px){.nz-tabel thead th.nz-licht-kol,.nz-tabel td.nz-licht-kol{display:none}.nz-licht-mob{display:block}.nz-tabel tbody th,.nz-tabel td.nz-toegang{white-space:normal}.nz-tabel td.nz-toegang{min-width:112px}.nz-tabel .nz-licht-mob{white-space:nowrap}.nz-tabel .nz-n .nz-w{display:block}.nz-tabel .nz-n .nz-w .nz-meter{width:100%;margin-top:5px}}
/* Telefoon: naam en score, de periode, en dan de parktoegang met rechts de uitklapknop (44px, over de regels heen). */
@media(max-width:767px){
.nz-verschil dl,.nz-feitjes,.nz-dtoegang dl{grid-template-columns:minmax(0,1fr);gap:10px}.nz-dtoegang .nz-breed{grid-column:auto}.nz-verschil dl{gap:2px}.nz-verschil dd{margin-bottom:8px}
.nz-tabel tbody tr[data-park]{gap:2px 12px;padding:7px 0}.nz-tabel .nz-licht-mob{line-height:1.4}
.nz-tabel tbody td.nz-venster{line-height:1.4}
.nz-tabel tbody td.nz-toegang{grid-column:1/-1;grid-row:3;display:flex;align-items:baseline;gap:12px;padding:0 44px 0 0;line-height:1.4;color:var(--ink)}
.nz-tabel tbody td.nz-knop{grid-column:2;grid-row:3;justify-self:end;align-self:end;width:44px;height:0;position:relative;z-index:1}
.nz-uitklap{position:absolute;right:-13px;bottom:-12px;height:44px;margin:0}
.nz-lbl-t{display:inline-block;flex:none;min-width:92px;font-size:13px;color:var(--muted)}
.nz-tabel tr.nz-open{border-bottom-color:transparent}
.nz-tabel tr.nz-detail{display:block;padding:0;border-bottom:1px solid var(--rule)}.nz-tabel tbody tr.nz-detail>td{display:block;padding:4px 0 18px}
}
/* Heel smal (320 px): iets meer breedte voor de waarden, zodat een lange reden op twee regels past. */
@media(max-width:359px){.nz-tabel tbody td.nz-venster,.nz-tabel tbody td.nz-toegang{gap:8px}.nz-tabel td.nz-venster .nz-lbl,.nz-tabel .nz-lbl-t{min-width:82px}.nz-tabel tbody td.nz-toegang{padding-right:26px}}
</style>
<noscript><style>.nz-tabel tr.nz-detail[hidden]{display:table-row}.nz-uitklap{visibility:hidden}@media(max-width:767px){.nz-tabel tr.nz-detail[hidden]{display:block}}</style></noscript>
`;

const VERSCHIL = `<details class="nz-verschil" id="nz-verschil">
<summary>Zichtscore, kijkvenster en parktoegang: wat is het verschil?</summary>
<dl>
<div><dt>Zichtscore</dt><dd>Een cijfer van 0 tot 10 voor de rest van de nacht als geheel. De bewolking telt het zwaarst; ook zicht, mist, neerslag, vocht, wind en maanlicht tellen mee. Lichtvervuiling en parktoegang tellen niet mee in de zichtscore.</dd></div>
<div><dt>Kijkvenster</dt><dd>De beste periode: minstens twee uur achter elkaar met weinig bewolking, goed zicht, droog weer en weinig maanlicht.</dd></div>
<div><dt>Parktoegang</dt><dd>De bezoekregels van de beheerder, los van het weer. Een hoge score of een kijkvenster is geen toestemming om een gebied of parkeerplaats te betreden. In de tabel betekent "Overdag": van zonsopgang tot zonsondergang.</dd></div>
</dl>
<p>Een park kan dus een hoge score hebben zonder kijkvenster. Dat gebeurt als de nacht gemiddeld goed is, maar bijvoorbeeld wolken of maanlicht de goede uren steeds onderbreken.</p>
</details>
<script>if(window.matchMedia&&matchMedia("(min-width:768px)").matches)document.getElementById("nz-verschil").open=true;</script>`;

/* Lichtvervuiling alleen zegt niet of de Melkweg vannacht te zien is. In het uitklapdeel staat de zin naast de score van
   vannacht, dus daar noemt iedere Melkwegzin zelf de voorwaarde. */
const LICHT_IN_DETAIL = {
  "laag": "Weinig kunstlicht. Bij een heldere, donkere en maanloze nacht kan de Melkweg goed te zien zijn.",
  "laag tot matig": "Bij een heldere, donkere en maanloze nacht kan de Melkweg zwak tot goed te zien zijn.",
  "matig": "Ook bij een heldere, donkere en maanloze nacht is de Melkweg zwak of niet te zien."
};
/* Het uitklapdeel van één park. De runtime vult alleen de waarden van vannacht; licht en toegang staan vast in de HTML
   en blijven dus leesbaar als de verwachting ontbreekt. */
function parkDetail(p) {
  const t = PARKTOEGANG[p.slug];
  if (!t) throw new Error(`Nachtzicht: parktoegang ontbreekt voor ${p.slug} (scripts/parktoegang.config.js).`);
  const bronnen = t.bronnen.map(([naam, url]) => `<a href="${esc(url)}" rel="noopener" translate="no">${esc(naam)}</a>`).join(" · ");
  /* Gewone link: er gaat pas iets naar Google als de bezoeker hem opent. */
  const [startNaam, startAdres] = t.startpunt, route = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(startNaam.replace(/, start .*$/, "") + ", " + startAdres);
  return `<tr class="nz-detail" id="nz-d-${p.slug}" hidden><td colspan="6">
<dl class="nz-feitjes">
<div><dt>Zichtscore vannacht</dt><dd class="nz-waarde nz-d-score">…</dd><dd>Voor de rest van de nacht als geheel.</dd></div>
<div><dt>Kijkvenster vannacht</dt><dd class="nz-waarde nz-d-venster">…</dd><dd>Minstens twee uur achter elkaar goed.</dd></div>
<div><dt>Lichtvervuiling</dt><dd class="nz-waarde">${esc(p.licht.naam)}</dd><dd>${esc(LICHT_IN_DETAIL[p.licht.naam] || p.licht.tekst)}</dd></div>
</dl>
<div class="nz-hoog" hidden></div>
<div class="nz-dtoegang">
<dl>
<div class="nz-breed"><dt>Parktoegang</dt><dd>${esc(t.tekst)}</dd></div>
<div><dt>Openingstijden park</dt><dd>${esc(t.open)}</dd></div>
<div><dt>Adres en route</dt><dd translate="no">${esc(startNaam)}<br>${esc(startAdres)}</dd><dd><a class="nz-route" href="${esc(route)}" rel="noopener noreferrer">Plan je route in Google Maps</a></dd></div>
<div><dt>Parkeren</dt><dd>${esc(t.parkeren)}</dd></div>
<div><dt>Let op</dt><dd>${esc(t.letOp)}</dd></div>
</dl>
<p class="klein"><span>Borden ter plaatse en tijdelijke afsluitingen gaan altijd voor.</span> <span>Het adres is een officieel startpunt, niet per se een kijkplek.</span> <span>Gecontroleerd op ${esc(GECONTROLEERD)}.</span> <span>Bron:</span> ${bronnen}</p>
</div>
<p class="nz-naarpark"><a href="${BASIS}${p.slug}/">Komende nachten en bewolking per uur</a></p>
</td></tr>`;
}

function overzichtPagina(parken, kern) {
  const canonical = `https://watishetweer.nl${BASIS}`;
  const titel = "Sterren kijken in Nederland: nationale parken";
  const beschrijving = "Vergelijk de geschatte lichtvervuiling en de omstandigheden voor vannacht in geselecteerde Nederlandse nationale parken.";
  const rijen = parken.map((p, i) => `<tr data-park="${p.slug}"${i > 0 && parken[i - 1].licht.naam !== p.licht.naam ? ' class="nz-groep"' : ""}><td class="nz-knop"><button type="button" class="nz-uitklap" aria-expanded="false" aria-controls="nz-d-${p.slug}" aria-label="Details van ${esc(p.kort)}"></button></td><th scope="row"><a href="${BASIS}${p.slug}/" translate="no">${esc(p.kort)}</a><span class="nz-licht-mob">Lichtvervuiling ${esc(p.licht.naam)}</span></th><td class="nz-licht-kol">${esc(p.licht.naam)}</td><td class="nz-toegang"><span class="nz-lbl-t">Parktoegang</span>${esc((PARKTOEGANG[p.slug] || {}).kort)}</td><td class="nz-n"><span class="nz-lbl">Vannacht</span><span class="nz-w">…</span></td><td class="nz-venster"><span class="nz-lbl" aria-hidden="true">Beste periode</span><span class="nz-w">…</span></td></tr>
${parkDetail(p)}`).join("\n");
  return kop({ titel, beschrijving, canonical, breed: true, extra: OVERZICHT_STIJL }) + `<p class="nz-terug"><a href="/">← Terug naar het weer</a></p>
<h1>Sterren kijken in Nederland</h1>
<p>Vergelijk de lichtvervuiling en de verwachte omstandigheden voor vannacht in ${parken.length} geselecteerde nationale parken. De parken zijn gegroepeerd op geschatte lichtvervuiling, van laag naar hoog. Binnen iedere categorie staan ze op alfabetische volgorde. Kies een parknaam voor de komende nachten en de bewolking per uur, of klap het park uit voor uitleg en parktoegang. De beste parken in de samenvatting zijn gekozen op kijkomstandigheden, niet op lichtvervuiling of parktoegang. Controleer de parktoegang vóór vertrek.</p>
<div class="nz-antwoordkader">
<p id="nz-antwoord" class="nz-antwoord" aria-live="polite" hidden></p>
<p id="nz-status" class="klein">De verwachting voor vannacht wordt geladen.</p>
</div>
${VERSCHIL}
<div class="nz-tabel"><table>
<thead><tr><td></td><th scope="col">Park</th><th scope="col" class="nz-licht-kol">Lichtvervuiling</th><th scope="col">Parktoegang</th><th scope="col">Vannacht</th><th scope="col">Beste periode</th></tr></thead>
<tbody>
${rijen}
</tbody></table></div>
<p id="nz-bijgewerkt" class="klein" hidden></p>
<p>De maan bepaalt mee hoeveel sterren je ziet. Fase, op- en ondergang en de volgende volle maan staan op <a href="${MAAN}">De maan vandaag</a>.</p>
<h2>Hoe donker is het?</h2>
<p>De lichtvervuiling is een grove schatting voor een heldere, maanloze nacht, uit de RIVM-kaart van de hemelhelderheid. <b>Laag</b>: weinig kunstlicht, de Melkweg is goed te zien. <b>Matig</b>: de Melkweg is zwak of niet te zien. Bij twijfel tussen twee klassen staan ze allebei genoemd. Parken aan de landsgrens ontbreken in dit overzicht: de kaart kent het licht uit het buitenland niet, waardoor de schatting daar te donker zou uitvallen.</p>
${SCORE_UITLEG}
${BRONNEN}
` + staart({ soort: "overzicht", tz: TIJDZONE, parken: parken.map(p => ({ slug: p.slug, lat: p.lat, lon: p.lon })) }, kern);
}

const MAAN_THEME_SCRIPT="<script>\n(()=>{\"use strict\";\n  const buttons=[...document.querySelectorAll(\"[data-maan-thema]\")];\n  const lees=(opslag,sleutel)=>{try{const raw=opslag.getItem(sleutel);return raw==null?null:JSON.parse(raw);}catch(e){return null;}};\n  const sessie=lees(sessionStorage,\"weerbriefing.thema.sessie\");\n  const lokaal=lees(localStorage,\"weerbriefing.thema\");\n  let keuze=[\"auto\",\"licht\",\"donker\"].includes(sessie)?sessie:[\"licht\",\"donker\"].includes(lokaal)?lokaal:\"auto\";\n  for(const button of buttons){\n    const modus=button.getAttribute(\"data-maan-thema\");\n    button.setAttribute(\"aria-pressed\",String(modus===keuze));\n    button.addEventListener(\"click\",()=>{\n      if(modus===keuze)return;\n      try{sessionStorage.setItem(\"weerbriefing.thema.sessie\",JSON.stringify(modus));location.reload();}\n      catch(e){\n        keuze=modus;\n        const dark=modus===\"donker\"||(modus===\"auto\"&&matchMedia(\"(prefers-color-scheme: dark)\").matches);\n        document.documentElement.setAttribute(\"data-thema\",dark?\"donker\":\"licht\");\n        for(const k of buttons)k.setAttribute(\"aria-pressed\",String(k===button));\n      }\n    });\n  }\n})();\n</script>";

function maanPagina(kern, nuMs) {
  const canonical = `https://watishetweer.nl${MAAN}`;
  const titel = "De maan vandaag: fase, opkomst en ondergang";
  const beschrijving = "Welke maanfase is het vandaag, hoeveel procent is de maan verlicht en wanneer komt hij op en gaat hij onder? Met de datums van de volgende nieuwe en volle maan.";
  const K = laadKern();
  const m = K.maanOverzicht(nuMs, MAAN_REFERENTIE.lat, MAAN_REFERENTIE.lon, TIJDZONE);
  const naam = m.naam.charAt(0).toUpperCase() + m.naam.slice(1) + ", " + Math.round(m.ill * 100) + "% verlicht";
  /* Zonder JavaScript alleen een duidelijk gedateerde momentopname; geen verouderde tijden als "vandaag". */
  const berekendOp = new Date(nuMs).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const tijdenMoment = K.maanTijdenOpVolgorde(m).map(e => e.type + " " + e.tijd).join(", ") || "geen opkomst of ondergang op deze dag";
  const fasenMoment = m.fasen.map(f => `<li>${esc(f.naam.charAt(0).toUpperCase() + f.naam.slice(1))}: ${esc(f.datum)}, ${esc(f.tijd)} uur</li>`).join("");
  return kop({ titel, beschrijving, canonical, breed: true, paginaClass: "nz-maan-pagina" }) + `<p class="nz-terug"><a href="/">← Terug naar het weer</a></p>
<h1>De maan vandaag</h1>
<div class="nz-maan-raster">
<div class="nz-maan nz-maan-hero"><div class="nz-maan-gegevens" aria-live="polite">
<p class="nz-maan-wanneer" id="nz-maan-wanneer">Berekend voor <span translate="no">${esc(MAAN_REFERENTIE.naam)}</span></p>
<p class="groot nz-maan-naam" id="nz-maan-naam">${esc(naam)}</p>
<p class="nz-maan-tijden" id="nz-maan-tijden">De maanopkomst en maanondergang worden bij het openen berekend.</p>
<noscript><p class="klein">Zonder JavaScript is dit een momentopname van ${esc(berekendOp)}. Voor De Bilt op ${esc(m.datum)}: ${esc(tijdenMoment)}. De stand en tijden worden niet automatisch bijgewerkt.</p></noscript>
</div><div class="nz-maan-visueel"><span id="nz-maan-schijf"></span></div></div>
<section class="nz-fasen-sectie">
<h2>De komende fasen</h2>
<ul id="nz-maan-fasen"></ul>
<noscript><p class="klein">De volgende hoofdfasen volgens deze momentopname (Nederlandse tijd):</p><ul>${fasenMoment}</ul></noscript>
</section>
</div>
<p class="nz-maan-inleiding">Hoe staat de maan vandaag? Hierboven zie je de actuele maanfase, hoeveel procent van de maan verlicht is en de berekende op- en ondergang. Maanlicht kan zwakke sterren en de Melkweg moeilijker zichtbaar maken; voor sterrenkijken zijn ook bewolking en lichtvervuiling belangrijk.</p>
<p class="nz-maan-tijdregel">Berekende tijden in <span id="nz-maan-tijdzone">Nederlandse tijd</span>. Op- en ondergang gelden voor <span id="nz-maan-plaats" translate="no">${esc(MAAN_REFERENTIE.naam)}</span><span id="nz-maan-elders">; de tijden kunnen per plaats en datum verschillen</span>. Kies je in de app een plaats, dan gelden ze voor die plaats.</p>
<details class="nz-maan-uitleg"><summary>Over de berekening en de afbeelding</summary><p>De momenten van de fasen zijn berekend volgens Meeus (Astronomical Algorithms). Het percentage en de fasen gelden overal op aarde. De maan staat getekend zoals je hem vanuit <span id="nz-maan-standplaats" translate="no">${esc(MAAN_REFERENTIE.naam)}</span> ziet: nu, of anders op het eerstvolgende moment dat hij in het donker boven de horizon staat. Op het zuidelijk halfrond staat hij ondersteboven en rond de evenaar ligt een sikkel op zijn kant. Maanfoto: NASA's Scientific Visualization Studio.</p></details>
<section class="nz-sterren-sectie">
<h2>Sterren kijken</h2>
<p>Waar het donker is en hoe de komende nachten worden, staat op <a href="${BASIS}">Sterren kijken in Nederland</a>.</p>
</section>
` + MAAN_THEME_SCRIPT + staart({ soort: "maan", tz: TIJDZONE, referentie: MAAN_REFERENTIE }, kern);
}

function voegToeAanSitemap(urls) {
  const pad = path.join(OUT, "sitemap.xml");
  let xml = fs.readFileSync(pad, "utf8");
  if (xml.split("</urlset>").length !== 2) throw new Error("Sitemap verwacht exact één </urlset>.");
  for (const url of urls) {
    const loc = `<loc>${url}</loc>`;
    if (xml.includes(loc)) throw new Error(`Sitemap bevat ${url} al.`);
    xml = xml.replace("</urlset>", `  <url>\n    ${loc}\n  </url>\n</urlset>`);
  }
  fs.writeFileSync(pad, xml, "utf8");
}

function schrijf(rel, html) {
  const dir = path.join(OUT, rel);
  if (fs.existsSync(path.join(dir, "index.html"))) throw new Error(`public/${rel}/index.html bestaat al; Nachtzicht botst met een bestaande route.`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");
}

function main() {
  if (!fs.existsSync(path.join(OUT, "sitemap.xml"))) throw new Error("public/sitemap.xml ontbreekt; draai eerst de plaatsgenerator.");
  const kern = kernBron();
  const parken = parkenMetLicht();
  if (parken.length < 10) throw new Error(`Nachtzicht: te weinig parken met een volledige lichtkaart (${parken.length}).`);
  schrijf(BASIS.slice(1, -1), overzichtPagina(parken, kern));
  for (const p of parken) schrijf(BASIS.slice(1) + p.slug, parkPagina(p, kern));
  schrijf(MAAN.slice(1, -1), maanPagina(kern, Date.now()));
  voegToeAanSitemap([`https://watishetweer.nl${BASIS}`, ...parken.map(parkUrl), `https://watishetweer.nl${MAAN}`]);
  const versie = vernieuwServiceworkerCache(OUT, "nachtzicht");
  console.log(`Nachtzicht-pagina's gegenereerd: ${BASIS}, ${parken.length} parken (${PARKEN.length - parken.length} overgeslagen aan de landsgrens), ${MAAN}; sitemap bijgewerkt; cache ${versie}.`);
}

if (require.main === module) main();
module.exports = { parkenMetLicht, lichtVoorPark, parkPagina, overzichtPagina, maanPagina, LICHT_KLASSEN };

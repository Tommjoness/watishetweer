"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const lees = p => fs.readFileSync(path.join(root, p), "utf8");

const pkg = JSON.parse(lees("package.json"));
assert.strictEqual(pkg.scripts["build:cloudflare"], "npm run build && node scripts/cloudflare-output.js");
assert.ok(pkg.scripts.postbuild.includes("scripts/platform-output-cleanup.js"));
assert.ok(pkg.scripts["test:prebuild"].includes("scripts/cloudflare-readiness.test.js"));
assert.ok(!fs.existsSync(path.join(root, "vercel.json")), "vercel.json hoort niet meer in de Cloudflare-only repository");
const buildWeather=lees("build-weather.js");
for(const platformMap of ["cloudflare","functions"]){
  assert.ok(buildWeather.includes(`\"${platformMap}\"`),`${platformMap}/ moet buiten het statische public-artifact blijven`);
}

const wrangler = JSON.parse(lees("wrangler.jsonc"));
assert.strictEqual(wrangler.name, "watishetweer");
assert.strictEqual(wrangler.pages_build_output_dir, "./public");
assert.ok(wrangler.compatibility_date >= "2026-08-04", "Node-compatibele Workers-runtime vereist");

for (const naam of ["forecast", "neerslag", "plaatsnaam", "waarschuwingen"]) {
  const bron = lees(`api/${naam}.mjs`);
  const wrapper = lees(`functions/api/${naam}.js`);
  assert.ok(bron.includes("Cloudflare-CDN-Cache-Control"), `${naam} mist Cloudflare CDN-cachecontract`);
  assert.ok(!bron.includes("Vercel-CDN-Cache-Control"), `${naam} bevat nog Vercel-cachelogica`);
  assert.ok(wrapper.includes(`../../api/${naam}.mjs`));
  if (naam === "forecast") assert.ok(wrapper.includes("context.env"), "WeatherAPI-key moet uitsluitend via de Cloudflare-secretbinding lopen");
  if (naam === "neerslag") assert.ok(wrapper.includes("context.env"), "KNMI_WMS_API_KEY moet uitsluitend via de Cloudflare-secretbinding lopen");
  assert.ok(wrapper.includes("../../lib/cloudflare-edge-cache.mjs"));
  assert.ok(wrapper.includes("export async function onRequest(context)"));
  /* waarschuwingen krijgt de hele context mee: waitUntil laat een grote
     MeteoAlarm-landfeed na het antwoord verder downloaden. */
  /* forecast krijgt het request-ID mee, zodat een providerfout in het log aan
     de API-regel van hetzelfde verzoek hangt (verslag B4). */
  const aanroep=naam==="forecast"
    ? `metEdgeCache(context, "${naam}", (requestId) => worker.fetch(context.request, context.env, { requestId }))`
    : naam==="neerslag"
    ? `metEdgeCache(context, "${naam}", (_requestId, query) => worker.fetch(context.request, context.env, query))`
    : naam==="waarschuwingen"
      ? `metEdgeCache(context, "${naam}", (requestId, query) => worker.fetch(context.request, context.env, context, query, requestId))`
      : `metEdgeCache(context, "${naam}", (_requestId, query) => worker.fetch(context.request, query))`;
  assert.ok(wrapper.includes(aanroep), `${naam}-wrapper omzeilt de veilige edge-cache of de bestaande handler`);
  assert.ok(!wrapper.includes("Vercel-CDN-Cache-Control"), `${naam}-wrapper bevat nog Vercel-vertaling`);
}

const edgeCache = lees("lib/cloudflare-edge-cache.mjs");
assert.ok(edgeCache.includes("globalThis.caches.default"));
assert.ok(edgeCache.includes("X-WIW-Edge-Cache"));
assert.ok(edgeCache.includes("cache.match(key)"));
assert.ok(edgeCache.includes("cache.put(key, kopie)"));

const middleware = lees("functions/_middleware.js");
assert.ok(middleware.includes("export async function onRequest(context)"));
assert.ok(middleware.includes("X-Content-Type-Options"));
assert.ok(middleware.includes("Content-Security-Policy"));
assert.ok(middleware.includes('new URL(context.request.url).pathname==="/sw.js"'), "middleware herkent uitsluitend de serviceworkerroute");
assert.ok(middleware.includes("context.env.ASSETS.fetch(context.request)"), "serviceworker moet de exact gebouwde Pages-asset serveren");
assert.ok(middleware.includes('headers.set("Cache-Control","public, no-store, max-age=0, must-revalidate")'), "serviceworker mist een function-level bypass- en revalidatiecontract");

const routes = JSON.parse(lees("cloudflare/_routes.json"));
assert.deepStrictEqual(routes, { version: 1, include: ["/api/*", "/sw.js"], exclude: [] });

const cloudflareHeaders = lees("cloudflare/_headers");
const headerMap = {};
for (const regel of cloudflareHeaders.split(/\r?\n/)) {
  const tekst = regel.trim();
  if (!tekst || !/^\s/.test(regel)) continue;
  const i = tekst.indexOf(":");
  assert.ok(i > 0, `Ongeldige Cloudflare-headerregel: ${tekst}`);
  headerMap[tekst.slice(0, i).toLowerCase()] = tekst.slice(i + 1).trim();
}
for (const sleutel of ["x-content-type-options", "referrer-policy", "x-frame-options", "strict-transport-security", "permissions-policy", "content-security-policy"]) {
  assert.ok(headerMap[sleutel], `Cloudflare mist security header ${sleutel}`);
  const echteNaam = cloudflareHeaders.split(/\r?\n/).map(r => r.trim()).find(r => r.toLowerCase().startsWith(`${sleutel}:`))?.split(":", 1)[0];
  assert.ok(echteNaam && middleware.toLowerCase().includes(`\"${sleutel}\"`), `Cloudflare Functions-middleware mist security header ${sleutel}`);
}

const nietGevonden = lees("cloudflare/404.html");
assert.ok(nietGevonden.includes("<meta name=\"robots\" content=\"noindex,nofollow\">"));
assert.ok(nietGevonden.includes("Pagina niet gevonden"));
assert.ok(nietGevonden.includes("href=\"/\""));
assert.ok(lees("scripts/cloudflare-output.js").includes("404.html"));

/* Interne repositorydocumentatie mag nooit via de productie-URL bereikbaar zijn:
   de build kopieert haar niet en de Cloudflare-output weigert Markdown. */
const nietPubliceren = /const NIET_PUBLICEREN=new Set\(\[([\s\S]*?)\]\);/.exec(buildWeather);
assert.ok(nietPubliceren, "build-weather.js mist de NIET_PUBLICEREN-lijst");
for (const naam of ["docs", "README.md"]) {
  assert.ok(nietPubliceren[1].includes(`"${naam}"`), `build-weather.js moet ${naam} uitsluiten van public/`);
}
assert.ok(/\|md\)\$\/i\.test\(n\)/.test(buildWeather), "build-weather.js moet Markdown op rootniveau uitsluiten");
assert.ok(lees("scripts/cloudflare-output.js").includes("Interne documentatie mag niet in public/"), "cloudflare-output.js moet Markdown en docs/ in public/ weigeren");

/* Productie krijgt pas het artifact nadat exact dezelfde build als releasekandidaat
   (Pages-preview) readiness en de volledige smoke heeft doorstaan. */
const productie = lees(".github/workflows/cloudflare-production.yml");
const plek = naam => {
  const i = productie.indexOf(`- name: ${naam}`);
  assert.ok(i >= 0, `productieworkflow mist stap: ${naam}`);
  return i;
};
const kandidaatDeploy = plek("Deploy releasekandidaat naar Cloudflare Pages preview");
const kandidaatReady = plek("Wacht tot Pages Functions van de releasekandidaat actief zijn");
const kandidaatSmoke = plek("Smoke releasekandidaat vóór productie");
const productieDeploy = plek("Deploy exact naar Cloudflare Pages production");
assert.ok(plek("Bouw Cloudflare productie-artifact") < kandidaatDeploy, "releasekandidaat gebruikt het zojuist gebouwde artifact");
assert.ok(kandidaatDeploy < kandidaatReady && kandidaatReady < kandidaatSmoke && kandidaatSmoke < productieDeploy,
  "releasekandidaat moet volledig gesmoked zijn vóórdat production wordt gedeployed");
assert.ok(/--branch=release-candidate\b/.test(productie), "releasekandidaat gaat naar een vaste preview-branch, nooit naar main");
assert.equal((productie.match(/--branch=main\b/g) || []).length, 1, "er is precies één productiedeploy");
/* Nachtelijke herbouw van dezelfde main: datumafhankelijke HTML (seizoenspagina's,
   voetlinks, /maan/) mag niet achterlopen als er een tijd niets wordt gemerged. */
assert.match(productie, /\n  schedule:\n    - cron: "15 23 \* \* \*"\n    - cron: "45 2 \* \* \*"\n    - cron: "45 5 \* \* \*"\n    - cron: "45 11 \* \* \*"\n/, "productiedeploy heeft vier geplande momenten per dag (GitHub slaat er soms een over)");
/* Van die vier deployt alleen de eerste per Nederlandse dag; push en handmatig altijd. */
assert.match(productie, /\n  deploy-production:\n    needs: herbouw\n    if: needs\.herbouw\.outputs\.nodig == 'true'\n/, "deploy-production wacht op de herbouwcontrole");
assert.ok(productie.includes('if [ "$EVENT" != schedule ]; then echo "nodig=true"'), "push en handmatig starten deployen altijd");
assert.ok(productie.includes("TZ=Europe/Amsterdam date +%F"), "de dag telt in Nederlandse tijd");
assert.ok(/\npermissions:\n  actions: read\n/.test(productie), "herbouwcontrole mag eerdere runs lezen");
assert.match(productie, /\n  push:\n    branches: \[main\]\n/, "productiedeploy blijft ook na iedere merge naar main draaien");

for (const script of ["scripts/platform-output-cleanup.js", "scripts/cloudflare-output.js", "scripts/cloudflare-preview-smoke.js", "scripts/cloudflare-edge-cache-smoke.js"]) {
  assert.ok(fs.existsSync(path.join(root, script)), `${script} ontbreekt`);
}

require("./pwa-manifest-contract.test.js");
console.log("Cloudflare-only migratiecontract klopt.");

"use strict";

const assert=require("assert");
const fs=require("fs");
const path=require("path");

const root=path.join(__dirname,"..");
const workflow=fs.readFileSync(path.join(root,".github","workflows","production-smoke.yml"),"utf8");
const smoke=fs.readFileSync(path.join(root,"scripts","production-smoke.js"),"utf8");
const wereldwijd=fs.readFileSync(path.join(root,"scripts","production-worldwide-browser.js"),"utf8");
const wereldwijdRunner=fs.readFileSync(path.join(root,"scripts","run-production-worldwide-browser.js"),"utf8");
const performance=fs.readFileSync(path.join(root,"scripts","production-live-performance-browser.js"),"utf8");
const cls=fs.readFileSync(path.join(root,"scripts","production-mobile-cls-browser.js"),"utf8");
const finalRelease=fs.readFileSync(path.join(root,"scripts","production-final-release-browser.js"),"utf8");
const sitemapContract=require("./production-sitemap-contract.js");
const {LOCATIES}=require("./seo-locations.config.js");
const {SEIZOENSPAGINAS}=require("./seizoenspagina.config.js");
const verwachtSitemapAantal=LOCATIES.length+4+SEIZOENSPAGINAS.length+require("./generate-nachtzicht.js").parkenMetLicht().length+2;

assert(/push:\s*\n\s*branches:\s*\[main\]/.test(workflow),"production-smoke moet na merges/pushes naar main draaien");
assert(/schedule:\s*\n\s*- cron: ["']\d+ \* \* \* \*["']/.test(workflow),"production-smoke moet ieder uur gepland staan");
assert(/workflow_dispatch:/.test(workflow),"production-smoke moet handmatig startbaar blijven");
/* Exacte productie-SHA in beide productiesmokes. Push en schedule: github.sha. Een handmatige run buiten main
   (toets van gewijzigde CI-bedrading vóór de merge) vereist productie_sha, en die moet exact de huidige main-head
   zijn; de smokes eisen daarna exact die SHA live. Iedere EXPECTED_SHA gebruikt precies deze uitdrukking. */
{
  const {spawnSync}=require("child_process");
  const os=require("os");
  const UITDRUKKING="EXPECTED_SHA: ${{ inputs.productie_sha || github.sha }}";
  for(const [naam,eerste,minimaal] of [["production-smoke.yml","production-contract",9],["release-recovery-production.yml","static-production-contract",4]]){
    const tekst=fs.readFileSync(path.join(root,".github","workflows",naam),"utf8");
    const regels=tekst.split("\n").filter(r=>/EXPECTED_SHA\s*:/.test(r)).map(r=>r.trim());
    assert(regels.length>=minimaal&&regels.every(r=>r===UITDRUKKING),naam+": iedere EXPECTED_SHA moet exact '"+UITDRUKKING+"' zijn: "+JSON.stringify(regels));
    assert(/\n  workflow_dispatch:\n    inputs:\n      productie_sha:\n        description: [^\n]+\n        required: false\n        type: string\n/.test(tekst),naam+": invoer productie_sha ontbreekt of is anders");
    assert.equal((tekst.match(/inputs\.productie_sha/g)||[]).length,regels.length+1,naam+": productie_sha buiten EXPECTED_SHA en de controle gebruikt");
    const jobs=tekst.split(/\n(?=  [a-z0-9-]+:\n)/).filter(j=>/^  [a-z0-9-]+:\n    /.test(j));
    const eersteJob=jobs.find(j=>j.startsWith("  "+eerste+":\n"));
    assert(eersteJob,naam+": eerste job ontbreekt");
    for(const j of jobs)if(j!==eersteJob&&/EXPECTED_SHA/.test(j))assert(new RegExp("\\n    needs: (\\[[^\\]]*\\b"+eerste+"\\b[^\\]]*\\]|"+eerste+")\\n").test(j),naam+": job "+j.split(":")[0].trim()+" draait niet na de SHA-controle");
    const iControle=eersteJob.indexOf("      - name: Controleer de verwachte productie-SHA\n"),iSmoke=eersteJob.indexOf("EXPECTED_SHA");
    assert(iControle>0&&iControle<iSmoke,naam+": de SHA-controle staat niet vóór de eerste smoke");
    const stap=eersteJob.slice(iControle).split(/\n(?=      - )/)[0];
    assert(/\n        env:\n          INVOER_SHA: \$\{\{ inputs\.productie_sha \}\}\n/.test(stap)&&!/\$\{\{[^}]*\}\}/.test(stap.slice(stap.indexOf("run: |"))),naam+": invoer niet via env of expressie in het script");
    /* Het script zelf, met een nep-git voor de main-head. */
    const script=stap.slice(stap.indexOf("run: |")+7).split("\n").map(r=>r.replace(/^          /,"")).join("\n");
    const map=fs.mkdtempSync(path.join(os.tmpdir(),"wiw-productie-sha-"));
    const MAIN="a".repeat(40),ANDER="b".repeat(40);
    fs.writeFileSync(path.join(map,"git"),`#!/bin/sh\n[ "$*" = "ls-remote origin refs/heads/main" ] || exit 9\nprintf '%s\\trefs/heads/main\\n' "$NEP_MAIN"\n`,{mode:0o755});
    const draai=(env)=>spawnSync("bash",["-e","-c",script],{encoding:"utf8",env:{PATH:map+":"+process.env.PATH,NEP_MAIN:MAIN,GITHUB_SHA:MAIN,...env}});
    const ok=(env,tekst)=>{const r=draai(env);assert.equal(r.status,0,naam+": "+tekst+" hoort te slagen: "+r.stdout+r.stderr);};
    const fout=(env,tekst,patroon)=>{const r=draai(env);assert.notEqual(r.status,0,naam+": "+tekst+" hoort te falen");assert(patroon.test(r.stdout+r.stderr),naam+": "+tekst+": "+r.stdout+r.stderr);};
    ok({GITHUB_REF:"refs/heads/main",INVOER_SHA:""},"main zonder invoer");
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:"",GITHUB_SHA:ANDER},"andere branch zonder invoer",/productie_sha verplicht/);
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:"abc"},"korte invoer",/geen volledige SHA/);
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:"A".repeat(40)},"hoofdletters",/geen volledige SHA/);
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:MAIN+"\nx"},"invoer met extra regel",/geen volledige SHA/);
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:ANDER},"oude of andere SHA",/niet de huidige main-head/);
    fout({GITHUB_REF:"refs/heads/proef",INVOER_SHA:MAIN,NEP_MAIN:""},"onbepaalde main-head",/main-head kon niet/);
    ok({GITHUB_REF:"refs/heads/proef",INVOER_SHA:MAIN},"andere branch met de huidige main-head");
    fs.rmSync(map,{recursive:true,force:true});
  }
}
assert(workflow.includes("SMOKE_REQUEST_TIMEOUT_MS:"),"workflow moet een expliciete request-timeout instellen");
assert(workflow.includes("mcr.microsoft.com/playwright:v1.62.1-noble"),"production-smoke moet een vaste browserimage gebruiken");
assert(workflow.includes("node scripts/run-production-worldwide-browser.js"),"workflow mist de wereldwijde browsermonitor-runner");
assert(wereldwijdRunner.includes('path.join(__dirname,"production-worldwide-browser.js")'),"wereldwijde runner moet de bestaande harde browsermonitor uitvoeren");
assert(wereldwijdRunner.includes("page\\.waitForResponse: Timeout \\d+ms exceeded while waiting for event"),"wereldwijde runner mag alleen de specifieke provider-response-timeout herkennen");
assert(wereldwijdRunner.includes("if(!providerResponseTimeout.test(eerste.uitvoer))process.exit(eerste.code)"),"wereldwijde runner moet iedere andere fout zonder retry laten falen");
assert(wereldwijdRunner.includes("const tweede=draai()"),"wereldwijde runner moet maximaal één gecontroleerde retry uitvoeren");
assert(workflow.includes("node scripts/production-staff-audit-browser.js"),"workflow mist de interactieve staff-auditmonitor");
assert(workflow.includes("node scripts/production-live-performance-browser.js"),"workflow mist de live Chromium/WebKit-performancemonitor");
assert(workflow.includes("node scripts/production-mobile-cls-browser.js"),"workflow mist de mobiele CLS-productiemonitor");
assert(workflow.includes("node scripts/production-final-release-browser.js"),"workflow mist de finale release-evidencebrowser");
assert(workflow.includes("node scripts/production-sitemap-contract.js"),"workflow mist het exacte live sitemapcontract");
/* Verslag B6: groen betekent ook dat park, vakantiepagina en de forecast-reserveroute
   gecontroleerd zijn; een providerstoring is een waarschuwing (bronstoring). */
assert(smoke.includes('"/nachtzicht/alde-feanen/"')&&smoke.includes('"/herfstvakantie/"'),"smoke mist de park- en vakantiepagina");
assert(smoke.includes("/api/forecast?lat=52.3508&lon=5.2647"),"smoke mist de forecast-reserveroute");
const bronModule=fs.readFileSync(path.join(root,"scripts","bronbeschikbaarheid.js"),"utf8");
assert(smoke.includes('require("./bronbeschikbaarheid.js")')&&smoke.includes("bron.samenvatting(")&&smoke.includes("::warning::Beperkte acceptatie"),"smoke moet datalevering, foutcontract en niet-uitgevoerde controle gescheiden beoordelen en een beperkte uitkomst melden");
assert(smoke.includes("GITHUB_STEP_SUMMARY")&&smoke.includes("MET BEPERKING"),"een beperkte bronuitkomst mag niet stilzwijgend als volledig geslaagd gelden");
assert(smoke.includes("e.name===\"AssertionError\")throw e")&&/throw new Error\("forecast-reserveroute/.test(bronModule),"een kapot contract van de reserveroute moet de smoke laten falen, ook al is een providerstoring toegestaan");
for(const label of ["datalevering bewezen","alleen foutcontract bewezen, geen datalevering","controle niet uitgevoerd"])assert(bronModule.includes(label),`bronbeschikbaarheid mist de uitkomst "${label}"`);

/* Iedere browsermonitor start pas nadat exact dezelfde SHA aantoonbaar live is.
   De CLS-monitor is bewust een eigen job: vijf koude loads mogen niet worden
   beïnvloed door de zware wereld-/staff-/performance-/release-evidencetests op
   dezelfde runner. */
assert(/^  production-contract:/m.test(workflow),"production-smoke mist aparte deployment/API-contractjob");
assert(/^  wereldwijd-browser:/m.test(workflow),"production-smoke mist aparte wereldwijde browserjob");
assert(/^  staff-audit-browser:/m.test(workflow),"production-smoke mist aparte staff-audit browserjob");
assert(/^  live-performance-browser:/m.test(workflow),"production-smoke mist aparte live-performancejob");
assert(/^  mobile-cls-browser:/m.test(workflow),"production-smoke mist aparte mobiele CLS-job");
assert(/^  final-release-browser:/m.test(workflow),"production-smoke mist aparte finale release-evidencejob");
assert.equal((workflow.match(/^    needs: production-contract$/gm)||[]).length,6,"alle zes browserjobs moeten pas na het exacte productiecontract starten");
assert(finalRelease.includes('"artifacts","final-release"')&&finalRelease.includes('"report.json"'),"finale releasebrowser moet evidence-artifacts en een bewijsrapport schrijven");
assert(finalRelease.includes("Kansas City")&&finalRelease.includes("Kathmandu"),"finale releasebrowser mist de twee kritieke trage locaties");
assert(finalRelease.includes("directWrongCache")&&finalRelease.includes("sameCache"),"finale releasebrowser moet verkeerde en juiste cache afzonderlijk bewijzen");
assert(finalRelease.includes('[[1920,1080],[390,844]]'),"finale releasebrowser moet 1920- en 390-screenshots maken");
assert(finalRelease.includes('["licht","donker"]'),"finale releasebrowser moet light en dark mode vastleggen");
assert(finalRelease.includes('sha:u.sha')&&finalRelease.includes('assets:u.assets'),"finale releasebrowser moet live SHA en assets in het bewijsrapport opnemen");
assert(finalRelease.includes("forecastUrlPastBijLocatie(sourceUrl,l)")&&finalRelease.includes("urlPastBijLocatie(uit.href,l)"),"finale releasebrowser moet provider- en browser-URL op gevraagde coördinaten bewaken");
assert(finalRelease.includes("assert.equal(uit.query,uit.label")&&finalRelease.includes("uit.title.startsWith(uit.label+\" · \""),"finale releasebrowser moet zichtbare locatie-identiteit intern consistent houden");
assert(!finalRelease.includes("assert.equal(uit.label,l.naam"),"finale releasebrowser mag een reverse-geocoderlabel niet als coordinate identity gebruiken");

assert(smoke.includes("AbortSignal.timeout(timeoutMs)"),"production-smoke requests moeten een harde timeout hebben");
assert(smoke.includes("const maxPogingen=opt.retry===false?1:2"),"production-smoke mag per request maximaal één retry doen");
assert(smoke.includes('redirect:"manual"'),"production-smoke moet de www-redirect zelf controleren");
{
  /* Iedere route die de smoke op build-SHA vergelijkt, moet in de wachtlus zitten;
     anders vergelijkt hij tijdens het uitrollen een route die nog oud is. */
  const routes=/const BUILD_ROUTES=\[([^\]]+)\]/.exec(smoke);
  assert(routes,"production-smoke mist de lijst met buildroutes voor de wachtlus");
  const gewacht=routes[1].split(",").map(s=>s.trim());
  const vergeleken=[...smoke.matchAll(/const (\w+)=await haal\(([^,)]+)\)[^]*?controleerBuildSha\(\1,/g)].map(m=>m[2].trim());
  assert(vergeleken.length>=3,"production-smoke vergelijkt onverwacht weinig routes op build-SHA");
  for(const route of vergeleken)assert(gewacht.includes(route),`production-smoke vergelijkt ${route} op build-SHA zonder erop te wachten`);
  assert(/resultaten\.every\(r=>r\.response\.ok&&buildSha\(r\.text\)===verwacht\)/.test(smoke),"wachtlus moet op alle buildroutes de exacte SHA eisen");
  /* Ook de informatiepagina's (één per type) horen op de verwachte SHA te staan. */
  assert(/const INFO_ROUTES=\[([^\]]+)\]\.map\(pad=>ROOT\+pad\);\s*const BUILD_ROUTES=\[[^\]]*\.\.\.INFO_ROUTES\]/.test(smoke),"buildroutes bevatten de informatiepagina's niet");
  const info=/const INFO_ROUTES=\[([^\]]+)\]/.exec(smoke)[1];
  for(const pad of ["/over/","/privacy","/herfstvakantie/","/nachtzicht/","/nachtzicht/alde-feanen/","/maan/"])assert(info.includes(`"${pad}"`),`de buildcontrole mist de informatiepagina ${pad}`);
}
assert(smoke.includes("/weer/dit-bestaat-niet/"),"production-smoke moet echte 404-semantiek bewaken");
assert(smoke.includes("/api/plaatsnaam?lat=52.3508&lon=5.2647"),"production-smoke mist plaatsnaam-API-contract");
assert(smoke.includes("/api/neerslag?lat=52.3508&lon=5.2647&land=NL"),"production-smoke mist neerslag-API-contract");
assert(smoke.includes("/api/waarschuwingen?lat=52.3508&lon=5.2647&land=NL"),"production-smoke mist waarschuwingen-API-contract");
assert(smoke.includes("item.plaatsSpecifiek===true"),"waarschuwingencontract moet plaatsgebonden filtering bewaken");

// AP-2c: behoud bestaande cadence/budget/guard en geen retry voor de classifier.
assert(workflow.includes('cron: "17 * * * *"'),"AP-2c mag de uurplanning niet wijzigen");
assert(workflow.includes('timeout-minutes: 22'),"AP-2c mag het jobbudget niet verhogen");
assert(/haal\(ROOT\+"\/api\/waarschuwingen\?[^"\n]+",\{accept:"application\/json",retry:false,timeoutMs:10000\}\)/.test(smoke),"waarschuwingssensor moet de bestaande request zonder verborgen retry gebruiken");
assert(workflow.indexOf('name: AP2c v2 upstream')<workflow.indexOf('name: Gate periodieke waarschuwingsrespons'),"D-marker moet vóór escalatiegate staan");
for(const id of ["bewaakt_monitor_start","bewaakt_monitor_afronding"])assert(workflow.includes("id: "+id),"nieuwe Node-stap moet onder Open-Meteo-bewaker vallen: "+id);
assert(workflow.includes('MONITOR_INIT_UITKOMST: ${{ steps.bewaakt_monitor_start.outcome }}'),"afronder moet de native uitkomst van de initiestap ontvangen");
for(const naam of ["observation-complete","healthy","upstream","hard","unknown"])assert.equal(workflow.split("name: AP2c v2 "+naam+"\n").length-1,1,"precies één markerstap "+naam);
assert(/name: Gate periodieke waarschuwingsrespons\n        if: always\(\)/.test(workflow),"ontbrekende afronderoutput moet fail-closed gate opleveren");

/* P35 B: de afronder stelt alleen een kandidaat voor. Herstelpublicatie vereist
   de echte slotgate en geslaagde native canarie/guard/marker-uitkomsten. */
{
  const {spawnSync}=require("node:child_process");
  const sluit=workflow.slice(workflow.indexOf("      - name: Gate periodieke waarschuwingsrespons\n"),
    workflow.indexOf("\n  wereldwijd-browser:"));
  const run=sluit.split("        run: |\n")[1]?.trimEnd();
  assert(run,"netwerkloze in-job slotgate ontbreekt");
  const env={MONITOR_AFRONDER:"success",MONITOR_CANARIE:"success",MONITOR_GUARD:"success",
    MONITOR_ROOD:"false",MONITOR_OBSERVATIE:"success",MONITOR_GEZOND:"success",
    MONITOR_RESET:"4242",GITHUB_RUN_ID:"4242",GITHUB_STEP_SUMMARY:"/dev/null"};
  const toets=wijzig=>{
    const p=spawnSync("bash",["-c",run],{env:{...env,...wijzig},encoding:"utf8"});
    assert.ifError(p.error);
    return p;
  };
  assert.match(toets({}).stdout,/responsreeks gereset/);
  const d=toets({MONITOR_RESET:"",MONITOR_GEZOND:"skipped"});
  assert.equal(d.status,0); assert.doesNotMatch(d.stdout,/gereset/);
  for(const key of ["MONITOR_AFRONDER","MONITOR_CANARIE","MONITOR_GUARD","MONITOR_OBSERVATIE","MONITOR_GEZOND"]){
    for(const state of ["","failure","skipped","cancelled","timed_out"]){
      const p=toets({[key]:state});assert.equal(p.status,1,key+" "+state);assert.doesNotMatch(p.stdout,/gereset/);
    }
  }
  for(const afwijking of [{MONITOR_ROOD:"true"},{MONITOR_ROOD:""},{MONITOR_RESET:"4241"}]){
    const p=toets(afwijking);assert.equal(p.status,1);assert.doesNotMatch(p.stdout,/gereset/);
  }
  const gezond=workflow.split("      - name: AP2c v2 healthy\n")[1].split("      - name: ")[0];
  const compleet=workflow.split("      - name: AP2c v2 observation-complete\n")[1].split("      - name: ")[0];
  for(const step of ["bewaakt_canarie","finale_bewaker","bewaakt_monitor_afronding"])
    assert(compleet.includes("steps."+step+".outcome == 'success'"),step+" moet compleet H afschermen");
  assert(gezond.includes("steps.monitor_observatie.outcome == 'success'"));
  assert(workflow.indexOf("id: finale_bewaker")<workflow.indexOf("name: AP2c v2 observation-complete"));
}

assert.equal(sitemapContract.VERWACHTE_URLS.length,verwachtSitemapAantal,`huidig sitemapcontract moet exact ${verwachtSitemapAantal} canonieke URLs bevatten`);
assert.equal(new Set(sitemapContract.VERWACHTE_URLS).size,sitemapContract.VERWACHTE_URLS.length,"verwacht sitemapcontract mag geen duplicaten bevatten");
assert(sitemapContract.VERWACHTE_URLS.includes("https://watishetweer.nl/over/"),"verwacht sitemapcontract moet /over/ bevatten");
assert(sitemapContract.VERWACHTE_URLS.includes("https://watishetweer.nl/privacy"),"verwacht sitemapcontract moet de canonieke /privacy-route bevatten");
assert(sitemapContract.VERWACHTE_URLS.includes("https://watishetweer.nl/witte-kerst/"),"verwacht sitemapcontract moet de seizoenspagina /witte-kerst/ bevatten");
for(const pad of ["/nachtzicht/","/nachtzicht/maasduinen/","/maan/"])assert(sitemapContract.VERWACHTE_URLS.includes("https://watishetweer.nl"+pad),`verwacht sitemapcontract moet de Nachtzicht-pagina ${pad} bevatten`);
const testXml=`<?xml version="1.0"?><urlset>${sitemapContract.VERWACHTE_URLS.map(url=>`<url><loc>${url}</loc></url>`).join("")}</urlset>`;
assert.deepEqual(sitemapContract.controleerSitemap(testXml),sitemapContract.VERWACHTE_URLS,"sitemapcontract moet de huidige canonieke set accepteren");
const omgekeerd=[...sitemapContract.VERWACHTE_URLS].reverse();
const omgekeerdXml=`<?xml version="1.0"?><urlset>${omgekeerd.map(url=>`<url><loc>${url}</loc></url>`).join("")}</urlset>`;
assert.deepEqual(sitemapContract.controleerSitemap(omgekeerdXml),omgekeerd,"sitemapcontract mag niet onnodig van URL-volgorde afhangen");
assert.throws(()=>sitemapContract.controleerSitemap(testXml.replace("<url><loc>https://watishetweer.nl/over/</loc></url>","")),new RegExp(`exact ${verwachtSitemapAantal}`),"sitemapcontract moet een ontbrekende /over/ afwijzen");
assert.throws(()=>sitemapContract.controleerSitemap(testXml.replace("<url><loc>https://watishetweer.nl/privacy</loc></url>","")),new RegExp(`exact ${verwachtSitemapAantal}`),"sitemapcontract moet een ontbrekende /privacy afwijzen");

const verplichteWereldmatrix=["Amsterdam","Singapore","Ushuaia","La Paz","Longyearbyen","Zuidpool","Dubai","Reykjavik","Punta Arenas","Miami","Tokio"];
for(const plek of verplichteWereldmatrix)assert(wereldwijd.includes(`naam:\"${plek}\"`),`wereldwijde monitor mist ${plek}`);
assert(wereldwijd.includes('locaties.length} locaties × mobiel/desktop'),"wereldwijde monitor moet het actuele aantal locaties rapporteren");
/* Een live bron zonder meetwaarden (Visual Crossing op de geografische Zuidpool, 13 oktober) telt als mislukte poging, niet als fixture. */
{
  const m=/const ingevuld=[\s\S]*?\nfunction isVolledigeBron\(bron\)\{[\s\S]*?\n\}/.exec(wereldwijd);
  assert(m,"wereldwijde monitor mist de strikte bronkeuring");
  const isVolledigeBron=new Function(m[0]+";return isVolledigeBron;")();
  const uren=Array.from({length:48},(_,i)=>i);
  const vol={timezone:"UTC",current:{temperature_2m:-48.2},hourly:{temperature_2m:uren.map(()=>-48)},daily:{}};
  assert.equal(isVolledigeBron(vol),true,"een bron met meetwaarden is bruikbaar");
  assert.equal(isVolledigeBron({...vol,current:{temperature_2m:null}}),false,"null als actuele temperatuur is geen meetwaarde");
  assert.equal(isVolledigeBron({...vol,hourly:{temperature_2m:uren.map(()=>null)}}),false,"lege uurtemperaturen zijn geen bruikbare bron");
}
assert(wereldwijd.includes('{naam:"mobiel",width:390,height:844}'),"wereldwijde monitor mist mobiel 390px");
assert(wereldwijd.includes('{naam:"desktop",width:1440,height:1000}'),"wereldwijde monitor mist desktop");
assert(wereldwijd.includes('uit.overflow<=1'),"wereldwijde monitor bewaakt horizontale overflow niet");
assert(wereldwijd.includes('assert.equal(uit.sha,verwacht'),"wereldwijde browsermonitor moet de exacte build-SHA bewaken");
assert(wereldwijd.includes("verifieerBronwaarheid(bron,uit"),"wereldwijde browsermonitor vergelijkt zichtbare waarden niet met de live bronrespons");
/* Sinds 20 november (Open-Meteo, ticket #235915): geen live Open-Meteo vanuit CI. De exacte volledige
   productie-URL wordt nog steeds door de pagina zelf bepaald en daarna beantwoord met de contractgetrouwe
   fixture; iedere browsercontext krijgt die fixture voor alle Open-Meteo-hosts en het script haalt zelf niets op. */
assert(wereldwijd.includes("if(!klaar&&isVolledigeForecast(url))")&&wereldwijd.includes("bronFixture(sourceUrl")&&wereldwijd.includes("openMeteoAntwoord(url,"),"wereldwijde browsermonitor moet de volledige forecastrespons via de exacte productie-URL vergelijken (contractgetrouwe fixture) en niet de current-only preview");
assert(wereldwijd.includes("metOpenMeteoFixtures(await chromium.launch("),"wereldwijde browsermonitor moet iedere context de Open-Meteo-fixture geven");
assert(!/\bfetch\(/.test(wereldwijd)&&!/https:\/\/[a-z-]*\.?open-meteo\.com\/v1\/[a-z]+\?/.test(wereldwijd),"wereldwijde browsermonitor mag Open-Meteo niet live aanroepen");
/* Volgorde van bronverzameling (eerst ontdekken, dan achter elkaar ophalen): gedragstest met alle 11 locaties. */
require("./worldwide-bronvolgorde.test.js");
assert(wereldwijd.includes('assert.equal(uit.timezone,bron.timezone'),"wereldwijde browsermonitor moet de UI-tijdzone tegen dezelfde providerresponse verifiëren");
assert(wereldwijd.includes('retired pressure_msl')&&wereldwijd.includes('pressureRest'),"wereldwijde browsermonitor moet pressure-retirement in providerquery én DOM bewaken");
assert(wereldwijd.includes('toekomstige Nachtzicht-rij gebruikt verleden tijd'),"wereldwijde browsermonitor moet toekomstige Nachtzicht-copy bewaken");
assert(wereldwijd.includes('heeft leeg neerslagveld'),"wereldwijde browsermonitor moet lege dagneerslagvelden blokkeren");
assert(performance.includes('const {chromium,webkit,devices}=require("playwright")'),"live performancemonitor moet Chromium en WebKit gebruiken");
/* Dubbele aanvragen bewaakt beoordeelForecastHerkomst (unit-getest in provider-storing.test.js):
   precies één volledige Open-Meteo-forecast, of na een Open-Meteo-storing precies één keer de reserveroute. */
assert(performance.includes("beoordeelForecastHerkomst({")&&performance.includes("volledigOk:volledigeForecasts.length")&&performance.includes("assert(herkomst.ok,"),"live performancemonitor bewaakt dubbele volledige forecastaanvragen niet");
assert(performance.includes('herkomst.bron==="reserve"||!providerStoringen.length'),"live performancemonitor accepteert een Open-Meteo-storing alleen als de reserveroute de verwachting leverde");
assert(performance.includes("previewForecasts.length<=1"),"live performancemonitor begrenst de current-only preview niet");
assert(performance.includes("mislukteVolledige.length,0"),"live performancemonitor onderscheidt een afgebroken preview niet van een mislukte volledige forecast");
assert(performance.includes("scripts.length<=1"),"live performancemonitor begrenst de Cloudflare analytics-scriptinjectie niet");
assert(performance.includes("vreemd.length,0"),"live performancemonitor weigert onverwachte analytics-origins niet");
assert(performance.includes("isEigenRum"),"live performancemonitor moet de proxied same-origin /cdn-cgi/rum route herkennen");
assert(!performance.includes("beacons.length,0"),"live performancemonitor mag Web Analytics niet meer categorisch verbieden");

assert(cls.includes("const RONDEN=5"),"productie-CLS-monitor moet vijf koude runs doen");
assert(cls.includes("const CLS_BUDGET=0.1"),"productie-CLS-monitor moet onder 0,1 afdwingen");
assert(cls.includes("const OBSERVATIE_MS=12000"),"productie-CLS-monitor moet een vast twaalfsecondenvenster meten");
assert(cls.includes("const MIN_DATA_RONDEN=2"),"productie-CLS-monitor moet minimaal twee echte datarondes eisen");
assert(cls.includes('type:"layout-shift"'),"productie-CLS-monitor moet echte LayoutShift-entries meten");
assert(cls.includes("await page.waitForTimeout(OBSERVATIE_MS)"),"productie-CLS-monitor mag zijn layoutmeting niet op providerafronding blokkeren");
assert(!cls.includes("waitForFunction"),"productie-CLS-monitor mag niet wachten op data/fout als voorwaarde om CLS te meten");
assert(cls.includes("meting.finalScrollY,meting.initialScrollY"),"productie-CLS-monitor moet spontane initiële scroll bewaken");
assert(cls.includes("meting.sha,verwacht"),"productie-CLS-monitor moet de exacte live SHA bewaken");
assert(cls.includes('state.classList.contains("err")'),"productie-CLS-monitor moet een nette terminale foutlayout apart classificeren");
assert(cls.includes('/Ophalen mislukt|Geen internetverbinding/i'),"productie-CLS-monitor mag alleen expliciete menselijke terminale forecastfoutstates als fout classificeren");
assert(cls.includes('uitkomst:heeftData?"data":terminaleFout?"fout":"laden"'),"productie-CLS-monitor moet ook een nog ladende providerstate als gemeten layoutstate rapporteren");
assert(cls.includes("assert(dataRondes>=MIN_DATA_RONDEN"),"productie-CLS-monitor mag niet groen worden zonder representatieve echte weerdata");
assert(cls.includes("Beschikbaarheid wordt apart bewaakt"),"CLS-monitor moet beschikbaarheid expliciet als aparte verantwoordelijkheid rapporteren");

require("./pressure-retirement.test.js");
require("./production-source-truth.test.js");

console.log("production-monitoring-config: deploymentcontract, volledige 11-locatiematrix, één gerichte provider-timeoutretry, zes gescheiden browsergates inclusief finale release-evidence, pressure-retirement, gecontroleerde Cloudflare Web Analytics, vaste mobiele CLS-vensters en strikt sitemapcontract OK");

"use strict";

/* Leest en beoordeelt het log van de bewaker tegen live Open-Meteo (scripts/ci/geen-live-openmeteo.cjs).
   Bewust een aparte module: de afsluitende controle laadt de bewaker niet en kan dus zelf geen
   activeringsbewijs schrijven.

   Fail-closed (fase B). De beoordeling faalt als:
   - het logbestand ontbreekt, onleesbaar of leeg is;
   - een regel geen geldige JSON is of een verplicht veld mist;
   - een regel bij een andere run, poging of job hoort, een ander nonce heeft of van vóór de jobstart is
     (verouderd bewijs);
   - een regel van een andere bewakerversie komt (SHA-256 wijkt af van de verwachte, vertrouwde hash);
   - de stappencontext (${{ toJSON(steps) }}) ontbreekt, ongeldig is of geen bewaakte stap (id bewaakt_…) bevat;
   - een uitgevoerde bewaakte stap (outcome niet "skipped") geen activeringsregel met die stap-id heeft;
   - de canarie (stap bewaakt_canarie) ontbreekt, niet slaagde, of niet alle kanalen aantoonbaar blokkeerde;
   - er één of meer geblokkeerde Open-Meteo-pogingen in het log staan.
   Binnen het vertrouwensmodel niet afdwingbaar (restpunten R2/R3, docs/open-meteo-monitoring.md): bewijs
   dat door kwaadwillende code in dezelfde job is vervalst. */

const fs=require("fs");
const os=require("os");
const path=require("path");

const STANDAARD_LOG=path.join(os.tmpdir(),"geen-live-openmeteo.jsonl");
const BEWAAKT=/^bewaakt_[a-z0-9_]+$/;
const CANARIESTAP="bewaakt_canarie";
const VELDEN=["tijd","kanaal","versie","sha256","nonce","pid","stap","job","run","poging"];
/* Kanalen die de canarie altijd moet aantonen (Node); browserkanalen alleen als de canarie browsers draaide. */
const CANARIE_NODE=["fetch","http.request","https.get","dns","dns.resolve4","dns.Resolver.resolve4","dns.promises.resolve4"];
const SPEELRUIMTE_MS=2000;
/* Mogelijke uitkomsten van een stap in ${{ toJSON(steps) }}; iets anders is een ongeldige stappencontext. */
const UITKOMSTEN=new Set(["success","failure","cancelled","skipped"]);

function beoordeel({bestand,stappen,env=process.env,verwacht={}}){
  const fouten=[],info=[];
  const {nonce,start,sha256}=verwacht;
  if(typeof nonce!=="string"||!/^[0-9a-f]{32}$/.test(nonce))fouten.push("verwacht nonce ontbreekt of is ongeldig (stap bewaker_start)");
  const startMs=Date.parse(start||"");
  if(!Number.isFinite(startMs))fouten.push("verwachte starttijd ontbreekt of is ongeldig (stap bewaker_start)");
  if(typeof sha256!=="string"||!/^[0-9a-f]{64}$/.test(sha256))fouten.push("verwachte SHA-256 van de bewaker ontbreekt of is ongeldig (stap bewaker_start)");

  /* 1. Log lezen. */
  let tekst=null;
  if(!fs.existsSync(bestand))fouten.push(`logbestand ontbreekt (${bestand}): geen activeringsbewijs`);
  else{
    try{tekst=fs.readFileSync(bestand,"utf8");}
    catch(e){fouten.push(`logbestand onleesbaar (${bestand}): ${e.message}`);}
  }
  const regels=[];
  if(tekst!==null){
    tekst.split("\n").forEach((r,i)=>{
      if(!r.trim())return;
      let j;
      try{j=JSON.parse(r);}catch(e){fouten.push(`ongeldige logregel ${i+1}: ${r.slice(0,120)}`);return;}
      if(!j||typeof j!=="object"||Array.isArray(j)||VELDEN.some(v=>!(v in j))||typeof j.kanaal!=="string"||!j.kanaal){
        fouten.push(`onvolledige logregel ${i+1}: ${r.slice(0,120)}`);return;
      }
      if(String(j.run)!==String(env.GITHUB_RUN_ID||"")||String(j.poging)!==String(env.GITHUB_RUN_ATTEMPT||"")||String(j.job)!==String(env.GITHUB_JOB||"")){
        fouten.push(`logregel ${i+1} hoort bij een andere run, poging of job (run ${j.run}/${j.poging}, job ${j.job})`);return;
      }
      if(nonce&&j.nonce!==nonce){fouten.push(`logregel ${i+1} heeft een ander nonce (verouderd of vreemd bewijs)`);return;}
      const t=Date.parse(j.tijd);
      if(!Number.isFinite(t)||(Number.isFinite(startMs)&&t<startMs-SPEELRUIMTE_MS)){fouten.push(`logregel ${i+1} is van vóór de jobstart of heeft geen geldige tijd (${j.tijd})`);return;}
      if(sha256&&j.sha256!==sha256){fouten.push(`logregel ${i+1} komt van een andere bewaker (SHA-256 ${String(j.sha256).slice(0,12)}…, verwacht ${sha256.slice(0,12)}…)`);return;}
      regels.push(j);
    });
    if(!regels.length&&!fouten.some(f=>/logregel/.test(f)))fouten.push(`logbestand bevat geen activeringsbewijs (${bestand})`);
  }

  /* 2. Pogingen (geen activering, geen informatie, geen canarie). */
  const pogingen=regels.filter(j=>j.kanaal!=="actief"&&!j.info&&!j.canarie&&j.kanaal!=="canarie-resultaat");
  if(pogingen.length){
    const per=new Map();
    for(const j of pogingen){const k=`${j.script||"?"} (${j.kanaal}, stap ${j.stap||"?"})`;per.set(k,(per.get(k)||0)+1);}
    fouten.push(`${pogingen.length} live Open-Meteo-poging(en) geblokkeerd in deze job:`+[...per].map(([k,n])=>`\n  ${n}× ${k}`).join(""));
  }
  const aangevuld=regels.filter(j=>j.kanaal==="kind-aangevuld");
  if(aangevuld.length)info.push(`${aangevuld.length} kindproces(sen) zonder bewaker in NODE_OPTIONS kregen de bewaker alsnog`);

  /* 3. Activeringsbewijs per uitgevoerde bewaakte stap. */
  const actief=new Map();
  for(const j of regels)if(j.kanaal==="actief")actief.set(j.stap,(actief.get(j.stap)||0)+1);
  let context=null;
  if(typeof stappen!=="string"||!stappen.trim())fouten.push("stappencontext ontbreekt (GEEN_LIVE_OPENMETEO_STAPPEN: ${{ toJSON(steps) }})");
  else{
    let geparst;
    try{geparst=JSON.parse(stappen);}catch(e){fouten.push("stappencontext is geen geldige JSON");}
    /* Alleen een gewoon object is geldig; null, een lijst of een primitieve waarde is fail-closed een fout
       (anders zouden de stap- en canariecontrole hieronder ongemerkt worden overgeslagen). */
    if(geparst!==undefined){
      if(geparst&&typeof geparst==="object"&&!Array.isArray(geparst))context=geparst;
      else fouten.push("stappencontext heeft een onverwachte vorm (geen object)");
    }
  }
  if(context){
    const bewaakt=Object.keys(context).filter(id=>BEWAAKT.test(id));
    if(!bewaakt.length)fouten.push("stappencontext bevat geen bewaakte stap (id bewaakt_…)");
    if(!bewaakt.includes(CANARIESTAP))fouten.push(`stappencontext bevat geen canariestap (${CANARIESTAP})`);
    for(const id of bewaakt){
      const uitkomst=context[id]&&context[id].outcome;
      if(typeof uitkomst!=="string"){fouten.push(`stap ${id}: uitkomst ontbreekt in de stappencontext`);continue;}
      if(!UITKOMSTEN.has(uitkomst)){fouten.push(`stap ${id}: onbekende uitkomst ${JSON.stringify(uitkomst)} in de stappencontext`);continue;}
      /* Een overgeslagen stap heeft geen activeringsbewijs nodig. Een overgeslagen canarie faalt in punt 4
         ("niet geslaagd"), niet hier met een misleidende melding over activering. */
      if(uitkomst==="skipped"){if(id!==CANARIESTAP)info.push(`${id}: overgeslagen (geen bewijs nodig)`);continue;}
      const n=actief.get(id)||0;
      if(!n)fouten.push(`stap ${id} (${uitkomst}) is uitgevoerd zonder activeringsbewijs: de bewaker was daar niet aantoonbaar actief`);
      else info.push(`${id}: ${uitkomst}, bewaker actief in ${n} proces(sen)`);
    }
    /* 4. Canarie: de stap moet geslaagd zijn en het resultaat moet per kanaal een geblokkeerde canariepoging
       tonen, vastgelegd door de bewaker zelf (canarie:true) in de canariestap. */
    const c=context[CANARIESTAP];
    if(c&&c.outcome!=="success")fouten.push(`canariestap ${CANARIESTAP} is niet geslaagd (${c.outcome})`);
    const resultaten=regels.filter(j=>j.kanaal==="canarie-resultaat"&&j.stap===CANARIESTAP);
    if(!resultaten.length)fouten.push("canarieresultaat ontbreekt in het log");
    else{
      const res=resultaten[resultaten.length-1];
      const vereist=CANARIE_NODE.concat(...(Array.isArray(res.browsers)?res.browsers:[]).map(b=>["browser:"+b,"browser-ws:"+b]));
      /* Browserkanalen: de canarie gebruikt per engine een eigen pad (https://canarie.open-meteo.invalid/<engine>,
         WebSocket wss://canarie.open-meteo.invalid/<engine>/ws, kanaal browser-websocket). */
      const engineVan=doel=>{try{return new URL(doel).pathname.replace(/^\/+/,"").split("/")[0];}catch(e){return "";}};
      const gezien=new Set(regels.filter(j=>j.canarie===true&&j.stap===CANARIESTAP).map(j=>j.kanaal==="browser-websocket"?"browser-ws:"+engineVan(j.doel):j.kanaal.startsWith("browser")?"browser:"+engineVan(j.doel):j.kanaal));
      if(res.ok!==true)fouten.push("canarieresultaat is niet ok: "+JSON.stringify(res.fouten||[]).slice(0,300));
      for(const k of vereist){
        const viaResultaat=res.kanalen&&res.kanalen[k]==="geblokkeerd";
        const viaBewaker=gezien.has(k);
        if(!viaResultaat||!viaBewaker)fouten.push(`canarie: kanaal ${k} niet aantoonbaar geblokkeerd (resultaat ${res.kanalen&&res.kanalen[k]}, bewakerregel ${viaBewaker?"ja":"nee"})`);
      }
      if(!fouten.some(f=>/^canarie/.test(f)))info.push(`canarie: ${vereist.length} kanalen geblokkeerd (${vereist.join(", ")})`);
    }
  }
  info.push("restpunt R1: WebKit-preconnect/dns-prefetch (DNS + TCP/TLS, geen HTTP) wordt niet geblokkeerd");
  return {ok:fouten.length===0,fouten,info,pogingen:pogingen.length,processen:regels.filter(j=>j.kanaal==="actief").length};
}

module.exports={beoordeel,STANDAARD_LOG,BEWAAKT,CANARIESTAP,CANARIE_NODE,VELDEN};

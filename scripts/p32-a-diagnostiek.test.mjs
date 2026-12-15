/* P32-A: uitsluitend synthetische metadata/HTTP, klok en schrijf-foutinjecties. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { initialiseer, valideerInit, controleerStart, leesInit, rapport, afronden, INIT_CODES } from "./waarschuwing-monitor.mjs";
import { publiekeApi, ProtocolFout, REPO, REPO_ID, WORKFLOW_ID, WORKFLOW_PATH } from "./waarschuwing-historie.mjs";
import { EPOCH, MARKER, PROTOCOL_FILES, JOB_MS } from "./waarschuwing-responscontrole.mjs";
const require = createRequire(import.meta.url), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { buildDiagnose } = require("./production-smoke.js");
const SHA="a".repeat(40), TREE="b".repeat(40), ANDER="c".repeat(40), GEHEIM="SENTINEL-geheim-locatie-query-token";
const NU=Date.parse("2026-12-05T12:20:00Z"), ISO=n=>new Date(n).toISOString();
const env={AP2C_GITHUB_TOKEN:GEHEIM,GITHUB_REPOSITORY:REPO,GITHUB_REPOSITORY_ID:String(REPO_ID),GITHUB_RUN_ID:"1000",GITHUB_RUN_ATTEMPT:"1",
  GITHUB_SHA:SHA,GITHUB_EVENT_NAME:"schedule",GITHUB_REF:"refs/heads/main",MONITOR_INIT_UITKOMST:"success"};
const lokaal={sha:SHA,tree:TREE,blobs:Object.fromEntries(PROTOCOL_FILES.map(p=>[p,"d".repeat(40)]))};
const run={id:1000,run_number:100,run_attempt:1,event:"schedule",head_branch:"main",head_sha:SHA,
  head_commit:{id:SHA,tree_id:TREE},repository:{id:REPO_ID},head_repository:{id:REPO_ID},workflow_id:WORKFLOW_ID,path:WORKFLOW_PATH,
  created_at:ISO(NU-120000),run_started_at:ISO(NU-60000)};
const headers={"x-ratelimit-resource":"core","x-ratelimit-limit":"60","x-ratelimit-remaining":"59"};
let aantal=0;
const test=async(naam,fn)=>{await fn();aantal++;console.log("P32-A PASS "+naam);};
async function start(opt={}) {
  let fetches=0, record, context; const records=[];
  const resultaat=await initialiseer({env,nu:()=>NU,provenance:()=>structuredClone(lokaal),
    apiFactory:options=>publiekeApi({...options,nu:()=>NU,fetcher:async(...a)=>{fetches++;return opt.fetcher?opt.fetcher(...a):new Response(JSON.stringify(run),{headers});}}),
    schrijfInit:r=>{record=structuredClone(r);records.push(record);},schrijfContext:c=>{context=c;},...opt});
  return {resultaat,record,context,records,fetches};
}
const fout=(s,code,telling)=>{
  assert.equal(s.resultaat.ok,false);assert.equal(s.resultaat.code,code);assert(valideerInit(s.record,env));
  assert.deepEqual([s.record.pogingen,s.record.ontvangen,s.record.geldig],telling);
  assert.equal(controleerStart(s.record,s.context,env).context,undefined);
};
await test("v2 expliciet en budget ongewijzigd",()=>{assert.equal(EPOCH,"ap2c-response-v2");assert.equal(MARKER,"AP2c v2 ");assert.equal(JOB_MS,22*60000);});
await test("gezonde init 1/1/1, registratie vóór fetch, context gebonden",async()=>{
  let gezien;
  const s=await start({fetcher:async()=>{gezien=true;return new Response(JSON.stringify(run),{headers});}});
  assert(gezien);assert(s.resultaat.ok);assert(valideerInit(s.record,env));
  assert.deepEqual(s.records.map(r=>[r.afgerond,r.pogingen]),[[false,0],[false,1],[true,1]]);
  assert.equal(s.record.ontvangen,1);assert.equal(s.record.geldig,1);
  assert.equal(controleerStart(s.record,s.context,env).context,s.context);
  assert(!JSON.stringify(s.record).includes("refs/heads/main"));
});
await test("ongeldige tokenconfiguratie vóór Git en vóór aanvraagreservering", async()=>{
  for (const token of [undefined, "", " ", "synth\r\n", "synth\n", "café", "synth token", "synth:token"]) {
    const s = await start({token, env:{...env, AP2C_GITHUB_TOKEN:token}, provenance:()=>assert.fail("Git niet toegestaan")});
    fout(s,"INIT_TOKEN_CONFIG",[0,0,0]); assert.equal(s.fetches,0);
    const api = publiekeApi({token, bijPoging:()=>assert.fail("geen reservering"),fetcher:()=>assert.fail("geen fetch")});
    await assert.rejects(api.get("/actions/runs/1000"), {message:"metadata_token_config"});
    assert.equal(api.aantal,0);
  }
});
await test("Git vóór fetch fout: bewezen nul, geen Gitstderr overnemen",async()=>{
  const s=await start({provenance:()=>{throw new Error(GEHEIM);}});fout(s,"INIT_GIT_PROVENANCE",[0,0,0]);assert.equal(s.fetches,0);
});
await test("onverwachte fout alleen vaste INIT_INTERNAL",async()=>{fout(await start({apiFactory:()=>{throw new Error(GEHEIM);}}),"INIT_INTERNAL",[0,0,0]);});
for(const code of ["constructor","__proto__","toString",GEHEIM])await test("onbekende ProtocolFout gesloten enum "+(code===GEHEIM?"vrije tekst":code),async()=>{
  fout(await start({apiFactory:()=>{throw new ProtocolFout(code);}}),"INIT_INTERNAL",[0,0,0]);
});
await test("metadata-aanvraagbudget vóór fetch gesloten",async()=>{
  const s=await start({apiFactory:options=>publiekeApi({...options,deadline:NU,nu:()=>NU,fetcher:async()=>{throw new Error(GEHEIM);}})});
  fout(s,"INIT_REQUEST_BUDGET",[0,0,0]);assert.equal(s.fetches,0);
});
await test("onjuiste initiële env geen metadatafetch of fictieve telling",async()=>{
  const s=await start({env:{...env,GITHUB_RUN_ATTEMPT:GEHEIM}});assert.equal(s.resultaat.code,"INIT_CONTEXT_IDENTITY");assert.equal(s.resultaat.record,undefined);assert.equal(s.fetches,0);
});
for(const status of [403,429,500,302])await test("HTTP "+status+" geen retry",async()=>{
  const s=await start({fetcher:async()=>new Response(GEHEIM,{status})});
  fout(s,"INIT_METADATA_HTTP_"+([403,429].includes(status)?status:"OTHER"),[1,1,0]);assert.equal(s.fetches,1);
});
for (const [naam, h, quotum403, retryAfter403] of [
  ["core rest nul", {...headers, "x-ratelimit-remaining":"0"}, "core_nul", "onbekend"],
  ["core rest nul plus Retry-After", {...headers, "x-ratelimit-remaining":"0", "retry-after":"60"}, "core_nul", "aanwezig"],
  ["geen quotaheaders", {}, "onbekend", "onbekend"],
  ["rest ontbreekt", {"x-ratelimit-resource":"core", "x-ratelimit-limit":"60"}, "onbekend", "onbekend"],
  ["andere resource met rest nul", {...headers, "x-ratelimit-resource":"search", "x-ratelimit-remaining":"0"}, "onbekend", "onbekend"],
  ["rest groter dan limiet plus Retry-After", {...headers, "x-ratelimit-remaining":"61", "retry-after":"60"}, "onbekend", "aanwezig"],
  ["tegenstrijdige dubbele rest", {...headers, "x-ratelimit-remaining":"0, 59"}, "onbekend", "onbekend"],
  ["ongeldige limiet nul", {...headers, "x-ratelimit-limit":"0", "x-ratelimit-remaining":"0"}, "onbekend", "onbekend"],
  ["limiet buiten veilige getallen", {...headers, "x-ratelimit-limit":"9007199254740992", "x-ratelimit-remaining":"0"}, "onbekend", "onbekend"],
  ["ongeldige rest", {...headers, "x-ratelimit-remaining":"-0"}, "onbekend", "onbekend"],
  ["alleen aanwezigheid Retry-After", {"retry-after":GEHEIM}, "onbekend", "aanwezig"]
]) await test("403 " + naam, async()=>{
  const s = await start({fetcher:async(url, opties)=>{
    assert.equal(url, "https://api.github.com/repos/"+REPO+"/actions/runs/1000");
    assert.equal(opties.credentials, "omit");
    assert.equal(opties.redirect, "error");
    assert.equal(new Headers(opties.headers).get("authorization"), "Bearer " + GEHEIM);
    return {status:403, headers:new Headers(h), text:async()=>assert.fail("403-body mag niet worden gelezen")};
  }});
  fout(s,"INIT_METADATA_HTTP_403",[1,1,0]);
  assert.equal(s.fetches,1);
  assert.deepEqual([s.record.quotum403,s.record.retryAfter403],[quotum403,retryAfter403]);
  assert(!JSON.stringify(s.records).includes(GEHEIM));
  assert.equal(valideerInit({...s.record,quotum403:GEHEIM},env),false);
  assert.equal(valideerInit({...s.record,retryAfter403:GEHEIM},env),false);
});
for(const naam of ["transport","timeout","redirect","body"])await test("metadatafaal "+naam,async()=>{
  const s=await start({fetcher:async()=>{
    if(naam==="body")return {status:200,headers:new Headers(headers),text:async()=>{throw new Error(GEHEIM);}};
    throw new Error(GEHEIM);
  }});fout(s,"INIT_METADATA_TRANSPORT",[1,naam==="body"?1:0,0]);assert.equal(s.fetches,1);
});
for(const [naam,h,code] of [["quota ontbreekt",{},"INIT_QUOTA_FORMAT"],["quota verkeerd",{...headers,"x-ratelimit-resource":"other"},"INIT_QUOTA_FORMAT"],
  ["quota nul",{...headers,"x-ratelimit-remaining":"0"},"INIT_QUOTA_INSUFFICIENT"]])await test(naam,async()=>{
  fout(await start({fetcher:async()=>new Response("{}",{headers:h})}),code,[1,1,0]);
});
for(const [naam,tekst,code] of [["JSON kapot","{"+GEHEIM,"INIT_METADATA_JSON"],["omvang","x".repeat(4*1024*1024+1),"INIT_METADATA_SIZE"]])await test(naam,async()=>{
  fout(await start({fetcher:async()=>new Response(tekst,{headers})}),code,[1,1,0]);
});
for(const [naam,wijzig,code] of [["run",r=>{r.repository.id=1;},"INIT_RUN_IDENTITY"],["context",r=>{r.head_sha=ANDER;r.head_commit.id=ANDER;},"INIT_CONTEXT_IDENTITY"],
  ["toekomst",r=>{r.created_at=ISO(NU+1);},"INIT_TIME"],["deadline",r=>{r.run_started_at=ISO(NU-JOB_MS);},"INIT_TIME"],
  ["datum",r=>{r.created_at=GEHEIM;},"INIT_TIME"]])await test("identiteit/actualiteit "+naam,async()=>{
  const r=structuredClone(run);wijzig(r);fout(await start({fetcher:async()=>new Response(JSON.stringify(r),{headers})}),code,[1,1,0]);
});
await test("lokale blobprovenance fout",async()=>{fout(await start({provenance:()=>({...lokaal,blobs:{}})}),"INIT_LOCAL_PROVENANCE",[1,1,0]);});
await test("contextwrite fout, poging bewaard, nooit oude context gebruiken",async()=>{
  const s=await start({schrijfContext:()=>{throw new Error(GEHEIM);}});fout(s,"INIT_CONTEXT_PERSIST",[1,1,1]);
  assert.equal(controleerStart(s.record,{epoch:EPOCH},env).context,undefined);
});
await test("registratie vóór fetch faalt: geen request, finally bewijst nul",async()=>{
  let n=0,last;
  const s=await start({schrijfInit:r=>{if(++n===2)throw new Error(GEHEIM);last=structuredClone(r);}});
  assert.equal(s.fetches,0);assert.equal(s.resultaat.code,"INIT_RECORD_PERSIST");assert(valideerInit(last,env));assert.equal(last.pogingen,0);
});
await test("initrecord eerste write faalt: geen fetch",async()=>{
  const s=await start({schrijfInit:()=>{throw new Error(GEHEIM);}});assert.equal(s.fetches,0);assert.equal(s.resultaat.record,undefined);assert.equal(s.resultaat.ok,false);
});
await test("finallywrite faalt: telling onbekend, geen H",async()=>{
  let n=0,last;const s=await start({schrijfInit:r=>{if(++n===3)throw new Error(GEHEIM);last=structuredClone(r);}});
  assert.equal(s.fetches,1);assert.equal(s.resultaat.ok,false);assert.equal(s.resultaat.record,undefined);
  assert.equal(valideerInit(last,env),false);assert.equal(controleerStart(last,s.context,env).context,undefined);
});
const goed=await start();
await test("oude initschema en aanwijzingen op andere status afgewezen",()=>{
  const {quotum403, retryAfter403, ...oud} = goed.record;
  assert.equal(valideerInit(oud,env),false);
  assert.equal(valideerInit({...goed.record,quotum403:"core_nul"},env),false);
  assert.equal(valideerInit({...goed.record,retryAfter403:"aanwezig"},env),false);
});
for(const uitkomst of [undefined,"failure","cancelled","skipped"])await test("stale OK-record na initstap "+uitkomst,()=>{
  const r=controleerStart(goed.record,goed.context,{...env,MONITOR_INIT_UITKOMST:uitkomst});
  assert.equal(r.context,undefined);assert.equal(r.betrouwbaar,false);
});
for(const [naam,wijzig] of [
  ["epoch",r=>{r.epoch="ap2c-response-v1";}],["binding",r=>{r.koppeling="e".repeat(64);}],["niet afgerond",r=>{r.afgerond=false;}],
  ["extra veld",r=>{r.raw=GEHEIM;}],["code onbekend",r=>{r.code=GEHEIM;}],["code ontbreekt",r=>{delete r.code;}],
  ["negatief",r=>{r.pogingen=-1;}],["twee",r=>{r.pogingen=2;}],["NaN",r=>{r.pogingen=NaN;}],["string",r=>{r.pogingen="1";}],
  ["response meer dan poging",r=>{r.pogingen=0;}],["geldig meer dan response",r=>{r.ontvangen=0;}],
  ["OK onvolledig",r=>{r.geldig=0;}],["Git met HTTP tegenstrijdig",r=>{r.code="INIT_GIT_PROVENANCE";}]
])await test("initrecord fail-closed "+naam,()=>{
  const r=structuredClone(goed.record);wijzig(r);assert.equal(valideerInit(r,env),false);assert.equal(controleerStart(r,goed.context,env).context,undefined);
});
for(const key of ["GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT","GITHUB_SHA","GITHUB_REPOSITORY_ID","GITHUB_REF","GITHUB_EVENT_NAME"])await test("record andere "+key,()=>{
  assert.equal(valideerInit(goed.record,{...env,[key]:GEHEIM}),false);
});
for(const [key,value] of [["GITHUB_RUN_ID","1001"],["GITHUB_RUN_ATTEMPT","2"],["GITHUB_SHA",ANDER],["GITHUB_REF","refs/heads/ander"],["GITHUB_EVENT_NAME","push"]])await test("geldige andere binding "+key,()=>assert.equal(valideerInit(goed.record,{...env,[key]:value}),false));
await test("OK-record zonder context geen historische bijdrage",async()=>{
  const s=controleerStart(goed.record,undefined,env);assert.equal(s.code,"INIT_CONTEXT_ONBETROUWBAAR");assert.equal(s.context,undefined);
  let n=0;const api=publiekeApi({token:GEHEIM,deadline:0,verbruikt:1,fetcher:async()=>{n++;throw new Error();}});
  const r=await afronden({context:s.context,env,api,nu:()=>NU});assert(r.oordeel.rood);assert.equal(r.uitkomst,"unknown");assert.equal(n,0);
});
await test("samenvatting onbekende telling is nooit fictieve nul",async()=>{
  const s=controleerStart(undefined,undefined,env),api=publiekeApi({token:GEHEIM,deadline:0,verbruikt:1});
  const r=await afronden({env,api,nu:()=>NU});let out="";const log=console.log,summary=process.env.GITHUB_STEP_SUMMARY;
  try{delete process.env.GITHUB_STEP_SUMMARY;console.log=v=>{out+=v;};rapport(r,undefined,undefined,api,s);}finally{console.log=log;if(summary!==undefined)process.env.GITHUB_STEP_SUMMARY=summary;}
  assert(out.includes("metadata-GETs: onbekend/12"));assert(out.includes("INIT_RECORD_ONBETROUWBAAR"));assert(!out.includes(GEHEIM));
});
await test("mislukte init met ontbrekende context bewaart 1/12 en HTTP/geldigheidsverschil",async()=>{
  const f=await start({fetcher:async()=>new Response(GEHEIM,{status:403})});
  const s=controleerStart(f.record,undefined,{...env,MONITOR_INIT_UITKOMST:"failure"}),api=publiekeApi({token:GEHEIM,deadline:0,verbruikt:f.record.pogingen});
  const r=await afronden({env,api,nu:()=>NU});let out="";const log=console.log,summary=process.env.GITHUB_STEP_SUMMARY;
  try{delete process.env.GITHUB_STEP_SUMMARY;console.log=v=>{out+=v;};rapport(r,undefined,undefined,api,s);}finally{console.log=log;if(summary!==undefined)process.env.GITHUB_STEP_SUMMARY=summary;}
  assert(out.includes("metadata-GETs: 1/12"));assert(out.includes("INIT_METADATA_HTTP_403"));assert(out.includes("1/1/0"));assert(!out.includes(GEHEIM));assert(r.oordeel.rood);
});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"p32-a-diagnostiek-"));
try{
  const p=path.join(tmp,"init.json");
  for(const [naam,tekst] of [["canoniek",JSON.stringify(goed.record)],["dubbele code",JSON.stringify(goed.record).replace('{','{"code":"INIT_OK",')],
    ["dubbele poging",JSON.stringify(goed.record).replace('{','{"pogingen":0,')],["afgekapt","{"],["te groot"," ".repeat(1025)]])await test("bestand "+naam,()=>{
    fs.writeFileSync(p,tekst);assert.equal(!!leesInit(p),naam==="canoniek");
  });
  await test("symlink/initmap/ontbrekend nooit record",()=>{const l=path.join(tmp,"link");fs.symlinkSync(p,l);assert.equal(leesInit(l),undefined);assert.equal(leesInit(tmp),undefined);assert.equal(leesInit(p+"afwezig"),undefined);});
  await test("CLI-afronder met ontbrekende of ongeldige token blijft rood zonder fetch",async()=>{
    const f=await start();
    fs.writeFileSync(path.join(tmp,"ap2c-init.json"),JSON.stringify(f.record));
    fs.writeFileSync(path.join(tmp,"ap2c-context.json"),JSON.stringify(f.context));
    const hook=path.join(tmp,"token-hook.mjs");
    fs.writeFileSync(hook,'globalThis.fetch=()=>{ process.exit(79); };');
    const bewakerlog=path.join(tmp,"token-guard.jsonl");
    const pids=[];
    for (const token of ["","vorm\r\nfout","café"]) {
      const out=path.join(tmp,"token-outputs");
      const r=spawnSync(process.execPath,["--import",hook,path.join(root,"scripts/waarschuwing-monitor.mjs"),"afronden"],{encoding:"utf8",timeout:10000,
        env:{...process.env,...env,AP2C_GITHUB_TOKEN:token,RUNNER_TEMP:tmp,GITHUB_OUTPUT:out,GITHUB_STEP_SUMMARY:"",
          GEEN_LIVE_OPENMETEO_LOG:bewakerlog}});
      assert.ifError(r.error); assert.equal(r.status,0); assert.match(r.stdout + r.stderr,/metadata_token_config/);
      assert.match(fs.readFileSync(out,"utf8"),/compleet=false\nuitkomst=unknown\nrood=true/);
      assert(!r.stdout.includes(GEHEIM));
      pids.push(r.pid);
    }
    if (process.env.NODE_OPTIONS?.includes("geen-live-openmeteo.cjs")) {
      assert(fs.existsSync(bewakerlog),"bewakerbewijs ontbreekt in het CLI-tokenfixturelog");
      const regels=fs.readFileSync(bewakerlog,"utf8").trim().split("\n").map(regel=>JSON.parse(regel));
      assert.deepEqual(regels.map(r=>[r.kanaal,r.pid,r.run,r.poging,r.job,r.nonce]),
        pids.map(pid=>["actief",pid,env.GITHUB_RUN_ID,env.GITHUB_RUN_ATTEMPT,process.env.GITHUB_JOB||"",process.env.GEEN_LIVE_OPENMETEO_NONCE||""]));
    }
  });
  await test("daadwerkelijke CLI Gitfout en afronder: vaste codes, 0 GET, geen stderrlek",()=>{
    const bin=path.join(tmp,"bin");fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,"git"),"#!/bin/sh\n[ -z \"$AP2C_GITHUB_TOKEN\" ] && [ -z \"$GITHUB_TOKEN\" ] || exit 78\n: > \"$RUNNER_TEMP/git-tokenvrij\"\nprintf '%s' '"+GEHEIM+"' >&2\nexit 1\n",{mode:0o755});
    const opts={encoding:"utf8",timeout:10000,env:{...process.env,...env,PATH:bin,RUNNER_TEMP:tmp,GITHUB_STEP_SUMMARY:"",GITHUB_OUTPUT:path.join(tmp,"outputs"),
      GEEN_LIVE_OPENMETEO_LOG:path.join(tmp,"cli-guard.jsonl")}};
    const a=spawnSync(process.execPath,[path.join(root,"scripts/waarschuwing-monitor.mjs"),"start"],opts);
    assert.equal(a.status,1);assert(fs.existsSync(path.join(tmp,"git-tokenvrij")));assert((a.stdout+a.stderr).includes("INIT_GIT_PROVENANCE"));assert(!(a.stdout+a.stderr).includes(GEHEIM));
    const b=spawnSync(process.execPath,[path.join(root,"scripts/waarschuwing-monitor.mjs"),"afronden"],opts);
    assert.equal(b.status,0);assert(b.stdout.includes("metadata-GETs: 0/12"));assert(b.stdout.includes("**unknown**"));
    assert(!b.stdout.includes(GEHEIM));assert(fs.readFileSync(opts.env.GITHUB_OUTPUT,"utf8").includes("rood=true"));
  });
  await test("daadwerkelijke CLI HTTP403 zonder context: één poging, 1/12, geen verdere fetch",()=>{
    const map=path.join(tmp,"http");fs.mkdirSync(map);const teller=path.join(map,"pogingen"),hook=path.join(map,"fetch.mjs"),bin=path.join(map,"bin");
    fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,"git"),"#!/bin/sh\nprintf '%s\\n' '"+SHA+"'\n",{mode:0o755});
    fs.writeFileSync(hook,'import fs from "node:fs";globalThis.fetch=async url=>{if(url!=="https://api.github.com/repos/'+REPO+'/actions/runs/1000")throw new Error("niet vastgelegd");fs.appendFileSync('+JSON.stringify(teller)+',"1");return new Response('+JSON.stringify(GEHEIM)+',{status:403,headers:'+JSON.stringify({...headers,"x-ratelimit-remaining":"0","retry-after":GEHEIM})+'});};');
    const opts={encoding:"utf8",timeout:10000,env:{...process.env,...env,PATH:bin,RUNNER_TEMP:map,GITHUB_STEP_SUMMARY:"",GITHUB_OUTPUT:path.join(map,"outputs"),
      GEEN_LIVE_OPENMETEO_LOG:path.join(map,"cli-guard.jsonl")}};
    const a=spawnSync(process.execPath,["--import",hook,path.join(root,"scripts/waarschuwing-monitor.mjs"),"start"],opts);
    assert.equal(a.status,1);assert((a.stdout+a.stderr).includes("INIT_METADATA_HTTP_403"));assert(!(a.stdout+a.stderr).includes(GEHEIM));
    const b=spawnSync(process.execPath,["--import",hook,path.join(root,"scripts/waarschuwing-monitor.mjs"),"afronden"],{...opts,env:{...opts.env,MONITOR_INIT_UITKOMST:"failure"}});
    assert.equal(b.status,0);assert(b.stdout.includes("metadata-GETs: 1/12"));assert(b.stdout.includes("1/1/0"));assert(b.stdout.includes("**unknown**"));
    assert(b.stdout.includes("core-quotum core_nul; Retry-After aanwezig"));
    assert.equal(fs.readFileSync(teller,"utf8"),"1");assert(!b.stdout.includes(GEHEIM));assert(fs.readFileSync(opts.env.GITHUB_OUTPUT,"utf8").includes("rood=true"));
  });
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

const resp=(sha,extra={})=>({text:'<meta name="weather-build-sha" content="'+sha+'">',response:new Response("",{headers:extra})});
await test("gezonde SHA exact behouden zonder diagnostiek",()=>assert.equal(buildDiagnose(resp(SHA),"plaatsindex",SHA),null));
for(const [naam,r,code] of [["andere SHA",resp(ANDER),"PRODUCTIE_SHA_AFWIJKEND"],["ontbreekt",{...resp(SHA),text:""},"PRODUCTIE_SHA_ONTBREEKT"],
  ["ongeldige SHA",resp(GEHEIM),"PRODUCTIE_SHA_ONGELDIG"],["hoofdletters strikt mismatch",resp(SHA.toUpperCase()),"PRODUCTIE_SHA_AFWIJKEND"]])await test("SHA "+naam,()=>{
  const d=buildDiagnose(r,"plaatsindex",SHA,()=>NU);assert.equal(d.code,code);assert.equal(d.gemetenOp,ISO(NU));assert(!JSON.stringify(d).includes(GEHEIM));
});
await test("SHA headers/route/verwacht gesaneerd en begrensd",()=>{
  const d=buildDiagnose(resp(ANDER,{"cf-cache-status":GEHEIM,age:GEHEIM,authorization:GEHEIM,"set-cookie":GEHEIM}),GEHEIM,GEHEIM,()=>NU);
  assert(!JSON.stringify(d).includes(GEHEIM));assert.deepEqual(d.cache,{cfCacheStatus:"onbekend",age:"onbekend"});assert.equal(d.route,"onbekend");
});
await test("geldige cacheallowlist behouden",()=>assert.deepEqual(buildDiagnose(resp(ANDER,{"cf-cache-status":"HIT",age:"123"}),"plaatsindex",SHA,()=>NU).cache,{cfCacheStatus:"HIT",age:"123"}));
async function echteSmoke({pollFout=false,transport=false}={}){
  let n=0,hub=0,exit;const logs=[];const m={exports:{}},req=createRequire(path.join(root,"scripts/production-smoke.js"));req.main=m;
  const goedeHtml='<meta name="weather-build-sha" content="'+SHA+'"><link rel="canonical" href="https://watishetweer.nl/"> <link rel="canonical" href="https://watishetweer.nl/weer/"> href="/weer/" href="/weer/almere/" Weer per plaats';
  const h={server:"cloudflare","cf-ray":"fixture","strict-transport-security":"max-age=31536000","cf-cache-status":GEHEIM,age:GEHEIM};
  const sandbox={require:req,module:m,exports:m.exports,process:{env:{EXPECTED_SHA:SHA,SMOKE_ATTEMPTS:"2",SMOKE_POLL_MS:"0"},argv:[],exit:c=>{exit=c;}},
    console:{log:v=>logs.push(String(v)),error:v=>logs.push(String(v))},setTimeout,AbortSignal,URL,
    fetch:async url=>{n++;assert(String(url).startsWith("https://watishetweer.nl/")||String(url)==="https://www.watishetweer.nl/");
      assert(!String(url).includes("/api/"));if(transport)throw new Error(GEHEIM);
      if(String(url).endsWith("/sw.js"))return new Response("",{headers:{...h,"cache-control":"public, no-store, max-age=0, must-revalidate"}});
      if(String(url).endsWith("/robots.txt"))return new Response("User-agent: *\nAllow: /\nSitemap: https://watishetweer.nl/sitemap.xml",{headers:h});
      if(String(url).endsWith("/sitemap.xml"))return new Response(Array.from({length:32},(_,i)=>'<loc>https://watishetweer.nl/'+['','weer/','weer/almere/','weer/amsterdam/','weer/rotterdam/'][i%5]+'</loc>').join(''),{headers:h});
      const tweedeHub=String(url)==="https://watishetweer.nl/weer/"&&++hub===2;
      return new Response(pollFout||tweedeHub?goedeHtml.replace(SHA,GEHEIM):goedeHtml,{headers:h});}};
  await vm.runInNewContext(fs.readFileSync(path.join(root,"scripts/production-smoke.js"),"utf8"),sandbox,{filename:"production-smoke.js"});
  return {n,logs:logs.join("\n"),exit};
}
await test("daadwerkelijke smoke: mismatch na goede poll rood zonder extra requests",async()=>{
  const r=await echteSmoke();assert.equal(r.exit,1);assert.equal(r.n,14);assert(r.logs.includes("PRODUCTIE_SHA_ONGELDIG"));assert(!r.logs.includes(GEHEIM));
});
await test("daadwerkelijke poller: hetzelfde requestbudget en hoogstens tien diagnoserecords",async()=>{
  const r=await echteSmoke({pollFout:true});assert.equal(r.exit,1);assert.equal(r.n,20);assert(!r.logs.includes(GEHEIM));
  const arrays=r.logs.split("\n").filter(l=>l.startsWith("::error::["));assert.equal(arrays.length,1);assert.equal(JSON.parse(arrays[0].slice(9)).length,10);
});
await test("poller transportfout geen ruwe fouttekst",async()=>{const r=await echteSmoke({transport:true});assert.equal(r.exit,1);assert.equal(r.n,20);assert(!r.logs.includes(GEHEIM));});
assert.equal(new Set(INIT_CODES).size,INIT_CODES.length);
console.log(`P32-A: ${aantal} deterministische controles geslaagd; 0 live aanvragen.`);

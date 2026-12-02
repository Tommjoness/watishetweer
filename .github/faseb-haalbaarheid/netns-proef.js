"use strict";
/* TIJDELIJK (fase B, haalbaarheid): draait binnen `unshare --net`. Bewijst dat er geen route naar buiten is en dat
   Node en Chromium daarbinnen werken met alleen loopback. Gebruikt uitsluitend gereserveerde doelen:
   *.invalid (RFC 6761) en 192.0.2.1 (TEST-NET-1, RFC 5737). Geen providerverkeer. */
const fs=require("fs"),net=require("net"),dns=require("dns"),http=require("http");
const uit={node:process.version,uid:process.getuid(),gid:process.getgid()};
const fouten=[];
/* /proc/net/dev volgt de netwerknamespace van dit proces (/sys/class/net niet: sysfs is van de host). */
uit.interfaces=fs.readFileSync("/proc/net/dev","utf8").split("\n").slice(2).map(r=>r.split(":")[0].trim()).filter(Boolean).sort();
if(uit.interfaces.join(",")!=="lo")fouten.push("andere interfaces dan lo: "+uit.interfaces.join(","));
const routes=fs.readFileSync("/proc/net/route","utf8").trim().split("\n").slice(1);
uit.ipv4routes=routes.length;
if(routes.some(r=>r.split(/\s+/)[1]==="00000000"))fouten.push("standaardroute IPv4 aanwezig");
const r6=fs.existsSync("/proc/net/ipv6_route")?fs.readFileSync("/proc/net/ipv6_route","utf8").trim().split("\n").filter(Boolean):[];
uit.ipv6routes_niet_lo=r6.filter(r=>!/\slo$/.test(r)).length;
if(uit.ipv6routes_niet_lo)fouten.push("IPv6-routes buiten lo");
(async()=>{
  uit.tcp_testnet=await new Promise(r=>{const s=net.connect({host:"192.0.2.1",port:443});s.setTimeout(3000,()=>{s.destroy();r("timeout");});s.on("error",e=>r(e.code));s.on("connect",()=>{s.destroy();r("VERBONDEN");});});
  if(!/ENETUNREACH|EHOSTUNREACH|ECONNREFUSED/.test(uit.tcp_testnet))fouten.push("TCP naar 192.0.2.1: "+uit.tcp_testnet);
  uit.dns_invalid=await new Promise(r=>dns.lookup("proef.example.invalid",e=>r(e?e.code:"OPGELOST")));
  if(uit.dns_invalid==="OPGELOST")fouten.push("DNS loste .invalid op");
  try{await fetch("https://proef.example.invalid/",{signal:AbortSignal.timeout(5000)});uit.fetch="BEREIKT";fouten.push("fetch bereikte .invalid");}catch(e){uit.fetch=(e.cause&&e.cause.code)||e.name;}
  const s=http.createServer((q,a)=>{a.setHeader("content-type","text/html");a.end("<!doctype html><title>lokaal</title><p id=x>ok</p>");});
  await new Promise(r=>s.listen(0,"127.0.0.1",r));const root="http://127.0.0.1:"+s.address().port;
  uit.loopback=await (await fetch(root)).text().then(t=>t.includes("ok")?"ok":"fout");
  if(uit.loopback!=="ok")fouten.push("loopback werkt niet");
  if(process.argv.includes("--chromium")){
    const {chromium}=require("playwright");const pad=require("../../scripts/vind-browser.js").vindBrowser();
    uit.chromiumPad=pad;
    const b=await chromium.launch({headless:true,executablePath:pad||undefined});const p=await b.newPage();
    const fail=[];p.on("requestfailed",q=>fail.push(q.failure().errorText));
    await p.goto(root+"/");uit.chromiumLoopback=await p.textContent("#x");
    uit.chromiumExtern=await p.evaluate(async()=>{try{await fetch("https://proef.example.invalid/");return "BEREIKT";}catch(e){return "fout";}});
    uit.chromiumFouten=fail;
    if(uit.chromiumLoopback!=="ok")fouten.push("Chromium loopback faalt");
    if(uit.chromiumExtern!=="fout")fouten.push("Chromium bereikte .invalid");
    await b.close();
  }
  s.close();
  uit.fouten=fouten;console.log(JSON.stringify(uit,null,1));
  process.exit(fouten.length?1:0);
})().catch(e=>{console.error(e);process.exit(1);});

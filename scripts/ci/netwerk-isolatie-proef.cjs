"use strict";

/* ALLEEN VOOR DE TESTS van de Open-Meteo-bewaker: een tweede, onafhankelijke netwerkisolatie in een proefproces.
   Wordt via NODE_OPTIONS vóór de bewaker geladen, zodat de bewaker als buitenste laag werkt en deze laag alles
   opvangt wat de bewaker doorlaat. Weigert iedere netwerkaanroep buiten loopback:
   - net.Socket#connect (dus ook tls, http(s), http2, undici/fetch en DNS-over-TCP);
   - dgram (UDP, dus ook een eigen DNS-client);
   - dns.lookup/dns.promises.lookup (getaddrinfo, buiten net.Socket om);
   - dns.resolve…/dns.Resolver en de promise-varianten (c-ares, eigen sockets).
   Iedere weigering komt als JSON-regel in NETWERK_ISOLATIE_LOG. Een test bewijst daarmee dat de bewaker
   blokkeerde vóórdat het netwerk werd geprobeerd (log leeg), of dat deze laag het opving (de bewaker faalde).
   Deze laag deelt geen code met de bewaker. Hij vervangt geen OS-isolatie: proeven met echte Open-Meteo-hosts
   draaien alleen in een netwerknamespace (scripts/ci/geen-live-openmeteo-e2e.js). */

const net=require("net");
const dgram=require("dgram");
const dns=require("dns");
const fs=require("fs");

const KENMERK=Symbol.for("wiw.netwerkIsolatieProef");
const LOOPBACK=/^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+|localhost)$/i;
function loopback(host){return LOOPBACK.test(String(host||"").replace(/^\[|\]$/g,""));}
function noteer(laag,doel){
  try{if(process.env.NETWERK_ISOLATIE_LOG)fs.appendFileSync(process.env.NETWERK_ISOLATIE_LOG,JSON.stringify({laag,doel:String(doel),pid:process.pid})+"\n");}catch(e){}
}
function fout(laag,doel){const e=new Error(`netwerkisolatie (proef): ${laag} naar ${doel} geweigerd`);e.code="ECONNREFUSED";return e;}

if(!net.Socket.prototype[KENMERK]){
  net.Socket.prototype[KENMERK]=true;
  const connect=net.Socket.prototype.connect;
  net.Socket.prototype.connect=function(...args){
    const a=Array.isArray(args[0])?args[0][0]:args[0];
    let host=null,pad=null;
    if(a&&typeof a==="object"){pad=a.path||null;host=a.host||a.hostname||"localhost";}
    else if(typeof a==="number")host=typeof args[1]==="string"?args[1]:"localhost";
    else if(typeof a==="string")pad=a;
    if(pad||loopback(host))return connect.apply(this,args);
    /* Een hostnaam zonder eigen lookup loopt via dns.lookup: eerst de bewaker, dan deze laag (zie hieronder).
       Een IP-adres buiten loopback of een eigen lookup-functie wordt hier direct geweigerd. */
    if(!net.isIP(String(host))&&!(a&&typeof a==="object"&&typeof a.lookup==="function"))return connect.apply(this,args);
    noteer("socket",host);
    const e=fout("socket",host);
    process.nextTick(()=>this.destroy(e));
    return this;
  };

  const send=dgram.Socket.prototype.send,dconnect=dgram.Socket.prototype.connect;
  dgram.Socket.prototype.send=function(...args){
    const host=args.find((x,i)=>i>0&&typeof x==="string");
    if(host&&!loopback(host)){noteer("udp",host);const cb=args.find(x=>typeof x==="function");if(cb)process.nextTick(()=>cb(fout("udp",host)));return;}
    return send.apply(this,args);
  };
  if(dconnect)dgram.Socket.prototype.connect=function(port,host,...rest){
    if(typeof host==="string"&&!loopback(host)){noteer("udp",host);const cb=rest.find(x=>typeof x==="function")||(typeof host==="function"?host:null);if(cb)process.nextTick(()=>cb(fout("udp",host)));return;}
    return dconnect.call(this,port,host,...rest);
  };

  const lookup=dns.lookup;
  dns.lookup=function(host,opties,cb){
    if(loopback(host))return lookup.apply(this,arguments);
    noteer("dns",host);
    const terug=typeof opties==="function"?opties:cb;
    const e=fout("dns",host);e.code="ENOTFOUND";
    process.nextTick(()=>terug(e));
    return {};
  };
  if(dns.promises&&dns.promises.lookup){
    const pl=dns.promises.lookup;
    dns.promises.lookup=function(host){
      if(loopback(host))return pl.apply(this,arguments);
      noteer("dns",host);const e=fout("dns",host);e.code="ENOTFOUND";return Promise.reject(e);
    };
  }
  const RESOLVE=["resolve","resolve4","resolve6","resolveAny","resolveCaa","resolveCname","resolveMx","resolveNaptr","resolveNs","resolvePtr","resolveSoa","resolveSrv","resolveTlsa","resolveTxt","reverse"];
  const cbWeiger=function(host){noteer("dns-resolve",host);const cb=[...arguments].reverse().find(a=>typeof a==="function");const e=fout("dns-resolve",host);e.code="ENOTFOUND";if(cb)process.nextTick(()=>cb(e));};
  const prWeiger=function(host){noteer("dns-resolve",host);const e=fout("dns-resolve",host);e.code="ENOTFOUND";return Promise.reject(e);};
  for(const n of RESOLVE){
    if(typeof dns[n]==="function")dns[n]=cbWeiger;
    if(dns.Resolver&&typeof dns.Resolver.prototype[n]==="function")dns.Resolver.prototype[n]=cbWeiger;
    if(dns.promises&&typeof dns.promises[n]==="function")dns.promises[n]=prWeiger;
    if(dns.promises&&dns.promises.Resolver&&typeof dns.promises.Resolver.prototype[n]==="function")dns.promises.Resolver.prototype[n]=prWeiger;
  }
}

module.exports={loopback};

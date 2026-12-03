"use strict";

/* ALLEEN VOOR DE TESTS van de Open-Meteo-bewaker: een HTTP-proxy op loopback die als enige uitgang van een
   proefbrowser dient. Doelen op loopback worden doorgestuurd (de lokale proefserver); ieder ander doel wordt
   vastgelegd en geweigerd, zonder ooit een verbinding naar buiten te openen. Zo is per browser te zien welke
   verbindingen (CONNECT, bijvoorbeeld een preconnect) en welke HTTP-aanvragen zonder bewaker de deur uit
   zouden zijn gegaan. Dit is een aanvullende waarneming, geen bewijs van volledige netwerkisolatie. */

const http=require("http");
const net=require("net");

const LOOPBACK=/^(127\.\d+\.\d+\.\d+|::1|localhost)$/i;

function start(){
  const opnames=[];
  const server=http.createServer((q,a)=>{
    let doel;try{doel=new URL(q.url);}catch(e){a.writeHead(400);return a.end();}
    if(!LOOPBACK.test(doel.hostname)){opnames.push({methode:q.method,host:doel.hostname,poort:Number(doel.port)||80,url:q.url});a.writeHead(403);return a.end("geweigerd door de opnameproxy");}
    const door=http.request({host:doel.hostname,port:doel.port||80,path:doel.pathname+doel.search,method:q.method,headers:q.headers},r=>{a.writeHead(r.statusCode,r.headers);r.pipe(a);});
    door.on("error",()=>{a.writeHead(502);a.end();});
    q.pipe(door);
  });
  server.on("connect",(q,sock,kop)=>{
    /* Een browser kan een geweigerde verbinding resetten (ECONNRESET); zonder handler laat dat het proefproces
       crashen (CI-ronde 8, checkpoint-npm-test). */
    sock.on("error",()=>{});
    const [host,poortTekst]=String(q.url).split(/:(?=\d+$)/);
    const poort=Number(poortTekst)||443;
    if(!LOOPBACK.test(host.replace(/^\[|\]$/g,""))){
      opnames.push({methode:"CONNECT",host,poort});
      sock.end("HTTP/1.1 403 Forbidden\r\n\r\n");return;
    }
    const door=net.connect(poort,host,()=>{sock.write("HTTP/1.1 200 Connection Established\r\n\r\n");if(kop&&kop.length)door.write(kop);door.pipe(sock);sock.pipe(door);});
    door.on("error",()=>sock.destroy());sock.on("error",()=>door.destroy());
  });
  return new Promise(r=>server.listen(0,"127.0.0.1",()=>r({poort:server.address().port,url:"http://127.0.0.1:"+server.address().port,opnames,sluit:()=>new Promise(k=>server.close(()=>k()))})));
}

module.exports={start};

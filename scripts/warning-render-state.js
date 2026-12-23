"use strict";

/* De bestaande waarschuwingrenderer is de canonieke owner van zijn requeststates,
   uiteindelijke kaartpresentatie én bijbehorende warning-CSS. Deze pure base-
   buildtransformatie verandert geen bron, filtering, deduplicatie, scope,
   sortering, maximumaantal, geldigheidstijd of requestgedrag. Hij maakt alleen
   de reeds zichtbare finale DOM/copy/stijl direct in hetzelfde domein definitief,
   zodat UI-polish waarschuwingen niet meer apart hoeft te presenteren. */
/* ---- Pure helpers (ook in Node getest; in de pagina geïnjecteerd via toString) ---- */

/* Twee meldingen zijn alleen samen te voegen als ze inhoudelijk identiek zijn: elk veld behalve de
   geldigheidsperiode (titel, tekst, ernst, kleur, soort, gebied, reikwijdte, taal, vertaling, bronvelden ...). */
function weatherNowWaarschuwingInhoudSleutel(w){
  const orden=x=>{
    if(Array.isArray(x))return x.map(orden);
    if(x&&typeof x==="object"){const o={};for(const k of Object.keys(x).sort())o[k]=orden(x[k]);return o;}
    return x;
  };
  const kopie={};
  for(const k of Object.keys(w||{}).sort()){if(k!=="van"&&k!=="tot")kopie[k]=orden(w[k]);}
  return JSON.stringify(kopie);
}
/* Voegt uitsluitend werkelijke duplicaten samen: inhoudelijk identiek én exact dezelfde periode. Meldingen
   met dezelfde inhoud maar een ander begin of einde blijven afzonderlijke kaarten, zodat iedere officiële
   geldigheidsperiode zichtbaar blijft (bestaand contract: "zelfde titel, ander einde: afzonderlijke meldingen
   blijven afzonderlijk"). Anders dan de oude ontdubbeling op titel en eindtijd verdwijnt een melding met
   dezelfde titel en eindtijd maar andere inhoud niet meer. De volgorde van eerste voorkomen blijft bewaard. */
function weatherNowWaarschuwingenSamenvoegen(lijst){
  const gezien=new Set(),uit=[];
  for(const w of (Array.isArray(lijst)?lijst:[])){
    if(!w||typeof w!=="object")continue;
    const sleutel=JSON.stringify([weatherNowWaarschuwingInhoudSleutel(w),w.van==null?null:String(w.van),w.tot==null?null:String(w.tot)]);
    if(gezien.has(sleutel))continue;
    gezien.add(sleutel);uit.push(Object.assign({},w));
  }
  return uit;
}
/* Begint een melding nog, dan haar begintijd in ms; anders null. Een onbekende of ongeldige begintijd telt als
   geldend: een waarschuwing nooit afzwakken op grond van ontbrekende gegevens. */
function weatherNowWaarschuwingStraks(w,nu){
  const van=Date.parse(String(w&&w.van||""));
  return Number.isFinite(van)&&van>(Number.isFinite(nu)?nu:Date.now())?van:null;
}
/* Begintijd in de tijdzone van de plaats, in dezelfde vorm als "Geldig tot". */
function weatherNowWaarschuwingVanaf(iso){
  return (typeof waarschuwingGeldigTot==="function"?waarschuwingGeldigTot(iso):null)||"een later moment";
}
/* Korte gevaarsomschrijving: uitsluitend de eerste volledige zin van de officiële tekst, letterlijk.
   Geen eigen samenvatting en nooit een afgebroken zin: is de eerste zin langer dan het maximum, dan
   staat er geen korte omschrijving en blijft de volledige tekst in de uitklap. Een zin eindigt alleen
   op . ! of ? gevolgd door een hoofdletter (of het einde), zodat "o.a." of "ca. 200 m" niet splitst. */
const WAARSCHUWING_KERN_MAX=120;
function weatherNowWaarschuwingKern(tekst,max){
  const t=String(tekst||"").replace(/\s+/g," ").trim();
  if(!t)return {kern:"",volledig:false};
  const m=/^(.+?[.!?])(?= [A-ZÀ-ÖØ-Þ]|$)/.exec(t);
  const zin=m?m[1]:t;
  if(zin.length>(Number(max)||120))return {kern:"",volledig:false};
  return {kern:zin,volledig:zin===t};
}
/* Herkent dezelfde waarschuwing over verversingen heen (ook als de eindtijd wordt bijgewerkt),
   zodat een geopende uitklap geopend blijft. */
function weatherNowWaarschuwingKaartSleutel(w){
  return [w&&w.titel,w&&w.niveau,w&&w.type,w&&w.gebied,w&&w.landelijk?"1":"0",String(w&&w.tekst||"").replace(/\s+/g," ").trim().slice(0,80)]
    .map(x=>String(x==null?"":x)).join("|");
}

const START_BRON=`  S.actieveWaarschuwingen=[];
  el.innerHTML="";
  try{`;
/* Bij een verversing voor dezelfde plaats blijven de bestaande kaarten (en S.actieveWaarschuwingen) staan
   tot het nieuwe antwoord er is: geen tussentijdse laadmelding die het blok laat inklappen en weer laat
   groeien. Alleen voor een nieuwe plaats (of een leeg blok) verschijnt de laadmelding. */
const START_PRODUCTIE=`  weatherNowWaarschuwingIndeling();
  const meerGeopend=!!(el.querySelector&&el.querySelector(".waarsch-meer[open]"));
  const geopendeKaarten=new Set([...(el.querySelectorAll?el.querySelectorAll(".waarsch[data-waarsch-sleutel]"):[])]
    .filter(k=>k.querySelector(":scope > details.waarsch-volledig[open], :scope > details.waarsch-officieel-details[open]"))
    .map(k=>k.getAttribute("data-waarsch-sleutel")));
  const waarschuwingLocatie=lat+","+lon;
  if(el.getAttribute("data-waarsch-locatie")!==waarschuwingLocatie||!el.firstElementChild){
    S.actieveWaarschuwingen=[];
    S.waarschuwingStatus="laden";
    el.setAttribute("data-waarsch-locatie",waarschuwingLocatie);
    el.innerHTML='<div class="msg" data-ui-warning-loading="1">Officiële weerwaarschuwingen controleren…</div>';
  }
  try{`;

/* De aanvraag hergebruikt de vroege request die al tegelijk met de weerdata is gestart (zelfde URL). */
const AANVRAAG_BRON=`    const d=await j("/api/waarschuwingen?lat="+lat+"&lon="+lon+landParam,{timeoutMs:7000,signal:waarschuwingController.signal});`;
const AANVRAAG_PRODUCTIE=`    const d=await weatherNowWaarschuwingAanvraag(weatherNowWaarschuwingUrl(lat,lon,S.land),waarschuwingController);`;

const UNIEK_BRON=`    const nu=Date.now(),rang={rood:3,oranje:2,geel:1},uniek=new Map();
    for(const w of (Array.isArray(d.lijst)?d.lijst:[])){
      const einde=w.tot?Date.parse(w.tot):NaN;
      if(Number.isFinite(einde)&&einde<nu) continue;
      const sleutel=[w.titel||"",w.tot||"",w.gebied||""].join("|").toLowerCase();
      if(!uniek.has(sleutel)) uniek.set(sleutel,w);
    }`;
/* Voorheen gold titel+eindtijd+gebied als "dezelfde" melding: twee inhoudelijk verschillende meldingen
   met dezelfde categoriekop en eindtijd verdwenen dan ten onrechte. Nu valt alleen een werkelijk duplicaat
   (identieke inhoud en identieke periode) weg. */
const UNIEK_PRODUCTIE=`    const nu=Date.now(),rang={rood:3,oranje:2,geel:1},geldigeMeldingen=[];
    for(const w of (Array.isArray(d.lijst)?d.lijst:[])){
      if(!w||typeof w!=="object") continue;
      const einde=w.tot?Date.parse(w.tot):NaN;
      if(Number.isFinite(einde)&&einde<nu) continue;
      geldigeMeldingen.push(w);
    }
    const uniek=new Map(weatherNowWaarschuwingenSamenvoegen(geldigeMeldingen).map((w,i)=>[i,w]));`;

const DEKKING_BRON=`    if(!d||d.dekking!==true){
      const bronStuk=d&&d.reden==="bron onbereikbaar"
        ?"konden niet worden gecontroleerd"
        :"zijn voor deze locatie niet beschikbaar";
      el.innerHTML='<div class="msg">Officiële weerwaarschuwingen '+bronStuk+'.</div>';
      if(S.d&&typeof briefing==="function") briefing();
      return;
    }`;
/* Tussenstap tot waarschuwingen per regio te koppelen zijn: gelden er in het
   land actieve waarschuwingen die niet aan deze plaats te koppelen zijn, dan
   meldt de site dat eerlijk en kort, met kleur, soort en gebieden. Alle
   brontekst (gebiedsnamen) wordt ge-escaped. */
function weatherNowWaarschuwingElders(e,esc){
  if(!e||!Array.isArray(e.groepen)||!e.groepen.length)return "";
  const soort={wind:"wind","sneeuw-ijzel":"sneeuw en ijzel",onweer:"onweer",mist:"mist",hitte:"hitte",kou:"kou",kust:"kustgevaar",
    bosbrand:"bosbrandgevaar",lawine:"lawinegevaar",regen:"regen",overstroming:"overstromingen","regen-overstroming":"regen en overstromingen"};
  const tekst=g=>{
    const gebieden=Array.isArray(g.gebieden)?g.gebieden.filter(Boolean).map(x=>esc(String(x))):[];
    const meer=Number(g.meer)>0?" en "+Number(g.meer)+" "+(Number(g.meer)===1?"ander gebied":"andere gebieden"):"";
    const straks=Date.parse(g.vanaf||"")>Date.now()?" vanaf "+esc((typeof waarschuwingGeldigTot==="function"?waarschuwingGeldigTot(g.vanaf):null)||"een later moment"):"";
    return "code "+g.kleur+" voor "+soort[g.type]+(gebieden.length?" ("+gebieden.join(", ")+meer+")":"")+straks;
  };
  const groepen=e.groepen.filter(g=>g&&soort[g.type]&&/^(geel|oranje|rood)$/.test(g.kleur)),later=g=>Date.parse(g.vanaf||"")>Date.now();
  const delen=groepen.filter(g=>!later(g)).map(tekst),straksDelen=groepen.filter(later).map(tekst);
  if(!delen.length&&!straksDelen.length)return "";
  const land=esc(String(e.landNaam||"dit land"));
  if(!delen.length)return "In "+land+" is aangekondigd: "+straksDelen.join("; ")+". Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen.";
  return "In "+land+" geldt nu "+delen.join("; ")+(straksDelen.length?". Aangekondigd: "+straksDelen.join("; "):"")+". Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen.";
}
/* Onvolledige set: er is minstens één bekende waarschuwing, maar niet alles kon worden gecontroleerd. Dat staat boven
   de kaarten, met wat er wel over de ontbrekende melding bekend is (elders). */
function weatherNowWaarschuwingOnvolledig(d,elders){
  if(!d||d.onvolledig!==true)return "";
  return "<span>Deze lijst is mogelijk niet compleet: we konden niet alle officiële waarschuwingen controleren.</span>"
    +(elders?" <span>"+elders+"</span>":"")+(d.land==="NL"?" <span>Kijk voor de zekerheid op knmi.nl.</span>":"");
}
const DEKKING_PRODUCTIE=`    if(!d||d.dekking!==true){
      const elders=d&&d.reden!=="bron onbereikbaar"?(${weatherNowWaarschuwingElders.toString()})(d.elders,esc):"";
      const melding=d&&d.reden==="bron onbereikbaar"
        ?"Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald."
        :(elders||"Voor deze locatie kunnen we geen officiële weerwaarschuwingen tonen.");
      el.innerHTML='<div class="msg"'+(elders?' data-ui-warning-elders="1"':'')+'>'+melding+'</div>';
      S.actieveWaarschuwingen=[];
      S.waarschuwingStatus=d&&d.reden==="bron onbereikbaar"?"onbereikbaar":"geen-dekking";
      weatherNowWaarschuwingStatusBij();
      return;
    }`;

const EIND_BRON=`    el.innerHTML=lijst.slice(0,3).map(w=>{
      const geldig=w.tot?waarschuwingGeldigTot(w.tot):null;
      return \`<div class="waarsch"><h3>\${esc(w.titel)}</h3><p>\${esc(w.tekst||"")}\`
        +(geldig?" Geldig tot "+esc(geldig)+".":"")
        +(w.landelijk?" Geldt voor een groter gebied, niet per se voor deze plaats.":"")
        +\`</p></div>\`;
    }).join("");`;
/* Elke actieve waarschuwing blijft bereikbaar. De dringendste drie staan direct zichtbaar (de lijst is al op
   prioriteit gesorteerd); de rest staat in een uitklapbare <details> met het aantal in de samenvatting.
   <details> is toetsenbord- en schermlezerbediening zonder eigen script. Is de uitklap geopend en ververst de pagina
   de waarschuwingen, dan blijft hij geopend. */
const ZICHTBARE_WAARSCHUWINGEN=3;
/* A1 (eigenaar, 30 november 2026): één consistente compacte kaart, ongeacht wanneer de waarschuwing binnenkomt.
   Direct zichtbaar: officiële kop (soort en ernst, met de bestaande kleurcodering), de eerste zin van de officiële
   tekst als korte gevaarsomschrijving (letterlijk, alleen als die kort genoeg is), geldigheid, geografische
   reikwijdte en bron. De volledige officiële tekst en een eventuele automatische vertaling staan in een native
   <details>. Zo blijft de kaarthoogte begrensd en verschuift een laat antwoord de pagina nauwelijks.
   Prioriteitsvolgorde en het maximum van drie zichtbare kaarten blijven ongewijzigd. */
const EIND_PRODUCTIE=`    const bronNaam=/^MeteoAlarm\\b/i.test(String(d.bron||""))?"MeteoAlarm":String(d.bron||"").trim();
    const kaartHtml=w=>{
      const geldig=w.tot?waarschuwingGeldigTot(w.tot):null;
      const tekst=String(w.tekst||""),nwsTekst=tekst.trim();
      const metaDelen=[],straks=weatherNowWaarschuwingStraks(w)!==null,vanaf=straks?weatherNowWaarschuwingVanaf(w.van):"";
      if(straks)metaDelen.push("<strong>Nog niet van kracht. Gaat in: "+esc(vanaf)+".</strong>");
      if(geldig)metaDelen.push("Geldig tot "+esc(geldig)+".");
      if(w.landelijk)metaDelen.push("Geldt voor een groter gebied, niet per se voor deze plaats.");
      else if(String(w.gebied||"").trim())metaDelen.push("Gebied: "+esc(String(w.gebied).trim())+".");
      const metaHtml=delen=>delen.length?'<p class="waarsch-meta">'+delen.map(x=>"<span>"+x+"</span>").join(" ")+"</p>":"";
      const ernst=esc(String(w.niveau||"").toLowerCase());
      const sleutel=weatherNowWaarschuwingKaartSleutel(w),open=geopendeKaarten.has(sleutel)?" open":"";
      /* De bron staat zichtbaar in het label van de uitklap ("… van MeteoAlarm"). Een kaart zonder uitklap (korte
         officiële tekst) noemt de bron in de metaregel, zodat iedere kaart een zichtbare bronvermelding heeft. */
      const vanBron=bronNaam?" van "+esc(bronNaam):"";
      const kaart=(kop,kern,volledig,samenvatting)=>'<div class="waarsch" data-ui-severity="'+ernst+'" data-waarsch-sleutel="'+esc(sleutel)+'" data-waarsch-kop="'+esc(String(w.titel||""))+'"'+(straks?' data-waarsch-vanaf="'+esc(vanaf)+'" data-waarsch-begin="'+Date.parse(w.van)+'"':"")+">"
        +kop+kern+metaHtml(!volledig&&bronNaam?metaDelen.concat("Bron: "+esc(bronNaam)+"."):metaDelen)
        +(volledig?'<details class="waarsch-details waarsch-volledig"'+open+"><summary>"+samenvatting+"</summary>"+volledig+"</details>":"")
        +"</div>";
      const nl=document.documentElement.getAttribute("data-taal")!=="en";
      /* NWS: accepteer vertaling, maar behoud de officiële Engelse titel en brontekst. */
      const nwsVertaling=w.vertaling&&w.vertaling.automatisch===true?String(w.vertaling.tekst||"").trim():"";
      if(String(d.bron||"")==="National Weather Service"&&nwsVertaling&&w.tekstIngekort!==true&&nl){
        /* Een geaccepteerde vertaling blijft direct zichtbaar (met label); de officiële tekst staat in de uitklap. */
        return kaart('<h3 lang="en" translate="no">'+esc(w.titel)+"</h3>",
          '<p class="waarsch-vertaling-label">Automatisch vertaald (niet officieel):</p><p class="waarsch-vertaling">'+esc(nwsVertaling)+"</p>",
          '<p lang="en" translate="no">'+esc(tekst)+"</p>",
          "Volledige officiële tekst"+vanBron);
      }
      if(/\\*\\s*(?:WHAT|WHERE|WHEN|IMPACTS)\\.\\.\\./i.test(nwsTekst)){
        return kaart("<h3>"+esc(w.titel)+"</h3>","",'<p lang="en">'+esc(nwsTekst)+"</p>","Details van de waarschuwing");
      }
      /* Bij ontbrekende NL-brontekst toont MeteoAlarm soms Engels of een andere taal.
         De Nederlandse categoriekop is geen vertaling van de volledige bronmelding. */
      const bronTaal=String(w.taal||"").trim();
      const bronLang=/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(bronTaal)?' lang="'+esc(bronTaal)+'"':"";
      const kopLang=w.titelIsVertaling===true?"":bronLang+' translate="no"';
      const vertaling=w.vertaling&&w.vertaling.automatisch===true?String(w.vertaling.tekst||"").trim():"";
      if(vertaling&&w.tekstIngekort!==true&&nl&&/^MeteoAlarm\\b/i.test(String(d.bron||""))){
        return kaart("<h3"+kopLang+">"+esc(w.titel)+"</h3>",
          '<p class="waarsch-vertaling-label">Automatisch vertaald (niet officieel):</p><p class="waarsch-vertaling">'+esc(vertaling)+"</p>",
          '<p class="waarsch-origineel"'+bronLang+' translate="no">'+esc(tekst)+"</p>",
          "Volledige officiële tekst"+vanBron);
      }
      const vreemdeMeteoTekst=/^MeteoAlarm\\b/i.test(String(d.bron||"")) && bronTaal && !/^nl(?:-|$)/i.test(bronTaal)
        && !(!nl && /^en(?:-|$)/i.test(bronTaal));
      if(vreemdeMeteoTekst){
        const label=w.tekstIngekort===true?"Officiële brontekst (ingekort en niet vertaald):"
          :w.titelIsVertaling===true?"Nederlandse kop: vertaling van de officiële categorie. Brontekst onvertaald."
          :"Officiële brontekst (niet vertaald):";
        /* Ook een anderstalige kaart toont direct het label en de korte officiële omschrijving (letterlijk,
           onvertaald); alleen een langere volledige tekst staat in de uitklap. */
        const vk=weatherNowWaarschuwingKern(tekst,${WAARSCHUWING_KERN_MAX});
        const labelHtml='<p class="waarsch-bronlabel">'+esc(label)+"</p>";
        if(vk.volledig){
          return kaart("<h3"+kopLang+">"+esc(w.titel)+"</h3>",
            labelHtml+'<p class="waarsch-origineel"'+bronLang+' translate="no">'+esc(tekst)+"</p>","","");
        }
        return kaart("<h3"+kopLang+">"+esc(w.titel)+"</h3>",
          labelHtml+(vk.kern?'<p class="waarsch-kern"'+bronLang+' translate="no">'+esc(vk.kern)+"</p>":""),
          /* In de uitklap staat het label opnieuw direct boven de volledige brontekst, zodat die ook los gelezen
             (bijvoorbeeld door een schermlezer) als onvertaalde officiële tekst herkenbaar is. */
          '<p class="waarsch-bronlabel-detail">'+esc(label)+'</p><p class="waarsch-origineel"'+bronLang+' translate="no">'+esc(tekst)+"</p>",
          "Volledige officiële tekst"+vanBron);
      }
      const k=weatherNowWaarschuwingKern(tekst,${WAARSCHUWING_KERN_MAX});
      const kern=k.kern?'<p class="waarsch-kern"'+bronLang+">"+esc(k.kern)+"</p>":"";
      const volledig=!k.volledig&&nwsTekst?'<p class="waarsch-origineel"'+bronLang+">"+esc(tekst)+"</p>":"";
      return kaart("<h3>"+esc(w.titel)+"</h3>",kern,volledig,"Volledige officiële tekst"+vanBron);
    };
    const overig=lijst.slice(${ZICHTBARE_WAARSCHUWINGEN});
    /* Kolommen (eigenaar, 30 november 2026): desktop maximaal drie, tablet twee, telefoon één; het aantal
       kolommen volgt het aantal direct zichtbare kaarten, zodat er geen lege kolommen ontstaan. */
    el.setAttribute("data-waarsch-kolommen",String(Math.min(lijst.length,${ZICHTBARE_WAARSCHUWINGEN})));
    const onvolledig=(${weatherNowWaarschuwingOnvolledig.toString()})(d,(${weatherNowWaarschuwingElders.toString()})(d.elders,esc));
    el.innerHTML=(lijst.length?'<h2 class="waarsch-sectiekop"><span>Officiële weerwaarschuwingen</span></h2>':"")
      +(lijst.length&&onvolledig?'<p class="waarsch-onvolledig">'+onvolledig+"</p>":"")
      +lijst.slice(0,${ZICHTBARE_WAARSCHUWINGEN}).map(kaartHtml).join("")
      +(overig.length?'<details class="waarsch-meer"'+(meerGeopend?" open":"")+'><summary>+ '+overig.length+' andere waarschuwing'+(overig.length===1?"":"en")+'</summary><div class="waarsch-meer-raster">'+overig.map(kaartHtml).join("")+'</div></details>':"");
    /* Op het moment dat een melding ingaat of afloopt, verandert wat er geldt: dan opnieuw ophalen en tekenen. */
    if(typeof setTimeout==="function"){
      const momenten=lijst.flatMap(w=>[Date.parse(w.van||""),Date.parse(w.tot||"")]).filter(t=>t>nu);
      const over=momenten.length?Math.min(...momenten)-nu+500:Infinity;
      if(over<86400000)setTimeout(()=>{if(mijnBeurt===waarschuwingTeller)waarschuwingen();},over);
    }
    if(lijst.length===0) el.innerHTML='<div class="msg">Geen officiële weerwaarschuwingen voor deze locatie.</div>';
    S.waarschuwingStatus=lijst.length?"actief":"leeg";
    /* De enige bekende melding is net verlopen, maar de set was onvolledig: dat bewijst niet dat er niets geldt. */
    if(lijst.length===0&&onvolledig){
      el.innerHTML='<div class="msg">Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald.</div>';
      S.waarschuwingStatus="onbereikbaar";
    }`;

const FOUT_BRON=`    el.innerHTML='<div class="msg">Officiële weerwaarschuwingen konden niet worden gecontroleerd.</div>';`;
const FOUT_PRODUCTIE=`    el.innerHTML='<div class="msg">Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald.</div>';
    S.waarschuwingStatus="onbereikbaar";`;

/* Briefing en "Opvallend" volgen iedere relevante statusovergang van de officiële waarschuwingen (actief
   naar leeg, naar geen dekking of naar een onbereikbare bron, en omgekeerd), maar tekenen niet opnieuw als
   de waarschuwing die de briefing noemt niet veranderde. De briefing registreert zelf welke waarschuwing hij
   noemt (WeatherNowInterpretatie.waarschuwingBriefingSleutel); zonder die engine geldt het oude beleid. */
const BRIEFING_EIND_BRON=`  if(S.d&&typeof briefing==="function") briefing();
}

/** Vertaalt een maanfase`;
const WAARSCHUWING_PAGINA_HELPERS=`${weatherNowWaarschuwingInhoudSleutel.toString()}
${weatherNowWaarschuwingenSamenvoegen.toString()}
${weatherNowWaarschuwingStraks.toString()}
${weatherNowWaarschuwingVanaf.toString()}
${weatherNowWaarschuwingKern.toString()}
${weatherNowWaarschuwingKaartSleutel.toString()}
/* Optie 1 (eigenaar, 30 november 2026): bovenaan een compacte statusregel op de plek waar de waarschuwingen
   stonden (zwaarste ernst, aantal, soorten en een link), de afzonderlijke kaarten (#waarschuwingen, met alle
   bestaande inhoud en meldingen) lager: op telefoon en tablet direct onder de kerncijfers, op desktop na de
   eerste grafiekrij. Een laat antwoord verschuift dan alleen inhoud onder de vouw. */
function weatherNowWaarschuwingIndeling(){
  const el=document.getElementById("waarschuwingen");
  if(!el||!el.parentNode)return null;
  let status=document.getElementById("waarschuwingstatus");
  if(status)return status;
  status=document.createElement("div");
  status.id="waarschuwingstatus";status.className="waarsch-status";status.setAttribute("role","status");
  el.parentNode.insertBefore(status,el);
  el.classList.add("waarsch-blok");el.setAttribute("tabindex","-1");
  const plaats=()=>{
    const grid=document.querySelector(".final-top-grid");
    const breed=typeof matchMedia==="function"&&matchMedia("(min-width:1100px)").matches;
    const doel=breed?(document.querySelector(".final-top-grid ~ .dashrow")||grid):grid;
    if(doel&&doel.parentNode&&doel.nextElementSibling!==el)doel.parentNode.insertBefore(el,doel.nextElementSibling);
  };
  plaats();
  try{const mq=matchMedia("(min-width:1100px)");if(mq.addEventListener)mq.addEventListener("change",plaats);else if(mq.addListener)mq.addListener(plaats);}catch(e){}
  if(typeof MutationObserver==="function")new MutationObserver(weatherNowWaarschuwingStatusRegel)
    .observe(el,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["data-ui-severity","data-waarsch-kop","data-waarsch-vanaf","class"]});
  return status;
}
/* De statusregel volgt altijd wat #waarschuwingen toont: zonder kaarten dezelfde melding (laden, geen
   waarschuwingen, geen dekking, onbereikbaar, elders) en dan blijft het kaartblok verborgen; met kaarten de
   zwaarste ernst, het aantal kaarten, de soorten (de eerste drie, daarna het aantal overige) en een link. */
function weatherNowWaarschuwingStatusRegel(){
  const el=document.getElementById("waarschuwingen"),status=document.getElementById("waarschuwingstatus");
  if(!el||!status)return;
  const kaarten=[...el.querySelectorAll(".waarsch")];
  let html="";
  if(!kaarten.length){
    const msg=el.querySelector(".msg");
    if(msg){const kopie=msg.cloneNode(true);kopie.removeAttribute("data-ui-warning-loading");kopie.removeAttribute("id");html=kopie.outerHTML;}
  }else{
    const rang={rood:3,oranje:2,geel:1},esc2=t=>String(t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
    /* Alleen wat nu geldt bepaalt de hoofdregel. Een aangekondigde melding staat apart, altijd met begintijd. */
    const wacht=kaarten.filter(k=>k.hasAttribute("data-waarsch-vanaf")),geldend=kaarten.filter(k=>!wacht.includes(k));
    const soortVan=k=>{const kop=String(k.getAttribute("data-waarsch-kop")||"").trim(),m=/^Code (?:geel|oranje|rood): (.+)$/i.exec(kop);return m?m[1].trim():kop;};
    const niveauVan=k=>String(k.getAttribute("data-ui-severity")||"");
    wacht.sort((a,b)=>(rang[niveauVan(b)]||0)-(rang[niveauVan(a)]||0)||Number(a.getAttribute("data-waarsch-begin"))-Number(b.getAttribute("data-waarsch-begin")));
    const eerste=wacht[0],rest2=wacht.length-1;
    const straksHtml=eerste?'<span class="waarsch-status-straks">'+(niveauVan(eerste)?"Vanaf "+esc2(eerste.getAttribute("data-waarsch-vanaf"))+": code "+esc2(niveauVan(eerste))+" voor "+esc2(soortVan(eerste))
      :"Vanaf "+esc2(eerste.getAttribute("data-waarsch-vanaf"))+": "+esc2(soortVan(eerste)))+(rest2>0?" (en nog "+rest2+" aangekondigd)":"")+".</span> ":"";
    let zwaarste="";
    for(const k of geldend){const n=String(k.getAttribute("data-ui-severity")||"");if((rang[n]||0)>(rang[zwaarste]||0))zwaarste=n;}
    const soorten=[];
    for(const k of geldend){
      const kop=String(k.getAttribute("data-waarsch-kop")||(k.querySelector(":scope > h3")||{}).textContent||"").trim();
      const m=/^Code (?:geel|oranje|rood): (.+)$/i.exec(kop),soort=(m?m[1]:kop).trim();
      if(soort&&!soorten.some(x=>x.toLowerCase()===soort.toLowerCase()))soorten.push(soort);
    }
    const getoond=soorten.slice(0,3),rest=soorten.length-getoond.length,n=geldend.length,totaal=kaarten.length;
    const soortTekst=getoond.join(", ")+(rest>0?" en "+rest+" "+(rest===1?"ander type":"andere types"):"");
    html='<p class="waarsch-status-regel" data-ui-severity="'+esc2(zwaarste)+'"'+(n?"":' data-waarsch-alleen-straks="1"')+">"
      +(zwaarste?'<span class="waarsch-status-ernst">Code '+esc2(zwaarste)+"</span> ":"")
      +(n?'<span class="waarsch-status-tekst">'+n+" officiële waarschuwing"+(n===1?"":"en")+(soortTekst?": "+esc2(soortTekst):"")+".</span> ":"")
      +straksHtml
      +(el.querySelector(".waarsch-onvolledig")?'<span class="waarsch-status-onvolledig">Mogelijk niet compleet.</span> ':"")
      +'<a class="waarsch-status-link" href="#waarschuwingen">'+(totaal===1?"Bekijk de waarschuwing":"Bekijk de waarschuwingen")+"</a></p>";
  }
  el.hidden=!kaarten.length;
  if(status.innerHTML!==html)status.innerHTML=html;
}
function weatherNowWaarschuwingStatusBij(){
  const I=typeof globalThis!=="undefined"?globalThis.WeatherNowInterpretatie:null;
  const lijst=Array.isArray(S.actieveWaarschuwingen)?S.actieveWaarschuwingen:[];
  if(S.d&&typeof briefing==="function"){
    if(I&&typeof I.waarschuwingBriefingSleutel==="function"){
      if(I.waarschuwingBriefingSleutel(lijst)!==S.waarschuwingBriefingSleutel)briefing();
    }else if(lijst.length>0)briefing();
  }
  if(typeof globalThis!=="undefined"&&typeof globalThis.WeatherNowModelRisicoBij==="function")globalThis.WeatherNowModelRisicoBij();
}
/* De waarschuwingrequest start tegelijk met de weerdata (zie de load-wrapper hieronder) en wordt bij het
   renderen hergebruikt als het exact dezelfde aanvraag is. Geen vaste wachttijd: de pagina wacht nergens op. */
let weatherNowWaarschuwingVroeg=null;
/* De enige plek waar de waarschuwing-URL wordt opgebouwd (verify-final-27: één URL-eigenaar). */
function weatherNowWaarschuwingUrl(lat,lon,land){
  return "/api/waarschuwingen?lat="+lat+"&lon="+lon+(land?"&land="+encodeURIComponent(land):"");
}
function weatherNowStartWaarschuwingVroeg(lat,lon,land){
  if(weatherNowWaarschuwingVroeg){weatherNowWaarschuwingVroeg.controller.abort();weatherNowWaarschuwingVroeg=null;}
  const y=Number(lat),x=Number(lon);
  if(!Number.isFinite(y)||!Number.isFinite(x)||typeof j!=="function"||typeof AbortController!=="function")return;
  const controller=new AbortController();
  const url=weatherNowWaarschuwingUrl(y,x,land);
  const belofte=j(url,{timeoutMs:7000,signal:controller.signal});
  belofte.catch(()=>{});
  weatherNowWaarschuwingVroeg={url,controller,belofte,op:Date.now()};
}
function weatherNowWaarschuwingAanvraag(url,controller){
  const v=weatherNowWaarschuwingVroeg;weatherNowWaarschuwingVroeg=null;
  if(v&&v.url===url&&!v.controller.signal.aborted&&Date.now()-v.op<60000){
    controller.signal.addEventListener("abort",()=>v.controller.abort(),{once:true});
    return v.belofte;
  }
  if(v)v.controller.abort();
  return j(url,{timeoutMs:7000,signal:controller.signal});
}
if(typeof load==="function"&&!load.__waarschuwingVroeg){
  const basisLoadWaarschuwing=load;
  load=function(lat,lon,label,stil,opslaan,land){
    try{
      const zelfdePlek=S.lat===Number(lat)&&S.lon===Number(lon);
      const l=land!==undefined?normLand(land):(zelfdePlek?S.land:null);
      weatherNowStartWaarschuwingVroeg(lat,lon,l);
    }catch(e){}
    return basisLoadWaarschuwing.apply(this,arguments);
  };
  load.__waarschuwingVroeg=true;
}
`;
const BRIEFING_EIND_PRODUCTIE=`  weatherNowWaarschuwingStatusBij();
}
${WAARSCHUWING_PAGINA_HELPERS}
/** Vertaalt een maanfase`;

/* De ontwikkeltemplate heeft nog de historische warningstijl. De productiestijl
   houdt advisories rustig, maar maakt geel, oranje en rood wel direct visueel
   onderscheidbaar zonder een zwaar waarschuwingsvlak toe te voegen. */
const CSS_BRON=`  /* waarschuwingen */
  .waarsch{border-left:3px solid var(--carmine);padding:10px 0 10px 14px;margin-top:var(--s2)}
  .waarsch h3{font-family:var(--serif);font-weight:400;font-size:18px;margin:0 0 2px;color:var(--carmine)}
  .waarsch p{margin:0;font-size:14px;color:var(--ink-70)}`;
const CSS_PRODUCTIE=`  /* waarschuwingen */
  :root{--warning-yellow:#856000;--warning-orange:#A34712}
  html[data-thema="donker"]{--warning-yellow:#E0BD62;--warning-orange:#F09A67}
  #waarschuwingen>.msg{font-size:12.5px;color:var(--ink-45);padding:7px 0}
  .waarsch{border-left:1px solid var(--rule);padding:8px 0 8px 12px;margin-top:var(--s2)}
  .waarsch h3{font-family:var(--sans);font-weight:500;font-size:14px;line-height:1.35;margin:0 0 3px;color:var(--ink)}
  .waarsch p{margin:0;font-size:13px;line-height:1.45;color:var(--ink-70)}
.waarsch .waarsch-bronlabel,.waarsch .waarsch-bronlabel-detail{font-size:11.5px;color:var(--ink-45);margin-bottom:4px}
.waarsch .waarsch-vertaling-label{font-size:11.5px;color:var(--ink-45);margin-bottom:4px}
.waarsch .waarsch-vertaling{white-space:pre-line}
.waarsch .waarsch-origineel{white-space:pre-line}
.waarsch .waarsch-meta{margin-top:4px}
  .waarsch[data-ui-severity="geel"]{border-left:3px solid var(--warning-yellow)}
  .waarsch[data-ui-severity="geel"] h3{color:var(--warning-yellow);font-weight:600}
  .waarsch[data-ui-severity="oranje"]{border-left:3px solid var(--warning-orange)}
  .waarsch[data-ui-severity="oranje"] h3{color:var(--warning-orange);font-weight:600}
  .waarsch[data-ui-severity="rood"]{border-left:3px solid var(--carmine)}
  .waarsch[data-ui-severity="rood"] h3{color:var(--carmine);font-weight:600}
  .waarsch-details{margin-top:6px;font-size:12px;color:var(--ink-45)}
  .waarsch-details summary{display:inline;cursor:pointer;color:var(--ink-45);box-shadow:inset 0 -1px 0 var(--rule)}
  .waarsch-details summary:hover{color:var(--ink)}
  .waarsch-details p{margin-top:7px;font-size:12px;color:var(--ink-45);max-width:92ch}
  .waarsch[data-ui-severity=""]{padding-left:14px}
  .waarsch-meer{margin-top:var(--s2)}
  .waarsch-meer>summary{display:inline-flex;align-items:center;min-height:44px;padding:0 12px 0 15px;cursor:pointer;font-size:13px;color:var(--ink-70);text-decoration:underline;text-decoration-color:var(--rule);text-underline-offset:3px}
  .waarsch-meer>summary:hover{color:var(--ink)}
  .waarsch-meer[open]>summary{min-height:32px}
  .waarsch .waarsch-kern{margin-bottom:2px}
  .waarsch-volledig{margin-top:2px}
  .waarsch-volledig>summary{display:inline-block;line-height:24px;font-size:14px;color:var(--ink-70)}
  #waarschuwingstatus>.msg{font-size:12.5px;color:var(--ink-45);padding:7px 0}
  .waarsch-status-regel{margin:var(--s2) 0 0;padding:8px 0 8px 12px;border-left:3px solid var(--rule);font-size:14px;line-height:1.5;color:var(--ink)}
  .waarsch-status-regel[data-ui-severity="geel"]{border-left-color:var(--warning-yellow)}
  .waarsch-status-regel[data-ui-severity="oranje"]{border-left-color:var(--warning-orange)}
  .waarsch-status-regel[data-ui-severity="rood"]{border-left-color:var(--carmine)}
  .waarsch-status-ernst{font-weight:600;margin-right:.35em}
  .waarsch-status-regel[data-ui-severity="geel"] .waarsch-status-ernst{color:var(--warning-yellow)}
  .waarsch-status-regel[data-ui-severity="oranje"] .waarsch-status-ernst{color:var(--warning-orange)}
  .waarsch-status-regel[data-ui-severity="rood"] .waarsch-status-ernst{color:var(--carmine)}
  .waarsch-status-straks{font-weight:600}
  .waarsch-status-onvolledig{font-weight:600}
  #waarschuwingen .waarsch-onvolledig{grid-column:1/-1;margin:var(--s2) 0 0;font-size:14px;line-height:1.5;color:var(--ink);max-width:92ch}
  .waarsch-status-link{color:inherit;text-decoration:underline;text-underline-offset:3px;white-space:nowrap}
  #waarschuwingen.waarsch-blok{scroll-margin-top:16px}
  /* Kaartenraster: telefoon één kolom; tablet twee en desktop maximaal drie gelijke kolommen, nooit meer
     kolommen dan kaarten. align-items:start: een geopende uitklap rekt de buurkaarten niet uit. */
  #waarschuwingen.waarsch-blok,#waarschuwingen .waarsch-meer-raster{display:grid;grid-template-columns:minmax(0,1fr);column-gap:28px;align-items:start}
  #waarschuwingen.waarsch-blok[hidden]{display:none}
  #waarschuwingen.waarsch-blok>.waarsch-sectiekop,#waarschuwingen.waarsch-blok>.msg,#waarschuwingen.waarsch-blok>.waarsch-meer{grid-column:1/-1}
  #waarschuwingen .waarsch-sectiekop{margin-bottom:0}
  #waarschuwingen .waarsch{min-width:0;overflow-wrap:break-word}
  @media (min-width:760px){
    #waarschuwingen.waarsch-blok:not([data-waarsch-kolommen="1"]),#waarschuwingen.waarsch-blok:not([data-waarsch-kolommen="1"]) .waarsch-meer-raster{grid-template-columns:repeat(2,minmax(0,1fr))}
    /* Oneven aantal in twee kolommen: de laatste kaart neemt de volle breedte, geen lege cel. */
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"]>.waarsch:nth-of-type(3){grid-column:1/-1}
    #waarschuwingen .waarsch-meer-raster>.waarsch:nth-of-type(odd):last-of-type{grid-column:1/-1}
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="1"]>.waarsch{max-width:72ch}
  }
  @media (min-width:1100px){
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"],#waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"] .waarsch-meer-raster{grid-template-columns:repeat(3,minmax(0,1fr))}
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"]>.waarsch:nth-of-type(3){grid-column:auto}
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"] .waarsch-meer-raster>.waarsch:nth-of-type(odd):last-of-type{grid-column:auto}
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"] .waarsch-meer-raster>.waarsch:last-of-type:nth-of-type(3n+1){grid-column:1/-1}
    #waarschuwingen.waarsch-blok[data-waarsch-kolommen="3"] .waarsch-meer-raster>.waarsch:last-of-type:nth-of-type(3n+2){grid-column:span 2}
  }
  #waarschuwingen.waarsch-blok:focus{outline:none}
  /* Aanraakschermen: onzichtbaar aanraakvlak van 44px hoog (zelfde patroon als G2-C), zonder extra layouthoogte. */
  @media (pointer:coarse){
    .waarsch-volledig>summary,.waarsch-status-link{position:relative}
    .waarsch-volledig>summary::after,.waarsch-status-link::after{content:"";position:absolute;left:0;right:0;top:50%;height:44px;transform:translateY(-50%)}
  }
  .waarsch-volledig .waarsch-origineel{white-space:pre-line}
  .waarsch-volledig .waarsch-vertaling{white-space:pre-line}
  .waarsch-volledig .waarsch-bronlabel,.waarsch-volledig .waarsch-bronlabel-detail,.waarsch-volledig .waarsch-vertaling-label{margin-bottom:0}`;

function pasWarningRenderStateToe(html){
  let bron=String(html||"");
  for(const [label,oud,nieuw] of [
    ["waarschuwing-laadstatus",START_BRON,START_PRODUCTIE],
    ["waarschuwing-vroege-aanvraag",AANVRAAG_BRON,AANVRAAG_PRODUCTIE],
    ["waarschuwing-samenvoegen",UNIEK_BRON,UNIEK_PRODUCTIE],
    ["waarschuwing-dekkingpresentatie",DEKKING_BRON,DEKKING_PRODUCTIE],
    ["waarschuwing-kaartpresentatie",EIND_BRON,EIND_PRODUCTIE],
    ["waarschuwing-foutpresentatie",FOUT_BRON,FOUT_PRODUCTIE],
    ["waarschuwing-briefing-hertekenbeleid",BRIEFING_EIND_BRON,BRIEFING_EIND_PRODUCTIE],
    ["waarschuwing-stijl",CSS_BRON,CSS_PRODUCTIE]
  ]){
    const aantal=bron.split(oud).length-1;
    if(aantal!==1)throw new Error(label+" bronanker ontbreekt of is dubbel: "+aantal);
    bron=bron.replace(oud,nieuw);
  }
  for(const [label,productie] of [
    ["waarschuwing-laadstatus",START_PRODUCTIE],
    ["waarschuwing-vroege-aanvraag",AANVRAAG_PRODUCTIE],
    ["waarschuwing-samenvoegen",UNIEK_PRODUCTIE],
    ["waarschuwing-dekkingpresentatie",DEKKING_PRODUCTIE],
    ["waarschuwing-kaartpresentatie",EIND_PRODUCTIE],
    ["waarschuwing-foutpresentatie",FOUT_PRODUCTIE],
    ["waarschuwing-briefing-hertekenbeleid",BRIEFING_EIND_PRODUCTIE],
    ["waarschuwing-stijl",CSS_PRODUCTIE]
  ]){
    if((bron.split(productie).length-1)!==1)throw new Error(label+" ontbreekt of is dubbel na base-build.");
  }
  return bron;
}

module.exports=Object.freeze({
  weatherNowWaarschuwingElders,
  weatherNowWaarschuwingInhoudSleutel,weatherNowWaarschuwingenSamenvoegen,weatherNowWaarschuwingKern,weatherNowWaarschuwingKaartSleutel,
  WAARSCHUWING_KERN_MAX,WAARSCHUWING_PAGINA_HELPERS,
  AANVRAAG_BRON,AANVRAAG_PRODUCTIE,UNIEK_BRON,UNIEK_PRODUCTIE,
  START_BRON,START_PRODUCTIE,DEKKING_BRON,DEKKING_PRODUCTIE,
  EIND_BRON,EIND_PRODUCTIE,FOUT_BRON,FOUT_PRODUCTIE,
  BRIEFING_EIND_BRON,BRIEFING_EIND_PRODUCTIE,
  CSS_BRON,CSS_PRODUCTIE,pasWarningRenderStateToe
});

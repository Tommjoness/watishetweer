"use strict";

const assert=require("assert");
const {
  analyseerNeerslagData,
  metDagAnalyses,
  analyseerDagData,
  neerslagZin,
  neerslagKorteWeergave,
  dagHoeveelheidZin,
  hoeveelheidTekst,
  laterVandaagNeerslag,
  providerNaarMinuten,
  statusRang
}=require("./interpretatie-engine.js");

function tijdenVanaf(datum,beginUur,aantal){
  const start=Date.UTC(+datum.slice(0,4),+datum.slice(5,7)-1,+datum.slice(8,10),beginUur,0);
  return Array.from({length:aantal},(_,i)=>new Date(start+i*3600000).toISOString().slice(0,16));
}

function kwartierenVanaf(datum,beginUur,aantal){
  const start=Date.UTC(+datum.slice(0,4),+datum.slice(5,7)-1,+datum.slice(8,10),beginUur,0);
  return Array.from({length:aantal},(_,i)=>new Date(start+i*15*60000).toISOString().slice(0,16));
}

function basis(opties){
  opties=opties||{};
  const datum="2026-07-31";
  const hourlyTime=opties.hourlyTime||tijdenVanaf(datum,17,9); // 17:00 t/m 01:00
  const minTime=opties.minTime||kwartierenVanaf(datum,18,17);  // 18:00 t/m 22:00
  const kans=opties.kans||hourlyTime.map(()=>4);
  const uurMm=opties.uurMm||hourlyTime.map(()=>0);
  const uurCode=opties.uurCode||hourlyTime.map(()=>3);
  const minMm=opties.minMm||minTime.map(()=>0);
  const minCode=opties.minCode||minTime.map(()=>3);
  return {
    current:{
      time:opties.nu||datum+"T19:00",
      interval:900,
      precipitation:opties.currentMm||0,
      weather_code:opties.currentCode===undefined?3:opties.currentCode
    },
    hourly:{
      time:hourlyTime,
      precipitation_probability:kans,
      precipitation:uurMm,
      weather_code:uurCode
    },
    minutely_15:{
      time:minTime,
      precipitation:minMm,
      weather_code:minCode,
      rain:minMm.map(()=>0),
      showers:minMm.map(()=>0),
      snowfall:minMm.map(()=>0)
    },
    daily:{time:[datum,"2026-08-01"]}
  };
}

let geslaagd=0;
function test(naam,fn){
  try{ fn(); geslaagd++; console.log("OK  "+naam); }
  catch(e){ console.error("FOUT "+naam+"\n  "+e.message); process.exitCode=1; }
}

test("verlopen 23% telt niet mee voor de komende twee uur",()=>{
  const d=basis();
  // 19:00 is de kans over 18:00-19:00 en raakt het toekomstige venster niet.
  d.hourly.precipitation_probability[2]=23; // tijd 19:00
  d.hourly.precipitation_probability[3]=4;  // tijd 20:00
  d.hourly.precipitation_probability[4]=4;  // tijd 21:00
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.kans,4);
  assert.equal(a.status,"ZEER_KLEINE_KANS");
});

test("optie 1 wordt exact en zonder absolute droogclaim gevormd",()=>{
  const a=analyseerNeerslagData(basis(),120);
  assert.equal(neerslagZin(a),
    "De kans op neerslag in de komende twee uur is zeer klein (hoogste uurkans 4%).");
  assert(!/blijft.*droog/i.test(neerslagZin(a)));
});

test("droge verwachting noemt nergens 0% of 0,0 mm",()=>{
  for(const duur of [60,120,180,360]){
    const d=basis({kans:Array(9).fill(0)});
    const a=analyseerNeerslagData(d,duur);
    const zin=neerslagZin(a),kort=neerslagKorteWeergave(a);
    assert(/wordt er geen neerslag verwacht/.test(zin),zin);
    assert(!/0%|0,0 mm/.test(zin+" "+kort.hoofd+" "+kort.detail),zin);
    assert.equal(kort.hoofd,"Droog");
  }
});

test("om 19:47 omvat komend uur beide overlappende uurvakken",()=>{
  const d=basis({nu:"2026-07-31T19:47"});
  d.hourly.precipitation_probability[3]=4;  // 19:00-20:00
  d.hourly.precipitation_probability[4]=12; // 20:00-21:00
  const a=analyseerNeerslagData(d,60);
  assert.equal(a.begin,"19:47");
  assert.equal(a.eind,"20:47");
  assert.equal(a.kans,12);
  assert.equal(a.kansDekking,1);
});

test("positieve hoeveelheid onder 0,1 mm wordt niet als 0,0 verborgen",()=>{
  assert.equal(hoeveelheidTekst(0.04),"<0,1 mm");
  const d=basis();
  d.minutely_15.precipitation[5]=0.04;
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.status,"SPOORHOEVEELHEID");
  assert(/<0,1 mm/.test(neerslagZin(a)));
});

test("grote kans zonder hoeveelheid wordt begrijpelijk uitgelegd",()=>{
  const d=basis();
  d.hourly.precipitation_probability[3]=80;
  d.hourly.precipitation_probability[4]=75;
  const a=analyseerNeerslagData(d,120),zin=neerslagZin(a);
  assert.equal(a.status,"GROTE_KANS_ZONDER_HOEVEELHEID");
  assert(/kans op neerslag.*groot/.test(zin),zin);
  assert(/geen meetbare hoeveelheid.*onzeker/.test(zin),zin);
  assert(!/0,0 mm/.test(zin),zin);
});

test("meetbare sneeuw gebruikt toekomstig neerslagtype",()=>{
  const d=basis();
  d.minutely_15.precipitation[5]=0.2;
  d.minutely_15.weather_code[5]=73;
  d.hourly.precipitation_probability[3]=70;
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.status,"NEERSLAG_VERWACHT");
  assert.equal(a.soort,"sneeuw");
  assert(/sneeuw verwacht/.test(neerslagZin(a)));
});

test("recente neerslag is alleen 'nu' bij passende actuele weercode",()=>{
  const droogCode=basis({currentMm:0.2,currentCode:3});
  assert.notEqual(analyseerNeerslagData(droogCode,120).status,"NEERSLAG_NU");
  const regenCode=basis({currentMm:0.2,currentCode:61});
  assert.equal(analyseerNeerslagData(regenCode,120).status,"NEERSLAG_NU");
});

test("onvoldoende tijdsdekking geeft geen stellige uitspraak",()=>{
  const d=basis({
    hourlyTime:["2026-07-31T19:00","2026-07-31T20:00"],
    kans:[4,4],uurMm:[0,0],uurCode:[3,3],
    minTime:["2026-07-31T19:15","2026-07-31T19:30","2026-07-31T19:45","2026-07-31T20:00"],
    minMm:[0,0,0,0],minCode:[3,3,3,3]
  });
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.genoeg,false);
  assert.equal(a.status,"ONVOLDOENDE_DATA");
  assert(/ontbreken voldoende consistente gegevens/.test(neerslagZin(a)));
});

test("ontbrekende kans wordt niet stilletjes nul",()=>{
  const d=basis({kans:Array(9).fill(null)});
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.kans,null);
  assert.equal(a.genoeg,false);
});

test("exact dubbel provider-tijdstip verlaagt zekerheid",()=>{
  const d=basis();
  // Open-Meteo's vaste response-as hoort rond DST gewoon unieke labels te
  // blijven leveren. Een exact dubbel label binnen het actieve venster is dus
  // ambigue/corrupte providerdata en moet fail-closed blijven.
  d.hourly.time[4]=d.hourly.time[3];
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.genoeg,false);
  assert.equal(a.reden,"dubbel provider-tijdstip");
});

test("exact dubbel provider-tijdstip buiten het onderzochte venster verlaagt de zekerheid niet",()=>{
  const d=basis();
  // Beide intervallen eindigen ruim voor het venster 19:00-21:00. Oude
  // corrupte data mag een actuele conclusie niet ongeldig maken.
  d.hourly.time[1]=d.hourly.time[0];
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.genoeg,true);
  assert.equal(a.reden,null);
});

test("ongeldige negatieve neerslag en kansen buiten 0-100 zijn ongeldig en worden nooit stil 0% of 100%",()=>{
  const d=basis();
  d.minutely_15.precipitation.fill(-2);
  d.hourly.precipitation.fill(-3);
  d.hourly.precipitation_probability.fill(180);
  const a=analyseerNeerslagData(d,120);
  assert.equal(a.hoeveelheid,0);
  assert.equal(a.kans,null,"een kans van 180% is ongeldig, niet begrensd naar 100%");
  assert.equal(a.genoeg,false);
  assert.equal(a.status,"ONVOLDOENDE_DATA");
});

test("neerslagkans: alleen ruwe getallen binnen 0 tot en met 100 en veilig geparste cijfertekst zijn geldig",()=>{
  const {kansGetal}=require("./interpretatie-engine.js");
  for(const v of [0,0.4,9.49,9.5,99.9,100,"0","7","9.5","100"," 12 "])assert.notEqual(kansGetal(v),null,String(v)+" hoort geldig te zijn");
  assert.equal(kansGetal(9.49),9.49,"geen afronding vóór de validatie");
  for(const v of [-5,-0.4,-1e-9,100.4,101,150,NaN,Infinity,-Infinity,false,true,[],[7],{},"",
    " ","x","7%","-5","1e1","0x10","0b1","Infinity","NaN",null,undefined,"7,5","1 2"])assert.equal(kansGetal(v),null,JSON.stringify(v)+" hoort ongeldig te zijn");
});

test("ongeldige kansen in de reeks tellen als ontbrekend en veranderen nooit een geldige kans",()=>{
  for(const ongeldig of [-5,-0.4,100.4,150,false,true,[],"",NaN,Infinity]){
    const d=basis();
    d.hourly.precipitation_probability.fill(ongeldig);
    const a=analyseerNeerslagData(d,60);
    assert.equal(a.kans,null,JSON.stringify(ongeldig));
    assert.equal(a.genoeg,false,JSON.stringify(ongeldig));
    assert.equal(a.status,"ONVOLDOENDE_DATA",JSON.stringify(ongeldig));
  }
  const d=basis();
  d.hourly.precipitation_probability.fill(40);
  d.hourly.precipitation_probability[1]=-5;
  assert.equal(analyseerNeerslagData(d,120).kans,40,"een ongeldig uur beïnvloedt het maximum van de geldige uren niet");
});

test("status en categorie volgen dezelfde afgeronde kans (decimale grenzen)",()=>{
  const verwacht=[[0.49,0,"GEEN_KANS"],[0.5,1,"ZEER_KLEINE_KANS"],[9.49,9,"ZEER_KLEINE_KANS"],[9.5,10,"KLEINE_KANS"],[29.49,29,"KLEINE_KANS"],[29.5,30,"MOGELIJKE_NEERSLAG"],
    [69.49,69,"MOGELIJKE_NEERSLAG"],[69.5,70,"GROTE_KANS_ZONDER_HOEVEELHEID"],[99.9,100,"GROTE_KANS_ZONDER_HOEVEELHEID"]];
  for(const [ruw,kans,status] of verwacht){
    const d=basis();
    d.hourly.precipitation_probability.fill(ruw);d.hourly.precipitation.fill(0);d.minutely_15.precipitation.fill(0);
    const a=analyseerNeerslagData(d,60);
    assert.equal(a.kans,kans,ruw+"%");
    assert.equal(a.status,status,ruw+"%: status volgt de afgeronde kans");
  }
});

test("dagrijen delen alleen identieke analyses binnen dezelfde render",()=>{
  const d=basis(),tijd=d.current.time;
  const lees=()=>analyseerDagData(d,0,tijd);
  const a=metDagAnalyses(()=>{
    const eerste=lees();
    assert.strictEqual(lees(),eerste);
    assert.notStrictEqual(metDagAnalyses(lees),eerste);
    assert.strictEqual(lees(),eerste);
    assert.notStrictEqual(analyseerDagData(d,1,tijd),eerste);
    assert.notStrictEqual(analyseerDagData(d,0,123),eerste);
    assert.notStrictEqual(analyseerDagData(d,0,"2026-07-31T20:00"),eerste);
    assert.notStrictEqual(analyseerDagData(basis(),0,tijd),lees());
    return eerste;
  });
  assert.equal(a.kans,4);
  d.hourly.precipitation_probability[3]=90;
  assert.equal(metDagAnalyses(lees).kans,90);
  assert.throws(()=>metDagAnalyses(()=>{lees();throw new Error("tekenfout");}),/tekenfout/);
  d.hourly.precipitation_probability[3]=65;
  assert.equal(lees().kans,65);
  assert.notStrictEqual(lees(),lees());
});

test("daganalyse van vandaag sluit verlopen dagpiek uit",()=>{
  const d=basis();
  d.hourly.precipitation_probability[2]=94; // uur tot 19:00, precies verlopen
  d.hourly.precipitation_probability[3]=4;
  d.hourly.precipitation_probability[4]=3;
  d.hourly.precipitation_probability[5]=2;
  d.hourly.precipitation_probability[6]=1;
  d.hourly.precipitation_probability[7]=0;
  const a=analyseerDagData(d,0);
  assert.equal(a.kans,4);
});

test("meer kans leidt nooit tot een drogere status",()=>{
  const waarden=[0,1,19,20,39,40,69,70,100];
  let vorige=-Infinity;
  for(const v of waarden){
    const d=basis();
    d.hourly.precipitation_probability[3]=v;
    d.hourly.precipitation_probability[4]=v;
    const rang=statusRang(analyseerNeerslagData(d,120).status);
    assert(rang>=vorige,"rang daalde bij "+v+"%: "+rang+" < "+vorige);
    vorige=rang;
  }
});

test("meetbare hoeveelheid is nooit droger dan alleen kans",()=>{
  const d0=basis();
  const r0=statusRang(analyseerNeerslagData(d0,120).status);
  const d1=basis(); d1.minutely_15.precipitation[5]=0.12;
  const r1=statusRang(analyseerNeerslagData(d1,120).status);
  assert(r1>r0);
});

test("alle kans-zonder-hoeveelheidstakken leggen het signaal uit zonder 0,0 mm",()=>{
  const kansen=[1,19,20,39,40,69,70,100];
  for(const kans of kansen){
    const d=basis();
    d.hourly.precipitation_probability[3]=kans;
    d.hourly.precipitation_probability[4]=kans;
    const a=analyseerNeerslagData(d,120),zin=neerslagZin(a);
    assert(!/0,0 mm/.test(zin),kans+"%: "+zin);
    assert(!/Maximale kans: 0%/.test(zin),kans+"%: "+zin);
  }
});

test("daghoeveelheid gebruikt taal in plaats van droge nul",()=>{
  assert.equal(dagHoeveelheidZin(0),"Voor vandaag wordt er geen neerslag verwacht.");
  assert.equal(dagHoeveelheidZin(0.04),"Voor vandaag worden hooguit enkele druppels verwacht.");
  assert(!/0,0 mm/.test(dagHoeveelheidZin(0)));
});

/* "Later vandaag" in de briefing gebruikt dezelfde uurperiodes als uurtabel en
   dagrij: de waarde met tijdstempel 00:00 van morgen is het uur 23:00-24:00
   van vandaag. Eerder viel dat laatste uur weg en noemde de briefing 84% terwijl
   uurtabel en de rij "Vandaag" 89% toonden (eigenaar, 30 september 2026). */
test("later vandaag telt het uur 23:00-24:00 mee en gisteren niet",()=>{
  const tijden=tijdenVanaf("2026-09-30",0,27); // 30-09 00:00 t/m 01-10 02:00
  const kans=tijden.map(t=>{
    if(t==="2026-09-30T00:00")return 99;   // hoort bij 29-09 23:00-24:00
    if(t==="2026-09-30T23:00")return 84;   // 22:00-23:00
    if(t==="2026-10-01T00:00")return 89;   // 23:00-24:00 van vandaag
    if(t==="2026-10-01T01:00")return 98;   // morgen 00:00-01:00
    return 10;
  });
  const data={timezone:"Europe/Amsterdam",utc_offset_seconds:7200,current:{time:"2026-09-30T12:00"},
    hourly:{time:tijden,precipitation_probability:kans}};
  const twee={genoeg:true,eindMin:providerNaarMinuten("2026-09-30T14:00",7200)};
  assert.deepEqual(laterVandaagNeerslag(data,twee),{kans:89});
  /* Staat het hoogste uur al binnen het twee-uursvenster, dan telt het niet. */
  const vroeg=kans.map((k,i)=>tijden[i]==="2026-09-30T14:00"?100:k);
  assert.deepEqual(laterVandaagNeerslag({...data,hourly:{time:tijden,precipitation_probability:vroeg}},twee),{kans:89});
  /* Na 22:00 blijft er maar één uur over: te weinig voor een uitspraak. */
  const laat={genoeg:true,eindMin:providerNaarMinuten("2026-09-30T23:00",7200)};
  assert.equal(laterVandaagNeerslag(data,laat),null);
  assert.equal(laterVandaagNeerslag(data,{genoeg:false,eindMin:0}),null);
});

if(process.exitCode){
  console.error("\nInterpretatie-engine: minstens één test mislukt.");
}else{
  console.log("\nInterpretatie-engine: "+geslaagd+" scenario's geslaagd.");
}
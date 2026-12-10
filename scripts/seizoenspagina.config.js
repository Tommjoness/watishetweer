"use strict";

/* Seizoenspagina's: vaste, jaarlijks terugkerende URL's met de echte
   verwachting zodra de dag binnen het verwachtingsvenster valt. Iedere pagina
   is alleen configuratie; het sjabloon en de runtime zijn gedeeld. Teksten met
   {plaatshouders} vult de runtime in. */

const {LOCATIES,BASIS_URL}=require("./seo-locations.config.js");

function plaatsroute(slug){
  const loc=LOCATIES.find(l=>l.slug===slug);
  if(!loc)throw new Error(`Seizoenspagina verwijst naar onbekende plaatsroute: ${slug}`);
  return {naam:loc.naam,lat:loc.lat,lon:loc.lon,href:`/weer/${loc.slug}/`};
}

const VAKANTIE_VOORAF="De {vakantie} begint {landelijk}op {start}. Vanaf {datum} is hier de eerste weersverwachting voor de vakantiedagen beschikbaar. Die kan nog veranderen.";

const SEIZOENSPAGINAS=Object.freeze([
  Object.freeze({
    slug:"witte-kerst",
    /* Verwante pagina's voor dezelfde weken (eigenaar, 12 oktober). */
    zieOok:["kerstvakantie","oud-en-nieuw"],
    naam:"Witte kerst",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    ochtendUur:9,
    dagen:[{maand:12,dag:25,label:"Eerste kerstdag"},{maand:12,dag:26,label:"Tweede kerstdag"}],
    titel:"Witte kerst {jaar}: krijgen we sneeuw met kerst?",
    beschrijving:"Krijgen we een witte kerst in {jaar}? Vanaf {datum} het verwachte sneeuwdek van Groningen tot Maastricht, plus alle witte kersten sinds 1901.",
    intro:"Krijgen we een witte kerst? Zolang de kerstdagen buiten de 7-daagse verwachting vallen, is dat niet betrouwbaar te zeggen. Zodra elke kerstdag binnen die termijn valt, tonen we het verwachte sneeuwdek van Groningen tot Maastricht.",
    uitleg:{
      kop:"Wanneer is het een witte kerst?",
      alineas:[
        "Er is officieel sprake van een witte kerst wanneer er in De Bilt op beide kerstdagen een gesloten sneeuwdek wordt gemeten. Sinds 1901 gebeurde dat acht keer; de laatste keer was in 2010."
      ],
      vragen:[
        {kop:"Waarom is sneeuw met kerst niet altijd een officiële witte kerst?",antwoord:"Een paar sneeuwvlokken tijdens kerst zijn niet genoeg. Voor een officiële witte kerst moet in De Bilt op zowel 25 als 26 december om 09:00 uur een gesloten sneeuwdek liggen. Elders in Nederland kan het wit zijn terwijl aan die landelijke definitie niet wordt voldaan."},
        {kop:"Wanneer hadden we voor het laatst een witte kerst?",antwoord:"Volgens het KNMI waren er sinds 1901 acht officiële witte kersten: in 1906, 1938, 1940, 1950, 1964, 1981, 2009 en 2010. De laatste twee volgden dus direct op elkaar. In De Bilt lag er in 2009 op eerste kerstdag 9 centimeter sneeuw en op tweede kerstdag 4 centimeter; in 2010 op beide dagen 5 centimeter."}
      ],
      bron:{naam:"KNMI",url:"https://www.knmi.nl/nederland-nu/klimatologie/lijsten/wittekerst"},
      /* De officiële witte kersten volgens de KNMI-lijst hierboven; voedt de tijdlijn (G2-B).
         seizoenspagina.test.js bewaakt dat de vraagtekst dezelfde jaren en hetzelfde aantal noemt. */
      witteKersten:[1906,1938,1940,1950,1964,1981,2009,2010]
    },
    teksten:{
      /* Kort antwoord boven de melding zolang de kerstdagen buiten de verwachting vallen (G2-B). */
      labelVer:"Nog te vroeg",
      /* Inleiding zodra (een van) de kerstdagen binnen de verwachting valt (E1, eigenaar 24 november). */
      introVenster:"Krijgen we een witte kerst? Hieronder staat het verwachte sneeuwdek van Groningen tot Maastricht, per kerstdag zodra die binnen de 7-daagse verwachting valt.",
      /* Kort antwoord (G2-B, eigenaar 23 november): de datum waarop de verwachting verschijnt.
         Harde spatie vóór de punt: een regel begint nooit met "·". */
      ver:"Verwachting vanaf {datum}\u00a0· tweede kerstdag volgt op {datum2}",
      aftellenMeer:"Nog {n} dagen tot {dag}.",
      aftellenGetal:"dagen tot {dag}",
      aftellenMorgen:"Morgen is het {dag}.",
      aftellenVandaag:"Vandaag is het {dag}.",
      allemaal:"Volgens de huidige verwachting ligt er op beide kerstdagen sneeuw in {plaats}. Blijft dat zo, dan is het officieel een witte kerst.",
      nietOp:"Volgens de huidige verwachting wordt het geen officiële witte kerst: in {plaats} ligt op {dag} geen sneeuwdek.",
      onbekend:"Of het een officiële witte kerst wordt, is nog niet te beoordelen: de sneeuwdekgegevens voor {plaats} zijn niet voor beide kerstdagen beschikbaar.",
      totNuToe:"Volgens de huidige verwachting ligt er op {dag} sneeuw in {plaats}. De verwachting voor {volgende} verschijnt op {datum}.",
      dagLater:"{dag}: de verwachting verschijnt op {datum}.",
      toelichting:"Sneeuwdek is de verwachte sneeuwhoogte in de ochtend. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      {naam:"De Bilt",lat:52.0989,lon:5.1797,officieel:true},
      plaatsroute("amsterdam"),
      plaatsroute("rotterdam"),
      plaatsroute("utrecht"),
      plaatsroute("groningen"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"oud-en-nieuw",
    /* Verwante pagina's voor dezelfde weken (eigenaar, 12 oktober). */
    zieOok:["witte-kerst","kerstvakantie"],
    naam:"Oud en nieuw",
    soort:"middernacht",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* De nacht loopt door tot 1 januari 02:00: die dag moet ook in het venster vallen. */
    extraDagen:1,
    uren:[22,23,24,25,26],
    middernachtUur:24,
    stootDrempel:50,
    mistZicht:1000,
    dagen:[{maand:12,dag:31,label:"Oudejaarsdag"}],
    titel:"Weer oud en nieuw {jaar}: neerslag, wind en mist rond middernacht",
    beschrijving:"Hoe wordt het weer met oud en nieuw {jaar}? Vanaf {datum} staat hier de verwachting voor neerslag, wind en mist rond middernacht in zeven grote plaatsen in Nederland.",
    intro:"Hoe wordt het weer met oud en nieuw? Zodra de nacht binnen de 7-daagse verwachting valt, staat hier per plaats de verwachting van 22:00 tot 02:00: neerslag, wind, temperatuur en mist, voor zeven grote plaatsen verspreid over Nederland.",
    uitleg:{
      kop:"Waar let je op rond middernacht?",
      alineas:[
        "Rond de jaarwisseling zijn vooral neerslag, wind en zicht van belang. Bij harde windstoten waait vuurwerk sneller af. Bij weinig wind en mist blijft vuurwerkrook langer hangen, waardoor je minder ver kunt zien."
      ]
    },
    teksten:{
      ver:"De verwachting voor de nacht van oud en nieuw verschijnt hier op {datum}, zodra die binnen de 7-daagse verwachting valt.",
      aftellenMeer:"Nog {n} dagen tot {dag}.",
      aftellenGetal:"dagen tot {dag}",
      aftellenMorgen:"Morgen is het {dag}.",
      aftellenVandaag:"Vandaag is het {dag}.",
      aftellenBezig:"De nacht van oud en nieuw is nu bezig.",
      nachtKop:"Rond middernacht",
      droogOveral:"Rond middernacht blijft het volgens de huidige verwachting overal droog.",
      neerslagIn:"Rond middernacht valt er volgens de huidige verwachting neerslag in {plaatsen}.",
      stotenIn:"Windstoten van {kmh} km/u of meer in {plaatsen}.",
      mistIn:"Kans op mist (zicht onder 1 km) in {plaatsen}.",
      dagLater:"{dag}: de verwachting verschijnt op {datum}.",
      toelichting:"Neerslag is opgeteld over 22:00 tot 02:00, met de hoogste kans in één uur. Wind is het gemiddelde met de hoogste windstoot; temperatuur en windrichting gelden voor middernacht. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("amsterdam"),
      plaatsroute("rotterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("groningen"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"herfstvakantie",
    naam:"Herfstvakantie",
    soort:"vakantie",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* Adviesdata van het ministerie van OCW per regio (rijksoverheid.nl). Ieder
       jaar een regel erbij; ontbreekt het volgende jaar, dan zegt de pagina dat
       de data nog niet bekend zijn. */
    perioden:{
      2026:[{regio:"noord",van:"2026-10-10",tot:"2026-10-18"},{regio:"midden",van:"2026-10-17",tot:"2026-10-25"},{regio:"zuid",van:"2026-10-17",tot:"2026-10-25"}],
      2027:[{regio:"noord",van:"2027-10-16",tot:"2027-10-24"},{regio:"midden",van:"2027-10-16",tot:"2027-10-24"},{regio:"zuid",van:"2027-10-23",tot:"2027-10-31"}]
    },
    titel:"Weer herfstvakantie {jaar}: regen, zon en temperatuur per dag",
    beschrijving:"Hoe wordt het weer in de herfstvakantie {jaar}? Per dag regen, zon en temperatuur in zeven grote plaatsen, met de vakantiedata voor regio noord, midden en zuid.",
    intro:"Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen.",
    uitleg:{
      kop:"Wanneer is de herfstvakantie?",
      alineas:[
        "De herfstvakantie valt niet overal tegelijk: Nederland is voor de schoolvakanties ingedeeld in regio noord, midden en zuid. Dit zijn de adviesdata van het ministerie van OCW; scholen mogen daarvan afwijken. Kijk bij twijfel in de schoolgids."
      ],
      bron:{naam:"Rijksoverheid",url:"https://www.rijksoverheid.nl/onderwerpen/schoolvakanties/overzicht-schoolvakanties-per-schooljaar"}
    },
    teksten:{
      ver:VAKANTIE_VOORAF,
      onbekend:"De data van de herfstvakantie {jaar} zijn nog niet bekend.",
      aftellenMeer:"Nog {n} dagen tot de herfstvakantie{regio}.",
      aftellenGetal:"dagen tot de herfstvakantie{regio}",
      aftellenMorgen:"Morgen begint de herfstvakantie{regio}.",
      aftellenVandaag:"Vandaag begint de herfstvakantie{regio}.",
      bezig:"Het is herfstvakantie in regio {regios}.",
      overal:"Het is overal herfstvakantie.",
      begintNog:"In regio {regios} begint de vakantie op {datum}.",
      allesDroog:"Volgens de huidige verwachting blijft het op alle {m} vakantiedagen in de verwachting overwegend droog.",
      deelsDroog:"Volgens de huidige verwachting {zijn} {n} van de {m} vakantiedagen in de verwachting overwegend droog.",
      nietsDroog:"Volgens de huidige verwachting valt er op alle {m} vakantiedagen in de verwachting in een groot deel van het land regen.",
      dagDroog:"Volgens de huidige verwachting blijft het op {dag} overwegend droog.",
      dagNat:"Volgens de huidige verwachting valt er op {dag} in een groot deel van het land regen.",
      later:"De vakantiedagen tot en met {tot} verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen.",
      toelichting:"Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm regen of meer. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("groningen"),
      plaatsroute("zwolle"),
      plaatsroute("amsterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"kerstvakantie",
    /* Verwante pagina's voor dezelfde weken (eigenaar, 12 oktober). */
    zieOok:["witte-kerst","oud-en-nieuw"],
    naam:"Kerstvakantie",
    soort:"vakantie",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* Data van de Rijksoverheid (overzicht schoolvakanties per schooljaar); de
       kerstvakantie valt in alle regio's tegelijk. Ieder jaar een regel erbij. */
    perioden:{
      2026:[{regio:"noord",van:"2026-12-19",tot:"2027-01-03"},{regio:"midden",van:"2026-12-19",tot:"2027-01-03"},{regio:"zuid",van:"2026-12-19",tot:"2027-01-03"}],
      2027:[{regio:"noord",van:"2027-12-25",tot:"2028-01-09"},{regio:"midden",van:"2027-12-25",tot:"2028-01-09"},{regio:"zuid",van:"2027-12-25",tot:"2028-01-09"}]
    },
    titel:"Weer kerstvakantie {jaar}: regen, sneeuw en temperatuur per dag",
    beschrijving:"Hoe wordt het weer in de kerstvakantie {jaar}? Per dag regen, sneeuw, zon en temperatuur in zeven grote plaatsen, met de vakantiedata.",
    intro:"Per dag de verwachting voor regen, sneeuw, zon en temperatuur in zeven grote plaatsen.",
    uitleg:{
      kop:"Wanneer is de kerstvakantie?",
      alineas:[
        "De kerstvakantie valt in regio noord, midden en zuid tegelijk. Dit zijn de vastgestelde data van de Rijksoverheid. Scholen in het basisonderwijs en voortgezet onderwijs mogen hier alleen in bijzondere situaties met toestemming van het ministerie van OCW van afwijken. Mbo-instellingen, hogescholen en universiteiten bepalen hun vakantiedata zelf. Kijk bij twijfel in de schoolgids."
      ],
      bron:{naam:"Rijksoverheid",url:"https://www.rijksoverheid.nl/onderwerpen/schoolvakanties/overzicht-schoolvakanties-per-schooljaar"}
    },
    teksten:{
      ver:VAKANTIE_VOORAF,
      onbekend:"De data van de kerstvakantie {jaar} zijn nog niet bekend.",
      aftellenMeer:"Nog {n} dagen tot de kerstvakantie{regio}.",
      aftellenGetal:"dagen tot de kerstvakantie{regio}",
      aftellenMorgen:"Morgen begint de kerstvakantie{regio}.",
      aftellenVandaag:"Vandaag begint de kerstvakantie{regio}.",
      bezig:"Het is kerstvakantie in regio {regios}.",
      overal:"Het is kerstvakantie.",
      begintNog:"In regio {regios} begint de vakantie op {datum}.",
      allesDroog:"Volgens de huidige verwachting blijft het op alle {m} vakantiedagen in de verwachting overwegend droog.",
      deelsDroog:"Volgens de huidige verwachting {zijn} {n} van de {m} vakantiedagen in de verwachting overwegend droog.",
      nietsDroog:"Volgens de huidige verwachting valt er op alle {m} vakantiedagen in de verwachting in een groot deel van het land neerslag.",
      dagDroog:"Volgens de huidige verwachting blijft het op {dag} overwegend droog.",
      dagNat:"Volgens de huidige verwachting valt er op {dag} in een groot deel van het land neerslag.",
      later:"De vakantiedagen tot en met {tot} verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen.",
      toelichting:"Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm neerslag of meer. Sneeuw is de verwachte hoeveelheid verse sneeuw op die dag. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("groningen"),
      plaatsroute("zwolle"),
      plaatsroute("amsterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"voorjaarsvakantie",
    naam:"Voorjaarsvakantie",
    soort:"vakantie",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* Adviesdata van het ministerie van OCW per regio (rijksoverheid.nl), per schooljaar onder het kalenderjaar van de vakantie. */
    perioden:{
      2027:[{regio:"noord",van:"2027-02-20",tot:"2027-02-28"},{regio:"midden",van:"2027-02-20",tot:"2027-02-28"},{regio:"zuid",van:"2027-02-13",tot:"2027-02-21"}],
      2028:[{regio:"noord",van:"2028-02-19",tot:"2028-02-27"},{regio:"midden",van:"2028-02-26",tot:"2028-03-05"},{regio:"zuid",van:"2028-02-26",tot:"2028-03-05"}]
    },
    titel:"Weer voorjaarsvakantie {jaar}: regen, sneeuw en temperatuur per dag",
    beschrijving:"Hoe wordt het weer in de voorjaarsvakantie {jaar}? Per dag regen, sneeuw, zon en temperatuur in zeven grote plaatsen, met de vakantiedata voor regio noord, midden en zuid.",
    intro:"Per dag de verwachting voor regen, sneeuw, zon en temperatuur in zeven grote plaatsen.",
    uitleg:{
      kop:"Wanneer is de voorjaarsvakantie?",
      alineas:[
        "De voorjaarsvakantie valt niet overal tegelijk: Nederland is voor de schoolvakanties ingedeeld in regio noord, midden en zuid. Dit zijn de adviesdata van het ministerie van OCW; scholen mogen daarvan afwijken. Kijk bij twijfel in de schoolgids."
      ],
      /* Jaarspecifiek (rijksoverheid.nl, overzicht schoolvakanties 2026-2027): staat bij de tabel van dat jaar. */
      perJaar:{
        2027:["In 2027 vallen de adviesdata voor regio zuid niet samen met carnaval. Scholen mogen van de adviesdata afwijken. Kijk voor de vakantiedata van je eigen school in de schoolgids of op de website van de school."]
      },
      bron:{naam:"Rijksoverheid",url:"https://www.rijksoverheid.nl/onderwerpen/schoolvakanties/overzicht-schoolvakanties-per-schooljaar"}
    },
    teksten:{
      ver:VAKANTIE_VOORAF,
      /* Vooraf per regio (of alleen de gekozen regio) wanneer de eerste verwachting verschijnt (SEO-03). */
      verPerRegio:"In regio {regios} begint de {vakantie} op {start}; de eerste weersverwachting voor die vakantiedagen verschijnt hier vanaf {datum}.",
      verSlot:"De verwachting kan daarna nog veranderen.",
      onbekend:"De data van de voorjaarsvakantie {jaar} zijn nog niet bekend.",
      aftellenMeer:"Nog {n} dagen tot de voorjaarsvakantie{regio}.",
      aftellenGetal:"dagen tot de voorjaarsvakantie{regio}",
      aftellenMorgen:"Morgen begint de voorjaarsvakantie{regio}.",
      aftellenVandaag:"Vandaag begint de voorjaarsvakantie{regio}.",
      bezig:"Het is voorjaarsvakantie in regio {regios}.",
      overal:"Het is overal voorjaarsvakantie.",
      begintNog:"In regio {regios} begint de vakantie op {datum}.",
      allesDroog:"Volgens de huidige verwachting blijft het op alle {m} vakantiedagen in de verwachting overwegend droog.",
      deelsDroog:"Volgens de huidige verwachting {zijn} {n} van de {m} vakantiedagen in de verwachting overwegend droog.",
      nietsDroog:"Volgens de huidige verwachting valt er op alle {m} vakantiedagen in de verwachting in een groot deel van het land neerslag.",
      dagDroog:"Volgens de huidige verwachting blijft het op {dag} overwegend droog.",
      dagNat:"Volgens de huidige verwachting valt er op {dag} in een groot deel van het land neerslag.",
      later:"De vakantiedagen tot en met {tot} verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen.",
      toelichting:"Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm neerslag of meer. Sneeuw is de verwachte hoeveelheid verse sneeuw op die dag. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("groningen"),
      plaatsroute("zwolle"),
      plaatsroute("amsterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"meivakantie",
    naam:"Meivakantie",
    soort:"vakantie",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* Data van de Rijksoverheid; de meivakantie valt in alle regio's tegelijk. */
    perioden:{
      2027:[{regio:"noord",van:"2027-04-24",tot:"2027-05-02"},{regio:"midden",van:"2027-04-24",tot:"2027-05-02"},{regio:"zuid",van:"2027-04-24",tot:"2027-05-02"}],
      2028:[{regio:"noord",van:"2028-04-29",tot:"2028-05-07"},{regio:"midden",van:"2028-04-29",tot:"2028-05-07"},{regio:"zuid",van:"2028-04-29",tot:"2028-05-07"}]
    },
    titel:"Weer meivakantie {jaar}: regen, zon en temperatuur per dag",
    beschrijving:"Hoe wordt het weer in de meivakantie {jaar}? Per dag regen, zon en temperatuur in zeven grote plaatsen, met de vakantiedata.",
    intro:"Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen.",
    uitleg:{
      kop:"Wanneer is de meivakantie?",
      alineas:[
        "De meivakantie valt in regio noord, midden en zuid tegelijk. Dit zijn de vastgestelde data van de Rijksoverheid voor de eerste, verplichte week. Scholen in het basisonderwijs en voortgezet onderwijs mogen hier alleen in bijzondere situaties met toestemming van het ministerie van OCW van afwijken. Scholen kunnen de meivakantie zelf uitbreiden, bijvoorbeeld tot twee weken; zo'n tweede week is aanvullend en niet landelijk vastgesteld. Mbo-instellingen, hogescholen en universiteiten bepalen hun vakantiedata zelf. Kijk bij twijfel in de schoolgids."
      ],
      /* Jaarspecifiek (rijksoverheid.nl, overzicht schoolvakanties 2026-2027): de aanvullende adviesweek. */
      perJaar:{
        2027:["Scholen kunnen de meivakantie 2027 met een week uitbreiden. Het ministerie van OCW geeft daarvoor de adviesdata 1 t/m 9 mei 2027. Die extra week is niet verplicht: iedere school bepaalt zelf of de vakantie langer duurt. Kijk in de schoolgids of op de website van de school. Aftelling en weersverwachting op deze pagina gaan uit van de landelijke meivakantie van 24 april t/m 2 mei."]
      },
      bron:{naam:"Rijksoverheid",url:"https://www.rijksoverheid.nl/onderwerpen/schoolvakanties/overzicht-schoolvakanties-per-schooljaar"}
    },
    teksten:{
      ver:VAKANTIE_VOORAF,
      onbekend:"De data van de meivakantie {jaar} zijn nog niet bekend.",
      aftellenMeer:"Nog {n} dagen tot de meivakantie{regio}.",
      aftellenGetal:"dagen tot de meivakantie{regio}",
      aftellenMorgen:"Morgen begint de meivakantie{regio}.",
      aftellenVandaag:"Vandaag begint de meivakantie{regio}.",
      bezig:"Het is meivakantie in regio {regios}.",
      overal:"Het is meivakantie.",
      begintNog:"In regio {regios} begint de vakantie op {datum}.",
      allesDroog:"Volgens de huidige verwachting blijft het op alle {m} vakantiedagen in de verwachting overwegend droog.",
      deelsDroog:"Volgens de huidige verwachting {zijn} {n} van de {m} vakantiedagen in de verwachting overwegend droog.",
      nietsDroog:"Volgens de huidige verwachting valt er op alle {m} vakantiedagen in de verwachting in een groot deel van het land regen.",
      dagDroog:"Volgens de huidige verwachting blijft het op {dag} overwegend droog.",
      dagNat:"Volgens de huidige verwachting valt er op {dag} in een groot deel van het land regen.",
      later:"De vakantiedagen tot en met {tot} verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen.",
      toelichting:"Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm regen of meer. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("groningen"),
      plaatsroute("zwolle"),
      plaatsroute("amsterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  }),
  Object.freeze({
    slug:"zomervakantie",
    naam:"Zomervakantie",
    soort:"vakantie",
    tijdzone:"Europe/Amsterdam",
    vensterDagen:7,
    /* Data van de Rijksoverheid per regio. De zomervakantie duurt zes weken; de pagina toont steeds de vakantiedagen binnen de 7-daagse verwachting. */
    perioden:{
      2027:[{regio:"noord",van:"2027-07-10",tot:"2027-08-22"},{regio:"midden",van:"2027-07-17",tot:"2027-08-29"},{regio:"zuid",van:"2027-07-24",tot:"2027-09-05"}],
      2028:[{regio:"noord",van:"2028-07-15",tot:"2028-08-27"},{regio:"midden",van:"2028-07-08",tot:"2028-08-20"},{regio:"zuid",van:"2028-07-22",tot:"2028-09-03"}]
    },
    titel:"Weer zomervakantie {jaar}: regen, zon en temperatuur per dag",
    beschrijving:"Hoe wordt het weer in de zomervakantie {jaar}? Regen, zon en temperatuur in zeven grote plaatsen voor de vakantiedagen binnen de 7-daagse verwachting, met de vakantiedata voor regio noord, midden en zuid.",
    /* SEO-03: de zes weken zijn niet vooraf te voorspellen; alleen de dagen binnen het voortschrijdende venster. */
    intro:"Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen, voor de vakantiedagen binnen de 7-daagse verwachting. De zomervakantie duurt zes weken, maar de weersverwachting op deze pagina reikt zeven dagen vooruit. Latere vakantiedagen verschijnen hier vanzelf zodra ze binnen die verwachting vallen.",
    uitleg:{
      kop:"Wanneer is de zomervakantie?",
      alineas:[
        "De zomervakantie begint niet overal tegelijk: regio noord, midden en zuid beginnen ieder jaar in een andere volgorde. Dit zijn de data van de Rijksoverheid. Kijk bij twijfel in de schoolgids."
      ],
      bron:{naam:"Rijksoverheid",url:"https://www.rijksoverheid.nl/onderwerpen/schoolvakanties/overzicht-schoolvakanties-per-schooljaar"}
    },
    teksten:{
      ver:VAKANTIE_VOORAF,
      onbekend:"De data van de zomervakantie {jaar} zijn nog niet bekend.",
      aftellenMeer:"Nog {n} dagen tot de zomervakantie{regio}.",
      aftellenGetal:"dagen tot de zomervakantie{regio}",
      aftellenMorgen:"Morgen begint de zomervakantie{regio}.",
      aftellenVandaag:"Vandaag begint de zomervakantie{regio}.",
      bezig:"Het is zomervakantie in regio {regios}.",
      overal:"Het is overal zomervakantie.",
      begintNog:"In regio {regios} begint de vakantie op {datum}.",
      allesDroog:"Volgens de huidige verwachting blijft het op alle {m} vakantiedagen in de verwachting overwegend droog.",
      deelsDroog:"Volgens de huidige verwachting {zijn} {n} van de {m} vakantiedagen in de verwachting overwegend droog.",
      nietsDroog:"Volgens de huidige verwachting valt er op alle {m} vakantiedagen in de verwachting in een groot deel van het land regen.",
      dagDroog:"Volgens de huidige verwachting blijft het op {dag} overwegend droog.",
      dagNat:"Volgens de huidige verwachting valt er op {dag} in een groot deel van het land regen.",
      later:"De vakantiedagen tot en met {tot} verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen.",
      toelichting:"Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm regen of meer. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.",
      fout:"De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats."
    },
    plaatsen:[
      plaatsroute("groningen"),
      plaatsroute("zwolle"),
      plaatsroute("amsterdam"),
      plaatsroute("den-haag"),
      plaatsroute("utrecht"),
      plaatsroute("eindhoven"),
      plaatsroute("maastricht")
    ]
  })
]);

function seizoenUrl(pagina){return `${BASIS_URL}/${pagina.slug}/`;}

module.exports={SEIZOENSPAGINAS,seizoenUrl};

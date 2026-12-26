"use strict";

/* Parktoegang bij het Nachtzicht-overzicht (P26): per park de bezoekregels van de beheerder, los van het weer.
   Herkomst: het tekstvoorstel van 23 december 2026; iedere claim is op die dag nagelezen op de genoemde officiële
   pagina's. Bij een nieuwe controle hoort ook GECONTROLEERD mee te gaan.

   Regels voor deze teksten:
   - alleen wat de bron zegt, met het bereik van de bron (heel park, de meeste delen, één beheerder);
   - nooit een algemene toezegging dat je er 's nachts in mag; wat niet gevonden is, staat er als "vonden we niet";
   - `kort` is het label in de tabel: "Overdag" betekent van zonsopgang tot zonsondergang;
   - `open`: de openingstijden van het park zelf (niet van het bezoekerscentrum), als vaste tekst zonder dagelijks
     wisselende kloktijden (eigenaar, 23 december);
   - `startpunt`: naam, adres en officiële bron van een bezoekerscentrum, ingang of startpunt. De routelink gaat daarheen en
     niet naar het rekenpunt van het park, want dat ligt soms in het water of op afgesloten terrein;
   - de Engelse teksten staan zoals alle andere in taal/en.js; nachtzicht-parktoegang.test.js bewaakt dat ze er zijn. */

const GECONTROLEERD = "23 december 2026";
const KORT = ["Overdag", "Meestal overdag", "Verschilt per gebied", "Deels ook 's nachts", "Openingstijden"];
const PARKEREN_ONBEKEND = "We vonden geen regels voor parkeren na zonsondergang. Ga er niet van uit dat het mag.";
const GEEN_TIJDEN = "Geen vaste openingstijden voor het hele park gevonden.";
const NIET_IN_HET_DONKER = "Dat zegt niets over toegang in het donker.";

const SBB = "Staatsbosbeheer", NM = "Natuurmonumenten";
const sbb = plek => `https://www.staatsbosbeheer.nl/uit-in-de-natuur/locaties/${plek}/toegankelijkheid`;

const PARKTOEGANG = {
  "alde-feanen": {
    kort: "Meestal overdag",
    open: "Natuurgebieden van It Fryske Gea: van zonsopgang tot zonsondergang.",
    startpunt: ["Informatiepunt De Alde Feanen", "Wiidswei 32, 9264 TM Earnewâld", "https://www.np-aldefeanen.nl/contact/"],
    tekst: "In de natuurgebieden van It Fryske Gea ben je welkom tussen zonsopgang en zonsondergang. Sommige delen zijn tijdens het broedseizoen gesloten. Controleer de regels voor de plek die je wilt bezoeken.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Deze regel geldt voor de natuurgebieden van It Fryske Gea, niet vanzelf voor vaarwegen of het hele park. Het grootste deel van het park is niet toegankelijk.",
    bronnen: [["It Fryske Gea, De Alde Feanen", "https://www.itfryskegea.nl/gebieden/de-alde-feanen/"], ["It Fryske Gea, gedragsregels (pdf)", "https://www.itfryskegea.nl/wp-content/uploads/2024/09/gedragsregels-op-het-land-IFG.pdf"]]
  },
  "hoge-veluwe": {
    kort: "Openingstijden",
    open: "Januari t/m maart 9.00 tot 18.00 uur, april 8.00 tot 20.00 uur, mei en augustus 8.00 tot 21.00 uur, juni en juli 8.00 tot 22.00 uur, september 9.00 tot 20.00 uur, oktober 9.00 tot 19.00 uur, november en december 9.00 tot 18.00 uur.",
    startpunt: ["Ingang Otterlo", "Houtkampweg 9, 6731 AV Otterlo", "https://hogeveluwe.nl/contact"],
    tekst: "De Hoge Veluwe heeft vaste openingstijden die per maand verschillen. Je kunt tot één uur voor sluiting naar binnen. Het kan al donker zijn terwijl het park nog open is; controleer de actuele openingstijden.",
    parkeren: "We vonden geen regels voor parkeren buiten de ingangen na sluitingstijd. Ga er niet van uit dat het mag.",
    letOp: "Na sluitingstijd kun je er niet terecht, ook niet bij een hoge zichtscore.",
    bronnen: [["Het Nationale Park De Hoge Veluwe", "https://hogeveluwe.nl/plan-je-bezoek/openingstijden"]]
  },
  "maasduinen": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Bezoekerscentrum De Maasduinen", "Bosserheide 3e, 5855 EA Well", "https://www.limburgs-landschap.nl/natuurgebied/bezoekerscentrum-de-maasduinen/"],
    tekst: "In De Maasduinen mag je wandelen van zonsopgang tot zonsondergang. Blijf op de paden en controleer lokale aanwijzingen.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Deze regel gaat over wandelen; voor ander gebruik kunnen eigen regels gelden.",
    bronnen: [["Nationaal Park De Maasduinen", "https://npdemaasduinen.nl/nl/doen-beleven/wandelen"]]
  },
  "drents-friese-wold": {
    kort: "Meestal overdag",
    open: "De meeste delen: van zonsopgang tot zonsondergang.",
    startpunt: ["Buitencentrum Drents-Friese Wold", "Terwisscha 6a, 8426 SJ Appelscha", "https://www.nationaalpark-drents-friese-wold.nl/beleef-nationaal-park/startpunten/startpunten/buitencentrum-terwisscha/"],
    tekst: "De meeste delen van het Drents-Friese Wold zijn op wegen en paden toegankelijk van zonsopgang tot zonsondergang. Op het Aekingerzand gelden tijdens het broedseizoen beperkingen.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "De parkorganisatie spreekt van de meeste delen; voor de overige delen kunnen andere regels gelden.",
    bronnen: [["Nationaal Park Drents-Friese Wold", "https://www.nationaalpark-drents-friese-wold.nl/beleef-nationaal-park/"]]
  },
  "duinen-van-texel": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Ecomare", "Ruijslaan 92, 1796 AZ De Koog", "https://www.ecomare.nl/contact/"],
    tekst: "De toegangsregels verschillen per gebied en zone. Sommige delen zijn tijdens het broedseizoen afgesloten. Controleer vóór een bezoek in het donker de regels bij de ingang van het gebied.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Een nachtregel voor het hele park vonden we niet. Staatsbosbeheer houdt voor de meeste eigen gebieden zonsopgang tot zonsondergang aan.",
    bronnen: [["Nationaal Park Duinen van Texel", "https://www.npduinenvantexel.nl/5143/nuttig/spelregels"], [SBB, "https://www.staatsbosbeheer.nl/contact/toegangsregels"]]
  },
  "dwingelderveld": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Bezoekerscentrum Dwingelderveld", "Benderse 22, 7963 RA Ruinen", "https://www.nationaalpark-dwingelderveld.nl/beleef-nationaal-park/startpunten/"],
    tekst: "Het Dwingelderveld is in principe toegankelijk van zonsopgang tot zonsondergang, op de aangegeven wegen en paden. Controleer lokale aanwijzingen.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "De parkorganisatie zegt \"in principe\"; er kunnen dus uitzonderingen zijn.",
    bronnen: [["Nationaal Park Dwingelderveld", "https://www.nationaalpark-dwingelderveld.nl/toegankelijkheid/"]]
  },
  "lauwersmeer": {
    kort: "Deels ook 's nachts",
    open: "Wegen en paden: ook 's nachts, behalve op Marnewaard.",
    startpunt: ["Activiteitencentrum Lauwersnest", "De Rug 1, Lauwersoog", "https://www.np-lauwersmeer.nl/doen-zien/activiteitencentrum/"],
    tekst: "In het Lauwersmeergebied mag je ook 's nachts wandelen op wegen en paden. Voor militair oefenterrein Marnewaard geldt deze nachtregeling niet; daar kunnen afzonderlijke toegangsregels en afsluitingen gelden.",
    parkeren: "De nachtregeling gaat over wandelen. " + PARKEREN_ONBEKEND,
    letOp: "Marnewaard kan vanwege militaire oefeningen helemaal dicht zijn. Kijk vooraf naar de aangekondigde sluitingen.",
    bronnen: [["Nationaal Park Lauwersmeer, Dark Sky Park", "https://www.np-lauwersmeer.nl/het-lauwersmeer/dark-sky-park/"], ["Nationaal Park Lauwersmeer, militaire oefeningen", "https://www.np-lauwersmeer.nl/hoe-kom-er/militaire-oefeningen/"]]
  },
  "oosterschelde": {
    kort: "Meestal overdag",
    open: "De meeste binnendijkse gebieden: van zonsopgang tot zonsondergang.",
    startpunt: ["Deltapark Neeltje Jans", "Faelweg 5, 4354 RB Vrouwenpolder", "https://www.neeltjejans.nl/contact/"],
    tekst: "De meeste binnendijkse natuurgebieden rond de Oosterschelde zijn toegankelijk van zonsopgang tot zonsondergang. Voor andere delen gelden eigen regels; sommige strandjes en dijken zijn tijdens het broedseizoen afgesloten.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Controleer per dijk, strand of oever of je er in het donker mag komen.",
    bronnen: [["Nationaal Park Oosterschelde", "https://www.np-oosterschelde.nl/over-ons/bereikbaarheid-en-toegankelijkheid/"]]
  },
  "schiermonnikoog": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Informatiecentrum Het Baken", "Reeweg 9, 9166 PW Schiermonnikoog", "https://www.np-schiermonnikoog.nl/nl/doen/informatiecentrum-het-baken/"],
    tekst: "Natuurmonumenten beschrijft op Schiermonnikoog een nachtwandeling voor de schemering en het donker. Voor andere natuurgebieden gelden eigen toegangsregels en seizoensafsluitingen.",
    parkeren: "Auto's van bezoekers mogen het eiland niet op, behalve met een ontheffing.",
    letOp: "De nachtwandeling is niet bewegwijzerd en geeft geen nachtelijke toegang tot het hele park.",
    bronnen: [[NM + ", nachtwandeling", "https://www.natuurmonumenten.nl/natuurgebieden/nationaal-park-schiermonnikoog/route/nachtwandeling-op-schiermonnikoog"], ["Nationaal Park Schiermonnikoog", "https://www.np-schiermonnikoog.nl/nl/toegankelijkheid/"]]
  },
  "biesbosch": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Biesboschcentrum Dordrecht", "Baanhoekweg 53, 3313 LP Dordrecht", "https://np-debiesbosch.nl/plan-je-bezoek/bezoekerscentra"],
    tekst: "De Biesbosch is volgens de parkregels toegankelijk van zonsopkomst tot zonsondergang. Varen in de kreken mag alleen overdag. Voor hoofdvaarwegen en overnachten gelden afzonderlijke regels.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Wie bij zonsondergang nog in het gebied is, mag via de hoofdvaarwegen terugvaren. Dat is geen toestemming om overal 's nachts te varen; bekijk vooraf de kaart met de nachtrustregeling.",
    bronnen: [["Nationaal Park De Biesbosch", "https://np-debiesbosch.nl/plan-je-bezoek/toegankelijkheid-regels"], [SBB + ", Biesbosch", sbb("biesbosch")]]
  },
  "groote-peel": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Buitencentrum De Pelen", "Moostdijk 15, 6035 RB Ospel", "https://npdepeel.nl/nl/plan-je-bezoek/bereikbaarheid-en-parkeren"],
    tekst: "In De Groote Peel mag je wandelen van zonsopgang tot zonsondergang. Tijdens het broedseizoen en de vogeltrek zijn delen van het gebied gesloten.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Die sluitingen gelden van 15 maart tot 15 juli en van 15 oktober tot 30 november. Controleer welke delen dan dicht zijn.",
    bronnen: [["Nationaal Park De Peel", "https://npdepeel.nl/nl/plan-je-bezoek/bereikbaarheid-en-parkeren"]]
  },
  "drentsche-aa": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Bezoekerscentrum Drentsche Aa", "Asserstraat 63, 9451 TA Rolde", "https://www.drentscheaa.nl/beleef-nationaal-park/drentsche-aa-bezoekerscentrum/"],
    tekst: "De toegangsregels in de Drentsche Aa verschillen per gebied. Controleer vóór een bezoek in het donker de borden bij de ingang en de informatie van de terreinbeheerder.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Staatsbosbeheer noemt het gebied het hele jaar toegankelijk. " + NIET_IN_HET_DONKER,
    bronnen: [[SBB + ", Drentsche Aa", sbb("drentsche-aa")]]
  },
  "nieuw-land": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Buitencentrum Oostvaardersplassen", "Kitsweg 1, 8218 AA Lelystad", "https://www.staatsbosbeheer.nl/uit-in-de-natuur/locaties/buitencentrum-oostvaardersplassen/bezoekersinformatie"],
    tekst: "Nieuw Land bestaat uit verschillende gebieden met eigen toegangsregels. In de Oostvaardersplassen kunnen delen in de winter gesloten zijn. Controleer de regels voor de plek die je wilt bezoeken.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Op Marker Wadden mag je het natuurgebied tussen zonsondergang en zonsopgang niet in. Het kerngebied van de Oostvaardersplassen is alleen met een excursie te bezoeken.",
    bronnen: [[SBB + ", Oostvaardersplassen", sbb("oostvaardersplassen")], [NM + ", Marker Wadden", "https://www.natuurmonumenten.nl/natuurgebieden/marker-wadden/varen/overnachten-op-marker-wadden"]]
  },
  "sallandse-heuvelrug": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Buitencentrum Sallandse Heuvelrug", "Grotestraat 281, 7441 GS Nijverdal", "https://www.staatsbosbeheer.nl/uit-in-de-natuur/locaties/buitencentrum-sallandse-heuvelrug/bezoekersinformatie"],
    tekst: "De natuurgebieden in Salland zijn volgens Staatsbosbeheer toegankelijk van zonsopgang tot zonsondergang. Voor de wegen door het park gelden daarnaast afzonderlijke sluitingstijden voor gemotoriseerd verkeer.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "De Nijverdalsebergweg en de Holterbergweg zijn dicht voor gemotoriseerd verkeer tot 9.00 uur: van 1 november tot 16 maart vanaf 17.00 uur, de rest van het jaar vanaf 21.00 uur.",
    bronnen: [[SBB + ", Salland", sbb("salland")]]
  },
  "utrechtse-heuvelrug": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Chalet Helenaheuvel, start Kaapse Bossen", "Sint Helenalaan 2, 3941 EH Doorn", "https://www.np-utrechtseheuvelrug.nl/activiteiten/routes/"],
    tekst: "Volgens de parkorganisatie ben je in Nationaal Park Utrechtse Heuvelrug welkom van zonsopgang tot zonsondergang. Blijf op de aangegeven wegen en paden en controleer lokale regels.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Afzonderlijke landgoederen kunnen eigen regels hebben.",
    bronnen: [["Nationaal Park Utrechtse Heuvelrug", "https://www.np-utrechtseheuvelrug.nl/activiteiten/plan-je-bezoek/praktische-informatie/"]]
  },
  "van-gogh": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Natuurpoort van Loon", "Kloosterstraat 119, 5175 PB Loon op Zand", "https://natuurpoorten.nl/natuurpoort/van-loon/"],
    tekst: "Van Gogh Nationaal Park is een groot, niet-omheind gebied. Voor de afzonderlijke natuurgebieden gelden de regels van hun terreinbeheerder. Controleer die vóór een bezoek in het donker.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Dat het park niet omheind is, betekent niet dat je 's nachts overal in mag. Een nachtregel voor het hele park vonden we niet.",
    bronnen: [["Van Gogh Nationaal Park", "https://www.vangoghnationalpark.com/nl/bezoek-het-park/bereikbaarheid"]]
  },
  "veluwezoom": {
    kort: "Meestal overdag",
    open: "In het algemeen van zonsopgang tot zonsondergang.",
    startpunt: ["Bezoekerscentrum Veluwezoom", "Heuvenseweg 5a, 6991 JE Rheden", "https://www.natuurmonumenten.nl/bezoekerscentrum-veluwezoom"],
    tekst: "Voor natuurgebieden van Natuurmonumenten geldt in het algemeen toegang van zonsopgang tot zonsondergang. Rond de Veluwezoom gelden daarnaast verkeers- en parkeermaatregelen; controleer de actuele informatie vóór vertrek.",
    parkeren: "Volgens de gemeente Rheden is een deel van de wegen in het park tussen zonsondergang en zonsopkomst altijd dicht voor gemotoriseerd verkeer. " + PARKEREN_ONBEKEND,
    letOp: "In een paar gebieden van Natuurmonumenten gelden afwijkende regels.",
    bronnen: [[NM + ", gebiedsregels", "https://www.natuurmonumenten.nl/natuurgebieden/gebiedsregels"], ["Gemeente Rheden, Veluwezoom", "https://www.rheden.nl/inwoners/wonen-en-jouw-buurt/nieuwbouw-en-bouwprojecten/rheden-masterplan-veluwezoom/"]]
  },
  "weerribben-wieden": {
    kort: "Verschilt per gebied",
    open: GEEN_TIJDEN,
    startpunt: ["Informatiecentrum Weerribben", "Hoogeweg 27, Ossenzijl", "https://www.staatsbosbeheer.nl/uit-in-de-natuur/informatiecentrum-weerribben"],
    tekst: "De Weerribben-Wieden bestaat uit verschillende natuurgebieden met eigen toegangsregels. Controleer vóór een bezoek in het donker de informatie van de beheerder en de borden bij het gebied.",
    parkeren: PARKEREN_ONBEKEND,
    letOp: "Staatsbosbeheer noemt De Weerribben het hele jaar grotendeels toegankelijk. " + NIET_IN_HET_DONKER,
    bronnen: [[SBB + ", De Weerribben", sbb("weerribben")]]
  },
  "zuid-kennemerland": {
    kort: "Overdag",
    open: "Van zonsopgang tot zonsondergang.",
    startpunt: ["Bezoekerscentrum De Kennemerduinen", "Zeeweg 12, 2051 EC Overveen", "https://www.np-zuidkennemerland.nl/bezoekerscentrum-de-kennemerduinen/routebeschrijving/"],
    tekst: "Zuid-Kennemerland is dagelijks toegankelijk van zonsopgang tot zonsondergang. De slagbomen van de parkeerplaatsen zijn op die tijden ingesteld.",
    parkeren: "Controleer vooraf of je na zonsondergang nog van de parkeerplaats af kunt.",
    letOp: "Tijdens het broedseizoen zijn sommige paden dicht.",
    bronnen: [["Nationaal Park Zuid-Kennemerland, parkeren", "https://www.np-zuidkennemerland.nl/gebiedsinformatie/parkeren/"], ["Nationaal Park Zuid-Kennemerland, broedseizoen", "https://www.np-zuidkennemerland.nl/broedseizoen/"]]
  }
};

module.exports = { PARKTOEGANG, GECONTROLEERD, KORT };

/*
 * Woordenboek Nederlands → Brits Engels voor watishetweer.nl.
 *
 * Regels voor iedere vertaling:
 *   - hele zinnen of vaste labels, nooit losse woorden die in een zin vallen;
 *   - Brits Engels (colour, centre, metres), 24-uursklok, metrische eenheden;
 *   - getallen via getal(): 0,9 → 0.9 en 1.750 → 1,750;
 *   - patronen dekken de hele tekst (^…$) en geven een complete Engelse zin;
 *   - weerwoorden (Met Office-stijl): neerslag = precipitation, mist = fog,
 *     gevoelstemperatuur = feels like, windstoot = gust.
 * Een nieuwe Nederlandse tekst zonder vertaling laat de taalbewaker falen.
 */
(function (root, maak) {
  const api = maak();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WeatherNowWoordenboekEn = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ---------- Lijsten ---------- */

  const DAG_KORT = { ma: "Mon", di: "Tue", wo: "Wed", do: "Thu", vr: "Fri", za: "Sat", zo: "Sun" };
  const DAG_VOL = { maandag: "Monday", dinsdag: "Tuesday", woensdag: "Wednesday", donderdag: "Thursday", vrijdag: "Friday", zaterdag: "Saturday", zondag: "Sunday" };
  const MAAND_KORT = { jan: "Jan", feb: "Feb", mrt: "Mar", apr: "Apr", mei: "May", jun: "Jun", jul: "Jul", aug: "Aug", sep: "Sep", okt: "Oct", nov: "Nov", dec: "Dec" };
  const MAAND_VOL = { januari: "January", februari: "February", maart: "March", april: "April", mei: "May", juni: "June", juli: "July", augustus: "August", september: "September", oktober: "October", november: "November", december: "December" };
  const RICHTING_VOL = {
    noorden: "north", noordnoordoosten: "north-north-east", noordoosten: "north-east", oostnoordoosten: "east-north-east",
    oosten: "east", oostzuidoosten: "east-south-east", zuidoosten: "south-east", zuidzuidoosten: "south-south-east",
    zuiden: "south", zuidzuidwesten: "south-south-west", zuidwesten: "south-west", westzuidwesten: "west-south-west",
    westen: "west", westnoordwesten: "west-north-west", noordwesten: "north-west", noordnoordwesten: "north-north-west"
  };
  const RICHTING_KORT = { N: "N", NNO: "NNE", NO: "NE", ONO: "ENE", O: "E", OZO: "ESE", ZO: "SE", ZZO: "SSE", Z: "S", ZZW: "SSW", ZW: "SW", WZW: "WSW", W: "W", WNW: "WNW", NW: "NW", NNW: "NNW" };
  /* Beaufort-namen van de app (BFTNAAM) in natuurlijk Engels. */
  const WINDKRACHT = {
    "windstil": "calm", "zwakke wind": "light wind", "matige wind": "moderate wind", "vrij krachtige wind": "fresh breeze",
    "krachtige wind": "strong breeze", "harde wind": "near gale", "stormachtige wind": "gale",
    "storm": "severe gale", "zware storm": "storm", "zeer zware storm": "violent storm", "orkaan": "hurricane-force wind",
    "vrij krachtig": "fresh", "zeer stormachtig": "very stormy"
  };
  /* "Matige wind" beslaat 3 en 4 Bft; het Engels (Met Office) maakt daar twee
     namen van: 3 = gentle breeze, 4 = moderate breeze. Zonder Bft-getal blijft
     het "moderate wind". */
  const windNaam = (nl, bft) => nl === "matige wind" && Number(bft) === 3 ? "gentle breeze"
    : nl === "matige wind" && Number(bft) === 4 ? "moderate breeze" : WINDKRACHT[nl];
  /* Weertypen (WMO-codes, dag en nacht, dagverwachting). Sleutel in kleine letters. */
  const WEER = {
    "onbewolkt": "clear", "vrijwel onbewolkt": "mostly clear", "overwegend zonnig": "mainly sunny", "half bewolkt": "partly cloudy",
    "bewolkt": "cloudy", "geheel bewolkt": "overcast", "vrijwel geheel bewolkt": "nearly overcast", "zwaar bewolkt": "mostly cloudy",
    "veel bewolking": "cloudy", "hoge bewolking": "high cloud", "veel hoge bewolking": "plenty of high cloud",
    "vrijwel helder": "mostly clear", "overwegend helder": "mainly clear", "helder": "clear",
    "mist": "fog", "aanvriezende mist": "freezing fog", "rijpmist": "freezing fog",
    "lichte motregen": "light drizzle", "motregen": "drizzle", "dichte motregen": "heavy drizzle", "zware motregen": "heavy drizzle",
    "lichte ijzelmotregen": "light freezing drizzle", "lichte aanvriezende motregen": "light freezing drizzle", "ijzelmotregen": "freezing drizzle", "aanvriezende motregen": "freezing drizzle", "zware aanvriezende motregen": "heavy freezing drizzle",
    "lichte regen": "light rain", "regen": "rain", "zware regen": "heavy rain",
    "aanvriezende regen": "freezing rain", "zware aanvriezende regen": "heavy freezing rain", "lichte ijzel": "light freezing rain", "ijzel": "freezing rain",
    "lichte sneeuw": "light snow", "sneeuw": "snow", "zware sneeuw": "heavy snow", "sneeuwkorrels": "snow grains",
    "lichte buien": "light showers", "buien": "showers", "zware buien": "heavy showers",
    "lichte regenbuien": "light rain showers", "regenbuien": "rain showers", "zware regenbuien": "heavy rain showers",
    "lichte sneeuwbuien": "light snow showers", "sneeuwbuien": "snow showers", "zware sneeuwbuien": "heavy snow showers",
    "onweer": "thunderstorms", "onweer met hagel": "thunderstorms with hail", "zwaar onweer met hagel": "severe thunderstorms with hail",
    "onweer mogelijk": "thunder possible", "onweer mogelijk, lokaal hagel": "thunder possible, hail in places",
    "zwaar onweer mogelijk, lokaal hagel": "severe thunderstorms possible, hail in places",
    "droog": "dry", "overwegend droog": "mostly dry", "druppels": "spots of rain", "neerslag": "precipitation",
    "regen mogelijk": "rain possible", "neerslag mogelijk": "precipitation possible", "gladde neerslag": "wintry precipitation",
    "kans op gladheid": "risk of icy roads", "harde wind": "strong winds", "zicht": "visibility", "beperkt zicht": "reduced visibility",
    "mist of zeer slecht zicht": "fog or very poor visibility", "tijdelijk slechter zicht": "temporarily poorer visibility"
  };
  const DAGDEEL = { "in de ochtend": "in the morning", "in de middag": "in the afternoon", "in de avond": "in the evening", "in de nacht": "overnight", "in de vroege ochtend": "in the early morning" };
  const PERIODE = { "Beste": "Best period", "Relatief beste": "Best available period", "Waarschijnlijk beste": "Likely best period" };
  const DAGNAAM = { "avond": "evening", "nacht": "night", "ochtend": "morning", "vroege ochtend": "early morning", "middag": "afternoon" };
  const KANS = { "zeer kleine": "very low", "kleine": "low", "grote": "high", "zeer grote": "very high" };
  const UV = { "laag": "low", "matig": "moderate", "hoog": "high", "zeer hoog": "very high", "extreem": "extreme" };
  const MAANFASE = {
    "nieuwe maan": "new moon", "wassende sikkel": "waxing crescent", "eerste kwartier": "first quarter", "wassende maan": "waxing gibbous",
    "volle maan": "full moon", "afnemende maan": "waning gibbous", "laatste kwartier": "last quarter", "afnemende sikkel": "waning crescent"
  };
  const ZICHTSCORE = { "uitstekend": "excellent", "goed": "good", "redelijk": "fair", "matig": "moderate", "ongunstig": "poor", "slecht": "poor", "zeer slecht": "very poor", "onbekend": "unknown" };
  const LUCHT = {
    "goed": "good", "redelijk": "fair", "matig": "moderate", "slecht": "poor", "zeer slecht": "very poor", "extreem slecht": "extremely poor",
    "ongezond voor gevoelige groepen": "unhealthy for sensitive groups", "ongezond": "unhealthy", "zeer ongezond": "very unhealthy", "gevaarlijk": "hazardous"
  };
  const POLLENNIVEAU = { "geen": "none", "weinig": "low", "matig veel": "moderate", "veel": "high", "zeer veel": "very high" };
  const POLLENSOORT = { "graspollen": "grass pollen", "berkpollen": "birch pollen", "berkenpollen": "birch pollen", "elspollen": "alder pollen", "elzenpollen": "alder pollen", "bijvoetpollen": "mugwort pollen", "ambrosiapollen": "ragweed pollen", "olijfpollen": "olive pollen" };

  /* ---------- Hulpfuncties ---------- */

  function getal(nl) {
    const s = String(nl).trim();
    if (/^[−-]?\d{1,3}(\.\d{3})+$/.test(s)) return s.replace(/\./g, ",");
    return s.replace(/(\d),(\d)/g, "$1.$2");
  }
  /* Behoudt een hoofdletter aan het begin. */
  function alsNl(nl, en) {
    if (en == null) return null;
    return /^[A-ZÀ-Ý]/.test(nl) ? en.charAt(0).toUpperCase() + en.slice(1) : en;
  }
  function uitLijst(lijst, nl) {
    const en = lijst[String(nl).toLowerCase()];
    return en == null ? null : alsNl(nl, en);
  }
  const weer = nl => uitLijst(WEER, nl);
  const richting = nl => RICHTING_VOL[String(nl).toLowerCase()] || null;
  const dagKort = nl => DAG_KORT[nl] || null;
  const dagContext = nl => nl === "morgen" ? "Tomorrow" : nl === "gisteren" ? "Yesterday" : (DAG_KORT[nl] || nl);
  const dagVol = nl => DAG_VOL[String(nl).toLowerCase()] || null;
  /* Bron van de hoofdverwachting achter de ophaaltijd (" · Open-Meteo" of " · reservebron …"). */
  const bronEn = s => !s ? "" : s.replace(/^ · reservebron /, " · backup source ");
  const maand = nl => MAAND_KORT[String(nl).toLowerCase()] || MAAND_VOL[String(nl).toLowerCase()] || null;
  /* Verdiepingspagina's maan/nachtzicht/park. */
  const hoofd = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const LICHTKLASSE = { laag: "low", matig: "moderate", hoog: "high", "laag tot matig": "low to moderate", "matig tot hoog": "moderate to high" };
  /* "op 16:00 · onder 00:13" (maan of zon) → "rises 16:00 · sets 00:13". */
  function opOnder(s) {
    const delen = String(s).split(" · ");
    if (!delen.every(d => /^(op|onder) \d{2}:\d{2}$/.test(d))) return null;
    return delen.map(d => d.replace(/^op /, "rises ").replace(/^onder /, "sets ")).join(" · ");
  }
  /* "Nationaal Park De Hoge Veluwe" en "Van Gogh Nationaal Park" → "… National Park". */
  function parkEn(nl) {
    const m = /^Nationaal Park (.+)$/.exec(nl) || /^(.+) Nationaal Park$/.exec(nl);
    return m ? `${m[1]} National Park` : null;
  }
  function graden(n) { return getal(n) + (Math.abs(Number(String(n).replace(",", ".").replace("−", "-"))) === 1 ? " degree" : " degrees"); }
  function meervoud(n, een, veel) { return Number(n) === 1 ? een : veel; }
  /* "There is light rain" maar "There are showers". */
  function isAre(w) { return /(showers|thunderstorms|grains)$/.test(w) ? "are" : "is"; }
  /* Provincienamen die in het Engels een eigen vorm hebben. */
  const PROVINCIE = { "Noord-Holland": "North Holland", "Zuid-Holland": "South Holland", "Noord-Brabant": "North Brabant", "Fryslân": "Friesland" };
  /* Plaatsen met een eigen Engelse naam. Plaatsnamen uit het zoeken komen al in het Engels binnen (start-en.js). */
  const PLAATS = { "Den Haag": "The Hague" };
  const KERSTDAG = { "eerste kerstdag": "Christmas Day", "tweede kerstdag": "Boxing Day", "oudejaarsdag": "New Year's Eve" };
  /* Schoolvakantieregio's: "noord, midden en zuid" → "northern, central and southern regions". */
  const REGIO = { noord: "northern", midden: "central", zuid: "southern" };
  function regios(nl) {
    const delen = String(nl).split(/, | en /).map(r => REGIO[r]);
    if (!delen.length || delen.some(r => !r)) return null;
    const lijst = delen.length < 2 ? delen[0] : delen.slice(0, -1).join(", ") + " and " + delen[delen.length - 1];
    return `${lijst} ${delen.length < 2 ? "region" : "regions"}`;
  }
  const inRegio = nl => { if (!nl) return ""; const r = regios(nl); return r ? ` in the ${r}` : null; };
  /* Schoolvakanties op de seizoenspagina's. */
  const VAKANTIE = { herfst: "autumn school holiday", kerst: "Christmas school holiday", voorjaars: "spring school holiday", mei: "May school holiday", zomer: "summer school holiday" };
  const VakantieKop = { herfst: "Autumn school holiday", kerst: "Christmas school holiday", voorjaars: "Spring school holiday", mei: "May school holiday", zomer: "Summer school holiday" };
  /* Plaatsnamen in een opsomming blijven staan; alleen het voegwoord wordt Engels. */
  const opsomming = nl => String(nl).replace(/ en /g, " and ");
  const plaats = n => PLAATS[n] || n;
  /* "do 12:00" of "12:00" → "Thu 12:00" of "12:00". */
  function tijdstip(s) {
    const m = /^(?:(ma|di|wo|do|vr|za|zo|morgen) )?(\d{1,2}:\d{2})$/.exec(s);
    if (!m) return null;
    return m[1] ? (m[1] === "morgen" ? "tomorrow" : dagKort(m[1])) + " " + m[2] : m[2];
  }
  /* "16:00–18:00 · 4,8 mm" (ook met dagen) → Engels. */
  function periode(s) {
    const m = /^((?:(?:ma|di|wo|do|vr|za|zo|morgen) )?\d{1,2}:\d{2})–((?:(?:ma|di|wo|do|vr|za|zo) )?\d{1,2}:\d{2}) · ([\d,.]+) mm$/.exec(s);
    if (!m) return null;
    return tijdstip(m[1]) + "–" + tijdstip(m[2]) + " · " + getal(m[3]) + " mm";
  }
  function perioden(s) {
    let staart = "";
    const plus = /; plus (\d+) latere (?:periode|perioden)$/.exec(s);
    if (plus) { staart = `; plus ${plus[1]} later ${meervoud(plus[1], "period", "periods")}`; s = s.slice(0, plus.index); }
    const delen = s.split("; ").map(d => /^daarna /.test(d) ? (periode(d.slice(7)) && "then " + periode(d.slice(7))) : periode(d));
    return delen.every(Boolean) ? delen.join("; ") + staart : null;
  }
  function datum(dag, mnd, jaar) { const m = maand(mnd); return m ? `${dag} ${m}${jaar ? " " + jaar : ""}` : null; }
  /* "Vandaag" / "Morgen" / "Op maandag" aan het begin van een zin. */
  function dagKop(nl) {
    const k = { vandaag: "Today", morgen: "Tomorrow" }[String(nl).toLowerCase()];
    if (k) return k;
    const d = /^op (.+)$/i.exec(String(nl));
    return d && dagVol(d[1]) ? "On " + dagVol(d[1]) : null;
  }
  function vandaagMorgen(nl) { return { vandaag: "today", morgen: "tomorrow", gisteren: "yesterday", vannacht: "tonight", vanavond: "this evening" }[String(nl).toLowerCase()] || null; }

  /* Landnamen: Nederlandse naam → Brits-Engelse naam via de Unicode-landenlijst
     van de browser (Intl.DisplayNames). Werkt voor ieder land, ook nieuwe. */
  let LANDEN = null;
  function land(nl) {
    if (!LANDEN) {
      LANDEN = new Map();
      try {
        const nlN = new Intl.DisplayNames(["nl"], { type: "region" }), enN = new Intl.DisplayNames(["en-GB"], { type: "region" });
        const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for (const a of A) for (const b of A) {
          const code = a + b;
          let n, e;
          try { n = nlN.of(code); e = enN.of(code); } catch (x) { continue; }
          if (n && e && n !== code && e !== code) LANDEN.set(n.toLowerCase(), e);
        }
      } catch (x) { /* geen Intl.DisplayNames: landnamen blijven staan */ }
    }
    return LANDEN.get(String(nl).toLowerCase()) || null;
  }
  /* Landnaam na "in": "het Verenigd Koninkrijk" en "Nederland" krijgen "the". */
  function landIn(nl) {
    if (nl === "dit land") return "this country";
    const e = land(String(nl).replace(/^het /, ""));
    return e ? (/^(Netherlands|United Kingdom)$/.test(e) ? "the " + e : e) : null;
  }
  /* "code geel voor wind (Zeeland, Texel en 2 andere gebieden); code oranje voor regen"
     → "yellow warning for wind (Zeeland, Texel and 2 other areas); orange warning for rain".
     Gebiedsnamen blijven de officiële namen. */
  const WAARSCHUWING_SOORT = { wind: "wind", "sneeuw en ijzel": "snow and ice", onweer: "thunderstorms", mist: "fog", hitte: "heat", kou: "cold",
    kustgevaar: "coastal hazards", bosbrandgevaar: "forest fire danger", lawinegevaar: "avalanche danger", regen: "rain", overstromingen: "flooding",
    "regen en overstromingen": "rain and flooding" };
  /* Begintijd van een aangekondigde waarschuwing: "vandaag 14:00", "morgen 06:00", "do 24 dec, 06:00". */
  const BEGINTIJD = "(?:(?:vandaag|morgen) \\d{1,2}:\\d{2}|(?:ma|di|wo|do|vr|za|zo) \\d{1,2} (?:jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec), \\d{1,2}:\\d{2}|een later moment)";
  function begintijd(s) {
    if (s === "een later moment") return "a later time";
    let m = /^(vandaag|morgen) (\d{1,2}:\d{2})$/.exec(s);
    if (m) return `${vandaagMorgen(m[1])} ${m[2]}`;
    m = /^(\S+) (\d{1,2}) (\S+), (\d{1,2}:\d{2})$/.exec(s);
    return m && `${dagKort(m[1])} ${m[2]} ${maand(m[3])}, ${m[4]}`;
  }
  function waarschuwingsDelen(s) {
    const delen = String(s).split("; ").map(deel => {
      const m = /^code (geel|oranje|rood) voor (.+?)(?: \((.+?)\))?(?: vanaf (.+))?$/.exec(deel);
      const soort = m && WAARSCHUWING_SOORT[m[2]];
      if (!soort) return null;
      let gebieden = m[3] || "";
      const meer = / en (\d+) (ander gebied|andere gebieden)$/.exec(gebieden);
      if (meer) gebieden = gebieden.slice(0, meer.index) + ` and ${meer[1]} other ${meer[1] === "1" ? "area" : "areas"}`;
      return `${({ geel: "yellow", oranje: "orange", rood: "red" })[m[1]]} warning for ${soort}${gebieden ? ` (${gebieden})` : ""}${m[4] ? ` from ${begintijd(m[4])}` : ""}`;
    });
    return delen.every(Boolean) ? delen.join("; ") : null;
  }

  /* ---------- Vaste teksten ---------- */

  const exact = {
    /* Navigatie, kop en bediening */
    "Ga naar hoofdinhoud": "Skip to main content",
    /* Grafiekvenster bij een gekozen uur (SVG-tekst, audit F04). */
    "temperatuur": "temperature", "voelt als": "feels like", "wind": "wind", "windstoten": "gusts", "bewolking": "cloud cover", "kans komend uur": "next-hour chance", "neerslagkans": "precip. chance",
    "Snel naar weersinformatie": "Jump to weather information",
    "Broodkruimelnavigatie": "Breadcrumb",
    "← Terug naar het weer": "← Back to the weather",
    "Pagina niet gevonden": "Page not found",
    "Pagina niet gevonden | Wat is het weer?": "Page not found | watishetweer.nl",
    "Deze pagina bestaat niet of is verplaatst. Ga terug naar de weersverwachting en zoek daar je plaats.": "This page does not exist or has moved. Return to the weather forecast and search for your location.",
    "Naar Wat is het weer?": "Go to the weather forecast",
    "Plaats zoeken": "Search for a place",
    "Zoek een plaats": "Search for a place",
    "Plaatsen zoeken…": "Search places…",
    "Zoekresultaten": "Search results",
    "Niets gevonden. Controleer de spelling of probeer een plaats in de buurt.": "Nothing found. Check the spelling or try a nearby place.",
    /* Soort locatie in een zoekresultaat, alleen bij gelijke naam en regio (Singapore stad/land). */
    "hoofdstad": "capital", "land": "country", "eiland": "island", "luchthaven": "airport", "regio": "region", "plaats": "place",
    "Mijn locatie": "My location",
    "Mijn Locatie": "My Location",
    "Mijn": "My",
    "Gebruik je huidige locatie": "Use your current location",
    "Je locatie": "Your location",
    "Locatie": "Location",
    "Huidige locatie": "Current location",
    "Gedeelde locatie": "Shared location",
    "Locatie bepalen.": "Finding your location.",
    "Ververs": "Refresh",
    "Plaats": "Place",
    /* Provincies en plaatsen met een eigen Engelse naam (plaatsenlijst, kruimelpad). */
    "Noord-Holland": "North Holland",
    "Zuid-Holland": "South Holland",
    "Noord-Brabant": "North Brabant",
    "Fryslân": "Friesland",
    "Den Haag": "The Hague",
    "De komende twee uur is de kans op neerslag zeer groot.": "The chance of precipitation in the next two hours is very high.",
    "De totale zichtscore is hoog; maanlicht maakt de hemel minder donker.": "The overall stargazing score is high; moonlight makes the sky less dark.",
    "Gemiddeld zicht: onbekend": "Average visibility: unknown",
    "Bewaarde plaatsen": "Saved places",
    "Verwijderen": "Remove",
    "Koude lucht.": "Cold air.",
    "IJskoude lucht.": "Bitterly cold air.",
    "Koude, droge lucht.": "Cold, dry air.",
    "IJskoude, droge lucht.": "Bitterly cold, dry air.",
    "IJskoude, vochtige lucht.": "Bitterly cold, humid air.",
    "Deze kalenderdag per uur.": "This calendar day by the hour.",
    "Automatisch; nu Licht. Kies Licht of Donker voor deze browsersessie.": "Automatic; currently Light. Choose Light or Dark for this browser session.",
    "Automatisch; nu Donker. Kies Licht of Donker voor deze browsersessie.": "Automatic; currently Dark. Choose Light or Dark for this browser session.",
    "Gegevens opnieuw ophalen": "Reload the data",
    "Gegevens ophalen.": "Loading data.",
    "Opnieuw proberen": "Try again",
    "Delen": "Share",
    "Link gekopieerd": "Link copied",
    "Kopieer deze link:": "Copy this link:",
    "Voeg deze plaats toe aan je lijst": "Add this place to your list",
    "Bezig": "Loading",
    "Weergave": "Appearance",
    "Snel naar": "Quick links",
    "Weergave kiezen": "Choose appearance",
    "Licht": "Light",
    "Donker": "Dark",
    "Auto": "Auto",
    "Licht of donker": "Light or dark",
    "Auto (volgt je systeem)": "Auto (follows your system)",
    "Automatisch: volgt de licht/donker-instelling van je apparaat": "Automatic: follows your device's light/dark setting",
    "Schakel donkere weergave in": "Switch to dark mode",
    "Uren": "Hours",
    "Nacht": "Night",
    "Lucht": "Air",
    "Zeven dagen": "Seven-day forecast",
    "7 dagen": "7 days",
    "Komende zeven dagen": "Next seven days",
    "De komende zeven dagen": "The next seven days",
    "Alle uren bekijken": "See all hours",
    "(zomertijd)": "(summer time)",
    "(wintertijd)": "(winter time)",
    "Geen uurgegevens": "No hourly data",
    /* Toegankelijke tekst van de mobiele detailkaart (alleen voor hulptechnologie): groepsnaam en ontbrekende waarde. */
    "Details voor": "Details for", "niet beschikbaar": "not available",
    "Geen komende uren meer vandaag.": "No more upcoming hours today.",
    "Voor dit venster zijn geen geldige uurwaarden beschikbaar. Probeer te verversen of kies een andere dag.": "No valid hourly values are available for this period. Try refreshing or choose another day.",
    "Minder uren tonen": "Show fewer hours",
    "Meer nachten bekijken": "See more nights",
    "Minder nachten tonen": "Show fewer nights",
    "Terug naar nu": "Back to now",
    "Meer plaatsen": "More places",
    "Plaatsen in de buurt": "Places nearby",
    "Scrol horizontaal voor alle kolommen.": "Scroll horizontally to see all columns.",
    "Houd de grafiek vast voor details.": "Press and hold the chart for details.",
    "Kies een dag om die verwachting in de grafiek te bekijken.": "Choose a day to see its forecast in the chart.",
    "Kies een tijdstip in de grafiek voor de details van dat uur.": "Select a time in the chart to see the details for that hour.",
    "Kies een tijdstip in de grafiek voor uurdetails.": "Select a time in the chart to see hourly details.",
    "Technische locatiegegevens": "Technical location details",
    "Uitleg meetwaarden": "About these measurements",
    "Over deze gegevens": "About this data",
    "De weerapp kon niet worden gestart. Controleer je verbinding en laad de pagina opnieuw.": "The weather app could not start. Check your connection and reload the page.",
    "Deze browser deelt geen locatie.": "This browser cannot share your location.",
    "Zoeken is niet gelukt. Probeer het opnieuw.": "Search failed. Please try again.",
    "Probeer het opnieuw zodra je weer online bent.": "Please try again once you are back online.",
    "Locatie geweigerd. Zoek hierboven een plaats.": "Location access denied. Search for a place above.",
    "Locatie niet beschikbaar. Zoek hierboven een plaats.": "Location unavailable. Search for a place above.",
    "Het bepalen van de locatie duurde te lang. Probeer opnieuw of zoek hierboven een plaats.": "Finding your location took too long. Try again or search for a place above.",
    "Gps geeft niets terug, grovere meting proberen.": "GPS returned nothing; trying a less precise location.",
    "Deze gedeelde locatie is ongeldig. Controleer de link, zoek een plaats of gebruik Mijn locatie.": "This shared location is invalid. Check the link, search for a place or use My location.",
    "Deze gedeelde locatie is ongeldig. Zoek een plaats of gebruik Mijn locatie.": "This shared location is invalid. Search for a place or use My location.",
    "Deze locatie is ongeldig. Zoek een plaats of gebruik Mijn locatie.": "This location is invalid. Search for a place or use My location.",
    "Weergegevens konden niet worden opgehaald.": "The weather data could not be fetched.",
    "Verwachting wordt aangevuld.": "Loading the rest of the forecast.",
    "Verwachting niet beschikbaar": "Forecast unavailable",
    "Weerbeeld niet beschikbaar": "Weather overview unavailable",
    "Niet beschikbaar.": "Not available.",
    "Voor deze locatie niet beschikbaar": "Not available for this location",
    "Geen uurgegevens beschikbaar.": "No hourly data available.",

    /* Kopjes en secties */
    "In het kort": "At a glance",
    "Komende uren": "Next few hours",
    "Komend uur": "Next hour",
    "Het etmaal": "24 hours",
    "Dag": "Day",
    "Dagverwachting": "Daily forecast",
    "Deze dag": "This day",
    "Vandaag": "Today",
    "Morgen": "Tomorrow",
    "Gisteren": "Yesterday",
    "Vanavond": "This evening",
    "Vannacht": "Tonight",
    "Eerstvolgend": "Next",
    "Verwachting": "Forecast",
    "Tijd": "Time",
    "Weer": "Weather",
    "Temperatuur": "Temperature",
    "Gevoel": "Feels like",
    "Neerslag": "Precipitation",
    "Neerslagkans": "Chance of precipitation",
    "Kans": "Chance",
    "Hoeveelheid": "Amount",
    "Wind": "Wind",
    "Wind max": "Max wind",
    "Windstoot": "Gust",
    "Windrichting": "Wind direction",
    "Min": "Min",
    "Max": "Max",
    "Minimum": "Minimum",
    "Maximum": "Maximum",
    "Temp.bereik": "Temp. range",
    "Bewolking": "Cloud cover",
    "Luchtvochtigheid": "Humidity",
    "Zicht": "Visibility",
    "Zicht en maan": "Visibility and moon",
    "Zonlicht": "Sunlight",
    "Zonuren": "Sunshine hours",
    "Zonuren morgen": "Sunshine hours tomorrow",
    "UV-piek vandaag": "UV peak today",
    "UV-piek morgen": "UV peak tomorrow",
    "Verwachte UV-piek": "Expected UV peak",
    "Tijd tot zonsondergang": "Time until sunset",
    "Tijd tot zonsopkomst": "Time until sunrise",
    "Zonsondergang": "Sunset",
    "Zonsopkomst": "Sunrise",
    "Pooldag": "Polar day",
    "Poolnacht": "Polar night",
    "Zon gaat niet onder": "Sun does not set",
    "Zon komt niet op": "Sun does not rise",
    "Nachtzicht": "Stargazing",
    "Maan": "Moon",
    "Zichtscore": "Stargazing score",
    "Beoordeling": "Rating",
    "Indicatie": "Estimate",
    "Beste zichtperiode": "Best viewing window",
    "Volgende volledige nacht": "Next full night",
    "Pollen": "Pollen",
    "Europese AQI": "European AQI",
    "AQI (VS-schaal)": "AQI (US scale)",
    "Lucht, pollen en zon": "Air, pollen and sun",
    "Huidige status": "Current status",
    "Opvallend": "Notable",
    "Officiële melding": "Official notice",
    "Officiële weerwaarschuwing": "Official weather warning",
    "Weergrafiek": "Weather chart",
    "Grafiekgegevens": "Chart data",
    "Alle uurdetails": "All hourly details",
    "Temperatuur en neerslag per uur": "Temperature and precipitation by hour",
    "Uur in de temperatuurgrafiek": "Hour in the temperature chart",
    "Alternatieve gegevensweergave van de huidige weergrafiek.": "Alternative data view of the current weather chart.",
    "Dag- en nachtverloop met temperatuur, spreiding en neerslagkans": "Day and night overview with temperature, range and chance of precipitation",
    "Komende uren met weer, temperatuur, neerslagkans, neerslaghoeveelheid en wind in de lokale tijd van de geselecteerde plaats": "Forecast for the next few hours: weather conditions, temperature, chance and amount of precipitation, and wind. Times are local to the selected place.",
    "Temperatuur, neerslagkans en neerslaghoeveelheid per uur voor de uren in de grafiek": "Hourly temperature, precipitation chance and amount for the period shown in the chart",
    "Temperatuur per uur, verticaal scrollbaar": "Hourly temperature, vertically scrollable",
    "Neerslag komend uur": "Precipitation next hour",
    "Neerslagkans komend uur": "Chance of precipitation next hour",
    "Neerslag komende twee uur": "Precipitation next two hours",
    "Neerslag per kwartier": "Precipitation per 15 minutes",
    "Neerslag nu": "Precipitation now",
    "Samenvatting neerslag komende twee uur": "Summary of precipitation over the next two hours",
    "Verwachte neerslag komend uur": "Expected precipitation next hour",
    "Verwachte totale hoeveelheid": "Expected total amount",
    "Hoogste neerslagkans": "Highest chance of precipitation",
    "Neerslagtype": "Type of precipitation",
    "Verwacht begin rond": "Expected to start around",
    "Verwacht droog rond": "Expected to turn dry around",
    "Kwartierwaarden": "15-minute values",
    "kans · verwacht totaal": "chance · expected total",
    "kans · verwachte hoeveelheid": "chance · expected amount",
    "kans · hoeveelheid onzeker": "chance · amount uncertain",
    "verwacht totaal": "expected total",
    "hoeveelheid onzeker": "amount uncertain",
    "De komende 24 uur": "The next 24 hours",
    "De komende 48 uur": "The next 48 hours",
    "Komende 24 uur": "Next 24 hours",
    "Komende 48 uur": "Next 48 hours",
    "In de komende 24 uur": "In the next 24 hours",
    "Temperatuur komende 3 uur": "Temperature next 3 hours",
    "Bronnen": "Sources",
    "Bronnen voor deze weergave": "Sources for this view",
    "Over deze site": "About this site",
    "Privacy & gegevens": "Privacy & data",
    "Vragen of feedback?": "Questions or feedback?",
    "Mail naar": "Email",
    "Mail naar support@watishetweer.nl": "Email support@watishetweer.nl",
    /* Contactpagina: volledige zinnen, knoppen en dynamische kopieerstatus. */
    "Contact | watishetweer.nl": "Contact | watishetweer.nl",
    "Heb je een vraag, opmerking of idee voor watishetweer.nl? Je kunt een e-mail sturen naar support@watishetweer.nl.": "Do you have a question, comment or idea for watishetweer.nl? You can email support@watishetweer.nl.",
    "E-mail openen": "Open email",
    "Kopieer e-mailadres": "Copy email address",
    "E-mailadres gekopieerd.": "Email address copied.",
    "Kopiëren lukte niet. Selecteer het e-mailadres hierboven om het handmatig te kopiëren.": "Could not copy the email address. Select the address above to copy it manually.",
    "Wanneer je mailprogramma niet automatisch opent, kun je het adres hierboven selecteren of kopiëren.": "If your email app does not open automatically, you can select or copy the address above.",
    "Weer per plaats": "Weather by place",
    "Populaire plaatsen in Nederland": "Popular places in the Netherlands",
    "Menu": "Menu",
    "Weer en plaatsen": "Weather and places",
    "Actueel weer": "Current weather",
    "Sterren en nacht": "Stars and night",
    "Nachtzicht vanavond": "Stargazing tonight",
    "Seizoenen en feestdagen": "Seasons and holidays",
    "Over en informatie": "About and information",
    "Contact": "Contact",
    "Zoek een plaats in de lijst": "Search for a place in the list",
    "Plaatsen per beginletter": "Places by first letter",
    "Gemiddelden per maand": "Monthly averages",
    "Bekijk per maand": "View by month",
    "Maand": "Month",
    "Overdag (°C)": "Daytime (°C)",
    "'s Nachts (°C)": "Night-time (°C)",
    "Neerslag (mm)": "Precipitation (mm)",
    "Zon (uur)": "Sunshine (hours)",
    "gemiddelde hoogste temperatuur overdag": "average daytime high",
    "gemiddelde laagste temperatuur 's nachts": "average night-time low",
    "neerslag per maand in millimeter": "precipitation per month in millimetres",
    "uren zonneschijn per maand": "hours of sunshine per month",
    "Weersinformatie is algemeen en probabilistisch. Gebruik deze niet als enige basis voor persoonlijke veiligheid, luchtvaart, scheepvaart of noodplanning; raadpleeg daarvoor officiële meteorologische diensten en autoriteiten.": "Weather information is general and probabilistic. Do not use it as the only basis for personal safety, aviation, shipping or emergency planning; consult official meteorological services and authorities for that.",
    "© OpenStreetMap-bijdragers": "© OpenStreetMap contributors",

    /* Weer nu en tegels */
    "nu": "now",
    "vanaf nu": "from now",
    "Droog": "Dry",
    "DROOG": "DRY",
    "Geen neerslag verwacht.": "No precipitation expected.",
    "Geen neerslag verwacht": "No precipitation expected",
    "geen neerslag verwacht": "no precipitation expected",
    "Het regent nu.": "It is raining now.",
    "Het sneeuwt nu.": "It is snowing now.",
    "Het onweert nu.": "There is a thunderstorm now.",
    "Het hagelt nu.": "It is hailing now.",
    "Het motregent nu.": "It is drizzling now.",
    "Er valt nu neerslag.": "There is precipitation now.",
    "Nu geen meetbare neerslag gedetecteerd.": "No measurable precipitation detected right now.",
    "Het wordt de komende uren warmer.": "It will get warmer over the coming hours.",
    "Het wordt de komende uren koeler.": "It will get cooler over the coming hours.",
    "Er is niet genoeg data voor een betrouwbare trend.": "There is not enough data for a reliable trend.",
    "Vrijwel windstil.": "Almost calm.",
    "Windrichting niet beschikbaar.": "Wind direction unavailable.",
    "Windgegevens zijn momenteel niet beschikbaar.": "Wind data is currently unavailable.",
    "Windsnelheid niet beschikbaar.": "Wind speed unavailable.",
    "Bewolking niet beschikbaar.": "Cloud cover unavailable.",
    "Luchtvochtigheid niet beschikbaar.": "Humidity unavailable.",
    "Gevoelstemperatuur niet beschikbaar": "Feels-like temperature unavailable",
    "Zoninformatie niet beschikbaar": "Sunrise and sunset times unavailable",
    "Zoninformatie niet beschikbaar.": "Sunrise and sunset times unavailable.",
    "Zonuren niet beschikbaar.": "Sunshine hours unavailable.",
    "Zonuren niet beschikbaar": "Sunshine hours unavailable",
    "UV-gegevens voor vandaag niet beschikbaar.": "UV data for today unavailable.",
    "UV-gegevens voor vandaag worden bijgewerkt.": "UV data for today is being updated.",
    "Nauwelijks UV vandaag.": "Hardly any UV today.",
    "Nauwelijks UV verwacht vandaag.": "Hardly any UV expected today.",
    "Nauwelijks UV verwacht morgen.": "Hardly any UV expected tomorrow.",
    "Naar verwachting veel zon vandaag.": "Plenty of sunshine expected today.",
    "Naar verwachting veel zon morgen.": "Plenty of sunshine expected tomorrow.",
    "Naar verwachting bijna de hele dag zon.": "Sunshine expected for almost the whole day.",
    "Naar verwachting enkele uren zon vandaag.": "A few hours of sunshine expected today.",
    "Naar verwachting meerdere uren zon vandaag.": "Several hours of sunshine expected today.",
    "Naar verwachting weinig zon vandaag.": "Little sunshine expected today.",
    "Een aantal zonuren vandaag": "Some sunshine today",
    "Vandaag redelijk wat zon": "A fair amount of sunshine today",
    "Weinig zon vandaag": "Little sunshine today",
    "De zon gaat binnen de beschikbare verwachting niet onder.": "The sun does not set within the available forecast.",
    "De zon komt binnen de beschikbare verwachting niet op.": "The sun does not rise within the available forecast.",
    "Geen zonsondergang in de beschikbare verwachting.": "No sunset within the available forecast.",
    "zon komt niet onder of niet op": "sun does not set or does not rise",
    "daglichtduur niet beschikbaar": "daylight duration unavailable",
    "geen daglicht": "no daylight",
    "0 uur daglicht": "0 hours of daylight",
    "24 uur daglicht": "24 hours of daylight",
    "Geen pollen verwacht voor dit uur.": "No pollen expected for this hour.",
    "Weinig pollen verwacht voor dit uur.": "Low pollen levels expected for this hour.",
    "Pollen verwacht voor dit uur.": "Pollen expected for this hour.",
    "Veel pollen verwacht voor dit uur.": "High pollen levels expected for this hour.",
    "Pollendata voor het huidige uur niet beschikbaar": "Pollen data for the current hour unavailable",
    "Geen pollendata voor deze locatie": "No pollen data for this location",
    "Geen noemenswaardige concentraties": "No significant concentrations",
    "Luchtkwaliteit wordt opgehaald…": "Loading air quality…",
    "Luchtkwaliteit is voor deze locatie niet beschikbaar.": "Air quality is not available for this location.",
    "Pollenwaarden zijn een verwachting van CAMS; de werkelijke blootstelling kan lokaal verschillen.": "Pollen values are a CAMS forecast; actual exposure can vary locally.",
    "Pollenwaarden zijn een verwachting van CAMS; de werkelijke blootstelling kan lokaal verschillen. Het niveau (weinig tot zeer veel) volgt de pollenschaal van het National Allergy Bureau (AAAAI).": "Pollen values are a CAMS forecast; actual exposure can vary locally. The level (low to very high) follows the pollen scale of the National Allergy Bureau (AAAAI).",
    "Het niveau (weinig tot zeer veel) volgt de pollenschaal van het National Allergy Bureau (AAAAI).": "The level (low to very high) follows the pollen scale of the National Allergy Bureau (AAAAI).",
    "Comfortabele luchtvochtigheid.": "Comfortable humidity.",
    "Normale luchtvochtigheid.": "Normal humidity.",
    "Lage relatieve luchtvochtigheid.": "Low relative humidity.",
    "Hoge relatieve luchtvochtigheid.": "High relative humidity.",
    "Zeer hoge relatieve luchtvochtigheid.": "Very high relative humidity.",
    "Gemiddelde relatieve luchtvochtigheid.": "Average relative humidity.",
    "Aangenaam, niet plakkerig.": "Pleasant, not sticky.",
    "Niet plakkerig.": "Not sticky.",
    "Voelt plakkerig aan.": "Feels sticky.",
    "Voelt wat plakkerig aan.": "Feels a little sticky.",
    "Benauwd en plakkerig.": "Muggy and sticky.",
    "Zeer benauwd en plakkerig.": "Very muggy and sticky.",
    "Droge hitte, niet plakkerig.": "Dry heat, not sticky.",
    "Droge lucht, niet plakkerig.": "Dry air, not sticky.",
    "Fris, niet plakkerig.": "Fresh, not sticky.",
    "Vochtig, maar niet plakkerig.": "Humid, but not sticky.",
    "Zeer vochtig, maar niet plakkerig.": "Very humid, but not sticky.",
    "Koude, vochtige lucht.": "Cold, humid air.",
    "Droge lucht.": "Dry air.",
    "Vochtige lucht.": "Humid air.",
    "Zeer vochtige lucht.": "Very humid air.",
    "De lucht is vochtig.": "The air is humid.",
    "De lucht is vrij droog.": "The air is fairly dry.",
    "voelt doorgaans niet klam.": "usually does not feel clammy.",
    "voelt klam aan.": "feels clammy.",
    "voelt zeer klam aan.": "feels very clammy.",
    "kan wat klam aanvoelen.": "can feel a little clammy.",
    "meestal aangenaam.": "usually pleasant.",
    "Goed zicht.": "Good visibility.",
    "Redelijk zicht.": "Moderate visibility.",
    "Beperkt zicht.": "Reduced visibility.",
    "Goed zicht, tien kilometer of meer.": "Good visibility, ten kilometres or more.",
    "Goed zicht, meer dan tien kilometer.": "Good visibility, more than ten kilometres.",
    "Goed zicht, ongeveer tien kilometer.": "Good visibility, about ten kilometres.",
    "Slecht zicht, minder dan een kilometer.": "Poor visibility, less than a kilometre.",
    "Zeer slecht zicht in de verwachting (minder dan 1 km).": "Very poor visibility in the forecast (less than 1 km).",
    "Geen windstootverwachting voor dit uur.": "No gust forecast for this hour.",
    "Verwachte hoogste windstoot in dit uur.": "Expected strongest gust this hour.",
    "Verwachte hoeveelheid in het komende uur.": "Expected amount in the next hour.",
    "Dit is de neerslagkans voor het komende uur.": "This is the chance of precipitation for the next hour.",
    "Dit is het verwachte totaal in het komende uur.": "This is the expected total for the next hour.",
    "Neerslagkans niet beschikbaar.": "Chance of precipitation unavailable.",
    "neerslagkans niet beschikbaar": "chance of precipitation unavailable",
    "Neerslagkans voor het komende uur niet beschikbaar.": "Chance of precipitation for the next hour unavailable.",
    "Neerslaggegevens niet beschikbaar": "Precipitation data unavailable",
    "Neerslaggegevens niet beschikbaar.": "Precipitation data unavailable.",
    "Neerslagverwachting onzeker.": "Precipitation forecast uncertain.",
    "Geen meetbare hoeveelheid berekend.": "No measurable amount calculated.",
    "geen meetbare hoeveelheid": "no measurable amount",
    "Geen betrouwbare kans beschikbaar": "No reliable chance available",
    "Kans en hoeveelheid spreken elkaar tegen": "Chance and amount contradict each other",
    "Kans en dagsom zijn verschillende modelwaarden en hoeven daarom niet één op één samen te vallen.": "The chance and the daily total are separate model values, so they do not have to match exactly.",
    "Waarom 0% kans bij neerslag?": "Why 0% chance despite predicted precipitation?",
    "Neerslagkans en verwachte hoeveelheid zijn afzonderlijke modelwaarden. Ze kunnen verschillen; 0% is geen garantie dat het droog blijft.": "The chance and expected amount of precipitation are separate model estimates. They can differ; 0% does not guarantee dry weather.",
    "Minimum en maximum gelden voor de volledige kalenderdag.": "Minimum and maximum apply to the full calendar day.",
    /* Verborgen labels in de dagregel (toegankelijke naam). */
    "Maximale wind": "Maximum wind", "Maximale wind onbekend": "Maximum wind unknown", "Minimum onbekend": "Minimum unknown", "Maximum onbekend": "Maximum unknown",
    "Minimumtemperatuur": "Minimum temperature", "Maximumtemperatuur": "Maximum temperature", "Minimumtemperatuur onbekend": "Minimum temperature unknown", "Maximumtemperatuur onbekend": "Maximum temperature unknown",
    "Neerslaggegevens onbekend": "Precipitation data unknown", "Droog over de hele dag": "Dry for the whole day", "Droog in de rest van vandaag": "Dry for the rest of today",
    "De totale neerslagverwachting voor vandaag is niet beschikbaar.": "The total precipitation forecast for today is not available.",
    "Voor vandaag wordt er geen neerslag verwacht.": "No precipitation is expected today.",
    "Voor vandaag worden hooguit enkele druppels verwacht.": "At most a few drops are expected today.",
    "Actueel gemeten neerslagintensiteit.": "Currently measured precipitation rate.",
    "Actuele neerslagintensiteit.": "Current precipitation rate.",
    "Kwartierverwachting op basis van weermodellen.": "15-minute forecast based on weather models.",
    "Kwartierwaarden tonen de verwachting per voorafgaand kwartier.": "Each 15-minute value shows the forecast for the preceding 15-minute interval.",
    "Kwartierdata is voor deze locatie niet beschikbaar.": "15-minute data is not available for this location.",
    "KNMI-neerslagdata voor nu en de komende twee uur.": "KNMI precipitation data for now and the next two hours.",
    "De bronresolutie verschilt per regio. Buiten gebieden met echte 15-minutenmodeldata kan Open-Meteo uurdata interpoleren.": "Source resolution varies by region. Outside areas with true 15-minute model data, Open-Meteo may interpolate hourly data.",
    "Voor Nederlandse locaties gebruikt deze neerslagweergave actuele KNMI-puntdata en de KNMI-nowcast. Temperatuur, wind en de langere verwachting blijven uit de gewone weermodellen komen.": "For locations in the Netherlands, this precipitation view uses current KNMI point data and the KNMI nowcast. Temperature, wind and the longer forecast still come from the usual weather models.",
    "Voor Belgische locaties wordt actuele neerslag aangevuld met KNMI-puntdata. De komende uren volgen de beschikbare kwartier- en modelverwachting.": "For locations in Belgium, current precipitation is supplemented with KNMI point data. The coming hours follow the available 15-minute and model forecast.",
    "De balken tonen neerslag per kwartier, opgebouwd uit KNMI-stappen van vijf minuten.": "The bars show 15-minute precipitation totals, calculated from five-minute KNMI intervals.",
    "Kwartierwaarden zijn sommen over het voorafgaande kwartier en kunnen afhankelijk van de locatie uit uurdata zijn geïnterpoleerd.": "15-minute values are totals over the preceding 15 minutes and, depending on the location, may be interpolated from hourly data.",
    "Eerst de neerslagkans, daarna het verwachte totaal in het komende uur.": "First the chance of precipitation, then the expected total for the next hour.",
    "Meetbare neerslag staat als aaneengesloten perioden onder de temperatuurcurve.": "Measurable precipitation is shown as continuous periods below the temperature curve.",
    "Bij iedere regenperiode staat het tijdvak en de verwachte hoeveelheid.": "Each rain period shows its time span and expected amount.",
    "De belangrijkste regenperioden zijn gelabeld; de overige blijven via de grafiekdetails beschikbaar.": "The main rain periods are labelled; the others remain available in the chart details.",
    "Neerslagkansen blijven via de details beschikbaar.": "Chances of precipitation remain available in the details.",
    "Neerslagpercentages gelden voor het voorafgaande uur; waarden links van de nu-lijn zijn verlopen.": "Precipitation probabilities apply to the preceding hour; values to the left of the “now” line are in the past.",

    /* Neerslagzinnen (volledig) */
    "De komende twee uur wordt er geen neerslag verwacht.": "No precipitation is expected in the next two hours.",
    "Voor de komende twee uur wordt er geen neerslag verwacht.": "No precipitation is expected for the next two hours.",
    "De komende twee uur blijft het droog.": "It will stay dry for the next two hours.",
    "De komende twee uur blijft het waarschijnlijk droog.": "It will probably stay dry for the next two hours.",
    "De komende twee uur is er een kleine kans op neerslag.": "There is a low chance of precipitation in the next two hours.",
    "De komende twee uur is de neerslagkans groot, maar de hoeveelheid onzeker.": "The chance of precipitation in the next two hours is high, but the amount is uncertain.",
    "De komende twee uur valt er neerslag.": "There will be precipitation in the next two hours.",
    "De kans op neerslag in de komende twee uur is zeer klein.": "The chance of precipitation in the next two hours is very low.",
    "De neerslagverwachting voor de komende twee uur is onzeker.": "The precipitation forecast for the next two hours is uncertain.",
    "In de komende twee uur is neerslag mogelijk.": "Precipitation is possible in the next two hours.",
    "In de komende twee uur kunnen enkele druppels vallen.": "A few drops may fall in the next two hours.",
    "Volgens de KNMI-radar kunnen er de komende twee uur enkele druppels vallen.": "According to the KNMI radar forecast, a few drops may fall in the next two hours.",
    "Het is nu droog. In de komende twee uur kunnen enkele druppels vallen.": "It is dry now. A few drops may fall in the next two hours.",
    "Het is nu droog. Volgens de KNMI-radar kunnen er de komende twee uur enkele druppels vallen.": "It is dry now. According to the KNMI radar forecast, a few drops may fall in the next two hours.",
    "Het is nu droog. In de komende twee uur wordt neerslag verwacht.": "It is dry now. Precipitation is expected in the next two hours.",
    "Er valt nu neerslag en dat blijft de komende twee uur zo.": "There is precipitation now and it will continue for the next two hours.",
    "Het regent nu en dat houdt de komende twee uur aan.": "It is raining now and will continue for the next two hours.",
    "Voor de komende twee uur is er niet genoeg data voor een betrouwbare inschatting.": "There is not enough data for a reliable estimate for the next two hours.",
    "Voor de komende twee uur ontbreken voldoende gegevens.": "There is not enough data for the next two hours.",
    "Onvoldoende gegevens voor een betrouwbare neerslaginschatting in de komende twee uur.": "Not enough data for a reliable precipitation estimate for the next two hours.",
    "Het komende uur is er een zeer kleine kans op neerslag.": "There is a very low chance of precipitation in the next hour.",
    "Het komende uur is er een kleine kans op neerslag.": "There is a low chance of precipitation in the next hour.",
    "Het komende uur is er een grote kans op neerslag.": "There is a high chance of precipitation in the next hour.",
    "Het komende uur is er een zeer grote kans op neerslag.": "There is a very high chance of precipitation in the next hour.",
    "Het komende uur is neerslag mogelijk.": "Precipitation is possible in the next hour.",
    "Het komende uur wordt neerslag verwacht.": "Precipitation is expected in the next hour.",
    "Het komende uur zijn enkele druppels mogelijk.": "A few drops are possible in the next hour.",
    "Komend uur is de neerslagkans zeer klein.": "The chance of precipitation in the next hour is very low.",
    "Neerslag is mogelijk.": "Precipitation is possible.",
    "Grote kans op neerslag.": "High chance of precipitation.",
    "Kleine kans op neerslag.": "Low chance of precipitation.",
    "Zeer grote kans op neerslag.": "Very high chance of precipitation.",
    "Zeer kleine kans op neerslag.": "Very low chance of precipitation.",
    "Ook later vandaag blijft de neerslagkans groot.": "The chance of precipitation stays high later today too.",
    "Ook later vandaag blijft de neerslagkans zeer groot.": "The chance of precipitation stays very high later today too.",
    "Ook later vandaag blijft neerslag mogelijk.": "Precipitation remains possible later today too.",
    "Ook later vandaag blijft neerslag onwaarschijnlijk.": "It should stay dry for the rest of today too.",
    "De verwachte hoeveelheid is onzeker.": "The expected amount is uncertain.",
    "Geen betrouwbare aanvullende samenvatting beschikbaar.": "No reliable additional summary available.",
    "Onvoldoende gegevens voor een betrouwbare beoordeling.": "Not enough data for a reliable assessment.",
    "Vannacht blijft de temperatuur ongeveer gelijk.": "Tonight the temperature stays about the same.",

    /* Nachtzicht */
    /* Alleen de officiële Dark Sky Park-informatie voor Lauwersmeer. */
    "Bron:": "Source:",
    "Waar kun je sterren kijken in Nationaal Park Lauwersmeer?": "Where can you go stargazing in Lauwersmeer National Park?",
    "Nationaal Park Lauwersmeer is sinds oktober 2016 officieel erkend als Dark Sky Park. Bij helder weer en weinig storende verlichting kun je er veel sterren zien en soms ook de Melkweg. De parkorganisatie noemt drie geschikte plekken: Activiteitencentrum Lauwersnest, hemelplatform Achter de Zwarten bij Suyderoogh en hemelplatform Vlinderbalg aan de Strandweg.": "Lauwersmeer National Park has been officially recognised as a Dark Sky Park since October 2016. On a clear night, away from intrusive lighting, you can see many stars and sometimes the Milky Way. The park organisation recommends three locations: Lauwersnest Visitor Centre, the Achter de Zwarten sky-viewing platform near Suyderoogh, and the Vlinderbalg platform on Strandweg.",
    "Op de wegen en paden gelden volgens de parkorganisatie 's nachts in beginsel dezelfde toegangsregels als overdag; militair oefenterrein Marnewaard is uitgezonderd. Controleer vóór je bezoek de actuele informatie van het park en blijf op toegankelijke routes. De verwachting en lichtvervuilingsklasse hierboven gelden voor een representatief punt in het park; plaatselijke omstandigheden kunnen afwijken.": "According to the park organisation, the usual rules for walking on roads and paths also apply at night, except in the Marnewaard military training area. Check the park's current visitor information before travelling and stay on accessible routes. The forecast and light pollution category above refer to a representative point in the park; conditions may differ at your exact viewing location.",
    "Hoe goed je 's nachts de sterren kunt zien, hangt af van bewolking, zicht, mist, neerslag, vocht, wind en maanlicht.": "How well you can see the stars at night depends on cloud, visibility, fog, precipitation, humidity, wind and moonlight.",
    "Globale zichtscore op basis van de huidige verwachting": "Approximate stargazing score based on the current forecast",
    "Voorlopige zichtscore op basis van de huidige verwachting": "Provisional stargazing score based on the current forecast",
    "Zichtscore op basis van de huidige verwachting": "Stargazing score based on the current forecast",
    "Geen betrouwbare zichtscore": "No reliable stargazing score",
    "Geen nachtdata beschikbaar.": "No night data available.",
    "Geen gunstig kijkvenster.": "No favourable viewing window.",
    "Geen gunstig kijkvenster in deze periode.": "No favourable viewing window in this period.",
    "Geen aaneengesloten gunstig modelvenster": "No continuous favourable window in the model",
    "Beste periode van de avond tot de vroege ochtend.": "Best period: from the evening into the early morning.",
    "Beste periode van de nacht tot de vroege ochtend.": "Best period: overnight into the early morning.",
    "Waarschijnlijk beste periode van de nacht tot de vroege ochtend.": "Likely best period: overnight into the early morning.",
    "Waarschijnlijk beste periode van de avond tot de vroege ochtend.": "Likely best period: from the evening into the early morning.",
    "Beste periode": "Best period",
    "Beste periode.": "Best period.",
    "Relatief beste periode": "Best available period",
    "Relatief beste periode.": "Best available period.",
    "De omstandigheden zijn redelijk.": "Conditions are fair.",
    "De totale zichtscore is hoog.": "The overall stargazing score is high.",
    "De rest van de nacht blijft de maan onder de horizon.": "The moon stays below the horizon for the rest of the night.",
    "De rest van de nacht blijft de maan boven de horizon.": "The moon stays above the horizon for the rest of the night.",
    "de rest van de nacht boven de horizon": "above the horizon for the rest of the night",
    "de rest van de nacht onder de horizon": "below the horizon for the rest of the night",
    "De maan blijft onder de horizon.": "The moon stays below the horizon.",
    "De maan blijft boven de horizon.": "The moon stays above the horizon.",
    "maan blijft onder de horizon": "moon stays below the horizon",
    "maan blijft boven de horizon": "moon stays above the horizon",
    "Onvoldoende data": "Not enough data",
    "Onvoldoende consistente gegevens": "Not enough consistent data",
    "Onzeker": "Uncertain",
    "volgende nacht": "next night",

    /* Waarschuwingen */
    "Officiële weerwaarschuwingen controleren…": "Checking official weather warnings…",
    "Geen officiële waarschuwing.": "Not an official warning.",
    "Geen officiële weerwaarschuwingen voor deze locatie.": "No official weather warnings for this location.",
    "Voor deze locatie kunnen we geen officiële weerwaarschuwingen tonen.": "We cannot show official weather warnings for this location.",
    "Officiële weerwaarschuwingen konden tijdelijk niet worden opgehaald.": "Official weather warnings are temporarily unavailable.",
    "Geldt voor een groter gebied, niet per se voor deze plaats.": "Applies to a wider area, not necessarily to this place.",
    "Nederlandse kop: vertaling van de officiële categorie. Brontekst onvertaald.": "Heading translated from the official warning category. Source text unchanged.",
    "Officiële brontekst (niet vertaald):": "Official source text (not translated):",
    "Officiële brontekst (ingekort en niet vertaald):": "Official source text (shortened and not translated):",
    "Officiële tekst van de National Weather Service (ingekort)": "Official text from the National Weather Service (shortened)",
    "Automatisch vertaald (niet officieel):": "Machine translated (not official):",
    "Bekijk officiële oorspronkelijke tekst": "View original official text",
    /* Compacte waarschuwingkaart (30 november 2026): uitklap met de volledige officiële tekst. */
    "Volledige officiële tekst": "Full official text",
    "Officiële weerwaarschuwingen": "Official weather warnings",
    "Bekijk deze waarschuwing bij de officiële bron": "View this warning at the official source",
    "Officiële tekst van de National Weather Service": "Official text from the National Weather Service",
    "Officiële titel hierboven ongewijzigd. Bron: National Weather Service.": "Official title above unchanged. Source: National Weather Service.",
    "De Amerikaanse weerdienst heeft voor deze locatie een officiële waarschuwing uitgegeven.": "The US National Weather Service has issued an official warning for this location.",
    /* Soort melding van de Amerikaanse weerdienst; de kop noemt de gebeurtenis zelf. */
    "De Amerikaanse weerdienst heeft voor deze locatie een waarschuwing uitgegeven.": "The US National Weather Service has issued a warning for this location.",
    "De Amerikaanse weerdienst heeft voor deze locatie een waakzaamheidsmelding (watch) uitgegeven.": "The US National Weather Service has issued a watch for this location.",
    "De Amerikaanse weerdienst heeft voor deze locatie een advies uitgegeven.": "The US National Weather Service has issued an advisory for this location.",
    "De Amerikaanse weerdienst heeft voor deze locatie een officiële melding uitgegeven.": "The US National Weather Service has issued an official notice for this location.",
    /* Ernst zoals de Amerikaanse weerdienst die opgeeft; geen KNMI- of MeteoAlarm-kleurcode. */
    "Ernst volgens de Amerikaanse weerdienst: gering.": "Severity according to the US National Weather Service: minor.",
    "Ernst volgens de Amerikaanse weerdienst: matig.": "Severity according to the US National Weather Service: moderate.",
    "Ernst volgens de Amerikaanse weerdienst: ernstig.": "Severity according to the US National Weather Service: severe.",
    "Ernst volgens de Amerikaanse weerdienst: extreem.": "Severity according to the US National Weather Service: extreme.",
    "Ernst volgens de Amerikaanse weerdienst: niet opgegeven.": "Severity according to the US National Weather Service: not stated.",
    "+ 1 andere waarschuwing": "+ 1 other warning",
    "Waakzaamheid voor overstromingen": "Flood watch",
    "Waakzaamheid voor tornado's": "Tornado watch",
    "Waakzaamheid voor zwaar onweer": "Severe thunderstorm watch",
    "Waarschuwing voor extreme hitte": "Extreme heat warning",
    "Waarschuwing voor hitte": "Heat warning",
    "Waarschuwing voor overstromingen": "Flood warning",
    "Waarschuwing voor plotselinge overstromingen": "Flash flood warning",
    "Waarschuwing voor zeer harde wind": "High wind warning",
    "Waarschuwing voor zwaar onweer": "Severe thunderstorm warning",
    "Waarschuwing voor zwaar winterweer": "Winter storm warning",
    "Tornadowaarschuwing": "Tornado warning",
    "Hitteadvies": "Heat advisory",
    "Mistadvies": "Fog advisory",
    "Windadvies": "Wind advisory",
    "Winterweeradvies": "Winter weather advisory",
    "Luchtkwaliteitsadvies": "Air quality advisory",
    "Luchtkwaliteitswaarschuwing": "Air quality warning",
    "Melding over gevaarlijke stromingen (rip currents)": "Rip current statement",
    "Advies voor overstroming aan de kust": "Coastal flood advisory",
    "Een rip current is een sterke, smalle stroming die van de kust af loopt en zwemmers snel verder het water in kan trekken.": "A rip current is a strong, narrow current that flows away from the shore and can quickly pull swimmers further out into the water.",

    /* Laden en fouten */
    "Weer vandaag en 7-daagse verwachting | watishetweer.nl": "Weather today and 7-day forecast | watishetweer.nl",
    "Het weer vandaag, morgen en per uur | watishetweer.nl": "The weather today, tomorrow and by the hour | watishetweer.nl",
    /* Metadata in de head (description, og:title, og:description, twitter:*). Alleen weergave in de browser:
       de HTML die de server levert blijft Nederlands (geen aparte Engelse URL). */
    "Het actuele weer voor elke plek, in Nederland en wereldwijd: hoeveel graden het nu is, regen in de komende uren, het weer per uur, morgen en de 7-daagse verwachting.":
      "The current weather for any place, in the Netherlands and worldwide: how warm it is now, rain over the coming hours, the hourly weather, tomorrow and the 7-day forecast.",
    "Bekijk het actuele weer en de 7-daagse verwachting voor grote plaatsen in Nederland.": "See the current weather and the 7-day forecast for major towns and cities in the Netherlands.",
    "Kies een plaats voor neerslag, lokale tijden, luchtkwaliteit en nachtzicht.": "Choose a place for precipitation, local times, air quality and stargazing.",
    "Lees hoe watishetweer.nl actuele weersinformatie en modelverwachtingen samenbrengt, welke bronnen worden gebruikt en hoe je de informatie moet lezen.":
      "Read how watishetweer.nl brings together current weather information and model forecasts, which sources are used and how to read the information.",
    "Lees hoe watishetweer.nl actuele weersinformatie en modelverwachtingen samenbrengt en welke bronnen worden gebruikt.":
      "Read how watishetweer.nl brings together current weather information and model forecasts, and which sources are used.",
    "Lees hoe watishetweer.nl omgaat met locatiegegevens, lokale opslag, bezoekstatistieken en externe databronnen.":
      "Read how watishetweer.nl handles location data, local storage, visitor statistics and external data sources.",
    "Vragen of feedback over watishetweer.nl? Vind hier het contactadres en kopieer het eenvoudig.":
      "Questions or feedback about watishetweer.nl? Find the contact email address here and copy it easily.",
    "Sterren kijken in Nederland: nationale parken": "Stargazing in the Netherlands: national parks",
    "Vergelijk de geschatte lichtvervuiling en de omstandigheden voor vannacht in geselecteerde Nederlandse nationale parken.":
      "Compare estimated light pollution and tonight's conditions in selected Dutch national parks.",
    "Indicatie per nacht met de beste periode, bewolking per uur, de maan en de lichtvervuiling.":
      "A night-by-night indication with the best period, hourly cloud cover, the moon and light pollution.",
    "De maan vandaag: fase, opkomst en ondergang": "The moon today: phase, moonrise and moonset",
    "Welke maanfase is het vandaag, hoeveel procent is de maan verlicht en wanneer komt hij op en gaat hij onder?":
      "What is today's moon phase, how much of the moon is lit and when does it rise and set?",
    "Met de datums van de volgende nieuwe en volle maan.": "With the dates of the next new and full moon.",
    "Per dag regen, zon en temperatuur in zeven grote plaatsen, met de vakantiedata.":
      "Rain, sunshine and temperature per day in seven major towns and cities, with the holiday dates.",
    "Per dag regen, sneeuw, zon en temperatuur in zeven grote plaatsen, met de vakantiedata.":
      "Rain, snow, sunshine and temperature per day in seven major towns and cities, with the holiday dates.",
    "Per dag regen, zon en temperatuur in zeven grote plaatsen, met de vakantiedata voor regio noord, midden en zuid.":
      "Rain, sunshine and temperature per day in seven major towns and cities, with the holiday dates for the northern, central and southern regions.",
    "Per dag regen, sneeuw, zon en temperatuur in zeven grote plaatsen, met de vakantiedata voor regio noord, midden en zuid.":
      "Rain, snow, sunshine and temperature per day in seven major towns and cities, with the holiday dates for the northern, central and southern regions.",
    "Bekijk het actuele weer, neerslag voor de komende uren, de 7-daagse verwachting, luchtkwaliteit en nachtzicht voor plaatsen wereldwijd.": "See the current weather, precipitation for the coming hours, the 7-day forecast, air quality and stargazing conditions for places worldwide.",
    "Op een later moment": "At a later time",
    "op een later moment": "at a later time",

    /* Statistieken en privacykeuzes in de app */
    "PostHog en Google Analytics uitzetten": "Turn off PostHog and Google Analytics",
    "PostHog en Google Analytics weer toestaan": "Allow PostHog and Google Analytics again",
    "Google Analytics toestaan": "Allow Google Analytics",
    /* Toestemmingsbanner voor Google Analytics (hercontrole 4 oktober, R02). */
    "Bezoekstatistieken": "Visitor statistics",
    "Bezoekstatistieken — Mag Google Analytics meten hoe de site wordt gebruikt? De Google-tag laadt pas na toestemming. Privacy.":
      "Visitor statistics — May Google Analytics measure how this site is used? The Google tag loads only after you give consent. Privacy.",
    "— Mag Google Analytics meten hoe de site wordt gebruikt? De Google-tag laadt pas na toestemming. Privacy.":
      "— May Google Analytics measure how this site is used? The Google tag loads only after you give consent. Privacy.",
    "Weigeren": "Decline",
    "Toestaan": "Allow",
    "Google Analytics uitschakelen": "Turn off Google Analytics",
    "Google Analytics instellen": "Google Analytics settings",
    "Google Analytics is toegestaan.": "Google Analytics is allowed.",
    "Google Analytics is uitgeschakeld.": "Google Analytics is turned off.",
    "Google Analytics staat op dit apparaat uit, omdat je PostHog en Google Analytics hebt uitgezet.": "Google Analytics is off on this device because you have turned off PostHog and Google Analytics.",
    "PostHog en Google Analytics staan uit. Cloudflare blijft bezoeken en laadprestaties meten, zonder cookies.": "PostHog and Google Analytics are off. Cloudflare continues to measure visits and loading performance without cookies.",
    "PostHog en Google Analytics staan uit op deze pagina. De afmelding kon niet worden bewaard.": "PostHog and Google Analytics are off on this page. Your opt-out could not be saved.",
    "Op dit apparaat staan de statistieken aan.": "Analytics are enabled on this device.",
    "Er is nog geen keuze opgeslagen.": "No choice has been saved yet.",
    "Lokale gegevens gewist.": "Local data cleared.",
    "Wis lokale gegevens": "Clear local data",
    "Zelf wissen": "Clear it yourself",

    /* Seizoenspagina witte kerst (vaste teksten) */
    "Witte kerst": "White Christmas",
    "Verder ontdekken": "Keep exploring",
    "Informatie": "Information",
    "Sterren kijken in de Nationale Parken ›": "Stargazing in the Dutch national parks ›",
    "De maan vandaag ›": "The moon today ›",
    "De maan vandaag": "The moon today",
    "Sterren kijken": "Stargazing",
    "Krijgen we een witte kerst? Zolang de kerstdagen buiten de 7-daagse verwachting vallen, is dat niet betrouwbaar te zeggen. Zodra elke kerstdag binnen die termijn valt, tonen we het verwachte sneeuwdek van Groningen tot Maastricht.":
      "Will we have a white Christmas? While Christmas is beyond the 7-day forecast, it is not possible to make a reliable prediction. Once each Christmas day falls within that range, we show the forecast snow cover from Groningen to Maastricht.",
    "Nog te vroeg": "Too early to tell",
    "Wanneer is het een witte kerst?": "When is it a white Christmas?",
    "Er is officieel sprake van een witte kerst wanneer er in De Bilt op beide kerstdagen een gesloten sneeuwdek wordt gemeten. Sinds 1901 gebeurde dat acht keer; de laatste keer was in 2010.":
      "Officially, it is a white Christmas when a continuous snow cover is measured in De Bilt on both Christmas Day and Boxing Day. Since 1901 this has happened eight times; the last time was in 2010.",
    /* Witte kerst: KNMI-definitie en historische metingen (2026). */
    "Waarom is sneeuw met kerst niet altijd een officiële witte kerst?": "Why does snow at Christmas not always count as an official white Christmas?",
    "Een paar sneeuwvlokken tijdens kerst zijn niet genoeg. Voor een officiële witte kerst moet in De Bilt op zowel 25 als 26 december om 09:00 uur een gesloten sneeuwdek liggen. Elders in Nederland kan het wit zijn terwijl aan die landelijke definitie niet wordt voldaan.": "A few snowflakes at Christmas are not enough. For an official white Christmas in the Netherlands, there must be continuous snow cover in De Bilt at 09:00 on both 25 and 26 December. Other parts of the country can be snowy without meeting this national definition.",
    "Wanneer hadden we voor het laatst een witte kerst?": "When was the last official white Christmas?",
    "Volgens het KNMI waren er sinds 1901 acht officiële witte kersten: in 1906, 1938, 1940, 1950, 1964, 1981, 2009 en 2010. De laatste twee volgden dus direct op elkaar. In De Bilt lag er in 2009 op eerste kerstdag 9 centimeter sneeuw en op tweede kerstdag 4 centimeter; in 2010 op beide dagen 5 centimeter.": "According to KNMI, there have been eight official white Christmases since 1901: in 1906, 1938, 1940, 1950, 1964, 1981, 2009 and 2010. The most recent two happened in consecutive years. In De Bilt, snow depth was 9 centimetres on Christmas Day and 4 centimetres on Boxing Day in 2009, and 5 centimetres on both days in 2010.",
    "Bron: KNMI": "Source: KNMI",
    "Het weer voor jouw plaats": "The weather for your location",
    "jouw plaats": "your location",
    "Bekijk het actuele weer en de 7-daagse verwachting voor jouw plaats, of kies een plaats bij Weer per plaats.":
      "See the current weather and 7-day forecast for your location, or choose a place under Weather by place.",
    "Sneeuw": "Snow",
    "Min / max": "Min / max",
    "Verwachting laden…": "Loading forecast…",
    "Geen sneeuw, droog": "No snow, dry",
    "Geen gegevens": "No data",
    "Sneeuwdek onbekend": "Snow cover unknown",
    "officiële meetplaats": "official measuring site",
    "Sneeuwdek is de verwachte sneeuwhoogte in de ochtend. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.":
      "Snow cover is the expected snow depth in the morning. A forecast a week ahead can still change considerably; this page always shows the latest. Source: Open-Meteo.",
    "De verwachting is op dit moment niet beschikbaar. Probeer het later opnieuw, of bekijk het weer voor je eigen plaats.":
      "The forecast is not available at the moment. Please try again later, or check the weather for your own location.",

    /* Seizoenspagina oud en nieuw (vaste teksten) */
    "Oud en nieuw": "New Year's Eve",
    "Hoe wordt het weer met oud en nieuw? Zodra de nacht binnen de 7-daagse verwachting valt, staat hier per plaats de verwachting van 22:00 tot 02:00: neerslag, wind, temperatuur en mist, voor zeven grote plaatsen verspreid over Nederland.":
      "What will the weather be like on New Year's Eve? Once the night falls within the 7-day forecast, this page shows the forecast from 22:00 to 02:00 for each place: precipitation, wind, temperature and fog, for seven major towns and cities across the Netherlands.",
    "Waar let je op rond middernacht?": "What matters around midnight?",
    "Rond de jaarwisseling zijn vooral neerslag, wind en zicht van belang. Bij harde windstoten waait vuurwerk sneller af. Bij weinig wind en mist blijft vuurwerkrook langer hangen, waardoor je minder ver kunt zien.":
      "Around the turn of the year, precipitation, wind and visibility matter most. In strong gusts, fireworks drift off course more easily. With little wind and fog, firework smoke lingers for longer, so you cannot see as far.",
    "Rond middernacht blijft het volgens de huidige verwachting overal droog.": "According to the current forecast, it will stay dry everywhere around midnight.",
    "De nacht van oud en nieuw is nu bezig.": "New Year's Eve night is under way.",
    "Temp.": "Temp.",
    "Neerslag is opgeteld over 22:00 tot 02:00, met de hoogste kans in één uur. Wind is het gemiddelde met de hoogste windstoot; temperatuur en windrichting gelden voor middernacht. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.":
      "Precipitation is the total from 22:00 to 02:00, with the highest chance in any one hour. Wind is the average with the strongest gust; temperature and wind direction apply at midnight. A forecast a week ahead can still change considerably; this page always shows the latest. Source: Open-Meteo.",

    /* Seizoenspagina herfstvakantie (vaste teksten) */
    "Herfstvakantie": "Autumn school holiday",
    "Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen.":
      "For each day, the forecast for rain, sunshine and temperature in seven major towns and cities.",
    "Wanneer is de herfstvakantie?": "When is the autumn school holiday?",
    "De herfstvakantie valt niet overal tegelijk: Nederland is voor de schoolvakanties ingedeeld in regio noord, midden en zuid. Dit zijn de adviesdata van het ministerie van OCW; scholen mogen daarvan afwijken. Kijk bij twijfel in de schoolgids.":
      "The autumn school holiday does not fall at the same time everywhere: for school holidays, the Netherlands is divided into a northern, central and southern region. These are the dates recommended by the Dutch Ministry of Education; schools may deviate from them. If in doubt, check your school's guide.",
    "Bron: Rijksoverheid": "Source: Dutch government (Rijksoverheid)",
    "Regio": "Region",
    "Vakantie": "Holiday",
    "Het is overal herfstvakantie.": "It is the autumn school holiday everywhere.",

    /* Seizoenspagina kerstvakantie (vaste teksten) */
    "Kerstvakantie": "Christmas school holiday",
    "Per dag de verwachting voor regen, sneeuw, zon en temperatuur in zeven grote plaatsen.":
      "For each day, the forecast for rain, snow, sunshine and temperature in seven major towns and cities.",
    "Wanneer is de kerstvakantie?": "When is the Christmas school holiday?",
    "De kerstvakantie valt in regio noord, midden en zuid tegelijk. Dit zijn de vastgestelde data van de Rijksoverheid. Scholen in het basisonderwijs en voortgezet onderwijs mogen hier alleen in bijzondere situaties met toestemming van het ministerie van OCW van afwijken. Mbo-instellingen, hogescholen en universiteiten bepalen hun vakantiedata zelf. Kijk bij twijfel in de schoolgids.":
      "The Christmas school holiday falls at the same time in the northern, central and southern regions. These are the fixed dates set by the Dutch government. Schools in primary and secondary education may only deviate from them in special circumstances, with permission from the Dutch Ministry of Education (OCW). Vocational colleges (mbo), universities of applied sciences and universities set their own holiday dates. If in doubt, check your school's guide.",
    "Het is kerstvakantie.": "It is the Christmas school holiday.",

    /* Seizoenspagina's voorjaars-, mei- en zomervakantie (vaste teksten) */
    "Voorjaarsvakantie": "Spring school holiday",
    "Meivakantie": "May school holiday",
    "Zomervakantie": "Summer school holiday",
    "Per dag de verwachting voor regen, sneeuw, zon en temperatuur in zeven grote plaatsen.":
      "For each day, the forecast for rain, snow, sunshine and temperature in seven major towns and cities.",
    "Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen.":
      "For each day, the forecast for rain, sunshine and temperature in seven major towns and cities.",
    "Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen.":
      "For each day, the forecast for rain, sunshine and temperature in seven major towns and cities.",
    "Wanneer is de voorjaarsvakantie?": "When is the spring school holiday?",
    "Wanneer is de meivakantie?": "When is the May school holiday?",
    "Wanneer is de zomervakantie?": "When is the summer school holiday?",
    "De voorjaarsvakantie valt niet overal tegelijk: Nederland is voor de schoolvakanties ingedeeld in regio noord, midden en zuid. Dit zijn de adviesdata van het ministerie van OCW; scholen mogen daarvan afwijken. Kijk bij twijfel in de schoolgids.":
      "The spring school holiday does not fall at the same time everywhere: for school holidays, the Netherlands is divided into a northern, central and southern region. These are the dates recommended by the Dutch Ministry of Education; schools may deviate from them. If in doubt, check your school's guide.",
    "De meivakantie valt in regio noord, midden en zuid tegelijk. Dit zijn de vastgestelde data van de Rijksoverheid voor de eerste, verplichte week. Scholen in het basisonderwijs en voortgezet onderwijs mogen hier alleen in bijzondere situaties met toestemming van het ministerie van OCW van afwijken. Scholen kunnen de meivakantie zelf uitbreiden, bijvoorbeeld tot twee weken; zo'n tweede week is aanvullend en niet landelijk vastgesteld. Mbo-instellingen, hogescholen en universiteiten bepalen hun vakantiedata zelf. Kijk bij twijfel in de schoolgids.":
      "The May school holiday falls at the same time in the northern, central and southern regions. These are the fixed dates set by the Dutch government for the first, mandatory week. Schools in primary and secondary education may only deviate from them in special circumstances, with permission from the Dutch Ministry of Education (OCW). Schools can extend the May holiday themselves, for example to two weeks; such a second week is optional and not set nationally. Vocational colleges (mbo), universities of applied sciences and universities set their own holiday dates. If in doubt, check your school's guide.",
    "De zomervakantie begint niet overal tegelijk: regio noord, midden en zuid beginnen ieder jaar in een andere volgorde. Dit zijn de data van de Rijksoverheid. Kijk bij twijfel in de schoolgids.":
      "The summer school holiday does not start at the same time everywhere: the northern, central and southern regions take turns starting first each year. These are the dates published by the Dutch government. If in doubt, check your school's guide.",
    "Het is overal voorjaarsvakantie.": "It is the spring school holiday everywhere.",
    /* SEO-03: jaarspecifieke toelichting bij de vakantiedata en de reikwijdte van de zomerverwachting. */
    "In 2027 vallen de adviesdata voor regio zuid niet samen met carnaval. Scholen mogen van de adviesdata afwijken. Kijk voor de vakantiedata van je eigen school in de schoolgids of op de website van de school.":
      "In 2027, the recommended dates for the southern region do not coincide with carnival. Schools may deviate from the recommended dates. Check your school's guide or website for your own school's holiday dates.",
    "Scholen kunnen de meivakantie 2027 met een week uitbreiden. Het ministerie van OCW geeft daarvoor de adviesdata 1 t/m 9 mei 2027. Die extra week is niet verplicht: iedere school bepaalt zelf of de vakantie langer duurt. Kijk in de schoolgids of op de website van de school. Aftelling en weersverwachting op deze pagina gaan uit van de landelijke meivakantie van 24 april t/m 2 mei.":
      "Schools can extend the 2027 May school holiday by one week. The Dutch Ministry of Education (OCW) recommends 1 to 9 May 2027 for this. The extra week is optional: each school decides for itself whether to extend the holiday. Check your school's guide or website. The countdown and forecast on this page follow the national May school holiday from 24 April to 2 May.",
    "Per dag de verwachting voor regen, zon en temperatuur in zeven grote plaatsen, voor de vakantiedagen binnen de 7-daagse verwachting. De zomervakantie duurt zes weken, maar de weersverwachting op deze pagina reikt zeven dagen vooruit. Latere vakantiedagen verschijnen hier vanzelf zodra ze binnen die verwachting vallen.":
      "For each day, the forecast for rain, sunshine and temperature in seven major towns and cities, for the holiday days within the 7-day forecast. The summer school holiday lasts six weeks, but the forecast on this page only looks seven days ahead. Later holiday days will appear here automatically once they fall within that forecast.",
    "Regen, zon en temperatuur in zeven grote plaatsen voor de vakantiedagen binnen de 7-daagse verwachting, met de vakantiedata voor regio noord, midden en zuid.":
      "Rain, sunshine and temperature in seven major towns and cities for the holiday days within the 7-day forecast, with the holiday dates for the northern, central and southern regions.",
    "De verwachting kan daarna nog veranderen.": "The forecast may still change after that.",
    "Het is meivakantie.": "It is the May school holiday.",
    "Het is overal zomervakantie.": "It is the summer school holiday everywhere.",
    "Zie ook": "See also",
    "Naar dag": "Go to day",
    "Vakantieregio": "School holiday region",
    "Automatisch": "Automatic",
    "Noord": "North",
    "Midden": "Central",
    "Zuid": "South",
    "Alle regio's": "All regions",
    "Landelijk overzicht van alle schoolvakantieregio's.": "National overview of all school holiday regions.",
    "Schoolvakantieregio bij je plaats: gemeentegrenzen uit BRK Bestuurlijke Gebieden (Kadaster, CC BY 4.0) en de Wijk- en buurtkaart (CBS en Kadaster), bewerkt door watishetweer.nl.":
      "School holiday region for your location: municipal boundaries from BRK Bestuurlijke Gebieden (Kadaster, CC BY 4.0) and the Wijk- en buurtkaart (CBS and Kadaster), adapted by watishetweer.nl.",
    "alle regio's": "all regions",
    "Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm neerslag of meer. Sneeuw is de verwachte hoeveelheid verse sneeuw op die dag. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.":
      "Mostly dry: 1 mm of precipitation or more falls in fewer than half of the places. Snow is the expected amount of fresh snow on that day. Sunshine is the expected number of hours of sunshine. A forecast a week ahead can still change considerably; this page always shows the latest. Source: Open-Meteo.",
    "weinig zon": "little sunshine",
    "Droog · weinig zon": "Dry · little sunshine",
    "Overwegend droog: in minder dan de helft van de plaatsen valt 1 mm regen of meer. Zon is het verwachte aantal uren zonneschijn. Een verwachting een week vooruit kan nog flink veranderen; deze pagina toont steeds de nieuwste. Bron: Open-Meteo.":
      "Mostly dry: 1 mm of rain or more falls in fewer than half of the places. Sunshine is the expected number of hours of sunshine. A forecast a week ahead can still change considerably; this page always shows the latest. Source: Open-Meteo.",

    /* Over-pagina */
    "Over watishetweer.nl": "About watishetweer.nl",
    "Wat je hier vindt": "What you will find here",
    "Waar de gegevens vandaan komen": "Where the data comes from",
    "Hoe je verwachtingen moet lezen": "How to read forecasts",
    "Waarschuwingen en veiligheid": "Warnings and safety",
    "Lichtvervuiling bij Nachtzicht": "Light pollution in Stargazing",
    "Voor plaatsen in Nederland toont Nachtzicht een grove schatting van de lichtvervuiling: laag, matig of hoog. De schatting komt uit de RIVM-kaart \"Berekende hemelhelderheid in de nacht, zonder bewolking\" uit 2015, plus een vaste natuurlijke achtergrond van 0,25 mcd/m². Laag betekent tot 0,5 mcd/m² en hoog meer dan 2 mcd/m². Die grenzen zijn een keuze van watishetweer.nl, geen officiële indeling. De schatting geldt voor een heldere nacht zonder maan.":
      "For places in the Netherlands, Stargazing shows a rough estimate of light pollution: low, moderate or high. The estimate comes from the 2015 RIVM map of calculated night-sky brightness without cloud, plus a fixed natural background of 0.25 mcd/m². Low means up to 0.5 mcd/m² and high means more than 2 mcd/m². These thresholds are a choice made by watishetweer.nl, not an official classification. The estimate applies to a clear night without moonlight.",
    "Ligt de kaartwaarde dicht bij een grens, dan tonen we twee klassen, zoals \"laag tot matig\". Die marge volgt uit de verschillen tussen de kaart en 246 metingen in Drenthe uit 2015 en 2016. Op 24 Nederlandse meetlocaties van de Rijksuniversiteit Groningen, met metingen uit januari 2020, gaf de kaart op 20 locaties dezelfde klasse als de meting. Die locaties liggen vooral in Noord-Nederland. De kaart is niet actueel en niet landelijk gevalideerd: de werkelijke hemelhelderheid kan sinds 2015 zijn veranderd.":
      "If the map value is close to a threshold, we show two classes, such as \"low to moderate\". That margin is based on the differences between the map and 246 measurements in Drenthe from 2015 and 2016. At 24 Dutch measurement sites of the University of Groningen, measured in January 2020, the map gave the same class as the measurement at 20 sites. Those sites are mostly in the north of the Netherlands. The map is not current and has not been validated nationwide: the actual sky brightness may have changed since 2015.",
    /* Verdiepingspagina's /maan/, /nachtzicht/ en de parkpagina's (audit 15 oktober). */
    "De maan vandaag": "The moon today",
    "De maan vandaag: fase, opkomst en ondergang | watishetweer.nl": "The moon today: phase, moonrise and moonset | watishetweer.nl",
    "Hoe staat de maan vandaag? Hierboven zie je de actuele maanfase, hoeveel procent van de maan verlicht is en de berekende op- en ondergang. Maanlicht kan zwakke sterren en de Melkweg moeilijker zichtbaar maken; voor sterrenkijken zijn ook bewolking en lichtvervuiling belangrijk.":
      "What is the Moon like today? Above are the current moon phase, percentage illuminated, and calculated moonrise and moonset times. Moonlight can make faint stars and the Milky Way harder to see; cloud cover and light pollution also matter for stargazing.",
    "De maan komt vandaag niet op en gaat niet onder.": "The moon does not rise or set today.",
    "De op- en ondergangstijden worden geladen.": "Loading moonrise and moonset times.",
    "De maanopkomst en maanondergang worden bij het openen berekend.": "Moonrise and moonset times are calculated when the page opens.",
    "Het weer": "Weather",
    "Terug naar het weer": "Back to the weather",
    "Navigatie": "Navigation",
    "De komende fasen": "The coming phases",
    "Over de berekening en de afbeelding": "About the calculation and the image",
    "Nederlandse tijd": "Dutch time",
    "; de tijden kunnen per plaats en datum verschillen": "; times may differ by location and date",
    "Kies je in de app een plaats, dan gelden ze voor die plaats.": "If you choose a place in the app, they apply to that place.",
    "De momenten van de fasen zijn berekend volgens Meeus (Astronomical Algorithms).": "The times of the phases are calculated according to Meeus (Astronomical Algorithms).",
    "Het percentage en de fasen gelden overal op aarde.": "The percentage and the phases are the same everywhere on Earth.",
    "Op het zuidelijk halfrond staat hij ondersteboven en rond de evenaar ligt een sikkel op zijn kant.": "In the southern hemisphere it appears upside down, and near the equator a crescent lies on its side.",
    "Maanfoto: NASA's Scientific Visualization Studio.": "Moon photo: NASA's Scientific Visualization Studio.",
    "Sterren kijken": "Stargazing",
    "Sterren kijken in Nederland": "Stargazing in the Netherlands",
    "Sterren kijken in Nederland: nationale parken | watishetweer.nl": "Stargazing in the Netherlands: national parks | watishetweer.nl",
    "Waar het donker is en hoe de komende nachten worden, staat op Sterren kijken in Nederland.": "Where it is dark and what the coming nights will be like is on Stargazing in the Netherlands.",
    "De parken zijn gegroepeerd op geschatte lichtvervuiling, van laag naar hoog.": "Parks are grouped by estimated light pollution, from low to high.",
    "Binnen iedere categorie staan ze op alfabetische volgorde.": "Within each category, parks are listed in alphabetical order.",
    "Kies een parknaam voor de komende nachten en de bewolking per uur, of klap het park uit voor uitleg en parktoegang.": "Choose a park name for the coming nights and the hourly cloud cover, or expand the park for details and park access.",
    "De beste parken in de samenvatting zijn gekozen op kijkomstandigheden, niet op lichtvervuiling of parktoegang.": "The best parks in the summary are selected by viewing conditions, not by light pollution or park access.",
    "Controleer de parktoegang vóór vertrek.": "Check park access before setting off.",
    "De verwachting voor vannacht wordt geladen.": "Loading tonight's forecast.",
    "De verwachting voor vannacht kon niet worden geladen.": "Tonight's forecast could not be loaded.",
    "De verwachting wordt geladen.": "Loading the forecast.",
    "De verwachting kon niet worden geladen.": "The forecast could not be loaded.",
    "Probeer het later opnieuw.": "Please try again later.",
    "Niet beschikbaar": "Not available",
    "Beste periode niet beschikbaar": "Best period not available",
    /* Nachtzicht-overzicht: uitleg, uitklapdeel en parktoegang (P26). De Nederlandse teksten staan in
       scripts/generate-nachtzicht.js en scripts/parktoegang.config.js; één zin per regel. */
    "Zichtscore, kijkvenster en parktoegang: wat is het verschil?": "Stargazing score, viewing window and park access: what is the difference?",
    "Een cijfer van 0 tot 10 voor de rest van de nacht als geheel.": "A score from 0 to 10 for the rest of the night as a whole.",
    "De bewolking telt het zwaarst; ook zicht, mist, neerslag, vocht, wind en maanlicht tellen mee.": "Cloud cover counts most; visibility, fog, precipitation, humidity, wind and moonlight also count.",
    "Lichtvervuiling en parktoegang tellen niet mee in de zichtscore.": "Light pollution and park access are not included in the stargazing score.",
    "De beste periode: minstens twee uur achter elkaar met weinig bewolking, goed zicht, droog weer en weinig maanlicht.": "The best period: at least two consecutive hours with little cloud cover, good visibility, dry weather and little moonlight.",
    "De bezoekregels van de beheerder, los van het weer.": "The land manager's visiting rules, separate from the weather.",
    "Een hoge score of een kijkvenster is geen toestemming om een gebied of parkeerplaats te betreden.": "A high score or a viewing window is not permission to enter an area or car park.",
    "In de tabel betekent \"Overdag\": van zonsopgang tot zonsondergang.": "In the table, \"Daytime\" means from sunrise to sunset.",
    "Een park kan dus een hoge score hebben zonder kijkvenster.": "So a park can have a high score without a viewing window.",
    "Dat gebeurt als de nacht gemiddeld goed is, maar bijvoorbeeld wolken of maanlicht de goede uren steeds onderbreken.": "This happens when the night is good on average, but cloud or moonlight, for example, keeps interrupting the good hours.",
    "Parktoegang": "Park access",
    "Zichtscore vannacht": "Stargazing score tonight",
    "Kijkvenster vannacht": "Viewing window tonight",
    "Voor de rest van de nacht als geheel.": "For the rest of the night as a whole.",
    "Minstens twee uur achter elkaar goed.": "At least two good hours in a row.",
    "Waarom wel een hoge score, maar geen kijkvenster?": "Why a high score but no viewing window?",
    "De score kijkt naar de rest van de nacht als geheel.": "The score looks at the rest of the night as a whole.",
    "Een kijkvenster vraagt minstens twee uur achter elkaar goede omstandigheden, en die zijn er vannacht niet.": "A viewing window needs at least two consecutive hours of good conditions, and tonight there are none.",
    "Openingstijden park": "Park opening hours",
    "Adres en route": "Address and route",
    "Plan je route in Google Maps": "Plan your route in Google Maps",
    "Het adres is een officieel startpunt, niet per se een kijkplek.": "The address is an official starting point, not necessarily a stargazing spot.",
    "Van zonsopgang tot zonsondergang.": "From sunrise to sunset.",
    "In het algemeen van zonsopgang tot zonsondergang.": "Generally from sunrise to sunset.",
    "De meeste delen: van zonsopgang tot zonsondergang.": "Most parts: from sunrise to sunset.",
    "De meeste binnendijkse gebieden: van zonsopgang tot zonsondergang.": "Most areas inside the dikes: from sunrise to sunset.",
    "Natuurgebieden van It Fryske Gea: van zonsopgang tot zonsondergang.": "It Fryske Gea's nature reserves: from sunrise to sunset.",
    "Wegen en paden: ook 's nachts, behalve op Marnewaard.": "Roads and paths: also at night, except at Marnewaard.",
    "Geen vaste openingstijden voor het hele park gevonden.": "We found no fixed opening hours for the whole park.",
    "Januari t/m maart 9.00 tot 18.00 uur, april 8.00 tot 20.00 uur, mei en augustus 8.00 tot 21.00 uur, juni en juli 8.00 tot 22.00 uur, september 9.00 tot 20.00 uur, oktober 9.00 tot 19.00 uur, november en december 9.00 tot 18.00 uur.": "January to March 09:00 to 18:00, April 08:00 to 20:00, May and August 08:00 to 21:00, June and July 08:00 to 22:00, September 09:00 to 20:00, October 09:00 to 19:00, November and December 09:00 to 18:00.",
    "Parkeren": "Parking",
    "Let op": "Please note",
    "Borden ter plaatse en tijdelijke afsluitingen gaan altijd voor.": "Local signs and temporary closures always take precedence.",
    "Gecontroleerd op 23 december 2026.": "Checked on 23 December 2026.",
    "Komende nachten en bewolking per uur": "Coming nights and hourly cloud cover",
    "Overdag": "Daytime",
    "Meestal overdag": "Mostly daytime",
    "Verschilt per gebied": "Varies by area",
    "Deels ook 's nachts": "Partly at night too",
    "Openingstijden": "Opening hours",
    "We vonden geen regels voor parkeren na zonsondergang.": "We found no rules for parking after sunset.",
    "Ga er niet van uit dat het mag.": "Do not assume it is allowed.",
    "In de natuurgebieden van It Fryske Gea ben je welkom tussen zonsopgang en zonsondergang.": "It Fryske Gea's nature reserves are open from sunrise to sunset.",
    "Sommige delen zijn tijdens het broedseizoen gesloten.": "Some areas are closed during the breeding season.",
    "Controleer de regels voor de plek die je wilt bezoeken.": "Check the rules for the place you plan to visit.",
    "Deze regel geldt voor de natuurgebieden van It Fryske Gea, niet vanzelf voor vaarwegen of het hele park.": "This rule applies to It Fryske Gea's nature reserves, not automatically to waterways or the whole park.",
    "Het grootste deel van het park is niet toegankelijk.": "Most of the park is not accessible.",
    "De Hoge Veluwe heeft vaste openingstijden die per maand verschillen.": "De Hoge Veluwe has fixed opening hours that vary by month.",
    "Je kunt tot één uur voor sluiting naar binnen.": "You can enter until one hour before closing.",
    "Het kan al donker zijn terwijl het park nog open is; controleer de actuele openingstijden.": "It may already be dark while the park is still open; check the current opening hours.",
    "We vonden geen regels voor parkeren buiten de ingangen na sluitingstijd.": "We found no rules for parking outside the entrances after closing time.",
    "Na sluitingstijd kun je er niet terecht, ook niet bij een hoge zichtscore.": "After closing time you cannot visit, even when the stargazing score is high.",
    "In De Maasduinen mag je wandelen van zonsopgang tot zonsondergang.": "In De Maasduinen, walking is permitted from sunrise to sunset.",
    "Blijf op de paden en controleer lokale aanwijzingen.": "Stay on the paths and check local notices.",
    "Deze regel gaat over wandelen; voor ander gebruik kunnen eigen regels gelden.": "This rule is about walking; other activities may have their own rules.",
    "De meeste delen van het Drents-Friese Wold zijn op wegen en paden toegankelijk van zonsopgang tot zonsondergang.": "Most parts of Drents-Friese Wold are accessible on roads and paths from sunrise to sunset.",
    "Op het Aekingerzand gelden tijdens het broedseizoen beperkingen.": "Restrictions apply at Aekingerzand during the breeding season.",
    "De parkorganisatie spreekt van de meeste delen; voor de overige delen kunnen andere regels gelden.": "The park organisation refers to most parts; different rules may apply to the rest.",
    "De toegangsregels verschillen per gebied en zone.": "Access rules vary by area and zone.",
    "Sommige delen zijn tijdens het broedseizoen afgesloten.": "Some areas are closed during the breeding season.",
    "Controleer vóór een bezoek in het donker de regels bij de ingang van het gebied.": "Before visiting after dark, check the rules at the entrance to the area.",
    "Een nachtregel voor het hele park vonden we niet.": "We found no night-time rule for the whole park.",
    "Staatsbosbeheer houdt voor de meeste eigen gebieden zonsopgang tot zonsondergang aan.": "Staatsbosbeheer opens most of its own areas from sunrise to sunset.",
    "Het Dwingelderveld is in principe toegankelijk van zonsopgang tot zonsondergang, op de aangegeven wegen en paden.": "Dwingelderveld is generally accessible from sunrise to sunset, on designated roads and paths.",
    "Controleer lokale aanwijzingen.": "Check local notices.",
    "De parkorganisatie zegt \"in principe\"; er kunnen dus uitzonderingen zijn.": "The park organisation says \"in principle\", so there may be exceptions.",
    "In het Lauwersmeergebied mag je ook 's nachts wandelen op wegen en paden.": "In the Lauwersmeer area, walking on roads and paths is also permitted at night.",
    "Voor militair oefenterrein Marnewaard geldt deze nachtregeling niet; daar kunnen afzonderlijke toegangsregels en afsluitingen gelden.": "This night-access arrangement does not apply to the Marnewaard military training area, where separate rules and closures may apply.",
    "De nachtregeling gaat over wandelen.": "The night-access arrangement is about walking.",
    "Marnewaard kan vanwege militaire oefeningen helemaal dicht zijn.": "Marnewaard may be closed entirely because of military exercises.",
    "Kijk vooraf naar de aangekondigde sluitingen.": "Check the announced closures beforehand.",
    "De meeste binnendijkse natuurgebieden rond de Oosterschelde zijn toegankelijk van zonsopgang tot zonsondergang.": "Most nature reserves inside the dikes around the Oosterschelde are accessible from sunrise to sunset.",
    "Voor andere delen gelden eigen regels; sommige strandjes en dijken zijn tijdens het broedseizoen afgesloten.": "Other areas have their own rules; some beaches and dikes are closed during the breeding season.",
    "Controleer per dijk, strand of oever of je er in het donker mag komen.": "For each dike, beach or shore, check whether you may go there after dark.",
    "Natuurmonumenten beschrijft op Schiermonnikoog een nachtwandeling voor de schemering en het donker.": "Natuurmonumenten describes a night walk on Schiermonnikoog, intended for twilight and darkness.",
    "Voor andere natuurgebieden gelden eigen toegangsregels en seizoensafsluitingen.": "Other nature areas have their own access rules and seasonal closures.",
    "Auto's van bezoekers mogen het eiland niet op, behalve met een ontheffing.": "Visitors' cars are not allowed on the island without an exemption.",
    "De nachtwandeling is niet bewegwijzerd en geeft geen nachtelijke toegang tot het hele park.": "The night walk is not signposted and does not give night-time access to the whole park.",
    "De Biesbosch is volgens de parkregels toegankelijk van zonsopkomst tot zonsondergang.": "According to the park rules, De Biesbosch is accessible from sunrise to sunset.",
    "Varen in de kreken mag alleen overdag.": "Boating in the creeks is permitted only during the day.",
    "Voor hoofdvaarwegen en overnachten gelden afzonderlijke regels.": "Separate rules apply to main waterways and overnight stays.",
    "Wie bij zonsondergang nog in het gebied is, mag via de hoofdvaarwegen terugvaren.": "If you are still in the area at sunset, you may return by boat along the main waterways.",
    "Dat is geen toestemming om overal 's nachts te varen; bekijk vooraf de kaart met de nachtrustregeling.": "That is not permission to sail everywhere at night; check the map of the night-time rest rules beforehand.",
    "In De Groote Peel mag je wandelen van zonsopgang tot zonsondergang.": "In De Groote Peel, walking is permitted from sunrise to sunset.",
    "Tijdens het broedseizoen en de vogeltrek zijn delen van het gebied gesloten.": "Parts of the area are closed during the breeding season and bird migration.",
    "Die sluitingen gelden van 15 maart tot 15 juli en van 15 oktober tot 30 november.": "Those closures apply from 15 March to 15 July and from 15 October to 30 November.",
    "Controleer welke delen dan dicht zijn.": "Check which parts are closed then.",
    "De toegangsregels in de Drentsche Aa verschillen per gebied.": "Access rules in the Drentsche Aa vary by area.",
    "Controleer vóór een bezoek in het donker de borden bij de ingang en de informatie van de terreinbeheerder.": "Before visiting after dark, check the signs at the entrance and the land manager's information.",
    "Staatsbosbeheer noemt het gebied het hele jaar toegankelijk.": "Staatsbosbeheer describes the area as accessible all year round.",
    "Dat zegt niets over toegang in het donker.": "That says nothing about access after dark.",
    "Nieuw Land bestaat uit verschillende gebieden met eigen toegangsregels.": "Nieuw Land consists of different areas with their own access rules.",
    "In de Oostvaardersplassen kunnen delen in de winter gesloten zijn.": "Parts of the Oostvaardersplassen may be closed in winter.",
    "Op Marker Wadden mag je het natuurgebied tussen zonsondergang en zonsopgang niet in.": "On Marker Wadden, you may not enter the nature reserve between sunset and sunrise.",
    "Het kerngebied van de Oostvaardersplassen is alleen met een excursie te bezoeken.": "The core area of the Oostvaardersplassen can only be visited on a guided excursion.",
    "De natuurgebieden in Salland zijn volgens Staatsbosbeheer toegankelijk van zonsopgang tot zonsondergang.": "According to Staatsbosbeheer, the nature areas in Salland are accessible from sunrise to sunset.",
    "Voor de wegen door het park gelden daarnaast afzonderlijke sluitingstijden voor gemotoriseerd verkeer.": "Separate closure times for motor vehicles also apply to roads through the park.",
    "De Nijverdalsebergweg en de Holterbergweg zijn dicht voor gemotoriseerd verkeer tot 9.00 uur: van 1 november tot 16 maart vanaf 17.00 uur, de rest van het jaar vanaf 21.00 uur.": "Nijverdalsebergweg and Holterbergweg are closed to motor vehicles until 09:00: from 17:00 between 1 November and 16 March, and from 21:00 during the rest of the year.",
    "Volgens de parkorganisatie ben je in Nationaal Park Utrechtse Heuvelrug welkom van zonsopgang tot zonsondergang.": "According to the park organisation, visitors are welcome in Utrechtse Heuvelrug National Park from sunrise to sunset.",
    "Blijf op de aangegeven wegen en paden en controleer lokale regels.": "Stay on designated roads and paths and check local rules.",
    "Afzonderlijke landgoederen kunnen eigen regels hebben.": "Individual estates may have their own rules.",
    "Van Gogh Nationaal Park is een groot, niet-omheind gebied.": "Van Gogh National Park is a large, unfenced area.",
    "Voor de afzonderlijke natuurgebieden gelden de regels van hun terreinbeheerder.": "Individual nature reserves have rules set by their land managers.",
    "Controleer die vóór een bezoek in het donker.": "Check those rules before visiting after dark.",
    "Dat het park niet omheind is, betekent niet dat je 's nachts overal in mag.": "The lack of a fence does not mean you may go everywhere at night.",
    "Voor natuurgebieden van Natuurmonumenten geldt in het algemeen toegang van zonsopgang tot zonsondergang.": "Natuurmonumenten's nature reserves are generally accessible from sunrise to sunset.",
    "Rond de Veluwezoom gelden daarnaast verkeers- en parkeermaatregelen; controleer de actuele informatie vóór vertrek.": "Additional traffic and parking measures apply around Veluwezoom; check the latest information before setting off.",
    "Volgens de gemeente Rheden is een deel van de wegen in het park tussen zonsondergang en zonsopkomst altijd dicht voor gemotoriseerd verkeer.": "According to the municipality of Rheden, some of the roads in the park are always closed to motor vehicles between sunset and sunrise.",
    "In een paar gebieden van Natuurmonumenten gelden afwijkende regels.": "Different rules apply in a few of Natuurmonumenten's areas.",
    "De Weerribben-Wieden bestaat uit verschillende natuurgebieden met eigen toegangsregels.": "Weerribben-Wieden consists of different nature areas with their own access rules.",
    "Controleer vóór een bezoek in het donker de informatie van de beheerder en de borden bij het gebied.": "Before visiting after dark, check the land manager's information and the signs at the area.",
    "Staatsbosbeheer noemt De Weerribben het hele jaar grotendeels toegankelijk.": "Staatsbosbeheer describes most of De Weerribben as accessible all year round.",
    "Zuid-Kennemerland is dagelijks toegankelijk van zonsopgang tot zonsondergang.": "Zuid-Kennemerland is open daily from sunrise to sunset.",
    "De slagbomen van de parkeerplaatsen zijn op die tijden ingesteld.": "The car park barriers are set to those times.",
    "Controleer vooraf of je na zonsondergang nog van de parkeerplaats af kunt.": "Check beforehand whether you can still leave the car park after sunset.",
    "Tijdens het broedseizoen zijn sommige paden dicht.": "Some paths are closed during the breeding season.",
    "bekijk het weer voor je eigen plaats": "check the weather for your own location",
    "Herfstvakantie per regio": "Autumn school holiday by region",
    "Kerstvakantie per regio": "Christmas school holiday by region",
    "Voorjaarsvakantie per regio": "Spring school holiday by region",
    "Meivakantie per regio": "May school holiday by region",
    "Zomervakantie per regio": "Summer school holiday by region",
    "Park": "Park",
    "Lichtvervuiling": "Light pollution",
    "De maan bepaalt mee hoeveel sterren je ziet.": "The moon helps determine how many stars you can see.",
    "Fase, op- en ondergang en de volgende volle maan staan op De maan vandaag.": "Phase, moonrise, moonset and the next full moon are on The moon today.",
    "Hoe donker is het?": "How dark is it?",
    "De lichtvervuiling is een grove schatting voor een heldere, maanloze nacht, uit de RIVM-kaart van de hemelhelderheid.": "The light pollution is a rough estimate for a clear, moonless night, based on the RIVM map of sky brightness.",
    "Laag: weinig kunstlicht, de Melkweg is goed te zien.": "Low: little artificial light, the Milky Way is easy to see.",
    "Matig: de Melkweg is zwak of niet te zien.": "Moderate: the Milky Way is faint or not visible.",
    "Bij twijfel tussen twee klassen staan ze allebei genoemd.": "When it is unclear which of two classes applies, both are given.",
    "Parken aan de landsgrens ontbreken in dit overzicht: de kaart kent het licht uit het buitenland niet, waardoor de schatting daar te donker zou uitvallen.":
      "Parks on the national border are not included in this overview: the map does not include light from abroad, so the estimate there would be too dark.",
    "Hoe de indicatie werkt": "How the indication works",
    "De indicatie van 0 tot 10 is precies die van het blok Nachtzicht op watishetweer.nl, voor de rest van de nacht vanaf nu.": "The indication from 0 to 10 is exactly the one in the Stargazing block on watishetweer.nl, for the rest of the night from now.",
    "Ze telt vooral de bewolking, en trekt er punten af voor slecht zicht, mist, neerslag, hoge luchtvochtigheid, kans op dauw, harde windstoten en maanlicht.":
      "It is mainly based on cloud cover, and deducts points for poor visibility, fog, precipitation, high humidity, a chance of dew, strong gusts and moonlight.",
    "Hoe hoger de maan staat en hoe voller hij is, hoe meer hij meetelt.": "The higher and fuller the moon, the more it counts.",
    "Het kijkvenster is het langste aaneengesloten stuk van minstens twee uur met weinig bewolking (minder dan 35%), goed zicht, geen neerslag of mist en weinig maanlicht.":
      "The viewing window is the longest continuous period of at least two hours with little cloud cover (less than 35%), good visibility, no precipitation or fog and little moonlight.",
    "Voor nachten verder vooruit staat er een dagdeel in plaats van kloktijden, omdat die verwachting nog onzeker is.": "For nights further ahead, a part of the night is shown instead of clock times, because that forecast is still uncertain.",
    "Lichtvervuiling zit niet in de indicatie, want die verandert niet per nacht.": "Light pollution is not part of the indication, because it does not change from night to night.",
    "Bronnen: de verwachting komt van het weermodel via Open-Meteo; de lichtvervuiling is geschat uit de RIVM-kaart \"Berekende hemelhelderheid in de nacht, zonder bewolking\" (2015); de ligging van de parken komt uit Wikidata.":
      "Sources: the forecast comes from the weather model via Open-Meteo; the light pollution is estimated from the 2015 RIVM map of calculated night-sky brightness without cloud; the locations of the parks come from Wikidata.",
    "Meer over de schatting staat op Over deze site.": "More about the estimate is on About this site.",
    "← Alle Nationale Parken": "← All National Parks",
    "Hieronder staat per nacht hoe goed het zicht op de sterrenhemel naar verwachting is, met de beste periode om te kijken.": "Below you can see, night by night, how good the view of the starry sky is expected to be, with the best time to look.",
    "Voor een heldere, maanloze nacht, rond het midden van het park; waar je precies staat maakt uit.": "For a clear, moonless night, around the centre of the park; exactly where you stand makes a difference.",
    "Zon": "Sun",
    "Bewolking per uur": "Cloud cover per hour",
    "goed om te kijken": "good for stargazing",
    "te bewolkt, slecht zicht of te veel maanlicht": "too cloudy, poor visibility or too much moonlight",
    "maan op": "moon up",
    "maan niet op": "moon down",
    "Bewolking per uur als tabel": "Cloud cover per hour as a table",
    "onbekend": "unknown",
    "Komende nachten": "Coming nights",
    "Kijkvenster": "Viewing window",
    "Het weer per uur voor deze plek": "The hourly weather for this spot",
    "de hele nacht boven de horizon": "above the horizon all night",
    "de hele nacht onder de horizon": "below the horizon all night",
    /* Nachtzicht: lichtvervuiling (alleen Nederland) */
    "laag tot matig": "low to moderate", "matig tot hoog": "moderate to high",
    "Weinig kunstlicht: de Melkweg is goed te zien.": "Little artificial light: the Milky Way is easy to see.",
    "Weinig kunstlicht. Bij een heldere, donkere en maanloze nacht kan de Melkweg goed te zien zijn.": "Little artificial light. On a clear, dark, moonless night, the Milky Way may be easy to see.",
    "Bij een heldere, donkere en maanloze nacht kan de Melkweg zwak tot goed te zien zijn.": "On a clear, dark, moonless night, the Milky Way may range from faint to easy to see.",
    "Ook bij een heldere, donkere en maanloze nacht is de Melkweg zwak of niet te zien.": "Even on a clear, dark, moonless night, the Milky Way is faint or not visible.",
    "De Melkweg is zwak of niet te zien.": "The Milky Way is faint or not visible.",
    "Veel kunstlicht: vooral heldere sterren en planeten zijn te zien.": "A lot of artificial light: mainly bright stars and planets are visible.",
    "De Melkweg is zwak tot goed te zien.": "The Milky Way is faint to easy to see.",
    "De Melkweg is waarschijnlijk niet te zien; heldere sterren wel.": "The Milky Way is probably not visible, but bright stars are.",
    "Geschat op basis van de RIVM-kaart, voor een heldere, maanloze nacht.": "Estimated from the RIVM map, for a clear, moonless night.",
    "Bron": "Source",
    "Privacy en transparantie": "Privacy and transparency",
    "Gebruik van deze site": "Using this site",
    "watishetweer.nl is gratis en zonder account te gebruiken. We doen ons best om de informatie juist, actueel en begrijpelijk te tonen, maar we kunnen niet garanderen dat verwachtingen en andere gegevens altijd kloppen, volledig zijn of beschikbaar blijven. Gebruik de site als hulpmiddel, niet als enige basis voor beslissingen waarbij veiligheid, gezondheid of geld op het spel staat.":
      "watishetweer.nl is free to use and needs no account. We do our best to show accurate, up-to-date and clear information, but we cannot guarantee that forecasts and other data are always correct, complete or available. Use the site as an aid, not as the only basis for decisions that involve safety, health or money.",
    "De weergegevens komen van externe bronnen en vallen onder hun eigen licenties en voorwaarden; de bronnen staan bij de weergave en hierboven. Wil je de gegevens hergebruiken, haal ze dan rechtstreeks bij de bron. Zie je een fout of heb je een vraag, mail dan naar support@watishetweer.nl.":
      "The weather data come from external sources and are subject to their own licences and terms; the sources are listed with the weather view and above. If you want to reuse the data, get them directly from the source. If you spot an error or have a question, email support@watishetweer.nl.",
    "watishetweer.nl brengt actuele weersinformatie en modelverwachtingen voor plaatsen wereldwijd overzichtelijk samen: in één oogopslag wat het weer nu doet en wat er de komende uren en dagen komt.":
      "watishetweer.nl brings together current weather information and model forecasts for places worldwide in one clear view, so you can see at a glance what the weather is doing now and what to expect over the coming hours and days.",
    "De site toont onder meer het actuele weer, neerslag in de komende uren, een 7-daagse verwachting, wind en windstoten, luchtkwaliteit, zonuren en een indicatie voor nachtzicht. De weergave gebruikt lokale tijd voor de gekozen plaats.":
      "The site shows, among other things, the current weather, precipitation over the coming hours, a 7-day forecast, wind and gusts, air quality, sunshine hours and an indication of stargazing conditions. All times are local to the chosen place.",
    "De concrete bronvermelding staat bij de weerweergave en kan per locatie verschillen. De verwachting komt in de eerste plaats van Open-Meteo; bij een storing daar valt de site terug op Visual Crossing of WeatherAPI.com. Luchtkwaliteit en pollen komen van Open-Meteo, op basis van CAMS-modelgegevens. Voor Nederland en België komt de verwachting voor neerslag in de komende uren van het KNMI. Officiële waarschuwingen komen van MeteoAlarm of, in de Verenigde Staten, van de National Weather Service. Plaatsnamen komen van Open-Meteo, BigDataCloud en OpenStreetMap.":
      "The exact sources are listed with the weather view and can differ by location. The forecast comes primarily from Open-Meteo; if that service fails, the site falls back to Visual Crossing or WeatherAPI.com. Air quality and pollen come from Open-Meteo, based on CAMS model data. For the Netherlands and Belgium, the precipitation forecast for the coming hours comes from the KNMI. Official warnings come from MeteoAlarm or, in the United States, from the National Weather Service. Place names come from Open-Meteo, BigDataCloud and OpenStreetMap.",
    "Een weersverwachting is geen meting van de toekomst. Modeluitkomsten veranderen wanneer nieuwe waarnemingen en berekeningen beschikbaar komen. Daarom kunnen temperaturen, neerslagkansen, wind en andere verwachtingen bij een volgende verversing wijzigen.":
      "A weather forecast is not a measurement of the future. Model output changes as new observations and calculations become available, so temperatures, chances of precipitation, wind and other forecasts can change at the next refresh.",
    "De site probeert officiële waarschuwingen duidelijk te tonen wanneer daarvoor een ondersteunde bron beschikbaar is. Voor beslissingen waarbij veiligheid een rol speelt, blijft de officiële meteorologische dienst of waarschuwingendienst voor jouw locatie leidend.":
      "The site aims to show official warnings clearly whenever a supported source is available. For decisions that involve safety, the official meteorological or warning service for your location always takes precedence.",
    "watishetweer.nl heeft geen gebruikersaccount of advertentietracking. De site gebruikt privacygerichte bezoekstatistieken. Meer informatie over locatiegebruik en lokale opslag staat op Privacy & gegevens.":
      "watishetweer.nl has no user accounts and no advertising tracking. The site uses privacy-friendly visitor statistics. More about location use and local storage is on Privacy & data.",

    /* Privacypagina */
    "Privacy & gegevens | watishetweer.nl": "Privacy & data | watishetweer.nl",
    "Wie is verantwoordelijk": "Who is responsible",
    "Waarom en hoe lang": "Why and for how long",
    "Wat je browser bewaart": "What your browser stores",
    "Bezoek- en prestatiestatistieken": "Visit and performance statistics",
    "Externe diensten": "External services",
    "Je rechten": "Your rights",
    "Meer informatie": "More information",
    "Google Analytics 4": "Google Analytics 4",
    "Geen account, geen advertenties en geen advertentietracking.": "No account, no adverts and no advertising tracking.",
    "watishetweer.nl heeft geen account of advertentietracking. De site verwerkt locatiegegevens om het weer voor een gekozen plaats te tonen en gebruikt privacygerichte bezoekstatistieken om te begrijpen of de site technisch en praktisch goed werkt.":
      "watishetweer.nl has no accounts and no advertising tracking. The site processes location data to show the weather for a chosen place and uses privacy-friendly visitor statistics to understand whether the site works well, technically and in practice.",
    "watishetweer.nl is een persoonlijke website van Maitri Polwatte Gedera, die verantwoordelijk is voor de verwerking van gegevens op deze site. Vragen over privacy of een verzoek over je gegevens stuur je naar support@watishetweer.nl.":
      "watishetweer.nl is the personal website of Maitri Polwatte Gedera, who is responsible for the processing of data on this site. Send questions about privacy or a request about your data to support@watishetweer.nl.",
    "Je actuele locatie wordt alleen gebruikt als je zelf op Mijn locatie klikt. In je browser en in een deellink staat je positie afgerond op ongeveer honderd meter.":
      "Your current location is only used when you select My location. In your browser and in a share link, your position is rounded to about a hundred metres.",
    "De statistieken die zonder toestemming draaien, werken zonder cookies. Onze productstatistieken (PostHog, EU) krijgen geen zoektermen, plaatsnamen of coördinaten; om terugkerende bezoeken te tellen bewaart je browser alleen een willekeurige browsercode die na 90 dagen vervalt.":
      "The statistics that run without consent work without cookies. Our product statistics (PostHog, EU) receive no search terms, place names or coordinates; to count returning visits, your browser only stores a random browser code that expires after 90 days.",
    "Google Analytics staat alleen aan als je daar zelf toestemming voor geeft. Dan kan het cookies plaatsen en ziet het welke plaatspagina je opent. Je zet het hieronder altijd weer uit.":
      "Google Analytics is only on if you give consent yourself. It can then set cookies and see which place page you open. You can always turn it off again below.",
    "Weer voor een gekozen plaats (Open-Meteo, KNMI, MeteoAlarm, NWS, reserveleveranciers, plaatsnaamdiensten): de gekozen positie, om het gevraagde weer te tonen. Grondslag: gerechtvaardigd belang, namelijk de dienst leveren waar je zelf om vraagt. Cloudflare bewaart geschikte API-antwoorden tijdelijk in een gedeelde cache. De cachesleutel bevat de opgevraagde coördinaten. De bewaartijd verschilt per API.":
      "Weather for a chosen place (Open-Meteo, KNMI, MeteoAlarm, NWS, backup providers, place-name services): the chosen position, to show the weather you asked for. Legal basis: legitimate interest, namely providing the service you request. Cloudflare temporarily stores eligible API responses in a shared cache. The cache key contains the requested coordinates. The retention period varies by API.",
    "Statistieken zonder toestemming (PostHog Cloud EU en, als die actief is, Cloudflare Web Analytics): begrijpen of de site technisch en praktisch goed werkt en of bezoekers terugkomen, zonder cookies en zonder profiel. Grondslag: gerechtvaardigd belang.":
      "Statistics without consent (PostHog Cloud EU and, when active, Cloudflare Web Analytics): understanding whether the site works well, technically and in practice, and whether visitors return, without cookies and without a profile. Legal basis: legitimate interest.",
    "Google Analytics 4: alleen na jouw toestemming. Grondslag: toestemming, die je hierboven altijd kunt intrekken. Gegevens op gebruikers- en eventniveau hoogstens 14 maanden.":
      "Google Analytics 4: only with your consent. Legal basis: consent, which you can always withdraw above. User-level and event-level data for at most 14 months.",
    "Hosting en beveiliging (Cloudflare): technische gegevens zoals het IP-adres, om de site veilig en bereikbaar te houden. Grondslag: gerechtvaardigd belang. Bewaring volgens de voorwaarden van Cloudflare.":
      "Hosting and security (Cloudflare): technical data such as the IP address, to keep the site secure and available. Legal basis: legitimate interest. Retention according to Cloudflare's terms.",
    "Je eigen browser: plaatsen, instellingen en een weersnapshot blijven op je apparaat tot je ze hieronder of via je browser wist.":
      "Your own browser: places, settings and a weather snapshot stay on your device until you clear them below or through your browser.",
    "Je browser vraagt pas om je actuele locatie nadat je zelf op Mijn locatie klikt. De coördinaten worden gebruikt voor weerdata, een plaatsnaam en, waar beschikbaar, officiële weerwaarschuwingen. In lokale opslag en in de deel-URL wordt de positie afgerond op drie decimalen (ongeveer honderd meter); tijdens de actuele aanvraag kan de browser nauwkeuriger coördinaten gebruiken.":
      "Your browser only asks for your current location after you select My location. The coordinates are used for weather data, a place name and, where available, official weather warnings. In local storage and in the share URL, the position is rounded to three decimal places (about a hundred metres); during the request itself, the browser may use more precise coordinates.",
    "De laatst gekozen plaats, bewaarde plaatsen, thema-instelling en een recente weersnapshot worden lokaal in je browser opgeslagen zodat de site sneller en ook bij een korte storing bruikbaar blijft. Er is geen eigen gebruikersdatabase waarin deze voorkeuren aan een account worden gekoppeld. De PostHog-koppeling plaatst geen cookie; ze bewaart alleen de willekeurige browsercode van hierboven, die na 90 dagen vervalt. Je GA4-toestemmingskeuze wordt lokaal opgeslagen; alleen na toestemming kan Google Analytics eigen meetcookies plaatsen.":
      "The last chosen place, saved places, theme setting and a recent weather snapshot are stored locally in your browser so the site is faster and stays usable during a brief outage. There is no user database of our own that links these preferences to an account. The PostHog integration sets no cookie; it only stores the random browser code described above, which expires after 90 days. Your GA4 consent choice is stored locally; only after consent can Google Analytics set its own measurement cookies.",
    "Als Cloudflare Web Analytics voor de site actief is, meet het onder meer paginaweergaven en technische laadprestaties. De Web Analytics-beacon gebruikt voor deze gebruiksmeting geen cookies of localStorage en Cloudflare geeft aan individuele bezoekers niet over websites van klanten heen te volgen. Bij automatische Cloudflare-injectie wordt de meting geladen via de officiële beacon en verstuurd via de eigen /cdn-cgi/rum-route.":
      "When Cloudflare Web Analytics is active for the site, it measures page views and technical loading performance, among other things. The Web Analytics beacon uses no cookies or localStorage for this measurement, and Cloudflare states that it does not track individual visitors across customers' websites. With automatic Cloudflare injection, the measurement is loaded through the official beacon and sent through the site's own /cdn-cgi/rum route.",
    "Daarnaast gebruikt de site PostHog Cloud EU voor een beperkte set productstatistieken. Deze koppeling gebruikt geen PostHog-SDK, cookies of sessionStorage. Om te kunnen tellen hoeveel bezoekers terugkomen, bewaart je browser in localStorage onder de sleutel weerbriefing.analytics.id.v1 een willekeurige browsercode. Die code bevat geen naam, plaats of apparaatgegevens. Hij koppelt bezoeken uit dezelfde browser aan elkaar, zodat terugkerende bezoeken te tellen zijn. De code wordt na 90 dagen vervangen en wordt gewist als je PostHog en Google Analytics hieronder uitzet of je lokale gegevens wist. Er wordt geen PostHog-personenprofiel aangemaakt. Het PostHog-project staat in de EU-regio en IP-anonimisering is ingeschakeld. Voor dit project geldt bij PostHog standaard een termijn van één jaar voor statistiekgebeurtenissen. Na die termijn zijn de gebeurtenissen verlopen. PostHog kan verlopen gebeurtenissen langer opslaan voordat ze worden verwijderd.":
      "The site also uses PostHog Cloud EU for a limited set of product statistics. This integration uses no PostHog SDK, cookies or sessionStorage. To count how many visitors return, your browser stores a random browser code in localStorage under the key weerbriefing.analytics.id.v1. The code contains no name, location or device details. It links visits from the same browser to each other, so that returning visits can be counted. The code is replaced after 90 days and is deleted if you turn off PostHog and Google Analytics below or clear your local data. No PostHog person profile is created. The PostHog project is in the EU region and IP anonymisation is switched on. This project uses PostHog’s default one-year retention period for analytics events. Events expire after that period. PostHog may store expired events for longer before deleting them.",
    "PostHog ontvangt een geschoonde paginaweergave, een globale schermgroep (mobiel, tablet of desktop), een grove laadduurgroep en alleen generieke taakuitkomsten. Voorbeelden zijn het laden van de weerweergave, het starten van een plaatszoekactie, het kiezen van een zoekresultaat, het aanklikken van Mijn locatie, het bewaren of openen van een bewaarde plaats, op Delen tikken, het selecteren van een verwachtingsdag, het openen van uren of nachten en het installeren van de site als app. De ingetypte zoekterm, gekozen plaatsnaam, coördinaten, concrete weerwaarden, querystring en URL-hash worden niet meegestuurd. Weerroutes worden vóór verzending samengevat tot de generieke route /weer/:location. De analyticscall stuurt bovendien geen browser-Referer mee.":
      "PostHog receives a sanitised page-view event, a device category (mobile, tablet or desktop), an approximate load-time category and only generic task outcomes. Examples are loading the weather view, starting a place search, choosing a search result, clicking My location, saving or opening a saved place, tapping Share, selecting a forecast day, opening hours or nights and installing the site as an app. The search term you type, the chosen place name, coordinates, specific weather values, query string and URL hash are not sent. Weather routes are reduced to the generic route /weer/:location before sending. The analytics request also omits the browser’s Referer header.",
    "Daarnaast gaan vier grove kenmerken mee: de taal van de weergave (Nederlands of Engels), de herkomstcategorie van het bezoek (zoekmachine, AI-assistent, deze site, een andere site of geen), of de site als app of in de browser is geopend, en bij het laden van het weer of er bewaarde plaatsen zichtbaar zijn (ja of nee). De herkomstcategorie wordt in je browser afgeleid uit het verwijzende adres; dat adres zelf, de domeinnaam en eventuele zoektermen worden niet verstuurd. Welke plaatsen je hebt bewaard, gaat nooit mee. Als de browser Global Privacy Control of Do Not Track actief doorgeeft, wordt deze PostHog-meting niet gestart.":
      "Four broad characteristics are also sent: the language of the display (Dutch or English), the referral category of the visit (search engine, AI assistant, this site, another site or none), whether the site was opened as an app or in the browser, and, when the weather loads, whether saved places are visible (yes or no). The referral category is derived in your browser from the referring address; that address itself, the domain name and any search terms are not sent. The specific places you have saved are never sent. If the browser actively signals Global Privacy Control or Do Not Track, this PostHog measurement is not started.",
    "Google Analytics 4 (GA4) is optioneel. De Google-tag wordt pas geladen nadat je daar expliciet toestemming voor geeft. Voor die toestemming verstuurt deze site geen GA4-request, cookieless ping of toestemmingsstatus naar Google. Bij weigeren blijft de tag geblokkeerd.":
      "Google Analytics 4 (GA4) is optional. The Google tag is only loaded after you explicitly give consent. Before that consent, this site sends no GA4 request, cookieless ping or consent status to Google. If you decline, the tag stays blocked.",
    "Na toestemming meet GA4 onder meer paginaweergaven, herkomst, apparaatcategorie, sessies, engagement en de automatisch ingeschakelde verbeterde metingen zoals scrolls en uitgaande klikken. De site stuurt de paginaroute zonder querystring of URL-hash, en de paginatitel. Op een plaatspagina staat de plaatsnaam in allebei (bijvoorbeeld /weer/utrecht/ en een titel die met „Utrecht” begint). Anders dan PostHog ontvangt Google Analytics dus wel voor welke plaats een pagina is geopend. Advertentieopslag, advertentiepersonalisatie en Google-signals worden door deze implementatie niet ingeschakeld.":
      "After consent, GA4 measures page views, referral, device category, sessions, engagement and the automatically enabled enhanced measurement features, such as scrolls and outbound clicks, among other things. The site sends the page route without query string or URL hash, and the page title. On a place page, both contain the place name (for example /weer/utrecht/ and a title that starts with “Utrecht”). Unlike PostHog, Google Analytics therefore receives the name of the place whose page you open. Ad storage, ad personalisation and Google signals are not enabled by this implementation.",
    "Na toestemming kan Google Analytics cookies plaatsen om bezoeken en sessies te meten. Google kan bij het ontvangen van een meting ook technische gegevens zoals het IP-adres verwerken volgens de eigen voorwaarden, ook buiten de EU (onder meer in de Verenigde Staten). Gegevens op gebruikers- en eventniveau bewaart Google Analytics hoogstens 14 maanden. Je keuze wordt lokaal in deze browser bewaard zodat de site die bij een volgend bezoek kan respecteren.":
      "After consent, Google Analytics can set cookies to measure visits and sessions. When it receives a measurement, Google may also process technical data such as the IP address under its own terms, including outside the EU (for example in the United States). Google Analytics keeps user-level and event-level data for at most 14 months. Your choice is stored locally in this browser so the site can respect it on your next visit.",
    "Je kunt toestemming hier altijd weer intrekken en Google Analytics uitschakelen. Bij uitschakelen verwijdert de site waar mogelijk de bekende GA-cookies op dit domein. Je kunt sitegegevens daarnaast via je browserinstellingen wissen.":
      "You can always withdraw consent here and turn off Google Analytics. When you turn it off, the site removes the known GA cookies on this domain where possible. You can also clear site data through your browser settings.",
    "PostHog en Google Analytics uitzetten. Met de knop hieronder zet je op dit apparaat PostHog, de vraag om Google Analytics en Google Analytics zelf uit. Cloudflare blijft bezoeken en laadprestaties meten, zonder cookies. Hetzelfde gebeurt als je de site één keer opent met ?analytics=uit achter het adres. Gebruik dezelfde knop om de afmelding op te heffen. Alleen deze keuze wordt in je browser bewaard, onder de sleutel weerbriefing.analytics.uit.v1, zodat de site haar bij een volgend bezoek respecteert. Er gaat daarbij niets naar PostHog of Google.":
      "Turn off PostHog and Google Analytics. The button below turns off PostHog, the Google Analytics prompt and Google Analytics itself on this device. Cloudflare continues to measure visits and loading performance without cookies. The same happens if you open the site once with ?analytics=uit after the address. Use the same button to opt back in. Only this choice is stored in your browser, under the key weerbriefing.analytics.uit.v1, so the site respects it on your next visit. Nothing is sent to PostHog or Google in the process.",
    "Voor weer, luchtkwaliteit, pollen en plaatszoeken gebruikt de site Open-Meteo. Als Open-Meteo niet op tijd antwoordt, vraagt onze server de verwachting op bij Visual Crossing of WeatherAPI.com. Voor Nederland en België haalt onze server de verwachting voor neerslag in de komende uren op bij het KNMI. Bij die aanvragen van onze server krijgen deze diensten hooguit de gekozen positie, niet je IP-adres. Voor een actuele GPS-locatie vraagt je browser de plaatsnaam rechtstreeks op bij BigDataCloud; die gratis dienst wordt niet via onze server aangeroepen. Als dat niet lukt, gebruikt de server OpenStreetMap Nominatim als beperkte fallback. Officiële waarschuwingen komen, afhankelijk van de locatie, van MeteoAlarm of de Amerikaanse National Weather Service. Cloudflare verzorgt hosting en beveiliging en, wanneer Web Analytics actief is, de geaggregeerde gebruiksmeting. PostHog verwerkt de hierboven beschreven beperkte productstatistieken in de EU. Alleen na jouw toestemming kan Google Analytics de hierboven beschreven gebruiksmetingen ontvangen. Diensten die je browser rechtstreeks aanroept, zoals Open-Meteo en BigDataCloud, kunnen bij een aanvraag technische gegevens zoals je IP-adres verwerken volgens hun eigen voorwaarden; voor PostHog is in het project IP-anonimisering ingeschakeld.":
      "For weather, air quality, pollen and place search, the site uses Open-Meteo. If Open-Meteo does not respond in time, our server requests the forecast from Visual Crossing or WeatherAPI.com. For the Netherlands and Belgium, our server fetches the precipitation forecast for the coming hours from the KNMI. For these requests from our server, these services receive at most the chosen position, not your IP address. For a current GPS location, your browser requests the place name directly from BigDataCloud; this free service is not called through our server. If that fails, the server uses OpenStreetMap Nominatim as a limited fallback. Depending on the location, official warnings come from MeteoAlarm or the US National Weather Service. Cloudflare provides hosting and security and, when Web Analytics is active, collects aggregate usage statistics. PostHog processes the limited product statistics described above in the EU. Only with your consent can Google Analytics receive the usage measurements described above. Services that your browser calls directly, such as Open-Meteo and BigDataCloud, may process technical data such as your IP address under their own terms when you make a request; IP anonymisation is switched on in the PostHog project.",
    "Je hebt recht op inzage, correctie en verwijdering van gegevens over jou, op beperking van de verwerking en op bezwaar tegen verwerking op basis van gerechtvaardigd belang. Toestemming voor Google Analytics trek je hierboven zelf in. Omdat de site geen account en geen profiel heeft, kunnen wij gegevens meestal niet aan jou als persoon koppelen; wat in je eigen browser staat, wis je met de knop hierboven. Voor een verzoek of vraag mail je naar support@watishetweer.nl; je krijgt binnen een maand antwoord. Ben je het niet eens met hoe met je gegevens wordt omgegaan, dan kun je een klacht indienen bij de Autoriteit Persoonsgegevens.":
      "You have the right to access, correct and delete data about you, to restrict processing and to object to processing based on legitimate interest. You can withdraw your consent for Google Analytics above. Because the site has no accounts and no profiles, we usually cannot link data to you as a person; you can clear data stored in your own browser using the button above. For a request or question, email support@watishetweer.nl; you will receive a reply within a month. If you disagree with how your data is handled, you can lodge a complaint with the Autoriteit Persoonsgegevens (the Dutch Data Protection Authority).",
    "Dit wist de lokaal opgeslagen plaatsen, instellingen (ook de weergavekeuze Licht of Donker voor deze sessie) en weersnapshot van deze site. Je keuze voor Google Analytics en een eventuele afmelding voor statistieken blijven behouden, zodat wissen niet onbedoeld als nieuwe toestemming, een nieuwe toestemmingsvraag of het weer aanzetten van statistieken werkt. Gebruik de aparte knop hierboven om GA4 toe te staan of uit te schakelen.":
      "This clears the locally stored places, settings (including the Light or Dark display choice for this session) and weather snapshot of this site. Your Google Analytics choice and any analytics opt-out are retained, so clearing local data does not accidentally grant consent, trigger a new consent prompt or re-enable analytics. Use the separate button above to allow or turn off GA4.",
    "Meer over de site en de manier waarop verwachtingen worden gepresenteerd staat op Over watishetweer.nl. Bronvermelding staat ook onderaan de weerpagina.":
      "You can read more about the site and how forecasts are presented on About watishetweer.nl. Sources are also listed at the bottom of the weather page.",

    /* Plaatsenoverzicht */
    "Weer per plaats in Nederland | watishetweer.nl": "Weather by place in the Netherlands | watishetweer.nl",
    "Bekijk direct het actuele weer en de verwachting voor populaire plaatsen in Nederland.": "See the current weather and forecast for popular places in the Netherlands.",
    /* Eigen introteksten van plaatspagina's (seoIntro in scripts/seo-locations.config.js). */
    "Bekijk voor Apeldoorn de actuele temperatuur, het weer per uur, wanneer er de komende uren neerslag wordt verwacht en hoe de komende zeven dagen eruitzien.":
      "For Apeldoorn, see the current temperature, the hourly weather, when precipitation is expected over the coming hours and what the next seven days look like.",
    "Lokale tijden, luchtkwaliteit en Nachtzicht vullen het overzicht aan.": "Local times, air quality and Stargazing complete the overview.",
    "Het weer in Leeuwarden per uur staat hier samen met de huidige temperatuur, neerslag in de komende uren en de 7-daagse verwachting.":
      "The hourly weather in Leeuwarden is shown here together with the current temperature, precipitation over the coming hours and the 7-day forecast.",
    "Je vindt er daarnaast lokale tijden, luchtkwaliteit en Nachtzicht voor dezelfde plaats.": "You will also find local times, air quality and Stargazing for the same place.",
    "Voor Tilburg zie je hier het weer per uur en de huidige temperatuur, gevolgd door neerslag in de komende uren en de 7-daagse verwachting.":
      "For Tilburg, you can see the hourly weather and the current temperature here, followed by precipitation over the coming hours and the 7-day forecast.",
    "Lokale tijden, luchtkwaliteit en Nachtzicht staan op dezelfde pagina, zodat je niet tussen losse weerkaarten hoeft te schakelen.":
      "Local times, air quality and Stargazing are on the same page, so you do not have to switch between separate weather maps.",
    "Deze weerpagina voor Utrecht combineert de actuele temperatuur en het weer per uur met neerslag in de komende uren en de 7-daagse verwachting.":
      "This weather page for Utrecht combines the current temperature and the hourly weather with precipitation over the coming hours and the 7-day forecast.",
    "Ook lokale tijden, luchtkwaliteit en Nachtzicht zijn direct beschikbaar in hetzelfde overzicht.": "Local times, air quality and Stargazing are also available in the same overview.",
    "Kies een plaats voor het actuele weer, neerslag in de komende uren en de 7-daagse verwachting.": "Choose a place for the current weather, precipitation over the coming hours and the 7-day forecast.",
    "Deze plaats staat niet in de lijst. Zoek haar op de weerpagina; daar vind je elke plaats ter wereld.": "This place is not in the list. Search for it on the weather page, where you can find any place in the world.",

    /* Losse eenheden en symbolen */
    "km/u": "km/h",
    "korrels/m³": "grains/m³",
    /* Enkelvoud bij 1 en bij <1: als concentratie-eenheid blijft het Engels "grains/m³". */
    "korrel/m³": "grains/m³",
    "uur": "hours",
    "u": "h",
    "min": "min",
    "kans": "chance"
  };

  /* ---------- Zinspatronen ---------- */

  const G = "(−?-?\\d+(?:[,.]\\d+)?)";       // getal met optionele decimaal (komma of punt)
  const T = "(\\d{1,2}:\\d{2})";            // tijd
  const D = "(ma|di|wo|do|vr|za|zo)";       // dag kort

  const patronen = [
    /* Metadata in de head (zie de exacte zinnen hierboven): teksten met plaats, jaar of datum. */
    [/^Actuele temperatuur en het weer in (.+) vandaag, morgen en per uur: hoeveel graden het nu is, regen in de komende uren en de 7-daagse verwachting\.$/,
      (m) => `Current temperature and the weather in ${plaats(m[1])} today, tomorrow and by the hour: how warm it is now, rain over the coming hours and the 7-day forecast.`],
    [/^Hoe wordt het weer in de (herfst|kerst|voorjaars|mei|zomer)vakantie (\d{4})\?$/, (m) => `What will the weather be like during the ${m[2]} ${VAKANTIE[m[1]]}?`],
    [/^Weer (herfst|kerst|voorjaars|mei|zomer)vakantie (\d{4}): regen, (zon|sneeuw) en temperatuur per dag$/, (m) => `${VakantieKop[m[1]]} weather ${m[2]}: rain, ${m[3] === "zon" ? "sunshine" : "snow"} and temperature per day`],
    [/^Hoe wordt het weer met oud en nieuw (\d{4})\?$/, (m) => `What will the weather be like on New Year's Eve ${m[1]}?`],
    [/^Vanaf (\d{1,2}) december staat hier de verwachting voor neerslag, wind en mist rond middernacht in zeven grote plaatsen in Nederland\.$/,
      (m) => `From ${m[1]} December, this page shows the forecast for precipitation, wind and fog around midnight in seven major towns and cities in the Netherlands.`],
    [/^Weer oud en nieuw (\d{4}): neerslag, wind en mist rond middernacht$/, (m) => `New Year's Eve weather ${m[1]}: precipitation, wind and fog around midnight`],
    [/^Krijgen we een witte kerst in (\d{4})\?$/, (m) => `Will we have a white Christmas in ${m[1]}?`],
    [/^Vanaf (\d{1,2}) december het verwachte sneeuwdek van Groningen tot Maastricht, plus alle witte kersten sinds 1901\.$/,
      (m) => `From ${m[1]} December: the expected snow cover from Groningen to Maastricht, plus every white Christmas since 1901.`],
    [/^Witte kerst (\d{4}): krijgen we sneeuw met kerst\?$/, (m) => `White Christmas ${m[1]}: will we get snow at Christmas?`],
    /* Tijdlijn witte kersten (G2-B): aantal en jaren komen uit de config. */
    [/^(\d+) officiële witte kersten sinds (\d{4})$/, (m) => `${m[1]} official white Christmases since ${m[2]}`],
    [/^Tijdlijn van de officiële witte kersten sinds (\d{4}): ((?:\d{4}, )*\d{4}) en (\d{4})\.$/, (m) => `Timeline of official white Christmases since ${m[1]}: ${m[2]} and ${m[3]}.`],
    [/^Laatste officiële witte kerst: (\d{4})\. Bron: KNMI\.$/, (m) => `Last official white Christmas: ${m[1]}. Source: KNMI.`],
    [/^Vergelijk de lichtvervuiling en de verwachte omstandigheden voor vannacht in (\d+) geselecteerde nationale parken\.$/, (m) => `Compare light pollution and tonight's forecast conditions in ${m[1]} selected national parks.`],
    /* Uurselectie. Bij de najaarswissel komt één klokuur twee keer voor: "02:00 (zomertijd)" en "02:00 (wintertijd)". Het
       achtervoegsel staat direct achter de tijd in iedere zinsvorm (tooltipkop, schuifwaarde, knoplabel, melding); de zin
       zonder achtervoegsel wordt vertaald en het Engelse achtervoegsel komt weer achter de tijd. */
    [/^(.*?\d{1,2}:\d{2}) \((zomertijd|wintertijd)\)(.*)$/, (m, h) => {
      const rest = m[1] + m[3];
      const tijd = /\d{1,2}:\d{2}$/.exec(m[1])[0];
      let en = h.t(rest);
      if (en == null && /^\d{1,2}:\d{2}$/.test(rest)) en = rest;
      if (en == null) return null;
      const i = en.indexOf(tijd);
      if (i < 0) return null;
      const stuk = ` (${m[2] === "zomertijd" ? "summer time" : "winter time"})`;
      return en.slice(0, i + tijd.length) + stuk + en.slice(i + tijd.length);
    }],
    [/^Geselecteerd: (.+)$/, (m, h) => { const en = h.t(m[1]); return en == null ? null : `Selected: ${en}`; }],
    [/^Toon (.+) in de grafiek(, eerstvolgend uur)?$/, (m, h) => {
      const t = (h.t(m[1]) || m[1]).replace(/^(Tomorrow|Yesterday)\b/, x => x.toLowerCase());
      return `Show ${t} in the chart${m[2] ? ", next hour" : ""}`;
    }],
    [/^Alle uren bekijken · (.+) gekozen$/, (m) => `See all hours · ${m[1]} selected`],
    [/^Alle uurdetails · (.+) gekozen$/, (m) => `All hourly details · ${m[1]} selected`],
    [/^· (.+) gekozen$/, (m) => `· ${m[1]} selected`],
    [/^(.+) is geselecteerd; die rij staat in Alle uren bekijken\.$/, (m, h) => `${h.t(m[1]) || m[1]} is selected; that row is under ‘See all hours’.`],
    [/^(.+) is geselecteerd, maar staat niet in dit overzicht; zie Alle uurdetails\.$/, (m, h) => `${h.t(m[1]) || m[1]} is selected but is not in this overview; see ‘All hourly details’.`],
    /* Weertypen, windkracht, fasen, niveaus: los label */
    [/^(.+)$/, (m) => weer(m[1])],
    [/^(.+)$/, (m) => uitLijst(WINDKRACHT, m[1])],
    [/^(.+)$/, (m) => uitLijst(MAANFASE, m[1])],
    [/^(Voorlopig )?(Uitstekend|Goed|Redelijk|Matig|Ongunstig|Slecht|Zeer slecht|Onbekend)$/i, (m) => alsNl(m[0], (m[1] ? "provisionally " : "") + ZICHTSCORE[m[2].toLowerCase()])],
    [/^(Uitstekende|Goede|Redelijke)$/, (m) => ({ Uitstekende: "Excellent", Goede: "Good", Redelijke: "Fair" })[m[1]]],
    [/^(.+)$/, (m) => uitLijst(LUCHT, m[1])],
    [/^(.+)$/, (m) => uitLijst(POLLENSOORT, m[1])],
    [/^(Geen|Weinig|Matig veel|Veel|Zeer veel)$/i, (m) => alsNl(m[1], POLLENNIVEAU[m[1].toLowerCase()])],
    [/^(Laag|Matig|Hoog|Zeer hoog|Extreem)$/i, (m) => alsNl(m[1], UV[m[1].toLowerCase()])],
    [/^(.+)$/, (m) => vandaagMorgen(m[1]) && alsNl(m[1], vandaagMorgen(m[1]))],
    [/^(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|jan|feb|mrt|apr|jun|jul|aug|sep|okt|nov|dec)$/, (m) => maand(m[1])],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)$/i, (m) => dagVol(m[1])],
    [/^(ma|di|wo|do|vr|za|zo)$/, (m) => dagKort(m[1])],
    [/^(N|NNO|NO|ONO|O|OZO|ZO|ZZO|Z|ZZW|ZW|WZW|W|WNW|NW|NNW)$/, (m) => RICHTING_KORT[m[1]]],
    /* Volledige kompasrichting als losse tekst (mobiele detailkaart, alleen voor hulptechnologie): "westzuidwesten" is "west-south-west". */
    [/^(noorden|noordnoordoosten|noordoosten|oostnoordoosten|oosten|oostzuidoosten|zuidoosten|zuidzuidoosten|zuiden|zuidzuidwesten|zuidwesten|westzuidwesten|westen|westnoordwesten|noordwesten|noordnoordwesten)$/, (m) => richting(m[1])],

    /* Bewolkingstegel bij vooral hoge bewolking: "Geheel bewolkt, vooral hoge bewolking." */
    [/^(.+), vooral hoge bewolking\.$/, (m) => { const w = weer(m[1]); return w && `${w}, mostly high cloud.`; }],
    [/^(.+)\.$/, (m) => { const w = weer(m[1]); return w && w + "."; }],
    [/^(.+)$/, (m) => land(m[1])],
    [/^(.+), (.+)$/, (m) => { const l = land(m[2]); return l && !/[.!?]/.test(m[1]) && m[1].length < 60 && !/\b(de|het|een|en|van|voor|niet)\b/.test(m[1]) ? `${m[1]}, ${l}` : null; }],
    [/^Weergave kiezen\. Huidige stand: (automatisch|handmatig) \((Licht|Donker)\)\.$/, (m) => `Choose display. Current setting: ${m[1] === "automatisch" ? "automatic" : "manual"} (${m[2] === "Licht" ? "Light" : "Dark"}).`],
    [/^Weergave kiezen\. Huidige stand: (Licht|Donker)\.$/, (m) => `Choose display. Current setting: ${m[1] === "Licht" ? "Light" : "Dark"}.`],
    [/^Handmatig (Licht|Donker) voor deze browsersessie\. Klik om (Licht|Donker) te kiezen\.$/, (m) => `${m[1] === "Licht" ? "Light" : "Dark"} selected for this browser session. Click to choose ${m[2] === "Licht" ? "Light" : "Dark"}.`],
    [/^Huidige handmatige keuze: (Licht|Donker) \(deze browsersessie\)\.$/, (m) => `Current manual choice: ${m[1] === "Licht" ? "Light" : "Dark"} (this browser session).`],
    /* Technische locatiegegevens; de hoogte ontbreekt als de bron hem niet levert. */
    [/^(−?-?\d+\.\d+), (−?-?\d+\.\d+)(?: · (\d+) m hoogte)?(?: · modelcel (−?-?\d+\.\d+), (−?-?\d+\.\d+))? · ([A-Za-z_]+\/[A-Za-z_\/-]+)$/, (m) => `${m[1]}, ${m[2]}${m[3] ? ` · ${m[3]} m elevation` : ""}${m[4] ? ` · model cell ${m[4]}, ${m[5]}` : ""} · ${m[6]}`],
    [new RegExp(`^Aangekondigde officiële weerwaarschuwing(?: \\((geel|oranje|rood)\\))?: (.+), vanaf (${BEGINTIJD})\\.$`), (m) => {
      const code = /^code (geel|oranje|rood) voor (.+)$/.exec(m[2]), kleurNl = code ? code[1] : m[1];
      const kleur = kleurNl ? `${({ geel: "yellow", oranje: "orange", rood: "red" })[kleurNl]} ` : "";
      const naam = code ? code[2] : m[2];
      return `Announced official weather warning: ${code ? `${kleur}warning for ` : kleur ? `${kleur}warning, ` : ""}${WAARSCHUWING[naam.toLowerCase()] || naam}, from ${begintijd(m[3])}.`;
    }],
    [/^Officiële weerwaarschuwing(?: \((geel|oranje|rood)\))?: (.+)\.$/, (m, hulp) => {
      /* De briefing noemt een MeteoAlarm-kaart als "code oranje voor wind" (één dubbele punt); oudere vorm "Code oranje: wind" blijft vertaalbaar. */
      const code = /^Code (geel|oranje|rood): (.+)$/.exec(m[2]) || /^code (geel|oranje|rood) voor (.+)$/.exec(m[2]);
      const kleurNl = code ? code[1] : m[1];
      const kleur = kleurNl ? ` ${({ geel: "yellow", oranje: "orange", rood: "red" })[kleurNl]}` : "";
      const titel = code ? WAARSCHUWING[code[2].toLowerCase()]
        : (WAARSCHUWING[m[2].toLowerCase()] ? alsNl("X", WAARSCHUWING[m[2].toLowerCase()])
          /* Officiële Engelse titel van de weerdienst (MeteoAlarm en-GB, NWS) blijft letterlijk. */
          : (eigennamen.includes(m[2]) || (hulp && hulp.alEngels(m[2])) ? m[2] : null));
      /* "Code geel: wind" → "Official weather warning: yellow warning for wind." (eigenaar 4 okt: vorm A). */
      if (code) return titel && `Official weather warning:${kleur} warning for ${titel}.`;
      return titel && `Official${kleur} weather warning: ${titel}.`;
    }],

    [new RegExp(`^Als er neerslag valt, berekent het model ongeveer ${G} mm\\.$`), (m) => `If precipitation falls, the model calculates about ${getal(m[1])} mm.`],
    [/^Uitleg van watishetweer\.nl: (.+)$/, (m, hulp) => { const t = hulp.t(m[1]); return t && `Explanation from watishetweer.nl: ${t}`; }],
    [/^(.+) –$/, (m, hulp) => { const t = hulp.t(m[1]); return t && `${t} –`; }],
    [/^(.+) mogelijk$/, (m) => { const w = weer(m[1]); return w && `${w} possible`; }],
    [/^Extreme hitte in de verwachting \((−?-?\d+) °C\)\.$/, (m) => `Extreme heat in the forecast (${getal(m[1])} °C).`],
    [/^Zeer hoge gevoelstemperatuur in de verwachting \((−?-?\d+) °C\)\.$/, (m) => `Very high feels-like temperature in the forecast (${getal(m[1])} °C).`],
    [/^De Amerikaanse hitte-index loopt op tot (\d+) °F, ongeveer (−?-?\d+) °C\.$/, (m) => `The US heat index rises to ${m[1]} °F, about ${getal(m[2])} °C.`],
    [/^Gemiddeld zicht: onbekend$/, () => "Average visibility: unknown"],
    [/^Hoogste neerslagkans in één uur (\d+) procent; (?:hoeveelheid onzeker|amount uncertain)$/, (m) => `Highest hourly chance of precipitation ${m[1]} per cent; amount uncertain`],
    [/^Neerslag vandaag vanaf nu: (\d+) procent\.(?: Minimum en maximum gelden voor de volledige kalenderdag\.)?$/, (m) => `Highest hourly chance of precipitation for the rest of today: ${m[1]} per cent.${/Minimum/.test(m[0]) ? " Minimum and maximum apply to the full calendar day." : ""}`],
    [/^(Uitstekende|Goede|Redelijke) omstandigheden, maar door (.+) is er geen aaneengesloten gunstig kijkvenster\.$/, (m) => { const r = oorzaken(m[2]); return r && `${({ Uitstekende: "Excellent", Goede: "Good", Redelijke: "Fair" })[m[1]]} conditions, but ${r} ${/ and |, /.test(r) ? "break" : "breaks"} up any continuous favourable viewing window.`; }],
    [/^De omstandigheden zijn redelijk, maar (.+) onderbreekt een langer gunstig kijkvenster\.$/, (m) => { const r = oorzaken(m[1]); return r && `Conditions are fair, but ${r} ${/ and |, /.test(r) ? "interrupt" : "interrupts"} a longer favourable viewing window.`; }],
    [/^De totale zichtscore is hoog, maar (.+) onderbreekt een langer optimaal kijkvenster\.$/, (m) => { const r = oorzaken(m[1]); return r && `The overall stargazing score is high, but ${r} ${/ and |, /.test(r) ? "interrupt" : "interrupts"} a longer ideal viewing window.`; }],
    [/^Toon het weer voor (.+)$/, (m) => `Show the weather for ${plaats(m[1])}`],
    [/^Verwijder (.+) uit bewaarde plaatsen$/, (m) => `Remove ${plaats(m[1])} from saved places`],
    /* Dagomschrijving "Mist; neerslag mogelijk" → "Fog; precipitation possible". */
    [/^(.+); (.+) mogelijk$/, (m) => { const w = weer(m[1]), n = WEER[m[2].toLowerCase()]; return w && n ? `${w}; ${n} possible` : null; }],
    [/^(.+); (zeer kleine|kleine|grote|zeer grote) neerslagkans$/, (m) => { const w = weer(m[1]); return w && `${w}; ${({ "zeer kleine": "very low chance of precipitation", "kleine": "low chance of precipitation", "grote": "precipitation likely", "zeer grote": "precipitation very likely" })[m[2]]}`; }],
    [/^Er (valt|vallen) nu (.+)\.$/, (m) => { const w = WEER[m[2].toLowerCase()]; return w && (/thunder/.test(w) ? `There ${isAre(w)} ${w} now.` : `${w.charAt(0).toUpperCase() + w.slice(1)} ${isAre(w)} falling now.`); }],
    [/^(.+) mogelijk (in de (?:vroege ochtend|ochtend|middag|avond|nacht))$/, (m) => { const w = weer(m[1]); return w && `${w} possible ${DAGDEEL[m[2]]}`; }],
    [/^Naar verwachting (veel|weinig|geen|enkele uren|meerdere uren) zon (vandaag|morgen)\.$/, (m) => `${({ veel: "Plenty of sunshine", weinig: "Little sunshine", geen: "No sunshine", "enkele uren": "A few hours of sunshine", "meerdere uren": "Several hours of sunshine" })[m[1]]} expected ${vandaagMorgen(m[2])}.`],
    [/^Naar verwachting bijna de hele dag zon (vandaag|morgen)\.$/, (m) => `Sunshine expected for almost the whole day ${vandaagMorgen(m[1])}.`],
    [/^(Beste|Relatief beste|Waarschijnlijk beste) periode (in de (?:vroege ochtend|ochtend|middag|avond|nacht))\.$/, (m) => `${PERIODE[m[1]]} ${DAGDEEL[m[2]] === "overnight" ? "during the night" : DAGDEEL[m[2]]}.`],
    /* Alle combinaties van twee verschillende dagdelen, ook buiten de gewone nacht (poolgebieden, lange vensters). Gelijke dagdelen komen als "in de …" voor en matchen hier niet. */
    [/^(Beste|Relatief beste|Waarschijnlijk beste) periode van de (nacht|vroege ochtend|ochtend|middag|avond) tot de (nacht|vroege ochtend|ochtend|middag|avond)\.$/, (m) => m[2] === m[3] ? null : `${PERIODE[m[1]]}: ${m[2] === "nacht" ? "overnight" : `from the ${DAGNAAM[m[2]]}`} into the ${DAGNAAM[m[3]]}.`],
    [/^(Beste|Relatief beste|Waarschijnlijk beste) periode: (\d{1,2}:\d{2})–(\d{1,2}:\d{2})\.$/, (m) => `${PERIODE[m[1]]}: ${m[2]}–${m[3]}.`],
    [/^(Beste|Relatief beste|Waarschijnlijk beste) periode: nu tot (\d{1,2}:\d{2})\.$/, (m) => `${PERIODE[m[1]]}: now until ${m[2]}.`],
    [/^(Vandaag|Morgen|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december), per uur$/,
      (m) => `${({ Vandaag: "Today", Morgen: "Tomorrow" })[m[1]] || dagVol(m[1])} ${m[2]} ${maand(m[3])}, by the hour`],
    /* Daghint bij een gekozen dag (daily-forecast-owner): hoogste uurkans en de
       verwachte neerslag over de hele kalenderdag, met alle hoeveelheidsvormen
       (spoor, <0,05 mm, <0,1 mm, gewone mm). */
    [/^Hoogste kans op neerslag in één uur: (\d+%)\.$/, (m) => `Highest chance of precipitation in any one hour: ${m[1]}.`],
    /* Neerslagnaam in de dagregel, met tijdvak (vandaag: resterende uren). */
    [new RegExp(`^Hoogste neerslagkans in één uur( in de rest van vandaag)? (\\d+) procent(?:; (?:(hoeveelheid onzeker)|verwachte neerslag (over de hele dag|in de rest van vandaag) (spoor|<0,05 mm|<0,1 mm|${G} mm|\\d+ cm (?:sneeuw|snow))))?$`), (m) => `Highest hourly chance of precipitation${m[1] ? " for the rest of today" : ""} ${m[2]} per cent${m[3] ? "; amount uncertain" : m[4] ? `; expected precipitation ${m[4] === "over de hele dag" ? "for the whole day" : "for the rest of today"} ${m[5] === "spoor" ? "trace" : m[5].replace(/(\d),(\d)/g, "$1.$2").replace(" cm sneeuw", " cm snow")}` : ""}`],
    [new RegExp(`^De verwachte neerslag (over de hele dag|in de rest van vandaag) is (alleen een spoor|<0,05 mm|${G} mm)\\.$`), (m) => { const tijdvak = m[1] === "over de hele dag" ? "for the whole day" : "for the rest of today"; return m[2] === "alleen een spoor" ? `Only a trace of precipitation is expected ${tijdvak}.` : `Expected precipitation ${tijdvak} is ${m[2].replace(/(\d),(\d)/g, "$1.$2")}.`; }],
    [new RegExp(`^Verwachte neerslag over de hele dag: (spoor|<0,05 mm|<0,1 mm|${G} mm)\\.$`), (m) => `Expected precipitation for the whole day: ${m[1] === "spoor" ? "trace" : m[1].replace(/(\d),(\d)/g, "$1.$2")}.`],
    [/^Later vandaag loopt de neerslagkans op tot (\d+)%\.$/, (m) => `Later today the chance of precipitation rises to ${m[1]}%.`],
    [/^De komende twee uur is er een (zeer kleine|kleine|grote|zeer grote) kans op (.+)\.$/, (m) => { const w = WEER[m[2].toLowerCase()]; return w && `There is a ${KANS[m[1]]} chance of ${w} in the next two hours.`; }],
    [/^Er is een (zeer kleine|kleine|grote|zeer grote) kans op (.+) in de komende twee uur \(hoogste uurkans (\d+)%\)\.$/, (m) => { const w = WEER[m[2].toLowerCase()]; return w && `There is a ${KANS[m[1]]} chance of ${w} in the next two hours (highest hourly chance ${m[3]}%).`; }],
    [new RegExp(`^De temperatuur blijft de komende uren rond ${G}( ?)°C\\.$`), (m) => `The temperature stays around ${getal(m[1])}${m[2]}°C over the coming hours.`],
    /* Verborgen zin bij de temperatuurtrend voor schermlezers (G2-C): "Van 5 naar 7 °C". */
    [new RegExp(`^Van ${G} naar ${G} °C$`), (m) => `From ${getal(m[1])} to ${getal(m[2])} °C`],
    [/^Zonsondergang over (\d+) (minuut|minuten), (vandaag|morgen) om (\d{1,2}:\d{2})\.$/, (m) => `Sunset in ${m[1]} ${meervoud(m[1], "minute", "minutes")}, ${vandaagMorgen(m[3])} at ${m[4]}.`],
    [/^Zonsopkomst over (\d+) (minuut|minuten), (vandaag|morgen) om (\d{1,2}:\d{2})\.$/, (m) => `Sunrise in ${m[1]} ${meervoud(m[1], "minute", "minutes")}, ${vandaagMorgen(m[3])} at ${m[4]}.`],

    /* Seizoenspagina witte kerst (teksten met jaar, datum, plaats of aantal) */
    [/^Witte kerst (\d{4})$/, (m) => `White Christmas ${m[1]}`],
    [/^(\d+) cm sneeuw$/, (m) => `${m[1]} cm snow`],
    [/^De reservebron houdt geen rekening met de hoogte van deze plek \(ongeveer ([\d.]+) m\)\. In de bergen is het daar vaak een stuk kouder dan hier staat\.$/, (m) => `The backup source does not account for the altitude of this location (about ${m[1].replace(/\./g, ",")} m). In the mountains it is often considerably colder than shown here.`],
    [/^Kans op gladheid door ijzel(?: vanaf ongeveer (\d{2}:\d{2}))?\.$/, (m) => `Risk of icy roads from freezing rain${m[1] ? ` from about ${m[1]}` : ""}.`],
    [/^Kans op gladheid door sneeuw(?: vanaf ongeveer (\d{2}:\d{2}))?\.$/, (m) => `Risk of slippery roads from snow${m[1] ? ` from about ${m[1]}` : ""}.`],
    [/^Kans op gladheid: natte wegen kunnen(?: vanaf ongeveer (\d{2}:\d{2}))? opvriezen\.$/, (m) => `Risk of icy patches: wet roads may freeze${m[1] ? ` from about ${m[1]}` : ""}.`],
    [/^Witte kerst (\d{4}): krijgen we sneeuw met kerst\? \| watishetweer\.nl$/, (m) => `White Christmas ${m[1]}: will we get snow at Christmas? | watishetweer.nl`],
    [/^Vanaf (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) verschijnt hier de verwachting voor (eerste kerstdag|tweede kerstdag)\.$/,
      (m) => `The forecast for ${KERSTDAG[m[4]]} will appear here from ${dagVol(m[1])} ${m[2]} ${maand(m[3])}.`],
    [/^De verwachting voor (eerste kerstdag|tweede kerstdag) volgt op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.$/,
      (m) => `The ${KERSTDAG[m[1]]} forecast follows on ${dagVol(m[2])} ${m[3]} ${maand(m[4])}.`],
    [/^Verwachting vanaf (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)[\s\u00a0]· tweede kerstdag volgt op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)$/,
      (m) => `Forecast from ${dagVol(m[1])} ${m[2]} ${maand(m[3])}\u00a0· Boxing Day forecast follows on ${dagVol(m[4])} ${m[5]} ${maand(m[6])}`],
    [/^Nog (\d+) dagen tot (eerste kerstdag|tweede kerstdag|oudejaarsdag)\.$/, (m) => `${m[1]} days to go until ${KERSTDAG[m[2]]}.`],
    /* Groot aftelgetal: het getal staat los, de rest ernaast (ontwerpronde 7 oktober). */
    [/^(\d+) dagen tot (eerste kerstdag|tweede kerstdag|oudejaarsdag)$/, (m) => `${m[1]} days to go until ${KERSTDAG[m[2]]}`],
    [/^dagen tot (eerste kerstdag|tweede kerstdag|oudejaarsdag)$/, (m) => `days to go until ${KERSTDAG[m[1]]}`],
    [/^Morgen is het (eerste kerstdag|tweede kerstdag|oudejaarsdag)\.$/, (m) => `Tomorrow is ${KERSTDAG[m[1]]}.`],
    [/^Vandaag is het (eerste kerstdag|tweede kerstdag|oudejaarsdag)\.$/, (m) => `Today is ${KERSTDAG[m[1]]}.`],
    [/^Volgens de huidige verwachting ligt er op beide kerstdagen sneeuw in (.+)\. Blijft dat zo, dan is het officieel een witte kerst\.$/,
      (m) => `According to the current forecast, there will be snow on the ground in ${plaats(m[1])} on both Christmas Day and Boxing Day. If that holds, it will officially be a white Christmas.`],
    [/^Of het een officiële witte kerst wordt, is nog niet te beoordelen: de sneeuwdekgegevens voor (.+) zijn niet voor beide kerstdagen beschikbaar\.$/,
      (m) => `An official white Christmas cannot yet be assessed: snow-cover data for ${plaats(m[1])} is not available for both Christmas days.`],
    [/^Volgens de huidige verwachting wordt het geen officiële witte kerst: in (.+) ligt op (eerste kerstdag|tweede kerstdag) geen sneeuwdek\.$/,
      (m) => `According to the current forecast, it will not be an official white Christmas: there is no snow cover in ${plaats(m[1])} on ${KERSTDAG[m[2]]}.`],
    [/^Volgens de huidige verwachting ligt er op (eerste kerstdag|tweede kerstdag) sneeuw in (.+)\. De verwachting voor (eerste kerstdag|tweede kerstdag) verschijnt op (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.$/,
      (m) => `According to the current forecast, there will be snow on the ground in ${plaats(m[2])} on ${KERSTDAG[m[1]]}. The forecast for ${KERSTDAG[m[3]]} will appear on ${m[4]} ${maand(m[5])}.`],
    [/^(Eerste kerstdag|Tweede kerstdag): de verwachting verschijnt op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.$/,
      (m) => `${KERSTDAG[m[1].toLowerCase()]}: the forecast will appear on ${dagVol(m[2])} ${m[3]} ${maand(m[4])}.`],
    [/^(Eerste kerstdag|Tweede kerstdag) (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)$/,
      (m) => `${KERSTDAG[m[1].toLowerCase()]} ${dagVol(m[2])} ${m[3]} ${maand(m[4])}`],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)$/i, (m) => `${dagVol(m[1])} ${m[2]} ${maand(m[3])}`],
    [/^(.+) officiële meetplaats$/, (m) => `${plaats(m[1])} official measuring site`],
    [/^Sneeuwdek, (\d+) cm$/, (m) => `Snow cover, ${m[1]} cm`],
    [/^Wat sneeuw \((\d+) cm\), geen sneeuwdek$/, (m) => `Some snow (${m[1]} cm), no snow cover`],
    [/^Wat sneeuw \(minder dan 1 cm\), geen sneeuwdek$/, () => "Some snow (less than 1 cm), no snow cover"],
    [new RegExp(`^Geen sneeuw, ${G} mm regen$`), (m) => `No snow, ${getal(m[1])} mm of rain`],

    /* Seizoenspagina oud en nieuw */
    [/^Oud en nieuw (\d{4})$/, (m) => `New Year's Eve ${m[1]}`],
    [/^Weer oud en nieuw (\d{4}): neerslag, wind en mist rond middernacht \| watishetweer\.nl$/, (m) => `New Year's Eve weather ${m[1]}: precipitation, wind and fog around midnight | watishetweer.nl`],
    [/^De verwachting voor de nacht van oud en nieuw verschijnt hier op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december), zodra die binnen de 7-daagse verwachting valt\.$/,
      (m) => `The forecast for New Year's Eve night will appear here on ${dagVol(m[1])} ${m[2]} ${maand(m[3])}, once it falls within the 7-day forecast.`],
    [/^(\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{2}:\d{2}) – (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{2}:\d{2})$/, (m) => `${m[1]} ${maand(m[2])} ${m[3]} – ${m[4]} ${maand(m[5])} ${m[6]}`],
    [/^Rond middernacht (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{2}:\d{2}) – (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{2}:\d{2})$/, (m) => `Around midnight ${m[1]} ${maand(m[2])} ${m[3]} – ${m[4]} ${maand(m[5])} ${m[6]}`],
    [/^Droog · kans (\d+)%$/, (m) => `Dry · chance ${m[1]}%`],
    [/^kans (\d+)%$/, (m) => `chance ${m[1]}%`],
    [/^stoten (\d+)$/, (m) => `gusts ${m[1]}`],
    [new RegExp(`^${G} mm · kans (\\d+)%$`), (m) => `${getal(m[1])} mm · chance ${m[2]}%`],
    [/^(?:(N|NO|O|ZO|Z|ZW|W|NW) )?(\d+) km\/u · stoten (\d+)$/, (m) => `${m[1] ? RICHTING_KORT[m[1]] + " " : ""}${m[2]} km/h · gusts ${m[3]}`],
    [/^Rond middernacht valt er volgens de huidige verwachting neerslag in (.+)\.$/, (m) => `According to the current forecast, there will be precipitation around midnight in ${opsomming(m[1])}.`],
    /* Vakantiepagina met reservebron: de toelichting staat dan zonder de bronzin en
       de echte bron(nen) staan in een eigen alinea. */
    [/^(.+ deze pagina toont steeds de nieuwste\.)$/, (m) => {
      const vol = exact[m[1] + " Bron: Open-Meteo."];
      return vol ? vol.replace(/ Source: Open-Meteo\.$/, "") : null;
    }],
    [/^Bron: (.+), omdat Open-Meteo niet bereikbaar was\.$/, (m) => `Source: ${m[1].replace(/ en (?=Visual Crossing|WeatherAPI|een reservebron)/g, " and ").replace(/\(([^)]+)\)/g, (_, namen) => `(${opsomming(namen)})`)}, because Open-Meteo could not be reached.`],
    [/^Windstoten van (\d+) km\/u of meer in (.+)\.$/, (m) => `Gusts of ${m[1]} km/h or more in ${opsomming(m[2])}.`],
    [/^Kans op mist \(zicht onder 1 km\) in (.+)\.$/, (m) => `Chance of fog (visibility below 1 km) in ${opsomming(m[1])}.`],

    /* Seizoenspagina herfstvakantie */
    [/^(Herfst|Kerst|Voorjaars|Mei|Zomer)vakantie (\d{4})$/, (m) => `${VakantieKop[m[1].toLowerCase()]} ${m[2]}`],
    [/^Weer (herfst|kerst|voorjaars|mei|zomer)vakantie (\d{4}): regen, (zon|sneeuw) en temperatuur per dag \| watishetweer\.nl$/, (m) => `${VakantieKop[m[1]]} weather ${m[2]}: rain, ${m[3] === "zon" ? "sunshine" : "snow"} and temperature per day | watishetweer.nl`],
    [/^Nog (\d+) dagen tot de (herfst|kerst|voorjaars|mei|zomer)vakantie(?: in regio (.+))?\.$/, (m) => { const r = inRegio(m[3]); return r === null ? null : `${m[1]} days to go until the ${VAKANTIE[m[2]]}${r}.`; }],
    [/^(?:(\d+) )?dagen tot de (herfst|kerst|voorjaars|mei|zomer)vakantie(?: in regio (.+))?$/, (m) => { const r = inRegio(m[3]); return r === null ? null : `${m[1] ? m[1] + " " : ""}days to go until the ${VAKANTIE[m[2]]}${r}`; }],
    [/^Morgen begint de (herfst|kerst|voorjaars|mei|zomer)vakantie(?: in regio (.+))?\.$/, (m) => { const r = inRegio(m[2]); return r === null ? null : `The ${VAKANTIE[m[1]]} starts tomorrow${r}.`; }],
    [/^(Vandaag begint de (herfst|kerst|voorjaars|mei|zomer)vakantie(?: in regio ([^.]+))?|Het is (herfst|kerst|voorjaars|mei|zomer)vakantie in regio ([^.]+))\.(?: In regio (.+) begint de vakantie op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.)?$/, (m) => {
      const eerst = m[1].startsWith("Vandaag") ? (inRegio(m[3]) === null ? null : `The ${VAKANTIE[m[2]]} starts today${inRegio(m[3])}.`) : (regios(m[5]) && `It is the ${VAKANTIE[m[4]]} in the ${regios(m[5])}.`);
      if (!eerst) return null;
      return m[6] ? (regios(m[6]) && `${eerst} In the ${regios(m[6])}, the holiday starts on ${dagVol(m[7])} ${m[8]} ${maand(m[9])}.`) : eerst;
    }],
    [/^In regio (.+) begint de vakantie op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.$/, (m) => regios(m[1]) && `In the ${regios(m[1])}, the holiday starts on ${dagVol(m[2])} ${m[3]} ${maand(m[4])}.`],
    [/^De (herfst|kerst|voorjaars|mei|zomer)vakantie begint (landelijk als eerste )?op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{4})\.$/, (m) => `The ${VAKANTIE[m[1]]} starts ${m[2] ? "in the first region " : ""}on ${dagVol(m[3])} ${m[4]} ${maand(m[5])} ${m[6]}.`],
    [/^Vanaf (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) is hier de eerste weersverwachting voor de vakantiedagen beschikbaar\.$/, (m) => `The first forecast for the school holiday will appear here from ${dagVol(m[1])} ${m[2]} ${maand(m[3])}.`],
    [/^Die kan nog veranderen\.$/, () => "The forecast may still change."],
    [/^In regio (.+) begint de (herfst|kerst|voorjaars|mei|zomer)vakantie op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{4}); de eerste weersverwachting voor die vakantiedagen verschijnt hier vanaf (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\.$/, (m) => regios(m[1]) && `In the ${regios(m[1])}, the ${VAKANTIE[m[2]]} starts on ${dagVol(m[3])} ${m[4]} ${maand(m[5])} ${m[6]}; the first forecast for those holiday days will appear here from ${dagVol(m[7])} ${m[8]} ${maand(m[9])}.`],
    [/^De data van de (herfst|kerst|voorjaars|mei|zomer)vakantie (\d{4}) zijn nog niet bekend\.$/, (m) => `The dates of the ${m[2]} ${VAKANTIE[m[1]]} are not yet known.`],
    [/^Volgens de huidige verwachting blijft het op alle (\d+) vakantiedagen in de verwachting overwegend droog\.$/, (m) => `According to the current forecast, it will stay mostly dry on all ${m[1]} holiday days in the forecast.`],
    [/^Volgens de huidige verwachting (?:zijn|is) (\d+) van de (\d+) vakantiedagen in de verwachting overwegend droog\.$/, (m) => `According to the current forecast, ${m[1]} of the ${m[2]} holiday days in the forecast will be mostly dry.`],
    [/^Volgens de huidige verwachting valt er op alle (\d+) vakantiedagen in de verwachting in een groot deel van het land regen\.$/, (m) => `According to the current forecast, rain will fall across much of the country on all ${m[1]} holiday days in the forecast.`],
    [/^Volgens de huidige verwachting blijft het op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) overwegend droog\.$/, (m) => `According to the current forecast, it will stay mostly dry on ${dagVol(m[1])} ${m[2]} ${maand(m[3])}.`],
    [/^Volgens de huidige verwachting valt er op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) in een groot deel van het land regen\.$/, (m) => `According to the current forecast, rain will fall across much of the country on ${dagVol(m[1])} ${m[2]} ${maand(m[3])}.`],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) regio (.+)$/i, (m) => { const r = regios(m[4]); return r && `${dagVol(m[1].toLowerCase())} ${m[2]} ${maand(m[3])} ${r}`; }],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) alle regio's$/i, (m) => `${dagVol(m[1].toLowerCase())} ${m[2]} ${maand(m[3])} all regions`],
    [/^regio (.+)$/, (m) => regios(m[1])],
    [/^Regio (noord|midden|zuid)$/, (m) => `${REGIO[m[1]].charAt(0).toUpperCase() + REGIO[m[1]].slice(1)} region`],
    [/^Schoolvakantie voor je gekozen plaats in regio (noord|midden|zuid)\.$/, (m) => `School holiday for your selected location in the ${REGIO[m[1]]} region.`],
    [/^Schoolvakantie voor regio (noord|midden|zuid)\.$/, (m) => `School holiday for the ${REGIO[m[1]]} region.`],
    [/^(\d{1,2}) t\/m (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)$/, (m) => `${m[1]}–${m[2]} ${maand(m[3])}`],
    [/^(\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) t\/m (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)$/, (m) => `${m[1]} ${maand(m[2])} – ${m[3]} ${maand(m[4])}`],
    [/^De vakantiedagen tot en met (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) verschijnen hier vanzelf zodra ze binnen de 7-daagse verwachting vallen\.$/, (m) => `The holiday days up to and including ${dagVol(m[1])} ${m[2]} ${maand(m[3])} will appear here automatically once they fall within the 7-day forecast.`],
    [new RegExp(`^${G} mm regen$`), (m) => `${getal(m[1])} mm of rain`],
    [new RegExp(`^${G} cm sneeuw$`), (m) => `${getal(m[1])} cm of snow`],
    [new RegExp(`^${G} cm sneeuw · kans (\\d+)%$`), (m) => `${getal(m[1])} cm of snow · chance ${m[2]}%`],
    [/^(\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{4}) t\/m (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) (\d{4})$/, (m) => `${m[1]} ${maand(m[2])} ${m[3]} – ${m[4]} ${maand(m[5])} ${m[6]}`],
    [/^Volgens de huidige verwachting valt er op alle (\d+) vakantiedagen in de verwachting in een groot deel van het land neerslag\.$/, (m) => `According to the current forecast, precipitation will fall across much of the country on all ${m[1]} holiday days in the forecast.`],
    [/^Volgens de huidige verwachting valt er op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) in een groot deel van het land neerslag\.$/, (m) => `According to the current forecast, precipitation will fall across much of the country on ${dagVol(m[1])} ${m[2]} ${maand(m[3])}.`],
    [new RegExp(`^${G} mm regen · kans (\\d+)%$`), (m) => `${getal(m[1])} mm of rain · chance ${m[2]}%`],
    [/^(\d+) uur zon$/, (m) => `${m[1]} ${meervoud(m[1], "hour", "hours")} of sunshine`],
    [/^Droog · (\d+) uur zon$/, (m) => `Dry · ${m[1]} ${meervoud(m[1], "hour", "hours")} of sunshine`],

    /* Dagen en datums */
    [new RegExp(`^${D} (\\d{1,2})$`), (m) => `${dagKort(m[1])} ${m[2]}`],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2})$/i, (m) => `${dagVol(m[1])} ${m[2]}`],
    [new RegExp(`^${D} (\\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)$`), (m) => `${dagKort(m[1])} ${m[2]} ${maand(m[3])}`],
    [new RegExp(`^${D} (\\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec) ${T}$`), (m) => `${dagKort(m[1])} ${m[2]} ${maand(m[3])} ${m[4]}`],
    [/^Vandaag (\d{1,2})$/, (m) => `Today ${m[1]}`],
    [/^Vandaag (\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)$/, (m) => `Today ${m[1]} ${maand(m[2])}`],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)$/i, (m) => `${dagVol(m[1])} ${m[2]} ${maand(m[3])}`],
    [/^(ma|di|wo|do|vr|za|zo) op (ma|di|wo|do|vr|za|zo)$/i, (m) => `${dagKort(m[1].toLowerCase())}–${dagKort(m[2].toLowerCase())}`],
    [new RegExp(`^${D}–${D}$`), (m) => `${dagKort(m[1])}–${dagKort(m[2])}`],
    [/^(Vandaag|Morgen) om (\d{1,2}:\d{2})\.$/, (m) => `${m[1] === "Vandaag" ? "Today" : "Tomorrow"} at ${m[2]}.`],
    [/^zon (op|onder) (\d{1,2}:\d{2})$/, (m) => `${m[1] === "op" ? "sunrise" : "sunset"} ${m[2]}`],
    [/^maan (op|onder) (\d{1,2}:\d{2})$/, (m) => `${m[1] === "op" ? "moonrise" : "moonset"} ${m[2]}`],
    [/^(\d+) uur daglicht$/, (m) => `${m[1]} ${meervoud(m[1], "hour", "hours")} of daylight`],
    [/^(\d+) uur (\d+) minuten daglicht$/, (m) => `${m[1]} h ${m[2]} min of daylight`],
    [/^Daglengte (\d+) u (\d+) min$/, (m) => `Day length ${m[1]} h ${m[2]} min`],
    [/^(\d+) u (\d+) min$/, (m) => `${m[1]} h ${m[2]} min`],
    [/^(\d+(?:,\d+)?) ?uur$/, (m) => `${getal(m[1])} ${meervoud(m[1], "hour", "hours")}`],
    [/^(\d+) dagen$/, (m) => `${m[1]} days`],
    [/^(\d+) plaatsen gevonden\.$/, (m) => `${m[1]} places found.`],
    [/^1 plaats gevonden\.$/, () => "1 place found."],
    [/^Zonsondergang over (\d+) uur en (\d+) (?:minuut|minuten), (vandaag|morgen) om (\d{1,2}:\d{2})\.$/, (m) => `Sunset in ${m[1]} ${meervoud(m[1], "hour", "hours")} and ${m[2]} ${meervoud(m[2], "minute", "minutes")}, ${vandaagMorgen(m[3])} at ${m[4]}.`],
    [/^Zonsopkomst over (\d+) uur en (\d+) (?:minuut|minuten), (vandaag|morgen) om (\d{1,2}:\d{2})\.$/, (m) => `Sunrise in ${m[1]} ${meervoud(m[1], "hour", "hours")} and ${m[2]} ${meervoud(m[2], "minute", "minutes")}, ${vandaagMorgen(m[3])} at ${m[4]}.`],
    [/^(Zonsondergang|Zonsopkomst) over (\d+) uur, (vandaag|morgen) om (\d{1,2}:\d{2})\.$/, (m) => `${m[1] === "Zonsondergang" ? "Sunset" : "Sunrise"} in ${m[2]} ${meervoud(m[2], "hour", "hours")}, ${vandaagMorgen(m[3])} at ${m[4]}.`],
    [/^Actieve nacht tot zonsopkomst (\d{1,2}:\d{2})$/, (m) => `Current night, until sunrise at ${m[1]}`],

    /* Temperatuur, gevoel, wind */
    [new RegExp(`^${G}°$`), (m) => getal(m[1]) + "°"],
    [new RegExp(`^nu ${G}°$`), (m) => `now ${getal(m[1])}°`],
    [new RegExp(`^voelt ${G}°$`), (m) => `feels like ${getal(m[1])}°`],
    [new RegExp(`^Gevoelstemperatuur ${G}( ?)°C$`), (m) => `Feels like ${getal(m[1])}${m[2]}°C`],
    [new RegExp(`^${G} graden$`), (m) => graden(m[1])],
    [new RegExp(`^${G} graad$`), (m) => graden(m[1])],
    [new RegExp(`^${G} km/u$`), (m) => `${getal(m[1])} km/h`],
    [/^(\d+) Bft$/, (m) => `${m[1]} Bft`],
    [/^(N|NNO|NO|ONO|O|OZO|ZO|ZZO|Z|ZZW|ZW|WZW|W|WNW|NW|NNW) (\d+) Bft$/, (m) => `${RICHTING_KORT[m[1]]} ${m[2]} Bft`],
    /* Grafiekvenster: "16:00 · bewolkt", "kans 16:00–17:00", "12 km/u WZW, 3 Bft". */
    [/^(\d{2}:\d{2}) · (.+)$/, (m) => weer(m[2]) && `${m[1]} · ${weer(m[2])}`],
    [/^kans (\d{2}:\d{2})–(\d{2}:\d{2})$/, (m) => `chance ${m[1]}–${m[2]}`],
    /* Dagcontext in de tooltip en bij de grafiekschuif: "morgen 00:00", "wo 14:00". */
    [/^(morgen|gisteren|ma|di|wo|do|vr|za|zo) (\d{2}:\d{2})$/, (m) => `${dagContext(m[1])} ${m[2]}`],
    /* Verdiepingspagina's maan/nachtzicht/park (audit 15 oktober). */
    [/^(Nieuwe maan|Wassende sikkel|Eerste kwartier|Wassende maan|Volle maan|Afnemende maan|Laatste kwartier|Afnemende sikkel), (\d+)% verlicht$/, (m) => `${hoofd(MAANFASE[m[1].toLowerCase()])}, ${m[2]}% illuminated`],
    [/^(Nieuwe maan|Wassende sikkel|Eerste kwartier|Wassende maan|Volle maan|Afnemende maan|Laatste kwartier|Afnemende sikkel), (\d+)% verlicht · (.+)$/, (m, hulp) => { const r = opOnder(m[3]) || hulp.t(m[3]); return r && `${hoofd(MAANFASE[m[1].toLowerCase()])}, ${m[2]}% illuminated · ${r}`; }],
    [/^((?:op|onder) \d{2}:\d{2})((?: · (?:op|onder) \d{2}:\d{2})*)$/, (m) => opOnder(m[0])],
    [/^(Nieuwe maan|Eerste kwartier|Volle maan|Laatste kwartier) (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december), (\d{2}:\d{2})$/,
      (m) => `${hoofd(MAANFASE[m[1].toLowerCase()])} ${dagVol(m[2])} ${m[3]} ${maand(m[4])}, ${m[5]}`],
    [/^(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december), (\d{2}:\d{2})$/,
      (m) => `${dagVol(m[1])} ${m[2]} ${maand(m[3])}, ${m[4]}`],
    [/^Vandaag in ([^:]+): ((?:Maanopkomst|Maanondergang) \d{2}:\d{2}(?:, (?:Maanopkomst|Maanondergang) \d{2}:\d{2})?)\.$/, (m) => `Today in ${m[1]}: ${m[2].split(", ").map(x => x.replace(/^Maanopkomst /, "moonrise ").replace(/^Maanondergang /, "moonset ")).join(", ")}.`],
    [/^Vandaag in ([^:]+): ((?:op|onder) \d{2}:\d{2}(?:, (?:op|onder) \d{2}:\d{2})?)\.$/, (m) => `Today in ${m[1]}: ${m[2].split(", ").map(x => x.replace(/^op /, "moonrise ").replace(/^onder /, "moonset ")).join(", ")}.`],
    [/^Vandaag komt de maan in ([^.]+) niet op of niet onder\.$/, (m) => `Today the moon does not rise or set in ${m[1]}.`],
    /* M1: datum en plaats boven het antwoord, en de tijden met een expliciet ontbrekende opkomst of ondergang. */
    [/^Berekend voor (.+)$/, (m) => `Calculated for ${m[1]}`],
    [/^Vandaag, (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) (\d{1,2}) (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december), in (.+)$/,
      (m) => `Today, ${dagVol(m[1])} ${m[2]} ${maand(m[3])}, in ${m[4]}`],
    [/^(?:(?:Maanopkomst|Maanondergang) \d{2}:\d{2}|geen maanopkomst vandaag|geen maanondergang vandaag)(?:[ \u00a0]· (?:(?:Maanopkomst|Maanondergang) \d{2}:\d{2}|geen maanopkomst vandaag|geen maanondergang vandaag))*$/,
      (m) => m[0].split(/[ \u00a0]· /).map(x => x.replace(/^Maanopkomst /, "Moonrise ").replace(/^Maanondergang /, "Moonset ").replace(/^geen maanopkomst vandaag$/, "no moonrise today").replace(/^geen maanondergang vandaag$/, "no moonset today")).join("\u00a0· ")],
    [/^(Berekende t|T)ijden in (Nederlandse tijd|plaatselijke tijd van [^.]+)\.$/, (m) => `${m[1] === "T" ? "Times are" : "Calculated times are"} in ${m[2] === "Nederlandse tijd" ? "Dutch time" : "local time in " + m[2].slice("plaatselijke tijd van ".length)}.`],
    [/^plaatselijke tijd van (.+)$/, (m) => `local time in ${m[1]}`],
    [/^Op- en ondergang gelden voor ([^;.]+)(; de tijden kunnen per plaats en datum verschillen)?\.$/, (m) => `Moonrise and moonset are for ${m[1]}${m[2] ? "; times may differ by location and date" : ""}.`],
    [/^De maan staat getekend zoals je hem vanuit ([^:]+) ziet: nu, of anders op het eerstvolgende moment dat hij in het donker boven de horizon staat\.$/,
      (m) => `The moon is drawn as you see it from ${m[1]}: now, or otherwise at the next moment it is above the horizon in the dark.`],
    [/^Lichtvervuiling (laag|matig|hoog|laag tot matig|matig tot hoog)$/, (m) => `Light pollution ${LICHTKLASSE[m[1]]}`],
    [/^Lichtvervuiling: (laag|matig|hoog|laag tot matig|matig tot hoog) \(geschat\)\.$/, (m) => `Light pollution: ${LICHTKLASSE[m[1]]} (estimated).`],
    [/^Sterren kijken in (Nationaal Park [^|]+|[^|]+ Nationaal Park)$/, (m) => `Stargazing in ${parkEn(m[1])}`],
    [/^Sterren kijken in (Nationaal Park [^|]+|[^|]+ Nationaal Park) \| watishetweer\.nl$/, (m) => `Stargazing in ${parkEn(m[1])} | watishetweer.nl`],
    [/^Kun je vannacht sterren zien in (Nationaal Park [^?]+|[^?]+ Nationaal Park)\?$/, (m) => `Can you see the stars in ${parkEn(m[1])} tonight?`],
    [/^gemiddeld (\d+%|\d+\+? km|\d+,\d km|onbekend)$/, (m) => `average ${m[1] === "onbekend" ? "unknown" : m[1].replace(",", ".")}`],
    [/^Bewolking per uur, (\d{2}:\d{2}) tot (\d{2}:\d{2})$/, (m) => `Cloud cover per hour, ${m[1]} to ${m[2]}`],
    [/^(\d{2}:\d{2}): (?:(\d+%) bewolking|bewolking onbekend)(, maan op)?$/, (m) => `${m[1]}: ${m[2] ? m[2] + " cloud cover" : "cloud cover unknown"}${m[3] ? ", moon up" : ""}`],
    /* Nachtzicht: "Lichtvervuiling in Vlieland: laag tot matig (geschat)." of "…hier: …" */
    [/^Lichtvervuiling (?:in (.+)|hier): (laag|matig|hoog|laag tot matig|matig tot hoog) \(geschat\)\.$/, (m) => `Light pollution ${m[1] ? "in " + plaats(m[1]) : "here"}: ${({ laag: "low", matig: "moderate", hoog: "high", "laag tot matig": "low to moderate", "matig tot hoog": "moderate to high" })[m[2]]} (estimated).`],
    [/^(\d{2}:\d{2}, )?neerslagkans (\d+%)(?:, verwacht (.+))?$/, (m) => `${m[1] || ""}${m[2]} chance of precipitation${m[3] ? ", " + m[3].replace(/(\d),(\d)/g, "$1.$2") + " expected" : ""}`],
    /* Mobiele detailkaart: windkracht ("19 km/u · 3 Bft"); de kompasrichting staat los ("WZW") en volgt het patroon van de losse richting. */
    [/^(\d+) km\/u · (\d+) Bft$/, (m) => `${m[1]} km/h · ${m[2]} Bft`],
    [/^(\d+) km\/u(?: (N|NNO|NO|ONO|O|OZO|ZO|ZZO|Z|ZZW|ZW|WZW|W|WNW|NW|NNW))?, (\d+) Bft$/, (m) => `${m[1]} km/h${m[2] ? " " + RICHTING_KORT[m[2]] : ""}, ${m[3]} Bft`],
    [/^(Zwakke|Matige|Vrij krachtige|Krachtige|Harde|Stormachtige) wind uit het ([a-z]+) \((\d+) Bft\)\.$/, (m) => richting(m[2]) && `${alsNl("X", windNaam(m[1].toLowerCase() + " wind", m[3]))} from the ${richting(m[2])} (${m[3]} Bft).`],
    [/^(Storm|Zware storm|Zeer zware storm|Orkaan) uit het ([a-z]+) \((\d+) Bft\)\.$/, (m) => richting(m[2]) && `${alsNl("X", WINDKRACHT[m[1].toLowerCase()])} from the ${richting(m[2])} (${m[3]} Bft).`],
    [/^Windstil\.$/, () => "Calm."],
    /* Windtegel zonder bekende richting: "Zwakke wind (2 Bft). Windrichting niet beschikbaar." */
    [/^(Zwakke|Matige|Vrij krachtige|Krachtige|Harde|Stormachtige) wind \((\d+) Bft\)\.$/, (m) => `${alsNl("X", windNaam(m[1].toLowerCase() + " wind", m[2]))} (${m[2]} Bft).`],
    [/^(Storm|Zware storm|Zeer zware storm|Orkaan) \((\d+) Bft\)\.$/, (m) => `${alsNl("X", WINDKRACHT[m[1].toLowerCase()])} (${m[2]} Bft).`],
    [/^De wind komt uit het ([a-z]+)\.$/, (m) => richting(m[1]) && `The wind is from the ${richting(m[1])}.`],
    [/^De wind komt uit het ([a-z]+) en draait naar het ([a-z]+)\.$/, (m) => richting(m[1]) && richting(m[2]) && `The wind is ${richting(m[1])}erly, becoming ${richting(m[2])}erly.`],
    [/^In de komende (\d+) uur is de wind het sterkst, met (\d+) Bft \(([a-z ]+)\)\.$/, (m) => WINDKRACHT[m[3]] && `Over the next ${m[1]} hours, the wind peaks at ${m[2]} Bft (${windNaam(m[3], m[2])}).`],
    [new RegExp(`^Windstoten kunnen (vandaag|morgen) tussen ${T} en ${T} oplopen tot (\\d+) km/u\\.$`), (m) => `Gusts may reach ${m[4]} km/h ${vandaagMorgen(m[1])} between ${m[2]} and ${m[3]}.`],
    /* Windpiek in de briefing (apply-final-presentation-consistency): "Morgen
       rond 05:00 is de wind het sterkst, met 4 Bft (matige wind)." en de
       windstoten daarna, met of zonder dagwoord ("Windstoten kunnen tussen
       14:00 en 15:00 …" hoort dan bij de dag van de windpiek). */
    [new RegExp(`^(Vandaag|Morgen|Op (?:maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)) rond ${T} is de wind het sterkst, met (\\d+) Bft \\(([a-z ]+)\\)\\.$`),
      (m) => WINDKRACHT[m[4]] && `${dagKop(m[1])}, the wind will be strongest at around ${m[2]}, reaching ${m[3]} Bft (${windNaam(m[4], m[3])}).`],
    [new RegExp(`^Windstoten kunnen tussen ${T} en ${T} oplopen tot (\\d+) km/u\\.$`), (m) => `Gusts may reach ${m[3]} km/h between ${m[1]} and ${m[2]}.`],
    [new RegExp(`^Windstoten kunnen op (maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag) tussen ${T} en ${T} oplopen tot (\\d+) km/u\\.$`), (m) => `Gusts may reach ${m[4]} km/h on ${dagVol(m[1])} between ${m[2]} and ${m[3]}.`],
    [new RegExp(`^De hoogste windstoot (werd|wordt) (vandaag|morgen|gisteren) tussen ${T} en ${T} (?:verwacht, )?(?:met )?(?:ongeveer )?(\\d+) km/u\\.$`), (m) => `The strongest gust ${m[1] === "werd" ? "was" : "is expected"} ${vandaagMorgen(m[2])} between ${m[3]} and ${m[4]}, at about ${m[5]} km/h.`],

    /* Tegels en uurdetails */
    [/^Bewolking (\d+)%$/, (m) => `Cloud cover ${m[1]}%`],
    [/^(\d+)% kans$/, (m) => `${m[1]}% chance`],
    [/^<(\d+)%$/, (m) => `<${m[1]}%`],
    [/^Grafiekgegevens, (\d+) tijdstippen$/, (m) => `Chart data, ${m[1]} points in time`],
    [/^Toon komende (\d+) uur vanaf nu$/, (m) => `Show the next ${m[1]} hours from now`],
    [/^Temperatuur komende (\d+) uur$/, (m) => `Temperature next ${m[1]} hours`],
    [/^De komende (\d+) uur$/, (m) => `The next ${m[1]} hours`],
    [/^Weer per uur in (.+)$/, (m) => `Hourly weather in ${plaats(m[1])}`],
    [/^Komende (\d+) uur$/, (m) => `Next ${m[1]} hours`],
    [new RegExp(`^${T}, ${G} graden, (\\d+) procent neerslagkans$`), (m) => `${m[1]}, ${graden(m[2])}, ${m[3]} per cent chance of precipitation`],
    [new RegExp(`^(morgen|gisteren|ma|di|wo|do|vr|za|zo) ${T}, ${G} graden, (\\d+) procent neerslagkans$`), (m) => `${dagContext(m[1]).toLowerCase()} ${m[2]}, ${graden(m[3])}, ${m[4]} per cent chance of precipitation`],
    [new RegExp(`^(morgen|gisteren|ma|di|wo|do|vr|za|zo) ${T}, ${G} graad, (\\d+) procent neerslagkans$`), (m) => `${dagContext(m[1]).toLowerCase()} ${m[2]}, ${graden(m[3])}, ${m[4]} per cent chance of precipitation`],
    [new RegExp(`^${T}, ${G} graad, (\\d+) procent neerslagkans$`), (m) => `${m[1]}, ${graden(m[2])}, ${m[3]} per cent chance of precipitation`],
    [/^Komend uur: (\d+)% kans\.$/, (m) => `Next hour: ${m[1]}% chance.`],
    [/^Komend uur: [Dd]roog\.$/, () => "Next hour: dry."],
    /* Neerslagtegel: tegenstrijdige of KNMI-toestanden met een hoeveelheid (zie neerslagTegelInhoud). */
    [new RegExp(`^Komend uur: (Onzeker|Neerslag) · ${G} mm\\.$`), (m) => `Next hour: ${m[1] === "Onzeker" ? "uncertain" : "precipitation"} · ${getal(m[2])} mm.`],
    [/^Komend uur: <0,1 mm\.$/, () => "Next hour: <0.1 mm."],
    /* De app plakt soms een al vertaalde waarde achter "Komend uur:". */
    [/^Komend uur: (.+)\.$/, (m, h) => { const binnen = h.t(m[1]) ?? (h.alEngels(m[1]) ? m[1] : null); return binnen == null ? null : `Next hour: ${binnen.charAt(0).toLowerCase() + binnen.slice(1)}.`; }],
    [new RegExp(`^Komend uur: (\\d+)% · ${G} mm\\. Eerst de neerslagkans, daarna het verwachte totaal in het komende uur\\.$`), (m) => `Next hour: ${m[1]}% · ${getal(m[2])} mm. First the chance of precipitation, then the expected total for the next hour.`],
    [new RegExp(`^Komend uur: (\\d+)% · ${G} mm\\.$`), (m) => `Next hour: ${m[1]}% · ${getal(m[2])} mm.`],
    [/^Komend uur is de neerslagkans (\d+)%\.$/, (m) => `The chance of precipitation in the next hour is ${m[1]}%.`],
    [new RegExp(`^Hoogste neerslagkans in één uur (\\d+) procent; ${G} mm$`), (m) => `Highest hourly chance of precipitation ${m[1]} per cent; ${getal(m[2])} mm`],
    [/^(\d+(?:[,.]\d+)?) mm$/, (m) => `${getal(m[1])} mm`],
    [/^(\d+)% is de hoogste neerslagkans in één uur in de resterende uren van vandaag\.$/, (m) => `${m[1]}% is the highest hourly chance of precipitation in the remaining hours of today.`],
    [new RegExp(`^(\\d+)% is de hoogste neerslagkans in één uur op ${D} (\\d{1,2})(?: (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec))?\\.$`), (m) => `${m[1]}% is the highest hourly chance of precipitation on ${dagKort(m[2])} ${m[3]}${m[4] ? " " + maand(m[4]) : ""}.`],
    [new RegExp(`^Neerslag vandaag vanaf nu: (\\d+) procent; ${G} millimeter\\. Minimum en maximum gelden voor de volledige kalenderdag\\.$`), (m) => `Highest hourly chance of precipitation for the rest of today: ${m[1]} per cent; ${getal(m[2])} millimetres. Minimum and maximum apply to the full calendar day.`],
    [new RegExp(`^Voor vandaag is ${G} uur zon berekend\\.$`), (m) => `${getal(m[1])} ${meervoud(m[1], "hour", "hours")} of sunshine ${meervoud(m[1], "is", "are")} forecast for today.`],
    [new RegExp(`^Verwachte UV-piek (lag )?rond ${T} · (laag|matig|hoog|zeer hoog|extreem)\\.$`), (m) => `Expected UV peak ${m[1] ? "was " : ""}around ${m[2]} · ${UV[m[3]]}.`],
    [new RegExp(`^Verwachte UV-piek vandaag: ${G} \\((laag|matig|hoog|zeer hoog|extreem)\\)(\\.?)$`), (m) => `Expected UV peak today: ${getal(m[1])} (${UV[m[2]]})${m[3]}`],
    [/^Gegevens opgehaald om (\d{1,2}:\d{2}) · minder dan 1 min geleden( · reservebron (?:Visual Crossing|WeatherAPI))?$/, (m) => `Loaded at ${m[1]} · less than a minute ago${bronEn(m[2])}`],
    [/^Gegevens opgehaald om (\d{1,2}:\d{2}) · (\d+) min geleden( · reservebron (?:Visual Crossing|WeatherAPI))?$/, (m) => `Loaded at ${m[1]} · ${m[2]} min ago${bronEn(m[3])}`],
    [/^(<?\d+) ?korrels?\/m³$/, (m) => `${m[1]} grains/m³`],
    [/^Gemiddeld zicht: (\d+)\+ km$/, (m) => `Average visibility: ${m[1]}+ km`],
    [new RegExp(`^Gemiddeld zicht: ${G} km$`), (m) => `Average visibility: ${getal(m[1])} km`],
    [new RegExp(`^(Slecht|Beperkt) zicht: ${G} km\\.$`), (m) => `${m[1] === "Slecht" ? "Poor" : "Reduced"} visibility: ${getal(m[2])} km.`],
    [/^(Maanondergang|Maanopkomst) om (\d{1,2}:\d{2})\.$/, (m) => `${m[1] === "Maanondergang" ? "Moonset" : "Moonrise"} at ${m[2]}.`],
    /* Nacht waarin de maan eerst onder- en daarna weer opgaat (of vaker). */
    [/^Maan: (maan (?:op|onder) \d{1,2}:\d{2}(?: · maan (?:op|onder) \d{1,2}:\d{2})+)$/, (m) => "Moon: " + m[1].replace(/maan op/g, "moonrise").replace(/maan onder/g, "moonset")],
    [/^(nieuwe maan|wassende sikkel|eerste kwartier|wassende maan|volle maan|afnemende maan|laatste kwartier|afnemende sikkel), (\d+) procent verlicht$/, (m) => `${MAANFASE[m[1]]}, ${m[2]} per cent illuminated`],
    [/^Beste periode: (\d{1,2}:\d{2})–(\d{1,2}:\d{2})\.$/, (m) => `Best period: ${m[1]}–${m[2]}.`],
    [/^Beste periode: nu tot (\d{1,2}:\d{2})\.$/, (m) => `Best period: now until ${m[1]}.`],
    /* Korte venstertekst in het Nachtzicht-overzicht (kortVenster in scripts/nachtzicht-runtime.js). */
    [/^nu tot (\d{1,2}:\d{2})$/, (m) => `now until ${m[1]}`],
    [/^geen \((.+)\)$/, (m) => { const r = m[1] === "onvoldoende data" ? "insufficient data" : m[1] === "korter dan twee uur" ? "shorter than two hours" : oorzaken(m[1]); return r && `none (${r})`; }],
    /* Ophaalmoment van de verwachting op de Nachtzicht-pagina's (verversingsbeleid in nachtzicht-runtime.js). */
    [/^Verwachting van (\d{2}:\d{2})\.( Verversen lukt nu niet\.)?$/, (m) => `Forecast from ${m[1]}.${m[2] ? " Refreshing is not working right now." : ""}`],
    /* Direct antwoord boven het Nachtzicht-overzicht (antwoordHtml in scripts/nachtzicht-runtime.js); parkennamen blijven staan. */
    [/^Vannacht is er in (\d+) van de (\d+) parken een gunstig kijkvenster\.$/, (m) => `Tonight there is a favourable viewing window in ${m[1]} of ${m[2]} parks.`],
    [/^Het best \((\d+)\/10\): (.+)\.$/, (m) => `Best (${m[1]}/10): ${parkenEn(m[2])}.`],
    [/^Elders beperkend: (.+)\.$/, (m) => { const r = oorzaken(m[1]); return r && `Limiting elsewhere: ${r}.`; }],
    [/^Vannacht is er geen gunstig kijkvenster gevonden\.$/, () => "Tonight no favourable viewing window was found."],
    [/^Hoogste indicatie: (\d+)\/10 \(([^)]+)\) in (.+)\.$/, (m) => { const o = ZICHTSCORE[m[2].toLowerCase()]; return o && `Highest rating: ${m[1]}/10 (${o}) in ${parkenEn(m[3])}.`; }],
    [/^Beperkend: (.+)\.$/, (m) => { const r = oorzaken(m[1]); return r && `Limiting: ${r}.`; }],
    [/^Details van (.+)$/, (m) => `Details for ${m[1]}`],
    [/^Beperkend in de meeste parken: (.+)\.$/, (m) => { const r = oorzaken(m[1]); return r && `Limiting in most parks: ${r}.`; }],
    [/^Voor (\d+) (park|parken) ontbreken gegevens\.$/, (m) => `No data for ${m[1]} ${m[1] === "1" ? "park" : "parks"}.`],
    [/^Geen gunstig kijkvenster door (.+)\.$/, (m) => { const r = oorzaken(m[1]); return r && `No favourable viewing window because of ${r}.`; }],
    [/^Matige omstandigheden, maar door (.+) geen gunstig kijkvenster\.$/, (m) => { const r = oorzaken(m[1]); return r && `Moderate conditions, but no favourable viewing window because of ${r}.`; }],

    /* Kans op weer, dagdelen */
    /* Korte dagomschrijvingen (Zeven dagen, tegels): natuurlijk en ongeveer zo
       lang als het Nederlands, zodat ze niet worden afgekapt. */
    [/^(Zeer kleine|Kleine|Grote|Zeer grote) kans op (.+?)(?: (in de (?:vroege ochtend|ochtend|middag|avond|nacht)))?\.?$/, (m) => {
      const w = WEER[m[2].toLowerCase()];
      if (!w) return null;
      const punt = /\.$/.test(m[0]) ? "." : "";
      const deel = m[3] ? " " + DAGDEEL[m[3]] : "";
      const kans = m[1].toLowerCase();
      const zin = kans === "grote" ? `${alsNl("X", w)} likely${deel}` : kans === "zeer grote" ? `${alsNl("X", w)} very likely${deel}` : `${alsNl("X", KANS[kans])} chance of ${w}${deel}`;
      return zin + punt;
    }],
    [/^(Regen|Neerslag|Onweer) mogelijk (in de (?:vroege ochtend|ochtend|middag|avond|nacht))$/, (m) => `${alsNl("X", WEER[m[1].toLowerCase()])} possible ${DAGDEEL[m[2]]}`],

    /* Weer nu (deelkaart, samenvattingen) */
    [/^Weer in (.+) vandaag$/, (m) => `Weather in ${plaats(m[1])} today`],
    [/^Weer in (.+)$/, (m) => `Weather in ${plaats(m[1])}`],
    [/^Klimaat in (.+)$/, (m) => `Climate in ${m[1]}`],
    [/^Weer (.+) vandaag en per uur \| watishetweer\.nl$/, (m) => `${plaats(m[1])} weather today and by the hour | watishetweer.nl`],
    [/^Weer (.+) vandaag, morgen en per uur$/, (m) => `${plaats(m[1])} weather today, tomorrow and by the hour`],
    [/^Deel het weer voor (.+)$/, (m) => `Share the weather for ${plaats(m[1])}`],
    [/^\+ (.+) bewaren$/, (m) => `+ Save ${plaats(m[1])}`],
    [/^Weer voor (.+) ophalen…$/, (m) => `Fetching the weather for ${plaats(m[1])}…`],
    [/^(.+) · watishetweer\.nl$/, (m) => `${m[1]} · watishetweer.nl`],
    [/^Gemiddelden (\d{4})–(\d{4}), KNMI-station (.+?)(?: \((\d+) km\))?\.$/, (m) => `Averages ${m[1]}–${m[2]}, KNMI station ${m[3]}${m[4] ? ` (${m[4]} km)` : ""}.`],
    [/^In (.+) is (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) met gemiddeld (−?-?\d+) °C overdag de warmste maand; in (januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december) is het 's nachts gemiddeld (−?-?\d+) °C\.$/,
      (m) => `In ${m[1]}, ${maand(m[2])} is the warmest month, with an average daytime high of ${getal(m[3])} °C; in ${maand(m[4])}, the average night-time low is ${getal(m[5])} °C.`],
    [/^Per jaar valt er ongeveer ([\d.]+) mm neerslag en schijnt de zon zo'n ([\d.]+) uur\.$/, (m) => `Each year brings about ${getal(m[1])} mm of precipitation and roughly ${getal(m[2])} hours of sunshine.`],
    [/^Bekijk het weer in (.+?) per uur voor vandaag en morgen, met neerslag in de komende uren en de 7-daagse verwachting\.$/, (m) => `See the hourly weather in ${plaats(m[1])} for today and tomorrow, with precipitation over the coming hours and the 7-day forecast.`],
    [/^([^.]+) ligt in de provincie ([^.]+)\.$/, (m) => `${plaats(m[1])} is in the province of ${PROVINCIE[m[2]] || m[2]}.`],
    [/^Alle tijden volgen de lokale tijd van de gekozen plaats\.$/, () => "All times are local to the chosen place."],

    /* Briefing: neerslag nu en straks */
    [new RegExp(`^Er valt nu neerslag: ${G} mm/u\\.$`), (m) => `Precipitation is falling now: ${getal(m[1])} mm/h.`],
    [new RegExp(`^Rond ${T} wordt het naar verwachting droog\\.$`), (m) => `It is expected to turn dry around ${m[1]}.`],
    [new RegExp(`^Rond ${T} wordt het droog\\.$`), (m) => `It will turn dry around ${m[1]}.`],
    [new RegExp(`^Er valt nu neerslag\\. Rond ${T} wordt het naar verwachting droog\\.$`), (m) => `There is precipitation now. It is expected to turn dry around ${m[1]}.`],
    [new RegExp(`^In de komende twee uur wordt daarna ongeveer ${G} mm verwacht\\.$`), (m) => `About ${getal(m[1])} mm is expected over the next two hours.`],
    [new RegExp(`^Vanaf ongeveer ${T} wordt neerslag verwacht\\.$`), (m) => `Precipitation is expected from about ${m[1]}.`],
    [new RegExp(`^Verwachte hoeveelheid: ongeveer ${G} mm\\.$`), (m) => `Expected amount: about ${getal(m[1])} mm.`],
    [new RegExp(`^In totaal ongeveer ${G} mm\\.$`), (m) => `About ${getal(m[1])} mm in total.`],
    [/^Het is nu droog\.$/, () => "It is dry now."],
    [/^De kans op (.+) in de komende twee uur is zeer klein \(hoogste uurkans (\d+)%\)\.$/, (m) => { const w = WEER[m[1].toLowerCase()]; return w && `The chance of ${w} in the next two hours is very low (highest hourly chance ${m[2]}%).`; }],
    [/^(.+) (?:is|zijn) mogelijk in de komende twee uur \(hoogste uurkans (\d+)%\)\.$/, (m) => { const w = WEER[m[1].toLowerCase()]; return w && `${w.charAt(0).toUpperCase() + w.slice(1)} ${isAre(w)} possible in the next two hours (highest hourly chance ${m[2]}%).`; }],
    [/^Er is een (zeer kleine|kleine|grote|zeer grote) kans op neerslag in de komende twee uur \(hoogste uurkans (\d+)%\)\.$/, (m) => `There is a ${KANS[m[1]]} chance of precipitation in the next two hours (highest hourly chance ${m[2]}%).`],
    [/^De komende twee uur is er een (grote|zeer grote) kans op neerslag, maar de (?:verwachte )?hoeveelheid is onzeker\.$/, (m) => `There is a ${KANS[m[1]]} chance of precipitation in the next two hours, but the amount is uncertain.`],
    [/^De komende twee uur is de kans op neerslag zeer groot, maar de (?:verwachte )?hoeveelheid is onzeker\.$/, () => "The chance of precipitation in the next two hours is very high, but the amount is uncertain."],
    [/^Volgens het weermodel valt er nu (.+)\.$/, (m) => { const w = WEER[m[1].toLowerCase()]; return w && (/thunder/.test(w) ? `According to the weather model, there ${isAre(w)} ${w} now.` : `According to the weather model, ${w} ${isAre(w)} falling now.`); }],

    /* Briefing: temperatuur */
    [new RegExp(`^Het verwachte maximum ligt (vandaag|morgen) rond ${T} op ${G} (graden|graad)\\.$`), (m) => `${m[1] === "morgen" ? "Tomorrow" : "Today"}'s forecast high is ${graden(m[3])} at around ${m[2]}.`],
    /* Het uur van het maximum is voorbij; de waarde blijft een modelwaarde, dus ook in het Engels aan de verwachting toegeschreven. */
    [new RegExp(`^Volgens de verwachting was het vandaag rond ${T} het warmst, met ${G} (graden|graad)\\.$`), (m) => `According to the forecast, today's high was ${graden(m[2])}, reached at around ${m[1]}.`],
    [new RegExp(`^Het verwachte maximum voor morgen is ${G} (graden|graad)\\.$`), (m) => `The forecast high for tomorrow is ${graden(m[1])}.`],
    /* Regen van morgen in de avondsamenvatting (briefing-copy-owner.js). */
    [new RegExp(`^Tussen (\\d{1,2}:\\d{2}) en (\\d{1,2}:\\d{2}) wordt morgen (regen|sneeuw|neerslag) verwacht \\(ongeveer ${G} mm\\)\\.$`), (m) => `${{ regen: "Rain", sneeuw: "Snow", neerslag: "Precipitation" }[m[3]]} is expected tomorrow between ${m[1]} and ${m[2]} (about ${getal(m[4])} mm).`],
    [new RegExp(`^Tussen (\\d{1,2}:\\d{2}) en (\\d{1,2}:\\d{2}) kan morgen (regen|sneeuw|neerslag) vallen \\(ongeveer ${G} mm\\)\\.$`), (m) => `Tomorrow, ${{ regen: "rain", sneeuw: "snow", neerslag: "precipitation" }[m[3]]} may fall between ${m[1]} and ${m[2]} (about ${getal(m[4])} mm).`],
    [new RegExp(`^De maximumtemperatuur van vandaag ligt rond ${G} (graden|graad)\\.$`), (m) => `Today's high is around ${graden(m[1])}.`],
    [new RegExp(`^Morgen wordt het ongeveer ${G} (graden|graad)\\.$`), (m) => `Tomorrow it will be about ${graden(m[1])}.`],
    [new RegExp(`^Vannacht koelt het af naar ongeveer ${G} (graden|graad)\\.$`), (m) => `Tonight it cools to about ${graden(m[1])}.`],
    [new RegExp(`^Vannacht daalt de temperatuur naar ongeveer ${G} (graden|graad)\\.$`), (m) => `Tonight the temperature falls to about ${graden(m[1])}.`],
    [new RegExp(`^Vannacht loopt de temperatuur op naar ongeveer ${G} (graden|graad)\\.$`), (m) => `Tonight the temperature rises to about ${graden(m[1])}.`],
    [new RegExp(`^Vannacht blijft de temperatuur rond ${G} (graden|graad)\\.$`), (m) => `Tonight the temperature stays around ${graden(m[1])}.`],
    [new RegExp(`^De minimumtemperatuur vannacht ligt rond ${G} (graden|graad)\\.$`), (m) => `Tonight's low is around ${graden(m[1])}.`],
    [new RegExp(`^De temperatuur blijft tot rond ${T} ongeveer ${G} (graden|graad)\\.$`), (m) => `The temperature stays at about ${graden(m[2])} until around ${m[1]}.`],
    [new RegExp(`^De temperatuur blijft de komende uren rond ${G} (graden|graad)\\.$`), (m) => `The temperature stays around ${graden(m[1])} over the coming hours.`],

    /* Waarschuwingen */
    [/^Code (geel|oranje|rood): (.+)$/, (m) => { const w = WAARSCHUWING[m[2].toLowerCase()]; return w && `${({ geel: "Yellow", oranje: "Orange", rood: "Red" })[m[1]]} warning for ${w}`; }],
    [/^Officiële weerwaarschuwing(?: \((geel|oranje|rood)\))?:$/, (m) => `Official${m[1] ? ` ${({ geel: "yellow", oranje: "orange", rood: "red" })[m[1]]}` : ""} weather warning:`],
    /* Kop van een Amerikaanse melding zonder eigen Nederlandse titel als er meer van zulke meldingen zijn: de
       officiële Engelse titel van de weerdienst staat erbij en blijft letterlijk (zonder punt, dus geen briefingzin). */
    [/^Officiële weerwaarschuwing: ([A-Za-z][A-Za-z '\/-]+)$/, (m) => `Official weather warning: ${m[1]}`],
    [/^\+ (\d+) andere waarschuwingen$/, (m) => `+ ${m[1]} other warnings`],
    [/^Officiële titel:$/, () => "Official title:"],
    [/^Uitleg van watishetweer\.nl:$/, () => "Explanation from watishetweer.nl:"],
    [/^Officiële titel: (.+?)[.·]? ?·? Bron: (.+?)\.?$/, (m) => `Official title: ${m[1]} · Source: ${m[2]}`],
    /* Compacte waarschuwingkaart: reikwijdte en bron als losse zinnen in de metaregel. */
    [/^Gebied: (.+)\.$/, (m) => `Area: ${m[1]}.`],
    [/^Bron: (.+)\.$/, (m) => `Source: ${m[1]}.`],
    [/^Volledige officiële tekst van (.+)$/, (m) => `Full official text from ${m[1]}`],
    /* Statusregel bovenaan (optie 1, 30 november 2026). */
    [/^Code (geel|oranje|rood)$/, (m) => `Code ${({ geel: "yellow", oranje: "orange", rood: "red" })[m[1]]}`],
    [/^(\d+) officiële waarschuwing(en)?(?:: (.+))?\.$/, (m) => {
      const soorten = m[3] ? m[3].replace(/ en (\d+) (ander type|andere types)$/, (_, n, t) => `|${n}|${t === "ander type" ? "1" : "n"}`) : "";
      const [lijst, rest, enkel] = soorten.split("|");
      const namen = lijst ? lijst.split(", ").map((x) => WAARSCHUWING[x.toLowerCase()] || x) : [];
      const meer = rest ? ` and ${rest} other type${enkel === "1" ? "" : "s"}` : "";
      return `${m[1]} official warning${m[2] ? "s" : ""}${namen.length ? `: ${namen.join(", ")}${meer}` : ""}.`;
    }],
    [new RegExp(`^Vanaf (${BEGINTIJD}): (?:code (geel|oranje|rood) voor )?(.+?)(?: \\(en nog (\\d+) aangekondigd\\))?\\.$`), (m) =>
      `From ${begintijd(m[1])}: ${m[2] ? `${({ geel: "yellow", oranje: "orange", rood: "red" })[m[2]]} warning for ` : ""}${WAARSCHUWING[m[3].toLowerCase()] || m[3]}${m[4] ? ` (and ${m[4]} more announced)` : ""}.`],
    [/^Nog niet van kracht\.$/, () => "Not yet in effect."],
    [new RegExp(`^Gaat in: (${BEGINTIJD})\\.$`), (m) => `Starts: ${begintijd(m[1])}.`],
    [new RegExp(`^Nog niet van kracht\\. Gaat in: (${BEGINTIJD})\\.$`), (m) => `Not yet in effect. Starts: ${begintijd(m[1])}.`],
    [/^Mogelijk niet compleet\.$/, () => "May be incomplete."],
    [/^Deze lijst is mogelijk niet compleet: we konden niet alle officiële waarschuwingen controleren\.$/, () => "This list may be incomplete: we could not check all official warnings."],
    [/^Kijk voor de zekerheid op knmi\.nl\.$/, () => "Check knmi.nl to be sure."],
    [/^Bekijk de waarschuwing$/, () => "View the warning"],
    [/^Bekijk de waarschuwingen$/, () => "View the warnings"],
    [/^Geldig tot (morgen |vandaag )?(\d{1,2}:\d{2})\.$/, (m) => `Valid until ${m[1] ? vandaagMorgen(m[1].trim()) + " " : ""}${m[2]}.`],
    /* Een einde na morgen toont de app als "za 25 jul, 22:00" (nl-NL, korte weekdag en maand). Zonder dit patroon bleef de hele alinea Nederlands. */
    [/^Geldig tot (ma|di|wo|do|vr|za|zo) (\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec), (\d{1,2}:\d{2})\.$/, (m) => `Valid until ${dagKort(m[1])} ${m[2]} ${maand(m[3])}, ${m[4]}.`],
    [/^Zware windstoten tot (\d+) km\/u\.$/, (m) => `Severe gusts up to ${m[1]} km/h.`],
    [/^Lokaal zware onweersbuien met hagel\.$/, () => "Severe thunderstorms with hail in places."],
    [/^Zware windstoten in de verwachting \(tot (\d+) km\/u\)\.$/, (m) => `Severe gusts in the forecast (up to ${m[1]} km/h).`],
    [/^Zeer hoge UV-index in de verwachting \((\d+(?:,\d+)?)\)\.$/, (m) => `Very high UV index in the forecast (${getal(m[1])}).`],
    [/^Extreme UV-index in de verwachting \((\d+(?:,\d+)?)\)\.$/, (m) => `Extreme UV index in the forecast (${getal(m[1])}).`],
    [/^Luchtkwaliteit volgens het model is (zeer slecht|slecht|extreem slecht) \(Europese AQI (\d+)\)\.$/, (m) => `Modelled air quality is ${LUCHT[m[1]]} (European AQI ${m[2]}).`],
    [/^Luchtkwaliteit volgens het model is ongezond \(AQI VS (\d+)\)\.$/, (m) => `Modelled air quality is unhealthy (US AQI ${m[1]}).`],
    [/^De Amerikaanse weerdienst heeft voor deze locatie een (.+) uitgegeven\.$/, (m) => { const w = WAARSCHUWING[m[1].toLowerCase()]; return w && `The US National Weather Service has issued ${/^[aeiou]/i.test(w) ? "an" : "a"} ${w.toLowerCase()} for this location.`; }],
    [/^(Weinig|Matig veel|Veel|Zeer veel) (.+) verwacht voor dit uur\.$/, (m) => { const s = POLLENSOORT[m[2].toLowerCase()]; return s && `${alsNl("X", POLLENNIVEAU[m[1].toLowerCase()])} ${s} expected for this hour.`; }],

    /* Grafiekbeschrijving (schermlezer) */
    [/^Verloop van (\d{1,2}) ([a-z]+) (\d{4}) om (\d{1,2}:\d{2}) tot (\d{1,2}) ([a-z]+) (\d{4}) om (\d{1,2}:\d{2}), temperatuur tussen (−?-?\d+) en (−?-?\d+) (?:graad|graden), hoogste neerslagkans( in één uur op deze dag)? (\d+) procent\.$/,
      (m) => datum(m[1], m[2], m[3]) && datum(m[5], m[6], m[7]) && `Chart from ${datum(m[1], m[2], m[3])} at ${m[4]} to ${datum(m[5], m[6], m[7])} at ${m[8]}, temperature between ${getal(m[9])} and ${getal(m[10])} degrees, highest ${m[11] ? "hourly chance of precipitation on this day" : "chance of precipitation"} ${m[12]} per cent.`],
    [/^Neerslagperioden: (.+)\.$/, (m) => { const p = perioden(m[1]); return p && `Precipitation periods: ${p}.`; }],
    [/^Verwachte meetbare neerslag: (.+)\.$/, (m) => { const p = perioden(m[1]); return p && `Expected measurable precipitation: ${p}.`; }],

    /* Officiële waarschuwingen die niet aan de plaats te koppelen zijn (warning-render-state). */
    [/^In (.+?) (?:geldt nu (code .+)\. Aangekondigd|is aangekondigd): (code .+)\. Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen\.$/,
      (m) => { const l = landIn(m[1]), d = m[2] ? waarschuwingsDelen(m[2]) : "", s = waarschuwingsDelen(m[3]); return l && d !== null && s && `In ${l}: ${d ? d + ". Announced: " : "announced: "}${s}. We cannot yet tell whether this applies to this place.`; }],
    [/^In (.+?) geldt nu (code .+)\. Of dit ook voor deze plaats geldt, kunnen we nog niet bepalen\.$/,
      (m) => { const l = landIn(m[1]), d = waarschuwingsDelen(m[2]); return l && d && `In ${l}: ${d}. We cannot yet tell whether this applies to this place.`; }]
  ];

  /* Officiële waarschuwingen: titels (MeteoAlarm NL-teksten en NWS-vertalingen van de app). */
  const WAARSCHUWING = {
    "onweersbuien": "thunderstorms", "zware windstoten": "severe gusts", "windstoten": "gusts", "gladheid": "slippery roads",
    "hitte": "heat", "mist": "fog", "sneeuw": "snow", "regen": "rain", "zware regen": "heavy rain", "storm": "storm",
    "waakzaamheid voor overstromingen": "flood watch", "waarschuwing voor overstromingen": "flood warning",
    "waarschuwing voor plotselinge overstromingen": "flash flood warning", "waakzaamheid voor tornado's": "tornado watch",
    "waakzaamheid voor zwaar onweer": "severe thunderstorm watch", "waarschuwing voor zwaar onweer": "severe thunderstorm warning",
    "waarschuwing voor extreme hitte": "extreme heat warning", "waarschuwing voor hitte": "heat warning",
    "waarschuwing voor zeer harde wind": "high wind warning", "waarschuwing voor zwaar winterweer": "winter storm warning",
    "officiële waarschuwing": "official warning",
    "hitteadvies": "heat advisory", "mistadvies": "fog advisory", "windadvies": "wind advisory", "winterweeradvies": "winter weather advisory",
    "luchtkwaliteitsadvies": "air quality advisory", "luchtkwaliteitswaarschuwing": "air quality warning", "tornadowaarschuwing": "tornado warning",
    "melding over gevaarlijke stromingen (rip currents)": "rip current statement", "advies voor overstroming aan de kust": "coastal flood advisory",
    /* MeteoAlarm-koppen uit de officiële indeling ("Code geel: wind"). */
    "wind": "wind", "sneeuw en ijzel": "snow and ice", "onweer": "thunderstorms", "kou": "cold", "kustgevaar": "coastal hazards",
    "bosbrandgevaar": "forest fire danger", "lawinegevaar": "avalanche danger", "overstromingen": "flooding", "regen en overstromingen": "rain and flooding"
  };

  const parkenEn = s => s.replace(/^alle (\d+) parken$/, "all $1 parks");
  /* "neerslag, bewolking en maanlicht" → "precipitation, cloud and moonlight". */
  const OORZAAK = { "neerslag": "precipitation", "bewolking": "cloud", "maanlicht": "moonlight", "mist of zeer slecht zicht": "fog or very poor visibility", "wind": "wind", "vocht": "humidity", "zicht": "visibility", "beperkt zicht": "reduced visibility", "tijdelijk slechter zicht": "temporarily poorer visibility" };
  function oorzaken(s) {
    const delen = s.split(/, | en /);
    const en = delen.map(d => OORZAAK[d]);
    if (!en.every(Boolean)) return null;
    return en.length === 1 ? en[0] : en.slice(0, -1).join(", ") + " and " + en[en.length - 1];
  }

  /* Namen die in iedere taal gelijk blijven (bronnen, merken, diensten). */
  const eigennamen = [
    "Open-Meteo", "Weather Data Provided by Visual Crossing", "WeatherAPI.com", "CAMS", "MeteoAlarm", "National Weather Service",
    "BigDataCloud", "KNMI", "Rijksoverheid", "Wikidata", "NL", "NL – Nederlands", "PostHog Cloud EU", "Google Analytics", "Cloudflare", "watishetweer.nl", "Autoriteit Persoonsgegevens",
    "Maitri Polwatte Gedera", "Heavy rain may cause flooding.", "Weather alert", "Official warning text unavailable.",
    /* Officiële NWS-gebeurtenisnamen: de site toont ze bewust in het origineel. */
    ...["Flood Watch", "Flood Warning", "Flood Advisory", "Flash Flood Watch", "Flash Flood Warning", "Flash Flood Emergency", "Coastal Flood Watch", "Coastal Flood Warning", "Coastal Flood Advisory",
      "Tornado Watch", "Tornado Warning", "Severe Thunderstorm Watch", "Severe Thunderstorm Warning", "Special Weather Statement", "Severe Weather Statement",
      "Heat Advisory", "Excessive Heat Watch", "Excessive Heat Warning", "Extreme Heat Watch", "Extreme Heat Warning", "Wind Advisory", "High Wind Watch", "High Wind Warning",
      "Winter Storm Watch", "Winter Storm Warning", "Winter Weather Advisory", "Blizzard Warning", "Ice Storm Warning", "Freeze Watch", "Freeze Warning", "Frost Advisory",
      "Cold Weather Advisory", "Extreme Cold Watch", "Extreme Cold Warning", "Wind Chill Advisory", "Wind Chill Warning", "Dense Fog Advisory", "Dense Smoke Advisory",
      "Air Quality Alert", "Red Flag Warning", "Fire Weather Watch", "Hurricane Watch", "Hurricane Warning", "Tropical Storm Watch", "Tropical Storm Warning",
      "Storm Surge Watch", "Storm Surge Warning", "Gale Warning", "Storm Warning", "Small Craft Advisory", "Beach Hazards Statement", "Rip Current Statement",
      "High Surf Advisory", "High Surf Warning", "Lake Effect Snow Warning", "Hard Freeze Warning", "Dust Storm Warning", "Blowing Dust Advisory",
      /* De rest van de officiële lijst van api.weather.gov/alerts/types; scripts/nws-gebeurtenissen.test.js bewaakt dat alle namen erin staan. */
      "911 Telephone Outage", "Administrative Message", "Air Stagnation Advisory", "Ashfall Advisory", "Ashfall Warning", "Avalanche Advisory", "Avalanche Warning", "Avalanche Watch", "Blowing Dust Warning", "Blue Alert", "Brisk Wind Advisory", "Child Abduction Emergency", "Civil Danger Warning", "Civil Emergency Message", "Coastal Flood Statement", "Dust Advisory", "Earthquake Warning", "Evacuation Immediate", "Extreme Fire Danger", "Extreme Wind Warning", "Fire Warning", "Flash Flood Statement", "Flood Statement", "Freezing Fog Advisory", "Freezing Spray Advisory", "Gale Watch", "Hazardous Materials Warning", "Hazardous Seas Warning", "Hazardous Seas Watch", "Hazardous Weather Outlook", "Heavy Freezing Spray Warning", "Heavy Freezing Spray Watch", "Hurricane Force Wind Warning", "Hurricane Force Wind Watch", "Hydrologic Outlook", "Lake Wind Advisory", "Lakeshore Flood Advisory", "Lakeshore Flood Statement", "Lakeshore Flood Warning", "Lakeshore Flood Watch", "Law Enforcement Warning", "Local Area Emergency", "Low Water Advisory", "Marine Weather Statement", "Nuclear Power Plant Warning", "Radiological Hazard Warning", "Shelter In Place Warning", "Short Term Forecast", "Snow Squall Warning", "Special Marine Warning", "Storm Watch", "Tropical Cyclone Local Statement", "Tsunami Advisory", "Tsunami Warning", "Tsunami Watch", "Typhoon Warning", "Typhoon Watch", "Volcano Warning"]
  ];

  /* Korte vormen voor smalle kolomkoppen (tabellen, Zeven dagen, Nachtzicht). */
  /* "Temperatuur" → "Temp." (G2, 23 november): zonder hoofdletterkop is de Nederlandse uurtabel smaller en passen
     regen en wind op één regel; in het Engels gebeurde dat pas met deze korte kop ("Temperature" was ~40px breder dan
     de cijfers eronder). Zo tonen NL en EN met dezelfde data evenveel uurrijen (uurtabel-ondervlak-browser.test.js). */
  const koppen = { "Neerslag": "Precip.", "Temperatuur": "Temp.", "Zichtscore": "Score", "Bewolking": "Cloud", "Windstoot": "Gust", "Gevoel": "Feels",
    /* Labels van de mobiele detailkaart (.tip-strook dt): "neerslag" is daar "precip." en blijft overal elders "precipitation". */
    "richting": "direction", "neerslag": "precip." };
  const kopSelector = "th, .row.kop > *, .tip-strook dt";

  return { exact, patronen, lijsten: { WEER, WINDKRACHT, RICHTING_VOL, RICHTING_KORT }, eigennamen, koppen, kopSelector };
});

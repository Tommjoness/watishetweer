/* Landfeeds zonder meldingen met een geldig Nederlands land-ID en een recente tijdstempel, maar met ongeldige XML.
   Gebruikt door de routetest én door de browsertest. Daar bevestigt de XML-lezer van Chromium of WebKit per document dat
   het echt ongeldig is, zodat dit oordeel niet van onze eigen lezer komt. */
const XML = '<?xml version="1.0" encoding="UTF-8"?>', OPEN = '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">';
export function ongeldigeFeeds(updated) {
  const kop = `<id>tag:meteoalarm.org,2021-02-19:NL</id><updated>${updated}</updated>`;
  const goed = XML + OPEN + kop + "</feed>", open = o => XML + OPEN.replace(">", " " + o + ">") + kop + "</feed>";
  const voor = x => XML + OPEN + kop + x + "</feed>", decl = d => d + OPEN + kop + "</feed>";
  return { goed, ongeldig: {
    "dubbel attribuut op feed": open('x="1" x="2"'), "dubbel attribuut met gelijke waarde": open('x="1" x="1"'), "dubbele xmlns": open('xmlns="http://www.w3.org/2005/Atom"'),
    "dubbel attribuut dieper": voor('<link rel="self" rel="hub"/>'), "dubbel attribuut via twee voorvoegsels": voor('<link xmlns:a="u" xmlns:b="u" a:x="1" b:x="2"/>'),
    "geen spatie tussen attributen": voor('<link a="1"b="2"/>'), "attribuut zonder aanhalingstekens": voor("<link a=1/>"), "attribuut zonder waarde": voor("<link a/>"), "< in attribuut": voor('<link a="<"/>'),
    "declaratie zonder versie": decl('<?xml encoding="UTF-8"?>'), "declaratie met onbekend veld": decl('<?xml version="1.0" foo="1"?>'), "declaratie in verkeerde volgorde": decl('<?xml encoding="UTF-8" version="1.0"?>'),
    "declaratie standalone=maybe": decl('<?xml version="1.0" standalone="maybe"?>'), "declaratie niet vooraan": " " + goed, "tweede declaratie": XML + goed, "declaratie binnen de feed": voor(XML),
    "stuurteken in tekst": voor("<rights>a\u0001b</rights>"), "stuurteken in attribuut": voor('<link a="\u0002"/>'), "stuurteken in commentaar": voor("<!--\u0001-->"), "U+FFFE in tekst": voor("<rights>\uFFFE</rights>"),
    "verwijzing naar teken 0": voor("<rights>&#0;</rights>"), "verwijzing naar stuurteken": voor("<rights>&#x1F;</rights>"), "verwijzing naar surrogaat": voor("<rights>&#xD800;</rights>"), "verwijzing naar stuurteken in attribuut": voor('<link a="&#1;"/>'),
    "]]> in tekst": voor("<rights>a]]>b</rights>"), "-- in commentaar": voor("<!-- a -- b -->"), "commentaar eindigt op --->": voor("<!-- a --->"),
    "instructie heet XML": voor("<?XML a?>"), "instructie zonder naam": voor("<? a?>"), "instructie zonder spatie": voor("<?a?b?>"), "naam begint met een cijfer": voor("<1a/>"), "attribuutnaam begint met een streepje": voor('<link -a="1"/>'),
    "onbekend voorvoegsel op element": voor("<weg:rights/>"), "onbekend voorvoegsel op attribuut": voor('<link weg:a="1"/>'), "voorvoegsel zonder naamruimte": voor('<link xmlns:a=""/>'),
    "spatie na de vishaak": voor("< rights/>"), "sluittag met attribuut": voor('<rights></rights a="1">'), "niet gesloten commentaar": voor("<!-- a "), "niet gesloten CDATA": voor("<rights><![CDATA[a</rights>")
  },
  /* Welgevormde XML die toch geen bewijs is: de bron stuurt dit nooit en wij kunnen het niet volledig beoordelen. */
  nietBeoordeelbaar: {
    "DTD": goed.replace(OPEN, "<!DOCTYPE feed>" + OPEN), "DTD met entiteit": goed.replace(OPEN, '<!DOCTYPE feed [<!ENTITY e "x">]>' + OPEN), "verwerkingsinstructie": voor("<?a b?>"),
    "andere codering": decl('<?xml version="1.0" encoding="ISO-8859-1"?>'), "XML 1.1": decl('<?xml version="1.1"?>'), "andere naamruimte": goed.replace("2005/Atom", "2005/Anders"), "geen naamruimte": goed.replace(' xmlns="http://www.w3.org/2005/Atom"', ""),
    "vervangingsteken door onleesbare bytes": voor("<rights>\uFFFD</rights>")
  } };
}

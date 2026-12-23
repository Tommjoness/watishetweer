/* Landfeeds zonder meldingen met een geldig Nederlands land-ID en een recente tijdstempel, maar met ongeldige XML.
   Gebruikt door de routetest én door de browsertest. Daar bevestigt de XML-lezer van Chromium of WebKit per document dat
   het echt ongeldig is, zodat dit oordeel niet van onze eigen lezer komt. */
const XML = '<?xml version="1.0" encoding="UTF-8"?>', OPEN = '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">';
export function ongeldigeFeeds(updated) {
  const ID = "<id>tag:meteoalarm.org,2021-02-19:NL</id>", TIJD = `<updated>${updated}</updated>`, TITEL = "<title>MeteoAlarm</title>", AUTEUR = "<author><name>meteoalarm.org</name></author>";
  const kop = AUTEUR + ID + TITEL + TIJD, metKop = k => XML + OPEN + k + "</feed>", vreemd = x => x.replace(/^<(\w+)>/, '<x:$1 xmlns:x="urn:vreemd">').replace(/<\/(\w+)>$/, "</x:$1>");
  const anders = (x, ruimte) => x.replace(/^<(\w+)>/, `<$1 xmlns="${ruimte}">`), OUD = TIJD.replace(updated, "2020-01-01T00:00:00Z");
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
  },
  /* Welgevormd, maar de verplichte Atom-velden (RFC 4287, 4.1.1: precies één id, title en updated, en een author) ontbreken in de
     Atom-naamruimte of worden tegengesproken door een gelijknamig veld uit een andere naamruimte. */
  verkeerdeKop: {
    "id en updated uit een andere naamruimte": metKop(AUTEUR + vreemd(ID) + TITEL + vreemd(TIJD)), "id uit een andere naamruimte": metKop(AUTEUR + vreemd(ID) + TITEL + TIJD), "updated uit een andere naamruimte": metKop(AUTEUR + ID + TITEL + vreemd(TIJD)),
    "id met eigen standaardnaamruimte": metKop(AUTEUR + anders(ID, "urn:vreemd") + TITEL + TIJD), "updated zonder naamruimte": metKop(AUTEUR + ID + TITEL + anders(TIJD, "")), "id uit de CAP-naamruimte": metKop(AUTEUR + "<cap:id>tag:meteoalarm.org,2021-02-19:NL</cap:id>" + TITEL + TIJD),
    "id wordt tegengesproken": metKop(kop + vreemd(ID.replace(":NL", ":BE"))), "id wordt vooraf tegengesproken": metKop(vreemd(ID.replace(":NL", ":BE")) + kop), "updated wordt tegengesproken": metKop(kop + vreemd(OUD)), "oude Atom-tijd met verse vreemde tijd": metKop(AUTEUR + ID + TITEL + OUD + vreemd(TIJD)),
    "title uit een andere naamruimte": metKop(AUTEUR + ID + vreemd(TITEL) + TIJD), "title ontbreekt": metKop(AUTEUR + ID + TIJD), "twee titels": metKop(kop + TITEL), "author uit een andere naamruimte": metKop(vreemd(AUTEUR) + ID + TITEL + TIJD), "author ontbreekt": metKop(ID + TITEL + TIJD),
    "element binnen id": metKop(AUTEUR + ID.replace("</id>", "<x/></id>") + TITEL + TIJD), "CAP-veld buiten een melding": metKop(kop + "<cap:event>Wind</cap:event>"), "melding uit een andere naamruimte": metKop(kop + '<x:entry xmlns:x="urn:vreemd"/>')
  },
  /* Zelfde inhoud, andere maar geldige schrijfwijze: dit is wel bewijs. */
  goedeKop: {
    "Atom-voorvoegsel": metKop(kop).replace("<feed ", '<feed xmlns:a="http://www.w3.org/2005/Atom" ').replace("<id>", "<a:id>").replace("</id>", "</a:id>").replace("<updated>", "<a:updated>").replace("</updated>", "</a:updated>"),
    "vreemd element met een eigen naam": metKop(kop + '<x:extra xmlns:x="urn:vreemd"><x:id>1</x:id></x:extra>'), "andere volgorde": metKop(TIJD + TITEL + ID + AUTEUR)
  } };
}

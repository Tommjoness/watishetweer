# Berichttypen: intrekken, vervangen en kleur

Onderzocht op 23 december 2026 op `main` `fe539477461987da1bdb41a419406b677e6521a4`. Code: `lib/berichttypen.cjs`. Tests: `scripts/waarschuwing-berichttypen.test.mjs`.

## Wat de bron zegt

| Veld | Betekenis | Bron |
|---|---|---|
| `msgType` Update of Cancel | vervangt of trekt de berichten in die in `references` staan | CAP 1.2 |
| `msgType` Ack of Error | bericht tussen systemen over een ander bericht | CAP 1.2 |
| `status` | alleen Actual is voor iedereen bedoeld | CAP 1.2 |
| `responseType` AllClear | het gevaar is voorbij | CAP 1.2 |
| `awareness_level` | officiële kleur: 1 groen, 2 geel, 3 oranje, 4 rood | KNMI, MeteoAlarm |

Diensten trekken op verschillende manieren in:

| Dienst | Lopende waarschuwing vervalt | Herkomst |
|---|---|---|
| KNMI, na de ingang | Update, groen, AllClear, `urgency` Past, al verlopen bij verzending | documentatie en feed |
| KNMI, vóór de ingang | Cancel; kleur en `responseType` blijven ongewijzigd | documentatie |
| België | Update, groen, geen AllClear, blijft uren geldig | feed |
| Frankrijk, Spanje, Estland | Update, groen, AllClear | feed |
| Italië | Update, groen, geen AllClear | feed |
| Duitsland | Update, AllClear, kleur blijft geel of oranje, verloopt bij verzending | feed |
| Noorwegen | Update met AllClear voor afschalen; Cancel alleen bij een vergissing | documentatie (concept) |
| NWS | `urgency` Past: beëindigd voor dit gebied; Cancel alleen bij een vergissing | documentatie |

De VTEC-code van NWS bepaalt of een melding met `urgency` Past nog loopt: CAN (ingetrokken) en UPG (opgewaardeerd, bijvoorbeeld van Watch naar Warning) niet, EXP wel tot het einde.

## Regels

1. Een Update of Cancel raakt alleen de berichten waarnaar hij verwijst, van dezelfde afzender en niet nieuwer dan hijzelf. Dat geldt ook als de Update zelf groen of al verlopen is.
2. Een Update zonder leesbare inhoud vervangt niets.
3. Cancel, Ack, Error en elke status anders dan Actual worden niet getoond. Alleen een echte (Actual) Update of Cancel heeft gevolgen voor andere berichten.
4. Een opheffing (Update waarvan ieder taalblok uitsluitend AllClear zegt) wordt niet getoond, ook niet als de kleur nog geel of oranje is.
5. NWS: `urgency` Past wordt niet getoond, behalve bij EXP tot het einde of bij een andere of onleesbare VTEC-code.
6. Tegenstrijdige, ontbrekende of onbekende velden laten een bericht staan.
7. De kleur van een Europese kaart komt overal uit `awareness_level`. Alleen als dat ontbreekt telt `severity`. Voor NWS verandert de kleur niet.
8. De landfeed (Atom) van andere landen noemt geen verwijzingen. Daar vallen alleen groene titels, Cancel, Ack, Error en niet-Actual weg.

## Gemeten

In de feeds van tien landen van 22 december (18.175 berichten) stond geen enkele Cancel, en geen bericht dat door een ander bericht in dezelfde feed was vervangen: MeteoAlarm haalt vervangen berichten zelf weg. Vergeleken met de oude code verandert daar alleen de kaartkleur van Duitse oranje waarschuwingen (`severity` Moderate) en verdwijnen groene Belgische meldingen uit de terugval. De andere regels zijn een vangnet.

## Grenzen

- NWS-regels zijn gebaseerd op documentatie en op voorbeelden van NWS-gebruikers, niet op een eigen meting.
- Een Update zonder verwijzing kan niet aan een ouder bericht worden gekoppeld; dan staan beide er tot het oude verloopt.
- Na uitrol kan een kopie van de feed van vóór de wijziging nog hooguit een kwartier worden gebruikt.

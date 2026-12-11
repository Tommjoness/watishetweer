#!/usr/bin/env bash
# Haalt voor de aggregatiejobs `test` en `checkpoint` (P32-C C.4-2, H3/H4/H5 met C143) alleen-lezend de gegevens van de EIGEN run op via de GitHub-API:
#   <map>/jobs.json       alle jobrecords van alle pogingen (filter=all), alle pagina's; aantal = total_count (fail-closed)
#   <map>/artifacts.json  alle artifacts van de run, alle pagina's; aantal = total_count (fail-closed)
#   <map>/zips/<id>.zip   de zip van ieder niet-verlopen resultaat-*-artifact (alle pogingen, ook verdrongen), ongewijzigd
# De beoordeling (digest, inhoud, selectie, herkomst) gebeurt daarna in verifieer-dekking.js herkomst; hier wordt niets uitgepakt.
# Vereist: gh (met GH_TOKEN, permissions actions: read), jq, GITHUB_REPOSITORY en GITHUB_RUN_ID.
set -euo pipefail

map="${1:?gebruik: herkomst-ophalen.sh <map>}"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
run="${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"
[[ "$repo" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ && "$repo" != *..* ]] || { echo "::error::ongeldige GITHUB_REPOSITORY"; exit 1; }
[[ "$run" =~ ^[1-9][0-9]*$ ]] || { echo "::error::ongeldige GITHUB_RUN_ID"; exit 1; }
# Geen restanten van eerdere gegevens: de map moet nieuw of leeg zijn (er wordt niets verwijderd).
if [ -e "$map" ] && [ -n "$(find "$map" -mindepth 1 -print -quit)" ]; then echo "::error::$map bestaat al en is niet leeg"; exit 1; fi
mkdir -p "$map/zips"

# $1 = API-pad, $2 = lijstveld (jobs|artifacts), $3 = uitbestand, $4 = extra queryparameters
haal_alles() {
  local pad="$1" veld="$2" uit="$3" extra="${4:-}" pagina=1 totaal="" eerste="" n
  printf '[]' > "$uit"
  while :; do
    gh api "${pad}?per_page=100&page=${pagina}${extra}" > "$map/pagina.json"
    jq -e --arg v "$veld" 'type == "object" and (.[$v] | type == "array") and (.total_count | type == "number")' "$map/pagina.json" > /dev/null || { echo "::error::onverwacht API-antwoord voor $pad"; exit 1; }
    n="$(jq -r --arg v "$veld" '.[$v] | length' "$map/pagina.json")"
    totaal="$(jq -r '.total_count' "$map/pagina.json")"
    [[ "$n" =~ ^[0-9]+$ && "$totaal" =~ ^[0-9]+$ ]] || { echo "::error::onverwacht API-antwoord voor $pad"; exit 1; }
    [ -z "$eerste" ] && eerste="$totaal"
    [ "$totaal" = "$eerste" ] || { echo "::error::$pad: total_count veranderde tijdens het pagineren ($eerste -> $totaal)"; exit 1; }
    jq -s --arg v "$veld" '.[0] + .[1][$v]' "$uit" "$map/pagina.json" > "$map/samen.json"
    mv "$map/samen.json" "$uit"
    [ "$n" -lt 100 ] && break
    pagina=$((pagina + 1))
    [ "$pagina" -le 50 ] || { echo "::error::meer dan 50 pagina's voor $pad"; exit 1; }
  done
  rm -f "$map/pagina.json"
  [ "$(jq length "$uit")" -eq "$totaal" ] || { echo "::error::$pad: $(jq length "$uit") opgehaald, total_count $totaal (paginering onvolledig)"; exit 1; }
}

haal_alles "repos/$repo/actions/runs/$run/jobs" jobs "$map/jobs.json" "&filter=all"
haal_alles "repos/$repo/actions/runs/$run/artifacts" artifacts "$map/artifacts.json"

jq -r '.[] | select(.expired == false) | select(.name | startswith("resultaat-")) | .id' "$map/artifacts.json" > "$map/ids.txt"
while IFS= read -r id; do
  [[ "$id" =~ ^[1-9][0-9]*$ ]] || { echo "::error::ongeldig artifact-ID"; exit 1; }
  gh api "repos/$repo/actions/artifacts/$id/zip" > "$map/zips/$id.zip"
done < "$map/ids.txt"
rm -f "$map/ids.txt"
echo "Opgehaald: $(jq length "$map/jobs.json") jobrecords, $(jq length "$map/artifacts.json") artifacts, $(find "$map/zips" -name '*.zip' | wc -l) resultaat-zips."

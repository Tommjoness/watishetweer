#!/usr/bin/env bash
# Onafhankelijke netwerkisolatie tegen live Open-Meteo in CI (eigenaar, 1 december 2026).
#
# Tweede laag naast de bewaker (scripts/ci/geen-live-openmeteo.cjs), onafhankelijk van Node en Playwright:
# de Open-Meteo-hosts uit scripts/ci/open-meteo-hosts.txt wijzen via /etc/hosts naar 0.0.0.0 en ::. Dat geldt
# voor ieder proces in de job, ook voor verzoeken van een serviceworker in WebKit, die Playwright-routes niet zien.
# Faalt het schrijven of resolven niet aantoonbaar naar 0.0.0.0, dan faalt de stap (fail-closed).
# Zet daarnaast GEEN_LIVE_OPENMETEO_LOG voor de bewaker en de afsluitende controle.
set -euo pipefail
lijst="$(cd "$(dirname "$0")" && pwd)/open-meteo-hosts.txt"
hosts=$(grep -vE '^\s*(#|$)' "$lijst")
[ -n "$hosts" ] || { echo "::error::Geen Open-Meteo-hosts in $lijst"; exit 1; }
sudo_cmd=""
if [ "$(id -u)" -ne 0 ]; then sudo_cmd="sudo -n"; fi
for h in $hosts; do printf '0.0.0.0 %s\n:: %s\n' "$h" "$h"; done | $sudo_cmd tee -a /etc/hosts >/dev/null
for h in $hosts; do
  adressen=$(getent ahosts "$h" | awk '{print $1}' | sort -u | tr '\n' ' ')
  for a in $adressen; do
    case "$a" in 0.0.0.0|::) ;; *) echo "::error::$h resolvet naar $a in plaats van 0.0.0.0/::"; exit 1;; esac
  done
  [ -n "$adressen" ] || { echo "::error::$h resolvet niet naar 0.0.0.0"; exit 1; }
done
echo "Open-Meteo-hosts geïsoleerd: $(echo $hosts | wc -w) hosts wijzen naar 0.0.0.0/::"
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "GEEN_LIVE_OPENMETEO_LOG=${RUNNER_TEMP:-/tmp}/geen-live-openmeteo.jsonl" >> "$GITHUB_ENV"
fi

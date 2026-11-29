#!/usr/bin/env bash
# Construit un fichier unique des décès INSEE (format à largeur fixe d'origine, compressé en gzip)
# à partir du jeu de données data.gouv.fr, pour l'utiliser dans client/Croisement deces.html (fichier local).
#
# Pour chaque année : le fichier annuel s'il existe, sinon les trimestriels puis les mensuels
# postérieurs au dernier trimestre (pas de doublons). Les fichiers dont l'URL ne correspond pas
# au titre sont écartés (data.gouv a déjà servi deces-2025-m09.txt sous le titre deces-2026-m09.txt).
# Les décès faisant l'objet d'une opposition RGPD (fichier des oppositions de data.gouv.fr) sont retirés.
#
# Les fichiers téléchargés restent en cache : une relance ne récupère que les nouveaux fichiers.
#
# Usage : ./build-deces-file.sh [-f ANNEE_DEBUT] [-c DOSSIER_CACHE] [-o FICHIER_SORTIE]
# Dépendances : curl, jq, gzip.
set -euo pipefail

API=https://www.data.gouv.fr/api/1/datasets/fichier-des-personnes-decedees/
# seules les ressources hébergées sur data.gouv.fr sont téléchargées
HOST_RE='^https://([a-z0-9-]+\.)*data\.gouv\.fr/'
FROM=1970
CACHE=./deces-cache
OUT=

while getopts "f:c:o:h" opt; do
  case $opt in
    f) FROM=$OPTARG ;;
    c) CACHE=$OPTARG ;;
    o) OUT=$OPTARG ;;
    *) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  esac
done

for cmd in curl jq gzip; do
  command -v "$cmd" >/dev/null || { echo "commande manquante : $cmd" >&2; exit 1; }
done
mkdir -p "$CACHE"

echo "Lecture du catalogue data.gouv.fr…"
catalog=$(curl -fsSL --retry 3 "$API")

# titre, url, taille, année, type (y/t/m), numéro, motif d'exclusion — triés chronologiquement
resources=$(jq -r --arg host "$HOST_RE" '
  .resources[]
  | select(.title | test("^deces-[0-9]{4}(-[mt][0-9]{1,2})?\\.txt$"))
  | (.title | capture("^deces-(?<y>[0-9]{4})(-(?<k>[mt])(?<n>[0-9]{1,2}))?\\.txt$")) as $c
  | (.url | split("/") | last) as $name
  | (if (.url | test($host) | not) then "hébergé hors de data.gouv.fr"
     elif $name != .title and $name != (.title | @uri) then "l'\''URL pointe vers \($name)"
     else "" end) as $why
  | [.title, .url, (.filesize // 0), $c.y, ($c.k // "y"), ($c.n // "0"), $why] | @tsv' <<<"$catalog" \
  | sort -t$'\t' -k4,4n -k5,5r -k6,6n)

# fichier des oppositions RGPD : le premier listé, s'il est hébergé sur data.gouv.fr
opposition_url=$(jq -r --arg host "$HOST_RE" '
  [.resources[] | select((.title | test("opposition"; "i")) and (.url | test($host)))][0].url // empty' <<<"$catalog")

selection=$(awk -F'\t' -v from="$FROM" '
  {
    if ($7 != "") { printf "ignoré : %s (%s)\n", $1, $7 > "/dev/stderr"; next }
    if ($4 < from) next
    line[NR] = $0; year[NR] = $4; kind[NR] = $5; num[NR] = $6 + 0
    if ($5 == "y") annual[$4] = 1
    if ($5 == "t" && $6 + 0 > lastq[$4]) lastq[$4] = $6 + 0
  }
  END {
    for (i = 1; i <= NR; i++) {
      if (!(i in line)) continue
      y = year[i]
      if (annual[y]) { if (kind[i] == "y") print line[i]; continue }
      if (kind[i] == "t" || (kind[i] == "m" && num[i] > 3 * lastq[y])) print line[i]
    }
  }' <<<"$resources")

[ -n "$selection" ] || { echo "aucun fichier sélectionné" >&2; exit 1; }
count=$(wc -l <<<"$selection")
total=$(awk -F'\t' '{ s += $3 } END { printf "%.2f", s / 1e9 }' <<<"$selection")
last_year=$(tail -n1 <<<"$selection" | cut -f4)
OUT=${OUT:-deces-$FROM-$last_year.txt.gz}
echo "$count fichiers sélectionnés ($total Go décompressés)."

i=0
while IFS=$'\t' read -r title url size _; do
  i=$((i + 1))
  cached="$CACHE/$title.gz"
  # l'URL change à chaque republication (elle contient la date de mise en ligne) : c'est elle qui valide le cache
  if [ -f "$cached" ]; then
    if [ -f "$cached.url" ]; then
      [ "$(cat "$cached.url")" = "$url" ] && continue
    elif [ "$(cat "$cached.size" 2>/dev/null)" = "$size" ]; then
      # cache d'une version précédente du script, validé par la taille : on enregistre désormais l'URL
      printf '%s\n' "$url" >"$cached.url"
      rm -f "$cached.size"
      continue
    fi
  fi
  printf '[%d/%d] %s\n' "$i" "$count" "$title"
  tmp="$CACHE/$title.part"
  curl -fsSL --compressed --retry 3 -o "$tmp" "$url"
  got=$(wc -c <"$tmp")
  if [ "$size" != 0 ] && [ "$got" != "$size" ]; then
    echo "  attention : $got octets reçus, $size annoncés par data.gouv.fr" >&2
  fi
  gzip -1 -c "$tmp" >"$cached.tmp" && mv "$cached.tmp" "$cached"
  printf '%s\n' "$url" >"$cached.url"
  rm -f "$tmp" "$cached.size"
done <<<"$selection"

# retire du cache les fichiers remplacés (mensuels devenus trimestriels ou annuels…)
keep=$(cut -f1 <<<"$selection" | sed 's/$/.gz/')
for f in "$CACHE"/*.gz; do
  [ -e "$f" ] || continue
  grep -qxF "$(basename "$f")" <<<"$keep" || rm -f "$f" "$f.url" "$f.size"
done

# oppositions RGPD : téléchargées à chaque mise à jour (quelques dizaines de Ko)
oppositions="$CACHE/oppositions.csv"
if [ -z "$opposition_url" ]; then
  echo "attention : fichier des oppositions absent du catalogue, aucune exclusion appliquée" >&2
  : >"$oppositions"
elif ! curl -fsSL --retry 3 -o "$oppositions" "$opposition_url"; then
  echo "attention : fichier des oppositions indisponible, aucune exclusion appliquée" >&2
  : >"$oppositions"
fi

# Un seul flux gzip : DecompressionStream (navigateur) refuse les gzip multi-membres.
# Clé d'opposition, comme dans la page : date de décès | code du lieu de décès | n° d'acte sans zéros initiaux.
echo "Assemblage de $OUT…"
cut -f1 <<<"$selection" | while IFS= read -r title; do gzip -dc "$CACHE/$title.gz"; done \
  | LC_ALL=C awk -v opp="$oppositions" -v report="$OUT.removed" '
    BEGIN {
      while ((getline l < opp) > 0) {
        sub(/\r$/, "", l)
        if (split(l, f, ";") < 3 || f[1] !~ /^[0-9]{8}$/) continue
        gsub(/ /, "", f[2]); gsub(/ /, "", f[3]); sub(/^0+/, "", f[3])
        skip[f[1] "|" f[2] "|" f[3]] = 1
      }
    }
    {
      c = substr($0, 163, 5); gsub(/ /, "", c)
      a = substr($0, 168, 9); gsub(/ /, "", a); sub(/^0+/, "", a)
      if ((substr($0, 155, 8) "|" c "|" a) in skip) { removed++; next }
      print
    }
    END { print removed + 0 > report }' \
  | gzip -6 >"$OUT.tmp"
mv "$OUT.tmp" "$OUT"
removed=$(cat "$OUT.removed")
rm -f "$OUT.removed"
lines=$(gzip -dc "$OUT" | wc -l)
echo "Terminé : $OUT ($(du -h "$OUT" | cut -f1), $lines décès, $removed retiré(s) pour opposition RGPD)."

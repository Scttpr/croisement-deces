#!/usr/bin/env bash
# Construit un fichier unique des décès INSEE (format à largeur fixe d'origine, compressé en gzip)
# à partir du jeu de données data.gouv.fr, pour l'utiliser dans client/Croisement deces.html (fichier local).
#
# Pour chaque année : le fichier annuel s'il existe, sinon les trimestriels puis les mensuels
# postérieurs au dernier trimestre (pas de doublons). Les fichiers dont l'URL ne correspond pas
# au titre sont écartés (data.gouv a déjà servi deces-2025-m09.txt sous le titre deces-2026-m09.txt).
#
# Les fichiers téléchargés restent en cache : une relance ne récupère que les nouveaux fichiers.
#
# Usage : ./build-deces-file.sh [-f ANNEE_DEBUT] [-c DOSSIER_CACHE] [-o FICHIER_SORTIE]
# Dépendances : curl, jq, gzip.
set -euo pipefail

API=https://www.data.gouv.fr/api/1/datasets/fichier-des-personnes-decedees/
FROM=1970
CACHE=./deces-cache
OUT=

while getopts "f:c:o:h" opt; do
  case $opt in
    f) FROM=$OPTARG ;;
    c) CACHE=$OPTARG ;;
    o) OUT=$OPTARG ;;
    *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  esac
done

for cmd in curl jq gzip; do
  command -v "$cmd" >/dev/null || { echo "commande manquante : $cmd" >&2; exit 1; }
done
mkdir -p "$CACHE"

echo "Lecture du catalogue data.gouv.fr…"
catalog=$(curl -fsSL --retry 3 "$API")

# titre, url, taille, année, type (y/t/m), numéro — triés chronologiquement
resources=$(jq -r '
  .resources[]
  | select(.title | test("^deces-[0-9]{4}(-[mt][0-9]{1,2})?\\.txt$"))
  | (.title | capture("^deces-(?<y>[0-9]{4})(-(?<k>[mt])(?<n>[0-9]{1,2}))?\\.txt$")) as $c
  | [.title, .url, (.filesize // 0), $c.y, ($c.k // "y"), ($c.n // "0")] | @tsv' <<<"$catalog" \
  | sort -t$'\t' -k4,4n -k5,5r -k6,6n)

selection=$(awk -F'\t' -v from="$FROM" '
  {
    n = split($2, parts, "/")
    if (parts[n] != $1) { printf "ignoré : %s (l'\''URL pointe vers %s)\n", $1, parts[n] > "/dev/stderr"; next }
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
  if [ -f "$cached" ] && [ "$(cat "$cached.size" 2>/dev/null)" = "$size" ]; then
    continue
  fi
  printf '[%d/%d] %s\n' "$i" "$count" "$title"
  tmp="$CACHE/$title.part"
  curl -fsSL --compressed --retry 3 -o "$tmp" "$url"
  got=$(wc -c <"$tmp")
  if [ "$size" != 0 ] && [ "$got" != "$size" ]; then
    echo "  attention : $got octets reçus, $size annoncés par data.gouv.fr" >&2
  fi
  gzip -1 -c "$tmp" >"$cached.tmp" && mv "$cached.tmp" "$cached"
  echo "$size" >"$cached.size"
  rm -f "$tmp"
done <<<"$selection"

# retire du cache les fichiers remplacés (mensuels devenus trimestriels ou annuels…)
keep=$(cut -f1 <<<"$selection" | sed 's/$/.gz/')
for f in "$CACHE"/*.gz; do
  [ -e "$f" ] || continue
  grep -qxF "$(basename "$f")" <<<"$keep" || rm -f "$f" "$f.size"
done

# un seul flux gzip : DecompressionStream (navigateur) refuse les gzip multi-membres
echo "Assemblage de $OUT…"
cut -f1 <<<"$selection" | sed "s|^|$CACHE/|; s|$|.gz|" | xargs cat | gzip -dc | gzip -6 >"$OUT.tmp"
mv "$OUT.tmp" "$OUT"
lines=$(gzip -dc "$OUT" | wc -l)
echo "Terminé : $OUT ($(du -h "$OUT" | cut -f1), $lines décès)."

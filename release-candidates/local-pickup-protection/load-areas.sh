#!/usr/bin/env bash
# Loads the public ZIP and city reference list for Explore Nearby into pickup_area_lookup.
# Source: U.S. Census Bureau Gazetteer Files 2024 (public domain, no licence fee, no attribution duty).
# Usage: bash load-areas.sh            -> writes areas.tsv only (no database touched)
#        bash load-areas.sh "<psql connection string>"  -> also replaces the table's rows in that database
# Never point this at the production database without the Owner's approval of the pickup package.
set -euo pipefail
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
B=https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer
curl -fsS -m 120 -o "$T/z.zip" "$B/2024_Gaz_zcta_national.zip"; curl -fsS -m 120 -o "$T/p.zip" "$B/2024_Gaz_place_national.zip"
(cd "$T" && unzip -q z.zip && unzip -q p.zip)
OUT="${AREAS_OUT:-$T/areas.tsv}"
python3 - "$T" "$OUT" <<'PY'
import csv, re, sys, glob
t, out = sys.argv[1], sys.argv[2]
STATES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split())
SUFFIX = re.compile(r"\s+(city and borough|consolidated government|metropolitan government|unified government|metro government|urban county|municipality|city|town|village|borough|CDP|comunidad|zona urbana|corporation|plantation)(\s+\(balance\))?$")
rows = []
with open(glob.glob(t + "/*zcta*.txt")[0], encoding="latin-1") as f:
    for r in csv.reader(f, delimiter="\t"):
        z = r[0].strip()
        if re.fullmatch(r"\d{5}", z): rows.append(("zip", z, z, "", float(r[-2]), float(r[-1]), z, 0))
seen = set()
with open(glob.glob(t + "/*place*.txt")[0], encoding="latin-1") as f:
    for r in csv.reader(f, delimiter="\t"):
        st = r[0].strip()
        if st not in STATES: continue
        name = SUFFIX.sub("", r[3].strip()).replace(" (balance)", "").strip()
        key = re.sub(r"\s+", " ", name.lower())
        if len(key) < 2 or (key, st) in seen: continue
        seen.add((key, st)); rows.append(("city", "", name, st, float(r[-2]), float(r[-1]), key, int(r[6])))
with open(out, "w", encoding="utf-8") as f:
    for k, c, n, s, la, lo, key, w in rows: f.write("\t".join([k, c or "\\N", n, s or "\\N", f"{la:.6f}", f"{lo:.6f}", key, str(w)]) + "\n")
print(f"{sum(1 for r in rows if r[0]=='zip')} ZIP areas, {sum(1 for r in rows if r[0]=='city')} cities and towns")
PY
if [ -n "${1:-}" ]; then
  psql -X -q -v ON_ERROR_STOP=1 "$1" -c "BEGIN" -c "DELETE FROM public.pickup_area_lookup WHERE true AND id IS NOT NULL" \
    -c "\\copy public.pickup_area_lookup(kind,code,name,state,latitude,longitude,search_key,weight) FROM '$OUT'" -c "COMMIT"
  psql -X -Atc "select count(*)||' rows loaded' from public.pickup_area_lookup" "$1"
fi

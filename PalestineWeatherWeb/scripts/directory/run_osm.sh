# Rebuilds the OpenStreetMap part of «دليل فلسطين» for all of Palestine and stages it in places_import.
# Run from this folder on a machine with Python 3 (pip install osmium shapely).
set -e
cd "$(dirname "$0")"
URL=https://punxhbziwpaystcfupth.supabase.co
KEY=sb_publishable_4xUMnGU4FXfN1flCswaEPQ_x9-rpi2o
[ -f pal.osm.pbf ] || curl -sSL -o pal.osm.pbf https://download.geofabrik.de/asia/israel-and-palestine/israel-and-palestine-latest.osm.pbf
echo '{"results":{"bindings":[]}}' > empty_wd.json
python3 - <<PY
import json, urllib.request
out=[]
for off in range(0, 100000, 1000):
    r=urllib.request.Request("$URL/rest/v1/places?select=id,name,norm_name,category,lat,lon,phones,sources&order=id&limit=1000&offset=%d"%off, headers={"apikey":"$KEY"})
    p=json.load(urllib.request.urlopen(r)); out+=p
    if len(p)<1000: break
json.dump(out, open("existing.json","w"), ensure_ascii=False); print("existing", len(out))
PY
python3 extract_all.py pal.osm.pbf ../../server/data/places.json raw.json existing.json locate.json
python3 build.py raw.json empty_wd.json empty_wd.json rows.json
python3 osm_new.py rows.json existing.json locate.json $URL $KEY
echo ALLDONE

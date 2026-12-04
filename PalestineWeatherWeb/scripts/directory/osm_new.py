"""Keeps only the OpenStreetMap places the directory does not have yet and stages them, with the governorate
and locality of every existing place, in places_import.
Usage: python3 -I osm_new.py ROWS_JSON EXISTING_JSON LOCATE_JSON URL KEY"""
import json, math, sys, time, urllib.request

rows, existing, locate = (json.load(open(p)) for p in sys.argv[1:4])
URL, KEY = sys.argv[4], sys.argv[5]


def km(a, b):
    dl = math.radians(b[0] - a[0]); dn = math.radians(b[1] - a[1])
    h = math.sin(dl / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dn / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


refs = {s.get('ref') for e in existing for s in (e.get('sources') or [])}
cells = {}
for e in existing:
    if e.get('lat') is not None:
        cells.setdefault((round(e['lat'] * 100), round(e['lon'] * 100)), []).append(e)

new = []
for r in rows:
    if any(s['ref'] in refs for s in r['sources']):
        continue
    if r.get('lat') is None:
        continue
    key = (round(r['lat'] * 100), round(r['lon'] * 100))
    near = [e for dx in (-1, 0, 1) for dy in (-1, 0, 1) for e in cells.get((key[0] + dx, key[1] + dy), [])]
    if any(e.get('norm_name') == r['norm_name'] and km((e['lat'], e['lon']), (r['lat'], r['lon'])) < 0.08 for e in near):
        continue
    if r['phones'] and any(set(e.get('phones') or []) & set(r['phones']) and e.get('category') == r['category'] for e in near):
        continue
    r['status'] = 'active'
    r['verified'] = False
    new.append(r)

staged = [{'op': 'locate', 'payload': l} for l in locate] + [{'op': 'insert', 'payload': r} for r in new]
print('new places', len(new), '| existing located', len(locate))
for i in range(0, len(staged), 500):
    body = json.dumps(staged[i:i + 500], ensure_ascii=False).encode()
    req = urllib.request.Request(URL + '/rest/v1/places_import', data=body, method='POST', headers={
        'apikey': KEY, 'Content-Type': 'application/json', 'Prefer': 'return=minimal'})
    for attempt in range(4):
        try:
            urllib.request.urlopen(req, timeout=60).read()
            break
        except Exception as e:  # noqa: BLE001
            print('batch', i, attempt, e, flush=True)
            time.sleep(5)
    else:
        sys.exit('staging failed')
print('staged', len(staged))

"""Upload merged rows into the temporary staging table places_import (anon insert only, dropped afterwards).

Usage: python3 -I stage.py MERGED_JSON
"""
import json, sys, time, urllib.request

URL = 'https://punxhbziwpaystcfupth.supabase.co/rest/v1/places_import'
KEY = 'sb_publishable_4xUMnGU4FXfN1flCswaEPQ_x9-rpi2o'
d = json.load(open(sys.argv[1], encoding='utf8'))
rows = [{'op': 'update', 'payload': u} for u in d['updates']] + [{'op': 'insert', 'payload': i} for i in d['inserts']]
for i in range(0, len(rows), 500):
    body = json.dumps(rows[i:i + 500], ensure_ascii=False).encode('utf8')
    req = urllib.request.Request(URL, data=body, method='POST', headers={
        'apikey': KEY, 'Content-Type': 'application/json', 'Prefer': 'return=minimal'})
    for attempt in range(4):
        try:
            urllib.request.urlopen(req, timeout=60).read()
            break
        except Exception as e:  # noqa: BLE001
            print('batch', i, 'attempt', attempt, e, flush=True)
            time.sleep(5)
    else:
        sys.exit(f'batch {i} failed')
print('staged', len(rows))

"""All named directory places inside the State of Palestine's governorates (OpenStreetMap boundaries
tagged ISO3166-2=PS-*), each with its governorate and nearest town or village.
Usage: python3 -I extract_all.py PBF LOCALITIES_JSON OUT_JSON"""
import json, math, sys
import osmium
import shapely.wkb
from shapely.geometry import Point
from shapely.prepared import prep

PBF, LOC, OUT = sys.argv[1:4]
GOV = {'PS-BTH': 'bethlehem', 'PS-DEB': 'deirbalah', 'PS-GZA': 'gaza', 'PS-HBN': 'hebron', 'PS-JEN': 'jenin',
       'PS-JRH': 'jericho', 'PS-JEM': 'jerusalem', 'PS-KYS': 'khanyounis', 'PS-NBS': 'nablus', 'PS-NGZ': 'northgaza',
       'PS-QQA': 'qalqilya', 'PS-RFH': 'rafah', 'PS-RBH': 'ramallah', 'PS-SLT': 'salfit', 'PS-TBS': 'tubas',
       'PS-TKM': 'tulkarm'}

wkb = osmium.geom.WKBFactory()
areas = {}


class Areas(osmium.SimpleHandler):
    def area(self, a):
        code = a.tags.get('ISO3166-2')
        if code in GOV and a.from_way() is False:
            try:
                g = shapely.wkb.loads(wkb.create_multipolygon(a), hex=True)
            except Exception as e:  # noqa: BLE001
                print('bad area', code, e)
                return
            areas[GOV[code]] = areas[GOV[code]].union(g) if GOV[code] in areas else g


Areas().apply_file(PBF, locations=True, idx='flex_mem')
print('governorates found:', sorted(areas))
prepared = {k: prep(v) for k, v in areas.items()}
boxes = {k: v.bounds for k, v in areas.items()}


def gov_of(lat, lon):
    p = Point(lon, lat)
    for k, g in prepared.items():
        w, s, e, n = boxes[k]
        if w <= lon <= e and s <= lat <= n and g.contains(p):
            return k
    return None


def km(a, b):
    dl = math.radians(b[0] - a[0]); dn = math.radians(b[1] - a[1])
    h = math.sin(dl / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dn / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


locs = [(n, la, lo, gov_of(la, lo)) for n, la, lo, _ in json.load(open(LOC))]
locs = [l for l in locs if l[3]]
print('localities inside Palestine:', len(locs))


def locality(lat, lon, gov):
    best = min(((km((lat, lon), (la, lo)), n) for n, la, lo, g in locs if g == gov), default=None)
    return best[1] if best and best[0] <= 4 else None


AMENITY = {'restaurant', 'cafe', 'fast_food', 'ice_cream', 'pharmacy', 'hospital', 'clinic', 'doctors', 'dentist',
           'bank', 'bureau_de_change', 'townhall', 'courthouse', 'police', 'post_office', 'university', 'college',
           'school', 'fuel', 'library', 'fire_station'}
TOURISM = {'hotel', 'guest_house', 'museum', 'hostel'}
KEEP = ['name', 'name:ar', 'name:en', 'amenity', 'shop', 'office', 'tourism', 'healthcare', 'cuisine', 'phone',
        'contact:phone', 'mobile', 'contact:mobile', 'contact:whatsapp', 'website', 'contact:website', 'url',
        'contact:facebook', 'facebook', 'contact:instagram', 'email', 'contact:email', 'opening_hours',
        'addr:street', 'addr:city', 'addr:housenumber', 'brand', 'operator', 'government', 'wheelchair', 'delivery',
        'takeaway', 'outdoor_seating', 'wikidata', 'description', 'description:ar']


def wanted(t):
    if 'name' not in t and 'name:ar' not in t:
        return False
    return t.get('amenity') in AMENITY or 'shop' in t or 'office' in t or t.get('tourism') in TOURISM


out = []


class Places(osmium.SimpleHandler):
    def keep(self, kind, oid, tags, lat, lon):
        t = {k: v for k, v in tags}
        if not wanted(t):
            return
        g = gov_of(lat, lon)
        if not g:
            return
        out.append({'osm': f'{kind}/{oid}', 'lat': round(lat, 6), 'lon': round(lon, 6), 'city': g,
                    'locality': locality(lat, lon, g), 't': {k: t[k] for k in KEEP if k in t}})

    def node(self, n):
        if n.location.valid():
            self.keep('node', n.id, n.tags, n.location.lat, n.location.lon)

    def way(self, w):
        pts = [(nd.lat, nd.lon) for nd in w.nodes if nd.location.valid()]
        if pts:
            self.keep('way', w.id, w.tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


Places().apply_file(PBF, locations=True, idx='flex_mem')
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print('places:', len(out)); print(Counter(o['city'] for o in out).most_common())
# Governorate and locality for every existing place with coordinates, done here once the boundaries are loaded.
if len(sys.argv) > 4:
    ex = json.load(open(sys.argv[4]))
    res = []
    for e in ex:
        if e.get('lat') is None:
            continue
        g = gov_of(e['lat'], e['lon'])
        res.append({'id': e['id'], 'city': g, 'locality': locality(e['lat'], e['lon'], g) if g else None})
    json.dump(res, open(sys.argv[5], 'w'), ensure_ascii=False)
    print('existing located:', len(res), Counter(r['city'] for r in res).most_common())

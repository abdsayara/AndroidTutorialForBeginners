"""Merges OpenStreetMap places and Wikidata items into the directory's rows, one row per place.
Usage: python3 -I build.py places.json wd_gov.json wd_co.json rows.json"""
import json, math, re, sys
from collections import Counter

osm_path, gov_path, co_path, out_path = sys.argv[1:5]

DIAC = re.compile('[ً-ْٰـ]')


def norm(s):
    s = DIAC.sub('', s or '').lower()
    s = re.sub('[أإآٱ]', 'ا', s).replace('ة', 'ه').replace('ى', 'ي').replace('ؤ', 'و').replace('ئ', 'ي')
    s = re.sub(r'[^\w\s]', ' ', s)
    return ' '.join(s.split())


def phones(*vals):
    out = []
    for v in vals:
        for p in re.split(r'[;,/،]| or ', v or ''):
            d = re.sub(r'[^\d+]', '', p)
            if d.startswith('+'):
                d = '00' + d[1:]
            for cc in ('00970', '00972'):
                if d.startswith(cc):
                    d = '0' + d[len(cc):]
            if 7 <= len(d) <= 12 and d not in out:
                out.append(d)
    return out


def km(a, b):
    dl = math.radians(b[0] - a[0]); dn = math.radians(b[1] - a[1])
    h = math.sin(dl / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dn / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


FOOD = {'restaurant', 'cafe', 'fast_food', 'ice_cream'}
FOOD_SHOP = {'bakery', 'pastry', 'confectionery', 'coffee'}
HEALTH = {'hospital', 'clinic', 'doctors', 'dentist'}
GOV = {'townhall', 'courthouse', 'police', 'post_office', 'fire_station'}
EDU = {'university', 'college', 'school', 'library'}


def category(t):
    a, s, o, tr = t.get('amenity'), t.get('shop'), t.get('office'), t.get('tourism')
    if a in FOOD: return 'food', a
    if s in FOOD_SHOP: return 'food', s
    if a == 'pharmacy' or t.get('healthcare') == 'pharmacy': return 'pharmacy', 'pharmacy'
    if a in HEALTH: return 'health', a
    if a in ('bank', 'bureau_de_change'): return 'banks', a
    if a in GOV: return 'gov', a
    if o == 'government': return 'gov', 'office'
    if o == 'diplomatic': return 'embassies', 'embassy'
    if a in EDU: return 'education', a
    if a == 'fuel': return 'fuel', 'fuel'
    if tr: return 'hotels', tr
    if o: return 'companies', o
    if s: return 'shops', s
    return None, None


def first(t, *keys):
    for k in keys:
        if t.get(k):
            return t[k].split(';')[0].strip()
    return None


rows = []
for e in json.load(open(osm_path)):
    t = e['t']
    cat, kind = category(t)
    if not cat:
        continue
    name = t.get('name:ar') or t.get('name')
    en = t.get('name:en') or (t['name'] if t.get('name') and not re.search('[؀-ۿ]', t['name']) else None)
    if name == en and t.get('name:ar'):
        name = t['name:ar']
    addr = ' '.join(x for x in [t.get('addr:street'), t.get('addr:housenumber')] if x) or None
    rows.append({
        'name': name, 'name_en': en if en != name else None, 'category': cat, 'kind': kind, 'city': e['city'], 'locality': e.get('locality'),
        'lat': e['lat'], 'lon': e['lon'], 'address': addr,
        'phones': phones(t.get('phone'), t.get('contact:phone'), t.get('mobile'), t.get('contact:mobile')),
        'whatsapp': (phones(t.get('contact:whatsapp')) or [None])[0],
        'website': first(t, 'website', 'contact:website', 'url'),
        'facebook': first(t, 'contact:facebook', 'facebook'),
        'email': first(t, 'email', 'contact:email'),
        'opening_hours': t.get('opening_hours'), 'cuisine': t.get('cuisine'),
        'extra': {k: t[k] for k in ('brand', 'operator', 'delivery', 'takeaway', 'outdoor_seating', 'wheelchair', 'description:ar', 'description') if k in t},
        'sources': [{'src': 'osm', 'ref': e['osm']}], 'wd': t.get('wikidata'),
    })

# ---- duplicates inside OpenStreetMap (the same place drawn twice: a point and a building)
def score(r):
    return sum(bool(r[k]) for k in ('phones', 'website', 'opening_hours', 'address', 'facebook', 'email'))


rows.sort(key=lambda r: -score(r))
kept, cells = [], {}
for r in rows:
    r['norm_name'] = norm(r['name'])
    key = (round(r['lat'] * 100), round(r['lon'] * 100))
    dup = None
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for k in cells.get((key[0] + dx, key[1] + dy), []):
                if k['norm_name'] == r['norm_name'] and km((k['lat'], k['lon']), (r['lat'], r['lon'])) < 0.08:
                    dup = k
    same_phone = None
    if not dup and r['phones']:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for k in cells.get((key[0] + dx, key[1] + dy), []):
                    if set(k['phones']) & set(r['phones']) and k['category'] == r['category']:
                        same_phone = k
        dup = same_phone
    if dup:
        dup['sources'] += r['sources']
        for f in ('website', 'opening_hours', 'address', 'facebook', 'email', 'whatsapp', 'cuisine', 'name_en', 'wd'):
            dup[f] = dup[f] or r[f]
        dup['phones'] += [p for p in r['phones'] if p not in dup['phones']]
        continue
    kept.append(r)
    cells.setdefault(key, []).append(r)
osm_dups = len(rows) - len(kept)

# ---- Wikidata
CITY = {'رام الله': 'ramallah', 'البيرة': 'ramallah', 'بيتونيا': 'ramallah', 'نابلس': 'nablus', 'الخليل': 'hebron',
        'جنين': 'jenin', 'جِنِين': 'jenin', 'بيت لحم': 'bethlehem', 'طولكرم': 'tulkarm'}
DIPLO = ('diplomatic mission', 'de facto embassy', 'consulate general', 'embassy', 'Consulate General', 'Delegation of the European Union', 'apostolic delegation')
GOV_T = ('ministry', 'government agency', 'court', 'constitutional court', 'supreme court', 'central bank', 'customs agency',
         'anti-corruption agency', 'national library', 'chamber of commerce', 'executive branch', 'police', 'organization')
SKIP_T = ('war crime', 'torture', 'navy', 'paramilitary organization', 'intelligence agency', 'security agency', 'Cabinet of Palestine')


def wd_items(path):
    items = {}
    for b in json.load(open(path))['results']['bindings']:
        q = b['x']['value'].rsplit('/', 1)[1]
        it = items.setdefault(q, {'q': q, 'types': set(), 'phones': []})
        for k in ('ar', 'en', 'web', 'coord', 'hqL'):
            if k in b and k not in it:
                it[k] = b[k]['value']
        if 'type' in b:
            it['types'].add(b['type']['value'])
        if 'phone' in b:
            it['phones'] += phones(b['phone']['value'])
    return items.values()


def wd_category(it, companies):
    ts = it['types']
    if ts & set(SKIP_T):
        return None, None
    if any(any(d in t for d in DIPLO) for t in ts): return 'embassies', 'embassy'
    if 'hospital' in ts: return 'health', 'hospital'
    if ts & {'university', 'public university', 'school'}: return 'education', 'university' if 'school' not in ts else 'school'
    if 'bank' in ts: return 'banks', 'bank'
    if ts & {'resort'}: return 'hotels', 'resort'
    if it.get('ar', '').startswith('بلدية'): return 'gov', 'municipality'
    if it.get('ar', '').startswith('وزارة') or 'ministry' in ts: return 'gov', 'ministry'
    if ts & set(GOV_T): return 'gov', 'agency'
    if companies: return 'companies', 'company'
    return None, None


by_wd = {r['wd']: r for r in kept if r.get('wd')}
by_name = {}
for r in kept:
    by_name.setdefault(r['norm_name'], []).append(r)
wd_new = wd_merged = 0
for path, companies in ((gov_path, False), (co_path, True)):
    for it in wd_items(path):
        if not it.get('ar') or it['ar'] in ('شركة حكومية',):
            continue
        cat, kind = wd_category(it, companies)
        if not cat:
            continue
        lat = lon = None
        if it.get('coord'):
            m = re.match(r'Point\(([-\d.]+) ([-\d.]+)\)', it['coord'])
            if m:
                lon, lat = float(m.group(1)), float(m.group(2))
        city = CITY.get(it.get('hqL', ''))
        src = {'src': 'wikidata', 'ref': it['q']}
        match = by_wd.get(it['q']) or next((r for r in by_name.get(norm(it['ar']), []) if not city or r['city'] == city), None)
        if match:
            wd_merged += 1
            match['sources'].append(src)
            match['website'] = match['website'] or it.get('web')
            match['phones'] += [p for p in it['phones'] if p not in match['phones']]
            match['name_en'] = match['name_en'] or it.get('en')
            if match['category'] in ('companies', 'shops') and cat in ('gov', 'banks', 'embassies'):
                match['category'], match['kind'] = cat, kind
            continue
        wd_new += 1
        kept.append({
            'name': it['ar'], 'name_en': it.get('en'), 'category': cat, 'kind': kind, 'city': city, 'lat': lat, 'lon': lon,
            'address': it.get('hqL'), 'phones': it['phones'], 'whatsapp': None, 'website': it.get('web'), 'facebook': None,
            'email': None, 'opening_hours': None, 'cuisine': None, 'extra': {}, 'sources': [src], 'norm_name': norm(it['ar']), 'locality': None,
        })

for r in kept:
    r.pop('wd', None)
json.dump(kept, open(out_path, 'w'), ensure_ascii=False)
print('osm duplicates merged', osm_dups, '| wikidata merged', wd_merged, 'new', wd_new, '| rows', len(kept))
print(Counter(r['category'] for r in kept).most_common())
print(Counter(r['city'] for r in kept).most_common())
f = lambda k: sum(1 for r in kept if r[k])
print('phones', f('phones'), 'website', f('website'), 'hours', f('opening_hours'), 'address', f('address'), 'facebook', f('facebook'))

"""Merge the Yellow Pages import with the directory without duplicates.

Usage: python3 -I merge.py YPDATA_DIR EXISTING_JSON OUT_JSON [LOCALITIES_JSON]
EXISTING_JSON: all current places (id, name, name_en, city, phones, address, opening_hours, category).
OUT_JSON: {"updates": [...], "inserts": [...]} ready for staging.
"""
import collections, glob, json, re, sys

YP, EXISTING, OUT = sys.argv[1:4]
DIAC = re.compile('[ً-ْٰـ]')


def norm(s):
    s = DIAC.sub('', s or '').lower()
    s = re.sub('[أإآٱ]', 'ا', s).replace('ة', 'ه').replace('ى', 'ي').replace('ؤ', 'و').replace('ئ', 'ي')
    s = re.sub(r'[^\w\s]', ' ', s)
    return ' '.join(s.split())


def phones(vals):
    out = []
    for v in vals:
        for p in re.split(r'[;,/،]| or |\|', v or ''):
            d = re.sub(r'[^\d+]', '', p)
            if d.startswith('+'):
                d = '00' + d[1:]
            for cc in ('00970', '00972', '970', '972'):
                if d.startswith(cc) and len(d) - len(cc) in (8, 9):
                    d = '0' + d[len(cc):]
            if 7 <= len(d) <= 12 and d not in out and set(d) - {'0'}:
                out.append(d)
    return out


CITY = {
    'رام الله والبيرة': 'ramallah', 'رام الله': 'ramallah', 'البيرة': 'ramallah', 'نابلس': 'nablus', 'الخليل': 'hebron',
    'بيت لحم': 'bethlehem', 'طولكرم': 'tulkarm', 'جنين': 'jenin', 'قلقيلية': 'qalqilya', 'سلفيت': 'salfit',
    'أريحا': 'jericho', 'اريحا': 'jericho', 'أريحا والأغوار': 'jericho', 'طوباس': 'tubas', 'القدس': 'jerusalem',
    'غزة': 'gaza', 'شمال غزة': 'northgaza', 'خان يونس': 'khanyounis', 'رفح': 'rafah', 'دير البلح': 'deirbalah',
    'الوسطى': 'deirbalah', 'غزة الوسطى': 'deirbalah', 'المحافظة الوسطى': 'deirbalah',
}
OUTSIDE = {'عمان', 'يافا', 'حيفا', 'عكا', 'الناصرة', 'اللد', 'الرملة', 'بئر السبع'}

FOOD = set(range(596, 629)) - {605} | {208, 599, 606}
MAP = [
    ('pharmacy', {268}),
    ('embassies', {222}),
    ('fuel', {329}),
    ('hotels', {273}),
    ('banks', {194, 195, 196, 197, 198, 199}),
    ('gov', {221, 223, 224, 225, 226, 543, 560, 573, 335}),
    ('food', FOOD),
    ('health', set(range(228, 263)) - {229, 231} | {264, 266, 269, 270, 296, 532, 539, 595}),
    ('education', {345, 346, 347, 348, 361, 362, 364, 365, 553, 835}),
    ('shops', {8, 9, 26, 27, 29, 30, 31, 32, 33, 64, 65, 66, 67, 72, 73, 75, 76, 81, 94, 110, 124, 126, 128, 129, 132,
               134, 154, 155, 156, 202, 203, 205, 207, 212, 215, 217, 282, 283, 284, 288, 294, 317, 376, 402, 517, 538,
               555, 567, 568, 229, 263, 316, 323, 585, 291, 299}),
]


def category(cats):
    ids = [c for c, _ in cats]
    for name, s in MAP:
        if any(i in s for i in ids):
            return name
    return 'companies'


DAYS = {'sun': 'Su', 'mon': 'Mo', 'tue': 'Tu', 'wed': 'We', 'thu': 'Th', 'fri': 'Fr', 'sat': 'Sa'}


def hours(raw):
    if not raw:
        return None
    rules = []
    for d, rest in re.findall(r'(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*\s*:\s*(.*?)(?=(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*\s*:|$)', raw, re.I):
        rest = rest.strip()
        rs = re.findall(r'(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})', rest)
        if rs:
            spans = ','.join(f'{int(a):02d}:{b}-{(24 if int(c) == 0 and d2 == "00" else int(c)):02d}:{d2}' for a, b, c, d2 in rs)
            rules.append(f'{DAYS[d[:3].lower()]} {spans}')
        elif re.search(r'closed|مغلق|off', rest, re.I):
            rules.append(f'{DAYS[d[:3].lower()]} off')
    return '; '.join(rules) or None


def clean_addr(a):
    if not a:
        return None
    parts = [p.strip() for p in a.split(',') if p.strip()]
    parts = [p for p in parts if not re.fullmatch(r'[طع]\.\s*0?', p) and re.search(r'\w', p)]
    s = '، '.join(re.sub(r'^(ط|ع|ش)\.\s*', lambda m: {'ط': 'طابق ', 'ع': 'عمارة ', 'ش': 'شارع '}[m.group(1)], p) for p in parts)
    return s or None


# ------------------------------------------------------------ load Yellow Pages rows
yp = {}
for f in sorted(glob.glob(f'{YP}/pages/*.jsonl'), key=lambda p: int(re.search(r'(\d+)\.jsonl', p).group(1))):
    for line in open(f, encoding='utf8'):
        r = json.loads(line)
        yp.setdefault(r['yp_id'], r)
print('yellow pages companies:', len(yp))

existing = json.load(open(EXISTING, encoding='utf8'))
CENTRES = {'ramallah': (31.903, 35.205), 'nablus': (32.221, 35.254), 'hebron': (31.532, 35.095), 'bethlehem': (31.705, 35.202),
           'tulkarm': (32.311, 35.028), 'jenin': (32.461, 35.296), 'jerusalem': (31.778, 35.235), 'qalqilya': (32.19, 34.97),
           'salfit': (32.085, 35.18), 'jericho': (31.857, 35.444), 'tubas': (32.321, 35.369), 'northgaza': (31.54, 34.5),
           'gaza': (31.502, 34.467), 'deirbalah': (31.418, 34.351), 'khanyounis': (31.346, 34.306), 'rafah': (31.297, 34.243)}


def centre_of(lat, lon):
    return min(CENTRES, key=lambda c: (CENTRES[c][0] - lat) ** 2 + (CENTRES[c][1] - lon) ** 2)


# A neighbourhood counts as a town or village only when one of that name lies in the same governorate.
LOCALITIES = {}
for n, la, lo, *_ in (json.load(open(sys.argv[4], encoding='utf8')) if len(sys.argv) > 4 else []):
    LOCALITIES[(norm(n), centre_of(la, lo))] = n
by_name = collections.defaultdict(list)
by_phone = collections.defaultdict(list)
for e in existing:
    for n in {norm(e['name']), norm(e.get('name_en'))} - {''}:
        by_name[(e.get('city'), n)].append(e)
    for p in e.get('phones') or []:
        by_phone[p].append(e)

updates, inserts, cities = {}, [], collections.Counter()
for r in yp.values():
    area = r.get('area') or ''
    district = area.split(',')[-1].strip() if area else None
    if district in OUTSIDE:
        continue
    city = CITY.get(district)
    cities[district or '—'] += 1
    ph = phones(r['info'].get('هاتف', []) + r['info'].get('موبايل', []) + r['info'].get('جوال', []))
    cat = category(r['categories'])
    kind = r['categories'][0][1] if r['categories'] else None
    neighbourhood = area.split(',')[0].strip() if ',' in area else None
    addr = clean_addr(' , '.join(r['info'].get('العنوان', [])))
    if neighbourhood and addr and neighbourhood not in addr:
        addr = f'{addr}، {neighbourhood}'
    elif neighbourhood and not addr:
        addr = neighbourhood
    src = {'name': 'الصفحات الصفراء', 'url': f'https://yellowpages.com.ps/companies/{r["yp_id"]}'}
    # The listing shows only two days of hours; a partial week would read as closed on the others.
    oh = None

    n = norm(r['name'])
    match = next(iter(by_name.get((city, n), [])), None)
    if not match:
        match = next((e for p in ph for e in by_phone.get(p, []) if e.get('category') == cat or e.get('city') == city), None)
    if match:
        u = updates.setdefault(match['id'], {'id': match['id'], 'phones': list(match.get('phones') or []), 'sources': []})
        for p in ph:
            if p not in u['phones']:
                u['phones'].append(p)
        if not match.get('address') and addr:
            u['address'] = addr
        if not match.get('opening_hours') and oh:
            u['opening_hours'] = oh
        u['sources'].append(src)
        continue
    inserts.append({
        'name': r['name'], 'category': cat, 'kind': kind, 'city': city, 'address': addr, 'phones': ph,
        'opening_hours': oh, 'norm_name': n, 'status': 'active', 'verified': False,
        'locality': LOCALITIES.get((norm(neighbourhood), city)) if neighbourhood and city else None,
        'extra': {k: v for k, v in {'yp_id': r['yp_id'], 'yp_categories': [c for _, c in r['categories']],
                                    'description': r.get('desc'), 'logo': r.get('logo')}.items() if v},
        'sources': [src],
    })

# Branch duplicates inside the import itself: same city, same name, same first phone.
seen, uniq = set(), []
for i in inserts:
    key = (i['city'], i['norm_name'], i['phones'][0] if i['phones'] else i['address'])
    if key in seen:
        continue
    seen.add(key)
    uniq.append(i)

print('cities:', cities.most_common(30))
print('matched existing places:', len(updates), '| new places:', len(uniq), '(dropped', len(inserts) - len(uniq), 'repeats)')
print('new by category:', collections.Counter(i['category'] for i in uniq).most_common())
print('new by city:', collections.Counter(i['city'] for i in uniq).most_common())
print('with hours:', sum(1 for i in uniq if i['opening_hours']))
json.dump({'updates': list(updates.values()), 'inserts': uniq}, open(OUT, 'w', encoding='utf8'), ensure_ascii=False)

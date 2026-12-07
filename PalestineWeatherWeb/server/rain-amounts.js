// Rain amounts sent by the طقس الوطن reporters: one total per station for each rain spell,
// kept in a shared spreadsheet. Only the readings the team approved are used, and only the
// station, its governorate and the millimetres leave the server: the reporters' names and
// the team's notes never do.

/** The sheet's CSV export; RAIN_SHEET_CSV may point to another (e.g. a copy with only the needed columns). */
export const SHEET_CSV_URL = process.env.RAIN_SHEET_CSV
  ?? 'https://docs.google.com/spreadsheets/d/1n1Fufr08E3udrLxI7cEkSVILZodqqkYPQkz5nczPKHY/export?format=csv&gid=18315573';

const APPROVED = 'معتمد';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** Names the reporters use that the places list spells differently (or a part of a town). */
const ALIASES = {
  'واد فوكين': 'وادي فوكين',
  'البادية – خشم الكرم': 'خشم الكرم',
  'البادية – عرب النجادة': 'النجادة',
  'ديربلوط': 'دير بلوط',
  'ديراستيا': 'دير إستيا',
  'وسط الخليل': 'الخليل',
  'السيلة الحارثية': 'سيلة الحارثية',
  'جنين – المدينة': 'جنين',
  'كفرذان': 'كفر دان',
  'عقابا': 'عقابه',
  'شرق الشيوخ': 'الشيوخ',
};
/** Neighbourhoods that are not in the places list: their own point. */
const POINTS = {
  'ضاحية الزيتون': [31.5555, 35.0985],
  'نمرة': [31.5180, 35.0950],
};

/** Plain CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const norm = (s) => String(s ?? '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();

/** Each governorate's middle, to tell apart villages that share a name (الرامة in جنين, not in the Galilee). */
const GOV_CENTRES = {
  'جنين': [32.46, 35.3], 'طوباس': [32.32, 35.37], 'طولكرم': [32.31, 35.03], 'نابلس': [32.22, 35.26],
  'قلقيلية': [32.19, 34.97], 'سلفيت': [32.08, 35.18], 'رام الله': [31.9, 35.2], 'رام الله والبيرة': [31.9, 35.2],
  'أريحا': [31.86, 35.46], 'القدس': [31.78, 35.23], 'بيت لحم': [31.7, 35.2], 'الخليل': [31.53, 35.1],
  'شمال غزة': [31.55, 34.5], 'غزة': [31.5, 34.46], 'دير البلح': [31.42, 34.35], 'خان يونس': [31.34, 34.3],
  'رفح': [31.28, 34.25], 'وادي عارة': [32.5, 35.08],
};

/** A lookup from a station's name (and governorate) to [lat, lon], over the places list ([name, lat, lon, kind]). */
export function placeIndex(places) {
  const byName = new Map();
  for (const p of places) {
    const k = norm(p[0]);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(p);
  }
  // Cities before towns before villages, when nothing else tells them apart.
  const rank = { c: 0, t: 1, v: 2 };
  return (name, gov) => {
    const n = String(name).trim();
    if (POINTS[n]) return POINTS[n];
    const all = byName.get(norm(ALIASES[n] ?? n));
    if (!all) return null;
    const c = GOV_CENTRES[String(gov ?? '').trim()];
    const score = (p) => (c ? (p[1] - c[0]) ** 2 + (p[2] - c[1]) ** 2 : rank[p[3]] ?? 3);
    const best = all.reduce((a, b) => (score(b) < score(a) ? b : a));
    return [best[1], best[2]];
  };
}

const iso = (s) => {
  const m = String(s ?? '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
};

/** «4–5 ديسمبر», «29 نوفمبر – 1 ديسمبر», or one day «6 نوفمبر». */
export function spellLabel(from, to) {
  if (!from) return '';
  const [, fm, fd] = from.split('-').map(Number);
  if (!to || to === from) return `${fd} ${MONTHS[fm - 1]}`;
  const [, tm, td] = to.split('-').map(Number);
  return fm === tm ? `${fd}–${td} ${MONTHS[fm - 1]}` : `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]}`;
}

const r1 = (x) => Math.round(x * 10) / 10;

/**
 * The approved totals, spell by spell (newest first), and each station's sum for the season.
 * @param {string} csv the sheet's CSV
 * @param {(name:string, gov:string) => [number, number] | null} locate a station's point
 */
export function parseRainSheet(csv, locate = () => null) {
  const [head = [], ...rows] = parseCsv(csv);
  const col = (re) => head.findIndex((h) => re.test(h));
  const C = {
    spell: col(/الحالة الجوية/), station: col(/اسم المحطة/), gov: col(/المحافظة/), mm: col(/الكمية/),
    status: col(/حالة الاعتماد/), from: col(/بداية الفترة/), to: col(/نهاية الفترة/),
  };
  if ([C.spell, C.station, C.mm, C.status].some((i) => i < 0)) throw new Error('rain sheet: missing columns');

  const spells = new Map();
  for (const r of rows) {
    if ((r[C.status] ?? '').trim() !== APPROVED) continue;
    const id = (r[C.spell] ?? '').trim();
    const name = (r[C.station] ?? '').replace(/\s+/g, ' ').trim();
    const mm = Number(String(r[C.mm] ?? '').replace(',', '.'));
    if (!id || !name || !Number.isFinite(mm) || mm < 0 || mm > 1000) continue;
    let s = spells.get(id);
    if (!s) spells.set(id, s = { id, from: null, to: null, stations: new Map() });
    const from = iso(r[C.from]), to = iso(r[C.to]);
    if (from && (!s.from || from < s.from)) s.from = from;
    if (to && (!s.to || to > s.to)) s.to = to;
    // A station sent twice for one spell: the later approved reading stands.
    s.stations.set(name, { name, gov: (r[C.gov] ?? '').trim(), mm: r1(mm) });
  }

  const point = (name, gov) => {
    const p = locate(name, gov);
    return p ? { lat: p[0], lon: p[1] } : {};
  };
  const events = [...spells.values()]
    .map((s) => ({
      id: s.id, from: s.from, to: s.to, label: spellLabel(s.from, s.to),
      stations: [...s.stations.values()].map((x) => ({ ...x, ...point(x.name, x.gov) })).sort((a, b) => b.mm - a.mm || a.name.localeCompare(b.name, 'ar')),
    }))
    .filter((e) => e.stations.length)
    .sort((a, b) => (b.from ?? b.id).localeCompare(a.from ?? a.id));

  const season = new Map();
  for (const e of events) {
    for (const x of e.stations) {
      const t = season.get(x.name) ?? { name: x.name, gov: x.gov, mm: 0, n: 0, ...point(x.name, x.gov) };
      t.mm = r1(t.mm + x.mm);
      t.n++;
      season.set(x.name, t);
    }
  }
  return {
    events,
    season: [...season.values()].sort((a, b) => b.mm - a.mm || a.name.localeCompare(b.name, 'ar')),
  };
}

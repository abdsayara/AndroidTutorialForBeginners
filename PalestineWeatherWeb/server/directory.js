// «دليل فلسطين»: places (restaurants, shops, pharmacies, ministries, companies…) kept in our own
// database (Supabase), gathered once from OpenStreetMap (ODbL) and Wikidata (CC0), without
// duplicates. A copy ships with the site (server/data/directory.json) and is used whenever the
// database cannot be reached, so the directory never depends on anyone else's website.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const SNAPSHOT = path.join(ROOT, 'data', 'directory.json.gz');

// The publishable key only reads the active places (row-level security); it is meant to be public.
export const DB_URL = process.env.DIRECTORY_URL ?? 'https://punxhbziwpaystcfupth.supabase.co';
export const DB_KEY = process.env.DIRECTORY_KEY ?? 'sb_publishable_4xUMnGU4FXfN1flCswaEPQ_x9-rpi2o';
const COLS = 'id,name,name_en,category,kind,city,locality,lat,lon,address,phones,whatsapp,website,facebook,email,opening_hours,cuisine,extra,sources,verified';

export const CATEGORIES = [
  { id: 'food', name: 'مطاعم ومقاهٍ', emoji: '🍽️' },
  { id: 'shops', name: 'محلات', emoji: '🛍️' },
  { id: 'pharmacy', name: 'صيدليات', emoji: '💊' },
  { id: 'health', name: 'مستشفيات وعيادات', emoji: '🏥' },
  { id: 'banks', name: 'بنوك وصرافون', emoji: '🏦' },
  { id: 'gov', name: 'وزارات وجهات حكومية', emoji: '🏛️' },
  { id: 'companies', name: 'شركات ومكاتب', emoji: '🏢' },
  { id: 'education', name: 'جامعات ومدارس', emoji: '🎓' },
  { id: 'hotels', name: 'فنادق', emoji: '🏨' },
  { id: 'fuel', name: 'محطات وقود', emoji: '⛽' },
  { id: 'embassies', name: 'سفارات وممثليات', emoji: '🏳️' },
];
export const DIR_CITIES = [
  { id: 'ramallah', name: 'رام الله والبيرة', lat: 31.903, lon: 35.205 },
  { id: 'nablus', name: 'نابلس', lat: 32.221, lon: 35.254 },
  { id: 'hebron', name: 'الخليل', lat: 31.532, lon: 35.095 },
  { id: 'bethlehem', name: 'بيت لحم', lat: 31.705, lon: 35.202 },
  { id: 'tulkarm', name: 'طولكرم', lat: 32.311, lon: 35.028 },
  { id: 'jenin', name: 'جنين', lat: 32.461, lon: 35.296 },
  { id: 'jerusalem', name: 'القدس', lat: 31.778, lon: 35.235 },
  { id: 'qalqilya', name: 'قلقيلية', lat: 32.190, lon: 34.970 },
  { id: 'salfit', name: 'سلفيت', lat: 32.085, lon: 35.180 },
  { id: 'jericho', name: 'أريحا', lat: 31.857, lon: 35.444 },
  { id: 'tubas', name: 'طوباس', lat: 32.321, lon: 35.369 },
  { id: 'northgaza', name: 'شمال غزة', lat: 31.540, lon: 34.500 },
  { id: 'gaza', name: 'غزة', lat: 31.502, lon: 34.467 },
  { id: 'deirbalah', name: 'دير البلح', lat: 31.418, lon: 34.351 },
  { id: 'khanyounis', name: 'خان يونس', lat: 31.346, lon: 34.306 },
  { id: 'rafah', name: 'رفح', lat: 31.297, lon: 34.243 },
];

/** The finer type of a place, in Arabic. */
const KINDS = {
  restaurant: 'مطعم', cafe: 'مقهى', fast_food: 'وجبات سريعة', ice_cream: 'بوظة', bakery: 'مخبز', pastry: 'حلويات', confectionery: 'حلويات', coffee: 'محمصة قهوة',
  pharmacy: 'صيدلية', hospital: 'مستشفى', clinic: 'عيادة', doctors: 'طبيب', dentist: 'طبيب أسنان',
  bank: 'بنك', bureau_de_change: 'صرّاف', townhall: 'بلدية', courthouse: 'محكمة', police: 'شرطة', post_office: 'بريد', fire_station: 'دفاع مدني',
  office: 'مكتب حكومي', ministry: 'وزارة', agency: 'هيئة حكومية', municipality: 'بلدية', embassy: 'بعثة دبلوماسية',
  university: 'جامعة', college: 'كلية', school: 'مدرسة', library: 'مكتبة عامة', fuel: 'محطة وقود',
  hotel: 'فندق', guest_house: 'بيت ضيافة', hostel: 'نُزل', museum: 'متحف', resort: 'منتجع',
  company: 'شركة', ngo: 'مؤسسة أهلية', association: 'جمعية', insurance: 'تأمين', lawyer: 'محاماة', estate_agent: 'عقارات', it: 'تقنية معلومات',
  telecommunication: 'اتصالات', educational_institution: 'مركز تعليمي', travel_agent: 'سياحة وسفر', accountant: 'محاسبة', architect: 'هندسة', engineer: 'هندسة',
  supermarket: 'سوبرماركت', convenience: 'بقالة', clothes: 'ملابس', shoes: 'أحذية', mobile_phone: 'هواتف', electronics: 'إلكترونيات', jewelry: 'مجوهرات',
  furniture: 'أثاث', hardware: 'أدوات', butcher: 'ملحمة', greengrocer: 'خضار وفواكه', hairdresser: 'صالون', beauty: 'تجميل', optician: 'نظارات',
  car_repair: 'تصليح سيارات', car: 'سيارات', car_parts: 'قطع سيارات', books: 'كتب', stationery: 'قرطاسية', gift: 'هدايا', florist: 'ورود',
  cosmetics: 'مستحضرات تجميل', toys: 'ألعاب', sports: 'رياضة', computer: 'حاسوب', tailor: 'خياط', laundry: 'مصبغة', dry_cleaning: 'تنظيف ملابس',
  chemist: 'مواد صحية', bag: 'حقائب', boutique: 'بوتيك', variety_store: 'أدوات منزلية', household: 'أدوات منزلية', kiosk: 'كشك', mall: 'مجمع تجاري',
  department_store: 'متجر كبير', tobacco: 'دخان', copyshop: 'تصوير ومطبعة', photo: 'تصوير', dairy: 'ألبان', nuts: 'محمص', spices: 'بهارات', tyres: 'إطارات',
};
export const kindName = (k) => KINDS[k] ?? (/[\u0600-\u06FF]/.test(k ?? '') ? k : null);

const DIAC = /[ً-ْٰـ]/g;
/** Arabic and Latin names made comparable: no diacritics, one form of alef, taa marbuta and yaa. */
export function norm(s) {
  return String(s ?? '').replace(DIAC, '').toLowerCase()
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- opening hours (OpenStreetMap)

const DAY = { mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6, su: 0 };
const DAY_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5]; // the week as people here count it: Saturday first

function days(spec) {
  const out = new Set();
  for (const part of spec.split(',')) {
    const m = part.trim().toLowerCase().match(/^([a-z]{2})[a-z]*(?:\s*-\s*([a-z]{2})[a-z]*)?$/);
    if (!m || !(m[1] in DAY) || (m[2] && !(m[2] in DAY))) return null;
    let d = DAY[m[1]];
    const end = m[2] ? DAY[m[2]] : d;
    out.add(d);
    while (d !== end) { d = (d + 1) % 7; out.add(d); }
  }
  return out;
}

const minutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/**
 * «Sa-Th 08:00-01:00; Fr 09:00-01:00» → for each weekday (0 = Sunday) its opening ranges in
 * minutes from that day's midnight (an end past 24:00 runs into the next day). Null when the
 * text is not understood: the page then shows it as written.
 */
export function parseHours(text) {
  if (!text) return null;
  const t = text.trim();
  if (/^24\/7$/.test(t)) return Array.from({ length: 7 }, () => [[0, 1440]]);
  const week = Array.from({ length: 7 }, () => null);
  for (const rule of t.split(';').map((r) => r.trim()).filter(Boolean)) {
    if (/^PH\b/i.test(rule)) continue; // public holidays: not shown
    const m = rule.match(/^([A-Za-z,\-\s]+?)?\s*((?:\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*,?\s*)+|off|closed)$/i);
    if (!m) return null;
    const ds = m[1] ? days(m[1].trim()) : new Set([0, 1, 2, 3, 4, 5, 6]);
    if (!ds) return null;
    let ranges = [];
    if (!/^(off|closed)$/i.test(m[2])) {
      for (const r of m[2].split(',').map((x) => x.trim()).filter(Boolean)) {
        const [a, b] = r.split('-').map((x) => minutes(x.trim()));
        ranges.push([a, b <= a ? b + 1440 : b]);
      }
    }
    for (const d of ds) week[d] = ranges;
  }
  return week.some((w) => w) ? week.map((w) => w ?? []) : null;
}

/** Open at `now` (Palestine time: weekday 0 = Sunday, minutes since midnight)? Null if unknown. */
export function openAt(week, { day, min }) {
  if (!week) return null;
  if (week[day].some(([a, b]) => min >= a && min < b)) return true;
  const yesterday = (day + 6) % 7;
  return week[yesterday].some(([, b]) => b > 1440 && min + 1440 < b);
}

const clock = (m) => {
  const mm = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(mm / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (mm === 0) return '12 ليلاً';
  return `${h12}${mm % 60 ? `:${String(mm % 60).padStart(2, '0')}` : ''} ${h < 12 ? 'ص' : 'م'}`;
};

/** The week for the page: runs of days with the same hours, e.g. «السبت – الخميس: 10 ص – 11 م». */
export function hoursRows(week) {
  if (!week) return null;
  const text = (r) => (r.length ? r.map(([a, b]) => (a === 0 && b === 1440 ? '24 ساعة' : `${clock(a)} – ${clock(b)}`)).join('، ') : 'مغلق');
  const rows = [];
  for (const d of WEEK_ORDER) {
    const t = text(week[d]);
    const last = rows.at(-1);
    if (last && last.text === t) { last.to = d; last.days.push(d); } else rows.push({ from: d, to: d, text: t, days: [d] });
  }
  return rows.map((r) => ({ days: r.from === r.to ? DAY_AR[r.from] : `${DAY_AR[r.from]} – ${DAY_AR[r.to]}`, text: r.text, weekdays: r.days }));
}

/** Now in Palestine, as weekday and minutes. */
export function palestineClock(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Hebron', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { day: DAY[p.weekday.slice(0, 2).toLowerCase()], min: Number(p.hour) * 60 + Number(p.minute) };
}

// ---------------------------------------------------------------- the places

/** Every active place, read from our database page by page. */
export async function fetchAll(fetchImpl = fetch) {
  const PAGE = 1000;
  const get = async (offset, count = false) => {
    const res = await fetchImpl(`${DB_URL}/rest/v1/places?select=${COLS}&status=eq.active&order=id&limit=${PAGE}&offset=${offset}`, {
      headers: { apikey: DB_KEY, Accept: 'application/json', ...(count ? { Prefer: 'count=exact' } : {}) },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from the directory database`);
    const total = count ? Number(res.headers.get?.('content-range')?.split('/')[1]) : null;
    return { rows: await res.json(), total };
  };
  // The first page tells how many there are; the rest are fetched a few at a time, side by side.
  const first = await get(0, true);
  const all = [...first.rows];
  if (first.rows.length === PAGE) {
    const offsets = [];
    if (Number.isFinite(first.total)) for (let o = PAGE; o < first.total; o += PAGE) offsets.push(o);
    else for (let o = PAGE; ; o += PAGE) { const p = await get(o); all.push(...p.rows); if (p.rows.length < PAGE) break; }
    for (let i = 0; i < offsets.length; i += 8) {
      const pages = await Promise.all(offsets.slice(i, i + 8).map((o) => get(o)));
      for (const p of pages) all.push(...p.rows);
    }
  }
  if (!all.length) throw new Error('the directory is empty');
  return all;
}

export const readSnapshot = async () => JSON.parse(gunzipSync(await readFile(SNAPSHOT)).toString('utf8'));

/** Places made ready for searching: the normalised names and the parsed hours, once. */
export function prepare(rows) {
  return rows.map((r) => ({ ...r, _n: norm(`${r.name} ${r.name_en ?? ''}`), _k: norm(`${kindName(r.kind) ?? ''} ${r.locality ?? ''}`), _h: parseHours(r.opening_hours) }));
}

const km = (a, b, c, d) => {
  const r = Math.PI / 180;
  const x = (d - b) * r * Math.cos(((a + c) / 2) * r);
  const y = (c - a) * r;
  return 6371 * Math.hypot(x, y);
};

/** «Al-Ra'eesy St.;شارع ركب 22» → the Arabic one. */
export const cleanAddress = (a) => {
  if (!a) return null;
  const parts = String(a).split(';').map((x) => x.trim()).filter(Boolean);
  return parts.find((x) => /[\u0600-\u06FF]/.test(x)) ?? parts[0] ?? null;
};

/** What a list shows of a place. */
function card(p, now, from) {
  return {
    id: p.id, name: p.name, category: p.category, kind: kindName(p.kind), city: p.city, locality: p.locality ?? null,
    address: cleanAddress(p.address), phone: p.phones?.[0] ?? null, open: openAt(p._h, now),
    km: from && p.lat != null ? Math.round(km(from.lat, from.lon, p.lat, p.lon) * 10) / 10 : null,
  };
}

/**
 * The list: by category, city, words, «open now», nearest first when a point is given.
 * Places with a phone, hours or a website come first: they are the most useful to call.
 */
export function search(places, { cat, city, q, lat, lon, open, offset = 0, limit = 30 }, now = palestineClock()) {
  const words = norm(q).split(' ').filter(Boolean);
  const from = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  let list = places.filter((p) => (!cat || p.category === cat) && (!city || p.city === city)
    && words.every((w) => p._n.includes(w) || p._k.includes(w))
    && (!open || openAt(p._h, now) === true));
  const rich = (p) => (p.phones?.length ? 2 : 0) + (p._h ? 1 : 0) + (p.website ? 1 : 0) + (p.verified ? 3 : 0);
  if (from) {
    list = list.filter((p) => p.lat != null).map((p) => [p, km(from.lat, from.lon, p.lat, p.lon)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  } else {
    const starts = (p) => (words.length && p._n.startsWith(words[0]) ? 1 : 0);
    list = list.slice().sort((a, b) => starts(b) - starts(a) || rich(b) - rich(a) || a.name.localeCompare(b.name, 'ar'));
  }
  return { total: list.length, items: list.slice(offset, offset + limit).map((p) => card(p, now, from)) };
}

/** One place, everything we know of it. */
export function details(p, now = palestineClock()) {
  const sources = (p.sources ?? []).map((s) => (s.src === 'osm'
    ? { name: 'OpenStreetMap', url: `https://www.openstreetmap.org/${s.ref}` }
    : s.src === 'wikidata' ? { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${s.ref}` }
      : { name: s.name ?? s.src ?? 'مصدر', url: safeUrl(s.url) }));
  const cat = CATEGORIES.find((c) => c.id === p.category);
  return {
    id: p.id, name: p.name, nameEn: p.name_en, category: p.category, categoryName: cat?.name ?? null, emoji: cat?.emoji ?? '📍',
    kind: kindName(p.kind), city: p.city, cityName: DIR_CITIES.find((c) => c.id === p.city)?.name ?? null, locality: p.locality ?? null,
    lat: p.lat, lon: p.lon, address: cleanAddress(p.address), phones: p.phones ?? [], whatsapp: p.whatsapp, website: safeUrl(p.website),
    facebook: safeUrl(p.facebook), email: p.email, cuisine: p.cuisine, extra: p.extra ?? {},
    hours: hoursRows(p._h), hoursText: p._h ? null : p.opening_hours, open: openAt(p._h, now), today: now.day,
    verified: !!p.verified, sources,
  };
}

/** Only web addresses (a «javascript:» link in the data must never become a link on the page). */
export function safeUrl(u) {
  if (!u) return null;
  const s = /^[a-z]+:/i.test(u) ? u : `https://${u}`;
  try { const x = new URL(s); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}

/** How many places in each category and city, for the chips. */
export function counts(places) {
  const cat = {};
  const city = {};
  for (const p of places) { cat[p.category] = (cat[p.category] ?? 0) + 1; if (p.city) city[p.city] = (city[p.city] ?? 0) + 1; }
  return { categories: CATEGORIES.map((c) => ({ ...c, count: cat[c.id] ?? 0 })), cities: DIR_CITIES.map((c) => ({ ...c, count: city[c.id] ?? 0 })), total: places.length };
}

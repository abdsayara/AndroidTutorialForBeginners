// Advertising: local ads kept in our own database (Supabase table `ads`, managed from its table
// editor), and Google AdSense where no local ad fills a place. Each page has one numbered place
// (the home page two); nothing goes above the weather card, inside warnings, or on the alerts and
// satellite pages, and the home page carries none while a serious warning is out.

import { DB_URL, DB_KEY } from './directory.js';

/** The places an ad can go, and the kinds each one takes. */
export const SLOTS = {
  'home-1': ['banner'],
  'home-2': ['hero', 'banner'],
  hourly: ['banner'],
  cities: ['banner'],
  map: ['strip'],
  roads: ['banner'],
  prayer: ['strip'],
  currency: ['banner'],
  farm: ['hero', 'banner'],
  directory: ['featured'],
  'weather-maps': ['strip'],
  stations: ['banner'],
  more: ['banner'],
};

const COLS = 'id,advertiser,title,body,cta,url,phone,image_url,emoji,color,kind,slots,cities,categories,weight';

const text = (s, max) => (typeof s === 'string' && s.trim() ? s.trim().replace(/\s+/g, ' ').slice(0, max) : null);
/** Only web and phone links leave the page; anything else is dropped. */
const link = (u) => (typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : null);
const phone = (p) => (typeof p === 'string' && /^\+?[\d\s-]{6,20}$/.test(p.trim()) ? p.replace(/[\s-]/g, '') : null);
const picture = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : null);
const colour = (c) => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim()) ? c.trim() : null);

/** One row from the database, checked and trimmed; null when it cannot be shown. */
export function cleanAd(row) {
  if (!row?.id) return null;
  const title = text(row.title, 60);
  const advertiser = text(row.advertiser, 50);
  const body = text(row.body, 110);
  const image = picture(row.image_url);
  // An ad shows only when it has something to show: words or a picture. The link is optional.
  if (!title && !body && !image) return null;
  const slots = (Array.isArray(row.slots) ? row.slots : []).filter((s) => SLOTS[s]?.includes(row.kind));
  if (!slots.length) return null;
  const url = link(row.url);
  const tel = phone(row.phone);
  return {
    id: String(row.id),
    advertiser,
    title,
    body,
    cta: text(row.cta, 16) ?? (tel && !url ? 'اتصل' : 'المزيد'),
    url,
    phone: tel,
    image,
    emoji: text(row.emoji, 8),
    color: colour(row.color),
    kind: row.kind,
    slots,
    cities: (Array.isArray(row.cities) ? row.cities : []).map((c) => text(c, 40)).filter(Boolean),
    categories: (Array.isArray(row.categories) ? row.categories : []).map((c) => text(c, 30)).filter(Boolean),
    weight: Math.min(100, Math.max(1, Number(row.weight) || 1)),
  };
}

/** The ads running today (the database's own rule decides which are running). */
export async function fetchAds(fetchImpl = fetch) {
  const res = await fetchImpl(`${DB_URL}/rest/v1/ads?select=${COLS}&limit=200`, {
    headers: { apikey: DB_KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from the ads database`);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map(cleanAd).filter(Boolean);
}

/** AdSense, when its publisher id is set on the server (ADSENSE_CLIENT, ADSENSE_SLOT). */
export function adsenseConfig(env = process.env) {
  const client = /^ca-pub-\d{10,20}$/.test(env.ADSENSE_CLIENT ?? '') ? env.ADSENSE_CLIENT : null;
  const slot = /^\d{6,14}$/.test(env.ADSENSE_SLOT ?? '') ? env.ADSENSE_SLOT : null;
  return client ? { client, slot } : null;
}

/** A serious warning out now: the home page then shows no ads. */
export function quietNow(alerts, now = Date.now()) {
  return (alerts ?? []).some((a) => a.level === 'high' && now - (a.time ?? 0) < 24 * 3600e3);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ad ids from a query (?ids=a,b), at most eight, each a real id. */
export const adIds = (s) => [...new Set(String(s ?? '').split(',').map((x) => x.trim()).filter((x) => UUID.test(x)))].slice(0, 8);

/** Counts views (or a click) for the advertiser's report. */
export async function countAds(ids, click, fetchImpl = fetch) {
  if (!ids.length) return;
  const res = await fetchImpl(`${DB_URL}/rest/v1/rpc/ad_count`, {
    method: 'POST',
    headers: { apikey: DB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_ids: ids, p_click: !!click }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} counting ads`);
}

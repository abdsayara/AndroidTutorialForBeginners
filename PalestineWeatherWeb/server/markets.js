// Money on the currency page: the shekel against the dollar and the dinar (the Palestine Monetary
// Authority's daily bulletin), gold (the world price, and a gram of each karat in shekels and
// dinars), and the month's fuel prices (the General Petroleum Authority).

import { inflateRawSync } from 'node:zlib';

// ---------------------------------------------------------------- Palestine Monetary Authority

/** The Authority's public export tool: a form that returns the bulletin as an Excel file. */
export const PMA_URL = 'https://wcur.pma.ps/ar/webtools/currency/export';

/** The files of a zip archive (stored or deflated), by name. Enough for an .xlsx. */
export function unzip(buf) {
  const files = {};
  // The central directory's end record, searched from the end.
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + size);
    files[name] = method === 0 ? raw : inflateRawSync(raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The first sheet of an .xlsx as rows of strings. */
export function xlsxRows(buf) {
  const files = unzip(buf);
  const shared = files['xl/sharedStrings.xml']?.toString('utf8') ?? '';
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')));
  const sheet = files['xl/worksheets/sheet1.xml']?.toString('utf8') ?? '';
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attrs, body = '']) => {
      const v = body.match(/<v>([^<]*)<\/v>/)?.[1] ?? body.match(/<t[^>]*>([^<]*)<\/t>/)?.[1] ?? '';
      return /t="s"/.test(attrs) ? (strings[Number(v)] ?? '') : unxml(v);
    }));
}

/**
 * The bulletin's rows by day: {date: {"USD/ILS": {buy, sell, mid}, ...}}, from the rows
 * [date, pair, buy, sell, mid] (the first row is the header).
 */
export function parseBulletin(rows) {
  const days = {};
  for (const [date, pair, buy, sell, mid] of rows.slice(1)) {
    const d = String(date ?? '').replace(/\//g, '-');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !pair) continue;
    const n = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : null);
    (days[d] ??= {})[pair] = { buy: n(buy), sell: n(sell), mid: n(mid) };
  }
  return days;
}

const r4 = (x) => Math.round(x * 10000) / 10000;

/** One day's dollar and dinar in shekels (the dinar through the dollar), or null without both. */
export function shekelRates(day) {
  const usd = day?.['USD/ILS'];
  const jod = day?.['USD/JOD'];
  if (!usd?.mid || !jod?.mid) return null;
  return {
    USD: { buy: usd.buy, sell: usd.sell, mid: usd.mid },
    // A dinar is (shekels a dollar) / (dinars a dollar); the dealer buys at the dearer dinar.
    JOD: { buy: r4(usd.buy / jod.sell), sell: r4(usd.sell / jod.buy), mid: r4(usd.mid / jod.mid) },
  };
}

/** The latest bulletin and the one before it: {date, USD, JOD, previous: {date, USD, JOD}}. */
export function latestShekel(days) {
  const dates = Object.keys(days).sort().filter((d) => shekelRates(days[d]));
  if (!dates.length) return null;
  const last = dates.at(-1);
  const prev = dates.at(-2);
  return { date: last, ...shekelRates(days[last]), previous: prev ? { date: prev, ...shekelRates(days[prev]) } : null };
}

/** The local date `days` before today, as YYYY-MM-DD. */
const localDate = (now, days = 0) => new Date(now.getTime() + 3 * 3600e3 - days * 86400e3).toISOString().slice(0, 10);

/** The last week's bulletins from the Authority's export form (it wants its token and cookie back). */
/**
 * How long (seconds) the bulletin is kept before it is read again: an hour from 8:00 to 14:00
 * Palestine time on the days it comes out (not Friday or Saturday), when today's may appear;
 * three hours otherwise.
 */
export function pmaTtl(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Hebron', weekday: 'short', hour: '2-digit', hour12: false })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return p.weekday !== 'Fri' && p.weekday !== 'Sat' && hour >= 8 && hour < 14 ? 3600 : 3 * 3600;
}

export async function fetchPma(fetchImpl = fetch, now = new Date()) {
  const ua = { 'User-Agent': 'Mozilla/5.0 (compatible; WatanWeather/1.0)' };
  const page = await fetchImpl(PMA_URL, { headers: ua, signal: AbortSignal.timeout(20000) });
  if (!page.ok) throw new Error(`PMA ${page.status}`);
  const html = await page.text();
  const token = html.match(/<input type="hidden" name="([^"]+)" value="([^"]+)"/);
  if (!token) throw new Error('PMA form changed');
  const cookie = (page.headers.getSetCookie?.() ?? [page.headers.get('set-cookie')].filter(Boolean)).map((c) => c.split(';')[0]).join('; ');
  const body = new URLSearchParams({ [token[1]]: token[2], from: localDate(now, 7), to: localDate(now) });
  const res = await fetchImpl(PMA_URL, {
    method: 'POST', body, signal: AbortSignal.timeout(30000),
    headers: { ...ua, 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
  });
  if (!res.ok) throw new Error(`PMA ${res.status}`);
  const latest = latestShekel(parseBulletin(xlsxRows(Buffer.from(await res.arrayBuffer()))));
  if (!latest) throw new Error('PMA bulletin empty');
  return latest;
}

// ---------------------------------------------------------------- gold

/** Two free sources of the world price of gold (US dollars an ounce), the second if the first fails. */
export const GOLD_URLS = ['https://api.gold-api.com/price/XAU', 'https://xaus.com/api/v1/spot'];
export const parseGold = (o) => {
  const p = Number(o?.price ?? o?.spot_usd_oz ?? o?.xau?.price);
  return Number.isFinite(p) && p > 500 ? p : null;
};

const OUNCE_G = 31.1034768;
/** The share of gold in each karat. */
export const KARATS = [[24, 0.999], [21, 0.875], [18, 0.75]];

/** A gram of each karat in shekels and dinars, from the world price and the dollar's rates. */
export function goldPrices(usdOz, shekel) {
  if (!usdOz) return null;
  const gram = usdOz / OUNCE_G;
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    usdOz: Math.round(usdOz * 100) / 100,
    karats: KARATS.map(([k, purity]) => ({
      karat: k,
      ils: shekel?.USD?.mid ? r1(gram * purity * shekel.USD.mid) : null,
      jod: shekel?.USD?.mid && shekel?.JOD?.mid ? r1((gram * purity * shekel.USD.mid) / shekel.JOD.mid) : null,
    })),
  };
}

// ---------------------------------------------------------------- fuel

/**
 * The month's fuel prices in the West Bank (shekels), as the General Petroleum Authority sets them
 * on the first of each month. Updated here by hand each month; `previous` is last month's.
 */
export const FUEL = {
  month: '2026-12',
  source: 'الهيئة العامة للبترول',
  items: [
    { id: 'b95', name: 'بنزين 95', unit: 'لتر', price: 7.53, previous: 7.27 },
    { id: 'b98', name: 'بنزين 98', unit: 'لتر', price: 9.59, previous: 9.33 },
    { id: 'diesel', name: 'سولار', unit: 'لتر', price: 8.49, previous: 8.99 },
    { id: 'kerosene', name: 'كاز', unit: 'لتر', price: 8.49, previous: 8.99 },
    { id: 'gas12', name: 'غاز (أسطوانة 12 كغم)', unit: 'أسطوانة', price: 95, previous: 100 },
  ],
};

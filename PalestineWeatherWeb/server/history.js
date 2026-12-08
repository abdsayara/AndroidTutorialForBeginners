/**
 * «هذا اليوم عبر السنين»: today's weather against the same date in every year since 1950 at the
 * nearest city, from the ERA5 reanalysis (Open-Meteo's archive). The archive is fetched once for
 * months and kept compact (one number per day and variable); the days since come from a small
 * archive request and the forecast's past days.
 */
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code';
const DAY = 86400000;
export const FIRST = '1950-01-01';

const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (date, n) => iso(Date.parse(date) + n * DAY);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

export function archiveUrl(lat, lon, from, to) {
  return `${ARCHIVE}?latitude=${lat}&longitude=${lon}&start_date=${from}&end_date=${to}&daily=${DAILY}&timezone=Asia%2FHebron`;
}
export function recentUrl(lat, lon) {
  return `${FORECAST}?latitude=${lat}&longitude=${lon}&daily=${DAILY}&past_days=14&forecast_days=2&timezone=Asia%2FHebron`;
}

/** The last day the archive can be asked for (ERA5 trails by about five days). */
export const archiveEnd = (today) => addDays(today, -6);

/** An Open-Meteo daily answer → {start, max[], min[], rain[], code[]}: a quarter of the size, one entry a day. */
export function compact(a) {
  const d = a?.daily ?? {};
  return {
    start: d.time?.[0] ?? null,
    end: d.time?.at(-1) ?? null,
    max: (d.temperature_2m_max ?? []).map(r1),
    min: (d.temperature_2m_min ?? []).map(r1),
    rain: (d.precipitation_sum ?? []).map(r1),
    code: d.weather_code ?? [],
  };
}

/** Compact series and daily answers → Map date → {max, min, rain, code}; later ones win. Rain is multiplied by `scale`. */
export function toMap(parts, scale = 1) {
  const out = new Map();
  for (const p of parts) {
    if (!p) continue;
    if (p.daily) {
      const d = p.daily;
      for (let i = 0; i < (d.time?.length ?? 0); i++) {
        const max = d.temperature_2m_max?.[i], min = d.temperature_2m_min?.[i];
        if (max == null && min == null) continue;
        out.set(d.time[i], { max, min, rain: (d.precipitation_sum?.[i] ?? 0) * scale, code: d.weather_code?.[i] ?? null });
      }
      continue;
    }
    const t0 = Date.parse(p.start);
    for (let i = 0; i < p.max.length; i++) {
      if (p.max[i] == null && p.min[i] == null) continue;
      out.set(iso(t0 + i * DAY), { max: p.max[i], min: p.min[i], rain: (p.rain[i] ?? 0) * scale, code: p.code[i] ?? null });
    }
  }
  return out;
}

/** How a day looked, from its WMO code (with the rain as a fallback). */
export function weatherOf(v) {
  const c = v?.code;
  if ([71, 73, 75, 77, 85, 86].includes(c)) return { icon: '🌨️', word: 'ثلج', kind: 'snow' };
  if (c >= 95) return { icon: '⛈️', word: 'عاصف', kind: 'storm' };
  if (v?.rain >= 5 || c === 63 || c === 65) return { icon: '🌧️', word: 'ماطر', kind: 'rain' };
  if (v?.rain >= 1 || (c >= 61 && c <= 82)) return { icon: '🌦️', word: 'زخات', kind: 'showers' };
  if (c === 3) return { icon: '☁️', word: 'غائم', kind: 'cloudy' };
  if (c === 2 || c === 1) return { icon: '⛅', word: 'غائم جزئياً', kind: 'partly' };
  if (c === 45 || c === 48) return { icon: '🌫️', word: 'ضباب', kind: 'fog' };
  return { icon: '☀️', word: 'مشمس', kind: 'sunny' };
}

const isSnow = (v) => [71, 73, 75, 77, 85, 86].includes(v?.code);

/** The same month and day in `year` (29 February only in leap years). */
function sameDay(year, md) {
  const d = `${year}-${md}`;
  return iso(Date.parse(d)) === d ? d : null;
}

/** The days within ±`span` of month-day `md` in the years `from`..`to`. */
function window(map, md, from, to, span = 7) {
  const out = [];
  for (let y = from; y <= to; y++) {
    const c = sameDay(y, md) ?? `${y}-02-28`;
    for (let k = -span; k <= span; k++) {
      const v = map.get(addDays(c, k));
      if (v) out.push(v);
    }
  }
  return out;
}

/** Rain from the season's start (1 September) to month-day `md` of the season ending in spring `endYear`. */
function seasonToDate(map, endYear, md) {
  const from = `${endYear - 1}-09-01`;
  const to = +md.slice(0, 2) >= 9 ? `${endYear - 1}-${md}` : sameDay(endYear, md) ?? `${endYear}-02-28`;
  let total = 0, days = 0;
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    const v = map.get(iso(t));
    if (v) { total += v.rain ?? 0; days++; }
  }
  const want = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  return days >= want - 3 ? total : null;
}

/**
 * The report: `map` holds every day since 1950 (rain already scaled), `today` is YYYY-MM-DD.
 * @returns {{date, firstYear, lastYear, today, normal, anomaly, rank, of, percentile, records, rainyShare,
 *   chart, trend, recent, season, notable}}
 */
export function historyReport(map, today) {
  const md = today.slice(5);
  const year = +today.slice(0, 4);
  const t = map.get(today) ?? null;

  // Every earlier year's same date.
  const past = [];
  for (let y = +FIRST.slice(0, 4); y < year; y++) {
    const d = sameDay(y, md);
    const v = d && map.get(d);
    if (v && v.max != null) past.push({ year: y, ...v });
  }
  const firstYear = past[0]?.year ?? null, lastYear = past.at(-1)?.year ?? null;

  const norm = window(map, md, 1991, 2020);
  const normal = norm.length ? { max: r1(mean(norm.map((v) => v.max))), min: r1(mean(norm.map((v) => v.min))) } : null;
  const anomaly = t && normal ? Math.round(t.max - normal.max) : null;

  // Where today's high falls: 1 = the coldest of all the years.
  let rank = null, percentile = null, warmerSince = null, colderSince = null;
  if (t && past.length) {
    const colder = past.filter((p) => p.max < t.max).length;
    const warmer = past.filter((p) => p.max > t.max).length;
    rank = { cold: colder + 1, warm: warmer + 1 };
    percentile = Math.round((colder / past.length) * 100);
    warmerSince = [...past].reverse().find((p) => p.max >= t.max)?.year ?? null;
    colderSince = [...past].reverse().find((p) => p.max <= t.max)?.year ?? null;
  }

  const pick = (list, f, better) => list.reduce((b, p) => (b == null || better(f(p), f(b)) ? p : b), null);
  const warm = pick(past, (p) => p.max, (a, b) => a > b);
  const cold = pick(past, (p) => p.min, (a, b) => a < b);
  const wet = pick(past, (p) => p.rain, (a, b) => a > b);
  const snowYears = past.filter(isSnow).map((p) => p.year);
  const records = {
    warm: warm && { year: warm.year, value: Math.round(warm.max) },
    cold: cold && { year: cold.year, value: Math.round(cold.min) },
    wet: wet && wet.rain >= 1 ? { year: wet.year, value: Math.round(wet.rain) } : null,
    snow: { count: snowYears.length, last: snowYears.at(-1) ?? null },
  };
  const rainyShare = past.length ? Math.round((past.filter((p) => p.rain >= 1).length / past.length) * 100) : null;

  const chart = past.slice(-30).map((p) => ({ year: p.year, max: Math.round(p.max) }));
  const decade = (a, b) => mean(window(map, md, a, b).map((v) => v.max));
  const then = decade(1991, 2000), lately = decade(lastYear - 9, lastYear);
  const trend = then != null && lately != null && lastYear ? r1(lately - then) : null;

  const recent = past.slice(-5).reverse().map((p) => ({
    year: p.year, max: Math.round(p.max), min: Math.round(p.min), rain: p.rain >= 1 ? Math.round(p.rain) : 0, ...weatherOf(p),
  }));

  // The season so far (from 1 September), its normal to date, last season and the longest-standing comparison.
  const endYear = +today.slice(5, 7) >= 9 ? year + 1 : year;
  let season = null;
  const now = seasonToDate(map, endYear, md);
  if (now != null) {
    const totals = [];
    for (let y = +FIRST.slice(0, 4) + 1; y < endYear; y++) {
      const v = seasonToDate(map, y, md);
      if (v != null) totals.push({ year: y, total: v });
    }
    const normals = totals.filter((s) => s.year >= 1991 && s.year <= 2020).map((s) => s.total);
    const last = totals.find((s) => s.year === endYear - 1);
    const normalToDate = normals.length ? Math.round(mean(normals)) : null;
    let since = null;
    if (normalToDate != null && now > normalToDate) {
      const beat = [...totals].reverse().find((s) => s.total >= now);
      since = { kind: 'wettest', year: beat ? beat.year - 1 : null };
    } else if (normalToDate != null && now < normalToDate) {
      const beat = [...totals].reverse().find((s) => s.total <= now);
      since = { kind: 'driest', year: beat ? beat.year - 1 : null };
    }
    // Only worth saying when it is not merely last year.
    if (since && since.year != null && endYear - 1 - since.year < 3) since = null;
    season = {
      from: `${endYear - 1}-09-01`, total: Math.round(now), normal: normalToDate, last: last ? Math.round(last.total) : null, since,
    };
  }

  // One line for the home screen, only when the day stands out.
  // «أدفأ … منذ 2010» says something only when that year is a while back.
  if (warmerSince >= year - 3) warmerSince = null;
  if (colderSince >= year - 3) colderSince = null;
  let notable = null;
  if (t && records.warm && t.max > records.warm.value) notable = { kind: 'record-warm', icon: '🔥' };
  else if (t && records.cold && t.min < records.cold.value) notable = { kind: 'record-cold', icon: '❄️' };
  else if (rank && rank.warm <= 10 && anomaly >= 2) notable = { kind: 'warm', icon: '🔥', since: warmerSince };
  else if (rank && rank.cold <= 10 && anomaly <= -2) notable = { kind: 'cold', icon: '🥶', since: colderSince };
  else if (anomaly != null && Math.abs(anomaly) >= 3) notable = { kind: anomaly > 0 ? 'warm' : 'cold', icon: anomaly > 0 ? '🔥' : '🥶', since: null };
  else {
    const ago = map.get(sameDay(year - 1, md) ?? '');
    if (ago && (ago.rain >= 20 || isSnow(ago))) {
      notable = { kind: 'year-ago', icon: isSnow(ago) ? '🌨️' : '🌧️', year: year - 1, rain: Math.round(ago.rain), max: Math.round(ago.max), word: weatherOf(ago).word };
    }
  }

  return {
    date: today, firstYear, lastYear,
    today: t ? { max: Math.round(t.max), min: Math.round(t.min), rain: Math.round(t.rain ?? 0), ...weatherOf(t) } : null,
    normal: normal && { max: Math.round(normal.max), min: Math.round(normal.min) },
    anomaly, rank, of: past.length, percentile, records, rainyShare, chart, trend, recent, season, notable,
  };
}

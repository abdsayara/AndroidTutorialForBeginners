// Several weather models at once, read as one forecast. Open-Meteo answers a request for several
// models with each variable once per model («temperature_2m_ecmwf_ifs025», «wave_height_ncep_gfswave025»…);
// these turn that back into the one-model shape the pages already read, every hour the median of
// the models that have it, so no one model's mistake decides the forecast.

/** The weather models for the beekeeper and the sea's wind: the European, American and German ones. */
export const WEATHER_MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'];
/** The wave models: the European, American and French ones, and the German Mediterranean one. */
export const WAVE_MODELS = ['ecmwf_wam025', 'ncep_gfswave025', 'meteofrance_wave', 'ewam'];
/** Open-Meteo's own pick for the place: a value only where none of the models above has one. */
const FALLBACK = ['marine_best_match', 'best_match'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The mean of compass directions (degrees): north-west and north-east make north, not south. */
function meanDirection(xs) {
  let x = 0, y = 0;
  for (const d of xs) { x += Math.cos((d * Math.PI) / 180); y += Math.sin((d * Math.PI) / 180); }
  return Math.round((((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360);
}

/** The weather code most of the models give; on a tie, the wettest (the higher code). */
function commonCode(xs) {
  const n = new Map();
  for (const c of xs) n.set(c, (n.get(c) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

/** Each hour with the hour either side (an hour without a value stays without one). */
function smooth3(xs) {
  return xs.map((x, i) => {
    if (x == null) return x;
    const ns = [xs[i - 1], x, xs[i + 1]].filter((y) => y != null);
    return Math.round(ns.reduce((a, b) => a + b, 0) / ns.length);
  });
}

/** One block (hourly or daily) of a several-model answer → the one-model block. */
export function mergeBlock(block, models) {
  if (!block?.time) return block;
  const names = [...models, ...FALLBACK];
  const vars = new Map();
  for (const key of Object.keys(block)) {
    const model = names.find((m) => key.endsWith(`_${m}`));
    if (!model) { if (key !== 'time') vars.set(key, vars.get(key) ?? {}); continue; }
    const v = key.slice(0, -(model.length + 1));
    (vars.get(v) ?? vars.set(v, {}).get(v))[model] = block[key];
  }
  const out = { time: block.time };
  for (const [v, byModel] of vars) {
    // A one-model answer (or a variable without a suffix) passes as it was.
    if (!Object.keys(byModel).length) { out[v] = block[v]; continue; }
    out[v] = block.time.map((_, i) => {
      const pick = (ms) => ms.map((m) => byModel[m]?.[i]).filter((x) => x != null);
      // With fewer than three models (the German one ends after a week), Open-Meteo's own pick is a
      // voice too, so two models that disagree are not simply averaged.
      let xs = pick(models);
      if (xs.length < 3) xs = [...xs, ...pick(FALLBACK)];
      if (!xs.length) return null;
      if (typeof xs[0] === 'string') return xs[0];
      const ns = xs.map(num).filter((x) => x != null);
      if (!ns.length) return null;
      if (v.includes('direction')) return meanDirection(ns);
      if (v === 'weather_code') return commonCode(ns);
      // Cloud cover is all-or-nothing in some models (the American one flips 0 ↔ 100 hour to hour):
      // the middle value would flip with it, so cloud takes the models' average.
      if (v.startsWith('cloud_cover')) return Math.round(ns.reduce((a, b) => a + b, 0) / ns.length);
      return Math.round(median(ns) * 100) / 100;
    });
    if (v.startsWith('cloud_cover') && String(block.time[0]).includes('T')) out[v] = smooth3(out[v]);
  }
  return out;
}

/** A several-model answer → the one-model answer, hourly and daily. */
const merge1 = (o, models) => (o ? { ...o, hourly: mergeBlock(o.hourly, models), daily: mergeBlock(o.daily, models) } : o);
/** An answer for several places comes as a list: each is merged. */
export const merge = (o, models) => (Array.isArray(o) ? o.map((x) => merge1(x, models)) : merge1(o, models));

/**
 * The models together, or (when Open-Meteo refuses the heavier several-model request) the one-model
 * answer as before: a page never fails for want of the extra models. `json` fetches an address.
 */
export const together = (json, url, models, fallback = 'best_match') =>
  json(withModels(url, models, fallback)).then((o) => merge(o, models)).catch(() => json(url));

/** Adds the models to an Open-Meteo address (Open-Meteo's own pick too, as the fallback). */
export const withModels = (url, models, fallback = 'best_match') => `${url}&models=${[fallback, ...models].join(',')}`;

// ---------------------------------------------------------------- the forecast: now, hour by hour and day by day

const HOURLY_VARS = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'precipitation', 'weather_code',
  'wind_speed_10m', 'wind_direction_10m', 'visibility', 'pressure_msl', 'uv_index'];
const DAILY_VARS = ['temperature_2m_max', 'temperature_2m_min', 'wind_speed_10m_max', 'uv_index_max'];
/** Hours ahead the models are read together: the whole fortnight. */
export const HOURS_AHEAD = 14 * 24;

export const modelsUrl = (lat, lon) => withModels(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
  + `&hourly=${HOURLY_VARS.join(',')}&daily=${DAILY_VARS.join(',')}&forecast_days=14&timezone=auto`, WEATHER_MODELS);
export const hourlyUrl = modelsUrl;

const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** The three models' answer → their middle value each hour, in the forecast's own names. */
export function parseHourly(o) {
  const h = mergeBlock(o?.hourly, WEATHER_MODELS);
  if (!h?.time?.length) throw new Error('no hourly models');
  return h.time.map((time, i) => {
    const precip = r1(h.precipitation?.[i]);
    // A rainy sky with no rain in the middle answer is a cloudy one: the icon follows the amount.
    let code = h.weather_code?.[i] ?? null;
    if (code >= 51 && precip != null && precip < 0.1) code = 3;
    return {
      time, temp: r1(h.temperature_2m?.[i]), feels: r1(h.apparent_temperature?.[i]), humidity: r1(h.relative_humidity_2m?.[i]),
      precip, code, wind: r1(h.wind_speed_10m?.[i]), windDir: h.wind_direction_10m?.[i] ?? null,
      visibility: h.visibility?.[i] ?? null, pressure: r1(h.pressure_msl?.[i]), uv: r1(h.uv_index?.[i]),
    };
  });
}

/** The hours and the days ({date, max, min, windMax, uvMax}) of the three models together. */
export function parseModels(o) {
  const d = mergeBlock(o?.daily, WEATHER_MODELS);
  return {
    hours: parseHourly(o),
    days: (d?.time ?? []).map((date, i) => ({
      date, max: r1(d.temperature_2m_max?.[i]), min: r1(d.temperature_2m_min?.[i]),
      windMax: r1(d.wind_speed_10m_max?.[i]), uvMax: r1(d.uv_index_max?.[i]),
    })),
  };
}

const HOUR_KEYS = ['temp', 'feels', 'humidity', 'precip', 'code', 'wind', 'visibility', 'pressure', 'uv'];

/**
 * The forecast's hours from `from` on take the models' middle values (what the models do not give
 * stays as it was: the chance of rain, day or night). `models` is parseHourly's.
 */
export function overlayHours(hours, models, from) {
  if (!models?.length || !hours?.length) return hours;
  const byTime = new Map(models.map((m) => [m.time, m]));
  const end = from ? new Date(Date.parse(`${from.slice(0, 13)}:00Z`) + HOURS_AHEAD * 3600e3).toISOString().slice(0, 13) : null;
  return hours.map((h) => {
    const m = byTime.get(h.time);
    if (!m || (from && (h.time.slice(0, 13) < from.slice(0, 13) || h.time.slice(0, 13) >= end))) return h;
    const out = { ...h };
    for (const k of HOUR_KEYS) if (m[k] != null) out[k] = m[k];
    return out;
  });
}

/** The days' high, low, strongest wind and UV from the models (the rain and the sky stay the forecast's). */
export function overlayDays(days, models) {
  if (!models?.length || !days?.length) return days;
  const byDate = new Map(models.map((m) => [m.date, m]));
  return days.map((d) => {
    const m = byDate.get(d.date);
    if (!m) return d;
    const out = { ...d };
    for (const k of ['max', 'min', 'windMax', 'uvMax']) if (m[k] != null) out[k] = m[k];
    return out;
  });
}

/**
 * The weather now from the models: Open-Meteo gives "now" for one model only, so it is read off the
 * models' hours on either side of the time, in proportion to the minutes (the sky is the nearer hour's).
 */
export function overlayCurrent(current, models) {
  if (!current?.time || !models?.length) return current;
  const t = current.time;
  const at = `${t.slice(0, 13)}:00`;
  const i = models.findIndex((m) => m.time === at);
  if (i < 0) return current;
  const a = models[i], b = models[i + 1] ?? a;
  const f = Number(t.slice(14, 16) || 0) / 60;
  const mix = (x, y) => (x == null ? y : y == null ? x : Math.round((x + (y - x) * f) * 10) / 10);
  const near = f < 0.5 ? a : b;
  const out = { ...current };
  const set = (k, v) => { if (v != null) out[k] = v; };
  set('temp', mix(a.temp, b.temp));
  set('apparent', mix(a.feels, b.feels));
  set('humidity', mix(a.humidity, b.humidity) == null ? null : Math.round(mix(a.humidity, b.humidity)));
  set('wind', mix(a.wind, b.wind));
  set('windDir', near.windDir);
  set('code', near.code);
  return out;
}

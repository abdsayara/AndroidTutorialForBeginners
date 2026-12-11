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
      let xs = pick(models);
      if (!xs.length) xs = pick(FALLBACK);
      if (!xs.length) return null;
      if (typeof xs[0] === 'string') return xs[0];
      const ns = xs.map(num).filter((x) => x != null);
      if (!ns.length) return null;
      if (v.includes('direction')) return meanDirection(ns);
      if (v === 'weather_code') return commonCode(ns);
      return Math.round(median(ns) * 100) / 100;
    });
  }
  return out;
}

/** A several-model answer → the one-model answer, hourly and daily. */
export const merge = (o, models) => (o ? { ...o, hourly: mergeBlock(o.hourly, models), daily: mergeBlock(o.daily, models) } : o);

/** Adds the models to an Open-Meteo address (Open-Meteo's own pick too, as the fallback). */
export const withModels = (url, models, fallback = 'best_match') => `${url}&models=${[fallback, ...models].join(',')}`;

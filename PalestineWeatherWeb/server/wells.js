// «بئري»: the rain that fell on a home's roof this season, spell by spell, from the طقس الوطن
// reporters' nearest station (or the forecast model's past days where none is near), and the
// rain the IMS models expect in the coming spell. The phone does the tank's arithmetic.

const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/** A reporter's station counts for a home this close (km). */
export const NEAR_KM = 12;

export const dailyUrl = (lat, lon) => `${FORECAST}?latitude=${lat}&longitude=${lon}&daily=precipitation_sum&past_days=92&forecast_days=7&timezone=Asia%2FHebron`;

const km = (a, b, c, d) => Math.hypot((a - c) * 111, (b - d) * 111 * Math.cos((a * Math.PI) / 180));
const r1 = (v) => Math.round(v * 10) / 10;

/** Open-Meteo's daily answer → Map date → mm. */
export function dailyRain(a) {
  const d = a?.daily;
  return new Map((d?.time ?? []).map((t, i) => [t, d.precipitation_sum?.[i] ?? 0]));
}

/** The season's first day: 1 September of the rain year `today` is in. */
export const seasonStart = (today) => `${+today.slice(5, 7) >= 9 ? +today.slice(0, 4) : +today.slice(0, 4) - 1}-09-01`;

function sumDays(days, from, to) {
  let t = 0, n = 0;
  for (const [d, mm] of days) if (d >= from && d <= to) { t += mm; n++; }
  return n ? r1(t) : null;
}

/**
 * The season's rain spells at a place: each with the nearest reporter's station within NEAR_KM
 * and its total, or the model's days over the spell where no station is near.
 */
export function spellsAt(events, days, lat, lon, today) {
  const start = seasonStart(today);
  return (events ?? []).filter((e) => (e.to ?? e.from) >= start && (e.from ?? '') <= today).map((e) => {
    const near = e.stations.filter((s) => s.lat != null).map((s) => ({ s, km: km(lat, lon, s.lat, s.lon) })).sort((a, b) => a.km - b.km)[0];
    if (near && near.km <= NEAR_KM) return { label: e.label, from: e.from, to: e.to, mm: near.s.mm, station: near.s.name, km: r1(near.km) };
    const mm = e.from ? sumDays(days, e.from, e.to ?? e.from) : null;
    return mm == null ? null : { label: e.label, from: e.from, to: e.to, mm, station: null, km: null };
  }).filter(Boolean);
}

/**
 * The coming spell: the first run of wet days (1 mm or more) in the forecast after today, and the
 * IMS models' totals at the place (each model's whole run) as a range.
 */
export function nextSpell(days, today, models) {
  const ahead = [...days].filter(([d]) => d >= today).sort(([a], [b]) => a.localeCompare(b));
  const run = [];
  for (const [d, mm] of ahead) {
    if (mm >= 1) run.push([d, mm]);
    else if (run.length) break;
  }
  const ims = Object.values(models ?? {}).filter((v) => v != null);
  const fromModel = run.reduce((t, [, mm]) => t + mm, 0);
  if (!run.length && !(ims.length && Math.max(...ims) >= 2)) return null;
  const all = ims.length ? ims : [fromModel];
  return {
    from: run[0]?.[0] ?? null, to: run.at(-1)?.[0] ?? null,
    min: r1(Math.min(...all)), max: r1(Math.max(...all)), models: models ?? {},
  };
}

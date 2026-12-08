// «الطاقة الشمسية»: what a home's solar panels make, hour by hour and day by day, from Open-Meteo's
// sunshine on a tilted surface. Worked out per kilowatt of panels, so the phone multiplies by its
// own system's size and the server's cache is shared by everyone with the same place and facing.

const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/** The panels' tilt (degrees from flat). */
export const TILTS = { flat: 5, normal: 25, steep: 40 };
/** Where they face, as Open-Meteo's azimuth (0 south, −90 east, 90 west); east–west is half each. */
export const FACINGS = { s: [0], se: [-45], sw: [45], ew: [-90, 90] };

/** What reaches the meter of what the sun gives the panels: inverter, wiring and dust. */
const SYSTEM = 0.85;
/** Panels lose this much per degree their cells are above 25°C. */
const HEAT_LOSS = 0.004;

export function solarUrl(lat, lon, tilt, azimuth) {
  return `${FORECAST}?latitude=${lat}&longitude=${lon}&hourly=global_tilted_irradiance,shortwave_radiation,temperature_2m` +
    `&daily=weather_code,sunrise,sunset&tilt=${tilt}&azimuth=${azimuth}&timezone=Asia%2FHebron&forecast_days=7`;
}

const rad = (d) => (d * Math.PI) / 180;

/** The sun's height (cosine of its zenith angle) at a moment (ms) and place. */
export function sunCos(ms, lat, lon) {
  const d = new Date(ms);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const n = Math.floor((ms - start) / 864e5);
  const decl = rad(23.44) * Math.sin(rad((360 / 365) * (284 + n)));
  const b = rad((360 / 364) * (n - 81));
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const solarHours = d.getUTCHours() + d.getUTCMinutes() / 60 + lon / 15 + eot / 60;
  const h = rad(15 * (solarHours - 12));
  return Math.sin(rad(lat)) * Math.sin(decl) + Math.cos(rad(lat)) * Math.cos(decl) * Math.cos(h);
}

/** Sunshine on flat ground under a clear sky (W/m², Haurwitz). */
export function clearSky(ms, lat, lon) {
  const c = sunCos(ms, lat, lon);
  return c > 0 ? 1098 * c * Math.exp(-0.057 / c) : 0;
}

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * One or two Open-Meteo answers (two for panels facing east and west) as what 1 kW of panels makes.
 * Each hour is the hour that starts at `time` (Open-Meteo gives the hour before its time stamp).
 * @returns {{hours: {time, kw}[], days: {date, kwh, clear, code, sunrise, sunset, best}[]}}
 */
export function parseSolar(answers, lat, lon) {
  const a = answers[0];
  const h = a?.hourly;
  if (!h?.time?.length) throw new Error('no solar data');
  const offset = (a.utc_offset_seconds ?? 7200) * 1000;
  const hours = [];
  const byDay = new Map();
  for (let i = 0; i < h.time.length; i++) {
    const tilted = answers.map((x) => x.hourly?.global_tilted_irradiance?.[i] ?? 0).reduce((s, v) => s + v, 0) / answers.length;
    const temp = h.temperature_2m?.[i] ?? 20;
    const cell = temp + tilted * 0.03;
    const kw = Math.max(0, (tilted / 1000) * SYSTEM * (1 - HEAT_LOSS * Math.max(0, cell - 25)));
    // The hour this value covers, starting an hour before its stamp.
    const endLocal = Date.parse(`${h.time[i]}:00Z`);
    const startLocal = endLocal - 3600_000;
    const start = new Date(startLocal).toISOString().slice(0, 16);
    const date = start.slice(0, 10);
    hours.push({ time: start, kw: r2(kw) });
    const day = byDay.get(date) ?? { kwh: 0, ghi: 0, clear: 0, hours: [] };
    day.kwh += kw;
    day.ghi += h.shortwave_radiation?.[i] ?? 0;
    day.clear += clearSky(startLocal - offset + 1800_000, lat, lon);
    day.hours.push({ time: start, kw });
    byDay.set(date, day);
  }
  const d = a.daily ?? {};
  const days = [...byDay].filter(([, v]) => v.hours.length >= 20).map(([date, v]) => {
    const k = (d.time ?? []).indexOf(date);
    return {
      date, kwh: r1(v.kwh), clear: v.clear ? Math.min(100, Math.round((v.ghi / v.clear) * 100)) : null,
      code: k >= 0 ? d.weather_code?.[k] ?? null : null,
      sunrise: k >= 0 ? d.sunrise?.[k] ?? null : null, sunset: k >= 0 ? d.sunset?.[k] ?? null : null,
      best: bestHours(v.hours),
    };
  });
  return { hours, days };
}

/** The run of hours around the day's peak that make at least 70% of it: {from, to, peak} (HH:MM, kW per kW). */
export function bestHours(hours) {
  let top = -1;
  hours.forEach((x, i) => { if (top < 0 || x.kw > hours[top].kw) top = i; });
  if (top < 0 || hours[top].kw <= 0.05) return null;
  const limit = hours[top].kw * 0.7;
  let a = top, b = top;
  while (a > 0 && hours[a - 1].kw >= limit) a--;
  while (b < hours.length - 1 && hours[b + 1].kw >= limit) b++;
  const end = new Date(Date.parse(`${hours[b].time}:00Z`) + 3600_000).toISOString().slice(11, 16);
  return { from: hours[a].time.slice(11, 16), to: end, peak: r2(hours[top].kw) };
}

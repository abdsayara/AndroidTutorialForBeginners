// «البحر»: the waves, wind and water at Palestine's beaches (Gaza's coast first), and what they
// mean for fishermen and swimmers. Waves and the water's warmth come from Open-Meteo Marine, the
// wind from the ordinary forecast at the shore. Both are several models read together: the waves
// of ECMWF, GFS, Météo-France and DWD's Mediterranean model, the wind of ECMWF, GFS and ICON.

const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/** The beaches; each sits in its own cell of the wave model (Beit Lahia and Gaza share one). */
export const SPOTS = [
  { id: 'gaza', name: 'غزة وبيت لاهيا', lat: 31.53, lon: 34.43, coast: 'gaza' },
  { id: 'deirbalah', name: 'دير البلح', lat: 31.43, lon: 34.33, coast: 'gaza' },
  { id: 'khanyunis', name: 'خان يونس ورفح', lat: 31.35, lon: 34.26, coast: 'gaza' },
  { id: 'jaffa', name: 'يافا', lat: 32.05, lon: 34.75, coast: 'north' },
  { id: 'haifa', name: 'حيفا', lat: 32.83, lon: 34.98, coast: 'north' },
  { id: 'akka', name: 'عكا', lat: 32.92, lon: 35.07, coast: 'north' },
];

export const spotById = (id) => SPOTS.find((s) => s.id === id);

const km = (a, b, c, d) => Math.hypot((a - c) * 111, (b - d) * 111 * Math.cos((a * Math.PI) / 180));
/** The beach nearest a place, and how far it is (km). */
export function nearestSpot(lat, lon) {
  return SPOTS.map((s) => ({ spot: s, km: km(lat, lon, s.lat, s.lon) })).sort((a, b) => a.km - b.km)[0];
}

export const marineUrl = (s) => `${MARINE}?latitude=${s.lat}&longitude=${s.lon}&hourly=wave_height,wave_direction,wave_period,sea_surface_temperature&timezone=Asia%2FHebron&forecast_days=7`;
export const windUrl = (s) => `${FORECAST}?latitude=${s.lat}&longitude=${s.lon}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&daily=sunrise,sunset&timezone=Asia%2FHebron&forecast_days=7`;

/** Calm under a metre, rough over one and a half. */
export const stateOf = (wave) => (wave == null ? null : wave < 1 ? 'calm' : wave <= 1.5 ? 'moderate' : 'rough');

const DIRS = ['شمالية', 'شمالية شرقية', 'شرقية', 'جنوبية شرقية', 'جنوبية', 'جنوبية غربية', 'غربية', 'شمالية غربية'];
/** Where wind or waves come from, as an adjective («غربية»). */
export const dirName = (deg) => (deg == null ? '' : DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** The two answers → hours with waves, wind and water; days with their ranges. */
export function parseSea(marine, wind) {
  const m = marine?.hourly, w = wind?.hourly;
  if (!m?.time?.length) throw new Error('no marine data');
  const windAt = new Map((w?.time ?? []).map((t, i) => [t, i]));
  const hours = m.time.map((time, i) => {
    const j = windAt.get(time);
    return {
      time, wave: r1(m.wave_height?.[i]), waveDir: m.wave_direction?.[i] ?? null, period: r1(m.wave_period?.[i]),
      sst: r1(m.sea_surface_temperature?.[i]),
      wind: j == null ? null : Math.round(w.wind_speed_10m?.[j] ?? 0), windDir: j == null ? null : w.wind_direction_10m?.[j] ?? null,
      gust: j == null ? null : Math.round(w.wind_gusts_10m?.[j] ?? 0),
    };
  }).filter((h) => h.wave != null);
  const byDay = new Map();
  for (const h of hours) {
    const d = h.time.slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(h);
  }
  const days = [...byDay].map(([date, hs]) => {
    // Daylight hours decide the day's sea; the night's swell matters less on the beach.
    const day = hs.filter((h) => +h.time.slice(11, 13) >= 6 && +h.time.slice(11, 13) <= 18);
    const use = day.length ? day : hs;
    const waves = use.map((h) => h.wave);
    const winds = use.filter((h) => h.wind != null);
    const top = winds.reduce((a, h) => (!a || h.wind > a.wind ? h : a), null);
    const k = (wind?.daily?.time ?? []).indexOf(date);
    return {
      date, waveMin: Math.min(...waves), waveMax: Math.max(...waves), wind: top?.wind ?? null, windDir: top?.windDir ?? null,
      gust: winds.length ? Math.max(...winds.map((h) => h.gust)) : null,
      sst: use.find((h) => h.sst != null)?.sst ?? null, state: stateOf(Math.max(...waves)),
      sunrise: k >= 0 ? wind.daily.sunrise?.[k]?.slice(11, 16) ?? null : null,
      sunset: k >= 0 ? wind.daily.sunset?.[k]?.slice(11, 16) ?? null : null,
    };
  });
  return { hours, days };
}

const goodForBoats = (h) => h.wave < 0.8 && (h.wind ?? 0) < 18 && (h.gust ?? 0) < 30;
const badForBoats = (h) => h.wave > 1.2 || (h.wind ?? 0) > 30 || (h.gust ?? 0) > 45;

/**
 * What the sea means from `now` (local "YYYY-MM-DDTHH:MM"): its state now, when a rough sea calms,
 * whether small boats should go out today, the best calm morning in the next three days, and swimming.
 */
export function seaAdvice({ hours, days }, now) {
  const hour = now.slice(0, 13);
  const i = Math.max(0, hours.findIndex((h) => h.time.slice(0, 13) >= hour));
  const cur = hours[i];
  if (!cur) return null;
  const today = now.slice(0, 10);
  const rest = hours.slice(i).filter((h) => h.time.slice(0, 10) === today && +h.time.slice(11, 13) <= 18);
  const peak = Math.max(cur.wave, ...rest.map((h) => h.wave));
  // A rough or moderate sea calms when it stays under a metre for six hours.
  let calms = null;
  if (cur.wave >= 1) {
    for (let k = i; k < hours.length - 6; k++) {
      if (hours.slice(k, k + 6).every((h) => h.wave < 1)) { calms = hours[k].time; break; }
    }
  }
  // The best fishing window: the first run of 3+ calm hours between dawn and noon, today or in three days.
  let best = null;
  for (const d of days.slice(0, 4)) {
    const run = [];
    for (const h of hours.filter((x) => x.time.startsWith(d.date) && +x.time.slice(11, 13) >= 4 && +x.time.slice(11, 13) <= 11 && x.time >= now.slice(0, 13))) {
      if (goodForBoats(h)) run.push(h);
      else if (run.length >= 3) break;
      else run.length = 0;
    }
    if (run.length >= 3) {
      best = { date: d.date, from: run[0].time.slice(11, 16), to: `${String(+run.at(-1).time.slice(11, 13) + 1).padStart(2, '0')}:00`, wave: Math.max(...run.map((h) => h.wave)), wind: Math.max(...run.map((h) => h.wind ?? 0)), windDir: run[0].windDir };
      break;
    }
  }
  const boats = rest.some(badForBoats) || badForBoats(cur) ? 'no' : rest.every(goodForBoats) && goodForBoats(cur) ? 'yes' : 'careful';
  const swim = peak > 1 ? 'no' : peak >= 0.6 ? 'careful' : 'yes';
  return {
    now: { ...cur, state: stateOf(cur.wave), dir: dirName(cur.windDir), waveFrom: dirName(cur.waveDir) },
    today: { waveMin: Math.min(cur.wave, ...rest.map((h) => h.wave)), waveMax: peak, state: stateOf(peak) },
    calms, boats, swim, best,
  };
}

/** The next 48 hours, every three hours, for the chart. */
export const next48 = (hours, now) => hours.filter((h) => h.time.slice(0, 13) >= now.slice(0, 13)).slice(0, 48).filter((_, k) => k % 3 === 0)
  .map((h) => ({ time: h.time, wave: h.wave }));

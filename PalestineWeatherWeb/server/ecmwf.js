// «جدول ECMWF» and «جدول GFS»: the European Centre's model (IFS) or the American one (NOAA's GFS)
// for one place, every six hours for a week, in
// the shape of the classic model text table: the temperature at 2 m and at 850 mb, the pressure,
// the humidity at the ground and at 700 mb, the rain added up from the start, the height of the
// 500 mb level and the 1000–500 mb thickness. ECMWF's open data is CC BY 4.0 and GFS is public
// domain (NOAA): the page names the source.

/** The models: Open-Meteo's name for each. */
export const MODELS = { ecmwf: 'ecmwf_ifs025', gfs: 'gfs_global' };

export const VARS = [
  'temperature_2m', 'temperature_850hPa', 'pressure_msl', 'relative_humidity_2m', 'relative_humidity_700hPa',
  'precipitation', 'geopotential_height_500hPa', 'geopotential_height_1000hPa',
];

/** The model's grid is about 9 km: places this close share one table (and one request). */
export const cell = (v) => Math.round(v * 10) / 10;

export function ecmwfUrl(lat, lon, model = 'ecmwf') {
  return `https://api.open-meteo.com/v1/forecast?latitude=${cell(lat)}&longitude=${cell(lon)}` +
    `&models=${MODELS[model]}&hourly=${VARS.join(',')}&forecast_days=8&past_hours=6&timezone=GMT`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const r0 = (v) => (v == null ? null : Math.round(v));

/**
 * The rows, every six hours (00, 06, 12, 18 UTC) from the last one before `now`, for seven days:
 * [{ time, t2m, t850, pressure, rh, rh700, rain, total, h500, thick }] — `rain` is the six hours'
 * rain, `total` the rain since the first row (mm); heights in decametres.
 */
export function parseEcmwf(json, now = Date.now()) {
  const h = json?.hourly ?? {};
  const times = h.time ?? [];
  const at = (k, i) => num(h[k]?.[i]);
  const start = now - 6 * 3600e3;
  const rows = [];
  let total = 0;
  let last = null;
  for (let i = 0; i < times.length; i++) {
    const ms = Date.parse(`${times[i]}Z`);
    // The rain of each hour counts once the table has begun.
    if (last != null) total += at('precipitation', i) ?? 0;
    if (ms < start || ms % (6 * 3600e3) !== 0) continue;
    if (rows.length >= 29) break;
    const prev = rows.at(-1)?.total ?? 0;
    const h500 = at('geopotential_height_500hPa', i);
    const h1000 = at('geopotential_height_1000hPa', i);
    const t2m = at('temperature_2m', i);
    // Past the model's last hour the values stop: no row of blanks.
    if (t2m == null) break;
    const row = {
      time: new Date(ms).toISOString(),
      t2m: r1(t2m), t850: r1(at('temperature_850hPa', i)), pressure: r0(at('pressure_msl', i)),
      rh: r0(at('relative_humidity_2m', i)), rh700: r0(at('relative_humidity_700hPa', i)),
      total: last == null ? 0 : r1(total), rain: null,
      h500: h500 == null ? null : r0(h500 / 10), thick: h500 == null || h1000 == null ? null : r0((h500 - h1000) / 10),
    };
    row.rain = last == null ? null : r1(row.total - prev);
    rows.push(row);
    last = i;
  }
  return { rows, elevation: num(json?.elevation) };
}

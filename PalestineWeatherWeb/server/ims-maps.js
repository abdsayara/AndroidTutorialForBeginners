// «خرائط الطقس»: the Israel Meteorological Service's forecast and observation maps, in Arabic.
// IMS allows copying and derived works when the source is named clearly (ims.gov.il/he/termOfuse,
// sections 2–3); the page names it once, at its foot: «المصدر: IMS».
// - Forecast: hourly model maps (temperature, humidity, wind, gusts, heat stress) as pictures over a
//   known box, and 6-hourly rain maps from three models.
// - Observations: the latest 10-minute readings of the stations, the daily and seasonal rain, and the
//   analysed synoptic maps.
// The pictures carry no Hebrew; their English captions are cut off and replaced by our own.
import { imsTime } from './imagery.js';

const IMS = 'https://ims.gov.il';
// The model maps exist only on the Hebrew site; only picture addresses and times are read from them.
export const FORECAST_URL = `${IMS}/he/model_maps/F`;
export const RAIN_FORECAST_URL = `${IMS}/he/model_maps/P`;
export const OBS_URL = `${IMS}/ar/hourly_observations_full`;
export const STATIONS_URL = `${IMS}/ar/all_observation_stations_data`;
export const RAIN_URL = `${IMS}/ar/rain_accum`;
export const RAIN_STATIONS_URL = `${IMS}/ar/rain_stations_data`;

/** The box the hourly forecast pictures cover (IMS's own map places them so): west, south, east, north. */
export const FORECAST_BBOX = [34.0, 29.3, 36.0, 33.5];

const PICTURE = /^\/sites\/default\/files\/ims_data\/map_images\/(forecast|model_maps|marine)\/[A-Za-z0-9_.\-()/]+\.png$/;
/** Only IMS map pictures pass through our server. */
export const isPicture = (p) => PICTURE.test(String(p ?? '')) && !String(p).includes('..');
export const pictureUrl = (p) => IMS + p;
/** Our own address for an IMS picture (the apps and the site load it from us). */
export const ourUrl = (p) => `/api/ims-map?p=${encodeURIComponent(p)}`;

/** "2026-12-04 22:00:00" in UTC → ISO. */
const utc = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(String(s ?? ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toISOString() : null;
};

// Colour scales, from IMS's own colour bars (bottom value first), with Arabic titles.
const scale = (title, unit, pairs) => ({ title, unit, steps: pairs.map(([from, color]) => ({ from, color })) });
export const LEGENDS = {
  temp: scale('درجة الحرارة', '°', [[-8, '#6c00ff'], [-4, '#4201ff'], [0, '#233cff'], [4, '#0376ff'], [8, '#00a8ff'], [12, '#00e4ff'], [14, '#00fff3'], [16, '#00ffbb'], [18, '#00ff83'], [20, '#00ff43'], [22, '#00ff04'], [24, '#4ef900'], [26, '#79f600'], [28, '#b8f200'], [30, '#e9ef00'], [32, '#ffd800'], [34, '#ffba00'], [36, '#ff9800'], [38, '#ff7a00'], [40, '#ff5c00'], [44, '#ff2c00'], [48, '#e60000']]),
  rh: scale('الرطوبة النسبية', '٪', [[5, '#AE1436'], [15, '#D42F31'], [25, '#EF562D'], [35, '#F3812D'], [45, '#FAC92C'], [50, '#F4E731'], [55, '#D2DE4A'], [60, '#B1D561'], [65, '#89CB7D'], [70, '#60C19A'], [75, '#37B6B7'], [80, '#12ADD1'], [85, '#079AD5'], [90, '#1383C6'], [95, '#1F6BB7'], [99, '#2B54A8']]),
  wind: scale('سرعة الرياح', 'كم/س', [[2, '#2B54A8'], [6, '#1F6BB7'], [10, '#079AD5'], [14, '#37B6B7'], [18, '#89CB7D'], [22, '#D2DE4A'], [26, '#F4E731'], [30, '#FAC92C'], [34, '#F6A42C'], [40, '#F3812D'], [50, '#F16A2D'], [60, '#EF562D'], [70, '#ED422E'], [80, '#EA2F2F'], [90, '#EA205D'], [100, '#E82189'], [110, '#E523C0']]),
  heat: scale('الإجهاد الحراري', 'DI', [[22, '#F9FE29'], [23, '#E9DE24'], [24, '#FFBF00'], [25, '#FF8000'], [26, '#FF6464'], [27, '#ff3302'], [28, '#a60606'], [29, '#540505'], [30, '#ff00ff'], [31, '#fcadfc'], [32, '#ffebff']]),
  rain: scale('كمية المطر', 'ملم', [[0.1, '#b5f6fa'], [0.2, '#15e0ee'], [0.7, '#0c93ff'], [1.2, '#10f20a'], [2, '#06c400'], [4, '#098d04'], [6, '#f5fd09'], [9, '#e6bf02'], [13, '#ff8e04'], [18, '#ff0101'], [24, '#ca0107'], [30, '#aa0b10'], [40, '#ff555a'], [50, '#ff339e'], [100, '#b000b0'], [200, '#ff00fd']]),
  season: scale('المطر منذ بداية الموسم', 'ملم', [[5, '#BB4605'], [10, '#DB6413'], [20, '#F37F0B'], [50, '#FFB41D'], [100, '#FDE869'], [150, '#FFFF00'], [200, '#9AFD69'], [250, '#47FF84'], [300, '#00EE00'], [400, '#00CC66'], [500, '#2DB8B5'], [600, '#15C2FF'], [700, '#0066FF'], [800, '#2534BF'], [900, '#3D1E96'], [1000, '#790AE8']]),
  percent: scale('النسبة من المعدل', '٪', [[10, '#ff937e'], [30, '#feb988'], [50, '#fed0b0'], [70, '#fbebde'], [90, '#ffffff'], [110, '#dffffc'], [130, '#b6eeff'], [150, '#7cd5fe'], [175, '#83a2f1'], [200, '#6a68ef'], [250, '#ae74fe'], [300, '#d390fe']]),
};

/** The hourly forecast layers: our id, IMS's code, the Arabic name, the legend. */
export const FORECAST_LAYERS = [
  { id: 'temp', code: 'TT', name: 'الحرارة', legend: 'temp' },
  { id: 'rh', code: 'RH', name: 'الرطوبة', legend: 'rh' },
  { id: 'wind', code: 'WS', name: 'الرياح', legend: 'wind' },
  { id: 'gust', code: 'Gust', name: 'هبّات الرياح', legend: 'wind' },
  { id: 'heat', code: 'HS', name: 'الإجهاد الحراري', legend: 'heat' },
];
const RAIN_MODELS = [['icon', 'ICON'], ['cosmo', 'COSMO'], ['ifs', 'ECMWF']];

/**
 * The hourly forecast maps from IMS's page data, from `now` on (at most 120 hours):
 * { run, bbox, layers: [{ id, name, legend, frames: [{ time, url }] }] }.
 */
export function parseForecast(json, now = Date.now()) {
  const runs = json?.data?.model_map?.['icon-ec-all'] ?? {};
  const run = Object.keys(runs).sort().at(-1);
  const maps = runs[run]?.il?.Fires ?? {};
  const layers = [];
  for (const l of FORECAST_LAYERS) {
    const slots = maps[l.code]?.['Z-2'] ?? {};
    const frames = Object.entries(slots)
      .map(([t, p]) => ({ time: utc(t), p }))
      .filter((f) => f.time && isPicture(f.p) && Date.parse(f.time) >= now - 3600_000)
      .sort((a, b) => a.time.localeCompare(b.time))
      .slice(0, 120)
      .map((f) => ({ time: f.time, url: ourUrl(f.p) }));
    if (frames.length) layers.push({ id: l.id, name: l.name, legend: l.legend, frames });
  }
  return { run: utc(run), bbox: FORECAST_BBOX, layers };
}

/**
 * The 6-hourly rain maps of the newest run that has them, one picture per model:
 * { run, frames: [{ time, maps: { icon, cosmo, ifs } }], models: [[id, name]] }.
 * The pictures have a line of English on top (the time); the apps cut it off (`cropTop`, as a share of the height).
 */
export function parseRainForecast(json) {
  const cmp = json?.data?.model_map?.comparison ?? {};
  const run = Object.keys(cmp).filter((r) => Object.keys(cmp[r] ?? {}).length).sort().at(-1);
  const frames = Object.entries(cmp[run] ?? {})
    .map(([t, byModel]) => ({
      time: utc(t),
      maps: Object.fromEntries(RAIN_MODELS.filter(([m]) => isPicture(byModel?.[m])).map(([m]) => [m, ourUrl(byModel[m])])),
    }))
    .filter((f) => f.time && Object.keys(f.maps).length)
    .sort((a, b) => a.time.localeCompare(b.time));
  const models = RAIN_MODELS.filter(([m]) => frames.some((f) => f.maps[m]));
  return { run: utc(run), frames, models, cropTop: 0.045 };
}

/** The analysed synoptic maps (updated once a day), with the share of the picture's height to cut at the top and bottom. */
export function synoptic(now = Date.now()) {
  // The day's analysis is for 00 UTC and appears around 04 UTC.
  const d = new Date(now - 4 * 3600_000);
  const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
  const pic = (f) => ourUrl(`/sites/default/files/ims_data/map_images/marine/${f}`);
  return [
    { id: 'surface', name: 'الضغط الجوي عند سطح الأرض', time: at, url: pic('Surf.-map-(mariners).png'), cropTop: 0.035, cropBottom: 0.05 },
    { id: 'upper', name: 'طبقات الجو العليا (500 ملّيبار)', time: at, url: pic('500mb-map-(mariners).png'), cropTop: 0.035, cropBottom: 0.05 },
  ];
}

const num = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

/** Every IMS station's position, from the station lists (one list per measured value). */
export function parseStations(json) {
  const out = {};
  for (const group of Object.values(json?.data ?? {})) {
    for (const s of Object.values(group ?? {})) {
      const lat = num(s?.lat); const lon = num(s?.lon);
      if (s?.sid && lat != null && lon != null) out[s.sid] = [Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000];
    }
  }
  return out;
}

/**
 * The latest readings of the stations (the newest 10-minute slot with most of the stations):
 * { time, stations: [{ lat, lon, temp, rh, wind, dir, gust, rain1h, rain24h }] }.
 */
export function parseObservations(json, positions) {
  const map = json?.data?.hourly_observations_map ?? {};
  const slots = Object.keys(map).sort().slice(-6);
  if (!slots.length) return { time: null, stations: [] };
  const most = Math.max(...slots.map((k) => Object.keys(map[k] ?? {}).length));
  const slot = [...slots].reverse().find((k) => Object.keys(map[k] ?? {}).length >= most * 0.85);
  const stations = [];
  for (const [sid, v] of Object.entries(map[slot] ?? {})) {
    const pos = positions[sid];
    if (!pos) continue;
    const s = {
      lat: pos[0], lon: pos[1],
      temp: round1(num(v.TD)), rh: num(v.RH) == null ? null : Math.round(num(v.RH)),
      wind: num(v.WS) == null ? null : Math.round(num(v.WS)), dir: num(v.WD) == null ? null : Math.round(num(v.WD)),
      gust: num(v.WSmax) == null ? null : Math.round(num(v.WSmax)),
      rain1h: round1(num(v.R01)), rain24h: round1(num(v.R24)),
    };
    if (Object.entries(s).some(([k, x]) => k !== 'lat' && k !== 'lon' && x != null)) stations.push(s);
  }
  return { time: imsTime(slot), stations };
}

/**
 * The rain gauges' last day: the day's rain (08:00 to 08:00), the season's and its share of the
 * average so far: { date, seasonStart, stations: [{ lat, lon, day, season, percent }] }.
 * IMS writes the amounts in tenths of a millimetre.
 */
export function parseRain(json, stationsJson) {
  const d = json?.data ?? {};
  const map = d.rain_accumulated_map ?? {};
  const date = Object.keys(map).sort().at(-1) ?? null;
  const pos = {};
  for (const s of Object.values(stationsJson?.data ?? {})) {
    const lat = num(s?.lat); const lon = num(s?.lon);
    if (s?.sid && lat != null && lon != null) pos[s.sid] = [Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000];
  }
  const stations = [];
  for (const [sid, v] of Object.entries(map[date] ?? {})) {
    if (!pos[sid]) continue;
    // Negative amounts mark a gauge without a reading.
    const tenth = (x) => (num(x) == null || num(x) < 0 ? null : Math.round(num(x)) / 10);
    const pct = num(v.RPP) == null || num(v.RPP) < 0 ? null : Math.round(num(v.RPP));
    const s = { lat: pos[sid][0], lon: pos[sid][1], day: tenth(v.RD), season: tenth(v.RA), percent: pct };
    if (s.day != null || s.season != null || s.percent != null) stations.push(s);
  }
  return { date, seasonStart: d.season_start ?? null, stations };
}

/**
 * Where our own weather stations («محطات الطقس») stand: their sources give no position, so each
 * takes its town's (close enough for a map of the country). A station not listed stays off the maps.
 */
export const OUR_STATION_POS = {
  '9443a903846e475b93c78cc2a9167d78': [31.556, 35.1], // شمال الخليل
  '2e60180f8b69412082cb0111618c9e01': [31.778, 35.232], // القدس
  9105674640: [31.531, 35.09], // مدينة الخليل
  3726519704: [31.694, 35.169], // الخضر
  'wu-IDEIRB6': [32.066, 35.025], // دير بلوط
};

/**
 * Our stations' rain for the observation maps: today's (since midnight) and the season's, from
 * readings of the last three hours only: [{ name, lat, lon, today, season }].
 */
export function ourRain(stations, now = Date.now()) {
  const out = [];
  for (const s of stations ?? []) {
    const pos = OUR_STATION_POS[s?.id];
    const n = s?.now;
    if (!pos || !n || !(now - Date.parse(n.updated) < 3 * 3600_000)) continue;
    const today = num(n.rain);
    const season = num(n.seasonalRain);
    if (today == null && season == null) continue;
    out.push({ name: String(s.name ?? ''), lat: pos[0], lon: pos[1], today: today == null || today < 0 ? null : round1(today), season: season == null || season < 0 ? null : Math.round(season) });
  }
  return out;
}

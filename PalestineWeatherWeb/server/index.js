// Palestine Weather — web server. Serves the front end from ../public and a small JSON
// API that fetches, normalises and caches the upstream data sources.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cache } from './cache.js';
import { AlertStore, startAlertJob } from './alerts.js';
import { CITIES, REGIONS, cityById, nearestCity } from './cities.js';
import * as S from './sources.js';
import { Budget, RateLimit, SECURITY_HEADERS, clientAddress } from './guard.js';
import * as P from './prayer.js';
import * as R from './roads.js';
import * as SAT from './satellite.js';
import * as IMG from './imagery.js';
import * as WM from './ims-maps.js';
import * as IR from './ims-rain.js';
import * as EC from './ecmwf.js';
import * as LT from './lightning.js';
import * as NC from './nowcast.js';
import * as RN from './radar-now.js';
import * as M from './markets.js';
import * as DIR from './directory.js';
import * as FARM from './farm.js';
import * as ADS from './ads.js';
import * as W from './watan.js';
import * as RA from './rain-amounts.js';
import * as WU from './wunderground.js';
import * as SOL from './solar.js';
import * as SEA from './seasons.js';
import * as SEAS from './sea.js';
import * as WEL from './wells.js';
import * as HIS from './history.js';
import * as BEE from './bees.js';
import * as ENS from './ensemble.js';
import { PALHUB_URL, parsePalhub } from './palhub.js';
import * as YT from './yatta.js';
import { telegramConfigured, readChats } from './telegram.js';
import { demoFetch } from './demo.js';

/** The cities in the models' rain totals table, north to south. */
const RAIN_TOTAL_CITIES = ['jenin', 'tubas', 'tulkarm', 'nablus', 'qalqilya', 'salfit', 'ramallah', 'jericho', 'jerusalem', 'bethlehem', 'hebron', 'gaza', 'khanyunis', 'rafah'];

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, '..', 'public');
const DATA = process.env.DATA_DIR ?? path.join(ROOT, '..', 'data');
const PORT = Number(process.env.PORT ?? 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
  '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * A known city (?city=id) or any point in Palestine (?lat=&lon=). Free points are
 * rounded to ~100 m so nearby visitors share cache entries.
 */
function requirePlace(q) {
  if (q.has('city')) {
    const city = cityById(q.get('city'));
    if (!city) throw new HttpError(400, 'unknown city');
    return city;
  }
  const lat = Number(q.get('lat'));
  const lon = Number(q.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !S.inBounds(lat, lon)) throw new HttpError(400, 'lat/lon outside Palestine');
  const rl = +lat.toFixed(3);
  const ro = +lon.toFixed(3);
  return { id: `p${rl}_${ro}`, lat: rl, lon: ro };
}

/**
 * The same place for the weather: a free point is rounded to about a kilometre (finer than
 * the weather model's own grid), so neighbours share one answer and made-up points cannot
 * each cost an upstream request.
 */
function weatherPlace(c) {
  if (!String(c.id).startsWith('p')) return c;
  const lat = +c.lat.toFixed(2);
  const lon = +c.lon.toFixed(2);
  return { id: `p${lat}_${lon}`, lat, lon };
}

/** Route table: path → (query, cache) → {data, fetchedAt, stale} | plain object. */
export function makeRoutes(cache, alerts, { demo = false, budget = new Budget() } = {}) {
  // Requests for free points or by id cost an upstream call each time they are new: they share
  // a budget, so the weather sources' allowance cannot be spent by a flood of made-up ones.
  const radarFrames = new Map();
  const radarMaps = new Map();
  // The IMS stations' places, and their latest readings (shared by the maps and «مزرعتي»).
  const imsStations = () => cache.get('ims_obs_stations', 86400, async () => WM.parseStations(await cache.json(WM.STATIONS_URL)));
  const imsObservations = async (pos) => {
    const p = pos ?? await imsStations();
    return cache.get('ims_obs', 600, async () => WM.parseObservations(await cache.json(WM.OBS_URL), p.data));
  };
  // Our weather stations («محطات الطقس»): «طقس الوطن»'s, ours, and Weather Underground's.
  const ourStations = () => {
    return cache.get('watan_stations', 300, async () => {
      // The list of stations changes rarely; their readings every few minutes.
      const watanList = (await cache.get('watan_station_list', 86400, async () => W.parseStations(await cache.text(W.STATIONS_URL)))).data;
      // Our own stations after «طقس الوطن»'s; one its list already carries takes our name and fallback.
      const ours = (s) => WU.EXTRA_STATIONS.find((x) => x.id === s.id);
      const list = [
        ...watanList.map((s) => (ours(s) ? { ...s, ...ours(s), sticker: s.sticker } : s)),
        ...WU.EXTRA_STATIONS.filter((x) => !watanList.some((s) => s.id === x.id)),
      ];
      const key = process.env.WU_API_KEY;
      return Promise.all(list.map(async (s) => {
        // «طقس الوطن» writes «owner - place»; our own stations carry their name as it is.
        const station = { id: s.id, name: ours(s) ? s.name : W.stationName(s.name), sticker: s.sticker ?? null };
        try {
          if (s.kind === 'weatherlink') return { ...station, now: W.parseWeatherlink(await cache.json(W.weatherlinkUrl(s.id))) };
          const [values, stats] = await Promise.all(W.weathercloudUrls(s.id).map((u, i) => cache.json(u, W.WEATHERCLOUD_HEADERS).catch((err) => (i ? {} : Promise.reject(err)))));
          return { ...station, now: W.parseWeathercloud(values, stats) };
        } catch (err) {
          // A station also on Weather Underground: its readings from there when Weathercloud fails.
          if (s.wu && key) {
            try {
              const [cur, day] = await Promise.all([cache.json(WU.currentUrl(s.wu, key)), cache.json(WU.todayUrl(s.wu, key)).catch(() => ({}))]);
              return { ...station, now: WU.parseWu(cur, day) };
            } catch { /* fall through to no readings */ }
          }
          return { ...station, now: null, error: err.message };
        }
      })).then(async (watan) => {
        // Weather Underground stations, when we have our own key for their API.
        const wu = await Promise.all(WU.WU_STATIONS.map(async (s) => {
          const station = { id: `wu-${s.id}`, name: s.name, sticker: null };
          if (!key) return { ...station, now: null, error: 'no WU_API_KEY' };
          try {
            const [cur, day] = await Promise.all([cache.json(WU.currentUrl(s.id, key)), cache.json(WU.todayUrl(s.id, key)).catch(() => ({}))]);
            return { ...station, now: WU.parseWu(cur, day) };
          } catch (err) {
            return { ...station, now: null, error: err.message };
          }
        }));
        return [...watan, ...wu];
      });
    });
  };
  // One table per model and grid cell, fetched every three hours at most.
  const modelTable = async (p, model) => {
    if (!EC.MODELS[model]) throw new HttpError(400, 'unknown model');
    const key = `table_${model}_${EC.cell(p.lat)}_${EC.cell(p.lon)}`;
    const r = await cache.get(key, 3 * 3600, costly(async () => EC.parseEcmwf(await cache.json(EC.ecmwfUrl(p.lat, p.lon, model)))));
    // Rows already past drop out between refreshes.
    const from = Date.now() - 6 * 3600e3;
    return { ...r, data: { source: model.toUpperCase(), ...r.data, rows: r.data.rows.filter((x) => Date.parse(x.time) >= from) }, cdnSeconds: 1800 };
  };
  const imsMaps = new Map();
  // One IMS map picture (forecast, rain forecast or synoptic), passed through and kept in memory.
  const imsMap = async (p) => {
    const hit = imsMaps.get(p);
    if (hit && Date.now() - hit.at < (p.includes('/marine/') ? 3600_000 : 86400_000)) return hit.body;
    if (!budget.take()) throw new HttpError(429, 'busy, try again shortly');
    const res = await fetch(WM.pictureUrl(p), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PalestineWeather)' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, 'map not available');
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > 4_000_000 || body.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new HttpError(502, 'not a picture');
    imsMaps.delete(p);
    imsMaps.set(p, { body, at: Date.now() });
    while (imsMaps.size > 80) imsMaps.delete(imsMaps.keys().next().value);
    return body;
  };
  // «دليل فلسطين»: read from our database hourly; without it, the last copy, then the one shipped with the site.
  // Reading the whole database takes seconds on a cold start, so a visitor never waits for it: after
  // a moment the copy shipped with the site answers, and the database read finishes in the background.
  let prepared = null;
  let reading = null;
  const directory = async () => {
    reading ??= cache.get('directory', 3600, () => DIR.fetchAll(cache.fetch))
      .then((r) => { if (prepared?.at !== r.fetchedAt) prepared = { at: r.fetchedAt, places: DIR.prepare(r.data), stale: r.stale }; })
      .catch(() => {})
      .finally(() => { reading = null; });
    if (!prepared) await Promise.race([reading, new Promise((ok) => setTimeout(ok, 1200))]);
    if (!prepared) prepared = { at: 0, places: DIR.prepare(await DIR.readSnapshot()), stale: false };
    return { places: prepared.places, r: { fetchedAt: prepared.at || Date.now(), stale: prepared.stale } };
  };
  // One radar picture from IMS (a name from its list). A frame never changes: the newest few dozen stay in memory.
  const radarFrame = async (file) => {
    const hit = radarFrames.get(file);
    if (hit) return hit;
    if (!budget.take()) throw new HttpError(429, 'busy, try again shortly');
    const res = await fetch(IMG.radarFileUrl(file), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, 'frame not available');
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > 2_000_000 || body.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new HttpError(502, 'not a picture');
    radarFrames.set(file, body);
    while (radarFrames.size > 60) radarFrames.delete(radarFrames.keys().next().value);
    return body;
  };
  // The rain in a picture, read once.
  const radarMap = async (file) => {
    if (!radarMaps.has(file)) {
      radarMaps.set(file, NC.radarLevels(await radarFrame(file)));
      while (radarMaps.size > 16) radarMaps.delete(radarMaps.keys().next().value);
    }
    return radarMaps.get(file);
  };
  // Cities whose next 12 hours are unsettled. Without a forecast at all, every city counts as unsettled.
  const unsettled = async () => {
    const r = await cache.get('unsettled2', 3600, async () => NC.parseUnsettled(await cache.json(NC.unsettledUrl()))).catch(() => null);
    return r?.data ?? Object.fromEntries(CITIES.map((c) => [c.id, true]));
  };
  // The radar's view of some places: the latest picture, the one ten minutes before it and the one half an hour before.
  const radarView = async (places) => {
    // IMS out of reach reads as the radar being off: nothing to say, not an error.
    const list = ((await cache.get('ims_radar', 120, async () => IMG.parseRadar(await cache.json(IMG.IMS_LIST_URL))).catch(() => null))?.data ?? [])
      .map((f) => ({ ...f, ms: Date.parse(f.time) }));
    if (!list.length) return NC.assess([], places);
    const last = list.at(-1);
    const near = (ms) => list.reduce((a, b) => (Math.abs(b.ms - ms) < Math.abs(a.ms - ms) ? b : a));
    // Half an hour back (the movement), ten minutes (the check), every picture of the last twenty (light rain
    // flickers), and every quarter hour back to two hours (whether rain dies out on its way here).
    const picked = [...new Set([120, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5, 0].map((m) => near(last.ms - m * 60_000)))];
    const frames = [];
    for (const f of picked) frames.push({ time: f.ms, frame: await radarMap(f.file) });
    return NC.assess(frames, places);
  };
  // The listed cities nearest a place (within 45 km), closest first.
  const nearbyCities = (lat, lon, n = 4) => CITIES
    .map((c) => ({ c, d: Math.hypot(c.lat - lat, (c.lon - lon) * Math.cos((lat * Math.PI) / 180)) * 111 }))
    .filter((x) => x.d <= 45 && x.d > 1).sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.c);
  const costly = (load) => async () => {
    if (!budget.take()) throw new HttpError(429, 'busy, try again shortly');
    return load();
  };
  // A farm's next day and a half: the forecast at its height, the nearest IMS stations' rain, and the
  // reporters' total for the latest spell (the models miss much of the hills' rain).
  const fieldReport = async (q, farm) => {
    const c = weatherPlace(requirePlace(q));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
    const [r, height, amounts] = await Promise.all([
      cache.get(`farm3_${c.id}`, 1800, costly(async () => FARM.parseFarmHours(await ENS.together(cache.json.bind(cache), FARM.farmUrl(c.lat, c.lon), ENS.WEATHER_MODELS)))),
      elevationAt(requirePlace(q)),
      cache.get('rain_amounts', 900, async () => RA.parseRainSheet(await cache.text(RA.SHEET_CSV_URL), RA.placeIndex(await placesList()))).catch(() => null),
    ]);
    const observed = await Promise.race([
      imsObservations().then((o) => FARM.nearbyRain(o, c.lat, c.lon)).catch(() => null),
      new Promise((ok) => setTimeout(() => ok(null), 4000)),
    ]);
    const spell = WEL.spellsAt(amounts?.data?.events, new Map(), c.lat, c.lon, today).filter((x) => x.station).sort((a, b) => (a.to ?? a.from).localeCompare(b.to ?? b.from)).at(-1) ?? null;
    return { ...r, data: FARM.assess(FARM.atHeight(r.data, height), farm, observed, spell) };
  };
  // Villages, towns and cities ship with the site (scripts/build-places.py, from lists of Arab towns and villages):
  // the live Overpass servers proved too unreliable to depend on.
  const fetchPlaces = async () => JSON.parse(await readFile(new URL('./data/places.json', import.meta.url), 'utf8'));
  // Rain coming to a place within two hours, by the radar (only when the weather is unsettled),
  // with the nearest cities' arrival times and the rain's direction and speed.
  const nowcastAt = (p) => cache.get(`nowcast2_${p.lat.toFixed(2)}_${p.lon.toFixed(2)}`, 120, async () => {
    const area = nearestCity(p.lat, p.lon).city;
    if (!(await unsettled())[area.id]) return { state: 'stable', at: null };
    const near = nearbyCities(p.lat, p.lon);
    const { at, results, motion } = await radarView([{ id: 'here', lat: p.lat, lon: p.lon }, ...near]);
    return {
      ...results.here, at, motion: motion ?? null,
      nearby: near.map((c) => ({ id: c.id, name: c.name, ...results[c.id] })),
    };
  });
  // The same for every listed city at once: read by the map and the scheduled rain alerts.
  const nowcastAreas = () => cache.get('nowcast_areas', 120, async () => {
    const calm = await unsettled();
    const open = CITIES.filter((c) => calm[c.id]);
    if (!open.length) return { at: null, areas: Object.fromEntries(CITIES.map((c) => [c.id, { state: 'stable' }])) };
    const { at, results, motion } = await radarView(open);
    return { at, motion: motion ?? null, areas: Object.fromEntries(CITIES.map((c) => [c.id, results[c.id] ?? { state: 'stable' }])) };
  });
  /** The radar's reading, or null when it cannot be had (the forecast then stands as it is). */
  const radarOrNull = (promise) => promise.then((r) => r.data ?? r).catch(() => null);
  // The IMS models' 6-hour rain pictures read onto a grid over Palestine (all three models, every
  // 6 hours of their latest runs); null when they cannot be had (the forecast then stands as it is).
  const imsRain = () => cache.get('ims_rain_grid2', 1800, async () => IR.rainGrid(await cache.json(WM.RAIN_FORECAST_URL), async (url) => {
    const res = await cache.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PalestineWeather)' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  })).then((r) => r.data).catch(() => null);
  const imsAt = async (p) => {
    const g = await imsRain();
    return { days: IR.daysAt(g, p.lat, p.lon), windows: IR.windowsAt(g, p.lat, p.lon) };
  };

  // The ground's height at a free point itself (the forecast is shared by the points about a
  // kilometre around, and in the hills their heights differ by up to 150 m). Kept for a year;
  // null when it does not come quickly.
  const elevationAt = (p) => (!String(p.id).startsWith('p') ? Promise.resolve(null) : Promise.race([
    cache.get(`elev_${p.id}`, 365 * 86400, async () => {
      // Its own allowance: a height is a small call, and must not use up the forecasts'.
      if (!heightBudget.take()) throw new HttpError(429, 'busy');
      return num0((await cache.json(S.elevationUrl([p]))).elevation?.[0]);
    })
      .then((r) => r.data),
    new Promise((res) => setTimeout(res, 3000, null)),
  ]).catch(() => null));
  const heightBudget = new Budget(60, 1);
  // Counting ad views and clicks: a few each second at most, so a flood cannot fill the report.
  const countBudget = new Budget(30, 5);
  const num0 = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  // ECMWF, GFS and ICON together: now, hour by hour and day by day for the fortnight (the app reads it too).
  // Read beside the forecast, it costs nothing more of the allowance; asked for on its own, it does.
  const loadModels = (c) => async () => ENS.parseModels(await cache.json(ENS.modelsUrl(c.lat, c.lon)));
  const forecastModels = (c, own = false) => cache.get(`models_${c.id}`, 1800, own ? costly(loadModels(c)) : loadModels(c));
  const forecastFor = (c) => cache.get(`forecast10_${c.id}`, 900, costly(async () => {
    // The other models ride along; without them the forecast still stands on its own.
    const [o, models, ens] = await Promise.all([
      cache.json(S.forecastUrl(c.lat, c.lon)),
      cache.json(S.rainModelsUrl(c.lat, c.lon)).catch(() => null),
      forecastModels(c).catch(() => null),
    ]);
    const fc = S.parseForecast(o);
    if (ens) {
      fc.current = ENS.overlayCurrent(fc.current, ens.data.hours);
      fc.hours = ENS.overlayHours(fc.hours, ens.data.hours, fc.current.time);
      fc.days = ENS.overlayDays(fc.days, ens.data.days);
    }
    fc.rainOutlook = models ? S.rainOutlook(fc, S.parseRainModels(models), fc.current.time) : null;
    return S.applyRainMajority(fc, fc.rainOutlook);
  }));
  const placesList = async () => (await cache.get('places2', 7 * 86400, fetchPlaces)).data;
  return {
    '/api/cities': async () => ({ data: { cities: CITIES, regions: REGIONS, demo, liveAlerts: !!alerts.live } }),

    '/api/forecast': async (q) => {
      const p = requirePlace(q);
      const c = weatherPlace(p);
      // Rain "now" is the radar's: read it beside the cached forecast and correct this hour by it.
      const [r, radar, height, ims] = await Promise.all([forecastFor(c), radarOrNull(nowcastAt(p)), elevationAt(p), imsAt(p)]);
      const data = RN.radarCorrect(S.atElevation(r.data, height), radar);
      // The coming days' rain is weighed with the IMS models' rain maps too, not Open-Meteo's alone;
      // their 6-hour windows ride along for the activities card.
      return { ...r, data: { ...data, hours: IR.blendHours(data.hours, ims.windows), days: IR.blendDays(data.days, ims.days), imsWindows: ims.windows ?? [] }, cdnSeconds: 120 };
    },

    // ECMWF, GFS and ICON together, for the app's own forecast.
    '/api/models': async (q) => {
      const c = weatherPlace(requirePlace(q));
      return { ...(await forecastModels(c, true)), cdnSeconds: 900 };
    },
    // The same hours for the app's first version that read them (its own rule stops after three days).
    '/api/hourly-models': async (q) => {
      const c = weatherPlace(requirePlace(q));
      const r = await forecastModels(c, true);
      return { ...r, data: r.data.hours, cdnSeconds: 900 };
    },

    // The IMS models' rain for a place, day by day (the app weighs its own forecast with it).
    '/api/ims-rain': async (q) => {
      const p = requirePlace(q);
      const g = await imsRain();
      return { data: { days: IR.daysAt(g, p.lat, p.lon) ?? [], windows: IR.windowsAt(g, p.lat, p.lon) ?? [], models: (g?.models ?? []).map((m) => ({ model: m.model, run: m.run })) }, fetchedAt: Date.now(), stale: false, cdnSeconds: 900 };
    },


    // Each model's rain added up from now (today, 24 / 48 hours, or all it forecasts): a fine grid
    // for the map and the totals at the main cities.
    '/api/ims-rain-total': async (q) => {
      const period = IR.PERIODS.includes(q.get('period')) ? q.get('period') : 'all';
      const g = await imsRain();
      const t = IR.totals(g, period);
      if (!t) throw new HttpError(503, 'IMS rain maps unavailable');
      const cities = RAIN_TOTAL_CITIES.map((id) => cityById(id)).filter(Boolean);
      return {
        data: {
          period, grid: IR.FINE_GRID,
          models: t.map(({ values, ...m }) => m),
          cities: cities.map((c) => ({ id: c.id, name: c.name, lat: c.lat, lon: c.lon, mm: Object.fromEntries(t.map((m) => [m.model, IR.totalAt(m, c.lat, c.lon)])) })),
        },
        fetchedAt: Date.now(), stale: false, cdnSeconds: 900,
      };
    },

    // «الطاقة الشمسية»: what 1 kW of panels makes at a place, by the way they face and tilt.
    '/api/solar': async (q) => {
      const c = weatherPlace(requirePlace(q));
      const tilt = SOL.TILTS[q.get('tilt')] ?? SOL.TILTS.normal;
      const facing = SOL.FACINGS[q.get('facing')] ? q.get('facing') : 's';
      // The sunshine of ECMWF, GFS and ICON together, each hour the middle one.
      const r = await cache.get(`solar2_${c.id}_${facing}_${tilt}`, 1800, costly(async () => {
        const answers = await Promise.all(SOL.FACINGS[facing].map((az) => ENS.together(cache.json.bind(cache), SOL.solarUrl(c.lat, c.lon, tilt, az), ENS.WEATHER_MODELS)));
        return SOL.parseSolar(answers, c.lat, c.lon);
      }));
      return { ...r, data: { ...r.data, tilt, facing }, cdnSeconds: 900 };
    },

    // «المواسم الشعبية»: the folk calendar's winter seasons, with their normal and actual weather
    // at the nearest city (the 30-year normal is kept for months; the recent days for hours).
    '/api/seasons': async (q) => {
      const p = requirePlace(q);
      const city = String(p.id).startsWith('p') ? nearestCity(p.lat, p.lon).city : p;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
      const span = SEA.ranges(today);
      const [normals, recent] = await Promise.all([
        cache.get(`season_norm2_${city.id}`, 90 * 86400, costly(async () => {
          const raw = await cache.json(SEA.archiveUrl(city.lat, city.lon, ...span.normals));
          return { ...SEA.winterOnly(raw), scale: SEA.rainScale(raw, city.id) };
        })),
        cache.get(`season_recent_${city.id}_${today}`, 6 * 3600, costly(async () => {
          const [a, f] = await Promise.all([cache.json(SEA.archiveUrl(city.lat, city.lon, ...span.recent)), cache.json(SEA.recentUrl(city.lat, city.lon))]);
          return { a, f };
        })),
      ]);
      const scale = normals.data.scale ?? 1;
      const data = SEA.seasonsReport({ normals: SEA.parseDaily(normals.data), recent: SEA.parseDaily({ ...recent.data.a, scale }, recent.data.f), today });
      return { data: { ...data, place: { id: city.id, name: city.name } }, fetchedAt: recent.fetchedAt, stale: recent.stale, cdnSeconds: 3 * 3600 };
    },

    // «هذا اليوم عبر السنين»: today against the same date in every year since 1950 at the nearest city.
    // The long archive is kept for months; the days since it, for hours.
    '/api/history': async (q) => {
      const p = requirePlace(q);
      const city = String(p.id).startsWith('p') ? nearestCity(p.lat, p.lon).city : p;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
      const base = await cache.get(`hist_base_${city.id}`, 180 * 86400, costly(async () => {
        const raw = await cache.json(HIS.archiveUrl(city.lat, city.lon, HIS.FIRST, HIS.archiveEnd(today)));
        return { ...HIS.compact(raw), scale: SEA.rainScale(raw, city.id) };
      }));
      const recent = await cache.get(`hist_recent_${city.id}_${today}`, 6 * 3600, costly(async () => {
        const from = base.data.end ? new Date(Date.parse(base.data.end) + 86400000).toISOString().slice(0, 10) : today;
        const to = HIS.archiveEnd(today);
        const [gap, f] = await Promise.all([
          from <= to ? cache.json(HIS.archiveUrl(city.lat, city.lon, from, to)) : null,
          cache.json(HIS.recentUrl(city.lat, city.lon)),
        ]);
        return { gap: gap && HIS.compact(gap), f };
      }));
      const scale = base.data.scale ?? 1;
      const map = HIS.toMap([base.data, recent.data.gap, recent.data.f], scale);
      const data = HIS.historyReport(map, today);
      return { data: { ...data, place: { id: city.id, name: city.name } }, fetchedAt: recent.fetchedAt, stale: recent.stale, cdnSeconds: 3 * 3600 };
    },

    // «البحر»: waves, wind and the water at a beach (?spot=, or the one nearest ?lat=&lon=).
    '/api/sea': async (q) => {
      let spot = SEAS.spotById(q.get('spot'));
      let km = null;
      if (!spot && q.has('lat')) { const p = requirePlace(q); ({ spot, km } = SEAS.nearestSpot(p.lat, p.lon)); km = Math.round(km); }
      spot ??= SEAS.SPOTS[0];
      // Several wave models and several wind models, each hour the middle of their answers.
      const r = await cache.get(`sea2_${spot.id}`, 1800, costly(async () => {
        const [m, w] = await Promise.all([
          ENS.together(cache.json.bind(cache), SEAS.marineUrl(spot), ENS.WAVE_MODELS),
          ENS.together(cache.json.bind(cache), SEAS.windUrl(spot), ENS.WEATHER_MODELS),
        ]);
        return SEAS.parseSea(m, w);
      }));
      const now = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Hebron' }).slice(0, 16).replace(' ', 'T');
      return {
        ...r,
        data: {
          spots: SEAS.SPOTS.map(({ id, name, coast }) => ({ id, name, coast })), spot: { id: spot.id, name: spot.name, coast: spot.coast }, km,
          now, advice: SEAS.seaAdvice(r.data, now), chart: SEAS.next48(r.data.hours, now),
          days: r.data.days.filter((d) => d.date >= now.slice(0, 10)).map((d) => ({ ...d, dir: SEAS.dirName(d.windDir) })),
        },
        cdnSeconds: 900,
      };
    },

    // «النحّال»: when the bees fly, when to open the hives, the week, warnings, forage and the month's task.
    '/api/bees': async (q) => {
      const c = weatherPlace(requirePlace(q));
      // Three models' hours read together, and the IMS models' rain maps for the days.
      const [r, ims] = await Promise.all([
        cache.get(`bees2_${c.id}`, 1800, costly(async () => BEE.parseBees(await ENS.together(cache.json.bind(cache), BEE.beesUrl(c.lat, c.lon), ENS.WEATHER_MODELS)))),
        imsAt(c).catch(() => ({ days: null })),
      ]);
      const now = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Hebron' }).slice(0, 16).replace(' ', 'T');
      return { ...r, data: BEE.beesReport(BEE.withImsRain(r.data, ims.days), now), cdnSeconds: 900 };
    },

    // «بئري»: the season's rain spells at a home (the reporters' nearest station, else the model),
    // the coming spell's range from the IMS models, and the place's yearly normal.
    '/api/wells': async (q) => {
      const c = weatherPlace(requirePlace(q));
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
      const [amounts, daily, g] = await Promise.all([
        cache.get('rain_amounts', 900, async () => RA.parseRainSheet(await cache.text(RA.SHEET_CSV_URL), RA.placeIndex(await placesList()))).catch(() => null),
        cache.get(`wells_daily_${c.id}`, 3 * 3600, costly(async () => cache.json(WEL.dailyUrl(c.lat, c.lon)))),
        imsRain().catch(() => null),
      ]);
      const days = WEL.dailyRain(daily.data);
      const t = g ? IR.totals(g, 'all') : null;
      const models = t ? Object.fromEntries(t.map((m) => [m.model, IR.totalAt(m, c.lat, c.lon)])) : {};
      const city = nearestCity(c.lat, c.lon).city;
      return {
        data: {
          today, seasonStart: WEL.seasonStart(today),
          spells: WEL.spellsAt(amounts?.data?.events, days, c.lat, c.lon, today),
          next: WEL.nextSpell(days, today, models),
          normal: SEA.ANNUAL_RAIN[city.id] ?? null, normalPlace: city.name,
        },
        fetchedAt: daily.fetchedAt, stale: daily.stale, cdnSeconds: 1800,
      };
    },

    '/api/air': async (q) => {
      const c = weatherPlace(requirePlace(q));
      return cache.get(`air3_${c.id}`, 1800, costly(async () => S.parseAir(await cache.json(S.airUrl(c.lat, c.lon)))));
    },

    // Both corrected by the majority of three models where the other two can be reached.
    '/api/now': async () => {
      const [r, radar] = await Promise.all([
        cache.get('cities_now2', 900, async () => {
          const [o, models] = await Promise.all([cache.json(S.citiesNowUrl()), cache.json(S.citiesRainUrl()).catch(() => null)]);
          return S.parseCitiesNow(o, undefined, models);
        }),
        radarOrNull(nowcastAreas()),
      ]);
      // Rain "now" on the map is the radar's too.
      const areas = radar?.areas ?? {};
      return { ...r, data: Object.fromEntries(Object.entries(r.data).map(([id, n]) => [id, RN.radarCorrectNow(n, areas[id])])), cdnSeconds: 120 };
    },

    '/api/grid': async () => cache.get('grid3', 1800, async () => {
      const [o, models] = await Promise.all([cache.json(S.gridUrl()), cache.json(S.gridRainUrl()).catch(() => null)]);
      return S.parseGrid(o, undefined, undefined, models);
    }),

    '/api/quakes': async (q) => {
      const days = Number(q.get('days') ?? 7);
      if (![1, 7, 30].includes(days)) throw new HttpError(400, 'days must be 1, 7 or 30');
      return cache.get(`quakes_${days}`, 600, async () => S.parseQuakes(await cache.json(S.quakesUrl(days))));
    },

    '/api/prayer': async (q) => {
      const c = requirePlace(q);
      // From Dar al-Ifta's perpetual timetable, nothing fetched.
      const data = { ...P.prayerDay(S.palestineDate()), qibla: S.qiblaBearing(c.lat, c.lon) };
      return { data, fetchedAt: Date.now(), stale: false };
    },

    '/api/rates': async () => cache.get('rates', 6 * 3600, async () => S.parseRates(await cache.json(S.RATES_URL))),

    // The currency page: the shekel by the Monetary Authority, gold, the month's fuel prices.
    '/api/markets': async () => {
      const rates = cache.get('rates', 6 * 3600, async () => S.parseRates(await cache.json(S.RATES_URL)));
      const pma = cache.get('pma', M.pmaTtl(), () => M.fetchPma(cache.fetch)).catch(() => null);
      const gold = cache.get('gold', 900, async () => {
        for (const url of M.GOLD_URLS) {
          const p = await cache.json(url).then(M.parseGold).catch(() => null);
          if (p) return { usdOz: p, url };
        }
        throw new Error('no gold price');
      }).catch(() => null);
      const [r, p, g] = await Promise.all([rates.catch(() => null), pma, gold]);
      const all = { ...(r?.data.rates ?? {}) };
      const official = p?.data ?? null;
      // The Authority's middle rate for the dollar and the dinar, where it has one.
      for (const code of ['USD', 'JOD']) if (official?.[code]?.mid && all[code]) all[code] = { ...all[code], ils: official[code].mid };
      const shekel = official ?? (all.USD && all.JOD ? { date: null, USD: { mid: all.USD.ils }, JOD: { mid: all.JOD.ils }, previous: null } : null);
      if (!shekel && !g) throw new HttpError(502, 'markets unavailable');
      return {
        data: {
          shekel, official: !!official, rates: all, ratesUpdated: r?.data.updated ?? null,
          gold: g ? M.goldPrices(g.data.usdOz, shekel) : null,
          fuel: M.FUEL,
        },
        cdnSeconds: 900,
      };
    },

    // «دليل فلسطين»: our own copy of the places, searched here.
    '/api/directory': async (q) => {
      const cat = q.get('cat') || null;
      const city = q.get('city') || null;
      if (cat && !DIR.CATEGORIES.some((c) => c.id === cat)) throw new HttpError(400, 'unknown category');
      if (city && !DIR.DIR_CITIES.some((c) => c.id === city)) throw new HttpError(400, 'unknown city');
      const text = (q.get('q') ?? '').slice(0, 60);
      const lat = q.has('lat') ? Number(q.get('lat')) : NaN;
      const lon = q.has('lon') ? Number(q.get('lon')) : NaN;
      if (q.has('lat') && !S.inBounds(lat, lon)) throw new HttpError(400, 'lat/lon outside Palestine');
      const offset = Math.min(Math.max(0, Number(q.get('offset')) || 0), 10000);
      const { places, r } = await directory();
      return { data: DIR.search(places, { cat, city, q: text, lat, lon, open: q.get('open') === '1', offset, limit: 30 }), fetchedAt: r.fetchedAt, stale: r.stale, cdnSeconds: 300 };
    },
    '/api/directory-meta': async () => {
      const { places, r } = await directory();
      return { data: DIR.counts(places), fetchedAt: r.fetchedAt, stale: r.stale, cdnSeconds: 3600 };
    },
    '/api/place': async (q) => {
      const id = Number(q.get('id'));
      if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'bad id');
      const { places, r } = await directory();
      const p = places.find((x) => x.id === id);
      if (!p) throw new HttpError(404, 'not found');
      return { data: DIR.details(p), fetchedAt: r.fetchedAt, stale: r.stale, cdnSeconds: 300 };
    },

    // Ads: the local ones running today, AdSense for the places they leave empty.
    '/api/ads': async () => {
      let ads = [];
      try { ads = (await cache.get('ads', 300, () => ADS.fetchAds(cache.fetch))).data; } catch { /* no ads is fine */ }
      let quiet = false;
      try { quiet = ADS.quietNow(await alerts.list()); } catch { /* no alerts known */ }
      return { data: { ads, adsense: ADS.adsenseConfig(), quiet }, cdnSeconds: 300 };
    },
    // Views (?ids=a,b) and clicks (?click=1&ids=a) for the advertiser's report; never cached.
    '/api/ad-seen': async (q) => {
      const ids = ADS.adIds(q.get('ids'));
      if (!ids.length) throw new HttpError(400, 'bad ids');
      if (!demo && countBudget.take()) await ADS.countAds(ids, q.get('click') === '1', cache.fetch).catch(() => {});
      return { data: { ok: true }, noStore: true };
    },

    '/api/news': async (q) => {
      const topic = q.get('topic') ?? 'weather';
      if (!S.NEWS_TOPICS[topic]) throw new HttpError(400, 'unknown topic');
      return cache.get(`news_${topic}`, 1800, async () => S.parseRss(await cache.text(S.newsUrl(topic))));
    },

    '/api/alerts': async () => ({ data: await alerts.list() }),

    // «طقس الوطن» (p-weather.ps): detailed bulletin, daily reports and its weather stations.
    '/api/bulletin': async () => {
      const r = await cache.get('watan_bulletin', 1800, async () => W.parseBulletin(await cache.text(W.BULLETIN_URL)));
      // A day's bulletin goes away once that day is over, even from a cached copy.
      return { ...r, data: { ...r.data, days: W.currentDays(r.data.days, S.palestineDate()) }, cdnSeconds: 600 };
    },

    // «رسالة المتنبئ الجوي» from طقس الوطن: shown on the home page in place of our own line while it is today's.
    '/api/forecaster': async () => {
      const r = await cache.get('watan_forecaster', 600, async () => ({ text: W.parseForecaster(await cache.text(W.FORECASTER_URL)) }));
      const weekday = new Date(`${S.palestineDate()}T12:00:00Z`).getUTCDay();
      return { ...r, data: { text: r.data.text, fresh: !!r.data.text && W.forecasterFresh(r.data.text, weekday), source: W.FORECASTER_URL }, cdnSeconds: 300 };
    },

    // The reporters' approved rain totals, spell by spell and for the season (no names of people).
    '/api/rain-amounts': async () => {
      const r = await cache.get('rain_amounts', 900, async () => RA.parseRainSheet(await cache.text(RA.SHEET_CSV_URL), RA.placeIndex(await placesList())));
      return { ...r, cdnSeconds: 600 };
    },

    '/api/reports': async () => {
      const r = await cache.get('watan_reports', 3600, async () => W.parseReports(await cache.text(W.REPORTS_URL)));
      return { ...r, cdnSeconds: 1800 };
    },

    // Live satellite pictures (EUMETSAT): the newest picture's time, and each layer's address.
    '/api/satellite': async () => {
      const r = await cache.get('satellite_time', 300, async () => (await cache.text(SAT.CAPABILITIES_URL).then(SAT.parseLatestTime).catch(() => null)) ?? SAT.fallbackTime());
      return { ...r, data: SAT.satellite(r.data), cdnSeconds: 300 };
    },

    // Observed pictures for the map's moving layers: the rain radar, the clouds, the lightning.
    '/api/imagery': async (q) => {
      const layer = q.get('layer');
      if (!['rain', 'clouds', 'storms'].includes(layer)) throw new HttpError(400, 'unknown layer');
      if (layer === 'rain') {
        const r = await cache.get('ims_radar', 120, async () => IMG.parseRadar(await cache.json(IMG.IMS_LIST_URL)));
        return { ...r, data: IMG.imagery('rain', { radar: r.data }), cdnSeconds: 120 };
      }
      const r = await cache.get('satellite_layer_times', 300, async () => {
        const xml = await cache.text(SAT.CAPABILITIES_URL);
        return { clouds: SAT.parseLayerTime(xml, 'ir105_hrfi'), lightning: SAT.parseLayerTime(xml, 'li_afa') };
      }).catch(() => ({ data: { clouds: SAT.fallbackTime(), lightning: SAT.fallbackTime() }, fetchedAt: Date.now(), stale: true }));
      const at = r.data;
      return { ...r, data: IMG.imagery(layer, { cloudsAt: at.clouds ?? SAT.fallbackTime(), lightningAt: at.lightning ?? SAT.fallbackTime() }), cdnSeconds: 300 };
    },

    // Lightning strikes of the last hour (from the satellite's Lightning Imager), for the map's storms layer.
    '/api/lightning': async () => {
      const r = await cache.get('lightning', 300, async () => {
        const xml = await cache.text(SAT.CAPABILITIES_URL).catch(() => '');
        const latest = SAT.parseLayerTime(xml, 'li_afa') ?? SAT.fallbackTime();
        return LT.lightning(latest, async (u) => {
          const res = await fetch(u, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) return null;
          const body = Buffer.from(await res.arrayBuffer());
          return body.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? body : null;
        });
      });
      return { ...r, cdnSeconds: 300 };
    },

    // «خرائط الطقس»: IMS's forecast maps (hourly, and the 6-hourly rain of three models) and the analysed synoptic maps.
    '/api/weather-maps': async () => {
      const [fc, rain] = await Promise.all([
        cache.get('ims_forecast_maps', 1800, async () => WM.parseForecast(await cache.json(WM.FORECAST_URL))),
        cache.get('ims_rain_maps', 1800, async () => WM.parseRainForecast(await cache.json(WM.RAIN_FORECAST_URL))).catch(() => null),
      ]);
      // Hours already past drop out between refreshes.
      const now = Date.now() - 3600_000;
      const layers = fc.data.layers.map((l) => ({ ...l, frames: l.frames.filter((f) => Date.parse(f.time) >= now) })).filter((l) => l.frames.length);
      return {
        data: { source: 'IMS', forecast: { ...fc.data, layers }, rain: rain?.data ?? null, synoptic: WM.synoptic(), legends: WM.LEGENDS },
        fetchedAt: fc.fetchedAt, stale: fc.stale, cdnSeconds: 900,
      };
    },

    // The IMS stations' latest readings and the rain gauges' last day, for the observation maps.
    '/api/weather-obs': async () => {
      const [pos, rainPos] = await Promise.all([
        imsStations(),
        cache.get('ims_rain_stations', 86400, async () => cache.json(WM.RAIN_STATIONS_URL)).catch(() => null),
      ]);
      const [obs, rain] = await Promise.all([
        imsObservations(pos),
        rainPos ? cache.get('ims_rain', 3600, async () => WM.parseRain(await cache.json(WM.RAIN_URL), rainPos.data)).catch(() => null) : null,
      ]);
      // Our own stations' rain joins the rain maps, when their readings come within a few seconds.
      const ours = await Promise.race([
        ourStations().then((r) => WM.ourRain(r.data)).catch(() => []),
        new Promise((ok) => setTimeout(() => ok([]), 4000)),
      ]);
      return { data: { source: 'IMS', now: obs.data, rain: rain?.data ?? null, ours, legends: WM.LEGENDS }, fetchedAt: obs.fetchedAt, stale: obs.stale, cdnSeconds: 600 };
    },

    // One IMS map picture, passed through: only pictures under IMS's map folders.
    '/api/ims-map': async (q) => {
      const p = q.get('p');
      if (!WM.isPicture(p)) throw new HttpError(400, 'bad map');
      return { binary: await imsMap(p), type: 'image/png', cdnSeconds: p.includes('/marine/') ? 3600 : 86400 };
    },

    // One radar frame, passed through: a picture name from IMS's list, nothing else.
    '/api/radar-frame': async (q) => {
      const file = q.get('f');
      if (!IMG.isRadarFile(file)) throw new HttpError(400, 'bad frame');
      return { binary: await radarFrame(file), type: 'image/png', cdnSeconds: 86400 };
    },

    // Rain coming to a place within two hours, by the radar (only when the weather is unsettled),
    // with the nearest cities' arrival times and the rain's direction and speed.
    '/api/nowcast': async (q) => ({ ...(await nowcastAt(requirePlace(q))), cdnSeconds: 120 }),

    // The same for every listed city at once: read by the scheduled rain alerts.
    '/api/nowcast-areas': async () => ({ ...(await nowcastAreas()), cdnSeconds: 120 }),

    // Farm alerts (مزرعتي): what the setup offers, and one farm's next day and a half.
    // «جدول ECMWF» / «جدول GFS»: a model's table for a place, every six hours for a week.
    '/api/model-table': async (q) => modelTable(requirePlace(q), q.get('model') ?? 'ecmwf'),
    // The first name of the route, kept for the apps already installed.
    '/api/ecmwf-table': async (q) => modelTable(requirePlace(q), 'ecmwf'),

    '/api/farm-catalog': async () => ({ data: FARM.catalog(), cdnSeconds: 86400 }),

    '/api/farm': async (q) => {
      const topo = q.get('topo');
      if (!FARM.isTopo(topo)) throw new HttpError(400, 'unknown land type');
      const crops = FARM.parseCrops(q.get('crops'));
      if (!crops.length) throw new HttpError(400, 'no known crops');
      const name = String(q.get('name') ?? '').replace(/[<>]/g, '').slice(0, 40);
      return fieldReport(q, { name, topo, crops });
    },

    // «الزراعة»: watering and spraying at a place with no farm set up, worked out as for a farm on a slope.
    '/api/fieldwork': async (q) => {
      const r = await fieldReport(q, { name: '', topo: 'slope', crops: [{ crop: 'tomato', system: 'open_field' }] });
      return { ...r, data: { work: r.data.work, rain: r.data.rain } };
    },

    '/api/report': async (q) => {
      const id = Number(q.get('id'));
      if (!Number.isInteger(id) || id <= 0 || id > 1e7) throw new HttpError(400, 'bad report id');
      const r = await cache.get(`watan_report_${id}`, 86400, costly(async () => W.parseArticle(await cache.text(W.articleUrl(id)), id)));
      return { ...r, cdnSeconds: 3600 };
    },

    '/api/stations': async () => ({ ...(await ourStations()), cdnSeconds: 120 }),

    // Checkpoints and roads from public Telegram channels; posts arrive every few minutes.
    '/api/roads': async () => {
      const channels = R.roadChannels();
      const r = await cache.get('roads', 120, async () => {
        // Groups need Telegram's API (a logged-in account); channels also work from the web preview.
        const viaApi = telegramConfigured() ? await readChats(channels.map((c) => c.id)).catch((err) => ({ error: err.message })) : {};
        const sources = await Promise.all(channels.map(async (ch) => {
          const api = viaApi[ch.id];
          if (api?.posts?.length) return { ...ch, ok: true, posts: api.posts, error: null, via: 'api' };
          try {
            const first = R.parseTelegram(await cache.text(R.telegramUrl(ch.id)), ch.id);
            // One more page of older posts, so quiet hours still show the last news.
            const older = first.length ? R.parseTelegram(await cache.text(R.telegramUrl(ch.id, first[0].id)).catch(() => ''), ch.id) : [];
            const posts = [...older, ...first];
            // The page answered, so this is not an outage; with no posts it is a group (or the
            // preview is off) and needs the API — report the API's own error when it had one.
            return { ...ch, ok: posts.length > 0, answered: true, posts, error: posts.length ? null : (api?.error ?? viaApi.error ?? 'no public posts') };
          } catch (err) {
            return { ...ch, ok: false, posts: [], error: err.message };
          }
        }));
        // PalHub: ~200 checkpoints with a status per direction; the main source when it answers.
        // «نحن يطا»: Hebron's and Bethlehem's entrances; the newer report wins where both know a road.
        const [palhub, yatta] = await Promise.all([
          cache.text(PALHUB_URL).then(parsePalhub).catch((err) => ({ error: err.message })),
          cache.text(YT.YATTA_URL).then(YT.parseYatta).catch((err) => ({ error: err.message })),
        ]);
        // Only a network failure on every source is an outage (keeps the last good copy);
        // a page with no posts means the source needs another way in (e.g. a group).
        if (!palhub.checkpoints && !Array.isArray(yatta) && !sources.some((s) => s.ok || s.answered)) throw new Error('no road source reachable');
        const roads = R.buildRoads(sources.flatMap((s) => s.posts));
        const fromPosts = roads.checkpoints.map((c) => ({ ...c, city: roads.regions[c.region], into: c.status, out: c.status }));
        return {
          checkpoints: Array.isArray(yatta) ? YT.mergeYatta(palhub.checkpoints ?? fromPosts, yatta) : palhub.checkpoints ?? fromPosts,
          cities: palhub.cities ?? Object.values(roads.regions).map((name) => ({ name })),
          feed: roads.feed,
          sources: [
            { id: 'palhub', name: 'PalHub', ok: !!palhub.checkpoints, count: palhub.checkpoints?.length ?? 0, error: palhub.error ?? null },
            { id: 'yatta', name: 'نحن يطا', ok: Array.isArray(yatta), count: Array.isArray(yatta) ? yatta.length : 0, error: yatta.error ?? null },
            ...sources.map(({ posts, answered, ...s }) => ({ ...s, count: posts.length })),
          ],
        };
      });
      return { ...r, cdnSeconds: 60 };
    },

    // Villages, towns and cities from OpenStreetMap; changes rarely, so cache for a week.
    '/api/places': async () => {
      const r = await cache.get('places2', 7 * 86400, fetchPlaces);
      return { ...r, cdnSeconds: 86400 };
    },

    '/api/reverse': async (q) => {
      const p = requirePlace(q);
      const r = await cache.get(`reverse3_${p.id}`, 30 * 86400, async () => {
        // Our own list first: always there, and only Palestinian places in it.
        const places = await placesList().catch(() => null);
        const local = S.localPlace(places, p.lat, p.lon);
        // OpenStreetMap knows the villages' outlines, so near a border it can tell which side a
        // point is on: its answer is taken only when it is one of our places, close by.
        const osm = await Promise.race([
          costly(async () => S.parseReverse(await cache.json(S.reverseUrl(p.lat, p.lon)), p.lat, p.lon))(),
          new Promise((res) => setTimeout(res, 3500, null)),
        ]).catch(() => null);
        const osmOk = osm?.name && S.knownPlaceNear(places, osm.name, p.lat, p.lon, 4);
        const name = S.cleanName(osmOk ? osm.name : local?.name ?? null);
        const area = S.palestinianArea(p.lat, p.lon);
        return { name, area: area !== name ? area : null, source: osmOk ? 'osm' : local ? 'list' : null };
      });
      return { ...r, cdnSeconds: 86400 };
    },

    '/api/search': async (q) => {
      const term = (q.get('q') ?? '').trim();
      if (term.length < 2 || term.length > 60) throw new HttpError(400, 'query must be 2–60 characters');
      // From the map's own list, so every village the map shows can be found (and nothing else).
      const data = S.searchPlaces(await placesList(), term);
      return { data, fetchedAt: Date.now(), stale: false, cdnSeconds: 3600 };
    },
  };
}

async function serveStatic(res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath); } catch { throw new HttpError(400, 'bad request'); }
  if (rel.includes('\0')) throw new HttpError(400, 'bad request');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'forbidden');
  let target = file;
  let s = await stat(target).catch(() => null);
  // A clean URL for a standalone page: /welcome serves welcome.html.
  if (!s && !path.extname(rel)) {
    const page = await stat(`${file}.html`).catch(() => null);
    if (page?.isFile()) { target = `${file}.html`; s = page; }
  }
  // Unknown non-file paths fall back to the single-page app.
  if (!s?.isFile()) {
    if (path.extname(rel)) throw new HttpError(404, 'not found');
    target = path.join(PUBLIC, 'index.html');
  }
  const body = await readFile(target);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[path.extname(target)] ?? 'application/octet-stream',
    'Cache-Control': target.endsWith('.html') ? 'no-cache' : 'public, max-age=300',
  });
  res.end(body);
}

/**
 * The API's answers are public and read-only: the iPhone app (whose pages are not on this
 * site) may read them. No cookies or credentials are involved.
 */
const OPEN_TO_APPS = { 'Access-Control-Allow-Origin': '*' };

/** Longer CDN caching for slow-changing routes, when the deployment caches at all. */
const cdnHeader = (base, seconds) =>
  base === 'no-store' || !seconds ? base : `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 7}`;

/**
 * The request handler shared by the standalone server and the Vercel functions.
 * `apiCacheControl` lets a CDN cache API answers (Vercel); the standalone server
 * caches upstream data itself, so it defaults to no-store.
 */
export function createHandler({ cache, alerts, demo = false, apiCacheControl = 'no-store', rateLimit = new RateLimit(), budget = new Budget() }) {
  const routes = makeRoutes(cache, alerts, { demo, budget });
  return async (req, res) => {
    let pathname = '';
    const who = clientAddress(req);
    try {
      // A request line that is not a URL is the visitor's mistake, not a crash.
      let url;
      try { url = new URL(req.url, 'http://localhost'); } catch { throw new HttpError(400, 'bad request'); }
      if (String(req.url).length > 2000) throw new HttpError(414, 'address too long');
      // On Vercel every /api/<name> is rewritten to the one function as /api?__path=<name>.
      pathname = url.pathname;
      if (/^\/api(\/index(\.js)?)?$/.test(pathname) && url.searchParams.has('__path')) {
        pathname = `/api/${url.searchParams.get('__path')}`;
        url.searchParams.delete('__path');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
      const isApi = pathname === '/api' || pathname.startsWith('/api/');
      if (isApi && !rateLimit.allow(who)) throw new HttpError(429, 'too many requests');
      const route = routes[pathname];
      if (route) {
        const r = await route(url.searchParams);
        if (r.binary) {
          res.writeHead(200, { ...SECURITY_HEADERS, ...OPEN_TO_APPS, 'Content-Type': r.type, 'Content-Length': String(r.binary.length), 'Cache-Control': cdnHeader(apiCacheControl, r.cdnSeconds) });
          res.end(req.method === 'HEAD' ? undefined : r.binary);
          return;
        }
        res.writeHead(200, { ...SECURITY_HEADERS, ...OPEN_TO_APPS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': r.stale || r.noStore ? 'no-store' : cdnHeader(apiCacheControl, r.cdnSeconds) });
        res.end(JSON.stringify({ data: r.data, fetchedAt: r.fetchedAt ?? Date.now(), stale: !!r.stale }));
      } else if (pathname === '/api' || pathname.startsWith('/api/')) {
        throw new HttpError(404, 'not found');
      } else {
        await serveStatic(res, url.pathname);
      }
    } catch (e) {
      const status = e.status ?? 502;
      if (!e.status) console.warn(`[api] ${pathname}: ${e.message}`);
      const wait = status === 429 ? { 'Retry-After': String(e.message === 'too many requests' ? rateLimit.retryAfter(who) : 5) } : {};
      res.writeHead(status, { ...SECURITY_HEADERS, ...wait, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: e.status ? e.message : 'upstream unavailable' }));
    }
  };
}

export const createApp = (opts) => createServer(createHandler(opts));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const demo = process.env.DEMO === '1';
  // Demo data lives in its own folder so it never mixes with real cached data.
  const dir = demo ? path.join(DATA, 'demo') : DATA;
  const cache = new Cache(path.join(dir, 'cache'), demo ? demoFetch() : fetch);
  const alerts = new AlertStore(dir);
  await alerts.load();
  if (process.env.ALERTS !== 'off') startAlertJob(cache, alerts);
  createApp({ cache, alerts, demo }).listen(PORT, () =>
    console.log(`طقس الوطن: http://localhost:${PORT}${demo ? '  (وضع العرض: بيانات تجريبية)' : ''}`));
}

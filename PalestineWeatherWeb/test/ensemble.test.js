import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, mergeBlock, withModels, WAVE_MODELS, WEATHER_MODELS } from '../server/ensemble.js';
import { withImsRain } from '../server/bees.js';

test('several models become one forecast: the middle value each hour', () => {
  const h = mergeBlock({
    time: ['t0', 't1'],
    temperature_2m_best_match: [9, 9], temperature_2m_ecmwf_ifs025: [10, 12], temperature_2m_gfs_seamless: [14, null], temperature_2m_icon_seamless: [11, 13],
    weather_code_ecmwf_ifs025: [61, 0], weather_code_gfs_seamless: [61, 3], weather_code_icon_seamless: [3, 0],
    wind_direction_10m_ecmwf_ifs025: [350, 90], wind_direction_10m_gfs_seamless: [10, 90], wind_direction_10m_icon_seamless: [0, 90],
  }, WEATHER_MODELS);
  assert.deepEqual(h.temperature_2m, [11, 12]); // beside three models the fallback is not counted; beside two it is
  assert.deepEqual(h.weather_code, [61, 0]);
  assert.deepEqual(h.wind_direction_10m, [0, 90]);
});

test('the fallback fills what no model has (the sea temperature), and strings pass', () => {
  const o = merge({
    hourly: { time: ['t0'], wave_height_ecmwf_wam025: [0.4], wave_height_ewam: [null], wave_height_meteofrance_wave: [0.6], sea_surface_temperature_marine_best_match: [19.7], sea_surface_temperature_ecmwf_wam025: [null], wave_height_marine_best_match: [3] },
    daily: { time: ['d0'], sunrise_ecmwf_ifs025: ['2026-12-11T06:20'], sunrise_best_match: ['x'] },
  }, [...WAVE_MODELS, 'ecmwf_ifs025']);
  assert.deepEqual(o.hourly.wave_height, [0.6]); // two models only: Open-Meteo's own pick is the third voice
  assert.deepEqual(o.hourly.sea_surface_temperature, [19.7]);
  assert.deepEqual(o.daily.sunrise, ['2026-12-11T06:20']);
  assert.match(withModels('u?a=1', WAVE_MODELS, 'marine_best_match'), /&models=marine_best_match,ecmwf_wam025,/);
});

test("the beekeeper's days take the IMS models' rain where most of them see it", () => {
  const fc = { hours: [], days: [{ date: 'd1', code: 3, rain: 0 }, { date: 'd2', code: 3, rain: 0 }] };
  const out = withImsRain(fc, [{ date: 'd1', wet: 3, of: 4, mm: 6 }, { date: 'd2', wet: 1, of: 4, mm: 2 }]);
  assert.deepEqual(out.days, [{ date: 'd1', code: 63, rain: 6 }, { date: 'd2', code: 3, rain: 0 }]);
  assert.equal(withImsRain(fc, null), fc);
});

test('the fortnight\'s hours take the three models\' middle values', async () => {
  const { parseHourly, overlayHours } = await import('../server/ensemble.js');
  const m = parseHourly({ hourly: {
    time: ['2026-12-11T10:00', '2026-12-26T10:00'],
    temperature_2m_ecmwf_ifs025: [10, 5], temperature_2m_gfs_seamless: [12, 6], temperature_2m_icon_seamless: [20, 7],
    precipitation_ecmwf_ifs025: [0, 1], precipitation_gfs_seamless: [2, 1], precipitation_icon_seamless: [0, 1],
    weather_code_ecmwf_ifs025: [3, 61], weather_code_gfs_seamless: [61, 61], weather_code_icon_seamless: [3, 61],
  } });
  assert.deepEqual(m[0], { time: '2026-12-11T10:00', temp: 12, feels: null, humidity: null, precip: 0, code: 3, wind: null, windDir: null, visibility: null, pressure: null, uv: null });
  const hours = [
    { time: '2026-12-11T09:00', temp: 1, precipProb: 5 },
    { time: '2026-12-11T10:00', temp: 9, precipProb: 10, precip: 0.5, code: 61, isDay: true },
    { time: '2026-12-26T10:00', temp: 9, precipProb: 10 },
  ];
  const out = overlayHours(hours, m, '2026-12-11T10:15');
  assert.deepEqual(out[0], hours[0]); // already past
  assert.deepEqual(out[1], { time: '2026-12-11T10:00', temp: 12, precipProb: 10, precip: 0, code: 3, isDay: true });
  assert.deepEqual(out[2], hours[2]); // beyond the fortnight
});

test('an hour inside an IMS window most models see rain in gets at least 60%', async () => {
  const { blendHours } = await import('../server/ims-rain.js');
  const w = [{ start: '2026-12-14T06:00', end: '2026-12-14T12:00', wet: 2, of: 3 }, { start: '2026-12-14T12:00', end: '2026-12-14T18:00', wet: 1, of: 3 }];
  const out = blendHours([{ time: '2026-12-14T07:00', precipProb: 20 }, { time: '2026-12-14T13:00', precipProb: 50 }, { time: '2026-12-14T19:00', precipProb: 0 }], w);
  assert.deepEqual(out.map((h) => h.precipProb), [60, 50, 0]);
});

test('a rainy code with no rain in the middle answer becomes a cloudy one', async () => {
  const { parseHourly } = await import('../server/ensemble.js');
  const m = parseHourly({ hourly: { time: ['t'], precipitation_ecmwf_ifs025: [0], precipitation_gfs_seamless: [0.3], precipitation_icon_seamless: [0],
    weather_code_ecmwf_ifs025: [3], weather_code_gfs_seamless: [51], weather_code_icon_seamless: [51] } });
  assert.equal(m[0].code, 3);
});

test('now is read off the models\' hours either side; the days take their high, low, wind and UV', async () => {
  const { overlayCurrent, overlayDays, parseModels } = await import('../server/ensemble.js');
  const hours = [
    { time: '2026-12-11T19:00', temp: 8, feels: 6, humidity: 80, wind: 4, windDir: 340, code: 0 },
    { time: '2026-12-11T20:00', temp: 6, feels: 4, humidity: 90, wind: 8, windDir: 10, code: 3 },
  ];
  const now = overlayCurrent({ time: '2026-12-11T19:45', temp: 1, apparent: 1, humidity: 1, wind: 1, windDir: 1, code: 61, isDay: false }, hours);
  assert.deepEqual(now, { time: '2026-12-11T19:45', temp: 6.5, apparent: 4.5, humidity: 88, wind: 7, windDir: 10, code: 3, isDay: false });
  assert.deepEqual(overlayCurrent({ time: '2026-12-11T05:00', temp: 1 }, hours), { time: '2026-12-11T05:00', temp: 1 });
  const m = parseModels({ hourly: { time: ['t'], temperature_2m_ecmwf_ifs025: [1] }, daily: { time: ['d1'],
    temperature_2m_max_ecmwf_ifs025: [14], temperature_2m_max_gfs_seamless: [12], temperature_2m_max_icon_seamless: [13],
    temperature_2m_max_best_match: [30], uv_index_max_gfs_seamless: [4], uv_index_max_best_match: [3] } });
  assert.deepEqual(m.days, [{ date: 'd1', max: 13, min: null, windMax: null, uvMax: 3.5 }]);
  assert.deepEqual(overlayDays([{ date: 'd1', max: 20, min: 5, code: 61, precipSum: 4 }, { date: 'd2', max: 1 }], m.days),
    [{ date: 'd1', max: 13, min: 5, code: 61, precipSum: 4, uvMax: 3.5 }, { date: 'd2', max: 1 }]);
});

test('several places at once are each merged', () => {
  const o = merge([{ hourly: { time: ['t'], temperature_2m_ecmwf_ifs025: [1], temperature_2m_gfs_seamless: [2], temperature_2m_icon_seamless: [3] } },
    { daily: { time: ['d'], temperature_2m_max_ecmwf_ifs025: [5], temperature_2m_max_gfs_seamless: [7], temperature_2m_max_icon_seamless: [9] } }], WEATHER_MODELS);
  assert.deepEqual(o[0].hourly.temperature_2m, [2]);
  assert.deepEqual(o[1].daily.temperature_2m_max, [7]);
});

test('when Open-Meteo refuses the several-model request, the one-model answer stands', async () => {
  const { together } = await import('../server/ensemble.js');
  const seen = [];
  const json = async (u) => { seen.push(u); if (u.includes('&models=')) throw new Error('429'); return { hourly: { time: ['t'], temperature_2m: [5] } }; };
  const o = await together(json, 'https://x/forecast?a=1', WEATHER_MODELS);
  assert.deepEqual(o.hourly.temperature_2m, [5]);
  assert.equal(seen.length, 2);
  const ok = await together(async () => ({ hourly: { time: ['t'], temperature_2m_ecmwf_ifs025: [1], temperature_2m_gfs_seamless: [3], temperature_2m_icon_seamless: [2] } }), 'u', WEATHER_MODELS);
  assert.deepEqual(ok.hourly.temperature_2m, [2]);
});

test('cloud cover: the models averaged and smoothed over three hours, not the flipping middle', () => {
  const block = {
    time: ['2026-12-11T22:00', '2026-12-11T23:00', '2026-12-12T00:00', '2026-12-12T01:00', '2026-12-12T02:00'],
    cloud_cover_ecmwf_ifs025: [98, 97, 99, 99, 92],
    cloud_cover_gfs_seamless: [0, 100, 41, 100, 0],
    cloud_cover_icon_seamless: [0, 0, 0, 0, 0],
  };
  const c = mergeBlock(block, WEATHER_MODELS).cloud_cover;
  for (let i = 1; i < c.length; i++) assert.ok(Math.abs(c[i] - c[i - 1]) <= 15, `step ${c[i - 1]}→${c[i]}`);
  const daily = mergeBlock({ time: ['2026-12-11'], cloud_cover_mean_ecmwf_ifs025: [90], cloud_cover_mean_gfs_seamless: [0], cloud_cover_mean_icon_seamless: [30] }, WEATHER_MODELS);
  assert.equal(daily.cloud_cover_mean[0], 40);
});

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
  assert.deepEqual(h.temperature_2m, [11, 12.5]); // the fallback is not counted beside the models
  assert.deepEqual(h.weather_code, [61, 0]);
  assert.deepEqual(h.wind_direction_10m, [0, 90]);
});

test('the fallback fills what no model has (the sea temperature), and strings pass', () => {
  const o = merge({
    hourly: { time: ['t0'], wave_height_ecmwf_wam025: [0.4], wave_height_ewam: [null], wave_height_meteofrance_wave: [0.6], sea_surface_temperature_marine_best_match: [19.7], sea_surface_temperature_ecmwf_wam025: [null], wave_height_marine_best_match: [3] },
    daily: { time: ['d0'], sunrise_ecmwf_ifs025: ['2026-12-11T06:20'], sunrise_best_match: ['x'] },
  }, [...WAVE_MODELS, 'ecmwf_ifs025']);
  assert.deepEqual(o.hourly.wave_height, [0.5]);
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

test('the next three days of hours take the three models\' middle values', async () => {
  const { parseHourly, overlayHours } = await import('../server/ensemble.js');
  const m = parseHourly({ hourly: {
    time: ['2026-12-11T10:00', '2026-12-14T10:00'],
    temperature_2m_ecmwf_ifs025: [10, 5], temperature_2m_gfs_seamless: [12, 6], temperature_2m_icon_seamless: [20, 7],
    precipitation_ecmwf_ifs025: [0, 1], precipitation_gfs_seamless: [2, 1], precipitation_icon_seamless: [0, 1],
    weather_code_ecmwf_ifs025: [3, 61], weather_code_gfs_seamless: [61, 61], weather_code_icon_seamless: [3, 61],
  } });
  assert.deepEqual(m[0], { time: '2026-12-11T10:00', temp: 12, feels: null, humidity: null, precip: 0, code: 3, wind: null, visibility: null, pressure: null, uv: null });
  const hours = [
    { time: '2026-12-11T09:00', temp: 1, precipProb: 5 },
    { time: '2026-12-11T10:00', temp: 9, precipProb: 10, precip: 0.5, code: 61, isDay: true },
    { time: '2026-12-14T10:00', temp: 9, precipProb: 10 },
  ];
  const out = overlayHours(hours, m, '2026-12-11T10:15');
  assert.deepEqual(out[0], hours[0]); // already past
  assert.deepEqual(out[1], { time: '2026-12-11T10:00', temp: 12, precipProb: 10, precip: 0, code: 3, isDay: true });
  assert.deepEqual(out[2], hours[2]); // beyond three days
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

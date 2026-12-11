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

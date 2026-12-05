import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEcmwf, ecmwfUrl } from '../server/ecmwf.js';

test('ECMWF table: six-hourly rows, rain added up, heights in decametres', () => {
  const time = []; const H = { temperature_2m: [], temperature_850hPa: [], pressure_msl: [], relative_humidity_2m: [], relative_humidity_700hPa: [], precipitation: [], geopotential_height_500hPa: [], geopotential_height_1000hPa: [] };
  for (let i = 0; i < 30; i++) {
    time.push(new Date(Date.UTC(2026, 11, 5, 6 + i)).toISOString().slice(0, 16));
    H.temperature_2m.push(10 + i / 10); H.temperature_850hPa.push(4); H.pressure_msl.push(1017.4); H.relative_humidity_2m.push(90);
    H.relative_humidity_700hPa.push(70); H.precipitation.push(1); H.geopotential_height_500hPa.push(5615); H.geopotential_height_1000hPa.push(140);
  }
  const { rows } = parseEcmwf({ hourly: { time, ...H }, elevation: 570 }, Date.UTC(2026, 11, 5, 13));
  assert.deepEqual(rows.map((r) => r.time.slice(11, 13)), ['12', '18', '00', '06']);
  assert.equal(rows[0].total, 0); assert.equal(rows[0].rain, null);
  assert.equal(rows[1].total, 6); assert.equal(rows[1].rain, 6);
  assert.equal(rows[2].total, 12);
  assert.equal(rows[0].h500, 562); assert.equal(rows[0].thick, 548); assert.equal(rows[0].pressure, 1017);
  assert.match(ecmwfUrl(32.2234, 35.262), /latitude=32.2&longitude=35.3&models=ecmwf_ifs025/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as WM from '../server/ims-maps.js';

const pic = (f) => `/sites/default/files/ims_data/map_images/forecast/${f}`;

test('forecast maps: newest run, hours from now on, our own addresses', () => {
  const json = { data: { model_map: { 'icon-ec-all': {
    '2026-12-04 00:00:00': { il: { Fires: { TT: { 'Z-2': { '2026-12-04 10:00:00': pic('old.png') } } } } },
    '2026-12-04 12:00:00': { il: { Fires: { TT: { 'Z-2': {
      '2026-12-04 20:00:00': pic('a.png'), '2026-12-04 23:00:00': pic('c.png'), '2026-12-04 22:00:00': pic('b.png'), '2026-12-04 23:30:00': 'https://evil/x.png',
    } } } } },
  } } } };
  const r = WM.parseForecast(json, Date.parse('2026-12-04T22:10:00Z'));
  assert.equal(r.run, '2026-12-04T12:00:00.000Z');
  assert.deepEqual(r.layers.map((l) => l.id), ['temp']);
  assert.deepEqual(r.layers[0].frames.map((f) => f.time), ['2026-12-04T22:00:00.000Z', '2026-12-04T23:00:00.000Z']);
  assert.match(r.layers[0].frames[0].url, /^\/api\/ims-map\?p=%2Fsites%2F/);
});

test('only IMS map pictures pass through', () => {
  assert.ok(WM.isPicture('/sites/default/files/ims_data/map_images/marine/Surf.-map-(mariners).png'));
  assert.ok(!WM.isPicture('/sites/default/files/ims_data/map_images/../../x.png'));
  assert.ok(!WM.isPicture('/etc/passwd'));
  assert.ok(!WM.isPicture('https://ims.gov.il/sites/default/files/ims_data/map_images/forecast/a.png'));
});

test('rain gauges: tenths of a millimetre, gauges without a reading left out', () => {
  const r = WM.parseRain(
    { data: { season_start: '2026-08-01', rain_accumulated_map: { '2026-12-02': {}, '2026-12-03': { 1: { RA: '1160', RD: '168', RPP: '112' }, 2: { RA: '-1000', RD: '-1000', RPP: '-999' } } } } },
    { data: { 1: { sid: '1', lat: '32.1', lon: '35.2' }, 2: { sid: '2', lat: '32.2', lon: '35.3' } } },
  );
  assert.equal(r.date, '2026-12-03');
  assert.deepEqual(r.stations, [{ lat: 32.1, lon: 35.2, day: 16.8, season: 116, percent: 112 }]);
});

test('station readings: the newest well-filled slot', () => {
  const full = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), { TD: '12.34', RH: '80.6', WS: '10.4', R24: '5' }]));
  const r = WM.parseObservations({ data: { hourly_observations_map: { '2026-12-04 23:40:00': full, '2026-12-04 23:50:00': { 1: { TD: '9' } } } } },
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), [32, 35]])));
  assert.equal(r.stations.length, 10);
  assert.deepEqual(r.stations[0], { lat: 32, lon: 35, temp: 12.3, rh: 81, wind: 10, dir: null, gust: null, rain1h: null, rain24h: 5 });
});

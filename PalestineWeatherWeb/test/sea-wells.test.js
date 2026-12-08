import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSea, seaAdvice, stateOf, dirName, nearestSpot, next48 } from '../server/sea.js';
import { spellsAt, nextSpell, seasonStart, dailyRain } from '../server/wells.js';

function sea(wave, wind = () => 10) {
  const time = [], h = [], d = [], sst = [], ws = [], wd = [], g = [];
  for (let day = 8; day <= 11; day++) for (let hr = 0; hr < 24; hr++) {
    const t = `2026-12-${String(day).padStart(2, '0')}T${String(hr).padStart(2, '0')}:00`;
    time.push(t); h.push(wave(day, hr)); d.push(270); sst.push(21); ws.push(wind(day, hr)); wd.push(270); g.push(wind(day, hr) * 1.6);
  }
  return parseSea({ hourly: { time, wave_height: h, wave_direction: d, wave_period: h.map(() => 7), sea_surface_temperature: sst } },
    { hourly: { time, wind_speed_10m: ws, wind_direction_10m: wd, wind_gusts_10m: g }, daily: { time: ['2026-12-08'], sunrise: ['2026-12-08T06:21'], sunset: ['2026-12-08T16:37'] } });
}

test('sea: states, directions and the nearest beach', () => {
  assert.equal(stateOf(0.5), 'calm');
  assert.equal(stateOf(1.2), 'moderate');
  assert.equal(stateOf(2), 'rough');
  assert.equal(dirName(270), 'غربية');
  assert.equal(dirName(315), 'شمالية غربية');
  assert.equal(nearestSpot(31.5, 34.47).spot.id, 'gaza');
  assert.equal(nearestSpot(31.29, 34.25).spot.id, 'khanyunis');
});

test('sea: a rough day keeps boats and swimmers in, says when it calms and finds a calm morning', () => {
  const s = sea((day) => (day <= 9 ? 2 : 0.5), (day) => (day <= 9 ? 32 : 8));
  assert.equal(s.days[0].state, 'rough');
  assert.equal(s.days[0].sunrise, '06:21');
  const a = seaAdvice(s, '2026-12-08T07:30');
  assert.equal(a.now.state, 'rough');
  assert.equal(a.boats, 'no');
  assert.equal(a.swim, 'no');
  assert.equal(a.calms, '2026-12-10T00:00');
  assert.deepEqual([a.best.date, a.best.from, a.best.to], ['2026-12-10', '04:00', '12:00']);
  assert.equal(next48(s.hours, '2026-12-08T07:30').length, 16);
});

test('sea: a calm sea is fine for boats and swimming', () => {
  const a = seaAdvice(sea(() => 0.4, () => 8), '2026-12-08T05:10');
  assert.equal(a.boats, 'yes');
  assert.equal(a.swim, 'yes');
  assert.equal(a.calms, null);
  assert.equal(a.best.date, '2026-12-08');
});

const events = [
  { label: '4–5 ديسمبر', from: '2026-12-04', to: '2026-12-05', stations: [{ name: 'سلواد', mm: 45, lat: 31.98, lon: 35.26 }, { name: 'الخليل', mm: 30, lat: 31.53, lon: 35.1 }] },
  { label: '2–3 تشرين الثاني', from: '2026-11-02', to: '2026-11-03', stations: [{ name: 'الخليل', mm: 20, lat: 31.53, lon: 35.1 }] },
  { label: 'old', from: '2026-03-01', to: '2026-03-02', stations: [{ name: 'سلواد', mm: 9, lat: 31.98, lon: 35.26 }] },
];

test('wells: the nearest station within 12 km, else the model\'s days; only this season', () => {
  const days = dailyRain({ daily: { time: ['2026-11-02', '2026-11-03', '2026-12-09', '2026-12-10', '2026-12-11'], precipitation_sum: [3, 4.5, 6, 12, 0] } });
  assert.equal(seasonStart('2026-12-08'), '2026-09-01');
  assert.equal(seasonStart('2027-02-08'), '2026-09-01');
  const s = spellsAt(events, days, 31.97, 35.26, '2026-12-08');
  assert.equal(s.length, 2);
  assert.deepEqual([s[0].station, s[0].mm], ['سلواد', 45]);
  assert.deepEqual([s[1].station, s[1].mm], [null, 7.5]);
  const n = nextSpell(days, '2026-12-08', { icon: 20, cosmo: 35, ifs: null });
  assert.deepEqual([n.from, n.to, n.min, n.max], ['2026-12-09', '2026-12-10', 20, 35]);
  assert.equal(nextSpell(new Map(), '2026-12-08', {}), null);
});

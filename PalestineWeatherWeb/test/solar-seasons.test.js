import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSolar, bestHours, clearSky } from '../server/solar.js';
import { seasonsReport, seasonDates, winterOf, parseDaily, rainScale, winterOnly } from '../server/seasons.js';

// A clear December day at Jerusalem: sunshine on the panels shaped like the sun's height.
function solarDay(date, tilt = (h) => Math.max(0, Math.sin(((h - 6.5) / 10) * Math.PI)) * 700) {
  const time = [], gti = [], ghi = [], temp = [];
  for (let h = 0; h < 24; h++) {
    time.push(`${date}T${String(h).padStart(2, '0')}:00`);
    gti.push(Math.round(tilt(h - 0.5)));
    ghi.push(Math.round(tilt(h - 0.5) * 0.8));
    temp.push(12);
  }
  return { utc_offset_seconds: 7200, hourly: { time, global_tilted_irradiance: gti, shortwave_radiation: ghi, temperature_2m: temp }, daily: { time: [date], weather_code: [0], sunrise: [`${date}T06:27`], sunset: [`${date}T16:35`] } };
}

test('solar: hours are moved to their start, days add up to kWh per kW, best hours surround the peak', () => {
  const r = parseSolar([solarDay('2026-12-08')], 31.77, 35.21);
  assert.equal(r.hours[0].time, '2026-12-07T23:00');
  const day = r.days.find((d) => d.date === '2026-12-08');
  assert.ok(day.kwh > 3 && day.kwh < 5, `kwh ${day.kwh}`);
  assert.ok(day.clear > 50 && day.clear <= 100, `clear ${day.clear}`);
  assert.equal(day.code, 0);
  assert.match(day.best.from, /^(09|10):00$/);
  assert.match(day.best.to, /^1[45]:00$/);
});

test('solar: panels facing east and west get the average of both', () => {
  const east = solarDay('2026-12-08', (h) => (h < 12 && h > 6 ? 600 : 0));
  const west = solarDay('2026-12-08', (h) => (h >= 12 && h < 17 ? 600 : 0));
  const r = parseSolar([east, west], 31.77, 35.21);
  const at = (t) => r.hours.find((x) => x.time === `2026-12-08T${t}`).kw;
  assert.equal(at('09:00'), at('13:00'));
  assert.ok(at('09:00') > 0.2 && at('09:00') < 0.3);
});

test('solar: no sun means no best hours; the clear sky is zero at night', () => {
  assert.equal(bestHours([{ time: '2026-12-08T10:00', kw: 0 }]), null);
  assert.equal(clearSky(Date.parse('2026-12-08T22:00:00Z'), 31.77, 35.21), 0);
  assert.ok(clearSky(Date.parse('2026-12-08T09:40:00Z'), 31.77, 35.21) > 500);
});

test('seasons: dates follow the winter they belong to', () => {
  assert.equal(winterOf('2026-12-08'), 2027);
  assert.equal(winterOf('2027-01-10'), 2027);
  assert.deepEqual(seasonDates({ start: '12-22', end: '01-30' }, 2027), ['2026-12-22', '2027-01-30']);
  assert.deepEqual(seasonDates({ start: '02-01', end: '02-13' }, 2027), ['2027-02-01', '2027-02-13']);
});

// Thirty dry winters at 10 mm a day in the المربعانية, and this winter so far.
function climate(from, to, f) {
  const time = [], max = [], min = [], rain = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    const v = f(d);
    time.push(d); max.push(v.max); min.push(v.min); rain.push(v.rain);
  }
  return { daily: { time, temperature_2m_max: max, temperature_2m_min: min, precipitation_sum: rain } };
}
const marb = (d) => /-12-(2[2-9]|3[01])$|-01-/.test(d);

test('seasons: the normal, last winter, and the running season so far', () => {
  const normals = parseDaily(climate('1990-08-01', '2020-07-31', (d) => ({ max: 12, min: 4, rain: marb(d) ? 2 : 0 })));
  const recent = parseDaily(climate('2025-12-01', '2027-01-04', (d) => ({ max: 11, min: d === '2026-01-14' ? 1 : 5, rain: marb(d) ? 3 : 0 })));
  const r = seasonsReport({ normals, recent, today: '2027-01-05' });
  assert.equal(r.current, 'marbaniyeh');
  assert.equal(r.next, 'dhabeh');
  const m = r.seasons.find((s) => s.id === 'marbaniyeh');
  assert.deepEqual(m.normal, { max: 12, min: 4, rain: 80, wet: 40 });
  assert.equal(m.last.rain, 120);
  assert.deepEqual(m.last.coldest, { t: 1, date: '2026-01-14' });
  assert.equal(m.now.day, 15);
  assert.equal(m.now.rain, 42);
  assert.equal(m.now.normalSoFar, 28);
  assert.equal(r.seasons.find((s) => s.id === 'dhabeh').startsIn, 27);
});

test('seasons: before the winter the next season counts down', () => {
  const r = seasonsReport({ normals: new Map(), recent: new Map(), today: '2026-12-08' });
  assert.equal(r.current, null);
  assert.equal(r.next, 'marbaniyeh');
  assert.equal(r.seasons[0].startsIn, 14);
  assert.equal(r.seasons[0].length, 40);
});

test('seasons: ERA5 rain is scaled to the city\'s known yearly rain, and only winter is kept', () => {
  const a = climate('2000-01-01', '2000-12-30', (d) => ({ max: 20, min: 10, rain: d.endsWith('-01') ? 27.5 : 0 }));
  assert.equal(rainScale(a, 'jerusalem'), 1.67);
  assert.equal(rainScale(a, 'nowhere'), 1);
  const w = winterOnly(a);
  assert.ok(w.daily.time.every((t) => /-(12|01|02|03)-/.test(t)));
  assert.equal(parseDaily({ ...w, scale: 2 }).get('2000-01-01').rain, 55);
});

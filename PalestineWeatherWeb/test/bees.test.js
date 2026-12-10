import test from 'node:test';
import assert from 'node:assert/strict';
import { flight, flightDay, inspection, warnings, forage, beesReport, parseBees, dayWord } from '../server/bees.js';

const hoursOf = (date, f) => Array.from({ length: 24 }, (_, h) => ({ time: `${date}T${String(h).padStart(2, '0')}:00`, rain: 0, code: 1, wind: 8, gust: 15, ...f(h) }));

test('bees fly when it is warm, calm and dry', () => {
  assert.equal(flight({ temp: 18, rain: 0, code: 1, wind: 8, gust: 12 }), 'good');
  assert.equal(flight({ temp: 13, rain: 0, code: 3, wind: 8, gust: 12 }), 'some');
  assert.equal(flight({ temp: 11, rain: 0, code: 1, wind: 5, gust: 10 }), 'some');
  assert.equal(flight({ temp: 11, rain: 0, code: 3, wind: 5, gust: 10 }), 'none');
  assert.equal(flight({ temp: 20, rain: 1.2, code: 63, wind: 5, gust: 10 }), 'none');
  assert.equal(flight({ temp: 20, rain: 0, code: 1, wind: 35, gust: 50 }), 'none');
});

test("the day's flying span and the best time to open the hives", () => {
  const hs = [...hoursOf('2026-12-10', (h) => ({ temp: h >= 10 && h <= 14 ? 17 : 9 })), ...hoursOf('2026-12-11', (h) => ({ temp: h >= 10 && h <= 14 ? 19 : 10 }))];
  const f = flightDay(hs, '2026-12-10');
  assert.equal(f.from, '10:00');
  assert.equal(f.to, '15:00');
  const i = inspection(hs, '2026-12-10T08:00');
  assert.equal(i.date, '2026-12-10');
  assert.equal(i.from, '10:00');
  assert.equal(i.to, '15:00');
  assert.equal(i.status, 'ok');
  // Past noon of a cool day, the warmer tomorrow is the one.
  const late = inspection(hs, '2026-12-10T14:00');
  assert.equal(late.date, '2026-12-11');
  assert.equal(late.status, 'good');
  assert.equal(inspection(hoursOf('2026-12-10', () => ({ temp: 11 })), '2026-12-10T08:00'), null);
});

test('warnings: a cold night after warm days, heat, wind and a rainy spell', () => {
  const days = [
    { date: '2026-12-10', max: 18, min: 9, rain: 0, gust: 20 },
    { date: '2026-12-11', max: 12, min: 3, rain: 2, gust: 55 },
    { date: '2026-12-12', max: 11, min: 5, rain: 6, gust: 30 },
    { date: '2026-12-13', max: 12, min: 6, rain: 4, gust: 30 },
  ];
  const w = warnings(days, '2026-12-10');
  assert.deepEqual(w.map((x) => x.kind), ['cold', 'wind', 'rain']);
  assert.match(w[0].text, /ليلة غداً باردة \(3°\)/);
  assert.equal(dayWord('2026-12-12', '2026-12-10'), 'السبت');
});

test('what is in flower, and what comes next', () => {
  const dec = forage('2026-12-10');
  assert.deepEqual(dec.now.map((f) => f.name), ['الكينا', 'إكليل الجبل']);
  assert.equal(dec.next.name, 'الخردل البري والأقحوان');
  const apr = forage('2026-04-05');
  assert.equal(apr.now[0].name, 'الحمضيات');
  assert.ok(forage('2027-01-28').now.some((f) => f.name === 'اللوز' && f.stage === 'start'));
});

test('the report reads the forecast', () => {
  const time = [], t = [];
  for (let d = 10; d <= 17; d++) for (let h = 0; h < 24; h++) { time.push(`2026-12-${d}T${String(h).padStart(2, '0')}:00`); t.push(h >= 10 && h <= 14 ? 17 : 8); }
  const dates = Array.from({ length: 8 }, (_, i) => `2026-12-${10 + i}`);
  const o = {
    hourly: { time, temperature_2m: t, precipitation: t.map(() => 0), weather_code: t.map(() => 1), wind_speed_10m: t.map(() => 6), wind_gusts_10m: t.map(() => 12) },
    daily: { time: dates, weather_code: dates.map(() => 1), temperature_2m_max: dates.map(() => 17), temperature_2m_min: dates.map(() => 8), precipitation_sum: dates.map(() => 0), wind_gusts_10m_max: dates.map(() => 15) },
  };
  const r = beesReport(parseBees(o), '2026-12-10T09:00');
  assert.equal(r.today.headline, 'النحل يسرح اليوم من 10:00 إلى 15:00');
  assert.equal(r.week.length, 7);
  assert.equal(r.week[0].flight, 'good');
  assert.equal(r.tip.month, 'كانون الأول');
  assert.equal(r.inspect.date, '2026-12-10');
});

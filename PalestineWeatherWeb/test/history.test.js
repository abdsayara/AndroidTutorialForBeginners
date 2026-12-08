import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../server/history.js';

// A synthetic archive: every day 15°/8° and dry, with a few marked years on 8 December.
function archive(to = '2026-12-07') {
  const time = [], max = [], min = [], rain = [], code = [];
  for (let t = Date.parse('1950-01-01'); t <= Date.parse(to); t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    time.push(d); max.push(15); min.push(8); rain.push(d.slice(5, 7) === '11' ? 1 : 0); code.push(0);
  }
  const set = (d, k, v) => { const i = time.indexOf(d); ({ max, min, rain, code })[k][i] = v; };
  set('2010-12-08', 'max', 24);
  set('1983-12-08', 'min', 0);
  set('1991-12-08', 'rain', 68); set('1991-12-08', 'code', 65);
  set('2013-12-08', 'code', 73);
  set('2025-12-08', 'rain', 30); set('2025-12-08', 'code', 63);
  for (let y = 1950; y < 2026; y += 7) set(`${y}-12-08`, 'max', 9);
  return { daily: { time, temperature_2m_max: max, temperature_2m_min: min, precipitation_sum: rain, weather_code: code } };
}

test('history: compact keeps one value a day and round-trips through toMap', () => {
  const c = H.compact(archive('1950-01-10'));
  assert.equal(c.start, '1950-01-01');
  assert.equal(c.max.length, 10);
  const m = H.toMap([c], 2);
  assert.equal(m.get('1950-01-05').max, 15);
  assert.equal(H.archiveEnd('2026-12-08'), '2026-12-02');
});

test('history: normal, rank, records and the home line on a cold day', () => {
  const m = H.toMap([H.compact(archive())]);
  m.set('2026-12-08', { max: 11, min: 5, rain: 0, code: 3 });
  const r = H.historyReport(m, '2026-12-08');
  assert.deepEqual(r.normal, { max: 15, min: 8 });
  assert.equal(r.anomaly, -4);
  assert.equal(r.of, 76);
  assert.equal(r.firstYear, 1950);
  assert.equal(r.lastYear, 2025);
  assert.equal(r.rank.cold, 12); // the eleven 9° years are colder
  assert.deepEqual(r.records.warm, { year: 2010, value: 24 });
  assert.deepEqual(r.records.cold, { year: 1983, value: 0 });
  assert.deepEqual(r.records.wet, { year: 1991, value: 68 });
  assert.deepEqual(r.records.snow, { count: 1, last: 2013 });
  assert.equal(r.recent.length, 5);
  assert.equal(r.recent[0].year, 2025);
  assert.equal(r.recent[0].word, 'ماطر');
  assert.equal(r.chart.length, 30);
  assert.equal(r.notable.kind, 'cold');
  assert.equal(r.today.word, 'غائم');
});

test('history: a record-warm day and the season so far', () => {
  const m = H.toMap([H.compact(archive())]);
  m.set('2026-12-08', { max: 26, min: 12, rain: 0, code: 0 });
  const r = H.historyReport(m, '2026-12-08');
  assert.equal(r.notable.kind, 'record-warm');
  assert.equal(r.rank.warm, 1);
  // Every season has 30 mm by 8 December (November's daily 1 mm) plus that day's rain.
  assert.equal(r.season.from, '2026-09-01');
  assert.equal(r.season.total, 30);
  assert.equal(r.season.last, 60);
});

test('history: a quiet day has no home line; a year-ago downpour does', () => {
  const m = H.toMap([H.compact(archive())]);
  m.set('2026-12-07', { max: 15, min: 8, rain: 0, code: 0 });
  assert.equal(H.historyReport(m, '2026-12-07').notable, null);
  m.set('2026-12-08', { max: 15, min: 8, rain: 0, code: 0 });
  const r = H.historyReport(m, '2026-12-08');
  assert.equal(r.notable.kind, 'year-ago');
  assert.equal(r.notable.rain, 30);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityDay, activityLine } from '../public/activities.js';

const hours = (date, f) => Array.from({ length: 24 }, (_, h) => ({ time: `${date}T${String(h).padStart(2, '0')}:00`, temp: 20, precipProb: 0, precip: 0, code: 1, wind: 8, humidity: 50, isDay: h >= 6 && h < 17, ...f(h) }));

test('a dry mild day suits sport; rain in a period makes it unsuitable', () => {
  const fc = { hours: hours('2026-12-09', (h) => (h >= 14 && h < 17 ? { precipProb: 80, precip: 2, code: 63 } : {})) };
  const p = activityDay(fc, 'sport', '2026-12-09', null);
  assert.deepEqual(p.map((x) => x.level), [3, 3, 0, 3, 3]);
  assert.equal(p[2].why, 'أمطار');
});

test('the IMS windows alone can mark a period rainy', () => {
  const fc = { hours: hours('2026-12-09', () => ({})), imsWindows: [{ start: '2026-12-09T08:00', end: '2026-12-09T14:00', wet: 2, of: 3, mm: 1 }] };
  const p = activityDay(fc, 'laundry', '2026-12-09', null);
  assert.equal(p[0].level, 0);
  assert.equal(p[1].level, 0);
  assert.equal(p[2].level, 3);
});

test('a car wash looks two days ahead, and past periods are marked', () => {
  const fc = { hours: [...hours('2026-12-09', () => ({})), ...hours('2026-12-10', (h) => (h === 9 ? { precipProb: 70, precip: 1 } : {}))] };
  const p = activityDay(fc, 'car', '2026-12-09', '2026-12-09T15:20');
  assert.equal(p[0].past, true);
  assert.equal(p[3].level, 0);
  assert.match(activityLine(p), /^لا يُنصح/);
});

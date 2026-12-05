import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, GAP_MS } from '../scripts/rain-alerts.mjs';

const at = '2026-12-04T12:55:00.000Z';
const now = Date.parse(at) + 3 * 60_000;
const view = { at, areas: { hebron: { state: 'soon', minutes: 20, level: 1 }, gaza: { state: 'now', minutes: 0, level: 3 }, nablus: { state: 'none' }, jenin: { state: 'stable' } } };

test('areas with rain coming or falling get one alert each, to their own topic', () => {
  const { sends, state } = plan(view, {}, now);
  assert.deepEqual(sends.map((s) => s.topic).sort(), ['rain_gaza', 'rain_hebron']);
  const h = sends.find((s) => s.topic === 'rain_hebron');
  assert.equal(h.title, 'أمطار تقترب من الخليل');
  assert.equal(h.body, 'لا مطر الآن في منطقتك، وأمطار خفيفة تقترب خلال نحو 20 دقيقة');
  assert.deepEqual(h.data, { type: 'rain', id: 'radar_hebron_2026-12-04T12:55', level: 'info' });
  assert.equal(sends.find((s) => s.topic === 'rain_gaza').data.level, 'warn');
  assert.deepEqual(Object.keys(state).sort(), ['gaza', 'hebron']);
});

test('no second alert for an area within two hours, and again after', () => {
  assert.equal(plan(view, { hebron: now - GAP_MS + 60_000 }, now).sends.some((s) => s.topic === 'rain_hebron'), false);
  assert.equal(plan(view, { hebron: now - GAP_MS - 60_000 }, now).sends.some((s) => s.topic === 'rain_hebron'), true);
});

test('an old radar picture sends nothing; areas not alerted for a day are forgotten', () => {
  assert.equal(plan(view, {}, Date.parse(at) + 45 * 60_000).sends.length, 0);
  assert.deepEqual(plan({ at, areas: {} }, { haifa: now - 2 * 86400_000 }, now).state, {});
});

test('rain more than half an hour away waits; the direction rides along', () => {
  const far = { at, motion: { from: 'الغرب', speed: 30 }, areas: { hebron: { state: 'soon', minutes: 70, level: 1 }, gaza: { state: 'soon', minutes: 25, level: 2 } } };
  const { sends } = plan(far, {}, now);
  assert.deepEqual(sends.map((s) => s.topic), ['rain_gaza']);
  assert.equal(sends[0].body, 'لا مطر الآن في منطقتك، وأمطار متوسطة تقترب خلال نحو 25 دقيقة، قادمة من الغرب');
});

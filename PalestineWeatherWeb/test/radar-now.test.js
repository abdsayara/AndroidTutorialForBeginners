import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radarCorrect, radarCorrectNow } from '../server/radar-now.js';

const fc = () => ({
  current: { time: '2026-12-04T18:15', code: 61 },
  hours: [
    { time: '2026-12-04T18:00', code: 61, precip: 0.6, precipProb: 85 },
    { time: '2026-12-04T19:00', code: 61, precip: 0.6, precipProb: 85 },
  ],
  minutely: ['18:15', '18:30', '18:45', '19:00'].map((t) => ({ time: `2026-12-04T${t}`, precip: 0.3 })),
  rainOutlook: {
    total: 3, from: '2026-12-04T18:00', to: '2026-12-04T19:00', peak: '2026-12-04T18:00', amount: 1.2, confidence: 'medium',
    hours: [{ time: '2026-12-04T18:00', count: 2, precip: 0.6 }, { time: '2026-12-04T19:00', count: 2, precip: 0.6 }],
  },
});

test('no rain on the radar: the place is not raining now, whatever the models say', () => {
  const f = fc();
  const out = radarCorrect(f, { state: 'none' });
  assert.equal(out.current.code, 3);
  assert.deepEqual([out.hours[0].code, out.hours[0].precip, out.hours[0].precipProb], [3, 0, 30]);
  assert.equal(out.hours[1].code, 61); // the next hour stays with the forecast
  assert.ok(out.minutely.every((m) => m.precip === 0));
  assert.equal(out.rainOutlook.from, '2026-12-04T19:00');
  assert.equal(out.rainOutlook.amount, 0.6);
  assert.equal(f.current.code, 61); // the cached forecast is untouched
});

test('rain on its way: dry until it arrives', () => {
  const out = radarCorrect(fc(), { state: 'soon', minutes: 30 });
  assert.equal(out.current.code, 3);
  assert.equal(out.hours[0].precipProb, 85);
  assert.deepEqual(out.minutely.map((m) => m.precip), [0, 0, 0.3, 0.3]);
});

test('rain on the radar: raining now even when the models are dry', () => {
  const f = fc();
  f.current.code = 0; f.hours[0].code = 1; f.hours[0].precipProb = 10;
  const out = radarCorrect(f, { state: 'now', level: 2 });
  assert.equal(out.current.code, 63);
  assert.deepEqual([out.hours[0].code, out.hours[0].precipProb], [63, 90]);
});

test('no radar reading: the forecast stands', () => {
  const f = fc();
  assert.equal(radarCorrect(f, { state: 'off' }), f);
  assert.equal(radarCorrect(f, null), f);
});

test('the map cities follow the radar now', () => {
  const n = { temp: 12, code: 61, precipProb: 60 };
  assert.deepEqual(radarCorrectNow(n, { state: 'stable' }), { temp: 12, code: 3, precipProb: 30 });
  assert.deepEqual(radarCorrectNow(n, { state: 'soon', minutes: 40 }), { temp: 12, code: 3, precipProb: 60 });
  assert.deepEqual(radarCorrectNow({ ...n, code: 2, precipProb: 5 }, { state: 'now', level: 1 }), { temp: 12, code: 61, precipProb: 90 });
  assert.equal(radarCorrectNow(n, undefined), n);
});

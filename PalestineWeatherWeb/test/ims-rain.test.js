import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as IR from '../server/ims-rain.js';

test('picture colours read back as millimetres, lines and letters as nothing', () => {
  assert.equal(IR.pixelMm(255, 255, 255), 0);
  assert.equal(IR.pixelMm(2, 232, 230), 0.3);
  assert.equal(IR.pixelMm(3, 248, 2), 4);
  assert.equal(IR.pixelMm(250, 246, 2), 25);
  assert.equal(IR.pixelMm(Math.round(1 * 0.73), Math.round(198 * 0.73), 1), 7); // shaded
  assert.equal(IR.pixelMm(0, 0, 0), null);
});

test('each model keeps its latest run with pictures', () => {
  const pic = (m, t) => `/sites/default/files/ims_data/map_images/model_maps/${m}/modelMap_${m}_precPoster_il_${t}.png`;
  const json = { data: { model_map: {
    icon: {
      '2026-12-06 00:00:00': { il: { Surface: { precPoster: { 'Z-2': { '2026-12-06 06:00:00': pic('icon', 'a') } } } } },
      '2026-12-06 12:00:00': { il: { Surface: { precPoster: { 'Z-2': { '2026-12-06 18:00:00': pic('icon', 'b'), '2026-12-07 00:00:00': pic('icon', 'c') } } } } },
    },
    cosmo: { '2026-12-06 12:00:00': {} },
    ifs: { '2026-12-06 12:00:00': { il: { Surface: { precPoster: { 'Z-2': { '2026-12-06 18:00:00': 'https://evil/x.png' } } } } } },
  } } };
  const runs = IR.latestRuns(json);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].model, 'icon');
  assert.equal(runs[0].run, '2026-12-06T12:00:00.000Z');
  assert.deepEqual(runs[0].frames.map((f) => f.time), ['2026-12-06T18:00:00.000Z', '2026-12-07T00:00:00.000Z']);
});

// A grid of one cell's worth: every cell gets the same millimetres.
const [w, s, e, n, step] = IR.GRID;
const cells = (Math.round((e - w) / step) + 1) * (Math.round((n - s) / step) + 1);
const frame = (time, mm) => ({ time, mm: new Array(cells).fill(mm) });

test('a place\'s days add up their 6 hours on the Palestine date of their middle', () => {
  const g = { grid: IR.GRID, models: [
    { model: 'icon', frames: [frame('2026-12-08T00:00:00Z', 0.5), frame('2026-12-08T06:00:00Z', 2), frame('2026-12-08T12:00:00Z', 1)] },
    { model: 'ifs', frames: [frame('2026-12-08T06:00:00Z', 0.4)] },
  ] };
  const days = IR.daysAt(g, 31.53, 35.1);
  // 18–00 UTC of the 7th is the 7th in Palestine (its middle is 23:00 local).
  assert.deepEqual(days.map((d) => d.date), ['2026-12-07', '2026-12-08']);
  assert.deepEqual(days[1].models, { icon: 3, ifs: 0.4 });
  assert.equal(days[1].wet, 1);
  assert.equal(days[1].of, 2);
  assert.equal(IR.daysAt(g, 29.5, 35), null);
});

test('days most IMS models see rain on become rainy; dry ones are left alone', () => {
  const days = [
    { date: '2026-12-09', code: 3, precipProbMax: 10, precipSum: 0 },
    { date: '2026-12-10', code: 2, precipProbMax: 15, precipSum: 0.1 },
    { date: '2026-12-11', code: 61, precipProbMax: 70, precipSum: 4 },
    { date: '2026-12-12', code: 1, precipProbMax: 5, precipSum: 0 },
  ];
  const ims = [
    { date: '2026-12-09', models: {}, wet: 3, of: 3, mm: 6 },
    { date: '2026-12-10', models: {}, wet: 1, of: 3, mm: 0.5 },
    { date: '2026-12-11', models: {}, wet: 0, of: 3, mm: 0 },
  ];
  const [a, b, c, d] = IR.blendDays(days, ims);
  assert.equal(a.precipProbMax, 80);
  assert.equal(a.precipSum, 6);
  assert.equal(a.code, 63);
  assert.equal(b.precipProbMax, 40);
  assert.equal(b.code, 2);
  assert.equal(c.precipProbMax, 70);
  assert.equal(c.precipSum, 4);
  assert.deepEqual(d, days[3]);
});

test('rain totals: millimetres travel as half-millimetre steps', () => {
  assert.deepEqual(IR.decodeMm(IR.encodeMm([0, 0.5, 12.3, 40000])), [0, 0.5, 12.5, 32767.5]);
});

test('rain totals add the pictures to come by the period\'s end, or the whole run', () => {
  const cells = Math.round((IR.FINE_GRID[2] - IR.FINE_GRID[0]) / IR.FINE_GRID[4] + 1) * Math.round((IR.FINE_GRID[3] - IR.FINE_GRID[1]) / IR.FINE_GRID[4] + 1);
  const coarseCells = Math.round((IR.GRID[2] - IR.GRID[0]) / IR.GRID[4] + 1) * Math.round((IR.GRID[3] - IR.GRID[1]) / IR.GRID[4] + 1);
  const frame = (time, v) => ({ time, mm: new Array(coarseCells).fill(v), fine: IR.encodeMm(new Array(cells).fill(v)) });
  const g = { grid: IR.GRID, models: [{ model: 'icon', run: '2026-12-07T00:00:00.000Z', frames: [
    frame('2026-12-07T06:00:00.000Z', 100), frame('2026-12-07T12:00:00.000Z', 2), frame('2026-12-07T18:00:00.000Z', 3),
    frame('2026-12-08T12:00:00.000Z', 5), frame('2026-12-09T12:00:00.000Z', 7),
  ] }] };
  const now = Date.parse('2026-12-07T08:00:00.000Z');
  const at = (period) => IR.totalAt(IR.totals(g, period, now)[0], 31.78, 35.23);
  assert.equal(at('today'), 5); // 12:00 and 18:00 UTC are still the 7th in Palestine
  assert.equal(at('24'), 5);
  assert.equal(at('48'), 10);
  assert.equal(at('all'), 117); // the whole run, as model totals are drawn
  const t = IR.totals(g, 'all', now)[0];
  assert.equal(t.from, '2026-12-07T00:00:00.000Z');
  assert.equal(IR.decodeMm(t.fine)[0], 117);
  assert.equal(IR.totalAt(t, 29.5, 35), null);
});

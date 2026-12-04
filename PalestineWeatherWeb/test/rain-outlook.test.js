import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rainModelsUrl, parseRainModels, rainOutlook, RAIN_MODELS } from '../server/sources.js';

// 24 hours from 18:00, the forecast's own rain from fn(i).
const times = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 4, 18 + i)).toISOString().slice(0, 16));
const fc = (fn = () => 0) => ({ current: { time: '2026-12-04T18:15' }, hours: times.map((t, i) => ({ time: t, precip: fn(i) })) });
const models = (fns) => parseRainModels({ hourly: { time: times, ...Object.fromEntries(RAIN_MODELS.map(([id], k) => [`precipitation_${id}`, times.map((_, i) => fns[k]?.(i) ?? null)])) } });

test('the models are asked for the next day and a half in one request', () => {
  const u = rainModelsUrl(31.77, 35.21);
  assert.match(u, /models=ecmwf_ifs025,gfs_seamless,icon_seamless,meteofrance_seamless/);
  assert.match(u, /forecast_hours=36/);
});

test('three models see rain from midnight while the forecast stays dry: an early warning', () => {
  // Jerusalem on 4 December 2026: ECMWF and GFS from midnight, ARPEGE from 1, ICON and the forecast barely wet.
  const wet = (from, mm) => (i) => (i >= from && i < from + 8 ? mm : 0);
  const r = rainOutlook(fc((i) => (i === 10 ? 0.2 : 0)), models([wet(6, 0.5), wet(6, 0.8), (i) => (i === 8 ? 0.3 : 0), wet(7, 0.4)]));
  assert.equal(r.total, 5);
  assert.equal(r.agree, 3);
  assert.equal(r.from, '2026-12-05T00:00');
  assert.equal(r.to, '2026-12-05T01:00');
  assert.equal(r.confidence, 'medium');
  assert.equal(r.amountMin, 3.2);
  assert.equal(r.amountMax, 6.4);
  assert.equal(r.hours[6].count, 2);
  assert.equal(r.times.length, 24);
  assert.equal(r.models.find((m) => m.id === 'best_match').sees, false);
});

test('a dry day: nobody agrees, nothing to say', () => {
  const r = rainOutlook(fc(), models([() => 0, () => 0.1, () => 0, () => 0]));
  assert.equal(r.agree, 0);
  assert.equal(r.from, undefined);
});

test('a model with no numbers is left out; no models at all gives no outlook', () => {
  const r = rainOutlook(fc(() => 1), models([() => 1, null, null, null]));
  assert.equal(r.total, 2);
  assert.equal(r.confidence, 'high');
  assert.equal(rainOutlook(fc(), null), null);
});

import { outlookText, whenWords, summarize } from '../public/insights.js';

test('the outlook in words: early hours after an evening are "after midnight"', () => {
  assert.equal(whenWords('2026-12-05T00:00', '2026-12-04T18:15'), 'قرابة منتصف الليل');
  assert.equal(whenWords('2026-12-05T02:00', '2026-12-04T18:15'), 'بعد منتصف الليل');
  assert.equal(whenWords('2026-12-04T21:00', '2026-12-04T18:15'), 'الليلة');
  assert.equal(whenWords('2026-12-05T09:00', '2026-12-04T18:15'), 'غداً صباحاً');
  assert.equal(whenWords('2026-12-05T02:00', '2026-12-04T09:00'), 'غداً فجراً');
  const ol = { agree: 3, total: 5, from: '2026-12-05T00:00', to: '2026-12-05T01:00', amountMin: 3.2, amountMax: 6.4, confidence: 'medium' };
  const t = outlookText(ol, '2026-12-04T18:15');
  assert.equal(t.title, 'مطر محتمل قرابة منتصف الليل');
  assert.equal(t.detail, '3 من 5 نماذج تتوقع بدايته بين 12 ص و1 ص · نحو 3.2–6.4 ملم');
  assert.equal(outlookText({ ...ol, agree: 1 }, '2026-12-04T18:15'), null);
});

test("the summary takes the models' warning over a dry forecast", () => {
  const ol = { agree: 3, total: 5, from: '2026-12-05T00:00', to: '2026-12-05T01:00', amountMin: 3, amountMax: 6, confidence: 'medium' };
  const base = { current: { time: '2026-12-04T18:00' }, hours: [{ time: '2026-12-04T18:00', precip: 0, precipProb: 5 }], days: [] };
  assert.match(summarize({ ...base, rainOutlook: ol }), /^مطر محتمل قرابة منتصف الليل/);
  assert.match(summarize(base), /^لا أمطار متوقعة/);
});

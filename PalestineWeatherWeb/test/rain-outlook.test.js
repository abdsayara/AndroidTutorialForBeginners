import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rainModelsUrl, parseRainModels, rainOutlook, applyRainMajority, RAIN_MODELS } from '../server/sources.js';
import { outlookText, whenWords, summarize } from '../public/insights.js';

// 30 hours from 18:00, the forecast's own rain from fn(i).
const times = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 4, 18 + i)).toISOString().slice(0, 16));
const fc = (fn = () => 0) => ({
  current: { time: '2026-12-04T18:15' },
  hours: times.map((t, i) => ({ time: t, precip: fn(i), precipProb: 5, code: 0 })),
  days: [{ date: '2026-12-04', precipSum: 0, precipProbMax: 5, code: 0 }, { date: '2026-12-05', precipSum: 0, precipProbMax: 10, code: 2 }],
});
const models = (fns) => parseRainModels({ hourly: { time: times, ...Object.fromEntries(RAIN_MODELS.map((id, k) => [`precipitation_${id}`, times.map((_, i) => fns[k]?.(i) ?? null)])) } });
const wet = (from, n, mm) => (i) => (i >= from && i < from + n ? mm : 0);

test('the models are asked for the next day and a half in one request', () => {
  const u = rainModelsUrl(31.77, 35.21);
  assert.match(u, /models=ecmwf_ifs025,gfs_seamless&/);
  assert.match(u, /forecast_hours=36/);
});

test('two of three see rain from midnight while the forecast stays dry: those hours turn rainy', () => {
  // Jerusalem on 4 December 2026: ECMWF from midnight, GFS from 1, the forecast barely wet.
  const f = fc((i) => (i === 10 ? 0.2 : 0));
  const r = rainOutlook(f, models([wet(6, 8, 0.5), wet(7, 8, 0.8)]));
  assert.equal(r.total, 3);
  assert.equal(r.from, '2026-12-05T01:00');
  assert.equal(r.to, '2026-12-05T07:00');
  assert.equal(r.hours.length, 7);
  assert.equal(r.hours[0].precip, 0.5); // the middle of 0, 0.5 and 0.8
  assert.equal(r.confidence, 'medium');
  applyRainMajority(f, r);
  const h = f.hours.find((x) => x.time === '2026-12-05T01:00');
  assert.deepEqual([h.precip, h.precipProb, h.code], [0.5, 60, 61]);
  // Midnight: only ECMWF sees it, so it stays as it was.
  assert.deepEqual(f.hours.find((x) => x.time === '2026-12-05T00:00').precip, 0);
  assert.equal(f.days[1].precipProbMax, 85); // at 4 all three see it
  assert.equal(f.days[1].code, 61);
  assert.equal(f.days[0].precipProbMax, 5);
});

test('all three agree: a high chance, and the hour keeps a stronger code it already had', () => {
  const f = fc(wet(2, 6, 3));
  f.hours[3].code = 95;
  const r = rainOutlook(f, models([wet(2, 6, 2), wet(2, 6, 4)]));
  assert.equal(r.confidence, 'high');
  assert.equal(r.amount, 18);
  applyRainMajority(f, r);
  assert.deepEqual([f.hours[2].precip, f.hours[2].precipProb, f.hours[2].code], [3, 90, 65]);
  assert.equal(f.hours[3].code, 95);
});

test('only one model sees rain: nothing changes', () => {
  const f = fc();
  const r = rainOutlook(f, models([wet(4, 6, 3), () => 0]));
  assert.equal(r.from, undefined);
  applyRainMajority(f, r);
  assert.ok(f.hours.every((h) => h.precip === 0 && h.code === 0));
});

test('a model with no numbers is left out; no models at all gives no outlook', () => {
  const r = rainOutlook(fc(() => 1), models([() => 1, null]));
  assert.equal(r.total, 2);
  assert.equal(r.confidence, 'high');
  assert.equal(rainOutlook(fc(), null), null);
});

test('the outlook in words, with no model named', () => {
  assert.equal(whenWords('2026-12-05T00:00', '2026-12-04T18:15'), 'قرابة منتصف الليل');
  assert.equal(whenWords('2026-12-05T02:00', '2026-12-04T18:15'), 'بعد منتصف الليل');
  assert.equal(whenWords('2026-12-04T21:00', '2026-12-04T18:15'), 'الليلة');
  assert.equal(whenWords('2026-12-05T09:00', '2026-12-04T18:15'), 'غداً صباحاً');
  assert.equal(whenWords('2026-12-05T02:00', '2026-12-04T09:00'), 'غداً فجراً');
  const ol = { total: 3, from: '2026-12-04T23:00', to: '2026-12-05T04:00', peak: '2026-12-05T01:00', amount: 5, confidence: 'high' };
  const t = outlookText(ol, '2026-12-04T18:15');
  assert.equal(t.title, 'أمطار متوقعة الليلة');
  assert.equal(t.detail, 'تبدأ نحو 11 م، وتشتد نحو 1 ص، وتتوقف قرابة 5 ص · نحو 5 ملم');
  assert.equal(t.chance, 'احتمال عالٍ');
  assert.equal(outlookText({ ...ol, confidence: 'medium' }, '2026-12-04T18:15').chance, 'احتمال متوسط');
  assert.equal(outlookText({ ...ol, confidence: 'low' }, '2026-12-04T18:15').chance, 'احتمال ضعيف');
  assert.equal(outlookText({ ...ol, from: '2026-12-04T18:00' }, '2026-12-04T18:15').detail, 'مستمرة الآن، وتشتد نحو 1 ص، وتتوقف قرابة 5 ص · نحو 5 ملم');
  assert.equal(outlookText({ total: 3, hours: [] }, '2026-12-04T18:15'), null);
});

test('the summary follows the corrected hours', () => {
  const f = fc();
  applyRainMajority(f, rainOutlook(f, models([wet(6, 4, 1), wet(6, 4, 1)])));
  assert.match(summarize(f), /^أمطار متوقعة/);
  assert.match(summarize(fc()), /^لا أمطار متوقعة/);
});

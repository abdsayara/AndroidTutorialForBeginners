import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, plantTemp, parseCrops, parseFarmHours, catalog, hourLabel, farmUrl, nearbyRain } from '../server/farm.js';
import { CROP_CATALOG } from '../server/farm-data.js';

/** 36 hours from 14:00 today, the temperature from fn(hour of day). */
function hours(fn, extra = () => ({})) {
  const out = [];
  for (let i = 0; i < 40; i++) {
    const d = new Date(Date.UTC(2026, 11, 4, 14 + i));
    const t = d.toISOString().slice(0, 16);
    const h = d.getUTCHours();
    out.push({ time: t, temp: fn(h), rh: 70, cloud: 10, wind: 3, gust: 6, precip: 0, prob: 0, day: h >= 6 && h < 17, ...extra(h, i) });
  }
  return { now: '2026-12-04T14:00', elevation: 310, hours: out };
}
// A clear calm night: 14° by day, down to `low` at 5 a.m.
const night = (low) => (h) => (h >= 17 || h < 7 ? low + Math.abs(h < 7 ? h - 5 : h - 29) * 0.5 : 14);

const farm = { name: 'طوباس', topo: 'valley', crops: [
  { crop: 'cucumber', system: 'greenhouse' }, { crop: 'potato', system: 'open_field' }, { crop: 'olive', system: 'orchard' },
] };

test('the catalogue has every crop with steps for every farming system', () => {
  const c = catalog();
  assert.equal(c.crops.length, 37);
  assert.equal(c.topography.length, 4);
  for (const crop of CROP_CATALOG) for (const s of ['greenhouse', 'low_tunnel', 'open_field', 'orchard']) {
    assert.equal(crop.stepsBySystem[s].length, 3, `${crop.id} ${s}`);
  }
});

test('plants are colder than the air on a clear calm night in a valley, warmer in a greenhouse', () => {
  const h = { temp: 4, rh: 60, cloud: 0, wind: 2, gust: 4, day: false };
  assert.ok(plantTemp(h, 'valley', 'open_field') < 0);
  assert.ok(plantTemp(h, 'valley', 'greenhouse') > plantTemp(h, 'valley', 'open_field'));
  assert.ok(plantTemp(h, 'peak', 'open_field') > plantTemp(h, 'valley', 'open_field'));
  // Clouds and wind keep the ground warm; daytime has no loss to the sky.
  assert.ok(plantTemp({ ...h, cloud: 100, wind: 10 }, 'slope', 'open_field') > 2.5);
  assert.equal(plantTemp({ ...h, day: true }, 'slope', 'open_field'), 4);
});

test('a frosty night: an alert with its hours, the crops at risk with three steps, and a notification', () => {
  const r = assess(hours(night(3)), farm);
  assert.equal(r.status, 'alert');
  assert.equal(r.hazards[0].type, 'frost');
  assert.equal(r.hazards[0].title, 'صقيع الليلة على أرضك');
  assert.match(r.hazards[0].text, /من نحو .* حتى .*أدنى حرارة متوقعة عند النبات/);
  const by = Object.fromEntries(r.crops.map((c) => [c.crop, c]));
  assert.equal(by.cucumber.state, 'risk');
  assert.equal(by.cucumber.steps.length, 3);
  assert.equal(by.potato.state, 'risk');
  assert.notEqual(by.olive.state, 'risk'); // olives bear −2.5°
  assert.ok(r.curve.points.length >= 10);
  assert.equal(r.notify.key, 'farm_frost_2026-12-04');
  assert.match(r.notify.title, /صقيع الليلة على أرضك في طوباس/);
  assert.ok(!r.notify.body.startsWith('يرجى'));
  // Spraying and irrigation adjust to the frost.
  const work = Object.fromEntries(r.work.map((w) => [w.key, w]));
  assert.equal(work.water.status, 'caution');
  assert.equal(work.feed.status, 'caution');
});

test('a mild night: safe, no notification; a crop near its limit is watched', () => {
  const r = assess(hours(night(12)), farm);
  assert.equal(r.status, 'safe');
  assert.equal(r.notify, null);
  const close = assess(hours(night(8.5)), { ...farm, crops: [{ crop: 'cucumber', system: 'greenhouse' }] });
  const c = close.crops[0];
  assert.equal(c.state, 'watch', JSON.stringify(c));
  assert.match(c.note, /جهّز الأغطية/);
  assert.ok(close.curve);
});

test('strong gusts, heavy rain and heat are each found', () => {
  const windy = assess(hours(() => 15, () => ({ wind: 30, gust: 60 })), { ...farm, topo: 'peak' });
  assert.ok(windy.hazards.some((h) => h.type === 'wind'));
  assert.equal(windy.work.find((w) => w.key === 'spray').status, 'postpone');
  const wet = assess(hours(() => 12, (h, i) => ({ precip: i < 10 ? 4 : 0, cloud: 100 })), farm);
  assert.ok(wet.hazards.some((h) => h.type === 'rain'));
  assert.equal(wet.work.find((w) => w.key === 'water').status, 'postpone');
  const hot = assess(hours((h) => (h >= 10 && h <= 15 ? 38 : 26)), farm);
  assert.ok(hot.hazards.some((h) => h.type === 'heat'));
});

test('crops are read from the query, unknown and repeated ones dropped', () => {
  assert.deepEqual(parseCrops('cucumber.greenhouse,nope.open_field,cucumber.greenhouse,potato.space'), [{ crop: 'cucumber', system: 'greenhouse' }]);
  assert.deepEqual(parseCrops(''), []);
});

test('the forecast is read from now on, in local hours', () => {
  const o = { elevation: 300, current: { time: '2026-12-04T15:15' }, hourly: { time: ['2026-12-04T14:00', '2026-12-04T15:00', '2026-12-04T16:00'], temperature_2m: [10, 11, 12], is_day: [1, 1, 0] } };
  const f = parseFarmHours(o);
  assert.deepEqual(f.hours.map((h) => h.time), ['2026-12-04T15:00', '2026-12-04T16:00']);
  assert.equal(f.hours[1].day, false);
  assert.match(farmUrl(32, 35), /forecast_hours=48/);
});

test('hours read naturally in Arabic', () => {
  assert.equal(hourLabel('2026-12-04T02:00'), '2:00 فجراً');
  assert.equal(hourLabel('2026-12-04T06:00'), '6:00 صباحاً');
  assert.equal(hourLabel('2026-12-04T16:00'), '4:00 عصراً');
  assert.equal(hourLabel('2026-12-04T00:00'), '12:00 ليلاً');
});

test('a rainy low passing: no watering, spraying or feeding, even when little more rain is due', () => {
  const tomato = { name: 'خاراس', topo: 'slope', crops: [{ crop: 'tomato', system: 'low_tunnel' }] };
  // 9 mm fell yesterday and 1 mm/h is falling now, for three more hours.
  const fc = { ...hours(() => 12, (h, i) => ({ precip: i < 3 ? 1 : 0, prob: i < 6 ? 80 : 20, cloud: 100 })), rainPast24: 9, rainNow: 1 };
  const r = assess(fc, tomato);
  const st = (k) => r.work.find((w) => w.key === k).status;
  assert.equal(st('water'), 'postpone');
  assert.equal(st('feed'), 'postpone');
  assert.equal(st('spray'), 'postpone');
  const rain = r.hazards.find((h) => h.type === 'rain');
  assert.equal(rain.level, 'warn');
  assert.match(rain.title, /تمطر الآن/);
  assert.match(rain.text, /9 ملم/);
  assert.equal(r.rain.raining, true);
  // A rainy-weather note alone sends no notification.
  assert.equal(r.notify, null);

  // The stations' readings win over the model's.
  const obs = assess({ ...fc, rainPast24: 0 }, tomato, { rain24h: 12, rain1h: 1.5 });
  assert.equal(obs.rain.past24, 12);
  assert.equal(obs.rain.fromStations, true);
});

test('light rain only: water less, not none', () => {
  const r = assess({ ...hours(() => 14, (h, i) => ({ precip: i === 20 ? 2.5 : 0 })), rainPast24: 0 }, farm);
  assert.equal(r.work.find((w) => w.key === 'water').status, 'caution');
});

test('strong wind says when it starts, ends and peaks', () => {
  const r = assess(hours(() => 15, (h, i) => (i >= 6 && i <= 9 ? { wind: 30, gust: i === 8 ? 70 : 55 } : {})), farm);
  const w = r.hazards.find((h) => h.type === 'wind');
  assert.match(w.text, /^من اليوم 8:00 ليلاً حتى منتصف الليل، وأقوى الهبّات نحو \d+ كم\/س اليوم 10:00 ليلاً/);
  assert.equal(w.from, '2026-12-04T20:00');
  assert.equal(w.to, '2026-12-04T23:00');
});

test('the nearest fresh stations give the rain, old or lone readings do not', () => {
  const now = Date.parse('2026-12-04T22:30:00Z');
  const obs = { time: '2026-12-04T22:10:00.000Z', stations: [
    { lat: 31.62, lon: 35.05, rain24h: 6.6, rain1h: 1 }, { lat: 31.6, lon: 35.1, rain24h: 13.7, rain1h: 2.2 },
    { lat: 31.55, lon: 35.0, rain24h: 9, rain1h: 1.4 }, { lat: 32.8, lon: 35.0, rain24h: 40, rain1h: 5 },
  ] };
  assert.deepEqual(nearbyRain(obs, 31.61, 35.04, now), { rain24h: 9, rain1h: 1.4, stations: 3 });
  assert.equal(nearbyRain(obs, 31.61, 35.04, now + 5 * 3600_000), null);
  assert.equal(nearbyRain({ ...obs, stations: obs.stations.slice(3) }, 32.8, 35.0, now), null);
  assert.match(farmUrl(32, 35), /past_hours=168/);
});

test('a dry day after a rainy week: no watering, the soil is still wet', () => {
  const plot = { name: 'سلواد', topo: 'slope', crops: [{ crop: 'tomato', system: 'open_field' }] };
  const water = (fc) => assess(fc, plot).work.find((w) => w.key === 'water');
  const week = water({ ...hours(() => 14), rainPast24: 0, rainWeek: 14, rainWeekTotal: 22, soil: null });
  assert.equal(week.status, 'postpone');
  assert.match(week.headline, /22 ملم خلال الأسبوع الماضي/);
  assert.equal(water({ ...hours(() => 14), rainPast24: 0, rainWeek: 0, rainWeekTotal: 0, soil: 0.32 }).status, 'postpone');
  assert.equal(water({ ...hours(() => 14), rainPast24: 0, rainWeek: 6, rainWeekTotal: 9, soil: 0.2 }).status, 'caution');
  assert.equal(water({ ...hours(() => 14), rainPast24: 0, rainWeek: 0, rainWeekTotal: 0, soil: 0.15 }).status, 'optimal');
});

test('the week of rain before is read and weighed by its age', () => {
  const time = [], precipitation = [];
  for (let i = 0; i < 170; i++) { time.push(new Date(Date.UTC(2026, 11, 1, i)).toISOString().slice(0, 16)); precipitation.push(i < 24 ? 1 : 0); }
  const f = parseFarmHours({ current: { time: time[168] }, hourly: { time, precipitation, soil_moisture_9_to_27cm: time.map(() => 0.31) } });
  assert.equal(f.rainWeekTotal, 24);
  assert.ok(f.rainWeek < 24 && f.rainWeek > 5);
  assert.equal(f.soil, 0.31);
});

test("the reporters' total for the latest low counts, where the model has too little", () => {
  const plot = { name: '', topo: 'slope', crops: [{ crop: 'tomato', system: 'open_field' }] };
  const fc = { ...hours(() => 14), rainPast24: 6, rainWeek: 3, rainWeekTotal: 8, soil: 0.2 };
  const r = assess(fc, plot, null, { mm: 50, from: '2026-12-02', to: '2026-12-04', station: 'سلواد' });
  const water = r.work.find((w) => w.key === 'water');
  assert.equal(water.status, 'postpone');
  assert.match(water.headline, /50 ملم في المنخفض الأخير/);
  assert.equal(r.rain.spell.mm, 50);
  // A spell more than ten days old no longer counts.
  const old = assess({ ...fc, rainPast24: 0 }, plot, null, { mm: 50, from: '2026-11-20', to: '2026-11-22', station: 'سلواد' });
  assert.equal(old.rain.spell, null);
});

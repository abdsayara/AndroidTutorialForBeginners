import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../server/png.js';
import {
  rainLevel, toPixel, kmPerPixel, motion, rainAt, assess, parseUnsettled, isUnsettledHours, unsettledUrl, fading,
} from '../server/nowcast.js';
import { RADAR_BBOX } from '../server/imagery.js';
import { CITIES } from '../server/cities.js';

// ---------------------------------------------------------------- PNG

function chunk(kind, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  return Buffer.concat([len, Buffer.from(kind, 'latin1'), body, Buffer.alloc(4)]);
}

/** A palette PNG, like the radar's: rows of palette indexes, each row with its own filter. */
function palettePng(width, rows, palette, alphas, filters) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(rows.length, 4); ihdr[8] = 8; ihdr[9] = 3;
  const raw = Buffer.concat(rows.map((r, y) => {
    const f = filters[y] ?? 0;
    const out = Buffer.from([f, ...r]);
    if (f === 1) for (let x = r.length - 1; x >= 1; x--) out[x + 1] = (r[x] - r[x - 1]) & 255;
    if (f === 2 && y > 0) for (let x = 0; x < r.length; x++) out[x + 1] = (r[x] - rows[y - 1][x]) & 255;
    return out;
  }));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr),
    chunk('PLTE', Buffer.from(palette.flat())), chunk('tRNS', Buffer.from(alphas)),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('a palette PNG with transparency and row filters is read pixel for pixel', () => {
  const png = palettePng(3, [[0, 1, 2], [2, 1, 0]], [[0, 0, 0], [0, 180, 180], [0, 150, 60]], [0, 255, 255], [1, 2]);
  const { width, height, rgba } = decodePng(png);
  assert.equal(width, 3); assert.equal(height, 2);
  assert.deepEqual([...rgba.subarray(0, 12)], [0, 0, 0, 0, 0, 180, 180, 255, 0, 150, 60, 255]);
  assert.deepEqual([...rgba.subarray(12, 16)], [0, 150, 60, 255]);
});

test('a file that is not a PNG is refused', () => {
  assert.throws(() => decodePng(Buffer.from('not a picture at all')));
});

// ---------------------------------------------------------------- colours and places

test('radar colours as rain: transparent none, cyan light, green moderate, yellow and red heavy', () => {
  assert.equal(rainLevel(0, 180, 180, 0), 0);
  assert.equal(rainLevel(0, 181, 183, 255), 1);
  assert.equal(rainLevel(30, 60, 220, 255), 1);
  assert.equal(rainLevel(0, 151, 55, 255), 2);
  assert.equal(rainLevel(240, 230, 0, 255), 3);
  assert.equal(rainLevel(230, 20, 10, 255), 3);
  assert.equal(rainLevel(120, 120, 120, 255), 0);
});

test('the radar picture corners are its box corners, and cities fall inside it', () => {
  const [w, s, e, n] = RADAR_BBOX;
  const nw = toPixel(n, w, 940, 940);
  const se = toPixel(s, e, 940, 940);
  assert.ok(Math.abs(nw.x) < 1e-6 && Math.abs(nw.y) < 1e-6);
  assert.ok(Math.abs(se.x - 940) < 1e-6 && Math.abs(se.y - 940) < 1e-6);
  for (const c of CITIES) {
    const p = toPixel(c.lat, c.lon, 940, 940);
    assert.ok(p.x > 0 && p.x < 940 && p.y > 0 && p.y < 940, c.id);
  }
  assert.ok(kmPerPixel(940) > 0.5 && kmPerPixel(940) < 0.7);
});

// ---------------------------------------------------------------- synthetic pictures

const SIZE = 300;
/** A blank picture with a square of rain (level) centred at (cx, cy), half-size r pixels. */
function frame(cx, cy, r = 20, level = 2) {
  const map = new Uint8Array(SIZE * SIZE);
  for (let y = Math.max(0, cy - r); y < Math.min(SIZE, cy + r); y++)
    for (let x = Math.max(0, cx - r); x < Math.min(SIZE, cx + r); x++) map[y * SIZE + x] = level;
  return { width: SIZE, height: SIZE, map };
}

test('the movement of a rain area between two pictures is found', () => {
  const m = motion(frame(100, 150, 30), frame(130, 144, 30));
  assert.deepEqual(m, { dx: 30, dy: -6 });
});

test('too little rain gives no movement', () => {
  assert.equal(motion(frame(100, 100, 3), frame(110, 100, 3)), null);
});

// A place whose pixel on a SIZE picture of the real box is known.
const place = { id: 'x', lat: 0, lon: 0 };
function at(x, y) {
  // Inverse of toPixel for a SIZE x SIZE picture.
  const [w, s, e, n] = RADAR_BBOX;
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const my = merc(n) - (y / SIZE) * (merc(n) - merc(s));
  return { ...place, lon: w + (x / SIZE) * (e - w), lat: (Math.atan(Math.exp(my)) - Math.PI / 4) * (360 / Math.PI) };
}

test('rain over a place is "now", with its level', () => {
  const p = at(150, 150);
  assert.deepEqual(rainAt(frame(150, 150, 20, 3), p.lat, p.lon, null), { state: 'now', minutes: 0, level: 3 });
});

test('rain moving towards a place is "soon", with the minutes it takes', () => {
  const p = at(150, 150);
  // 40 px west of the place, moving 2 px a minute east: about 15-20 minutes away.
  const r = rainAt(frame(105, 150, 10), p.lat, p.lon, { vx: 2, vy: 0 });
  assert.equal(r.state, 'soon');
  assert.ok(r.minutes >= 10 && r.minutes <= 20, String(r.minutes));
});

test('rain moving away from a place is nothing', () => {
  const p = at(150, 150);
  assert.deepEqual(rainAt(frame(105, 150, 10), p.lat, p.lon, { vx: -2, vy: 0 }), { state: 'none' });
});

const MIN = 60_000;
const T = Date.parse('2026-12-04T12:55:00Z');

test('rain approaching over half an hour is reported for the place', () => {
  const p = at(150, 150);
  const frames = [
    { time: T - 30 * MIN, frame: frame(60, 150, 15) },
    { time: T - 10 * MIN, frame: frame(100, 150, 15) },
    { time: T, frame: frame(120, 150, 15) },
  ];
  const r = assess(frames, [p], T + MIN);
  assert.equal(r.at, '2026-12-04T12:55:00.000Z');
  assert.equal(r.results.x.state, 'soon');
});

test('an echo that appears in one picture only raises nothing', () => {
  const p = at(150, 150);
  const blank = { width: SIZE, height: SIZE, map: new Uint8Array(SIZE * SIZE) };
  const frames = [
    { time: T - 30 * MIN, frame: blank },
    { time: T - 10 * MIN, frame: blank },
    { time: T, frame: frame(150, 150, 15) },
  ];
  assert.equal(assess(frames, [p], T + MIN).results.x.state, 'none');
});

test('an old picture (radar off or late) says "off"', () => {
  const p = at(150, 150);
  const r = assess([{ time: T, frame: frame(150, 150) }], [p], T + 60 * MIN);
  assert.deepEqual(r, { at: null, results: { x: { state: 'off' } } });
  assert.equal(assess([], [p]).results.x.state, 'off');
});

// ---------------------------------------------------------------- unsettled weather

test('settled hours read as settled; a chance of rain, rain or showers as unsettled', () => {
  assert.equal(isUnsettledHours([{ precipProb: 5, precip: 0, code: 1 }]), false);
  assert.equal(isUnsettledHours([{ precipProb: 25, precip: 0, code: 3 }]), true);
  assert.equal(isUnsettledHours([{ precipProb: 0, precip: 0.3, code: 3 }]), true);
  assert.equal(isUnsettledHours([{ precipProb: 0, precip: 0, code: 95 }]), true);
});

test('one forecast request covers every city, and each city gets its own answer', () => {
  assert.equal(unsettledUrl().split('latitude=')[1].split('&')[0].split(',').length, CITIES.length);
  const dry = { hourly: { time: ['a', 'b'], precipitation_probability: [0, 5], precipitation: [0, 0], weather_code: [0, 1] } };
  const wet = { hourly: { time: ['a', 'b'], precipitation_probability: [10, 60], precipitation: [0, 1], weather_code: [3, 61] } };
  const two = CITIES.slice(0, 2);
  assert.deepEqual(parseUnsettled([dry, wet], two), { [two[0].id]: false, [two[1].id]: true });
  // Several models: one wet model is enough.
  assert.match(unsettledUrl(), /models=best_match,ecmwf_ifs025,gfs_seamless/);
  const mixed = { hourly: { time: ['a'], precipitation_probability_best_match: [0], precipitation_best_match: [0], weather_code_best_match: [1],
    precipitation_ecmwf_ifs025: [1.2], weather_code_ecmwf_ifs025: [61], precipitation_probability_ecmwf_ifs025: [null] } };
  const calm = { hourly: { time: ['a'], precipitation_best_match: [0], precipitation_ecmwf_ifs025: [0], weather_code_ecmwf_ifs025: [2] } };
  assert.deepEqual(parseUnsettled([mixed, calm], two), { [two[0].id]: true, [two[1].id]: false });
});

// ---------------------------------------------------------------- the API

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Cache } from '../server/cache.js';
import { makeRoutes } from '../server/index.js';

async function routesWith(fetchImpl) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pw-nc-'));
  const routes = makeRoutes(new Cache(dir, fetchImpl), { list: async () => [] });
  return { routes, done: () => rm(dir, { recursive: true, force: true }) };
}
const hoursOf = (prob) => ({ hourly: { time: ['a'], precipitation_probability: [prob], precipitation: [0], weather_code: [1] } });

test('on a settled day the radar is not read at all', async () => {
  const asked = [];
  const { routes, done } = await routesWith(async (url) => {
    asked.push(new URL(url).host);
    return new Response(JSON.stringify(CITIES.map(() => hoursOf(0))), { headers: { 'Content-Type': 'application/json' } });
  });
  try {
    const one = await routes['/api/nowcast'](new URLSearchParams('lat=31.53&lon=35.1'));
    assert.equal(one.data.state, 'stable');
    const all = await routes['/api/nowcast-areas'](new URLSearchParams());
    assert.ok(Object.values(all.data.areas).every((a) => a.state === 'stable'));
    assert.deepEqual([...new Set(asked)], ['api.open-meteo.com']);
  } finally { await done(); }
});

test('on an unsettled day with the radar out of reach, the answer is "off", not an error', async () => {
  const { routes, done } = await routesWith(async (url) => (new URL(url).host === 'api.open-meteo.com'
    ? new Response(JSON.stringify(CITIES.map(() => hoursOf(70))), { headers: { 'Content-Type': 'application/json' } })
    : new Response('down', { status: 503 })));
  try {
    const one = await routes['/api/nowcast'](new URLSearchParams('lat=31.53&lon=35.1'));
    assert.equal(one.data.state, 'off');
  } finally { await done(); }
});

// ---------------------------------------------------------------- two hours ahead

import { movement, LEAD_MINUTES } from '../server/nowcast.js';
import { rainWatchText, localClock } from '../public/insights.js';

test('rain an hour and more away is seen, with the time it arrives', () => {
  assert.equal(LEAD_MINUTES, 120);
  const p = at(250, 150);
  // 120 px west, moving 1.5 px a minute east: about 75 minutes away.
  const r = rainAt(frame(130, 150, 10), p.lat, p.lon, { vx: 1.5, vy: 0 });
  assert.equal(r.state, 'soon');
  assert.ok(r.minutes >= 65 && r.minutes <= 80, String(r.minutes));
  const frames = [
    { time: T - 30 * MIN, frame: frame(85, 150, 20) },
    { time: T - 10 * MIN, frame: frame(115, 150, 20) },
    { time: T, frame: frame(130, 150, 20) },
  ];
  const v = assess(frames, [p], T + MIN);
  assert.equal(v.results.x.state, 'soon');
  assert.equal(v.results.x.eta, new Date(T + v.results.x.minutes * MIN).toISOString());
  assert.equal(v.motion.from, 'الغرب');
  assert.ok(v.motion.speed > 0);
});

test('the rain’s direction and speed in words', () => {
  assert.equal(movement({ vx: 1, vy: 0 }, 0.6).from, 'الغرب');          // moving east
  assert.equal(movement({ vx: 0, vy: 1 }, 0.6).from, 'الشمال');         // moving south
  assert.equal(movement({ vx: 1, vy: -1 }, 0.6).from, 'الجنوب الغربي'); // moving north-east
  assert.equal(movement({ vx: 1, vy: 0 }, 0.6).speed, 36);
});

test('arrival in words: minutes when close, a clock time past the half hour', () => {
  const pic = '2026-12-04T17:00:00.000Z'; // 7:00 p.m. in Palestine
  const now = Date.parse(pic) + 2 * MIN;
  assert.equal(localClock('2026-12-04T17:40:00.000Z'), '7:40 م');
  assert.equal(rainWatchText({ state: 'soon', minutes: 20, level: 2, at: pic }, now), 'لا مطر الآن في منطقتك، وأمطار متوسطة تقترب خلال نحو 20 دقيقة');
  assert.equal(rainWatchText({ state: 'soon', minutes: 70, level: 1, at: pic, eta: '2026-12-04T18:10:00.000Z' }, now),
    'لا مطر الآن في منطقتك، وأمطار خفيفة تقترب خلال نحو ساعة و10 دقائق (نحو 8:10 م)');
  assert.equal(rainWatchText({ state: 'soon', minutes: 90, level: 1, at: pic, eta: '2026-12-04T18:30:00.000Z' }, now),
    'لا مطر الآن في منطقتك، وأمطار خفيفة تقترب خلال نحو ساعة ونصف (نحو 8:30 م)');
});

test('at the tail of a rainy spell, light rain that flickers on the radar is still «now», with the next rain on its way', () => {
  const p = at(150, 150);
  const km = kmPerPixel(SIZE);
  const merge = (...fs) => ({ width: SIZE, height: SIZE, map: fs.reduce((m, f) => m.map((v, i) => Math.max(v, f.map[i])), new Uint8Array(SIZE * SIZE)) });
  // The spell passed over the place ten minutes ago; a shower is left about 7 km away; the next band further west.
  const left = frame(150 + Math.round(7.5 / km), 150, 1, 1);
  // Everything moves east 1 px a minute.
  const band = (x) => frame(x, 150, 20, 1);
  const frames = [
    { time: T - 30 * MIN, frame: merge(frame(130, 150, 8, 1), band(40)) },
    { time: T - 10 * MIN, frame: merge(frame(150, 150, 8, 1), band(60)) },
    { time: T, frame: merge(left, band(70)) },
  ];
  const r = assess(frames, [p], T + MIN).results.x;
  assert.equal(r.state, 'now');
  assert.equal(r.tail, true);
  assert.ok(r.next && r.next.minutes > 0 && r.next.eta, JSON.stringify(r));
  // With nothing left around it, the spell is over.
  const over = assess([frames[0], frames[1], { time: T, frame: band(90) }], [p], T + MIN).results.x;
  assert.notEqual(over.state, 'now');
});

test('rain falling now says when it clears and when the next band comes', () => {
  const p = at(150, 150);
  // Rain over the place up to 6 px west of it, a gap, then more from 30 px west, all moving 1 px a minute east.
  const m = new Uint8Array(SIZE * SIZE);
  for (let y = 130; y <= 170; y++) for (let x = 80; x <= 160; x++) if (x >= 144 || x <= 115) m[y * SIZE + x] = 1;
  const r = rainAt({ width: SIZE, height: SIZE, map: m }, p.lat, p.lon, { vx: 1, vy: 0 });
  assert.equal(r.state, 'now');
  assert.ok(r.clears > 0 && r.clears <= 15, JSON.stringify(r));
  assert.ok(r.next && r.next.minutes > r.clears, JSON.stringify(r));
});

test('rain on its way to a place it rained on a little earlier is a break between showers', () => {
  const p = at(150, 150);
  const merge = (...fs) => ({ width: SIZE, height: SIZE, map: fs.reduce((m, f) => m.map((v, i) => Math.max(v, f.map[i])), new Uint8Array(SIZE * SIZE)) });
  // A shower over the place half an hour ago, gone since; a band moving east 1 px a minute towards it.
  const band = (x) => frame(x, 150, 20, 1);
  const frames = [
    { time: T - 30 * MIN, frame: merge(frame(150, 150, 4, 1), band(60)) },
    { time: T - 10 * MIN, frame: band(80) },
    { time: T, frame: band(90) },
  ];
  const r = assess(frames, [p], T + MIN).results.x;
  assert.equal(r.state, 'soon', JSON.stringify(r));
  assert.equal(r.lull, true);
  // Without the earlier shower it is plain rain on its way.
  assert.equal(assess([{ ...frames[0], frame: band(60) }, frames[1], frames[2]], [p], T + MIN).results.x.lull, undefined);
});

// ---------------------------------------------------------------- rain dying out on its way

/** A picture of square rain cells ({x, y, r, keep, level}) where only `keep` of the pixels are wet. */
function cells(list) {
  const map = new Uint8Array(SIZE * SIZE);
  for (const { x: cx, y: cy = 150, r = 15, keep = 1, level = 2, until = SIZE } of list) {
    for (let y = Math.max(0, cy - r); y < Math.min(SIZE, cy + r); y++)
      for (let x = Math.max(0, Math.round(cx - r)); x < Math.min(until, SIZE, cx + r); x++)
        if (((x * 3 + y * 7) % 10) < keep * 10) map[y * SIZE + x] = level;
  }
  return { width: SIZE, height: SIZE, map };
}
const V = { vx: 1.5, vy: 0 };
const tl = (mins, list) => ({ time: T + mins * MIN, frame: cells(list) });

test('steady rain on its way stays «soon» with no doubt about it', () => {
  const p = at(150, 150);
  const frames = [-60, -30, -10, 0].map((m) => tl(m, [{ x: 105 + 1.5 * m }]));
  assert.deepEqual(fading(frames, p, V, { state: 'soon', minutes: 30, level: 2 }), { state: 'soon', minutes: 30, level: 2 });
});

test('rain that has been shrinking on its way is said with a weak chance', () => {
  const p = at(150, 150);
  const keep = { '-60': 1, '-30': 0.8, '-10': 0.6, 0: 0.5 };
  const frames = [-60, -30, -10, 0].map((m) => tl(m, [{ x: 105 + 1.5 * m, keep: keep[m] }]));
  const r = fading(frames, p, V, { state: 'soon', minutes: 30, level: 2 });
  assert.equal(r.state, 'soon');
  assert.equal(r.weak, true);
});

test('rain that keeps vanishing before it reaches a place: weak alone, not coming once it also shrinks', () => {
  const p = at(150, 150);
  const mins = [-120, -105, -90, -75, -60, -45, -30, -20, -15, -10, -5, 0];
  // Cells 45 px apart drifting east, every one dying out at x = 125, before the place at 150; the
  // one 30 minutes away now (k = 0) keeps its size, or has been shrinking over the last half hour.
  const band = (m, keepNow) => [-1, 0, 1, 2, 3, 4, 5].map((k) => ({
    x: 105 + 1.5 * m - 45 * k, until: 125, keep: k === 0 && m >= -30 ? (m === 0 ? keepNow : (1 + keepNow) / 2) : 1,
  }));
  const steady = mins.map((m) => tl(m, band(m, 0.9)));
  const r1 = fading(steady, p, V, { state: 'soon', minutes: 30, level: 2 });
  assert.equal(r1.state, 'soon');
  assert.equal(r1.weak, true);
  const shrinking = mins.map((m) => tl(m, band(m, 0.4)));
  assert.deepEqual(fading(shrinking, p, V, { state: 'soon', minutes: 30, level: 2 }), { state: 'none', faded: true });
});

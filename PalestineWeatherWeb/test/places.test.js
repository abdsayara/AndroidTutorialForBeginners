import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { governorateAt } from '../server/cities.js';
import { localPlace, knownPlaceNear, cleanName, palestinianArea } from '../server/sources.js';

const P = JSON.parse(readFileSync(new URL('../server/data/places.json', import.meta.url), 'utf8'));
const places = P.data ?? P;
const at = (name) => {
  const p = places.find((x) => x[0] === name);
  assert.ok(p, `${name} is in the list`);
  return [p[1], p[2]];
};

// Places on the edges of their governorates, where the old guess by nearest city went wrong.
const GOVERNORATE = {
  'خاراس': 'الخليل', 'بيت أمر': 'الخليل', 'سعير': 'الخليل', 'نوبا': 'الخليل',
  'صور باهر': 'القدس', 'بيت صفافا': 'القدس', 'جبل المكبر': 'القدس', 'سلوان': 'القدس', 'العيزرية': 'القدس',
  'ابو ديس': 'القدس', 'قلنديا': 'القدس', 'بيت حنينا': 'القدس', 'شعفاط': 'القدس', 'بدو': 'القدس', 'بيت إكسا': 'القدس',
  'بيت جالا': 'بيت لحم', 'الولجة': 'بيت لحم', 'العبيدية': 'بيت لحم', 'بيت ساحور': 'بيت لحم', 'نحالين': 'بيت لحم',
  'بيت فجار': 'بيت لحم', 'حوسان': 'بيت لحم', 'بير زيت': 'رام الله', 'ترمسعيا': 'رام الله', 'بيت لقيا': 'رام الله',
  'عقربا': 'نابلس', 'الزاوية': 'سلفيت', 'عزون': 'قلقيلية', 'يعبد': 'جنين', 'العوجا': 'أريحا',
  'بيت حانون': 'شمال غزة', 'دير البلح': 'دير البلح', 'بني سهيلا': 'خان يونس',
};

test('a place is put in its real governorate, Jerusalem\'s edges included', () => {
  for (const [name, gov] of Object.entries(GOVERNORATE)) assert.equal(governorateAt(...at(name)), gov, name);
  assert.equal(palestinianArea(31.735, 35.236), 'القدس');
  // Inside the 1948 line there is no Palestinian governorate: the nearest city is the area.
  assert.equal(governorateAt(32.794, 34.99), null);
  assert.equal(palestinianArea(32.794, 34.99), 'حيفا');
});

test('the place at a point comes from our own list, the nearest one', () => {
  for (const name of ['خاراس', 'صور باهر', 'بيت جالا', 'شعفاط', 'بيت أمر', 'ترمسعيا']) {
    const [lat, lon] = at(name);
    // A few hundred metres off the village centre is still the village.
    assert.equal(localPlace(places, lat + 0.002, lon - 0.002)?.name, name, name);
  }
  // Out in empty land there is no place to name.
  assert.equal(localPlace(places, 30.2, 35.0), null);
});

test('an outside name is taken only when it is one of our places nearby', () => {
  const [lat, lon] = at('خاراس');
  assert.ok(knownPlaceNear(places, 'خاراس', lat, lon));
  assert.ok(!knownPlaceNear(places, 'حارة اليهود', 31.776, 35.232));
  assert.ok(!knownPlaceNear(places, 'خاراس', 31.9, 35.2));
  assert.equal(cleanName('شعفاط‎ '), 'شعفاط');
  assert.equal(cleanName('‏'), null);
});

test('a forecast shared by the points around is brought to the exact point\'s height', async () => {
  const { atElevation } = await import('../server/sources.js');
  const { atHeight } = await import('../server/farm.js');
  const fc = { elevation: 441, current: { temp: 12, apparent: 10 }, hours: [{ temp: 12 }], days: [{ max: 15, min: 8 }], yesterday: { max: 14, min: 7 } };
  // بيت عور الفوقا is at 595 m, not the 441 m of the point a kilometre off: about 1° colder.
  const r = atElevation(fc, 595);
  assert.equal(r.elevation, 595);
  assert.equal(r.current.temp, 11);
  assert.equal(r.days[0].min, 7);
  assert.equal(r.yesterday.max, 13);
  // A few metres changes only the height shown; no height leaves the forecast as it is.
  assert.equal(atElevation(fc, 450).current.temp, 12);
  assert.equal(atElevation(fc, 450).elevation, 450);
  assert.equal(atElevation(fc, null), fc);
  assert.equal(atHeight({ elevation: 441, hours: [{ temp: 2 }, { temp: null }] }, 595).hours[0].temp, 1);
});

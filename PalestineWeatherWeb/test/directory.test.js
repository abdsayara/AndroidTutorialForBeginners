import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../server/directory.js';

test('opening hours: a week from the OpenStreetMap text', () => {
  const w = D.parseHours('Sa-Th 08:00-01:00; Fr 09:00-01:00');
  assert.deepEqual(w[6], [[480, 1500]]); // Saturday, past midnight
  assert.deepEqual(w[5], [[540, 1500]]); // Friday
  assert.equal(D.openAt(w, { day: 0, min: 30 }), true); // Sunday 00:30: still Saturday's evening
  assert.equal(D.openAt(w, { day: 0, min: 120 }), false); // 2 am
  assert.equal(D.openAt(w, { day: 3, min: 600 }), true);
  assert.equal(D.parseHours('by appointment'), null);
  assert.equal(D.openAt(null, { day: 1, min: 1 }), null);
  assert.deepEqual(D.parseHours('24/7')[2], [[0, 1440]]);
  assert.deepEqual(D.parseHours('Mo-Fr 08:00-12:00,13:00-17:00; Sa off')[6], []);
});

test('opening hours: the week as rows, Saturday first', () => {
  const rows = D.hoursRows(D.parseHours('Sa-Th 10:00-23:00; Fr 13:00-23:00'));
  assert.deepEqual(rows.map((r) => [r.days, r.text]), [['السبت – الخميس', '10 ص – 11 م'], ['الجمعة', '1 م – 11 م']]);
});

test('search: words in any form of the letters, category, city, nearest first', () => {
  const places = D.prepare([
    { id: 1, name: 'مطعم الأرجيلة', category: 'food', kind: 'restaurant', city: 'ramallah', lat: 31.90, lon: 35.20, phones: ['022'] },
    { id: 2, name: 'صيدلية الشفاء', category: 'pharmacy', kind: 'pharmacy', city: 'nablus', lat: 32.22, lon: 35.25, phones: [] },
    { id: 3, name: 'مقهى رُكب', category: 'food', kind: 'cafe', city: 'ramallah', lat: 31.91, lon: 35.21, phones: [], opening_hours: '24/7' },
  ]);
  assert.deepEqual(D.search(places, { q: 'الارجيله' }).items.map((x) => x.id), [1]);
  assert.deepEqual(D.search(places, { q: 'ركب' }).items.map((x) => x.id), [3]);
  assert.deepEqual(D.search(places, { q: 'مقهى' }).items.map((x) => x.id), [3]); // by its kind
  assert.equal(D.search(places, { cat: 'food', city: 'ramallah' }).total, 2);
  assert.deepEqual(D.search(places, { lat: 32.2, lon: 35.25 }).items.map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(D.search(places, { open: true }, { day: 1, min: 600 }).items.map((x) => x.id), [3]);
});

test('details: only web links, the Arabic address, the sources', () => {
  const [p] = D.prepare([{ id: 9, name: 'x', category: 'food', kind: 'cafe', address: "Main St.;شارع الإرسال", website: 'javascript:alert(1)', facebook: 'facebook.com/x', sources: [{ src: 'osm', ref: 'node/5' }] }]);
  const d = D.details(p);
  assert.equal(d.website, null);
  assert.equal(d.facebook, 'https://facebook.com/x');
  assert.equal(d.address, 'شارع الإرسال');
  assert.equal(d.sources[0].url, 'https://www.openstreetmap.org/node/5');
});

test('the copy shipped with the site is there and has no duplicates of id', async () => {
  const rows = await D.readSnapshot();
  assert.ok(rows.length > 4000);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as RA from '../server/rain-amounts.js';

// The sheet's columns as the team keeps them (names of people are made up).
const HEAD = 'تاريخ الإدخال,الحالة الجوية,اسم المراسل,اسم المحطة,المحافظة,نوع القراءة,الكمية (ملم),حالة الاعتماد,بداية الفترة,نهاية الفترة,ملاحظات,فحص التكرار';
const row = (spell, who, station, gov, mm, status, from, to, note = '') =>
  `12/5/2026 10:00:00,${spell},${who},${station},${gov},المجموع النهائي,${mm},${status},${from},${to},${note},`;
const CSV = [
  HEAD,
  row('RAIN-2026-11-29', 'مراسل أ', 'الخضر', 'بيت لحم', 65, 'معتمد', '2026-11-29', '2026-11-30'),
  row('RAIN-2026-12-04', 'مراسل ب', 'رافات', 'القدس', 61, 'معتمد', '2026-12-04', '2026-12-05', '"ملاحظة داخلية، فيها فاصلة"'),
  row('RAIN-2026-12-04', 'مراسل ج', 'بيت عوا', 'الخليل', 59, 'معتمد', '2026-12-04', '2026-12-05'),
  row('RAIN-2026-12-04', 'مراسل د', 'يطا', 'الخليل', 90, 'مرفوض', '2026-12-04', '2026-12-05'),
  row('RAIN-2026-12-04', 'مراسل ه', 'دورا', 'الخليل', 40, 'بانتظار المراجعة', '2026-12-04', '2026-12-05'),
  row('RAIN-2026-12-04', 'مراسل و', 'واد فوكين', 'بيت لحم', 30, 'معتمد', '2026-12-04', '2026-12-05'),
  row('RAIN-2026-11-29', 'مراسل ز', 'واد فوكين', 'بيت لحم', 20.5, 'معتمد', '2026-11-29', '2026-11-30'),
  row('RAIN-2026-11-29', 'مراسل ز', 'واد فوكين', 'بيت لحم', 21.5, 'معتمد', '2026-11-29', '2026-11-30'),
].join('\r\n');
const PLACES = [['الخضر', 31.69, 35.17, 't'], ['رافات', 31.87, 35.19, 'v'], ['بيت عوا', 31.51, 34.95, 't'], ['وادي فوكين', 31.71, 35.1, 'v']];

test('only approved readings, newest spell first, biggest first', () => {
  const d = RA.parseRainSheet(CSV, RA.placeIndex(PLACES));
  assert.deepEqual(d.events.map((e) => e.label), ['4–5 ديسمبر', '29–30 نوفمبر']);
  assert.deepEqual(d.events[0].stations.map((s) => [s.name, s.mm]), [['رافات', 61], ['بيت عوا', 59], ['واد فوكين', 30]]);
});

test('no names of people and no notes leave the server', () => {
  const json = JSON.stringify(RA.parseRainSheet(CSV, RA.placeIndex(PLACES)));
  assert.ok(!json.includes('مراسل'));
  assert.ok(!json.includes('ملاحظة'));
});

test('a station sent twice for one spell counts once (the later reading)', () => {
  const d = RA.parseRainSheet(CSV, RA.placeIndex(PLACES));
  assert.equal(d.events[1].stations.find((s) => s.name === 'واد فوكين').mm, 21.5);
});

test('the season adds the spells and says in how many a station sent', () => {
  const d = RA.parseRainSheet(CSV, RA.placeIndex(PLACES));
  const wf = d.season.find((s) => s.name === 'واد فوكين');
  assert.deepEqual([wf.mm, wf.n], [51.5, 2]);
  assert.equal(d.season[0].name, 'الخضر');
});

test('stations are placed through the places list, with the reporters\' spellings', () => {
  const d = RA.parseRainSheet(CSV, RA.placeIndex(PLACES));
  const wf = d.events[0].stations.find((s) => s.name === 'واد فوكين');
  assert.deepEqual([wf.lat, wf.lon], [31.71, 35.1]);
});

test('spell labels across a month', () => {
  assert.equal(RA.spellLabel('2026-11-30', '2026-12-01'), '30 نوفمبر – 1 ديسمبر');
  assert.equal(RA.spellLabel('2026-12-04', '2026-12-04'), '4 ديسمبر');
});

test('a sheet without the needed columns is refused', () => {
  assert.throws(() => RA.parseRainSheet('a,b,c\n1,2,3'));
});

test('a village that shares its name is placed in its own governorate', () => {
  const at = RA.placeIndex([['الرامة', 32.93, 35.37, 't'], ['الرامة', 32.33, 35.2, 'v']]);
  assert.deepEqual(at('الرامة', 'جنين'), [32.33, 35.2]);
});

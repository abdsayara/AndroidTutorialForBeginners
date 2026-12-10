import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { xlsxRows, parseBulletin, latestShekel, goldPrices, parseGold, FUEL, pmaTtl } from '../server/markets.js';

test("the Monetary Authority's bulletin is read from its Excel file", () => {
  const rows = xlsxRows(readFileSync(new URL('./fixtures-pma.xlsx', import.meta.url)));
  assert.deepEqual(rows[0], ['التاريخ', 'العملة', 'الشراء', 'البيع', 'الوسطي']);
  const s = latestShekel(parseBulletin(rows));
  assert.equal(s.date, '2026-12-03');
  assert.deepEqual(s.USD, { buy: 3.275, sell: 3.2784, mid: 3.2767 });
  // The dinar through the dollar: the dealer buys at the dearer dinar.
  assert.deepEqual(s.JOD, { buy: 4.6127, sell: 4.6305, mid: 4.6216 });
});

test('the latest day and the one before it', () => {
  const day = (u, j) => ({ 'USD/ILS': { buy: u, sell: u, mid: u }, 'USD/JOD': { buy: j, sell: j, mid: j } });
  const s = latestShekel({ '2026-12-02': day(3.25, 0.709), '2026-12-03': day(3.28, 0.709), '2026-12-04': { 'EUR/USD': { mid: 1.08 } } });
  assert.equal(s.date, '2026-12-03');
  assert.equal(s.previous.date, '2026-12-02');
  assert.equal(latestShekel({}), null);
});

test('a gram of gold by karat in shekels and dinars', () => {
  const g = goldPrices(3787, { USD: { mid: 3.2767 }, JOD: { mid: 4.6216 } });
  assert.deepEqual(g.karats.map((k) => k.karat), [24, 21, 18]);
  assert.deepEqual(g.karats[1], { karat: 21, ils: 349.1, jod: 75.5 });
  assert.equal(parseGold({ price: 3782.9 }), 3782.9);
  assert.equal(parseGold({ spot_usd_oz: 3773.9 }), 3773.9);
  assert.equal(parseGold({ error: true }), null);
});

test("the month's fuel prices are complete", () => {
  assert.match(FUEL.month, /^\d{4}-\d{2}$/);
  assert.ok(FUEL.items.every((i) => i.price > 0 && i.name && i.unit));
});

test('the bulletin is read hourly on weekday mornings, every three hours otherwise', () => {
  // Palestine is UTC+2 in December.
  assert.equal(pmaTtl(new Date('2026-12-10T06:00:00Z')), 3600); // Thursday 8:00
  assert.equal(pmaTtl(new Date('2026-12-10T11:59:00Z')), 3600); // Thursday 13:59
  assert.equal(pmaTtl(new Date('2026-12-10T12:00:00Z')), 3 * 3600); // Thursday 14:00
  assert.equal(pmaTtl(new Date('2026-12-10T05:30:00Z')), 3 * 3600); // Thursday 7:30
  assert.equal(pmaTtl(new Date('2026-12-11T08:00:00Z')), 3 * 3600); // Friday 10:00
  assert.equal(pmaTtl(new Date('2026-12-12T08:00:00Z')), 3 * 3600); // Saturday 10:00
  assert.equal(pmaTtl(new Date('2026-12-13T08:00:00Z')), 3600); // Sunday 10:00
});

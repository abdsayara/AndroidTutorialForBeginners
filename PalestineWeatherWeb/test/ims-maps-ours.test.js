import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ourRain } from '../server/ims-maps.js';

test('our stations join the rain maps: known places, fresh readings only', () => {
  const now = Date.parse('2026-12-05T14:30:00Z');
  const r = ourRain([
    { id: '9105674640', name: 'محطة مدينة الخليل', now: { rain: 9, seasonalRain: null, updated: '2026-12-05T14:19:17Z' } },
    { id: 'wu-IDEIRB6', name: 'محطة دير بلوط', now: { rain: 6.14, updated: '2026-12-05T09:00:00Z' } },
    { id: 'unknown', name: 'x', now: { rain: 3, updated: '2026-12-05T14:19:17Z' } },
    { id: '3726519704', name: 'محطة الخضر', now: null },
  ], now);
  assert.deepEqual(r, [{ name: 'محطة مدينة الخليل', lat: 31.531, lon: 35.09, today: 9, season: null }]);
});

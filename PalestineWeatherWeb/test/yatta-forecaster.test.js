import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYatta, mergeYatta, directions, nameKey } from '../server/yatta.js';
import { parseForecaster, forecasterFresh } from '../server/watan.js';

const card = (id, name, icon, status, at) => `<article class="ypb-road-card" id="ypb-road-${id}" data-road="${id}" data-name="${name}" data-status="${status}" tabindex="-1">
  <h4>${name}</h4><div class="ypb-card-status" style="--road-color:#0f766e"><span aria-hidden="true">${icon}</span><strong>${status}</strong></div>
  <div class="ypb-card-time">آخر تحديث: <time class="" datetime="${at}">x</time></div></article>`;
const page = `<section class="ypb-entrance ypb-entrance-grid" data-group="0" data-name="حالة مداخل مدينة الخليل"><div class="ypb-road-cards">
  ${card(91, 'فرش الهوا', '🚧', 'حاجز للخارج، كثافة مروريّة، ✅ سالك للداخل.', '2026-12-10T13:03:04+00:00')}
  ${card(119, 'العروب، أبو شمعة', '⛔', 'مغلق.', '2026-12-08T13:09:00+00:00')}
  ${card(93, 'بيت عينون', '⛔', 'مغلق، سالك للمشاة.', '2026-12-10T12:00:00+00:00')}
</div></section><section class="ypb-entrance" data-group="5" data-name="بيت لحم، الريف الجنوبي"><div class="ypb-road-cards">
  ${card(123, 'دوار تقوع', '✅', 'سالك، 🚓 مع وجود شرطة.', '2026-12-10T13:14:20+00:00')}
  ${card(154, 'كوربة صايل', '⚠️', 'سالك، وَبِحَذَر.', '2026-12-10T06:22:00+00:00')}
</div></section>`;

test('«نحن يطا»: each entrance, its city, both directions and its time', () => {
  const y = parseYatta(page);
  assert.equal(y.length, 5);
  const f = y.find((r) => r.name === 'فرش الهوا');
  assert.deepEqual([f.city, f.into, f.out, f.status, f.at], ['الخليل', 'open', 'busy', 'busy', '2026-12-10T13:03:04.000Z']);
  assert.equal(y.find((r) => r.name === 'بيت عينون').status, 'closed');
  assert.equal(y.find((r) => r.name === 'دوار تقوع').city, 'بيت لحم');
  assert.equal(y.find((r) => r.name === 'كوربة صايل').status, 'busy');
  assert.deepEqual(directions('سالك بالاتجاهين، ⚠️ كثافة مرورية'), { into: 'busy', out: 'busy' });
});

test('names written two ways meet', () => {
  assert.equal(nameKey('فرش الهوا'), nameKey('فرش الهوى'));
  assert.equal(nameKey('العروب، أبو شمعة'), nameKey('العروب – أبو شمعة'));
  assert.equal(nameKey('بيت جالا DCO'), nameKey('بيت جالا (DCO)'));
  assert.equal(nameKey('الجمعية العربية'), nameKey('الجمعيّة العربيّة'));
});

test('the newer report wins; a road only «نحن يطا» knows is added while recent', () => {
  const ph = [
    { id: 'ph-1', name: 'فرش الهوى', city: 'الخليل', into: 'open', out: 'open', status: 'open', at: '2026-12-10T12:30:00.000Z' },
    { id: 'ph-2', name: 'العروب – أبو شمعة', city: 'الخليل', into: 'open', out: 'open', status: 'open', at: '2026-12-10T07:20:00.000Z' },
    { id: 'ph-3', name: 'تقوع', city: 'بيت لحم', into: 'closed', out: 'closed', status: 'closed', at: '2026-12-10T07:30:00.000Z' },
  ];
  const m = mergeYatta(ph, parseYatta(page), { now: Date.parse('2026-12-10T14:00:00Z') });
  assert.equal(m.find((c) => c.id === 'ph-1').status, 'busy');
  assert.equal(m.find((c) => c.id === 'ph-1').src, 'yatta');
  assert.equal(m.find((c) => c.id === 'ph-2').status, 'open'); // PalHub's is newer
  assert.equal(m.find((c) => c.id === 'ph-3').status, 'open'); // «دوار تقوع» is «تقوع»
  assert.ok(m.some((c) => c.name === 'كوربة صايل' && c.lat === null));
  assert.ok(m.some((c) => c.name === 'بيت عينون'));
});

test("the forecaster's message, while it is today's", () => {
  const html = '<div class="container about-us-text">\n<p>نرجو لكم يوماً سعيداً:<br>زخات من الأمطار اليوم الأربعاء على فترات في معظم المناطق، طقس بارد جداً.</p>    </div>';
  const t = parseForecaster(html);
  assert.equal(t, 'زخات من الأمطار اليوم الأربعاء على فترات في معظم المناطق، طقس بارد جداً.');
  assert.equal(forecasterFresh(t, 3), true);  // Wednesday
  assert.equal(forecasterFresh(t, 4), false); // Thursday: yesterday's
  assert.equal(forecasterFresh('أجواء باردة وأمطار يوم الجمعة.', 4), true);
});

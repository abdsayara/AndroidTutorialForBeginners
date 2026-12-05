import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAd, adIds, quietNow, adsenseConfig } from '../server/ads.js';
import { pick, forPlace, adHtml } from '../public/ads.js';

const ID = '11111111-2222-4333-8444-555555555555';
const row = (o = {}) => ({ id: ID, advertiser: 'مخبز الزيتونة', title: 'خبز طازج', body: 'كل صباح', kind: 'banner', slots: ['home-1', 'map'], url: 'https://example.com/x', weight: 3, ...o });

test('a database row is checked before it is shown', () => {
  const ad = cleanAd(row());
  assert.deepEqual(ad.slots, ['home-1'], 'a banner cannot fill a sponsor strip');
  assert.equal(ad.url, 'https://example.com/x');
  assert.equal(cleanAd(row({ url: 'javascript:alert(1)' })).url, null);
  assert.equal(cleanAd(row({ color: 'red;background:url(x)' })).color, null);
  assert.equal(cleanAd(row({ image_url: 'http://plain.example/p.png' })).image, null, 'pictures only over https');
  assert.equal(cleanAd(row({ slots: ['map'] })), null, 'no place it can fill');
  assert.equal(cleanAd(row({ title: ' ', body: null })), null, 'nothing to show: no ad');
  assert.ok(cleanAd(row({ title: null, advertiser: null, body: null, image_url: 'https://x.example/a.png' })), 'a picture alone is an ad');
  assert.ok(cleanAd(row({ title: null, advertiser: null, url: null })), 'words alone, without a link, are an ad');
  const tel = cleanAd(row({ url: null, phone: '059-900 0000', cta: null }));
  assert.equal(tel.phone, '0599000000');
  assert.equal(tel.cta, 'اتصل');
});

test('ids to count, a quiet home page, and AdSense only when set up', () => {
  assert.deepEqual(adIds(`${ID},bad,${ID}`), [ID]);
  assert.deepEqual(adIds(''), []);
  const now = Date.now();
  assert.equal(quietNow([{ level: 'high', time: now - 3600e3 }], now), true);
  assert.equal(quietNow([{ level: 'warn', time: now }, { level: 'high', time: now - 30 * 3600e3 }], now), false);
  assert.equal(adsenseConfig({}), null);
  assert.equal(adsenseConfig({ ADSENSE_CLIENT: 'pub-1' }), null);
  assert.deepEqual(adsenseConfig({ ADSENSE_CLIENT: 'ca-pub-1234567890123456', ADSENSE_SLOT: '1234567890' }), { client: 'ca-pub-1234567890123456', slot: '1234567890' });
});

test('an ad is picked for its place, its town and the directory category', () => {
  const all = cleanAd(row());
  const hebron = cleanAd(row({ id: ID.replace('1', '9'), cities: ['الخليل'] }));
  const food = cleanAd(row({ kind: 'featured', slots: ['directory'], categories: ['food'] }));
  assert.equal(forPlace(hebron, { name: 'خاراس', area: 'الخليل' }), true);
  assert.equal(forPlace(hebron, { name: 'قرب بيت لحم', area: 'بيت لحم' }), false);
  assert.equal(pick([hebron], 'home-1', { name: 'نابلس' }), null);
  assert.equal(pick([all, hebron], 'home-1', { name: 'نابلس' }), all);
  assert.equal(pick([food], 'directory', null, 'pharmacy'), null);
  assert.equal(pick([food], 'directory', null, 'food'), food);
  assert.equal(pick([all], 'hourly', null), null);
});

test('every ad says it is one and opens as a sponsored link', () => {
  const html = adHtml(cleanAd(row({ title: '<b>x</b>' })));
  assert.match(html, /إعلان/);
  assert.match(html, /rel="sponsored noopener"/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
  assert.match(adHtml(cleanAd(row({ kind: 'strip', slots: ['map'] }))), /راعٍ/);
  assert.match(adHtml(cleanAd(row({ kind: 'featured', slots: ['directory'] }))), /مميّز/);
  assert.match(adHtml(cleanAd(row({ url: null, phone: '022000000' }))), /href="tel:022000000"/);
  const pic = adHtml(cleanAd(row({ title: null, advertiser: null, body: null, image_url: 'https://x.example/a.png' })));
  assert.match(pic, /ad-picture/);
  assert.match(pic, /<img src="https:\/\/x.example\/a.png"/);
  assert.match(pic, /إعلان/);
  const plain = adHtml(cleanAd(row({ url: null })));
  assert.doesNotMatch(plain, /<a /, 'no link: not a link');
  assert.doesNotMatch(plain, /ad-cta/);
});

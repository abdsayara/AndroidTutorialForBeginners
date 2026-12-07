// «دليل فلسطين»: the places list (search, categories, city, near me, open now) and a place's page.
import { api } from './api.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { header, actions, spinner, staleBanner, errorBox } from './views.js';

const TEAM_WHATSAPP = '970569104040';

// The list's choices stay while the visitor opens a place and comes back.
const state = { q: '', cat: 'food', city: null, near: null, open: false };
let meta = null;

/** «022961199» → «02-2961199», «0599123456» → «059-912-3456». */
export function phoneText(p) {
  const d = String(p).replace(/\D/g, '');
  if (/^05\d{8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (/^0\d{8}$/.test(d)) return `${d.slice(0, 2)}-${d.slice(2)}`;
  return p;
}
const telHref = (p) => `tel:${String(p).replace(/[^\d+]/g, '')}`;
/** A mobile number as a WhatsApp link (Palestinian 059/056, or Israeli 05x numbers as +972). */
function whatsappHref(d) {
  const mobile = (d.whatsapp ? [d.whatsapp] : []).concat(d.phones).map((p) => String(p).replace(/\D/g, '')).find((p) => /^05\d{8}$/.test(p));
  if (!mobile) return null;
  const cc = /^05[69]/.test(mobile) ? '970' : '972';
  return `https://wa.me/${cc}${mobile.slice(1)}`;
}

const openPill = (open) => (open == null ? '' : `<span class="dir-open ${open ? '' : 'closed'}">${open ? 'مفتوح الآن' : 'مغلق الآن'}</span>`);

function cardHtml(p) {
  const cat = meta?.categories.find((c) => c.id === p.category);
  const city = meta?.cities.find((c) => c.id === p.city)?.name;
  const sub = [p.kind, p.locality, p.address, !p.address && !p.locality ? city : null].filter(Boolean).join(' · ');
  return `<div class="dir-card">
    <a class="dir-main" href="/place?id=${p.id}" data-link>
      <span class="dir-ic" aria-hidden="true">${cat?.emoji ?? '📍'}</span>
      <span class="grow"><span class="dir-name"><span data-raw>${esc(p.name)}</span> ${openPill(p.open)}</span><span class="dir-sub">${esc(sub)}</span></span>
      ${p.km != null ? `<span class="dir-km num">${p.km < 1 ? `${Math.round(p.km * 1000)} م` : `${p.km} كم`}</span>` : ''}
    </a>
    ${p.phone ? `<a class="dir-call" href="${telHref(p.phone)}" aria-label="اتصل بـ ${esc(p.name)}">${icon('phone', 18)}</a>` : ''}
  </div>`;
}

async function list(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('دليل فلسطين', 'مطاعم، محلات، صيدليات، وزارات وشركات', { back: true })}
    <label class="dir-search">${icon('search', 18)}<input id="dq" type="search" placeholder="ابحث عن مطعم، صيدلية، وزارة، شركة…" value="${esc(state.q)}" aria-label="ابحث في الدليل" enterkeyhint="search"></label>
    <div class="dir-chips" id="cats" role="group" aria-label="التصنيف"></div>
    <div class="dir-filter">
      <div class="dir-chips" id="cities" role="group" aria-label="المدينة"></div>
      <div class="dir-chips">
        <button class="pill" data-action="near" aria-pressed="${!!state.near}">${icon('locate', 16)} قريب مني</button>
        <button class="pill" data-action="open" aria-pressed="${state.open}">مفتوح الآن</button>
        <span class="grow"></span><span class="tiny muted" id="count" aria-live="polite"></span>
      </div>
    </div>
    <div id="results"></div>
    <a class="dir-add" href="https://wa.me/${TEAM_WHATSAPP}?text=${encodeURIComponent('أريد إضافة نشاطي التجاري إلى دليل فلسطين في تطبيق طقس الوطن')}" target="_blank" rel="noopener">${icon('plus', 18)} أضف نشاطك مجاناً — نراجعه ثم ننشره</a>
  </div>`;
  const results = el.querySelector('#results');
  let offset = 0;
  let seq = 0;

  const chips = () => {
    el.querySelector('#cats').innerHTML = (meta?.categories ?? []).map((c) =>
      `<button class="pill" data-action="cat" data-id="${c.id}" aria-pressed="${state.cat === c.id}">${c.emoji} ${esc(c.name)}</button>`).join('');
    el.querySelector('#cities').innerHTML = `<button class="pill" data-action="city" data-id="" aria-pressed="${!state.city}">كل المدن</button>`
      + (meta?.cities ?? []).filter((c) => c.count > 0).map((c) => `<button class="pill" data-action="city" data-id="${c.id}" aria-pressed="${state.city === c.id}">${esc(c.name)}</button>`).join('');
  };

  const query = () => {
    const q = new URLSearchParams();
    // A search covers every category; the chosen category narrows the browsing.
    if (state.cat && !state.q) q.set('cat', state.cat);
    if (state.city && !state.near) q.set('city', state.city);
    if (state.q) q.set('q', state.q);
    if (state.near) { q.set('lat', state.near.lat); q.set('lon', state.near.lon); }
    if (state.open) q.set('open', '1');
    q.set('offset', offset);
    return `/api/directory?${q}`;
  };

  const run = async (more = false) => {
    const id = ++seq;
    if (!more) { offset = 0; results.innerHTML = spinner; }
    try {
      const r = await api(query());
      if (cancelled() || id !== seq) return;
      const d = r.data;
      el.querySelector('#count').textContent = `${d.total.toLocaleString('ar')} نتيجة`;
      const html = d.items.map(cardHtml).join('');
      const moreBtn = offset + d.items.length < d.total ? '<button class="pill dir-more" data-action="more">المزيد</button>' : '';
      if (more) {
        results.querySelector('.dir-more')?.remove();
        results.insertAdjacentHTML('beforeend', html + moreBtn);
      } else {
        results.innerHTML = staleBanner(r) + (d.items.length ? html + moreBtn
          : `<div class="empty">لا نتائج${state.open ? ' مفتوحة الآن (كثير من الأماكن بلا ساعات عمل مسجّلة)' : ''}.</div>`);
      }
    } catch {
      if (!cancelled() && id === seq) results.innerHTML = errorBox();
    }
  };

  // The places and the chips load side by side; the chips from the last visit show at once.
  if (!meta) {
    try { meta = JSON.parse(localStorage.getItem('dirMeta') ?? 'null'); } catch { /* none kept */ }
  }
  chips();
  run();
  api('/api/directory-meta').then((r) => {
    meta = r.data;
    try { localStorage.setItem('dirMeta', JSON.stringify(meta)); } catch { /* private mode */ }
    if (!cancelled()) chips();
  }).catch(() => { /* the chips wait for the next visit */ });

  let timer = null;
  const input = el.querySelector('#dq');
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = input.value.trim(); run(); }, 300);
  });

  return actions(el, {
    cat: (t) => { state.cat = t.dataset.id; state.q = ''; input.value = ''; chips(); run(); },
    city: (t) => { state.city = t.dataset.id || null; state.near = null; el.querySelector('[data-action="near"]').setAttribute('aria-pressed', 'false'); chips(); run(); },
    open: (t) => { state.open = !state.open; t.setAttribute('aria-pressed', String(state.open)); run(); },
    near: (t) => {
      if (state.near) { state.near = null; t.setAttribute('aria-pressed', 'false'); run(); return; }
      if (!navigator.geolocation) return;
      t.disabled = true;
      navigator.geolocation.getCurrentPosition((pos) => {
        t.disabled = false;
        state.near = { lat: +pos.coords.latitude.toFixed(4), lon: +pos.coords.longitude.toFixed(4) };
        t.setAttribute('aria-pressed', 'true');
        run();
      }, () => {
        t.disabled = false;
        results.insertAdjacentHTML('afterbegin', '<div class="banner" role="status">تعذّر تحديد موقعك — اسمح للموقع بذلك من إعدادات المتصفح.</div>');
      }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    },
    more: () => { offset += 30; run(true); },
    retry: () => run(),
  });
}

/** A small map: OpenStreetMap tiles around the place, with a pin in the middle. */
function mapHtml(lat, lon) {
  const z = 16;
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let tiles = '';
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const left = Math.round((tx + dx - x) * 256);
      const top = Math.round((ty + dy - y) * 256);
      tiles += `<img src="https://tile.openstreetmap.org/${z}/${tx + dx}/${ty + dy}.png" alt="" width="256" height="256" style="left:${left}px;top:${top}px" loading="lazy" data-drop>`;
    }
  }
  return `<a class="dir-map" href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}" target="_blank" rel="noopener" aria-label="الموقع على الخريطة">
    <span class="dir-tiles">${tiles}</span><span class="dir-pin" aria-hidden="true">📍</span><span class="dir-attr">© OpenStreetMap</span></a>`;
}

const CUISINE = {
  arab: 'عربي', arabic: 'عربي', palestinian: 'فلسطيني', lebanese: 'لبناني', syrian: 'سوري', turkish: 'تركي', italian: 'إيطالي', pizza: 'بيتزا',
  burger: 'برغر', sandwich: 'سندويشات', shawarma: 'شاورما', falafel: 'فلافل', kebab: 'كباب', grill: 'مشاوي', chicken: 'دجاج', fish: 'سمك',
  seafood: 'مأكولات بحرية', steak_house: 'ستيك', breakfast: 'فطور', cake: 'كيك', coffee_shop: 'قهوة', coffee: 'قهوة', tea: 'شاي', ice_cream: 'بوظة',
  dessert: 'حلويات', sweets: 'حلويات', oriental: 'شرقي', american: 'أمريكي', asian: 'آسيوي', chinese: 'صيني', japanese: 'ياباني', sushi: 'سوشي',
  mexican: 'مكسيكي', indian: 'هندي', international: 'عالمي', regional: 'محلي', local: 'محلي', mediterranean: 'متوسطي', hummus: 'حمص', juice: 'عصائر',
  bagel: 'كعك', pastry: 'معجنات', bakery: 'مخبوزات', crepe: 'كريب', fried_chicken: 'دجاج مقلي', middle_eastern: 'شرقي', vegetarian: 'نباتي',
};
const cuisineText = (c) => c.split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((x) => CUISINE[x.toLowerCase()] ?? x.replaceAll('_', ' ')).join('، ');

const EXTRA = { delivery: 'توصيل', takeaway: 'طلبات خارجية', outdoor_seating: 'جلسات خارجية', wheelchair: 'مناسب للكراسي المتحركة' };

function placeHtml(d) {
  const wa = whatsappHref(d);
  const directions = d.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lon}` : null;
  const acts = [
    d.phones[0] ? `<a href="${telHref(d.phones[0])}">${icon('phone', 20)}<span>اتصال</span></a>` : '',
    wa ? `<a href="${wa}" target="_blank" rel="noopener">💬<span>واتساب</span></a>` : '',
    directions ? `<a href="${directions}" target="_blank" rel="noopener">${icon('compass', 20)}<span>الاتجاهات</span></a>` : '',
    d.website ? `<a href="${esc(d.website)}" target="_blank" rel="noopener">${icon('globe', 20)}<span>الموقع</span></a>` : '',
  ].filter(Boolean);
  const services = Object.entries(EXTRA).filter(([k]) => d.extra?.[k] === 'yes').map(([, v]) => v);
  const row = (k, v) => (v ? `<div class="dir-row"><span class="k">${k}</span><div class="grow">${v}</div></div>` : '');
  const hours = d.hours
    ? `<div class="dir-hours">${d.hours.map((h) => { const now = h.weekdays.includes(d.today); return `<span class="${now ? 'now' : ''}">${esc(h.days)}${now ? ' (اليوم)' : ''}</span><span class="${now ? 'now' : ''}">${esc(h.text)}</span>`; }).join('')}</div>`
    : d.hoursText ? `<span dir="ltr">${esc(d.hoursText)}</span>` : '';
  const fix = `https://wa.me/${TEAM_WHATSAPP}?text=${encodeURIComponent(`تعديل أو إضافة على «${d.name}» (رقم ${d.id}) في دليل فلسطين:\n`)}`;
  return `<section class="dir-hero">
      ${d.lat != null ? mapHtml(d.lat, d.lon) : ''}
      <div class="dir-body">
        <h2>${esc(d.name)}</h2>
        ${d.nameEn && d.nameEn !== d.name ? `<div class="tiny muted" dir="auto">${esc(d.nameEn)}</div>` : ''}
        <div class="small muted dir-kind">${esc([d.kind ?? d.categoryName, d.locality, d.cityName].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '))} ${openPill(d.open)}</div>
        ${acts.length ? `<div class="dir-acts" style="grid-template-columns:repeat(${acts.length},1fr)">${acts.join('')}</div>` : ''}
        <div>
          ${row('العنوان', d.address ? esc(d.address) : '')}
          ${row('الهاتف', d.phones.map((p) => `<a class="num" href="${telHref(p)}" dir="ltr">${esc(phoneText(p))}</a>`).join(' · '))}
          ${row('ساعات العمل', hours)}
          ${row('المطبخ', d.cuisine ? esc(cuisineText(d.cuisine)) : '')}
          ${row('خدمات', services.join(' · '))}
          ${row('البريد', d.email ? `<a href="mailto:${esc(d.email)}" dir="ltr">${esc(d.email)}</a>` : '')}
          ${row('فيسبوك', d.facebook ? `<a href="${esc(d.facebook)}" target="_blank" rel="noopener">الصفحة</a>` : '')}
        </div>
        ${!d.phones.length && !d.hours ? '<div class="tiny muted">لا رقم هاتف ولا ساعات عمل لهذا المكان بعد. هل تعرفها؟ أخبرنا.</div>' : ''}
        <a class="dir-add" href="${fix}" target="_blank" rel="noopener">${icon('edit', 18)} اقترح تعديلاً أو أضف معلومة</a>
      </div>
    </section>
    <div class="source">المصدر: ${d.sources.map((s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name))).join(' + ')}${d.verified ? ' · تحقّق منه فريق طقس الوطن' : ''}</div>`;
}

async function place(el, ctx, cancelled) {
  const id = new URLSearchParams(location.search).get('id');
  el.innerHTML = `<div class="page">${header('دليل فلسطين', '', { back: '/directory' })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  const run = async () => {
    slot.innerHTML = spinner;
    try {
      const r = await api(`/api/place?id=${encodeURIComponent(id ?? '')}`);
      if (cancelled()) return;
      slot.innerHTML = staleBanner(r) + placeHtml(r.data);
      document.title = `${r.data.name} — دليل فلسطين`;
    } catch (e) {
      if (!cancelled()) slot.innerHTML = /not found|bad id/.test(e.message) ? '<div class="empty">لم نجد هذا المكان في الدليل.</div>' : errorBox();
    }
  };
  run();
  return actions(el, { retry: run });
}

export const directoryViews = { '/directory': list, '/place': place };

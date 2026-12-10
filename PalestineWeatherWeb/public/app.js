// App shell: routing, navigation, and browser notifications for new alerts.
import { api, settings } from './api.js';
import { icon } from './icons.js';
import { esc, deg, weatherText } from './format.js';
import { views, farmQuery } from './views.js';
import { playTone } from './tone.js';
import { mountMap } from './map.js';
import { mountSky } from './sky.js';
import { directoryViews } from './directory.js';
import { weatherMaps } from './wmaps.js';
import { placeAds } from './ads.js';
import { mountPullToRefresh } from './ptr.js';
import { initI18n } from './i18n.js';

/** A position less precise than this (metres) is shown as approximate. */
const ROUGH_M = 1500;

const TABS = [
  { path: '/', label: 'الرئيسية', icon: 'home' },
  { path: '/map', label: 'الخريطة', icon: 'map' },
  { path: '/cities', label: 'المدن', icon: 'pin' },
  { path: '/roads', label: 'الطرق', icon: 'road' },
  { path: '/more', label: 'المزيد', icon: 'more' },
];
const MORE = [
  { path: '/notifications', label: 'الإشعارات', icon: 'bell' },
  { path: '/farming', label: 'الزراعة', icon: 'leaf' },
  { path: '/rain', label: 'كميات الأمطار', icon: 'drop' },
  { path: '/solar', label: 'الطاقة الشمسية', icon: 'sun' },
  { path: '/seasons', label: 'المواسم الشعبية', icon: 'calendar' },
  { path: '/well', label: 'بئري', icon: 'drop' },
  { path: '/bees', label: 'النحّال', icon: 'leaf' },
  { path: '/sea', label: 'البحر', icon: 'sea' },
  { path: '/history', label: 'هذا اليوم عبر السنين', icon: 'calendar' },
  { path: '/hourly', label: 'تفاصيل اليوم', icon: 'clock' },
  { path: '/prayer', label: 'أوقات الصلاة', icon: 'moon' },
  { path: '/alerts', label: 'التنبيهات السابقة', icon: 'bell' },
  { path: '/reports', label: 'التقارير اليومية', icon: 'news' },
  { path: '/stations', label: 'محطات الطقس', icon: 'thermo' },
  { path: '/currency', label: 'أسعار العملات', icon: 'coins' },
  { path: '/directory', label: 'دليل فلسطين', icon: 'book' },
];
const TITLES = { ...Object.fromEntries([...TABS, ...MORE].map((t) => [t.path, t.label])), '/report': 'تقرير', '/satellite': 'صور الأقمار', '/weather-maps': 'خرائط الطقس', '/about': 'عن التطبيق', '/units': 'وحدات القياس', '/language': 'لغة التطبيق', '/favorites': 'مواقعي المفضلة', '/notifications': 'الإشعارات', '/farm': 'مزرعتي', '/farm-setup': 'إعداد مزرعتي', '/solar-setup': 'منظومتي الشمسية', '/well-setup': 'إعداد البئر', '/place': 'دليل فلسطين' };

const state = { cities: [], regions: {}, city: null, liveAlerts: false };
let cleanup = null;
let renderId = 0;

export const ctx = {
  get cities() { return state.cities; },
  get regions() { return state.regions; },
  get liveAlerts() { return state.liveAlerts; },
  /** The selected location: one of the listed cities, or any village / GPS point. */
  get city() { return state.city; },
  setCity(id) {
    const c = state.cities.find((x) => x.id === id);
    if (c) this.setPlace(c);
  },
  setPlace(p, { go = true } = {}) {
    state.city = p;
    if (p.region) { settings.cityId = p.id; settings.place = null; } else settings.place = p;
    if (go) navigate('/');
  },
  /** Query string identifying a place for the API: a city id, or exact coordinates. */
  // Coordinates are rounded (2 decimals ≈ 1 km) so nearby users share the server's cached answers;
  // the forecast asks for 3 (≈ 100 m), where height above sea level still matters.
  placeQuery(p = state.city, digits = 2) {
    return p.region ? `city=${encodeURIComponent(p.id)}` : `lat=${(+p.lat).toFixed(digits)}&lon=${(+p.lon).toFixed(digits)}`;
  },
  /** Nearest listed city, for "near X" labels. */
  nearestCity(lat, lon) {
    const d = (c) => (c.lat - lat) ** 2 + ((c.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    return state.cities.reduce((a, b) => (d(b) < d(a) ? b : a));
  },
  /**
   * The device's position named after its village / neighbourhood. Readings are watched for a
   * few seconds and the most precise kept (a first reading is often a rough one from Wi-Fi or the
   * network); no saved old position is accepted. Rejects with an Arabic message.
   */
  locate() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error('المتصفح لا يدعم تحديد الموقع')); return; }
      let best = null;
      let done = false;
      let watch = null;
      const finish = async () => {
        if (done) return;
        done = true;
        if (watch != null) navigator.geolocation.clearWatch(watch);
        clearTimeout(timer);
        if (!best) { reject(new Error('تعذّر تحديد موقعك — تأكد من تشغيل خدمة الموقع (GPS) وحاول مجدداً')); return; }
        const lat = +best.latitude.toFixed(5);
        const lon = +best.longitude.toFixed(5);
        if (lat < 29.3 || lat > 33.5 || lon < 34.0 || lon > 36.0) { reject(new Error('موقعك الحالي خارج فلسطين')); return; }
        const accuracy = Math.round(best.accuracy);
        const near = ctx.nearestCity(lat, lon);
        let name = null;
        let area = null;
        try { ({ name, area } = (await api(`/api/reverse?lat=${lat}&lon=${lon}`)).data); } catch { /* offline: fall back below */ }
        // A rough position (Wi-Fi, network, a computer) cannot name a village for sure.
        const rough = accuracy > ROUGH_M;
        const found = {
          id: 'gps', kind: 'gps', lat, lon, accuracy,
          name: name ? (rough ? `قرب ${name}` : name) : `قرب ${near.name}`, area: area || near.name,
        };
        resolve(ctx.applyFix(found));
      };
      // Long enough for the GPS to settle; sooner when a precise reading arrives.
      const timer = setTimeout(finish, 12000);
      watch = navigator.geolocation.watchPosition((pos) => {
        if (!best || pos.coords.accuracy < best.accuracy) best = pos.coords;
        if (best.accuracy <= 30) finish();
      }, (err) => {
        if (best) { finish(); return; }
        done = true;
        clearTimeout(timer);
        if (watch != null) navigator.geolocation.clearWatch(watch);
        reject(new Error(err.code === 1
          ? 'لم يُسمح بالوصول إلى موقعك — اسمح للموقع بذلك من إعدادات المتصفح'
          : 'تعذّر تحديد موقعك — تأكد من تشغيل خدمة الموقع (GPS) وحاول مجدداً'));
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    });
  },
  /** A place the person corrected here before stands in for what the device named. */
  applyFix(p) {
    const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
    const fix = settings.placeFixes.find((f) => km(f, p) <= 1.5);
    if (!fix) return p;
    // A precise reading is where the person really is: only the name changes, never the point the
    // weather and height are for (a place's listed point can be wrong). A rough reading near the
    // place they chose takes the place's point instead.
    const precise = p.accuracy != null && p.accuracy <= ROUGH_M;
    const near = km(p, { lat: fix.plat, lon: fix.plon }) <= 3;
    const here = precise || near ? { lat: p.lat, lon: p.lon } : { lat: fix.plat, lon: fix.plon };
    return { ...p, ...here, name: fix.name, area: fix.area, confirmed: true };
  },
  /**
   * A saved position that an earlier version moved from a precise reading to the listed point of
   * the place chosen instead: back to where the device really was.
   */
  repairPlace(p) {
    if (p?.kind !== 'gps' || !p.confirmed || !(p.accuracy <= ROUGH_M)) return p;
    const fix = settings.placeFixes.find((f) => f.name === p.name && Math.abs(f.plat - p.lat) < 1e-4 && Math.abs(f.plon - p.lon) < 1e-4);
    if (!fix || (Math.abs(fix.lat - p.lat) < 1e-4 && Math.abs(fix.lon - p.lon) < 1e-4)) return p;
    const fixed = { ...p, lat: fix.lat, lon: fix.lon, elevation: undefined };
    settings.place = fixed;
    return fixed;
  },
  /** Remembers that at the device's position `from` the person is really in `to`. */
  saveFix(from, to) {
    const fix = { lat: from.lat, lon: from.lon, name: to.name, area: to.area ?? null, plat: to.lat, plon: to.lon };
    const km = (a) => Math.hypot((a.lat - from.lat) * 111.2, (a.lon - from.lon) * 95);
    settings.placeFixes = [fix, ...settings.placeFixes.filter((f) => km(f) > 0.5)];
    return this.applyFix(from);
  },
  /** «موقعك الدقيق (±12 م)», or «موقع تقريبي (±3 كم)» when the reading is rough. */
  gpsLabel(p) {
    if (p.kind !== 'gps') return null;
    const a = p.accuracy;
    if (!a) return 'موقعك الدقيق';
    const size = a < 1000 ? `±${a} م` : `±${Math.round(a / 100) / 10} كم`;
    return a > ROUGH_M ? `موقع تقريبي (${size}) — شغّل GPS للدقة` : `موقعك الدقيق (${size})`;
  },
  navigate: (p) => navigate(p),
};

function navigate(path) {
  if (location.pathname + location.search !== path) history.pushState(null, '', path);
  render();
}

function navHtml(items, withLabels) {
  const here = location.pathname;
  const tabFor = MORE.some((m) => m.path === here) || ['/report', '/farm', '/farm-setup', '/place', '/solar-setup', '/well-setup'].includes(here) ? '/more' : here;
  return items.map((t) => {
    const current = withLabels ? t.path === here : t.path === tabFor;
    return `<a href="${t.path}" data-link ${current ? 'aria-current="page"' : ''}>${icon(t.icon, 22)}<span>${t.label}</span></a>`;
  }).join('');
}

function renderNav() {
  document.getElementById('tab-nav').innerHTML = navHtml(TABS, false);
  document.getElementById('side-nav').innerHTML =
    navHtml(TABS.slice(0, 4), true) + '<div class="nav-label">المزيد</div>' + navHtml(MORE, true);
}

async function render() {
  const id = ++renderId;
  if (cleanup) { cleanup(); cleanup = null; }
  renderNav();
  const main = document.getElementById('main');
  const path = location.pathname in TITLES ? location.pathname : '/';
  // The glass theme covers every page but the map, which is drawn for a light page.
  document.documentElement.dataset.page = path === '/' ? 'home' : path.slice(1);
  document.title = path === '/' ? 'طقس الوطن' : `${TITLES[path]} — طقس الوطن`;
  main.innerHTML = '';
  const view = path === '/map' ? mountMap : path === '/weather-maps' ? weatherMaps : (directoryViews[path] ?? views[path]);
  const shown = view(main, ctx, () => id !== renderId);
  placeAds(path, main, state.city, () => id !== renderId);
  const result = await shown;
  if (id === renderId && typeof result === 'function') cleanup = result;
  else if (typeof result === 'function') result();
}

// Intercept in-app links.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
  document.getElementById('main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
window.addEventListener('popstate', render);

// ---------------------------------------------------------------- notifications

async function checkAlerts() {
  if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const { data } = await api('/api/alerts');
    const seen = new Set(settings.seenAlerts);
    const fresh = data.filter((a) => !seen.has(a.key));
    for (const a of fresh.slice(0, 3)) {
      if (settings.alertOn(a.type)) { new Notification(a.title, { body: a.body, icon: '/favicon.svg', tag: a.key, silent: true }); playTone(); }
    }
    settings.seenAlerts = [...fresh.map((a) => a.key), ...seen];
  } catch { /* offline */ }
  // «مزرعتي»: the farm's own alert, once a night per hazard.
  const farm = settings.farm;
  if (!farm) return;
  try {
    const n = (await api(`/api/farm?${farmQuery(farm)}`)).data.notify;
    if (n && settings.alertOn(n.type) && !settings.seenAlerts.includes(n.key)) {
      new Notification(n.title, { body: n.body, icon: '/favicon.svg', tag: n.key, silent: true });
      playTone();
      settings.seenAlerts = [n.key, ...settings.seenAlerts];
    }
  } catch { /* offline */ }
}

// Daily notifications, the same as the app's: prayer, morning summary, currency and rain soon.
// The browser can only send them while the site is open in a tab.

/** Today's date and minutes since midnight in Palestine time. */
function palestineNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Sends a notification once per key (keys older than two days are dropped). */
function sendOnce(key, title, body) {
  const sent = settings.sent;
  if (sent[key]) return;
  new Notification(title, { body, icon: '/favicon.svg', tag: key, silent: true });
  playTone();
  const cutoff = Date.now() - 2 * 864e5;
  settings.sent = Object.fromEntries([...Object.entries(sent).filter(([, t]) => t > cutoff), [key, Date.now()]]);
}

let prayerCache = null;
let lastRain = 0;

async function checkDaily() {
  if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted' || !state.city) return;
  const { day, min } = palestineNow();
  const place = state.city.name;
  const q = ctx.placeQuery();
  if (settings.prayer) {
    try {
      if (!prayerCache || prayerCache.day !== day || prayerCache.q !== q) {
        prayerCache = { day, q, times: (await api(`/api/prayer?${q}`)).data.times };
      }
      for (const t of prayerCache.times) {
        if (!settings.prayerChosen.includes(t.name)) continue;
        const [h, m] = t.time.split(':').map(Number);
        const left = h * 60 + m - min;
        if (left > 0 && left <= 15) sendOnce(`prayer-${day}-${t.name}`, `اقترب موعد صلاة ${t.name}`, `${place} · الأذان الساعة ${t.time}`);
      }
    } catch { /* offline */ }
  }
  if (settings.morning && min >= 7 * 60 && min <= 10 * 60 + 30 && !settings.sent[`morning-${day}`]) {
    try {
      const { data } = await api(`/api/forecast?${q}`);
      const d0 = data.days?.[0];
      const rain = d0?.precipProbMax >= 40 ? ` احتمال المطر ${d0.precipProbMax}٪.` : '';
      sendOnce(`morning-${day}`, `صباح الخير · ${place}`,
        `${deg(data.current?.temp)} الآن، ${weatherText(data.current?.code)}. العظمى ${deg(d0?.max)} والصغرى ${deg(d0?.min)}.${rain}`);
    } catch { /* offline */ }
  }
  if (settings.currency && min >= 9 * 60 && min <= 12 * 60 && !settings.sent[`currency-${day}`]) {
    try {
      const sh = (await api('/api/markets')).data.shekel;
      const line = (label, code) => {
        const now = sh?.[code]?.mid;
        if (now == null) return null;
        const prev = sh.previous?.[code]?.mid;
        const diff = prev == null ? '' : ` (${now >= prev ? '▲' : '▼'} ${Math.abs(now - prev).toFixed(2)})`;
        return `${label} ${now.toFixed(2)} ₪${diff}`;
      };
      const body = [line('الدولار', 'USD'), line('الدينار', 'JOD')].filter(Boolean).join(' · ');
      if (body) sendOnce(`currency-${day}`, 'أسعار العملات اليوم', body);
    } catch { /* offline */ }
  }
  if (settings.rainSoon && Date.now() - lastRain >= 15 * 60 * 1000) {
    lastRain = Date.now();
    try {
      const { data } = await api(`/api/nowcast?${q}`);
      // «المطر قادم» only from the radar: rain seen on its way, in the last half hour's picture.
      const fresh = data.at && Date.now() - Date.parse(data.at) <= 30 * 60 * 1000;
      if (fresh && data.state === 'soon' && !data.tail && !data.weak && data.minutes > 0 && data.minutes <= 60) {
        const from = data.motion?.from ? `، قادمة من ${data.motion.from}` : '';
        sendOnce(`rain-${day}-${Math.floor(min / 120)}`, `المطر قادم · ${place}`, `يُظهر الرادار أمطاراً تقترب، ويُتوقع نزولها خلال نحو ${data.minutes} دقيقة${from}.`);
      }
    } catch { /* offline */ }
  }
}

// ---------------------------------------------------------------- first visit

/** First visit: a sheet slides up, a hand waves hello, and asks for the person's town. */
function welcome() {
  let seen = false;
  try { seen = localStorage.getItem('pw.welcomed') === '1'; } catch { /* private mode */ }
  if (seen) return;
  const close = (then) => {
    try { localStorage.setItem('pw.welcomed', '1'); } catch { /* private mode */ }
    box.classList.remove('in');
    setTimeout(() => { box.remove(); then?.(); }, 300);
  };
  const box = document.createElement('div');
  box.className = 'welcome';
  box.innerHTML = `<div class="welcome-dim" data-later></div>
    <section class="welcome-sheet" role="dialog" aria-modal="true" aria-labelledby="w-title">
      <div class="welcome-grip"></div>
      <div class="welcome-hand" aria-hidden="true">👋</div>
      <h2 id="w-title">مرحباً</h2>
      <p>اختر بلدتك لتكون التوقعات والتنبيهات لمكانك أنت. المختار الآن: ${esc(state.city?.name ?? '')}.</p>
      <button class="btn primary" data-pick>اختر بلدتك</button>
      <button class="link-btn" data-later>لاحقاً</button>
    </section>`;
  document.body.append(box);
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('in')));
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-pick]')) close(() => navigate('/cities'));
    else if (e.target.closest('[data-later]')) close();
  });
  box.querySelector('[data-pick]').focus();
}

// ---------------------------------------------------------------- boot

// A picture that fails to load is taken away (pictures marked data-drop).
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement && e.target.hasAttribute('data-drop')) e.target.remove(); }, true);

(async function boot() {
  await initI18n().catch(() => {});
  mountSky();
  renderNav();
  const main = document.getElementById('main');
  main.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
  mountPullToRefresh(main, () => render());
  // A weak connection: try again a few times, then say so, with a button to try once more.
  for (let attempt = 1; ; attempt++) {
    try {
      const { data } = await api('/api/cities');
      state.cities = data.cities;
      state.regions = data.regions;
      state.liveAlerts = !!data.liveAlerts;
      document.getElementById('demo-banner').hidden = !data.demo;
      break;
    } catch {
      if (attempt < 3) { await new Promise((ok) => setTimeout(ok, 2000 * attempt)); continue; }
      main.innerHTML = '<div class="empty">تعذّر الاتصال بالخادم. تحقّق من اتصالك ثم أعد المحاولة.'
        + '<p><button type="button" class="btn" id="retry">أعد المحاولة</button></p></div>';
      await new Promise((ok) => {
        main.querySelector('#retry').addEventListener('click', ok, { once: true });
        window.addEventListener('online', ok, { once: true });
      });
      main.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      attempt = 0;
    }
  }
  state.city = ctx.repairPlace(settings.place) ?? state.cities.find((c) => c.id === settings.cityId) ?? state.cities[0];
  await render();
  welcome();
  checkAlerts();
  setInterval(checkAlerts, 10 * 60 * 1000);
  checkDaily();
  setInterval(checkDaily, 60 * 1000);
})();

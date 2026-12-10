// Page views. Each view renders into `el` and may return a cleanup function.
import { api, settings } from './api.js';
import * as I18N from './i18n.js';
import * as F from './format.js';
import { esc } from './format.js';
import { icon, starFilled, weatherIcon } from './icons.js';
import { OUTER, REGION_LINES, LAKES } from './shape.js';
import { minutesText, rainNowcast, summarize, outlookText, arrivalWords, localClock, isUnsettled, rainWatchText, skyKind, dustAlert, clothingAdvice, prayerWeather, seasonCard, sunDay, moonPhase, wearKind, wearItems } from './insights.js';
import { wearAvatar } from './avatar.js';
import { mountQibla } from './qibla.js';
import { rainPage, loadRainHome } from './rain.js';
import { solarPage, solarSetup, loadSolarHome } from './solar.js';
import { seasonsPage, loadSeasonsHome } from './seasons.js';
import { wellsPage, wellSetup, loadWellHome } from './wells.js';
import { seaPage, loadSeaHome } from './sea.js';
import { historyPage, loadHistoryHome } from './history.js';
import { beesPage } from './bees.js';
import { COLORS as SHARE, openPageShare, shareButton } from './pageshare.js';
import { ACTIVITIES, HEALTH, LEVELS as ACT_LEVELS, RISKS, ratingDay, ratingLine } from './activities.js';

// ---------------------------------------------------------------- helpers

export const spinner = '<div class="loading" role="status" aria-label="جارٍ التحميل"><div class="spinner"></div></div>';

export const staleBanner = (r) => (r.stale
  ? `<div class="banner" role="status">تعذّر التحديث — تُعرض آخر بيانات محفوظة (${esc(new Date(r.fetchedAt).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' }))})</div>`
  : '');

export const errorBox = (retryAction = 'retry') =>
  `<div class="empty">لا يمكن جلب البيانات الآن ولا توجد نسخة محفوظة.<br><button class="pill" data-action="${retryAction}">إعادة المحاولة</button></div>`;

export function header(title, subtitle, { back = false, actions = '', logo = false } = {}) {
  return `<header class="header">
    ${logo ? '<img class="header-logo" src="/logo.svg" width="54" height="41" alt="">' : ''}
    ${back ? `<a class="icon-btn" href="${typeof back === 'string' ? back : '/more'}" data-link aria-label="رجوع">${icon('back')}</a>` : ''}
    <div class="titles"><h1>${esc(title)}</h1>${subtitle ? `<div class="subtitle">${esc(subtitle)}</div>` : ''}</div>
    ${actions}
  </header>`;
}


/** Wire delegated `data-action` clicks; returns the cleanup. */
export function actions(el, handlers) {
  const ac = new AbortController();
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t || !el.contains(t)) return;
    const fn = handlers[t.dataset.action];
    if (fn) fn(t, e);
  }, { signal: ac.signal });
  return () => ac.abort();
}

/** Loads `path` into `slot`, re-rendering on retry. */
async function load(slot, path, renderFn, cancelled) {
  slot.innerHTML = spinner;
  try {
    const r = await api(path);
    if (cancelled()) return null;
    slot.innerHTML = staleBanner(r) + renderFn(r.data);
    return r.data;
  } catch {
    if (!cancelled()) slot.innerHTML = errorBox();
    return null;
  }
}

const pill = (label, attrs, on) => `<button class="pill" ${attrs} aria-pressed="${on}">${esc(label)}</button>`;

// ---------------------------------------------------------------- home

function dustCard(air) {
  const d = dustAlert(air);
  return d ? `<section class="card alert-card ${d.heavy ? 'heavy' : ''}" role="status">
      <div class="row">${icon('wind', 20)}<strong class="grow">${esc(d.title)}</strong></div>
      <p>${esc(d.text)}</p>
    </section>` : '';
}

/** A detail tile like the big weather apps' (same as the app's MetricTile): icon and label, the value
 * large, a note, a scale with a dot (UV, air) or a fill (humidity), and a soft-focus emblem. */
function metric(ic, label, value, note, fraction, scale) {
  const f = fraction == null ? null : Math.max(0, Math.min(1, fraction));
  const bar = f == null ? '' : scale
    ? `<div class="m-scale" aria-hidden="true"><i style="inset-inline-start:calc(${(f * 100).toFixed(1)}% - ${(f * 10).toFixed(1)}px)"></i></div>`
    : `<div class="m-fill" aria-hidden="true"><i style="width:${(f * 100).toFixed(1)}%"></i></div>`;
  return `<div class="tile metric"><span class="m-emblem" aria-hidden="true">${icon(ic, 92)}</span>
    <div class="label">${icon(ic, 16)} ${esc(label)}</div>
    <div class="m-value">${esc(value)}</div>${note ? `<div class="m-note">${esc(note)}</div>` : ''}${bar}</div>`;
}
const humidityText = (h) => (h == null ? '' : h < 30 ? 'جافة' : h < 60 ? 'مريحة' : h < 80 ? 'رطبة' : 'رطبة جداً');

/** «شو نلبس بكرا؟»: the text, the clothes as chips, the figure (tap it) and a day / night switch. */
function wearCard(day, text, night) {
  const w = wearKind(day, night);
  return `<div class="mini wear" data-night="${night}">
    <div class="wear-row">
      <div class="grow">
        <div class="mini-h">${icon('thermo', 18)} شو نلبس بكرا؟</div>
        <p id="wear-text">${esc(text)}</p>
        <div class="wear-items">${wearItems(w).map((x) => `<span>${esc(x)}</span>`).join('')}</div>
      </div>
      ${wearAvatar(w, 96)}
      <div class="wear-dn" role="group" aria-label="ملابس النهار أو الليل">
        <button data-action="wear-day" aria-pressed="${!night}" aria-label="ملابس النهار">${icon('sun', 18)}</button>
        <button data-action="wear-night" aria-pressed="${night}" aria-label="ملابس الليل">${icon('moon', 18)}</button>
      </div>
    </div>
  </div>`;
}

/** "شو نلبس؟", the next prayer's weather and the farming season, as small cards. */
function todayCards(fc, prayer, nowIso) {
  const late = Number(String(nowIso).slice(11, 13)) >= 15;
  const wearDay = late ? fc.days[1] : fc.days[0];
  const wear = clothingAdvice(wearDay);
  const pw = prayerWeather(prayer?.times, fc.hours, nowIso);
  const season = seasonCard(fc.days, nowIso, F.dayName);
  const cards = [];
  // «شو نلبس بكرا؟»: the advice of the day's bulletin when it loads (see loadBulletin), ours until then,
  // with a figure dressed for tomorrow.
  const tomorrow = fc.days[1] ?? fc.days[0];
  const tomorrowWear = clothingAdvice(tomorrow) ?? wear;
  if (tomorrowWear) cards.push(wearCard(tomorrow, tomorrowWear, false));
  if (season) cards.push(`<a class="mini" href="/farming" data-link><div class="mini-h">${icon('leaf', 18)} ${esc(season.title)}</div><p>${esc(season.text)}</p></a>`);
  return cards.length ? `<section class="minis" aria-label="لليوم">${cards.join('')}</section>` : '';
}

// ---------------------------------------------------------------- prayer and sun, side by side

/** Palestine's clock now: its date and the seconds since its midnight, whatever the visitor's zone. */
function palestineNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, secs: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second) };
}
const hmSecs = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 3600 + m * 60; };
const clock12 = (t) => { const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };

/** The next prayer from Palestine's clock: its name and time, and how far we are from the last one. */
function nextPrayer(times) {
  const list = (times ?? []).filter((t) => t.name !== 'الشروق');
  if (!list.length) return null;
  const now = palestineNow().secs;
  const i = list.findIndex((t) => hmSecs(t.time) > now);
  const next = i >= 0 ? list[i] : list[0];
  const prev = i > 0 ? list[i - 1] : list.at(-1);
  const nextS = hmSecs(next.time) + (i >= 0 ? 0 : 86400);
  const prevS = hmSecs(prev.time) - (i > 0 ? 0 : 86400);
  const left = Math.max(0, nextS - now);
  return { next, left, progress: Math.min(1, Math.max(0, 1 - left / Math.max(1, nextS - prevS))) };
}
const hms = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** «الصلاة القادمة» (a ring filling towards the next prayer, the time left ticking) and «الشروق والغروب». */
function prayerSunRow(today, prayer, nowIso) {
  const np = nextPrayer(prayer?.times);
  const ringLen = 2 * Math.PI * 54 * 0.75;
  const night = np && ['المغرب', 'العشاء', 'الفجر'].includes(np.next.name);
  const prayerCard = np ? `<section class="card half prayer-ring" aria-label="الصلاة القادمة">
      <h2>الصلاة القادمة</h2>
      <div class="ring">
        <svg viewBox="0 0 132 132" aria-hidden="true">
          <circle cx="66" cy="66" r="54" class="track" stroke-dasharray="${ringLen.toFixed(1)} 400" transform="rotate(135 66 66)"/>
          <circle cx="66" cy="66" r="54" class="fill" data-len="${ringLen.toFixed(1)}" stroke-dasharray="${(ringLen * np.progress).toFixed(1)} 400" transform="rotate(${(135 + 270 * (1 - np.progress)).toFixed(1)} 66 66)"/>
        </svg>
        <div class="ring-in">${icon(night ? 'moon' : 'sun', 22)}<span class="muted tiny">الوقت المتبقي</span><b class="countdown num" data-next="${esc(np.next.time)}">${hms(np.left)}</b></div>
      </div>
      <div class="muted">${clock12(np.next.time)}</div>
      <div class="bold">صلاة ${esc(np.next.name)}</div>
      <a class="pill-link" href="/prayer" data-link>عرض الكل ${icon('back', 14)}</a>
    </section>` : '';
  const sun = sunDay(today.sunrise, today.sunset, nowIso);
  const p = Math.min(1, Math.max(0, sun?.progress ?? 0));
  const a = Math.PI * p;
  const x = (100 + 84 * Math.cos(a)).toFixed(1);
  const y = (96 - 84 * Math.sin(a)).toFixed(1);
  const sunCard = `<section class="card half sun-card" aria-label="الشروق والغروب">
      <h2>الشروق والغروب</h2>
      <svg class="gold-arc" viewBox="0 0 200 104" aria-hidden="true">
        <defs><linearGradient id="g-arc" x1="0" x2="1"><stop offset="0" stop-color="#F1C75B" stop-opacity=".25"/><stop offset="1" stop-color="#F1C75B"/></linearGradient>
        <radialGradient id="g-sun"><stop offset="0" stop-color="#F1C75B" stop-opacity=".6"/><stop offset="1" stop-color="#F1C75B" stop-opacity="0"/></radialGradient></defs>
        <path d="M184 96 A84 84 0 0 0 16 96" fill="none" stroke="url(#g-arc)" stroke-width="3.5" stroke-linecap="round"/>
        <circle cx="${x}" cy="${y}" r="16" fill="url(#g-sun)"/><circle cx="${x}" cy="${y}" r="6.5" fill="#F1C75B"/>
      </svg>
      <div class="row sun-times"><div class="grow"><div class="muted tiny">الشروق</div><b>${today.sunrise ? clock12(today.sunrise.slice(11, 16)) : '—'}</b></div>
        <div class="end"><div class="muted tiny">الغروب</div><b>${today.sunset ? clock12(today.sunset.slice(11, 16)) : '—'}</b></div></div>
      <hr class="dash">
      <div class="muted tiny">طول فترة النهار</div><b class="day-len">${sun ? esc(sun.length.replace(' س ', 'س ').replace(' د', 'د')) : '—'}</b>
    </section>`;
  return `<div class="duo">${prayerCard}${sunCard}</div>`;
}

/**
 * The coming days as columns (as the app's WeekColumns): each a day half and a night half, the
 * day's weather and high above a curve that runs from each high down to that night's low.
 * Positions are absolute, left to right, with the first day on the right.
 */
function weekColumns(fc) {
  const days = fc.days;
  const cw = 96; const gap = 10; const top = 132; const ch = 150; const H = top + ch + 70;
  const W = days.length * cw + (days.length - 1) * gap;
  const hi = Math.max(...days.map((d) => d.max)); const lo = Math.min(...days.map((d) => d.min));
  const span = Math.max(1, hi - lo);
  const colX = (i) => W - (i + 1) * cw - i * gap;
  const y = (t) => top + ch * 0.12 + ch * 0.76 * ((hi - t) / span);
  const nightCode = days.map((d) => fc.hours.find((h) => h.time.slice(0, 10) === d.date && h.time.slice(11, 13) === '22')?.code ?? d.code);
  const pts = days.flatMap((d, i) => [[colX(i) + cw * 0.75, y(d.max)], [colX(i) + cw * 0.25, y(d.min)]]);
  let line = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]; const [bx, by] = pts[k]; const mx = (ax + bx) / 2;
    line += ` C${mx.toFixed(1)} ${ay.toFixed(1)} ${mx.toFixed(1)} ${by.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const fill = `${line} L${pts.at(-1)[0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`;
  const cols = days.map((d, i) => `<div class="wk-col${i === 0 ? ' today' : ''}" style="left:${colX(i)}px;width:${cw}px;height:${H}px">
      <div class="wk-name">${F.relativeDay(d.date)}</div><div class="wk-date">${F.ltr(`${Number(d.date.slice(8, 10))}/${Number(d.date.slice(5, 7))}`)}</div>
      <div class="wk-halves"><span>${icon('moon', 16)}</span><span>${icon('sun', 16)}</span></div></div>`).join('');
  const labels = days.map((d, i) => `<div class="wk-lbl" style="left:${colX(i) + cw * 0.75 - 26}px;top:${y(d.max) - 64}px">${weatherIcon(d.code, { size: 26, cloudColor: '#fff', sunColor: 'var(--sun)' })}<b>${F.deg(d.max)}</b></div>
      <div class="wk-lbl" style="left:${colX(i) + cw * 0.25 - 26}px;top:${y(d.min) + 12}px"><b>${F.deg(d.min)}</b>${weatherIcon(nightCode[i], { isDay: false, size: 26, cloudColor: '#fff', sunColor: 'var(--sun)' })}</div>`).join('');
  return `<div class="wk-scroll" tabindex="0" aria-label="توقعات الأيام القادمة"><div class="wk-inner" style="width:${W}px;height:${H}px">
      ${cols}
      <svg class="wk-curve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <defs><linearGradient id="wk-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3CCFC4" stop-opacity=".22"/><stop offset="1" stop-color="#3CCFC4" stop-opacity="0"/></linearGradient></defs>
        <path d="${fill}" fill="url(#wk-fill)"/><path d="${line}" fill="none" stroke="#F1C75B" stroke-opacity=".85" stroke-width="2.2" stroke-linecap="round"/>
        ${pts.map(([px, py]) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="9" fill="#fff" fill-opacity=".2"/><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="#fff"/>`).join('')}
      </svg>
      ${labels}
    </div></div>`;
}

/** The sun's path across today's sky, and tonight's moon. */
function skyCard(today, nowIso, withSun = true) {
  const sun = withSun ? sunDay(today.sunrise, today.sunset, nowIso) : null;
  const moon = moonPhase(new Date());
  let sunSvg = '';
  if (sun) {
    // Sunrise on the right (where an Arabic line starts), sunset on the left.
    const p = Math.min(1, Math.max(0, sun.progress));
    const a = Math.PI * p;
    const x = (100 + 90 * Math.cos(a)).toFixed(1);
    const y = (100 - 90 * Math.sin(a)).toFixed(1);
    sunSvg = `<svg class="sun-arc" viewBox="0 0 200 112" aria-hidden="true">
        <path d="M190 100 A90 90 0 0 0 10 100" class="arc"/>
        ${p > 0 ? `<path d="M190 100 A90 90 0 0 0 ${x} ${y}" class="arc done"/>` : ''}
        <line x1="2" y1="100" x2="198" y2="100" class="horizon"/>
        ${sun.up ? `<circle cx="${x}" cy="${y}" r="9" class="sun-dot"/>` : ''}
      </svg>`;
  }
  // Lit side on the right while waxing, on the left while waning.
  const r = 22;
  const right = moon.fraction < 0.5;
  const gibbous = moon.lit > 0.5;
  const rx = (r * Math.abs(Math.cos(2 * Math.PI * moon.fraction))).toFixed(2);
  const lit = moon.lit < 0.02 ? '' : moon.lit > 0.98 ? `<circle cx="30" cy="30" r="${r}" class="moon-lit"/>`
    : `<path class="moon-lit" d="M30 ${30 - r} A${r} ${r} 0 0 ${right ? 1 : 0} 30 ${30 + r} A${rx} ${r} 0 0 ${right ? (gibbous ? 1 : 0) : (gibbous ? 0 : 1)} 30 ${30 - r}Z"/>`;
  return `<section class="card sky-card" aria-label="الشمس والقمر">
      <div class="sun-part">
        ${sunSvg}
        ${withSun ? `<div class="row small"><span>${icon('sun', 16)} الشروق ${today.sunrise ? F.clock(today.sunrise) : '—'}</span><span class="grow"></span><span>الغروب ${today.sunset ? F.clock(today.sunset) : '—'}</span></div>` : ''}
        ${sun ? `<div class="tiny muted center">طول النهار ${esc(sun.length)}</div>` : ''}
      </div>
      <div class="moon-part">
        <svg viewBox="0 0 60 60" width="64" height="64" aria-hidden="true"><circle cx="30" cy="30" r="${r}" class="moon-dark"/>${lit}</svg>
        <div><div class="bold">${esc(moon.name)}</div><div class="tiny muted">مضاء ${F.ltr(`${Math.round(moon.lit * 100)}%`)} · عمر القمر ${Math.round(moon.age)} يوماً</div></div>
      </div>
    </section>`;
}

/** The moon tonight, as a tile beside the air quality (as the app's MoonTile). */
function moonTile() {
  const moon = moonPhase(new Date());
  const r = 22;
  const right = moon.fraction < 0.5;
  const gibbous = moon.lit > 0.5;
  const rx = (r * Math.abs(Math.cos(2 * Math.PI * moon.fraction))).toFixed(2);
  const lit = moon.lit < 0.02 ? '' : moon.lit > 0.98 ? `<circle cx="30" cy="30" r="${r}" class="moon-lit"/>`
    : `<path class="moon-lit" d="M30 ${30 - r} A${r} ${r} 0 0 ${right ? 1 : 0} 30 ${30 + r} A${rx} ${r} 0 0 ${right ? (gibbous ? 1 : 0) : (gibbous ? 0 : 1)} 30 ${30 - r}Z"/>`;
  return `<div class="tile metric moon-tile"><span class="m-emblem" aria-hidden="true">${icon('moon', 92)}</span>
    <div class="label">${icon('moon', 16)} القمر</div>
    <div class="moon-row"><svg viewBox="0 0 60 60" width="46" height="46" aria-hidden="true"><circle cx="30" cy="30" r="${r}" class="moon-dark"/>${lit}</svg>
      <div><div class="m-note">${esc(moon.name)}</div><div class="tiny muted">مضاء ${F.ltr(`${Math.round(moon.lit * 100)}%`)}</div></div></div>
    <div class="tiny muted">عمر القمر ${Math.round(moon.age)} يوماً</div></div>`;
}

/** The home sections the person can move or hide, in their default order. */
const HOME_SECTIONS = [
  ['hours', 'الساعات القادمة'],
  ['today', 'شو نلبس والصلاة والموسم'],
  ['bulletin', 'النشرة الجوية'],
  ['roads', 'أحوال الطرق'],
  ['sky', 'الصلاة والشروق والغروب'],
  ['details', 'الرطوبة والأشعة والهواء والقمر'],
  ['activities', 'أنشطتي وصحتي'],
  ['week', 'توقعات 14 يوماً'],
  // Named anew when they moved below the 14 days, so an order saved before takes the new place.
  ['tiles', 'خرائط الطقس وصور الأقمار'],
  ['reports', 'أخبار الطقس'],
];
const HOME_NAMES = Object.fromEntries(HOME_SECTIONS);

/** Scrolls the «أنشطتي» chips so the chosen one is in sight (from where they were, if given). */
function showChosenChip(box, prev) {
  const row = box?.querySelector('.act-chips');
  if (!row) return;
  if (prev != null) row.scrollLeft = prev;
  const chip = row.querySelector('[aria-selected="true"]');
  if (!chip) return;
  const r = row.getBoundingClientRect(), c = chip.getBoundingClientRect();
  if (c.left < r.left) row.scrollLeft -= r.left - c.left + 8;
  else if (c.right > r.right) row.scrollLeft += c.right - r.right + 8;
}

// «أنشطتي» and «صحتي»: the chosen activity or health index over the day's five parts, today or tomorrow.
const LEVEL_MARK = ['✕', '!', '✓', '✓'];
const RISK_MARK = ['✓', '!', '!', '✕'];
function activitiesCard(fc, air, nowIso, tomorrow = false) {
  const health = settings.lifeTab === 'health';
  const list = health ? HEALTH : ACTIVITIES;
  const saved = health ? settings.healthKind : settings.activity;
  const kind = list.some(([k]) => k === saved) ? saved : list[0][0];
  const date = (tomorrow ? fc.days[1] : fc.days[0])?.date;
  if (!date) return '';
  const src = { hours: fc.hours, imsWindows: fc.imsWindows, air: air?.hourly };
  const periods = ratingDay(src, kind, date, tomorrow ? null : nowIso);
  const line = ratingLine(periods, health);
  // Health risks read the other way round: low is green.
  const cls = (lv) => (health ? ['lv3', 'lv1', 'lv0', 'lv0 lvmax'][lv] : `lv${lv}`);
  return `<div class="row"><div class="seg life-tabs" role="tablist" aria-label="حياتك والطقس">
        <button role="tab" data-action="life-tab" data-t="act" aria-selected="${!health}" aria-pressed="${!health}">أنشطتي</button>
        <button role="tab" data-action="life-tab" data-t="health" aria-selected="${health}" aria-pressed="${health}">صحتي</button>
      </div><span class="grow"></span>
      <div class="seg" role="group" aria-label="اليوم">
        <button data-action="act-day" data-t="0" aria-pressed="${!tomorrow}">اليوم</button>
        <button data-action="act-day" data-t="1" aria-pressed="${tomorrow}">غداً</button>
      </div></div>
    <div class="act-chips" role="tablist" aria-label="${health ? 'الحالة' : 'النشاط'}">${list.map(([k, name]) => `<button role="tab" class="act-chip" data-action="act" data-k="${k}" aria-selected="${k === kind}">${name}</button>`).join('')}</div>
    <div class="act-periods">${periods.map((p) => `<div class="act-p${p.past ? ' past' : ''}" title="${esc(p.why)}">
      <span class="muted tiny">${p.label}</span>
      <span class="act-mark ${p.past || p.level == null ? 'lvx' : cls(p.level)}" aria-hidden="true">${p.past || p.level == null ? '–' : (health ? RISK_MARK : LEVEL_MARK)[p.level]}</span>
      <span class="tiny">${p.past ? 'مضى' : p.level == null ? '—' : (health ? RISKS : ACT_LEVELS)[p.level]}</span>
    </div>`).join('')}</div>
    ${line ? `<p class="small act-line">${esc(line)}</p>` : ''}
    ${health ? '<p class="tiny muted act-line">إرشادات عامة من الطقس، وليست بديلاً عن استشارة الطبيب.</p>' : ''}`;
}

/** The saved order, with any section added since appended at its default place. */
function homeOrder() {
  const saved = (settings.homeOrder ?? []).filter((id) => HOME_NAMES[id]);
  const out = [...saved];
  HOME_SECTIONS.forEach(([id], i) => {
    if (!out.includes(id)) out.splice(Math.min(i, out.length), 0, id);
  });
  return out;
}

function homeBody(fc, air, prayer) {
  const aqi = air?.aqi;
  const c = fc.current;
  const nowKey = (c.time ?? '').slice(0, 13);
  let nowIdx = fc.hours.findIndex((h) => h.time.slice(0, 13) >= nowKey);
  if (nowIdx < 0) nowIdx = 0;
  const today = fc.days[0] ?? {};
  const lo = Math.min(...fc.days.map((d) => d.min));
  const hi = Math.max(...fc.days.map((d) => d.max));
  const span = Math.max(1, hi - lo);

  // The next 24 hours, with the new day's name just before its 12 at night.
  const hours = fc.hours.slice(nowIdx, nowIdx + 24).map((h, i) => `${i > 0 && h.time.slice(11, 13) === '00' ? `<div class="hour-day" aria-label="${F.dayName(h.time.slice(0, 10))}"><span>${F.dayName(h.time.slice(0, 10))}</span></div>` : ''}
    <div class="hour ${i === 0 ? 'now' : ''}">
      <span>${i === 0 ? 'الآن' : F.hourLabel(h.time)}</span>
      ${weatherIcon(h.code, { isDay: h.isDay, size: 22, cloudColor: i === 0 ? '#fff' : 'var(--muted)' })}
      <span class="t">${F.deg(h.temp)}</span>
      ${h.precipProb >= 20 ? `<span class="p">${h.precipProb}%</span>` : ''}
    </div>`).join('');

  // Today's bar carries a dot at the temperature right now.
  const nowDot = (d) => {
    const t = Math.min(d.max, Math.max(d.min, c.temp));
    return `<i class="now-dot" style="inset-inline-start:${((t - lo) / span) * 100}%"></i>`;
  };
  const days = fc.days.map((d, i) => `
    <div class="day">
      <span class="name">${F.relativeDay(d.date)}<small class="dm">${F.ltr(`${Number(d.date.slice(8, 10))}/${Number(d.date.slice(5, 7))}`)}</small></span>
      ${weatherIcon(d.code, { size: 22 })}
      <span class="prob">${d.precipProbMax >= 10 ? `${d.precipProbMax}%` : ''}</span>
      <span class="muted">${F.deg(d.min)}</span>
      <div class="range" aria-hidden="true"><span style="inset-inline-start:${((d.min - lo) / span) * 100}%;inset-inline-end:${((hi - d.max) / span) * 100}%"></span>${i === 0 && c.temp != null ? nowDot(d) : ''}</div>
      <span class="bold">${F.deg(d.max)}</span>
    </div>`).join('');

  const nowIso = c.time;
  const nc = rainNowcast(fc.minutely, nowIso);
  const peak = nc ? Math.max(1, ...nc.steps.map((s) => s.precip)) : 1;
  const nowcast = nc ? `
    <section class="card nowcast ${nc.kind}" aria-label="المطر خلال الساعتين القادمتين">
      <div class="row">${icon('drop', 20)}<strong class="grow">${esc(nc.text)}</strong></div>
      <div class="nc-bars" aria-hidden="true">${nc.steps.map((s) => `<span style="height:${Math.max(6, Math.round((s.precip / peak) * 100))}%" class="${s.precip >= 0.1 ? 'wet' : ''}"></span>`).join('')}</div>
      <div class="row tiny muted"><span class="grow">الآن</span><span>بعد ساعتين</span></div>
    </section>` : '';

  // Rain most models agree on (the nowcast speaks for the next two hours).
  const ot = nc ? null : outlookText(fc.rainOutlook, nowIso);
  const outlook = ot ? `
    <section class="card nowcast outlook" aria-label="المطر المتوقع">
      <div class="row">${icon('drop', 20)}<strong class="grow">${esc(ot.title)}</strong></div>
      <div class="small">${esc(ot.detail)}</div>
      <div class="row"><span class="ol-conf ${ot.confidence}">${esc(ot.chance)}</span></div>
    </section>` : '';

  // The UV index now (nothing at night), with the day's highest beside it when it differs.
  const uvNow = c.uv ?? today.uvMax;
  const uvNote = uvNow == null ? '' : `${F.uvText(uvNow)}${today.uvMax != null && Math.round(today.uvMax) !== Math.round(uvNow) ? ` · العظمى اليوم ${F.round(today.uvMax)}` : ''}`;
  const sections = {
    hours: `<section aria-labelledby="h-hours">
      <div class="row"><h2 id="h-hours" class="grow">الساعات القادمة</h2><a class="link-btn" href="/hourly" data-link>التفاصيل</a></div>
      <div class="hours" tabindex="0" aria-label="توقعات الساعات القادمة">${hours}</div>
    </section>`,
    today: todayCards(fc, prayer, nowIso),
    tiles: `<section class="tiles2" aria-label="خرائط الطقس وصور الأقمار">
      <a class="htile tile-maps" href="/weather-maps" data-link>
        <span class="tile-art" aria-hidden="true"></span>
        <strong>خرائط الطقس</strong>
        <span class="tile-sub">توقعات · قياسات</span>
        <span class="tile-go">${icon('expand', 14)}</span>
      </a>
      <a class="htile tile-sat" id="sat-tile" href="/satellite" data-link>
        <span class="tile-live">مباشر</span>
        <strong>صور الأقمار</strong>
        <span class="tile-sub">سحب · غبار · ضباب</span>
        <span class="tile-go">${icon('expand', 14)}</span>
      </a>
    </section>`,
    reports: '<section class="card news-home" id="news-home" aria-labelledby="h-news" hidden></section>',
    bulletin: '<section class="card bulletin" id="bulletin" aria-labelledby="h-bulletin" hidden></section>',
    roads: '<section class="card roads-home" id="roads-home" aria-label="أحوال الطرق" hidden></section>',
    sky: prayerSunRow(today, prayer, nowIso),
    details: `<section class="grid2 grid3 metrics" aria-label="تفاصيل">
      ${metric('drop', 'الرطوبة', c.humidity != null ? `${c.humidity}%` : '—', humidityText(c.humidity), c.humidity != null ? c.humidity / 100 : null, false)}
      ${metric('sun', 'الأشعة فوق البنفسجية', F.round(uvNow), uvNote, uvNow != null ? uvNow / 11 : null, true)}
      ${moonTile()}
      ${metric('wind', 'جودة الهواء', aqi != null ? String(aqi) : '—', aqi != null ? F.aqiText(aqi) : '', aqi != null ? aqi / 100 : null, true)}
    </section>`,
    activities: `<section class="card activities" id="activities" aria-label="أنشطتي وصحتي">${activitiesCard(fc, air, nowIso)}</section>`,
    week: `<section aria-labelledby="h-week">
      <div class="row"><h2 id="h-week" class="grow">توقعات ${fc.days.length} يوماً</h2>
        <div class="wk-toggle" role="group" aria-label="طريقة العرض">
          <button data-action="week-cols" aria-pressed="${settings.weekColumns}" aria-label="أعمدة"><svg viewBox="0 0 18 18" width="18" height="18"><rect x="1" y="1" width="6.5" height="16" rx="2"/><rect x="10.5" y="1" width="6.5" height="16" rx="2"/></svg></button>
          <button data-action="week-list" aria-pressed="${!settings.weekColumns}" aria-label="قائمة"><svg viewBox="0 0 18 18" width="18" height="18"><rect x="1" y="1" width="16" height="6.5" rx="2"/><rect x="1" y="10.5" width="16" height="6.5" rx="2"/></svg></button>
        </div></div>
      ${settings.weekColumns ? weekColumns(fc) : `<div class="card flush list" style="margin-top:8px">${days}</div>`}</section>`,
  };
  const hidden = new Set(settings.homeHidden);

  return `
    <section class="hero" data-sky="${skyKind(fc, nowIso)}" aria-label="الطقس الآن">
      <div class="sky" aria-hidden="true"></div>
      <div class="row">
        <div class="grow">
          <div class="temp">${F.deg(c.temp)}</div>
          <div class="cond">${F.weatherText(c.code)}</div>
          <div class="meta"><span>العظمى ${F.deg(today.max)}</span> · <span>الصغرى ${F.deg(today.min)}</span> · <span>الإحساس ${F.deg(c.apparent)}</span></div>
        </div>
        ${weatherIcon(c.code, { isDay: c.isDay, size: 104, cloudColor: '#fff', sunColor: 'var(--sun)' })}
      </div>
      <div class="chips">
        <div class="chip">${icon('drop', 16)} مطر ${fc.hours[nowIdx]?.precipProb ?? 0}%</div>
        <div class="chip">${icon('wind', 16)} ${F.wind(c.wind)} ${F.windDir(c.windDir)}</div>
      </div>
      <p class="hero-summary">${esc(summarize(fc, nowIso))}</p>
    </section>
${dustCard(air)}
${nowcast}
    <section class="card nowcast radar" id="radar-card" hidden aria-live="polite" aria-label="المطر على الرادار"></section>
${outlook}
    <section class="card rn-home" id="rain-home" hidden aria-label="كميات الأمطار"></section>
    <section class="card rn-home" id="history-home" hidden aria-label="هذا اليوم عبر السنين"></section>
    <section class="card rn-home" id="seasons-home" hidden aria-label="المواسم الشعبية"></section>
    <section class="card rn-home" id="solar-home" hidden aria-label="الطاقة الشمسية"></section>
    <section class="card rn-home" id="well-home" hidden aria-label="بئري"></section>
    <section class="card rn-home" id="sea-home" hidden aria-label="البحر"></section>
${homeOrder().filter((id) => !hidden.has(id)).map((id) => sections[id]).join('\n')}
    <div class="center"><button class="link-btn" data-action="customize">${icon('edit', 16)} تخصيص الرئيسية</button></div>
    <section class="card customize" id="customize" hidden aria-label="تخصيص الرئيسية"></section>
`;
}

/** The ordering editor: ↑ / ↓ to move a section, a switch to show or hide it. */
function customizeBody() {
  const order = homeOrder();
  const hidden = new Set(settings.homeHidden);
  return `<div class="row"><h2 class="grow">تخصيص الرئيسية</h2><button class="link-btn" data-action="customize-reset">الترتيب الأصلي</button><button class="link-btn" data-action="customize">تم</button></div>
    <p class="tiny muted" style="margin:0 0 6px">رتّب أقسام الصفحة الرئيسية كما تحب، وأخفِ ما لا تحتاجه.</p>
    ${order.map((id, i) => `<div class="cz-row">
      <span class="grow ${hidden.has(id) ? 'muted' : 'bold'}">${esc(HOME_NAMES[id])}</span>
      <button class="icon-btn sm" data-action="move" data-id="${id}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="نقل ${esc(HOME_NAMES[id])} للأعلى">↑</button>
      <button class="icon-btn sm" data-action="move" data-id="${id}" data-d="1" ${i === order.length - 1 ? 'disabled' : ''} aria-label="نقل ${esc(HOME_NAMES[id])} للأسفل">↓</button>
      <button class="switch" role="switch" aria-checked="${!hidden.has(id)}" data-action="toggle-section" data-id="${id}" aria-label="إظهار ${esc(HOME_NAMES[id])}"></button>
    </div>`).join('')}`;
}

/** A short roads summary for the home page: counts and the closed checkpoints. */
async function loadRoadsHome(box, cancelled) {
  if (!box) return;
  try {
    const r = await api('/api/roads');
    if (cancelled() || !r.data?.sources?.some((s) => s.ok)) return;
    const all = r.data.checkpoints ?? [];
    const count = (...s) => all.filter((c) => s.includes(c.status)).length;
    const closed = all.filter((c) => c.status === 'closed').slice(0, 4).map((c) => c.name);
    box.innerHTML = `<div class="row"><h2 class="grow">${icon('road', 20)} أحوال الطرق</h2><a class="link-btn" href="/roads" data-link>كل الحواجز</a></div>
      <div class="rh-counts">
        <span class="rh open"><b class="num">${count('open')}</b> سالك</span>
        <span class="rh busy"><b class="num">${count('busy', 'crisis')}</b> أزمة</span>
        <span class="rh closed"><b class="num">${count('closed')}</b> مغلق</span>
      </div>
      ${closed.length ? `<p class="small muted" style="margin:6px 0 0">مغلق الآن: ${closed.map(esc).join('، ')}</p>` : ''}`;
    box.hidden = false;
  } catch { /* the section just stays hidden */ }
}

function swapWear(btn, night) {
  const card = btn.closest('.mini.wear');
  if (!card || !lastForecast) return;
  const text = card.querySelector('#wear-text')?.textContent ?? '';
  const day = lastForecast.days[1] ?? lastForecast.days[0];
  card.outerHTML = wearCard(day, text, night);
}
let lastForecast = null;

async function home(el, ctx, cancelled) {
  const city = ctx.city;
  const subtitle = (elev) => [city.kind === 'gps' ? 'موقعك الحالي' : null, city.region ? null : city.area, elev, F.arabicDate()].filter(Boolean).join(' · ');
  el.innerHTML = `<div class="page">
    ${header(city.name, null, {
      logo: true,
      actions: `
                <a class="icon-btn" id="bell" href="/alerts" data-link aria-label="التنبيهات">${icon('bell')}</a>
                <button class="icon-btn" data-action="share" aria-label="مشاركة الطقس كصورة">${icon('share')}</button>
                <button hidden data-ptr data-action="retry" aria-label="تحديث"></button>
                <a class="icon-btn" href="/cities" data-link aria-label="تغيير المدينة">${icon('search')}</a>`,
    })}
    <div class="subtitle home-sub">${esc(subtitle(null))}</div>
    ${city.kind === 'gps' && !city.confirmed ? `<div class="place-check" id="place-check" role="group" aria-label="تأكيد المكان">
      <span>هل أنت في <b>${esc(city.name.replace(/^قرب /, ''))}</b>؟</span>
      <button class="chip on" data-action="place-yes">نعم</button>
      <button class="chip" data-action="place-no">لا، اختر مكاني</button>
    </div>` : ''}
    <div id="slot"></div>
  </div>`;
  const slot = el.querySelector('#slot');
  let last = null;
  let editing = false;
  let actTomorrow = false;
  const redrawLife = () => {
    const box = slot.querySelector('#activities');
    if (!box || !last) return;
    // The chips keep where they were scrolled to, and the chosen one stays in sight.
    const prev = box.querySelector('.act-chips')?.scrollLeft ?? 0;
    box.innerHTML = activitiesCard(last[0].data, last[1]?.data, last[0].data.current.time, actTomorrow);
    showChosenChip(box, prev);
  };
  // Rain on its way to this place (asked only while the weather is unsettled), shown in the hero's sentence.
  let watch = null;
  // «رسالة المتنبئ الجوي» takes the hero's sentence while it is today's message.
  let forecaster = null;
  const showWatch = () => {
    const line = el.querySelector('.hero-summary');
    if (line && last) {
      const w = rainWatchText(watch);
      line.textContent = forecaster ? (w ? `${forecaster} ${w}` : forecaster) : summarize(last[0].data, last[0].data.current.time, w);
      line.classList.toggle('from-forecaster', !!forecaster);
    }
    const card = el.querySelector('#radar-card');
    if (card) {
      const html = radarCard(watch);
      card.hidden = !html;
      card.innerHTML = html;
    }
    // Rain the radar sees coming here speaks louder than the models' guess.
    const ol = el.querySelector('.outlook');
    if (ol) ol.hidden = wet(watch);
  };
  const askWatch = async () => {
    if (!last || !isUnsettled(last[0].data, last[0].data.current.time)) { watch = null; return; }
    try {
      watch = (await api(`/api/nowcast?${ctx.placeQuery()}`)).data;
      if (!cancelled()) showWatch();
    } catch { /* no reading: the forecast's sentence stays */ }
  };
  const draw = () => {
    const [fc, air, prayer] = last;
    lastForecast = fc.data;
    const y = window.scrollY;
    const sky = skyKind(fc.data, fc.data.current.time);
    document.documentElement.dataset.sky = sky;
    settings.sky = sky;
    const SKY_HEX = { day: '#1F74B0', night: '#16304F', dusk: '#A44F27', cloudy: '#4A6476', fog: '#5E707B', rain: '#2E4A60', storm: '#213042', snow: '#4B6E8C' };
    document.getElementById('theme-color')?.setAttribute('content', SKY_HEX[sky] ?? '#1F74B0');
    slot.innerHTML = staleBanner(fc) + `<div class="page" style="max-width:none">${homeBody(fc.data, air?.data, prayer?.data)}</div>`;
    showWatch();
    showChosenChip(slot.querySelector('#activities'));
    loadBulletin(slot.querySelector('#bulletin'), cancelled);
    loadRoadsHome(slot.querySelector('#roads-home'), cancelled);
    loadRainHome(slot.querySelector('#rain-home'), cancelled);
    loadHistoryHome(slot.querySelector('#history-home'), ctx, cancelled);
    loadSeasonsHome(slot.querySelector('#seasons-home'), ctx, cancelled);
    loadSolarHome(slot.querySelector('#solar-home'), ctx, cancelled);
    loadWellHome(slot.querySelector('#well-home'), ctx, cancelled);
    loadSeaHome(slot.querySelector('#sea-home'), ctx, cancelled);
    api('/api/forecaster').then((r) => {
      if (cancelled() || !r.data.fresh || I18N.isEn) return; // the message is Arabic; English keeps ours
      forecaster = r.data.text;
      showWatch();
    }).catch(() => {});
    markBell(el.querySelector('#bell'), cancelled);
    loadNewsHome(slot.querySelector('#news-home'), cancelled);
    loadSatTile(slot.querySelector('#sat-tile'), cancelled);
    if (editing) {
      const box = slot.querySelector('#customize');
      box.innerHTML = customizeBody();
      box.hidden = false;
      window.scrollTo(0, y);
    }
  };
  const run = async () => {
    // A refresh (pulled down) keeps the page as it is until the new data comes.
    if (!last) slot.innerHTML = spinner;
    try {
      const [fc, air, prayer] = await Promise.all([
        api(`/api/forecast?${ctx.placeQuery(undefined, 3)}`),
        api(`/api/air?${ctx.placeQuery()}`).catch(() => null),
        api(`/api/prayer?${ctx.placeQuery()}`).catch(() => null),
      ]);
      if (cancelled()) return;
      const sub = el.querySelector('.subtitle');
      if (sub) sub.textContent = subtitle(F.elevation(fc.data.elevation));
      // Remember it so the selected village / GPS row on the cities page can show it too.
      if (!city.region && fc.data.elevation != null && city.elevation !== fc.data.elevation) ctx.setPlace({ ...city, elevation: fc.data.elevation }, { go: false });
      last = [fc, air, prayer];
      draw();
      askWatch();
    } catch {
      if (!cancelled() && !last) slot.innerHTML = errorBox();
    }
  };
  run();
  // The next prayer's time left ticks every second; at zero the page redraws for the next one.
  const tick = setInterval(() => {
    const cd = el.querySelector('.countdown');
    if (!cd || !last) return;
    const np = nextPrayer(last[2]?.data?.times);
    if (!np) return;
    if (np.next.time !== cd.dataset.next) { draw(); return; }
    cd.textContent = hms(np.left);
    const fillEl = el.querySelector('.prayer-ring .fill');
    if (fillEl) {
      const len = Number(fillEl.dataset.len);
      fillEl.setAttribute('stroke-dasharray', `${(len * np.progress).toFixed(1)} 400`);
      fillEl.setAttribute('transform', `rotate(${(135 + 270 * (1 - np.progress)).toFixed(1)} 66 66)`);
    }
  }, 1000);
  const off = actions(el, {
    retry: run,
    // Remembered for this spot too, so the next location here is not asked about again.
    'place-yes': () => {
      ctx.setPlace(ctx.saveFix(ctx.city, ctx.city), { go: false });
      el.querySelector('#place-check')?.remove();
    },
    // The cities page then asks for the right place, and remembers it for this spot.
    'place-no': () => ctx.navigate('/cities?fix=1'),
    // The figure waves back when tapped; the switch dresses it for the day or the night.
    wave: (t) => {
      t.classList.remove('hello');
      void t.getBoundingClientRect();
      t.classList.add('hello');
    },
    act: (t) => {
      if (settings.lifeTab === 'health') settings.healthKind = t.dataset.k; else settings.activity = t.dataset.k;
      redrawLife();
    },
    'act-day': (t) => { actTomorrow = t.dataset.t === '1'; redrawLife(); },
    'life-tab': (t) => { settings.lifeTab = t.dataset.t; redrawLife(); },
    'week-cols': () => { settings.weekColumns = true; if (last) draw(); },
    'week-list': () => { settings.weekColumns = false; if (last) draw(); },
    'wear-day': (t) => swapWear(t, false),
    'wear-night': (t) => swapWear(t, true),
    share: async () => {
      if (!last) return;
      const { openShare } = await import('./share.js');
      openShare(city.name, last[0].data);
    },
    customize: () => {
      editing = !editing;
      if (!last) return;
      draw();
      if (editing) slot.querySelector('#customize').scrollIntoView({ block: 'nearest' });
    },
    move: (t) => {
      const order = homeOrder();
      const i = order.indexOf(t.dataset.id);
      const j = i + Number(t.dataset.d);
      if (i < 0 || j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      settings.homeOrder = order;
      draw();
      slot.querySelector(`[data-action="move"][data-id="${t.dataset.id}"][data-d="${t.dataset.d}"]:not([disabled])`)?.focus();
    },
    'toggle-section': (t) => {
      const hidden = new Set(settings.homeHidden);
      if (hidden.has(t.dataset.id)) hidden.delete(t.dataset.id); else hidden.add(t.dataset.id);
      settings.homeHidden = [...hidden];
      draw();
      slot.querySelector(`[data-action="toggle-section"][data-id="${t.dataset.id}"]`)?.focus();
    },
    'customize-reset': () => {
      settings.homeOrder = null;
      settings.homeHidden = [];
      draw();
    },
  });
  // The radar has a new picture every five minutes.
  const watchTick = setInterval(askWatch, 5 * 60_000);
  return () => { clearInterval(tick); clearInterval(watchTick); off(); };
}

// ---------------------------------------------------------------- rain on its way (the radar)

const wet = (r) => r && (r.state === 'now' || r.state === 'soon');

/** The radar's reading for this place and the cities around it; empty when no rain is near. */
function radarCard(w) {
  if (!w?.at || Date.now() - Date.parse(w.at) > 30 * 60_000) return '';
  const near = (w.nearby ?? []).filter(wet).sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0));
  if (!wet(w) && !near.length) return '';
  const title = rainWatchText(w) ?? 'أمطار على الرادار قريبة من منطقتك';
  const move = w.motion ? `قادمة من ${w.motion.from}${w.motion.speed >= 5 ? ` بسرعة نحو ${F.wind(w.motion.speed)}` : ''} · ` : '';
  const when = (r) => (r.state === 'now' ? 'تمطر الآن' : r.minutes <= 30 ? arrivalWords(r).replace('خلال نحو ', 'بعد ') : `نحو ${localClock(r.eta)}`);
  return `
    <div class="row">${icon('drop', 20)}<strong class="grow">${esc(title)}</strong></div>
    <div class="small muted">${esc(move)}من صور الرادار · تتحدّث كل 5 دقائق</div>
    ${near.length ? `<div class="radar-eta">${near.map((r) => `<span><b>${esc(r.name)}</b> ${esc(when(r))}${r.weak ? ' · احتمال ضعيف' : ''}</span>`).join('')}</div>` : ''}`;
}

// ---------------------------------------------------------------- hourly

async function hourly(el, ctx, cancelled) {
  const city = ctx.city;
  el.innerHTML = `<div class="page">${header('تفاصيل الطقس', city.name, { back: true })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  let fc = null;
  let day = 0;
  const draw = () => {
    const days = fc.days.slice(0, 4);
    const date = days[day]?.date;
    const hours = fc.hours.filter((h) => h.time.startsWith(date));
    slot.innerHTML = `<div class="page" style="max-width:none">
      <div class="pills even" role="tablist">${days.map((d, i) =>
        `<button class="pill" role="tab" data-action="day" data-i="${i}" aria-selected="${i === day}">${F.relativeDay(d.date)}</button>`).join('')}</div>
      <section class="card">
        <h2>احتمال الأمطار</h2>
        <div class="bars" role="img" aria-label="احتمال الأمطار لكل ساعة">${hours.map((h) => `<span style="height:${Math.max(2, h.precipProb)}%" title="${F.hourLabel(h.time)}: ${h.precipProb}%"></span>`).join('')}</div>
        <div class="bar-axis"><span>12 ص</span><span>6 ص</span><span>12 م</span><span>6 م</span><span>11 م</span></div>
      </section>
      <section class="card flush list">${hours.map((h) => `
        <div class="hrow">
          <span class="muted" style="width:52px">${F.hourLabel(h.time)}</span>
          ${weatherIcon(h.code, { isDay: h.isDay, size: 20 })}
          <span class="grow muted small">${F.weatherText(h.code)}</span>
          <span class="muted tiny">${F.wind(h.wind)}</span>
          <span class="tiny" style="color:var(--blue);width:36px">${h.precipProb}%</span>
          <span class="bold" style="width:36px">${F.deg(h.temp)}</span>
        </div>`).join('')}</section>
    </div>`;
  };
  const run = async () => {
    fc = await load(slot, `/api/forecast?${ctx.placeQuery(undefined, 3)}`, () => '', cancelled);
    if (fc) draw();
  };
  run();
  return actions(el, { day: (t) => { day = Number(t.dataset.i); draw(); }, retry: run });
}

// ---------------------------------------------------------------- cities

async function cities(el, ctx, cancelled) {
  // Correcting a located place: the next place picked is where the person really is.
  const fixing = new URLSearchParams(location.search).has('fix') && ctx.city.kind === 'gps' ? ctx.city : null;
  const choose = (p) => {
    if (!fixing) { ctx.setPlace(p); return; }
    ctx.setPlace(ctx.saveFix(fixing, p));
  };
  let query = '';
  let region = null;
  let favorites = new Set(settings.favorites);
  let now = {};
  let msg = '';
  let found = [];        // villages / towns from the search service
  let searching = false;
  let searchTimer = null;

  el.innerHTML = `<div class="page">
    ${header('المدن والقرى')}
    <label class="search">${icon('search', 20)}<span class="sr-only">ابحث عن مدينة أو قرية</span>
      <input id="q" type="search" placeholder="ابحث عن مدينة أو بلدة أو قرية" autocomplete="off"></label>
    ${fixing ? `<div class="notice" role="note">ابحث عن اسم قريتك أو حيّك واختره، أو اختر مدينتك من القائمة. سنتذكّر اختيارك في المرة القادمة التي نحدّد فيها موقعك هنا.</div>` : `<button class="locate" data-action="locate">${icon('locate', 20)} استخدم موقعي الدقيق</button>`}
    <div id="msg" role="status" class="small"></div>
    <div id="current"></div>
    <div id="found"></div>
    <div class="pills" id="regions"></div>
    <div id="list" class="city-list"></div>
  </div>`;

  const placeRow = (p, i, current) => `<div class="city ${current ? 'current' : ''}">
      <button class="pick" data-action="pickPlace" data-i="${i}">
        <span class="bold" style="font-size:16px">${p.kind === 'gps' ? `<span class="gps-badge" aria-hidden="true">${icon('locate', 15)}</span> ` : ''}${esc(p.name)}</span>
        <span class="muted tiny">${esc([ctx.gpsLabel(p), p.area, F.elevation(p.elevation)].filter(Boolean).join(' · '))}</span>
      </button>
    </div>`;

  const draw = () => {
    const m = el.querySelector('#msg');
    m.textContent = msg;
    m.style.color = msg.startsWith('جارٍ') ? 'var(--muted)' : 'var(--red)';
    const cur = ctx.city.region ? null : ctx.city;
    el.querySelector('#current').innerHTML = cur
      ? `<div class="subtitle" style="margin-bottom:6px">الموقع المختار</div>${placeRow(cur, -1, true)}` : '';
    el.querySelector('#found').innerHTML = query.length >= 2
      ? `<div class="subtitle" style="margin-bottom:6px">قرى وبلدات</div>${searching ? spinner
        : found.length ? `<div class="city-list">${found.map((p, i) => placeRow(p, i, false)).join('')}</div>`
          : '<div class="muted small">لا توجد قرى بهذا الاسم</div>'}` : '';
    el.querySelector('#regions').innerHTML =
      pill('الكل', 'data-action="region" data-r=""', region == null) +
      Object.entries(ctx.regions).map(([k, v]) => pill(v, `data-action="region" data-r="${k}"`, region === k)).join('');
    const list = ctx.cities
      .filter((c) => !region || c.region === region)
      .filter((c) => !query || c.name.includes(query))
      .sort((a, b) => favorites.has(b.id) - favorites.has(a.id));
    el.querySelector('#list').innerHTML = list.length ? list.map((c) => {
      const n = now[c.id];
      const fav = favorites.has(c.id);
      return `<div class="city ${c.id === ctx.city.id ? 'current' : ''}">
        <button class="pick" data-action="pick" data-id="${c.id}">
          <span class="bold" style="font-size:16px">${esc(c.name)}</span>
          <span class="muted tiny">${esc([ctx.regions[c.region], n ? F.weatherText(n.code) : null, F.elevation(n?.elevation)].filter(Boolean).join(' · '))}</span>
        </button>
        <button class="icon-btn star" style="background:none" data-action="fav" data-id="${c.id}" aria-pressed="${fav}" aria-label="${fav ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}: ${esc(c.name)}">${fav ? starFilled() : icon('star', 20)}</button>
        <span class="t">${n ? F.deg(n.temp) : '—'}</span>
      </div>`;
    }).join('') : '<div class="empty">لا توجد نتائج — جرّب اسماً آخر</div>';
  };
  draw();
  el.querySelector('#q').addEventListener('input', (e) => {
    query = e.target.value.trim();
    clearTimeout(searchTimer);
    found = [];
    searching = query.length >= 2;
    draw();
    if (!searching) return;
    const q = query;
    searchTimer = setTimeout(async () => {
      try {
        const r = await api(`/api/search?q=${encodeURIComponent(q)}`);
        if (cancelled() || q !== query) return;
        found = r.data.map((p) => ({ ...p, id: `p${p.lat}_${p.lon}`, kind: 'village', area: p.area || `قرب ${ctx.nearestCity(p.lat, p.lon).name}` }));
      } catch { found = []; }
      searching = false;
      if (!cancelled() && q === query) draw();
    }, 350);
  });
  api('/api/now').then((r) => { if (!cancelled()) { now = r.data; draw(); } }).catch(() => {});

  return actions(el, {
    region: (t) => { region = t.dataset.r || null; draw(); },
    pick: (t) => {
      const c = fixing && ctx.cities.find((x) => x.id === t.dataset.id);
      if (c) choose({ name: c.name, area: null, lat: c.lat, lon: c.lon });
      else ctx.setCity(t.dataset.id);
    },
    pickPlace: (t) => {
      const i = Number(t.dataset.i);
      if (i < 0) ctx.navigate('/');
      else if (found[i]) choose(found[i]);
    },
    fav: (t) => {
      const id = t.dataset.id;
      favorites.has(id) ? favorites.delete(id) : favorites.add(id);
      settings.favorites = [...favorites];
      draw();
    },
    locate: async () => {
      msg = 'جارٍ تحديد موقعك…'; draw();
      try {
        const p = await ctx.locate();
        if (!cancelled()) ctx.setPlace(p);
      } catch (e) {
        if (!cancelled()) { msg = e.message; draw(); }
      }
    },
  });
}


// ---------------------------------------------------------------- farming

// The same colours as the app's FarmingScreen (Suitability).
const SUIT = {
  great: ['ممتاز', '#3FCF8A', '#0B3B24'],
  ok: ['جيد', 'rgba(63, 207, 138, 0.22)', '#fff'],
  rainy: ['ماطر', 'rgba(174, 215, 255, 0.24)', '#fff'],
  harsh: ['غير مناسب', 'rgba(255, 159, 144, 0.26)', '#fff'],
};
function suitability(d) {
  if (d.precipProbMax >= 50) return 'rainy';
  if (d.max >= 36 || d.windMax >= 40) return 'harsh';
  if (d.precipProbMax < 25 && d.windMax < 25 && d.max >= 12 && d.max <= 32) return 'great';
  return 'ok';
}
const ALERT_TYPES = {
  rain: ['مطر', 'قبل وصول المنخفضات'],
  frost: ['صقيع', 'لحماية المزروعات ليلاً'],
  heat: ['حر', 'حرارة فوق 35°'],
  wind: ['رياح وغبار', 'رياح قوية'],
  quake: ['زلازل', 'هزات بقوة 3 فأكثر'],
  early: ['إنذار مبكر', 'إنذارات عاجلة قبل الحالات الخطرة'],
  general: ['عام', 'أخبار وتنويهات عامة'],
};
/** The daily notifications, as in the app (same names, same times). */
const DAILY = {
  morning: ['الملخص الصباحي', 'كل يوم نحو الساعة 7 صباحاً'],
  rainSoon: ['المطر قادم', 'قبل نزوله بدقائق، لمكانك المختار'],
  prayer: ['أوقات الصلاة', 'قبل كل صلاة بربع ساعة'],
  currency: ['أسعار العملات', 'الدولار والدينار مقابل الشيكل، كل يوم الساعة 9 صباحاً'],
};
export const PRAYERS = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'];

const toggleRow = (action, k, on, label, hint) => `
      <div class="toggle-row"><div class="grow"><div class="bold small">${label}</div><div class="muted tiny">${hint}</div></div>
        <button class="switch" role="switch" data-action="${action}" data-k="${k}" aria-checked="${on}" aria-label="${label}"></button></div>`;

/** The prayers to be told of: one chip each, under the prayer switch. */
export const prayerChips = () => `<div class="prayer-chips" role="group" aria-label="الصلوات">${PRAYERS.map((n) =>
  `<button type="button" class="pill" data-action="pray" data-name="${n}" aria-pressed="${settings.prayerChosen.includes(n)}">${n}</button>`).join('')}</div>`;

/** One daily notification's switch, for the prayer and currency pages too. */
export const dailyToggle = (k) => {
  const [label, hint] = DAILY[k];
  const blocked = !('Notification' in window);
  return `<section class="card flush list">${toggleRow('daily', k, settings[k] && settings.notify && !blocked, `تنبيه ${label}`, blocked ? 'المتصفح لا يدعم الإشعارات' : `${hint} — ما دام الموقع مفتوحاً`)}
    ${k === 'prayer' && settings.prayer ? prayerChips() : ''}</section>`;
};

/** Switches a daily notification; turning one on asks the browser for permission when needed. */
export async function setDaily(k) {
  const on = !(settings[k] && settings.notify);
  if (on && (!settings.notify || Notification.permission !== 'granted')) {
    settings.notify = (await Notification.requestPermission()) === 'granted';
    if (!settings.notify) return;
  }
  settings[k] = on;
}

export function togglePrayer(name) {
  const chosen = settings.prayerChosen;
  settings.prayerChosen = chosen.includes(name) ? chosen.filter((n) => n !== name) : PRAYERS.filter((n) => n === name || chosen.includes(n));
}

function alertSettings() {
  const supported = 'Notification' in window;
  return `<section class="card flush list">
    <div class="toggle-row"><div class="grow"><h2>إشعارات المتصفح</h2><div class="muted tiny">${supported ? 'تصلك التنبيهات الجديدة ما دامت الصفحة مفتوحة' : 'المتصفح لا يدعم الإشعارات'}</div></div>
      <button class="switch" role="switch" data-action="notify" aria-checked="${settings.notify && supported && Notification.permission === 'granted'}" aria-label="إشعارات المتصفح" ${supported ? '' : 'disabled'}></button></div>
    ${Object.entries(DAILY).map(([k, [label, hint]]) => toggleRow('opt', k, settings[k], label, hint) + (k === 'prayer' && settings.prayer ? prayerChips() : '')).join('')}
    ${Object.entries(ALERT_TYPES).map(([k, [label, hint]]) => toggleRow('type', k, settings.alertOn(k), label, hint)).join('')}
  </section>`;
}

async function farming(el, ctx, cancelled) {
  const city = ctx.city;
  el.innerHTML = `<div class="page">${header('الزراعة', city.name, { back: true })}<div id="farm-card"></div><div id="slot"></div>
    <a class="card notif-link" href="/notifications" data-link><span class="badge">${icon('bell')}</span><span class="grow"><span class="bold">الإشعارات</span><span class="muted tiny" style="display:block">المطر والصقيع والحر والملخص اليومي وأوقات الصلاة</span></span>${icon('forward', 20)}</a></div>`;
  farmCard(el.querySelector('#farm-card'), cancelled);
  const slot = el.querySelector('#slot');
  const run = () => load(slot, `/api/forecast?${ctx.placeQuery(undefined, 3)}`, (fc) => {
    const days = fc.days;
    const rain = days.slice(1).find((d) => d.precipProbMax >= 60);
    const frost = days.find((d) => d.min <= 3);
    return `<div class="page" style="max-width:none">
      ${rain || frost ? `<div class="notice">${icon('bell', 24)}<div>
        ${rain ? `<div class="bold">أمطار متوقعة ${F.relativeDay(rain.date)}</div><div class="small">احتمال ${rain.precipProbMax}% — أنجز أعمالك الحقلية وغطِّ المحاصيل قبلها.</div>` : ''}
        ${frost ? `<div class="bold">خطر صقيع ${F.relativeDay(frost.date)}</div><div class="small">الصغرى ${F.deg(frost.min)} — احمِ الشتلات والمزروعات الحساسة.</div>` : ''}
      </div></div>` : ''}
      <section class="card">
        <h2>ملاءمة الأيام للعمل في الأرض</h2>
        <div class="muted tiny">الأعمال الحقلية: مطر قليل ورياح هادئة وحرارة معتدلة</div>
        <div class="suit">${days.slice(0, 5).map((d) => {
          const kind = suitability(d);
          const [label, bg, fg] = SUIT[kind];
          return `<div class="s-${kind}" style="background:${bg};color:${fg}">${F.relativeDay(d.date)}<b>${label}</b></div>`;
        }).join('')}</div>
      </section>
      <div class="grid2" id="fieldwork">
        <div class="tile"><div class="label">الري</div><div class="value" style="font-size:15px">…</div></div>
        <div class="tile"><div class="label">الرش والمبيدات</div><div class="value" style="font-size:15px">…</div></div>
      </div>
    </div>`;
  }, cancelled).then(() => fieldwork(el.querySelector('#fieldwork'), ctx, cancelled));
  run();
  return actions(el, { retry: run });
}

/** «الزراعة»'s watering and spraying tiles: the same reckoning as «مزرعتي» (the past week's rain and the soil too). */
async function fieldwork(box, ctx, cancelled) {
  if (!box) return;
  try {
    const r = await api(`/api/fieldwork?${ctx.placeQuery()}`);
    if (cancelled()) return;
    box.innerHTML = r.data.work.filter((w) => w.key === 'water' || w.key === 'spray').map((w) => `<div class="tile">
      <div class="row"><div class="label grow">${w.key === 'water' ? 'الري' : 'الرش والمبيدات'}</div>${tag(w.status, w.pill)}</div>
      <div class="value" style="font-size:15px">${esc(w.headline)}</div><div class="muted tiny">${esc(w.when)}</div></div>`).join('');
  } catch { box.hidden = true; }
}

/** Every notification switch on one page of its own. */
function notifications(el) {
  el.innerHTML = `<div class="page">${header('الإشعارات', 'اختر ما يصلك من تنبيهات', { back: true })}<div id="settings">${alertSettings()}</div></div>`;
  const redrawSettings = () => { el.querySelector('#settings').innerHTML = alertSettings(); };
  return actions(el, {
    type: (t) => { settings.setAlertOn(t.dataset.k, !settings.alertOn(t.dataset.k)); redrawSettings(); },
    opt: (t) => { settings[t.dataset.k] = !settings[t.dataset.k]; redrawSettings(); },
    pray: (t) => { togglePrayer(t.dataset.name); redrawSettings(); },
    notify: async () => {
      if (settings.notify && Notification.permission === 'granted') settings.notify = false;
      else settings.notify = (await Notification.requestPermission()) === 'granted';
      redrawSettings();
    },
  });
}

// ---------------------------------------------------------------- more

function more(el) {
  const items = [
    ['/farming', 'leaf', 'الزراعة'],
    ['/rain', 'drop', 'كميات الأمطار'],
    ['/solar', 'sun', 'الطاقة الشمسية: إنتاج ألواحك'],
    ['/seasons', 'calendar', 'المواسم الشعبية: المربعانية والسعود'],
    ['/well', 'drop', 'بئري: حصاد مياه الأمطار'],
    ['/bees', 'leaf', 'النحّال: طيران النحل وفحص الخلايا والمراعي'],
    ['/sea', 'sea', 'البحر: الموج والرياح وحرارة الماء'],
    ['/history', 'calendar', 'هذا اليوم عبر السنين: المعدل والأرقام القياسية'],
    ['/hourly', 'clock', 'تفاصيل اليوم ساعة بساعة'],
    ['/prayer', 'moon', 'أوقات الصلاة والقبلة'],
    ['/alerts', 'bell', 'التنبيهات السابقة'],
    ['/reports', 'news', 'التقارير اليومية'],
    ['/stations', 'thermo', 'محطات الطقس'],
    ['/currency', 'coins', 'أسعار العملات'],
    ['/directory', 'book', 'دليل فلسطين: مطاعم، محلات، وزارات'],
    ['/welcome', 'star', 'تعرّف على طقس الوطن', true],
    ['/about', 'info', 'عن التطبيق والشركة المطوّرة'],
  ];
  el.innerHTML = `<div class="page">${header('المزيد')}
    <nav class="menu">${items.map(([href, ic, label, page]) =>
    `<a href="${href}" ${page ? '' : 'data-link'}><span class="badge">${icon(ic)}</span><span class="grow">${label}</span>${icon('forward', 20)}</a>`).join('')}</nav>
    ${settingsGroups()}
    <a class="dev-line" href="/about" data-link><img src="/nexera.png" width="34" height="34" alt=""><span>تطوير <b>NexEra</b> · حلول الذكاء الاصطناعي والتدريب</span></a>
</div>`;
  return actions(el, {
    shareApp: async () => {
      const data = { title: 'طقس الوطن', text: 'طقس كل مدينة وقرية في فلسطين', url: APP_URL };
      try {
        if (navigator.share) { await navigator.share(data); return; }
        await navigator.clipboard.writeText(APP_URL);
        el.querySelector('[data-action="shareApp"] .set-val').textContent = 'نُسخ الرابط';
      } catch { /* cancelled */ }
    },
  });
}

// ---------------------------------------------------------------- settings

const APP_URL = 'https://palestine-weather.vercel.app';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=ps.weather';

/** One row of a settings group: an icon, the name, its current value and an arrow. */
const setRow = ({ href, action, ic, label, value = '', ext = false, page = false }) => {
  const inner = `<span class="set-ic">${icon(ic, 22)}</span><span class="grow set-label">${label}</span>${value ? `<span class="set-val">${value}</span>` : '<span class="set-val"></span>'}${icon('forward', 18)}`;
  if (action) return `<button class="set-row" data-action="${action}">${inner}</button>`;
  return `<a class="set-row" href="${href}" ${ext ? 'target="_blank" rel="noopener"' : page ? '' : 'data-link'}>${inner}</a>`;
};

/** «المزيد»'s settings: notifications, favourite places and units; then contact, share, rate and privacy. */
function settingsGroups() {
  const on = settings.notify && 'Notification' in window && Notification.permission === 'granted';
  const unitsNow = `${F.ltr(F.units.temp === 'f' ? '°F' : '°C')} · ${F.windUnit()}`;
  return `<section class="set-group" aria-label="الإعدادات">
      ${setRow({ href: '/notifications', ic: 'bell', label: 'الإشعارات', value: on ? '<b class="set-on">فعّالة</b>' : 'متوقفة' })}
      ${setRow({ href: '/favorites', ic: 'star', label: 'مواقعي المفضلة', value: F.ltr(String(settings.favorites.length)) })}
      ${setRow({ href: '/units', ic: 'thermo', label: 'وحدات القياس', value: unitsNow })}
      ${setRow({ href: '/language', ic: 'globe', label: 'لغة التطبيق', value: I18N.isEn ? 'English' : '<span data-raw>العربية</span>' })}
    </section>
    <section class="set-group" aria-label="التطبيق">
      ${setRow({ href: `${WHATSAPP}?text=${encodeURIComponent('مرحباً، بخصوص تطبيق طقس الوطن:')}`, ic: 'phone', label: 'اتصل بنا', ext: true })}
      ${setRow({ action: 'shareApp', ic: 'share', label: 'مشاركة التطبيق' })}
      ${setRow({ href: PLAY_URL, ic: 'star', label: 'تقييم التطبيق', ext: true })}
      ${setRow({ href: '/privacy.html', ic: 'info', label: 'الخصوصية والأمان', page: true })}
    </section>`;
}

/** A row of choices: the chosen one white, as a segmented control. */
const segment = (kind, choices) => `<div class="seg-ctl" role="radiogroup">${Object.entries(choices).map(([k, v]) =>
  `<button role="radio" data-action="unit" data-kind="${kind}" data-v="${k}" aria-checked="${F.units[kind] === k}">${esc(v)}</button>`).join('')}</div>`;

/** «وحدات القياس»: temperature, rain and wind units. */
function unitsPage(el) {
  const draw = () => {
    el.innerHTML = `<div class="page">${header('وحدات القياس', 'تُطبّق على كل الصفحات', { back: true })}
      <section class="card units-card">
        <div class="unit-h">${icon('thermo', 20)} درجة الحرارة</div>${segment('temp', { c: '\u2066°C\u2069', f: '\u2066°F\u2069' })}
        <div class="unit-h">${icon('drop', 20)} الهطول</div>${segment('rain', F.RAIN_UNITS)}
        <div class="unit-h">${icon('wind', 20)} سرعة الرياح</div>${segment('wind', F.WIND_UNITS)}
      </section></div>`;
  };
  draw();
  return actions(el, { unit: (t) => { F.setUnit(t.dataset.kind, t.dataset.v); draw(); } });
}

/** «لغة التطبيق»: Arabic or English; the page reloads in the chosen language. */
function languagePage(el) {
  const row = (v, label) => `<button class="set-row" role="radio" data-action="lang" data-v="${v}" aria-checked="${I18N.lang === v}">
      <span class="grow set-label" data-raw>${label}</span>${I18N.lang === v ? `<b class="set-on">${icon('check', 20)}</b>` : ''}</button>`;
  el.innerHTML = `<div class="page">${header('لغة التطبيق', 'ستُعرض الواجهة بالإنجليزية. أسماء الأماكن والأخبار تبقى كما هي', { back: true })}
    <section class="set-group" role="radiogroup">${row('ar', 'العربية')}${row('en', 'English')}</section></div>`;
  return actions(el, { lang: (t) => { if (t.dataset.v !== I18N.lang) I18N.setLang(t.dataset.v); } });
}

/** «مواقعي المفضلة»: the starred cities, first on the cities page; tap one to open it, the star to remove it. */
function favoritesPage(el, ctx) {
  const draw = () => {
    const favs = settings.favorites.map((id) => ctx.cities.find((c) => c.id === id)).filter(Boolean);
    el.innerHTML = `<div class="page">${header('مواقعي المفضلة', 'تظهر أولاً في قائمة المدن', { back: true })}
      <div class="city-list">${favs.length ? favs.map((c) => `<div class="city">
        <button class="pick" data-action="pick" data-id="${c.id}"><span class="bold" style="font-size:16px">${esc(c.name)}</span><span class="muted tiny">${esc(ctx.regions[c.region] ?? '')}</span></button>
        <button class="icon-btn star" style="background:none" data-action="unfav" data-id="${c.id}" aria-pressed="true" aria-label="إزالة ${esc(c.name)} من المفضلة">${starFilled()}</button>
      </div>`).join('') : '<div class="empty">لا مواقع مفضلة بعد</div>'}</div>
      <a class="locate" href="/cities" data-link>${icon('plus', 20)} أضف من قائمة المدن (اضغط النجمة)</a></div>`;
  };
  draw();
  return actions(el, {
    pick: (t) => { const c = ctx.cities.find((x) => x.id === t.dataset.id); if (c) ctx.setPlace(c); },
    unfav: (t) => { settings.favorites = settings.favorites.filter((id) => id !== t.dataset.id); draw(); },
  });
}

// ---------------------------------------------------------------- about

const FACEBOOK = 'https://www.facebook.com/share/1Ju1vF2hbD/';
const WHATSAPP = 'https://wa.me/970569104040';
const WATAN_FACEBOOK = 'https://www.facebook.com/share/1CU1Tt9VAc/';

/** About the app, and the company that builds it. */
function about(el) {
  el.innerHTML = `<div class="page">${header('عن التطبيق', '', { back: true })}
    <section class="card ab-card"><img class="ab-app" src="/logo.svg" width="96" height="73" alt="">
      <div class="ab-h">طقس الوطن</div>
      <div class="muted small">الإصدار 1.0</div>
      <p>طقس كل مدينة وقرية في فلسطين: توقعات 14 يوماً، صور الأقمار، أحوال الطرق، وتنبيهات المطر والصقيع.</p>
      <div class="ab-btns"><a class="ab-btn main" href="${WATAN_FACEBOOK}" target="_blank" rel="noopener">صفحة طقس الوطن على فيسبوك</a></div>
    </section>
    <section class="card ab-card"><div class="muted small">الشركة المطوّرة</div>
      <img class="ab-logo" src="/nexera.png" width="150" height="150" alt="NexEra">
      <div class="ab-h" dir="ltr">NexEra</div>
      <p>حلول الذكاء الاصطناعي والتدريب</p>
      <div class="ab-btns">
        <a class="ab-btn main" href="${FACEBOOK}" target="_blank" rel="noopener">صفحتنا على فيسبوك</a>
        <a class="ab-btn" href="${WHATSAPP}" target="_blank" rel="noopener">اتصل بنا على واتساب</a>
      </div>
    </section>
    <div class="center"><a class="link-btn" href="/privacy">سياسة الخصوصية</a></div>
  </div>`;
}

// ---------------------------------------------------------------- prayer

/** The prayer page as a picture to share: the next prayer, then the other times and the qibla. */
function prayerShare(d, city, now) {
  const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const prayers = d.times.filter((t) => t.name !== 'الشروق');
  const next = prayers.find((t) => mins(t.time) > now) ?? prayers[0];
  return {
    kind: 'أوقات الصلاة', title: city.name, sub: `${F.arabicDate()} · ${d.hijri}`,
    headline: `${next.name} ${F.clock(next.time)}`,
    tiles: [...d.times.filter((t) => t.name !== next.name).map((t) => ({ label: t.name, value: F.clock(t.time) })),
      ...(d.qibla != null ? [{ label: 'القبلة', value: `${Math.round(d.qibla)}°` }] : [])],
    text: `الصلاة القادمة: ${next.name}`, footer: 'أوقات الصلاة لكل بلدة', colors: SHARE.night, path: 'prayer',
    message: `أوقات الصلاة في ${city.name} اليوم: ${d.times.map((t) => `${t.name} ${F.clock(t.time)}`).join(' · ')} — طقس الوطن`,
  };
}

async function prayer(el, ctx, cancelled) {
  const city = ctx.city;
  el.innerHTML = `<div class="page">${header('أوقات الصلاة', `${city.name} · ${F.arabicDate()}`, { back: true, actions: shareButton() })}<div id="slot"></div><div id="qibla"></div><div id="notify">${dailyToggle('prayer')}</div></div>`;
  const redraw = () => { el.querySelector('#notify').innerHTML = dailyToggle('prayer'); };
  const slot = el.querySelector('#slot');
  const nowHm = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit', hour12: false });
  const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

  let data = null;
  const view = (d) => {
    const now = mins(nowHm());
    const prayers = d.times.filter((t) => t.name !== 'الشروق');
    const next = prayers.find((t) => mins(t.time) > now) ?? prayers[0];
    let until = mins(next.time) - now;
    if (until < 0) until += 1440;
    return `<div class="page" style="max-width:none">
      <section class="next-prayer" aria-live="polite">
        <div class="small" style="opacity:.85">${esc(d.hijri)}</div>
        <div>الصلاة القادمة</div>
        <div class="big">${esc(next.name)} · ${F.clock(next.time)}</div>
        <div class="until">بعد ${Math.floor(until / 60)} ساعة و ${until % 60} دقيقة</div>
      </section>
      <section class="card flush list">${d.times.map((t) => {
        const isNext = t.name === next.name;
        const past = mins(t.time) <= now && !isNext;
        return `<div class="prow ${isNext ? 'next' : ''} ${past ? 'past' : ''}"><span class="dot"></span><span class="grow">${esc(t.name)}</span><span>${F.clock(t.time)}</span></div>`;
      }).join('')}</section>
    </div>`;
  };
  // The compass sits outside the slot, so the 30-second redraw of the times leaves it turning.
  let unQibla = null;
  const run = async () => {
    data = await load(slot, `/api/prayer?${ctx.placeQuery()}`, view, cancelled);
    if (data && !unQibla && !cancelled()) unQibla = mountQibla(el.querySelector('#qibla'), data.qibla);
  };
  run();
  // Refresh the countdown every 30 s without refetching.
  const timer = setInterval(() => { if (data && !cancelled()) slot.innerHTML = view(data); }, 30_000);
  const off = actions(el, {
    retry: run,
    daily: async (t) => { await setDaily(t.dataset.k); redraw(); },
    pray: (t) => { togglePrayer(t.dataset.name); redraw(); },
    'page-share': () => data && openPageShare(prayerShare(data, city, mins(nowHm()))),
  });
  return () => { clearInterval(timer); off(); unQibla?.(); };
}

// ---------------------------------------------------------------- alerts

const ALERT_STYLE = {
  rain: ['drop', 'var(--blue-tint)', 'var(--blue-ink)'],
  frost: ['moon', '#E4F1F5', '#1C5566'],
  heat: ['thermo', '#FBE7DF', '#8C2F12'],
  wind: ['wind', '#F3ECDD', '#6A4B12'],
  quake: ['wave', '#F1E6F3', '#5E2A6B'],
};
const LEVELS = { info: ['للعلم', '#EEF1EE', '#3A4A40'], warn: ['تحذير', 'var(--amber-tint)', 'var(--amber-ink)'], high: ['خطر', '#FFD9D2', '#8C1D0E'] };

async function alerts(el, ctx, cancelled) {
  let filter = null;
  let all = [];
  el.innerHTML = `<div class="page">${header(ctx.liveAlerts ? 'التنبيهات' : 'التنبيهات السابقة', ctx.liveAlerts ? 'التنبيهات الحالية والقادمة لكل فلسطين' : 'آخر 30 يوماً لكل فلسطين', { back: true })}<div class="pills" id="f"></div><div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  const draw = () => {
    el.querySelector('#f').innerHTML = pill('الكل', 'data-action="f" data-k=""', filter == null) +
      Object.entries(ALERT_TYPES).map(([k, [label]]) => pill(label, `data-action="f" data-k="${k}"`, filter === k)).join('');
    const list = all.filter((a) => !filter || a.type === filter);
    if (!list.length) { slot.innerHTML = `<div class="empty">${ctx.liveAlerts ? 'لا توجد تنبيهات حالياً لأي مدينة.' : 'لا توجد تنبيهات. يفحص الخادم التوقعات والزلازل كل 3 ساعات ويسجّل التنبيهات هنا.'}</div>`; return; }
    let last = '';
    slot.innerHTML = `<div class="page" style="max-width:none;gap:10px">${list.map((a) => {
      const d = new Date(a.time);
      const label = F.arabicDate(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' }));
      const head = label !== last ? `<div class="date-head">${esc(label)}</div>` : '';
      last = label;
      const [ic, bg, fg] = ALERT_STYLE[a.type] ?? ALERT_STYLE.rain;
      const [lv, lbg, lfg] = LEVELS[a.level] ?? LEVELS.info;
      return `${head}<article class="alert">
        <div class="ic" style="background:${bg};color:${fg}">${icon(ic)}</div>
        <div class="grow" style="display:flex;flex-direction:column;gap:2px">
          <div class="row"><span class="bold grow">${esc(a.title)}</span><span class="muted tiny">${d.toLocaleTimeString('ar', { timeZone: 'Asia/Hebron', hour: 'numeric', minute: '2-digit' })}</span></div>
          <div class="muted small">${esc(a.body)}</div>
          <span class="level" style="background:${lbg};color:${lfg}">${lv}</span>
        </div>
      </article>`;
    }).join('')}</div>`;
  };
  const run = async () => {
    slot.innerHTML = spinner;
    try {
      const r = await api('/api/alerts');
      all = r.data;
      if (cancelled()) return;
      settings.alertsSeenAt = Date.now();
      draw();
      // When the list was last read, so the watch is visible (as in the app).
      const at = new Date(r.fetchedAt ?? Date.now()).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' });
      slot.insertAdjacentHTML('afterbegin', `<div class="row tiny muted" style="margin-bottom:8px"><span class="grow">آخر تحديث ${F.ltr(at)}</span><button class="link-btn" data-action="retry">حدّث الآن</button></div>`);
    } catch { if (!cancelled()) slot.innerHTML = errorBox(); }
  };
  run();
  return actions(el, { f: (t) => { filter = t.dataset.k || null; draw(); }, retry: run });
}

// ---------------------------------------------------------------- طقس الوطن (p-weather.ps)


/** The detailed bulletin card on the home page; stays hidden if the source can't be read. */
async function loadBulletin(box, cancelled) {
  if (!box) return;
  try {
    const { data } = await api('/api/bulletin');
    if (cancelled()) return;
    if (data.wear && !I18N.isEn) { // the bulletin's own words are Arabic; English keeps ours
      const w = document.getElementById('wear-text');
      if (w) w.textContent = data.wear;
    }
    // Days that are over go away, even from a copy cached before midnight.
    const today = F.todayIso();
    const iso = (s) => {
      const ymd = String(s ?? '').match(/(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})/);
      if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
      const m = String(s ?? '').match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
      return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
    };
    const days = data.days.filter((d) => !iso(d.day) || iso(d.day) >= today);
    if (!days.length) return;
    const [first, ...rest] = days;
    const day = (d) => `<div class="b-day">${d.day ? `<div class="b-label">${esc(d.day)}</div>` : ''}<p>${esc(d.text).replace(/\n/g, '<br>')}</p></div>`;
    box.innerHTML = `
      <h2 id="h-bulletin">النشرة التفصيلية</h2>
      ${day(first)}
      ${rest.length ? `<details><summary>الأيام القادمة (${rest.length})</summary>${rest.map(day).join('')}</details>` : ''}`;
    box.hidden = false;
  } catch { /* the home page works without it */ }
}

/** A dot on the home page's bell when there are alerts newer than the last look at them. */
async function markBell(bell, cancelled) {
  if (!bell) return;
  try {
    const list = (await api('/api/alerts')).data ?? [];
    if (cancelled() || !list.some((a) => a.time > settings.alertsSeenAt)) return;
    bell.classList.add('has-new');
    bell.setAttribute('aria-label', 'التنبيهات، فيها جديد');
  } catch { /* the bell still opens the alerts */ }
}

/** The two newest reports on the home page, as picture cards. */
async function loadNewsHome(box, cancelled) {
  if (!box) return;
  try {
    const r = await api('/api/reports');
    const items = (r.data ?? []).slice(0, 2);
    if (cancelled() || !items.length) return;
    box.innerHTML = `<div class="row"><h2 id="h-news" class="grow">أخبار الطقس</h2><a class="link-btn" href="/reports" data-link>كل التقارير</a></div>
      ${items.map((n) => `<a class="news-card" href="/report?id=${n.id}" data-link>
        ${n.image ? `<img src="${esc(n.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-drop>` : ''}
        <span class="news-text"><strong>${esc(n.title)}</strong>${n.date ? `<span class="tiny muted">${esc(F.arabicDate(n.date))}</span>` : ''}</span>
      </a>`).join('')}`;
    box.hidden = false;
  } catch { /* the home page works without it */ }
}

/** The satellite tile on the home page shows the newest picture. */
async function loadSatTile(tile, cancelled) {
  if (!tile) return;
  try {
    const r = await api('/api/satellite');
    const l = r.data?.layers?.find((x) => x.id === 'natural');
    if (cancelled() || !l) return;
    tile.style.backgroundImage = `linear-gradient(rgba(8,18,30,.15), rgba(8,18,30,.72)), url("${l.thumb}")`;
  } catch { /* the tile still opens the pictures */ }
}

/** Live satellite pictures: one layer at a time over the region, a picker for the others, and the last two hours in motion. */
async function satellite(el, ctx, cancelled) {
  el.innerHTML = `<div class="sat-view"><div class="sat-stage" id="sat-stage">${spinner}</div></div>`;
  const stage = el.querySelector('#sat-stage');
  let data = null;
  let current = new URLSearchParams(location.search).get('layer') ?? 'clouds';
  let picking = false;
  let playing = false;
  let frame = 0;
  let timer = null;
  let loadId = 0;
  const city = ctx.city;
  const layer = () => data.layers.find((x) => x.id === current) ?? data.layers[0];
  const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' });
  const stop = () => { clearInterval(timer); timer = null; playing = false; loadId++; };

  /** Show one of the pictures and its time, without redrawing the page. */
  const show = (i) => {
    frame = i;
    const img = stage.querySelector('#sat-img');
    if (img) img.src = layer().frames[i];
    const t = stage.querySelector('#sat-clock');
    if (t) t.textContent = clock(data.times[i]);
    stage.querySelectorAll('.sat-dots i').forEach((d, k) => d.classList.toggle('on', k <= i));
  };

  const draw = () => {
    const l = layer();
    const [w, s, e, n] = data.bbox;
    // Where the chosen place falls on the picture.
    const x = city ? ((city.lon - w) / (e - w)) * 100 : null;
    const y = city ? ((n - city.lat) / (n - s)) * 100 : null;
    const day = new Date(data.times[frame]).toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
    stage.innerHTML = `<div class="sat-frame">
        <img id="sat-img" src="${esc(l.frames[frame])}" alt="${esc(l.title)}" referrerpolicy="no-referrer">
        ${x != null && x > 0 && x < 100 && y > 0 && y < 100 ? `<span class="sat-pin" style="left:${x}%;top:${y}%" title="${esc(city.name)}"></span>` : ''}
      </div>
      <div class="sat-top"><a class="icon-btn" href="/" data-link aria-label="إغلاق">✕</a><h1>${esc(l.title)}</h1><span style="width:44px"></span></div>
      <div class="sat-bottom">
        <button class="icon-btn sat-big" data-action="pick" aria-label="اختر الصورة">${icon('layers', 22)}</button>
        <button class="icon-btn sat-big" data-action="play" id="sat-play" aria-label="${playing ? 'إيقاف' : 'تشغيل حركة آخر ساعتين'}">${icon(playing ? 'pause' : 'play', 22)}</button>
        <div class="sat-time"><b id="sat-clock">${F.ltr(clock(data.times[frame]))}</b> ${esc(F.arabicDate(day))}
          <div class="sat-dots" aria-hidden="true">${data.times.map((_, k) => `<i class="${k <= frame ? 'on' : ''}"></i>`).join('')}</div>
          <div class="tiny" id="sat-hint">${esc(l.hint)}</div></div>
      </div>
      ${picking ? `<div class="sat-sheet" role="dialog" aria-label="اختر الصورة">
        <div class="row"><h2 class="grow">اختر الصورة</h2><button class="icon-btn sm" data-action="pick" aria-label="إغلاق">✕</button></div>
        <div class="sat-grid">${data.layers.map((o) => `<button class="sat-opt" data-action="layer" data-id="${o.id}" aria-pressed="${o.id === l.id}">
          <img src="${esc(o.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${esc(o.title)}</span></button>`).join('')}</div>
      </div>` : ''}`;
  };

  /** Fetch the two hours' pictures first, so the motion runs smoothly, then loop over them. */
  const play = async () => {
    const id = ++loadId;
    playing = true;
    draw();
    const hint = stage.querySelector('#sat-hint');
    let done = 0;
    await Promise.all(layer().frames.map((src) => new Promise((ok) => {
      const im = new Image();
      im.referrerPolicy = 'no-referrer';
      im.onload = im.onerror = () => { done++; if (id === loadId && hint) hint.textContent = `جارٍ تحميل الصور ${done} من ${data.times.length}`; ok(); };
      im.src = src;
    })));
    if (id !== loadId || cancelled()) return;
    if (hint) hint.textContent = 'حركة السحب في آخر ساعتين';
    let i = 0;
    show(0);
    // The newest picture stays a little longer before the loop starts again.
    timer = setInterval(() => {
      i = (i + 1) % (data.times.length + 2);
      show(Math.min(i, data.times.length - 1));
    }, 550);
  };

  try {
    const r = await api('/api/satellite');
    if (cancelled()) return undefined;
    data = r.data;
    frame = data.times.length - 1;
    draw();
  } catch {
    if (!cancelled()) stage.innerHTML = errorBox();
  }
  const off = actions(el, {
    pick: () => { picking = !picking; draw(); },
    play: () => { if (playing) { stop(); frame = data.times.length - 1; draw(); } else play(); },
    layer: (t) => { stop(); current = t.dataset.id; picking = false; frame = data.times.length - 1; history.replaceState(null, '', `/satellite?layer=${current}`); draw(); },
    retry: () => location.reload(),
  });
  return () => { stop(); off(); };
}

async function reports(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('التقارير اليومية', 'تقارير الطقس والمناخ', { back: true })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  const run = () => load(slot, '/api/reports', (items) => `<div class="page" style="max-width:none;gap:10px">
      <div class="reports">${items.map((r) => `
        <a class="report" href="/report?id=${r.id}" data-link>
          ${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-drop>` : ''}
          <div class="report-body">
            <div class="title">${esc(r.title)}</div>
            ${r.excerpt ? `<div class="muted small">${esc(r.excerpt)}</div>` : ''}
            <div class="muted tiny">${esc([r.tag, r.date ? F.arabicDate(r.date) : null].filter(Boolean).join(' · '))}</div>
          </div>
        </a>`).join('')}</div>
    </div>`, cancelled);
  run();
  return actions(el, { retry: run });
}

/** One report, read in full inside the site. */
async function report(el, ctx, cancelled) {
  const id = Number(new URLSearchParams(location.search).get('id'));
  el.innerHTML = `<div class="page">${header('تقرير', '', { back: '/reports' })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  if (!Number.isInteger(id) || id <= 0) { slot.innerHTML = '<div class="empty">التقرير غير موجود</div>'; return; }
  const run = () => load(slot, `/api/report?id=${id}`, (a) => `<article class="card article">
      <h1 class="article-title">${esc(a.title)}</h1>
      <div class="muted tiny">${esc([a.tag, a.date ? F.arabicDate(a.date) : null].filter(Boolean).join(' · '))}</div>
      ${a.image ? `<img class="article-hero" src="${esc(a.image)}" alt="" referrerpolicy="no-referrer">` : ''}
      <div class="article-body">${a.html}</div>
    </article>`, cancelled).then((a) => { if (a) document.title = `${a.title} — طقس الوطن`; });
  run();
  return actions(el, { retry: run });
}

const fmt1 = (v) => (v == null ? '—' : F.ltr((Math.round(v * 10) / 10).toString()));
const clockOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' }) : '');

async function stations(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('محطات الطقس', 'قراءات مباشرة من محطات الرصد', {
    back: true, actions: '<button hidden data-ptr data-action="retry" aria-label="تحديث"></button>',
  })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  const card = (s) => {
    const n = s.now;
    if (!n) {
      return `<article class="card station"><h2>${esc(s.name)}</h2>
        ${s.sticker ? `<img class="wc-sticker" src="${esc(s.sticker)}" alt="قراءات ${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="muted small">تعذّر جلب قراءات المحطة الآن.</div>'}
      </article>`;
    }
    const u = n.units;
    const old = n.updated && Date.now() - Date.parse(n.updated) > 3 * 3600000;
    return `<article class="card station${old ? ' old' : ''}">
      <div class="row"><h2 class="grow">${esc(s.name)}</h2><span class="muted tiny">${n.updated ? esc(F.ago(Date.parse(n.updated))) : ''}</span></div>
      <div class="row st-now">
        <div class="st-temp">${n.temp == null ? '—' : F.ltr(esc(`${Math.round(n.temp * 10) / 10}${u.temp}`))}</div>
        <div class="st-extremes small">
          <div><span class="muted">الإحساس</span> ${F.deg(n.feelsLike)}</div>
          <div><span class="muted">العظمى</span> ${F.deg(n.high)} ${n.highAt ? `<span class="muted tiny">${F.ltr(clockOf(n.highAt))}</span>` : ''}</div>
          <div><span class="muted">الصغرى</span> ${F.deg(n.low)} ${n.lowAt ? `<span class="muted tiny">${F.ltr(clockOf(n.lowAt))}</span>` : ''}</div>
        </div>
      </div>
      <div class="grid2 st-grid">
        <div class="tile"><div class="label">الرطوبة</div><div class="value num">${fmt1(n.humidity)}%</div></div>
        <div class="tile"><div class="label">الرياح</div><div class="value">${fmt1(n.wind)} <span class="small">${esc(u.wind)}</span> ${n.windDir != null ? esc(F.windDir(n.windDir)) : ''}</div><div class="tiny muted">هبّات حتى ${fmt1(n.gust)}</div></div>
        <div class="tile"><div class="label">${n.seasonalRain != null ? 'المطر اليوم / الموسم' : 'المطر اليوم'}</div><div class="value num">${fmt1(n.rain)}${n.seasonalRain != null ? ` / ${fmt1(n.seasonalRain)}` : ''} <span class="small">${esc(u.rain)}</span></div></div>
        <div class="tile"><div class="label">الضغط الجوي</div><div class="value num">${fmt1(n.pressure)} <span class="small">${esc(u.pressure)}</span></div>${n.pressureTrend ? `<div class="tiny muted">${esc(n.pressureTrend)}</div>` : ''}</div>
      </div>
      ${old ? '<div class="banner">آخر قراءة قديمة — قد تكون المحطة متوقفة.</div>' : ''}
    </article>`;
  };
  const run = () => load(slot, '/api/stations', (list) => `<div class="page" style="max-width:none;gap:12px">
      <div class="muted small">تتحدّث القراءات كل بضع دقائق</div>
      <div class="stations">${list.length ? list.map(card).join('') : '<div class="empty">لا توجد محطات الآن</div>'}</div>
    </div>`, cancelled);
  run();
  const timer = setInterval(() => { if (!cancelled()) run(); }, 5 * 60000);
  const off = actions(el, { retry: run });
  return () => { clearInterval(timer); off(); };
}

// ---------------------------------------------------------------- roads

const ROAD_STATUS = {
  open: 'سالك',
  busy: 'أزمة',
  crisis: 'أزمة خانقة',
  closed: 'مغلق',
  unknown: 'لا أخبار',
};
const ROAD_ORDER = { unknown: 0, open: 1, busy: 2, crisis: 3, closed: 4 };
/** Reports older than this are shown faded: the road may have changed since. */
const ROAD_FRESH_MIN = 180;
const ROAD_REFRESH_MS = 2 * 60000;

const minutesAgo = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 60000 : Infinity);
const multiline = (s) => esc(s).replace(/\n/g, '<br>');

/**
 * West Bank part of the outline with the checkpoints we can place as coloured dots. City names
 * go where they cover the fewest dots and other names (with a short line back to the city when
 * moved), so every name and every checkpoint stays readable.
 */
function roadsMap(cps, cities, focus) {
  const K = Math.cos((31.5 * Math.PI) / 180);
  const X = (lon) => (lon - 34.1) * 92 * K;
  const Y = (lat) => (33.4 - lat) * 92;
  const f = (n) => n.toFixed(1);
  const towns = cities.filter((c) => ['nablus', 'jenin', 'tulkarm', 'ramallah', 'jerusalem', 'bethlehem', 'hebron', 'jericho', 'qalqilya', 'salfit', 'tubas'].includes(c.id));
  const placed = cps.filter((c) => c.lat != null && c.lon != null).sort((a, b) => ROAD_ORDER[a.status] - ROAD_ORDER[b.status]);
  const dots = placed.map((c) => [X(c.lon), Y(c.lat)]);
  const boxes = []; // names already placed: [x0, y0, x1, y1]
  const FS = 2.7;
  const hit = ([x0, y0, x1, y1]) => {
    let o = 0;
    for (const [x, y] of dots) if (x > x0 - 1.8 && x < x1 + 1.8 && y > y0 - 1.8 && y < y1 + 1.8) o += 1;
    for (const b of boxes) {
      const w = Math.min(x1, b[2]) - Math.max(x0, b[0]);
      const h = Math.min(y1, b[3]) - Math.max(y0, b[1]);
      if (w > 0 && h > 0) o += 4;
    }
    return o;
  };
  const labels = towns.map((c) => {
    const cx = X(c.lon); const cy = Y(c.lat);
    const w = c.name.length * FS * 0.56 + 1.6; const h = FS + 1.2;
    let best = null;
    // Beside the city first, then a little further out in each direction.
    for (const d of [2, 4.5, 7.5]) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
        const lx = dx > 0 ? cx + d : dx < 0 ? cx - d - w : cx - w / 2;
        const ly = dy > 0 ? cy + d : dy < 0 ? cy - d - h : cy - h / 2;
        const box = [lx, ly, lx + w, ly + h];
        const score = hit(box) + d * 0.05;
        if (!best || score < best.score) best = { box, score, d };
      }
      if (best.score < 1) break;
    }
    boxes.push(best.box);
    return { c, cx, cy, box: best.box, far: best.d > 2 };
  });
  const label = ({ c, cx, cy, box: [x0, y0, x1, y1], far }) => {
    const mx = Math.max(x0, Math.min(cx, x1)); const my = Math.max(y0, Math.min(cy, y1));
    return `<g class="town">
      ${far ? `<line x1="${f(cx)}" y1="${f(cy)}" x2="${f(mx)}" y2="${f(my)}"/>` : ''}
      <rect x="${f(x0)}" y="${f(y0)}" width="${f(x1 - x0)}" height="${f(y1 - y0)}" rx="1.2"/>
      <text data-raw x="${f((x0 + x1) / 2)}" y="${f((y0 + y1) / 2 + FS * 0.36)}">${esc(c.name)}</text></g>`;
  };
  return `<svg class="roads-map" viewBox="54 76 66 108" role="img" aria-label="خريطة الحواجز في الضفة الغربية">
    <path d="${OUTER}" class="land"/>
    ${LAKES.map((d) => `<path d="${d}" class="lake"/>`).join('')}
    ${REGION_LINES.map((d) => `<path d="${d}" class="border"/>`).join('')}
    ${labels.map(({ cx, cy }) => `<rect class="town-mark" x="${f(cx - 0.8)}" y="${f(cy - 0.8)}" width="1.6" height="1.6" rx="0.3"/>`).join('')}
    ${placed.map((c) => `
      <g class="cp-dot ${c.status}${minutesAgo(c.at) > ROAD_FRESH_MIN ? ' old' : ''}${c.id === focus ? ' focus' : ''}" data-action="focus" data-id="${esc(c.id)}" tabindex="0" role="button"
        aria-label="${esc(c.name)}: ${ROAD_STATUS[c.status]}">
        <circle cx="${f(X(c.lon))}" cy="${f(Y(c.lat))}" r="${c.status === 'unknown' ? 0.9 : 1.35}"/>
        ${c.status === 'closed' ? `<path d="M${f(X(c.lon) - 0.6)} ${f(Y(c.lat))}h1.2"/>` : ''}
      </g>`).join('')}
    ${labels.map(label).join('')}
  </svg>`;
}

async function roads(el, ctx, cancelled) {
  let city = '';
  let status = '';
  let query = '';
  let focus = null;
  let data = null;
  el.innerHTML = `<div class="page">
    ${header('أحوال الطرق', 'حالة الحواجز في الاتجاهين، تتحدّث كل دقيقتين', {
      actions: '<button hidden data-ptr data-action="retry" aria-label="تحديث"></button>',
    })}
    <div class="banner" role="note">الحالة قد تتغيّر في أي لحظة. انظر دائماً إلى وقت آخر تحديث وتحقّق قبل السفر.</div>
    <div id="slot"></div>
  </div>`;
  const slot = el.querySelector('#slot');

  const chip = (label, st) => `<span class="dir ${st}"><span class="dir-l">${label}</span> ${ROAD_STATUS[st]}</span>`;
  const row = (c) => {
    const old = minutesAgo(c.at) > ROAD_FRESH_MIN;
    const same = c.into === c.out;
    return `<div class="cp-row ${c.status}${old ? ' old' : ''}${c.id === focus ? ' focus' : ''}" id="cp-${esc(c.id)}">
      <span class="cp-dotmark" aria-hidden="true"></span>
      <div class="grow">
        <div class="bold" data-raw>${esc(c.name)}</div>
        <div class="muted tiny">${c.at ? esc(F.ago(Date.parse(c.at))) : 'لا تحديث'}${old ? ' · قد يكون الوضع تغيّر' : ''}</div>
        ${c.note ? `<div class="tiny" data-raw>${esc(c.note)}</div>` : ''}
      </div>
      <div class="dirs">${same ? chip('الاتجاهان', c.into) : chip('دخول', c.into) + chip('خروج', c.out)}</div>
    </div>`;
  };

  const draw = () => {
    if (!data) return;
    const anyOk = data.sources.some((s) => s.ok);
    if (!anyOk) {
      slot.querySelector('#overview').innerHTML = `<h2>مصدر أحوال الطرق غير متاح الآن</h2>
        <p class="muted small" style="margin:0">سنعرض حالة الحواجز هنا تلقائياً فور عودة المصدر.</p>`;
      for (const id of ['filters', 'status', 'list', 'feed']) slot.querySelector(`#${id}`).innerHTML = '';
      slot.querySelectorAll('.search, #h-feed').forEach((e) => { e.hidden = true; });
      return;
    }
    slot.querySelectorAll('.search').forEach((e) => { e.hidden = false; });
    const all = data.checkpoints;
    const count = (s) => all.filter((c) => c.status === s).length;
    const newest = all.map((c) => c.at).filter(Boolean).sort().at(-1);
    const shown = all
      .filter((c) => !city || c.city === city)
      .filter((c) => !status || c.status === status || (status === 'busy' && c.status === 'crisis'))
      .filter((c) => !query || c.name.includes(query) || (c.city ?? '').includes(query));

    slot.querySelector('#overview').innerHTML = `
      <div class="roads-sum">
        <button class="tile open" data-action="status" data-s="open"><div class="value num">${count('open')}</div><div class="label">سالك</div></button>
        <button class="tile busy" data-action="status" data-s="busy"><div class="value num">${count('busy') + count('crisis')}</div><div class="label">أزمة</div></button>
        <button class="tile closed" data-action="status" data-s="closed"><div class="value num">${count('closed')}</div><div class="label">مغلق</div></button>
      </div>
      ${roadsMap(all.filter((c) => !city || c.city === city), ctx.cities, focus)}
      <div class="roads-legend tiny muted">
        <span><i class="open"></i>سالك ${count('open')}</span><span><i class="busy"></i>أزمة ${count('busy')}</span><span><i class="crisis"></i>أزمة خانقة ${count('crisis')}</span><span><i class="closed"></i>مغلق ${count('closed')}</span>
      </div>
      <div class="source">${all.length} حاجزاً · آخر تحديث ${newest ? esc(F.ago(Date.parse(newest))) : '—'} · على الخريطة الحواجز المعروف موقعها فقط</div>`;

    slot.querySelector('#filters').innerHTML =
      pill('كل المدن', 'data-action="city" data-c=""', !city) +
      data.cities.map((c) => pill(c.name, `data-action="city" data-c="${esc(c.name)}"`, city === c.name)).join('');
    slot.querySelector('#status').innerHTML =
      [['', 'كل الحالات'], ['closed', 'المغلق'], ['busy', 'الأزمات'], ['open', 'السالك']]
        .map(([k, v]) => pill(v, `data-action="status" data-s="${k}"`, status === k)).join('');

    // Grouped by city, the newest report first inside each city (no news last).
    const groups = new Map();
    for (const c of shown) {
      const k = c.city ?? 'أخرى';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    }
    slot.querySelector('#list').innerHTML = shown.length ? [...groups].map(([name, list]) => `
      <section class="cp-group">
        <h2>${esc(name)} <span class="muted tiny">(${list.length})</span></h2>
        <div class="card flush list">${list.sort((a, b) => (b.at ? Date.parse(b.at) : 0) - (a.at ? Date.parse(a.at) : 0) || a.name.localeCompare(b.name, 'ar')).map(row).join('')}</div>
      </section>`).join('') : '<div class="empty">لا توجد حواجز مطابقة</div>';

    const posts = data.feed ?? [];
    slot.querySelector('#h-feed').hidden = !posts.length;
    slot.querySelector('#feed').innerHTML = posts.map((p) => `
      <article class="post">
        <div class="post-text">${multiline(p.text)}</div>
        <div class="row tiny muted"><span class="grow">${esc(F.ago(Date.parse(p.time)))}</span></div>
      </article>`).join('');

  };

  const run = async () => {
    const r = await load(slot, '/api/roads', () => `<div class="page" style="max-width:none">
      <section class="card roads-top" id="overview"></section>
      <label class="search">${icon('search', 20)}<span class="sr-only">ابحث عن حاجز</span>
        <input id="q" type="search" placeholder="ابحث عن حاجز أو مدينة" autocomplete="off" value="${esc(query)}"></label>
      <div class="pills" id="filters"></div>
      <div class="pills" id="status"></div>
      <div id="list" aria-label="حالة الحواجز"></div>
      <section aria-labelledby="h-feed"><h2 id="h-feed" style="margin-bottom:8px" hidden>رسائل السائقين</h2><div class="feed" id="feed"></div></section>
      <p class="tiny muted" style="text-align:center;margin-top:16px">المصدر: PalHub · نحن يطا · شبكة الحرية</p>
    </div>`, cancelled);
    if (!r) return;
    data = r;
    draw();
    slot.querySelector('#q').addEventListener('input', (e) => { query = e.target.value.trim(); draw(); });
  };
  // Silent refresh: keep the page as it is and only swap in new data.
  const refresh = async () => {
    try {
      const r = await api('/api/roads');
      if (!cancelled() && data) { data = r.data; draw(); }
    } catch { /* keep showing what we have */ }
  };
  run();
  const timer = setInterval(refresh, ROAD_REFRESH_MS);
  const focusOn = (id) => {
    focus = id;
    const cp = data?.checkpoints.find((c) => c.id === id);
    if (cp && city && cp.city !== city) city = '';
    if (cp && status) status = '';
    draw();
    el.querySelector(`#cp-${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  el.addEventListener('keydown', (e) => {
    const t = e.target.closest?.('[data-action="focus"]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); focusOn(t.dataset.id); }
  });
  const off = actions(el, {
    city: (t) => { city = t.dataset.c; draw(); },
    status: (t) => { status = status === t.dataset.s ? '' : t.dataset.s; draw(); },
    focus: (t) => focusOn(t.dataset.id),
    retry: () => (data ? refresh() : run()),
  });
  return () => { clearInterval(timer); off(); };
}

// ---------------------------------------------------------------- currency

async function currency(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('أسعار العملات', 'الذهب والمحروقات', { back: true })}<div id="slot"></div><div id="notify">${dailyToggle('currency')}</div></div>`;
  const slot = el.querySelector('#slot');
  let from = 'USD';
  let amount = '100';
  let data = null;

  const fmt = (v, d = 2) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const result = () => {
    const r = data.rates[from];
    const n = parseFloat(amount.replace(',', '.')) || 0;
    el.querySelector('#res').innerHTML = `<span class="grow small" style="opacity:.85">${esc(amount)} ${esc(r?.name ?? from)} =</span><span class="v num">${r ? fmt(n * r.ils) : '—'} ₪</span>`;
    el.querySelectorAll('.codes button').forEach((b) => b.setAttribute('aria-checked', b.dataset.c === from));
  };
  const arrow = (diff) => (diff ? `<span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))}</span>` : '');
  // The dollar or the dinar today, with the dealers' buy and sell and the change from the last bulletin.
  const tile = (d, code, name) => {
    const r = d.shekel?.[code];
    if (!r?.mid) return '';
    const before = d.shekel.previous?.[code]?.mid;
    const diff = before ? Math.round((r.mid - before) * 100) / 100 : 0;
    return `<div class="mk-tile"><div class="small muted">${name}</div><div class="big num">${fmt(r.mid)} ₪ ${arrow(diff)}</div>
      ${r.buy && r.sell ? `<div class="tiny muted">شراء ${fmt(r.buy, 3)} · بيع ${fmt(r.sell, 3)}</div>` : ''}</div>`;
  };
  const gold = (g) => (!g ? '' : `<section class="card mk-gold" aria-labelledby="h-gold">
      <div class="row"><h2 id="h-gold" class="grow" style="margin:0">الذهب</h2><span class="tiny muted">يتحدّث كل 15 دقيقة</span></div>
      <div class="mk-oz"><b class="num">$${fmt(g.usdOz, 0)}</b><span class="muted small">للأونصة عالمياً</span></div>
      <div class="mk-tb" role="table" aria-label="سعر غرام الذهب">
        <div class="mk-tr h" role="row"><span role="columnheader">العيار</span><span role="columnheader">غرام بالشيكل</span><span role="columnheader">غرام بالدينار</span></div>
        ${g.karats.map((k) => `<div class="mk-tr" role="row"><b role="cell">${k.karat}</b><span role="cell" class="num">${k.ils != null ? `${fmt(k.ils, 1)} ₪` : '—'}</span><span role="cell" class="num">${k.jod != null ? `${fmt(k.jod, 1)} د.أ` : '—'}</span></div>`).join('')}
      </div>
      <div class="tiny muted" style="margin-top:8px;line-height:1.7">سعر الذهب الخام محلياً، محسوب من السعر العالمي وسعر صرف سلطة النقد. محلات الصاغة تضيف أجرة الصياغة (المصنعية) فوقه.</div>
    </section>`);
  const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  const fuel = (f) => (!f ? '' : `<section class="card mk-fuel" aria-labelledby="h-fuel">
      <div class="row"><h2 id="h-fuel" class="grow" style="margin:0">المحروقات</h2><span class="tiny muted">تسعيرة ${MONTHS[Number(f.month.slice(5, 7)) - 1]} ${f.month.slice(0, 4)}</span></div>
      ${f.items.map((i) => `<div class="rate"><div class="grow"><div class="bold">${esc(i.name)}</div><div class="muted tiny">لكل ${esc(i.unit)}</div></div>
          <span class="tiny">${arrow(i.previous != null ? Math.round((i.price - i.previous) * 100) / 100 : 0)}</span><span class="bold num">${fmt(i.price, Number.isInteger(i.price) ? 0 : 2)} ₪</span></div>`).join('')}
      <div class="tiny muted" style="margin-top:6px">في الضفة الغربية، حسب ${esc(f.source)}. الأسهم: الفرق عن الشهر الماضي.</div>
    </section>`);
  // Which day the dollar and dinar are of: the bulletin's own date, and why it is not today's.
  const rateDate = (d) => {
    const iso = d.official ? d.shekel?.date : null;
    const today = F.todayIso();
    let title, note;
    if (!iso) { title = 'سعر مرجعي للدولار والدينار'; note = 'ليس من نشرة سلطة النقد: تعذّر الوصول إليها الآن'; }
    else {
      const year = iso.slice(0, 4);
      title = iso === today ? `أسعار اليوم، ${F.arabicDate(iso)} ${year}` : `أسعار يوم ${F.arabicDate(iso).replace('،', '')} ${year}`;
      const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
      note = iso === today ? 'نشرة سلطة النقد الفلسطينية'
        : `نشرة سلطة النقد الفلسطينية · ${dow === 5 || dow === 6 ? 'لا تصدر نشرة يومي الجمعة والسبت' : 'لم تُنشر نشرة اليوم بعد'}`;
    }
    return `<div class="mk-date">${icon('calendar', 22)}<div class="grow"><b>${esc(title)}</b><small>${esc(note)}</small></div></div>`;
  };
  const run = async () => {
    data = await load(slot, '/api/markets', (d) => `<div class="page" style="max-width:none">
      ${rateDate(d)}
      <div class="mk-pair">${tile(d, 'USD', 'الدولار')}${tile(d, 'JOD', 'الدينار')}</div>
      ${gold(d.gold)}
      ${fuel(d.fuel)}
      <section class="converter">
        <label>المبلغ<input id="amt" inputmode="decimal" value="${esc(amount)}" aria-label="المبلغ"></label>
        <div class="codes" role="radiogroup" aria-label="العملة">${Object.keys(d.rates).map((c) =>
          `<button role="radio" data-action="code" data-c="${c}" aria-checked="${c === from}">${c}</button>`).join('')}</div>
        <div class="result" id="res" aria-live="polite"></div>
      </section>
      <section class="card flush list">${Object.entries(d.rates).map(([code, r]) => `
        <div class="rate"><div class="grow"><div class="bold">${esc(r.name)}</div><div class="muted tiny">${code}</div></div>
          <span class="bold num">${fmt(r.ils, r.ils < 1 ? 3 : 2)} ₪</span></div>`).join('')}</section>
      <div class="source">${d.official ? `الدولار والدينار: نشرة سلطة النقد الفلسطينية${d.shekel?.date ? ` (${esc(d.shekel.date)})` : ''}. ` : ''}بقية العملات أسعار مرجعية يومية. أسعار الصرافين تختلف قليلاً.</div>
    </div>`, cancelled);
    if (!data) return;
    result();
    el.querySelector('#amt').addEventListener('input', (e) => { amount = e.target.value.replace(/[^\d.,]/g, ''); result(); });
  };
  run();
  return actions(el, {
    code: (t) => { from = t.dataset.c; result(); },
    retry: run,
    daily: async (t) => { await setDaily(t.dataset.k); el.querySelector('#notify').innerHTML = dailyToggle('currency'); },
  });
}

// ---------------------------------------------------------------- مزرعتي (farm alerts)

/** The API query for a saved farm. */
export const farmQuery = (f) => `lat=${f.lat}&lon=${f.lon}&topo=${encodeURIComponent(f.topo)}` +
  `&crops=${encodeURIComponent(f.crops.map((c) => `${c.crop}.${c.system}`).join(','))}&name=${encodeURIComponent(f.name ?? '')}`;

const TAG = { risk: ['مهدَّد', 'bad'], watch: ['انتبه', 'warn'], safe: ['آمن', 'good'], optimal: ['مناسب', 'good'], caution: ['بحذر', 'warn'], postpone: ['أجّل', 'bad'] };
const tag = (k, label) => `<span class="ftag ${TAG[k][1]}">${esc(label ?? TAG[k][0])}</span>`;
const HAZ_ICON = { frost: '❄️', rain: '🌧️', wind: '💨', heat: '🔥' };
const WORK_ICON = { water: 'drop', spray: 'wind', feed: 'leaf' };

/** The night's plant temperature against the crop's limit; time runs right to left. */
function farmCurve(c) {
  const pts = c.points;
  if (pts.length < 3) return '';
  const W = 300, H = 70, vals = pts.map((p) => p.c).concat(c.limit);
  const lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
  const x = (i) => W - (i / (pts.length - 1)) * W;
  const y = (v) => 6 + (1 - (v - lo) / (hi - lo)) * (H - 12);
  const min = pts.reduce((a, b) => (b.c < a.c ? b : a));
  const mi = pts.indexOf(min);
  const labels = pts.map((p, i) => (i % 3 === 0 ? `<text x="${x(i).toFixed(1)}" y="${H + 16}" text-anchor="middle">${esc(p.t)}</text>` : '')).join('');
  return `<svg class="farm-curve" viewBox="-14 0 328 ${H + 22}" role="img" aria-label="حرارة ${esc(c.crop)} خلال الليل، أدناها ${min.c}° عند ${esc(min.t)}">
    <line class="lim" x1="0" x2="${W}" y1="${y(c.limit).toFixed(1)}" y2="${y(c.limit).toFixed(1)}"/>
    <text class="lim-t" x="${W}" y="${(y(c.limit) + 13).toFixed(1)}" text-anchor="start">حدّ ${esc(c.crop.split(' (')[0])} ${c.limit}°</text>
    <polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ')}"/>
    <circle cx="${x(mi).toFixed(1)}" cy="${y(min.c).toFixed(1)}" r="3.5"/>
    <text class="min-t" x="${x(mi).toFixed(1)}" y="${(y(min.c) - 7).toFixed(1)}" text-anchor="middle">${min.c}°</text>
    <g class="axis">${labels}</g>
  </svg>`;
}

function farmHtml(r, farm) {
  const [first, ...rest] = r.hazards;
  const alert = first ? `<section class="farm-alert ${first.level}">
      <span class="ftag bad">${first.level === 'high' ? 'خطر' : 'تحذير'}</span>
      <h2>${HAZ_ICON[first.type]} ${esc(first.title)}</h2>
      <p class="small">${esc(first.text)}</p>
      ${first.type === 'frost' && r.curve ? farmCurve(r.curve) : ''}
    </section>` : `<section class="card farm-safe"><div class="row"><span class="badge">${icon('leaf')}</span><div class="grow"><h2>محاصيلك بأمان</h2>
      <div class="muted small">لا صقيع ولا حرّ ولا رياح شديدة ولا أمطار غزيرة على أرضك خلال اليوم والنصف القادمين.</div></div></div>
      ${r.curve ? farmCurve(r.curve) : ''}</section>`;
  const others = rest.map((h) => `<div class="notice"><span aria-hidden="true">${HAZ_ICON[h.type]}</span><div><div class="bold">${esc(h.title)}</div><div class="small">${esc(h.text)}</div></div></div>`).join('');
  const crops = r.crops.map((c) => `<section class="card farm-crop">
      <div class="row"><h2 class="grow">${esc(c.name)} <span class="muted small">· ${esc(c.systemLabel)}</span></h2>${tag(c.state)}</div>
      ${c.steps ? `<ol>${c.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${c.note ? `<p class="muted small">${esc(c.note)}</p>` : ''}
    </section>`).join('');
  const work = `<section class="card"><h2>أعمال الحقل</h2>${r.work.map((w) => `<div class="farm-op">
      <span class="badge">${icon(WORK_ICON[w.key])}</span>
      <div class="grow"><div class="row"><span class="bold grow">${esc(w.title)}</span>${tag(w.status, w.pill)}</div>
        <div class="small">${esc(w.headline)}</div><div class="muted tiny">${esc(w.when)}</div></div></div>`).join('')}</section>`;
  return `${alert}${others}${crops}${work}
    <p class="muted tiny farm-foot">تقدير تقريبي لحرارة النبات من التوقعات وطبيعة أرضك وطريقة زراعتك. آخر فحص ${esc(F.clock(r.checkedAt))}.</p>`;
}

async function farmView(el, ctx, cancelled) {
  const farm = settings.farm;
  if (!farm) { ctx.navigate('/farm-setup'); return null; }
  const topo = { valley: 'وادٍ', plain: 'سهل', slope: 'سفح', peak: 'قمة' }[farm.topo] ?? '';
  el.innerHTML = `<div class="page">${header('مزرعتي', `${farm.name} · ${topo}`, { back: '/farming', actions: `${shareButton()}<a class="icon-btn" href="/farm-setup" data-link aria-label="تعديل مزرعتي">${icon('edit')}</a>` })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  let report = null;
  const run = async () => { report = await load(slot, `/api/farm?${farmQuery(farm)}`, (r) => farmHtml(r, farm), cancelled); };
  run();
  return actions(el, { retry: run, 'page-share': () => report && openPageShare(farmShare(report, ctx.nearestCity(farm.lat, farm.lon).name)) });
}

/** The farm as a picture to share: only the nearest town, never the farm's own place or name. */
function farmShare(r, town) {
  const h = r.hazards[0];
  const lines = [h ? `${h.title}: ${h.text}` : 'محاصيلك بأمان: لا صقيع ولا حرّ ولا رياح شديدة على الأرض في اليوم والنصف القادمين.',
    ...r.work.slice(0, 2).map((w) => `${w.title}: ${w.headline}`)];
  return {
    kind: 'مزرعتي · أعمال الحقل', title: town, sub: F.arabicDate(),
    tiles: r.work.slice(0, 4).map((w) => ({ label: w.title, value: w.pill })),
    text: lines.join('\n'), footer: 'تنبيهات زراعية لأرضك', colors: SHARE.farm, path: 'farming',
    message: `أعمال الحقل اليوم قرب ${town}: ${r.work.map((w) => `${w.title} ${w.pill}`).join(' · ')} — طقس الوطن`,
  };
}

/** The farm card on the farming page: an invitation, or the farm's state at a glance. */
async function farmCard(box, cancelled) {
  const farm = settings.farm;
  if (!farm) {
    box.innerHTML = `<section class="card farm-invite"><div class="row"><span class="badge">${icon('leaf')}</span><div class="grow"><h2>مزرعتي</h2>
      <div class="muted small">أضف أرضك ومحاصيلك، فنحذّرك قبل الصقيع والحر والرياح على أرضك أنت، لا على المدينة فقط.</div></div></div>
      <a class="btn primary" href="/farm-setup" data-link>أضف مزرعتي</a>
      <div class="muted tiny" style="text-align:center">بلا تسجيل ولا رقم هاتف · تُحفظ على جهازك فقط</div></section>`;
    return;
  }
  box.innerHTML = `<a class="card farm-invite" href="/farm" data-link><div class="row"><span class="badge">${icon('leaf')}</span><div class="grow"><h2>مزرعتي</h2><div class="muted small" id="farm-state">${esc(farm.name)} · ${farm.crops.length} محاصيل</div></div>${icon('forward', 20)}</div></a>`;
  try {
    const r = (await api(`/api/farm?${farmQuery(farm)}`)).data;
    if (cancelled()) return;
    const s = box.querySelector('#farm-state');
    const h = r.hazards[0];
    if (s) s.innerHTML = h ? `<span class="ftag bad">${HAZ_ICON[h.type]} ${esc(h.title)}</span>` : 'محاصيلك بأمان خلال اليوم والنصف القادمين';
  } catch { /* the card still links to the farm */ }
}

async function farmSetup(el, ctx, cancelled) {
  const saved = settings.farm;
  const here = ctx.city;
  const f = saved ? structuredClone(saved) : { name: here.name, lat: here.lat, lon: here.lon, topo: 'plain', crops: [] };
  el.innerHTML = `<div class="page">${header('إعداد مزرعتي', 'تُحفظ على جهازك فقط', { back: saved ? '/farm' : '/farming' })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  let cat;
  try { cat = (await api('/api/farm-catalog')).data; } catch { if (!cancelled()) slot.innerHTML = errorBox(); return null; }
  if (cancelled()) return null;
  const crop = (id) => cat.crops.find((c) => c.id === id);
  const sysName = (id) => cat.systems.find((s) => s.id === id)?.short ?? id;
  const draw = (msg = '') => {
    slot.innerHTML = `<section class="card"><h2>أين أرضك؟</h2>
        <div class="farm-where">${icon('pin', 18)} <span class="grow">${esc(f.name)}</span></div>
        <button class="btn" data-action="gps">${icon('locate', 18)} استخدم موقعي الآن (وأنا في الأرض)</button>
        <button class="link-btn" data-action="here">أو مكاني المختار في التطبيق: ${esc(here.name)}</button>
        ${msg ? `<div class="small" role="alert">${esc(msg)}</div>` : ''}</section>
      <section class="card"><h2>طبيعة الأرض</h2><div class="farm-opts">${cat.topography.map((t) => `
        <button class="farm-opt" data-action="topo" data-id="${t.id}" aria-pressed="${f.topo === t.id}"><b>${esc(t.label)}</b><span>${esc(t.hint)}</span></button>`).join('')}</div></section>
      <section class="card"><h2>محاصيلك</h2>
        ${f.crops.length ? f.crops.map((c, i) => `<div class="farm-row"><span class="grow">${esc(crop(c.crop)?.name ?? c.crop)} <span class="muted small">· ${esc(sysName(c.system))}</span></span>
          <button class="icon-btn" data-action="remove" data-i="${i}" aria-label="احذف ${esc(crop(c.crop)?.name ?? '')}">${icon('trash', 18)}</button></div>`).join('') : '<div class="muted small">لم تضف محاصيل بعد.</div>'}
        <label class="farm-label">المحصول<select id="f-crop">${cat.categories.map((g) => `<optgroup label="${esc(g.label)}">${cat.crops.filter((c) => c.category === g.id).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="farm-label">طريقة الزراعة<select id="f-sys"></select></label>
        <button class="btn" data-action="add">${icon('plus', 18)} أضف المحصول</button>
      </section>
      <div class="farm-actions"><button class="btn primary" data-action="save" ${f.crops.length ? '' : 'disabled'}>احفظ مزرعتي</button>
      ${saved ? '<button class="link-btn danger" data-action="forget">احذف مزرعتي من هذا الجهاز</button>' : ''}</div>`;
    const sel = slot.querySelector('#f-crop');
    const sys = slot.querySelector('#f-sys');
    const fill = () => {
      const c = crop(sel.value);
      sys.innerHTML = cat.systems.map((s) => `<option value="${s.id}" ${c.systems[0] === s.id ? 'selected' : ''}>${esc(s.label)}${c.systems.includes(s.id) ? '' : ' (غير شائع)'}</option>`).join('');
    };
    sel.addEventListener('change', fill);
    fill();
  };
  draw();
  return actions(el, {
    retry: () => ctx.navigate('/farm-setup'),
    topo: (t) => { f.topo = t.dataset.id; draw(); },
    here: () => { Object.assign(f, { name: here.name, lat: here.lat, lon: here.lon }); draw(); },
    gps: async (t) => {
      t.disabled = true;
      try { const p = await ctx.locate(); Object.assign(f, { name: p.name, lat: p.lat, lon: p.lon }); draw(); } catch (e) { draw(e.message); }
    },
    add: () => {
      const c = slot.querySelector('#f-crop').value, s = slot.querySelector('#f-sys').value;
      if (!f.crops.some((x) => x.crop === c && x.system === s) && f.crops.length < 12) f.crops.push({ crop: c, system: s });
      draw();
    },
    remove: (t) => { f.crops.splice(Number(t.dataset.i), 1); draw(); },
    save: () => { if (f.crops.length) { settings.farm = f; ctx.navigate('/farm'); } },
    forget: () => { settings.farm = null; ctx.navigate('/farming'); },
  });
}

export const views = {
  '/': home,
  '/hourly': hourly,
  '/cities': cities,
  '/farming': farming,
  '/notifications': notifications,
  '/units': unitsPage,
  '/language': languagePage,
  '/favorites': favoritesPage,
  '/more': more,
  '/prayer': prayer,
  '/alerts': alerts,
  '/reports': reports,
  '/satellite': satellite,
  '/about': about,
  '/report': report,
  '/stations': stations,
  '/roads': roads,
  '/rain': rainPage,
  '/solar': solarPage,
  '/solar-setup': solarSetup,
  '/seasons': seasonsPage,
  '/well': wellsPage,
  '/well-setup': wellSetup,
  '/sea': seaPage,
  '/history': historyPage,
  '/bees': beesPage,
  '/currency': currency,
  '/farm': farmView,
  '/farm-setup': farmSetup,
};

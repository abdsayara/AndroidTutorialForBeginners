// «الطاقة الشمسية»: how much a home's panels will make today and in the coming days, the best
// hours for heavy appliances, and a battery tip; the system is set up once and kept on this device.
import { api, settings } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';

export const SIZES = [2, 3, 5, 7.5, 10];
export const FACING = { s: 'جنوب', se: 'جنوب شرقي', sw: 'جنوب غربي', ew: 'شرق–غرب', unknown: 'لا أعرف' };
export const TILT = { flat: 'مسطّحة', normal: 'عادي (20–30°)', steep: 'مائل جداً' };
const TILT_DEG = { flat: 5, normal: 25, steep: 40 };

const kwh = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toString();
const query = (s) => {
  const facing = s.facing === 'unknown' ? 's' : s.facing;
  const at = s.place ? `lat=${s.place.lat}&lon=${s.place.lon}` : null;
  return `${at ?? ''}&facing=${facing}&tilt=${s.tilt}`;
};

/** A day's weather in a word or two, from its clear-sky share. */
export function dayKind(clear) {
  if (clear == null) return '';
  if (clear >= 80) return 'يوم مشمس';
  if (clear >= 55) return 'يوم متوسط';
  if (clear >= 30) return 'يوم غائم جزئياً';
  return 'يوم غائم';
}
const EMOJI = (code, clear) => (code >= 95 ? '⛈️' : code >= 61 ? '🌧️' : code >= 51 ? '🌦️' : clear >= 80 ? '☀️' : clear >= 50 ? '⛅' : '☁️');

/** Today's kWh, the best run of hours and whether to fill the battery today (tomorrow is poor). */
export function solarAdvice(data, kw, battery) {
  const [today, tomorrow] = data.days;
  if (!today) return null;
  const tip = battery && tomorrow && today.kwh > 0 && tomorrow.kwh < today.kwh * 0.6
    ? { tomorrow: tomorrow.kwh * kw, text: `غداً ${tomorrow.code >= 51 ? 'غائم وماطر' : 'غائم'} (${kwh(tomorrow.kwh * kw)} ك.و.س فقط): اشحن البطارية كاملة اليوم، وخفّف الأحمال غداً بعد العصر.` }
    : null;
  return { today: today.kwh * kw, clear: today.clear, best: today.best, tip };
}

function hourChart(data, kw, date, best) {
  const hours = data.hours.filter((h) => h.time.startsWith(date) && +h.time.slice(11, 13) >= 6 && +h.time.slice(11, 13) <= 17);
  const max = Math.max(...hours.map((h) => h.kw), 0.01);
  const inBest = (t) => best && t.slice(11, 16) >= best.from && t.slice(11, 16) < best.to;
  return `<div class="sol-curve" dir="ltr" role="img" aria-label="الإنتاج ساعة بساعة">${hours.map((h) =>
    `<i class="${h.kw < max * 0.35 ? 'c' : ''} ${inBest(h.time) ? 'best' : ''}" style="height:${Math.max(3, (h.kw / max) * 100).toFixed(0)}%" title="${h.time.slice(11, 16)}: ${(h.kw * kw).toFixed(1)} ك.و"></i>`).join('')}</div>
    <div class="sol-axis" dir="ltr">${hours.filter((h) => +h.time.slice(11, 13) % 2 === 0).map((h) => `<span>${+h.time.slice(11, 13)}</span>`).join('')}</div>`;
}

export async function solarPage(el, ctx, cancelled) {
  const s = settings.solar;
  if (!s) { ctx.navigate('/solar-setup'); return null; }
  const where = s.place?.name ?? ctx.city.name;
  el.innerHTML = `<div class="page">${header('الطاقة الشمسية', `إنتاج ألواحك المتوقع · ${esc(where)}`, { back: '/', actions: `<a class="icon-btn" href="/solar-setup" data-link aria-label="تعديل منظومتي">${icon('edit')}</a>` })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  const load = async () => {
    try {
      const q = query(s);
      const r = await api(`/api/solar?${s.place ? q : ctx.placeQuery() + q}`);
      if (cancelled()) return;
      const d = r.data;
      const a = solarAdvice(d, s.kw, s.battery);
      const today = d.days[0];
      const max = Math.max(...d.days.map((x) => x.kwh));
      const week = d.days.reduce((t, x) => t + x.kwh, 0) * s.kw;
      slot.innerHTML = staleBanner(r) + `
        <div class="sol-sys">☀️ منظومتك: <b>${s.kw} كيلوواط</b> · باتجاه ${esc(FACING[s.facing])} · ميل ${TILT_DEG[s.tilt]}° <a class="link-btn" href="/solar-setup" data-link>تعديل</a></div>
        <section class="card sol-hero">
          <div class="row"><div class="grow">
            <div class="small muted">اليوم، ${esc(F.arabicDate(today.date))}</div>
            <div class="sol-big"><b>${kwh(a.today)}</b> ك.و.س <span class="small">متوقعة</span></div>
            <div class="small">${dayKind(today.clear)}</div></div>
            <div class="sol-ring" style="--p:${today.clear ?? 0}%"><div><b>${today.clear ?? '—'}%</b><span>من يوم صافٍ</span></div></div></div>
          <h2 style="margin-top:10px">الإنتاج ساعة بساعة <span class="small muted">ك.و</span></h2>
          ${hourChart(d, s.kw, today.date, today.best)}
          <div class="sol-key small muted"><span><i class="s"></i>شمس</span><span><i class="c"></i>غيوم تحجب</span><span><i class="b"></i>أفضل الساعات</span></div>
        </section>
        ${today.best ? `<section class="card"><h2>أفضل وقت للأجهزة الثقيلة</h2>
          <div class="sol-kv"><div><small>من</small><b>${F.ltr(today.best.from)}</b></div><div><small>حتى</small><b>${F.ltr(today.best.to)}</b></div><div><small>الذروة</small><b>${(today.best.peak * s.kw).toFixed(1)} ك.و</b></div></div>
          <p class="small">الغسالة، السخان، المضخة، المكواة: شغّلها في هذه الساعات لتأخذ من الشمس لا من الشبكة أو البطارية.</p></section>` : ''}
        ${a.tip ? `<div class="notice sol-tip"><span style="font-size:22px">🔋</span><div class="small">${esc(a.tip.text)}</div></div>` : ''}
        <section class="card"><h2>الأيام القادمة <span class="small muted">ك.و.س في اليوم</span></h2>
          ${d.days.map((x, i) => `<div class="sol-day"><span>${i ? esc(F.dayName(x.date)) : 'اليوم'}</span><span>${EMOJI(x.code ?? 0, x.clear ?? 0)}</span>
            <span class="sol-track"><b style="width:${Math.max(4, (x.kwh / max) * 100).toFixed(0)}%"></b></span><span class="num">${kwh(x.kwh * s.kw)}</span></div>`).join('')}
          <div class="sol-sum small">مجموع الأسبوع <b>${kwh(week)}</b> ك.و.س${s.price ? ` ≈ <b>${Math.round(week * s.price)} ₪</b> توفير` : ''}</div>
        </section>
        <section class="card"><h2>في الشتاء والصيف</h2><p class="small">الألواح في الشتاء تنتج نحو نصف إنتاج الصيف: نهار أقصر وشمس أخفض. نظّف الألواح بعد المطر المغبّر، ولا تتركها مظلّلة بشجرة أو خزان.</p></section>
        <p class="tiny muted center">الإشعاع الشمسي والغيوم من Open-Meteo. التقدير تقريبي ويعتمد على كفاءة منظومتك وتظليلها.</p>`;
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, { retry: load });
}

export async function solarSetup(el, ctx) {
  const saved = settings.solar;
  const s = saved ? { ...saved } : { kw: 5, facing: 's', tilt: 'normal', battery: false, price: 0.55, place: null };
  el.innerHTML = `<div class="page">${header('منظومتي الشمسية', 'تُحفظ على جهازك فقط', { back: saved ? '/solar' : '/more' })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  const pills = (key, opts) => `<div class="pills">${Object.entries(opts).map(([v, label]) => `<button class="pill" data-action="set" data-k="${key}" data-v="${v}" aria-pressed="${String(s[key]) === v}">${esc(label)}</button>`).join('')}</div>`;
  const draw = (msg = '') => {
    const custom = !SIZES.includes(s.kw);
    slot.innerHTML = `<section class="card"><h2>قدرة الألواح</h2>
        <div class="pills">${SIZES.map((k) => `<button class="pill" data-action="kw" data-v="${k}" aria-pressed="${s.kw === k}">${k} ك.و</button>`).join('')}
          <label class="pill sol-other" aria-pressed="${custom}">رقم آخر <input id="kw" type="number" inputmode="decimal" min="0.5" max="100" step="0.1" value="${custom ? s.kw : ''}" placeholder="ك.و"></label></div>
        <p class="tiny muted">تجده على فاتورة التركيب أو العاكس (Inverter). أو: عدد الألواح × قدرة اللوح (مثلاً 10 × 550 واط = 5.5 ك.و).</p></section>
      <section class="card"><h2>اتجاه الألواح</h2>${pills('facing', FACING)}
        <h2 style="margin-top:12px">الميل</h2>${pills('tilt', TILT)}</section>
      <section class="card"><div class="row"><h2 class="grow">عندي بطارية</h2>${pills('battery', { true: 'نعم', false: 'لا' })}</div>
        <label class="farm-label">سعر الكيلوواط ساعة (₪)<input id="price" type="number" inputmode="decimal" min="0" max="5" step="0.01" value="${s.price ?? ''}"></label></section>
      <section class="card"><h2>المكان</h2><div class="farm-where">${icon('pin', 18)} <span class="grow">${esc(s.place?.name ?? `${ctx.city.name} (مدينتي)`)}</span></div>
        <button class="btn" data-action="gps">${icon('locate', 18)} استخدم موقعي الآن (وأنا في البيت)</button>
        ${s.place ? `<button class="link-btn" data-action="here">أو مكاني المختار في التطبيق: ${esc(ctx.city.name)}</button>` : ''}
        ${msg ? `<div class="small" role="alert">${esc(msg)}</div>` : ''}</section>
      <div class="farm-actions"><button class="btn primary" data-action="save">حفظ</button>
        ${saved ? '<button class="link-btn danger" data-action="forget">احذف منظومتي من هذا الجهاز</button>' : ''}</div>
      <p class="tiny muted center">تُحفظ الإعدادات على هاتفك فقط.</p>`;
  };
  const readInputs = () => {
    const k = parseFloat(slot.querySelector('#kw')?.value);
    if (k > 0 && k <= 100) s.kw = k;
    const p = parseFloat(slot.querySelector('#price')?.value);
    s.price = p >= 0 && p <= 5 ? p : null;
  };
  draw();
  return actions(el, {
    kw: (t) => { readInputs(); s.kw = Number(t.dataset.v); slot.querySelector('#kw').value = ''; draw(); },
    set: (t) => { readInputs(); const v = t.dataset.v; s[t.dataset.k] = v === 'true' ? true : v === 'false' ? false : v; draw(); },
    here: () => { readInputs(); s.place = null; draw(); },
    gps: async (t) => {
      readInputs();
      t.disabled = true;
      try { const p = await ctx.locate(); s.place = { name: p.name, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) }; draw(); } catch (e) { draw(e.message); }
    },
    save: () => { readInputs(); settings.solar = s; ctx.navigate('/solar'); },
    forget: () => { settings.solar = null; ctx.navigate('/more'); },
  });
}

/** The home card: today's output and the best hours, only for those who set up their panels. */
export async function loadSolarHome(box, ctx, cancelled) {
  const s = settings.solar;
  if (!box || !s) return;
  try {
    const q = query(s);
    const r = await api(`/api/solar?${s.place ? q : ctx.placeQuery() + q}`);
    const a = solarAdvice(r.data, s.kw, s.battery);
    if (cancelled() || !a) return;
    box.innerHTML = `<div class="row"><span style="font-size:20px">☀️</span><h2 class="grow">ألواحك الشمسية اليوم</h2><a class="link-btn" href="/solar" data-link>التفاصيل ${icon('forward', 16)}</a></div>
      <div class="rn-big"><b>${kwh(a.today)}</b><span>ك.و.س · ${dayKind(a.clear)} · ${a.clear ?? '—'}%</span></div>
      <p class="small" style="margin:0">${a.best ? `أفضل وقت للغسالة والسخان: ${F.ltr(`${a.best.from}–${a.best.to}`)}` : 'لا شمس تُذكر اليوم.'}${a.tip ? ' · غداً أضعف، اشحن البطارية اليوم.' : ''}</p>`;
    box.hidden = false;
  } catch { /* the card stays hidden */ }
}

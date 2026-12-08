// «بئري»: how much rain the roof has gathered into the well this season and since the level was
// last set, how full the well is likely to be, and what the coming spell may add. The well is set
// up once and kept on this device.
import { api, settings } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';

export const AREAS = [80, 100, 150, 200];
export const CAPS = [40, 60, 80, 100];
export const LEVELS = { 0: 'فارغ', 0.25: 'ربع', 0.5: 'نصف', 0.75: 'ثلاثة أرباع', 1: 'ممتلئ' };
export const ROOFS = { concrete: 'باطون', tile: 'قرميد', zinc: 'زينكو' };
export const USES = { all: 'كل شيء', some: 'بعض الاستعمالات', little: 'الحديقة والطوارئ' };
// What reaches the well of the rain on the roof (the rest evaporates, soaks in or spills), and
// what a person draws from it each day (litres).
const KEEP = { concrete: 0.8, tile: 0.85, zinc: 0.9 };
const PER_PERSON = { all: 100, some: 50, little: 20 };

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const dm = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
export const spellDates = (s) => (!s.from ? s.label : s.to && s.to !== s.from
  ? (s.from.slice(5, 7) === s.to.slice(5, 7) ? `${+s.from.slice(8, 10)}–${dm(s.to)}` : `${dm(s.from)} – ${dm(s.to)}`) : dm(s.from));
const m3 = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toString();
const litres = (v) => Math.round(v * 1000).toLocaleString('en-US');
const daysBetween = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

/** The well from its setup and the season's spells: how full, what each spell gave, what may come. */
export function wellState(w, d) {
  const keep = KEEP[w.roof] ?? 0.8;
  const gain = (mm) => (mm * w.area * keep) / 1000;
  const spells = d.spells.map((s) => ({ ...s, m3: gain(s.mm) }));
  const since = spells.filter((s) => (s.from ?? s.to) >= w.setAt);
  const perDay = w.people * (PER_PERSON[w.use] ?? 50);
  const used = (perDay * daysBetween(w.setAt, d.today)) / 1000;
  const gathered = since.reduce((t, s) => t + s.m3, 0);
  const vol = w.cap ? Math.min(w.cap, Math.max(0, w.level * w.cap + gathered - used)) : null;
  const season = spells.reduce((t, s) => t + s.m3, 0);
  const seasonMm = spells.reduce((t, s) => t + s.mm, 0);
  const normal = d.normal ? gain(d.normal) : null;
  const next = d.next ? { ...d.next, lo: gain(d.next.min), hi: gain(d.next.max) } : null;
  return {
    vol, pct: vol != null ? Math.round((vol / w.cap) * 100) : null, lasts: vol != null && perDay ? Math.floor((vol * 1000) / perDay) : null,
    last: spells[0] ?? null, spells, season, seasonMm, normal, next,
    after: next && vol != null ? Math.round((Math.min(w.cap, vol + (next.lo + next.hi) / 2) / w.cap) * 100) : null,
  };
}

const placeQ = (w, ctx) => (w.place ? `lat=${w.place.lat}&lon=${w.place.lon}` : ctx.placeQuery());
const placeName = (w, ctx) => w.place?.name ?? ctx.city.name;
const whenDays = (n) => (!n.from ? 'في الأيام القادمة' : n.to && n.to !== n.from ? `${F.relativeDay(n.from)}–${F.relativeDay(n.to)}` : F.relativeDay(n.from));

export async function wellsPage(el, ctx, cancelled) {
  const w = settings.well;
  if (!w) { ctx.navigate('/well-setup'); return null; }
  el.innerHTML = `<div class="page">${header('بئري', `حصاد مياه الأمطار · ${esc(placeName(w, ctx))}`, { back: '/', actions: `<a class="icon-btn" href="/well-setup" data-link aria-label="تعديل البئر">${icon('edit')}</a>` })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  const load = async () => {
    try {
      const r = await api(`/api/wells?${placeQ(w, ctx)}`);
      if (cancelled()) return;
      const d = r.data;
      const s = wellState(w, d);
      const top = Math.max(1, ...s.spells.map((x) => x.mm));
      slot.innerHTML = staleBanner(r) + `
        <div class="sol-sys">🏠 سطح <b>${w.area} م²</b>${w.cap ? ` · بئر <b>${w.cap} م³</b>` : ''} <a class="link-btn" href="/well-setup" data-link>تعديل</a></div>
        ${s.vol != null ? `<section class="card well-hero"><div class="row" style="gap:16px;align-items:center">
            <div class="well-tank" aria-hidden="true"><div class="w" style="height:${s.pct}%"></div><span>${s.pct}%</span></div>
            <div class="grow"><div class="small muted">في البئر تقريباً</div>
              <div class="sol-big"><b>${m3(s.vol)}</b> م³ <span class="small">من ${w.cap}</span></div>
              <div class="small">≈ ${litres(s.vol)} لتر${s.lasts != null ? ` · تكفي عائلتك نحو ${s.lasts} يوماً` : ''}</div>
              ${s.last ? `<div class="well-plus">+${m3(s.last.m3)} م³ من المنخفض الأخير</div>` : ''}</div></div>
            <p class="tiny muted" style="margin:8px 0 0">تقدير من المطر على سطحك منذ آخر مرة ضبطت فيها المستوى (${esc(dm(w.setAt))})، ناقص الاستهلاك.</p></section>` : ''}
        ${s.next ? `<section class="card"><h2>🌧️ المنخفض القادم · ${esc(whenDays(s.next))}</h2>
            <div class="sea-sub"><span>مطر متوقع</span><b>${F.ltr(`${Math.round(s.next.min)}–${Math.round(s.next.max)}`)} ملم</b></div>
            <div class="sea-sub"><span>يجمع سطحك</span><b>${F.ltr(`${m3(s.next.lo)}–${m3(s.next.hi)}`)} م³</b></div>
            <p class="small muted" style="margin:6px 0 0">حسب نماذج IMS (ICON وCOSMO وECMWF).${s.after != null ? ` البئر سيصل نحو ${s.after}%.` : ''}</p></section>
          <div class="notice well-tip"><span style="font-size:22px">🧹</span><div class="small">نظّف المزاريب قبل المطر وحوّل أول 10 دقائق منه بعيداً عن البئر: تغسل الغبار عن السطح.</div></div>` : ''}
        <section class="card"><h2>هذا الموسم <span class="small muted">منذ ${esc(dm(d.seasonStart))}</span></h2>
          <div class="sea-sub"><span>مطر الموسم في منطقتك</span><b>${Math.round(s.seasonMm)} ملم${d.normal ? ` · المعدل السنوي ${d.normal}` : ''}</b></div>
          <div class="sea-sub"><span>ما جمعه سطحك</span><b>${m3(s.season)} م³</b></div>
          ${s.normal ? `<div class="sol-track" style="margin-top:6px"><b class="well-bar" style="width:${Math.min(100, Math.max(3, (s.season / s.normal) * 100)).toFixed(0)}%"></b></div>
            <p class="small muted" style="margin:6px 0 0">${Math.round((s.season / s.normal) * 100)}% من موسم كامل عادي (≈ ${m3(s.normal)} م³)</p>` : ''}</section>
        ${s.spells.length ? `<section class="card"><h2>المنخفضات هذا الموسم</h2>${s.spells.map((x) => `<div class="well-ev">
            <span class="grow"><b>${esc(spellDates(x))}</b><small>${x.station ? `محطة <bdi data-raw>${esc(x.station)}</bdi>` : 'تقدير النموذج (لا محطة قريبة)'}</small></span>
            <span class="sol-track well-track"><b class="well-bar" style="width:${Math.max(4, (x.mm / top) * 100).toFixed(0)}%"></b></span>
            <span class="well-mm"><b>${Math.round(x.mm)} ملم</b><small>جمع ${m3(x.m3)} م³</small></span></div>`).join('')}</section>` : ''}
        <p class="tiny muted center">الحساب: كل 1 ملم مطر على 1 م² = 1 لتر، ناقص نحو ${Math.round((1 - (KEEP[w.roof] ?? 0.8)) * 100)}% تضيع (تبخّر، رشح، تسرّب). المطر من كميات الأمطار المسجّلة لأقرب محطة لمراسلي طقس الوطن، أو من نموذج Open-Meteo حيث لا محطة قريبة.</p>`;
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, { retry: load });
}

export async function wellSetup(el, ctx) {
  const saved = settings.well;
  const w = saved ? { ...saved } : { area: 150, cap: 80, level: 0.5, people: 5, roof: 'concrete', use: 'all', place: null, setAt: F.todayIso() };
  el.innerHTML = `<div class="page">${header('إعداد البئر', 'تُحفظ على جهازك فقط', { back: saved ? '/well' : '/more' })}<div id="slot"></div></div>`;
  const slot = el.querySelector('#slot');
  const pills = (key, opts) => `<div class="pills">${Object.entries(opts).map(([v, label]) => `<button class="pill" data-action="set" data-k="${key}" data-v="${v}" aria-pressed="${String(w[key]) === v}">${esc(label)}</button>`).join('')}</div>`;
  const draw = (msg = '') => {
    const customArea = !AREAS.includes(w.area);
    slot.innerHTML = `<section class="card"><h2>مساحة السطح الذي يصبّ في البئر</h2>
        <div class="pills">${AREAS.map((a) => `<button class="pill" data-action="num" data-k="area" data-v="${a}" aria-pressed="${w.area === a}">${a} م²</button>`).join('')}
          <label class="pill sol-other" aria-pressed="${customArea}">رقم آخر <input id="area" type="number" inputmode="numeric" min="10" max="5000" value="${customArea ? w.area : ''}" placeholder="م²"></label></div>
        <p class="tiny muted">طول × عرض السطح (مثلاً 12 × 12.5 = 150 م²). أضف ساحة البيت إن كانت تصبّ فيه.</p></section>
      <section class="card"><h2>سعة البئر</h2>
        <div class="pills">${CAPS.map((c) => `<button class="pill" data-action="num" data-k="cap" data-v="${c}" aria-pressed="${w.cap === c}">${c} م³</button>`).join('')}
          <button class="pill" data-action="num" data-k="cap" data-v="0" aria-pressed="${!w.cap}">لا أعرف</button></div>
        ${w.cap ? `<h2 style="margin-top:12px">كم فيه الآن تقريباً؟</h2>${pills('level', LEVELS)}` : ''}</section>
      <section class="card"><div class="row"><h2 class="grow">عدد أفراد الأسرة</h2>
          <button class="icon-btn" data-action="people" data-v="-1" aria-label="أقل">−</button><b style="min-width:28px;text-align:center">${w.people}</b><button class="icon-btn" data-action="people" data-v="1" aria-label="أكثر">+</button></div>
        <h2 style="margin-top:10px">تستعمل مياه البئر لـ</h2>${pills('use', USES)}
        <h2 style="margin-top:10px">نوع السطح</h2>${pills('roof', ROOFS)}</section>
      <section class="card"><h2>المكان</h2><div class="farm-where">${icon('pin', 18)} <span class="grow">${esc(w.place?.name ?? `${ctx.city.name} (مدينتي)`)}</span></div>
        <button class="btn" data-action="gps">${icon('locate', 18)} استخدم موقعي الآن (وأنا في البيت)</button>
        ${w.place ? `<button class="link-btn" data-action="here">أو مكاني المختار في التطبيق: ${esc(ctx.city.name)}</button>` : ''}
        ${msg ? `<div class="small" role="alert">${esc(msg)}</div>` : ''}</section>
      <div class="farm-actions"><button class="btn primary" data-action="save">حفظ</button>
        ${saved ? '<button class="link-btn danger" data-action="forget">احذف البئر من هذا الجهاز</button>' : ''}</div>
      <p class="tiny muted center">تُحفظ الإعدادات على هاتفك فقط. اضبط المستوى من جديد متى عرفته بالضبط.</p>`;
  };
  const readArea = () => {
    const a = parseFloat(slot.querySelector('#area')?.value);
    if (a >= 10 && a <= 5000) w.area = Math.round(a);
  };
  draw();
  return actions(el, {
    num: (t) => { readArea(); w[t.dataset.k] = Number(t.dataset.v) || null; if (t.dataset.k === 'area') slot.querySelector('#area').value = ''; draw(); },
    set: (t) => { readArea(); w[t.dataset.k] = t.dataset.k === 'level' ? Number(t.dataset.v) : t.dataset.v; draw(); },
    people: (t) => { readArea(); w.people = Math.min(30, Math.max(1, w.people + Number(t.dataset.v))); draw(); },
    here: () => { readArea(); w.place = null; draw(); },
    gps: async (t) => {
      readArea();
      t.disabled = true;
      try { const p = await ctx.locate(); w.place = { name: p.name, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) }; draw(); } catch (e) { draw(e.message); }
    },
    save: () => {
      readArea();
      // A new level (or a first setup) starts the count from today; other changes keep it.
      if (!saved || saved.level !== w.level || saved.cap !== w.cap) w.setAt = F.todayIso();
      settings.well = w;
      ctx.navigate('/well');
    },
    forget: () => { settings.well = null; ctx.navigate('/more'); },
  });
}

/** The home card: after a spell (within a week) or before one, for those who set up their well. */
export async function loadWellHome(box, ctx, cancelled) {
  const w = settings.well;
  if (!box || !w) return;
  try {
    const d = (await api(`/api/wells?${placeQ(w, ctx)}`)).data;
    if (cancelled()) return;
    const s = wellState(w, d);
    const recent = s.last && daysBetween(s.last.to ?? s.last.from, d.today) <= 7;
    if (!recent && !s.next) return;
    const head = recent ? 'بئرك بعد المنخفض' : 'بئرك والمنخفض القادم';
    box.innerHTML = `<div class="row"><span style="font-size:20px">💧</span><h2 class="grow">${head}</h2><a class="link-btn" href="/well" data-link>التفاصيل ${icon('forward', 16)}</a></div>
      ${recent ? `<div class="rn-big"><b>+${m3(s.last.m3)}</b><span>م³ (${litres(s.last.m3)} لتر)${s.pct != null ? ` · البئر ≈ ${s.pct}%` : ''}</span></div>` : s.pct != null ? `<div class="rn-big"><b>${s.pct}%</b><span>في البئر تقريباً</span></div>` : ''}
      ${s.next ? `<p class="small" style="margin:0">${recent ? 'والمنخفض القادم' : 'المنخفض القادم'} ${esc(whenDays(s.next))} قد يضيف ${F.ltr(`${m3(s.next.lo)}–${m3(s.next.hi)}`)} م³.</p>` : ''}`;
    box.hidden = false;
  } catch { /* stays hidden */ }
}

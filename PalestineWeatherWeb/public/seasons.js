// «المواسم الشعبية»: the Palestinian folk calendar's winter (المربعانية and the four سعود), what
// each season is known for, and how it really is at the chosen place: its 30-year normal, last
// year's, and this year's so far.
import { api } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';
import { COLORS as SHARE, openPageShare, shareButton } from './pageshare.js';

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const dm = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
/** «22 كانون الأول – 30 كانون الثاني», or «1–13 شباط» inside one month. */
export const span = (s) => (s.startDate.slice(5, 7) === s.endDate.slice(5, 7)
  ? `${+s.startDate.slice(8, 10)}–${dm(s.endDate)}` : `${dm(s.startDate)} – ${dm(s.endDate)}`);
const days = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n <= 10 ? `${n} أيام` : `${n} يوماً`);
const COLORS = { marbaniyeh: '#3d6d99', dhabeh: '#5a7fa3', bala: '#4f8fb3', saud: '#5b9a6b', khabaya: '#9a8a4f' };

/** How a finished season compared with its normal. */
export function verdict(last, normal) {
  if (!last || !normal?.rain) return null;
  const pct = Math.round(((last.rain - normal.rain) / normal.rain) * 100);
  return { pct, text: pct >= 10 ? `أكثر من المعدل ${pct}%` : pct <= -10 ? `أقل من المعدل ${-pct}%` : 'قريب من المعدل' };
}

/** The winter from 1 December to the end of سعد الخبايا, as coloured bands with today marked. */
function timeline(d) {
  const main = d.seasons.filter((s) => !s.extra);
  const first = `${main[0].startDate.slice(0, 4)}-12-01`;
  const last = main.at(-1).endDate;
  const total = (Date.parse(last) - Date.parse(first)) / 864e5 + 1;
  const width = (a, b) => (((Date.parse(b) - Date.parse(a)) / 864e5 + 1) / total) * 100;
  const short = { marbaniyeh: 'المربعانية', dhabeh: 'ذابح', bala: 'بلع', saud: 'السعود', khabaya: 'الخبايا' };
  const autumnEnd = new Date(Date.parse(main[0].startDate) - 864e5).toISOString().slice(0, 10);
  const gap = new Date(Date.parse(main[0].endDate) + 864e5).toISOString().slice(0, 10);
  const bands = [[first, autumnEnd, 'أواخر الخريف', '#7a6a55'], [main[0].startDate, main[0].endDate, short.marbaniyeh, COLORS.marbaniyeh]];
  if (gap < main[1].startDate) bands.push([gap, new Date(Date.parse(main[1].startDate) - 864e5).toISOString().slice(0, 10), '', COLORS.marbaniyeh]);
  main.slice(1).forEach((s) => bands.push([s.startDate, s.endDate, short[s.id], COLORS[s.id]]));
  const pos = (Date.parse(d.today) - Date.parse(first)) / 864e5 / total;
  const marker = pos >= 0 && pos <= 1 ? `<span class="sea-now" style="right:${(pos * 100).toFixed(1)}%"></span>` : '';
  return `<div class="sea-tl">${bands.map(([a, b, label, c]) => `<div style="flex:0 0 ${width(a, b).toFixed(2)}%;background:${c}">${label}</div>`).join('')}${marker}</div>
    <div class="sea-months small muted"><span>كانون الأول</span><span>كانون الثاني</span><span>شباط</span><span>آذار</span></div>`;
}

function heroCard(d, where) {
  const cur = d.seasons.find((s) => s.id === d.current);
  const next = d.seasons.find((s) => s.id === d.next);
  if (cur) {
    const n = cur.now;
    return `<section class="sea-hero"><div class="small">${esc(F.arabicDate(d.today))}</div>
      <h2>${cur.icon} ${esc(cur.name)} · اليوم ${n.day} من ${cur.length}</h2>
      <div class="sea-count"><div><b>${Math.round(n.rain)}</b><span>ملم حتى الآن</span></div><div><b>${Math.round(n.normalSoFar)}</b><span>المعدل حتى اليوم</span></div><div><b>${cur.length - n.day}</b><span>يوماً باقية</span></div></div>
      <div class="sea-quote">«${esc(cur.sayings[0])}»</div><p class="small">${esc(cur.about)}</p></section>`;
  }
  if (!next) return '';
  return `<section class="sea-hero"><div class="small">${esc(F.arabicDate(d.today))}</div>
    <h2>${esc(next.name)} ${next.startsIn <= 21 ? 'على الأبواب' : 'القادمة'}</h2>
    <div class="sea-count"><div><b>${next.startsIn}</b><span>${next.startsIn === 1 ? 'يوم' : 'يوماً'} حتى تبدأ</span></div><div><b>${next.length}</b><span>يوماً مدتها</span></div><div><b>${F.ltr(`${+next.startDate.slice(8, 10)}/${+next.startDate.slice(5, 7)}`)}</b><span>أول أيامها</span></div></div>
    <div class="sea-quote">«${esc(next.sayings[0])}»</div><p class="small">${esc(next.about.split('.')[0])}.</p></section>`;
}

export async function seasonsPage(el, ctx, cancelled) {
  const id = new URLSearchParams(location.search).get('s');
  el.innerHTML = `<div class="page">${header('المواسم الشعبية', `كما عدّها أجدادنا · ${esc(ctx.city.name)}`, { back: id ? '/seasons' : '/', actions: shareButton() })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  let shown = null;
  const load = async () => {
    try {
      const r = await api(`/api/seasons?${ctx.placeQuery()}`);
      if (cancelled()) return;
      const d = r.data;
      const where = d.place?.name ?? ctx.city.name;
      const s = id && d.seasons.find((x) => x.id === id);
      shown = seasonsShare(d, where);
      el.querySelector('[data-action="page-share"]').hidden = !shown;
      slot.innerHTML = staleBanner(r) + (s ? seasonDetail(s, where, d) : `${heroCard(d, where)}
        <section class="card"><div class="row"><h2 class="grow">الشتاء في التقويم الشعبي</h2><span class="small muted">تقريبي</span></div>${timeline(d)}
          <p class="tiny muted">الخمسينية = السعود الأربعة (50 يوماً بعد المربعانية)</p></section>
        <section class="card"><h2>المواسم</h2>${d.seasons.map((x) => `<a class="sea-row" href="/seasons?s=${x.id}" data-link>
            <span class="sea-ic" style="background:${COLORS[x.id] ?? '#6b5a8a'}">${x.icon}</span>
            <span class="grow"><b>${esc(x.name)}</b>${x.id === d.current ? ' <span class="sea-tag">الآن</span>' : ''}<small>${x.extra ? 'آخر شباط وأول آذار' : esc(span(x))} · «${esc(x.short)}»</small></span>${icon('forward', 18)}</a>`).join('')}</section>
        <p class="tiny muted center">المواعيد تقريبية بحسب التقويم الشعبي المتداول في فلسطين، وتختلف قليلاً بين منطقة وأخرى.</p>`);
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, { retry: load, 'page-share': () => shown && openPageShare(shown) });
}

/** The page as a picture to share: the season we are in and the days left, or the next one and the days until it starts. */
export function seasonsShare(d, where) {
  const cur = d.seasons.find((s) => s.id === d.current);
  const next = d.seasons.find((s) => s.id === d.next);
  const date = F.arabicDate(d.today);
  const base = (title, big, bigUnit, tiles, saying, message) => ({
    kind: 'المواسم الشعبية', title, sub: `${where} · ${date}`, big, bigUnit, tiles,
    text: saying ? `«${saying}»` : null, footer: 'كما عدّها أجدادنا', colors: SHARE.winter, path: 'seasons', message,
  });
  const say = (s) => (s.sayings?.[0] ? ` · «${s.sayings[0]}»` : '');
  if (cur?.now) {
    const n = cur.now;
    const left = cur.length - n.day;
    return base(`${cur.name} · اليوم ${n.day} من ${cur.length}`, `${left}`, 'يوماً باقية', [
      { label: 'المطر حتى الآن', value: `${Math.round(n.rain)} ملم` },
      { label: 'المعدل حتى اليوم', value: `${Math.round(n.normalSoFar)} ملم` },
      { label: 'تنتهي', value: dm(cur.endDate) },
    ], cur.sayings?.[0], `${cur.name} في ${where}: اليوم ${n.day} من ${cur.length}، وباقي ${days(left)}${say(cur)} — طقس الوطن`);
  }
  if (next && next.startsIn != null) {
    const after = d.seasons[d.seasons.indexOf(next) + 1];
    return base(`${next.name} ${next.startsIn <= 21 ? 'على الأبواب' : 'القادمة'}`, `${next.startsIn}`, 'يوماً حتى تبدأ', [
      { label: 'أول أيامها', value: `${+next.startDate.slice(8, 10)}/${+next.startDate.slice(5, 7)}` },
      { label: 'مدتها', value: days(next.length) },
      after && { label: 'بعدها', value: after.name },
    ].filter(Boolean), next.sayings?.[0], `${next.name} بعد ${days(next.startsIn)} (${dm(next.startDate)})${say(next)} — طقس الوطن`);
  }
  return null;
}

function seasonDetail(s, where, d) {
  const v = verdict(s.last?.complete ? s.last : null, s.normal);
  const y = s.last ? `${s.last.year - 1}–${s.last.year}` : '';
  return `<section class="sea-hero"><h2>${s.icon} ${esc(s.name)}</h2><div class="small">${esc(span(s))} · ${days(s.length)}</div>
      ${s.sayings.map((x) => `<div class="sea-quote">«${esc(x)}»</div>`).join('')}<p class="small">${esc(s.about)}</p></section>
    ${s.now ? `<section class="card"><h2>${esc(s.name)} هذا العام في ${esc(where)}</h2>
      <div class="sea-sub"><span>اليوم</span><b>${s.now.day} من ${s.length}</b></div>
      <div class="sea-sub"><span>المطر حتى الآن</span><b>${Math.round(s.now.rain)} ملم من معدل ${Math.round(s.now.normalSoFar)} حتى اليوم</b></div>
      ${s.now.coming >= 1 ? `<div class="sea-sub"><span>متوقع في الأيام القادمة</span><b>≈ ${Math.round(s.now.coming)} ملم</b></div>` : ''}
      ${s.now.coldest ? `<div class="sea-sub"><span>أبرد ليلة حتى الآن</span><b>${F.deg(s.now.coldest.t)} · ${esc(dm(s.now.coldest.date))}</b></div>` : ''}</section>` : ''}
    ${s.normal ? `<section class="card"><div class="row"><h2 class="grow">${esc(s.name)} في ${esc(where)} عادةً</h2><span class="small muted">معدل 30 سنة</span></div>
      <div class="sea-stats"><div><small>العظمى</small><b>${F.deg(s.normal.max)}</b></div><div><small>الصغرى</small><b>${F.deg(s.normal.min)}</b></div><div><small>المطر</small><b>≈ ${s.normal.rain} ملم</b></div></div>
      <div class="sea-sub"><span>أيام ماطرة في المتوسط</span><b>${days(s.normal.wet)}</b></div></section>` : ''}
    ${s.last?.complete ? `<section class="card"><h2>${esc(s.name)} الماضية (${F.ltr(y)})</h2>
      <div class="sea-sub"><span>المطر في ${esc(where)}</span><b>${Math.round(s.last.rain)} ملم${v ? ` · ${v.text}` : ''}</b></div>
      ${s.last.coldest ? `<div class="sea-sub"><span>أبرد ليلة</span><b>${F.deg(s.last.coldest.t)} · ${esc(dm(s.last.coldest.date))}</b></div>` : ''}
      ${s.id === 'marbaniyeh' && v ? `<div class="sea-sub"><span></span><b>${v.pct >= -10 ? '«ربّعت» العام الماضي 🌧️' : '«قطّعت» العام الماضي ☀️'}</b></div>` : ''}</section>` : ''}
    <section class="card"><h2>نصائح الموسم</h2>${s.tips.map((t) => `<p class="small" style="margin:6px 0">${esc(t)}</p>`).join('')}</section>
    <p class="tiny muted center">المواعيد والأرقام تقريبية.</p>`;
}

/** The home card: during a season, or in the three weeks before the المربعانية. */
/** The folk seasons are winter's: the home card shows from 15 October to the end of March. */
export const seasonsOnHome = (iso) => { const md = iso.slice(5, 10); return md >= '10-15' || md < '04-01'; };

export async function loadSeasonsHome(box, ctx, cancelled) {
  if (!box || !seasonsOnHome(F.todayIso())) return;
  try {
    const r = await api(`/api/seasons?${ctx.placeQuery()}`);
    const d = r.data;
    if (cancelled()) return;
    const cur = d.seasons.find((s) => s.id === d.current);
    const next = d.seasons.find((s) => s.id === d.next);
    let body;
    if (cur) {
      const n = cur.now;
      body = `<div class="row"><span style="font-size:20px">${cur.icon}</span><h2 class="grow">${esc(cur.name)} · اليوم ${n.day} من ${cur.length}</h2><a class="link-btn" href="/seasons?s=${cur.id}" data-link>التفاصيل ${icon('forward', 16)}</a></div>
        <div class="rn-big"><b>${Math.round(n.rain)}</b><span>ملم المطر حتى الآن${cur.normal ? ` من معدل ${cur.normal.rain}` : ''}</span></div>
        <p class="small" style="margin:0">«${esc(cur.short)}»${n.coming >= 5 ? `: والتوقعات تُظهر نحو ${Math.round(n.coming)} ملم في الأيام القادمة.` : ''}</p>`;
    } else if (next?.id === 'marbaniyeh' && next.startsIn <= 21) {
      body = `<div class="row"><span style="font-size:20px">❄️</span><h2 class="grow">المربعانية بعد ${days(next.startsIn)}</h2><a class="link-btn" href="/seasons" data-link>المواسم ${icon('forward', 16)}</a></div>
        <p class="small" style="margin:0">«${esc(next.sayings[0])}» · ${esc(span(next))}</p>`;
    } else return;
    box.innerHTML = body;
    box.hidden = false;
  } catch { /* stays hidden */ }
}

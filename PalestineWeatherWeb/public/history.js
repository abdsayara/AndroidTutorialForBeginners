// «هذا اليوم عبر السنين»: today's weather against the same date in every year since 1950 at the
// nearest city: the normal, where today ranks, the records, the recent years and the season so far.
import { api } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';
import { COLORS, openPageShare, shareButton } from './pageshare.js';

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
/** «8 كانون الأول». */
export const dm = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
/** A temperature difference in the chosen unit: «4°». */
const delta = (c) => F.ltr(`${Math.round(Math.abs(F.units.temp === 'f' ? c * 1.8 : c))}°`);
const signed = (c) => F.ltr(`${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.round(Math.abs(F.units.temp === 'f' ? c * 1.8 : c))}°`);

/** The hero's headline: warmer or colder than the normal. */
export function headline(d) {
  if (d.anomaly == null) return '';
  if (d.anomaly >= 1) return `أدفأ من المعدل بـ ${delta(d.anomaly)} ${d.anomaly >= 3 ? '🔥' : ''}`;
  if (d.anomaly <= -1) return `أبرد من المعدل بـ ${delta(d.anomaly)} ${d.anomaly <= -3 ? '🥶' : ''}`;
  return 'قريب من المعدل لهذا اليوم';
}

function rankLine(d) {
  const day = dm(d.date);
  if (!d.rank) return '';
  if (d.rank.cold === 1) return `الأبرد بين كل أيام ${day} في السجل.`;
  if (d.rank.warm === 1) return `الأدفأ بين كل أيام ${day} في السجل.`;
  if (d.rank.cold <= 10) return `من أبرد 10 أيام ${day} في السجل.`;
  if (d.rank.warm <= 10) return `من أدفأ 10 أيام ${day} في السجل.`;
  return `أدفأ من ${d.percentile}% من السنوات.`;
}

/** The last 30 years' highs on this date as bars (oldest on the right), with the normal and today. */
function chart(d) {
  const v = d.chart;
  if (!v.length) return '';
  const W = 360, H = 150, top = 12, bottom = 18;
  const all = [...v.map((p) => p.max), d.normal?.max, d.today?.max].filter((x) => x != null);
  const lo = Math.min(...all) - 3, hi = Math.max(...all) + 2;
  const y = (t) => top + (1 - (t - lo) / (hi - lo)) * (H - top - bottom);
  const step = W / (v.length + 1.5);
  const bars = v.map((p, i) => {
    const x = W - (i + 1) * step;
    const warm = d.normal && p.max >= d.normal.max;
    return `<rect x="${(x - step * 0.36).toFixed(1)}" y="${y(p.max).toFixed(1)}" width="${(step * 0.72).toFixed(1)}" height="${(H - bottom - y(p.max)).toFixed(1)}" rx="2" class="${warm ? 'his-warm' : 'his-cold'}"><title>${p.year}: ${p.max}°</title></rect>`;
  }).join('');
  const tx = W - (v.length + 1) * step;
  const today = d.today ? `<rect x="${(tx - step * 0.4).toFixed(1)}" y="${y(d.today.max).toFixed(1)}" width="${(step * 0.8).toFixed(1)}" height="${(H - bottom - y(d.today.max)).toFixed(1)}" rx="2" class="his-today"/>` : '';
  const normal = d.normal ? `<line x1="0" x2="${W}" y1="${y(d.normal.max).toFixed(1)}" y2="${y(d.normal.max).toFixed(1)}" class="his-norm"/>` : '';
  const years = [v[0], v[Math.floor(v.length / 2)], v.at(-1)].map((p) => {
    const i = v.indexOf(p);
    return `<text x="${(W - (i + 1) * step).toFixed(1)}" y="${H - 4}" text-anchor="middle">${p.year}</text>`;
  }).join('');
  return `<svg class="his-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="العظمى في هذا اليوم خلال آخر ${v.length} سنة">${bars}${today}${normal}${years}</svg>`;
}

function trendLine(t) {
  if (t == null) return '';
  if (t >= 0.5) return `الأيام تزداد دفئاً: ${signed(t)} منذ التسعينات`;
  if (t <= -0.5) return `الأيام أبرد مما كانت: ${signed(t)} منذ التسعينات`;
  return 'لا تغيّر يُذكر منذ التسعينات';
}

function seasonCard(s) {
  if (!s) return '';
  let note = '';
  if (s.since?.kind === 'wettest') note = s.since.year ? `أغزر بداية موسم منذ ${s.since.year}.` : 'أغزر بداية موسم في السجل.';
  else if (s.since?.kind === 'driest') note = s.since.year ? `أقل بداية موسم مطراً منذ ${s.since.year}.` : 'أقل بداية موسم مطراً في السجل.';
  return `<section class="card"><div class="row"><h2 class="grow">الموسم حتى اليوم</h2><span class="small muted">منذ 1 أيلول</span></div>
    <div class="sea-stats"><div><small>هذا الموسم</small><b>${F.rain(s.total)}</b></div><div><small>المعدل حتى اليوم</small><b>${F.rain(s.normal)}</b></div>${s.last != null ? `<div><small>الموسم الماضي</small><b>${F.rain(s.last)}</b></div>` : ''}</div>
    ${note ? `<p class="small" style="margin:4px 0 0">${note}</p>` : ''}</section>`;
}

function page(d, where) {
  const day = dm(d.date);
  const t = d.today, n = d.normal, r = d.records;
  const pos = Math.min(98, Math.max(2, d.percentile ?? 50));
  return `<section class="his-hero"><div class="small">اليوم، ${esc(F.arabicDate(d.date))}</div>
      <h2>${headline(d)}</h2>
      ${t && n ? `<div class="his-cmp"><div><small>العظمى اليوم</small><b>${F.deg(t.max)}</b></div><div><small>المعدل لهذا اليوم</small><b>${F.deg(n.max)}</b></div><div><small>الصغرى اليوم</small><b>${F.deg(t.min)}</b><small>المعدل ${F.deg(n.min)}</small></div></div>` : ''}
      ${d.rank ? `<div class="small">أين يقع اليوم بين كل ${esc(day)} منذ ${d.firstYear}:</div>
      <div class="his-gauge" aria-hidden="true"><i style="left:${pos}%"></i></div>
      <div class="his-ends small"><span>الأدفأ</span><span>الأبرد</span></div>
      <div><b>${rankLine(d)}</b></div>` : ''}</section>
    <section class="card"><div class="row"><h2 class="grow">العظمى في ${esc(day)}، آخر ${d.chart.length} سنة</h2></div>${chart(d)}
      <div class="his-legend small"><span><i class="his-norm-key"></i> المعدل ${F.deg(n?.max)}</span>${t ? `<span><i class="his-today-key"></i> اليوم ${F.deg(t.max)}</span>` : ''}</div>
      <p class="small" style="margin:6px 0 0">${trendLine(d.trend)}</p></section>
    <section class="card"><h2>الأرقام القياسية لهذا اليوم</h2>
      ${r.warm ? `<div class="his-rec"><span class="his-ic" style="background:var(--amber-tint)">🔥</span><span><b>الأدفأ</b><small>${esc(day)} ${r.warm.year}</small></span><b>${F.deg(r.warm.value)}</b></div>` : ''}
      ${r.cold ? `<div class="his-rec"><span class="his-ic" style="background:var(--blue-tint)">❄️</span><span><b>الأبرد</b><small>${esc(day)} ${r.cold.year}</small></span><b>${F.deg(r.cold.value)}</b></div>` : ''}
      ${r.wet ? `<div class="his-rec"><span class="his-ic" style="background:var(--blue-tint)">🌧️</span><span><b>الأغزر مطراً</b><small>${esc(day)} ${r.wet.year}</small></span><b>${F.rain(r.wet.value)}</b></div>` : ''}
      ${r.snow.count ? `<div class="his-rec"><span class="his-ic" style="background:var(--blue-tint)">🌨️</span><span><b>ثلج</b><small>تساقط في هذا اليوم ${r.snow.count === 1 ? 'مرة واحدة' : r.snow.count === 2 ? 'مرتين' : `${r.snow.count} مرات`} منذ ${d.firstYear}</small></span><b>${r.snow.last}</b></div>` : ''}
      ${d.rainyShare != null ? `<p class="small muted" style="margin:6px 0 0">في ${d.rainyShare}% من السنوات أمطرت ${esc(where)} في ${esc(day)}.</p>` : ''}</section>
    <section class="card"><h2>السنوات الأخيرة</h2>
      <div class="his-yr his-yr-head small muted"><span>السنة</span><span>الطقس</span><span>العظمى</span><span>المطر</span></div>
      ${d.recent.map((y) => `<div class="his-yr"><b>${y.year}</b><span>${y.icon} ${esc(y.word)}</span><span>${F.deg(y.max)}</span><span>${y.rain ? F.rain(y.rain) : '—'}</span></div>`).join('')}</section>
    ${seasonCard(d.season)}
    <p class="tiny muted center">الأرقام تقريبية لأقرب مدينة: ${esc(where)}. المعدل: 1991–2020.</p>`;
}

export async function historyPage(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('هذا اليوم عبر السنين', ctx.city.name, { back: true, actions: shareButton() })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  let shown = null;
  const load = async () => {
    try {
      const r = await api(`/api/history?${ctx.placeQuery()}`);
      if (cancelled()) return;
      const d = r.data;
      const where = d.place?.name ?? ctx.city.name;
      shown = [d, where];
      const sub = el.querySelector('.header .subtitle');
      if (sub) sub.textContent = `${dm(d.date)} · ${where} · سجل ${d.firstYear}–${d.lastYear}`;
      slot.innerHTML = staleBanner(r) + page(d, where);
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, { retry: load, 'page-share': () => shown && openPageShare(historyShare(...shown)) });
}

/** The page as a picture to share: how far today is from the normal, with the normal and the records. */
export function historyShare(d, where) {
  const a = d.anomaly;
  const word = a == null ? null : a >= 1 ? 'أدفأ من المعدل لهذا اليوم' : a <= -1 ? 'أبرد من المعدل لهذا اليوم' : 'قريب من المعدل لهذا اليوم';
  const r = d.records ?? {};
  const tiles = [
    d.today && { label: 'المتوقعة', value: F.deg(d.today.max) },
    d.normal && { label: 'المعدل', value: F.deg(d.normal.max) },
    r.warm && { label: 'الأدفأ', value: F.deg(r.warm.value), sub: `${r.warm.year}` },
    r.cold && { label: 'الأبرد', value: F.deg(r.cold.value), sub: `${r.cold.year}` },
  ].filter(Boolean);
  const rain = d.rainyShare != null ? `في ${d.rainyShare}% من السنوات أمطرت ${where} في ${dm(d.date)}.` : null;
  const plainHead = headline(d).replace(/ ?[🔥🥶]/gu, '').trim();
  return {
    kind: 'هذا اليوم عبر السنين', title: where, sub: F.arabicDate(d.date),
    big: a != null && Math.round(a) !== 0 ? signed(a) : null, headline: word ?? plainHead,
    tiles, text: [rankLine(d), rain].filter(Boolean).join(' '),
    footer: d.firstYear ? `منذ ${d.firstYear} حتى اليوم` : 'هذا اليوم عبر السنين',
    colors: COLORS.night, path: 'history',
    message: `هذا اليوم في ${where}: ${plainHead}${d.normal ? `، والمعدل ${F.deg(d.normal.max)}` : ''} — طقس الوطن`,
  };
}

/** The home card's title and line for a notable day, or null on an ordinary one. */
export function homeLine(d) {
  const n = d.notable;
  if (!n || !d.today) return null;
  const day = dm(d.date);
  const t = d.today, r = d.records;
  const facts = `العظمى المتوقعة ${F.deg(t.max)} والمعدل ${F.deg(d.normal?.max)}.${r.warm && r.cold ? ` أدفأ ${day} كان ${F.deg(r.warm.value)} (${r.warm.year})، وأبرده ${F.deg(r.cold.value)} (${r.cold.year}).` : ''}`;
  switch (n.kind) {
    case 'record-warm': return { icon: n.icon, title: `الأدفأ ${day} منذ ${d.firstYear}`, body: facts };
    case 'record-cold': return { icon: n.icon, title: `الأبرد ${day} منذ ${d.firstYear}`, body: facts };
    case 'warm': return { icon: n.icon, title: d.rank?.warm === 1 ? `أدفأ ${day} منذ ${d.firstYear}` : n.since ? `أدفأ ${day} منذ ${n.since}` : `${signed(d.anomaly)} أدفأ من المعدل${d.rank?.warm <= 10 ? ' · من أدفأ 10' : ''}`, body: facts };
    case 'cold': return { icon: n.icon, title: d.rank?.cold === 1 ? `أبرد ${day} منذ ${d.firstYear}` : n.since ? `أبرد ${day} منذ ${n.since}` : `${signed(d.anomaly)} أبرد من المعدل${d.rank?.cold <= 10 ? ' · من أبرد 10' : ''}`, body: facts };
    case 'year-ago': return { icon: n.icon, title: 'قبل عام بالضبط', body: `في ${day} ${n.year} ${n.word === 'ثلج' ? 'تساقط الثلج' : `هطل ${F.rain(n.rain)}`} وكانت العظمى ${F.deg(n.max)}. اليوم: ${F.deg(t.max)} و${esc(t.word)}.` };
    default: return null;
  }
}

/** The home card: one line, only when today stands out against the years. */
export async function loadHistoryHome(box, ctx, cancelled) {
  if (!box) return;
  try {
    const r = await api(`/api/history?${ctx.placeQuery()}`);
    if (cancelled()) return;
    const line = homeLine(r.data);
    if (!line) return;
    box.innerHTML = `<div class="row"><span style="font-size:20px">📅</span><h2 class="grow">هذا اليوم عبر السنين</h2><a class="link-btn" href="/history" data-link>التفاصيل ${icon('forward', 16)}</a></div>
      <div class="his-line"><span>${line.icon}</span><b>${line.title}</b></div>
      <p class="small" style="margin:0">${line.body}</p>`;
    box.hidden = false;
  } catch { /* stays hidden */ }
}

// «البحر»: the waves, wind and water at Palestine's beaches, for fishermen and for the beach.
import { api, settings } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';
import { COLORS, openPageShare, shareButton } from './pageshare.js';

export const STATE = { calm: 'هادئ', moderate: 'متوسط', rough: 'مضطرب' };
const STATE_ICON = { calm: '✅', moderate: '〰️', rough: '🌊' };
const COLOR = { calm: '#4fb3a9', moderate: '#e0b040', rough: '#e07040' };
const m = (v) => (v == null ? '—' : v.toFixed(1));
const range = (a, b) => (Math.abs(a - b) < 0.15 ? `${m(b)} م` : `${F.ltr(`${m(a)}–${m(b)}`)} م`);
const hm = (t) => `${F.clock(t)} ${+t.slice(0, 2) < 12 ? 'ص' : 'م'}`;

/** «مساء الخميس», «صباح الغد»… for a local time. */
export function partOfDay(iso) {
  const h = +iso.slice(11, 13);
  const part = h < 5 ? 'ليل' : h < 12 ? 'صباح' : h < 17 ? 'بعد ظهر' : 'مساء';
  const day = F.relativeDay(iso.slice(0, 10));
  return day === 'اليوم' ? (h < 12 ? 'صباح اليوم' : h < 17 ? 'بعد ظهر اليوم' : 'مساء اليوم') : day === 'غداً' ? `${part} الغد` : `${part} ${day}`;
}

const FROM = ['الشمال', 'الشمال الشرقي', 'الشرق', 'الجنوب الشرقي', 'الجنوب', 'الجنوب الغربي', 'الغرب', 'الشمال الغربي'];

/** The headline and the sentence under it. */
export function seaHeadline(d) {
  const a = d.advice;
  const st = a.today.state;
  const calms = a.calms ? `يهدأ ${partOfDay(a.calms)}` : '';
  const line = `موج ${range(a.today.waveMin, a.today.waveMax)}${a.now.waveDir != null ? ` من ${FROM[Math.round(((a.now.waveDir % 360) + 360) % 360 / 45) % 8]}` : ''}.`;
  const risk = st === 'rough' ? ' خطر على القوارب الصغيرة والسباحة.' : st === 'moderate' ? ' انتبه للقوارب الصغيرة والسباحة.' : ' مناسب للصيد والشاطئ.';
  return { title: `البحر ${STATE[st]}`, calms, line: line + risk };
}

function chart(d) {
  const pts = d.chart;
  const max = Math.max(2.5, ...pts.map((p) => p.wave));
  return `<div class="sea-waves" dir="ltr">${pts.map((p) => {
    const s = p.wave < 1 ? 'calm' : p.wave <= 1.5 ? 'moderate' : 'rough';
    return `<i style="height:${Math.max(4, (p.wave / max) * 100).toFixed(0)}%;background:${COLOR[s]}" title="${p.time.slice(5, 16).replace('T', ' ')}: ${m(p.wave)} م"></i>`;
  }).join('')}</div>
  <div class="sol-axis" dir="ltr"><span>${esc(pts[0] ? 'الآن' : '')}</span><span>${pts[8] ? esc(partOfDay(pts[8].time)) : ''}</span><span>${pts[15] ? esc(partOfDay(pts[15].time)) : ''}</span></div>
  <div class="sol-key small muted"><span><i style="background:${COLOR.calm}"></i>هادئ (&lt;1 م)</span><span><i style="background:${COLOR.moderate}"></i>متوسط</span><span><i style="background:${COLOR.rough}"></i>مضطرب (&gt;1.5 م)</span></div>`;
}

const BOATS = {
  no: 'لا يُنصح بالإبحار بالقوارب الصغيرة (الحسكة): الموج عالٍ أو الرياح قوية.',
  careful: 'الإبحار ممكن بحذر: تابع الموج والرياح قبل الخروج.',
  yes: 'البحر مناسب للإبحار والصيد.',
};
const SWIM = {
  no: 'ممنوعة اليوم: تيارات ساحبة قوية مع هذا الموج.',
  careful: 'بحذر وقرب الشاطئ فقط: الموج متوسط.',
  yes: 'البحر هادئ ومناسب للسباحة.',
};

export async function seaPage(el, ctx, cancelled) {
  let spot = new URLSearchParams(location.search).get('spot') ?? settings.seaSpot ?? null;
  el.innerHTML = `<div class="page">${header('البحر', 'الموج والرياح وحرارة الماء', { back: '/', actions: shareButton() })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  let shown = null;
  const load = async () => {
    try {
      const r = await api(`/api/sea?${spot ? `spot=${spot}` : ctx.placeQuery()}`);
      if (cancelled()) return;
      const d = r.data;
      spot = d.spot.id;
      const a = d.advice;
      const h = seaHeadline(d);
      const today = d.days[0];
      const best = a.best && (a.best.date === today?.date ? `اليوم من ${hm(a.best.from)} حتى ${hm(a.best.to)}` : `${F.relativeDay(a.best.date)} أفضل نافذة: من ${hm(a.best.from)} حتى ${hm(a.best.to)}`);
      shown = seaShare(d, h, best);
      const tabsLeft = slot.querySelector('.rn-tabs')?.scrollLeft;
      slot.innerHTML = staleBanner(r) + `
        <div class="rn-tabs" role="tablist">${d.spots.map((s) => `<button role="tab" data-action="spot" data-id="${s.id}" aria-selected="${s.id === spot}">${esc(s.name)}</button>`).join('')}</div>
        <section class="sea-state" data-s="${a.today.state}">
          <div class="row"><h2 class="grow">🌊 ${h.title}</h2>${h.calms ? `<span class="small">${esc(h.calms)}</span>` : ''}</div>
          <div class="small">${esc(h.line)}</div>
          <div class="sea-count"><div><span>ارتفاع الموج</span><b>${m(a.now.wave)} م</b></div>
            <div><span>الرياح</span><b>${a.now.wind ?? '—'} كم/س</b><span>${esc(a.now.dir)} · هبّات ${a.now.gust ?? '—'}</span></div>
            <div><span>حرارة الماء</span><b>${a.now.sst != null ? F.deg(a.now.sst) : '—'}</b></div></div>
        </section>
        <section class="card"><h2>الموج خلال 48 ساعة <span class="small muted">متر</span></h2>${chart(d)}</section>
        <section class="card"><h2>🎣 للصيادين</h2>
          <p class="small"><b>اليوم</b> ${esc(BOATS[a.boats])}</p>
          ${best ? `<p class="small"><b>${esc(best)}</b>، موج ${m(a.best.wave)} م ورياح ${a.best.wind} كم/س.</p>` : '<p class="small">لا نافذة هادئة واضحة صباحاً في الأيام الثلاثة القادمة.</p>'}
          ${today?.sunrise ? `<div class="sea-sub"><span>الشروق / الغروب</span><b>${hm(today.sunrise)} · ${hm(today.sunset)}</b></div>` : ''}</section>
        <section class="card"><h2>🏖️ للسباحة والمشي على الشاطئ</h2>
          <p class="small">${esc(SWIM[a.swim])}${a.now.sst != null ? ` حرارة الماء ${F.deg(a.now.sst)}.` : ''}</p></section>
        <section class="card"><h2>الأيام القادمة</h2>${d.days.map((x, i) => `<div class="sea-day">
            <span>${i ? esc(F.dayName(x.date)) : 'اليوم'}</span><span><b style="color:${COLOR[x.state]}">${STATE[x.state]}</b> ${STATE_ICON[x.state]}</span>
            <span class="num">${range(x.waveMin, x.waveMax)}</span><span class="small">${esc(x.dir)} ${x.wind ?? ''}</span></div>`).join('')}</section>
        <p class="tiny muted center">للإرشاد فقط: اتّبع تعليمات الجهات الرسمية والدفاع المدني.</p>`;
      const tabs = slot.querySelector('.rn-tabs');
      if (tabsLeft != null) tabs.scrollLeft = tabsLeft;
      else tabs.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, {
    retry: load,
    'page-share': () => shown && openPageShare(shown),
    spot: (t) => { spot = t.dataset.id; settings.seaSpot = spot; load(); },
  });
}

/** The page as a picture to share: the sea's state at the beach, its waves, wind and water, and the best window. */
function seaShare(d, h, best) {
  const n = d.advice.now;
  const sst = n.sst != null ? F.deg(n.sst) : '—';
  return {
    kind: 'البحر', title: d.spot.name, sub: F.arabicDate(), headline: `🌊 ${h.title}`,
    tiles: [{ label: 'الموج', value: `${m(n.wave)} م` }, { label: 'الرياح', value: `${n.wind ?? '—'} كم/س` }, { label: 'الماء', value: sst }],
    text: [h.line, best ? `${best}.` : null].filter(Boolean).join('\n'), footer: 'الموج والرياح لكل شاطئ',
    colors: COLORS.sea, path: 'sea',
    message: `البحر في ${d.spot.name}: ${h.title}، موج ${m(n.wave)} م ورياح ${n.wind ?? '—'} كم/س${n.sst != null ? `، الماء ${sst}` : ''} — طقس الوطن`,
  };
}

/** The home card for those near the coast (the beach within 15 km), or who chose a beach. */
export async function loadSeaHome(box, ctx, cancelled) {
  if (!box) return;
  try {
    const chosen = settings.seaSpot;
    const r = await api(`/api/sea?${ctx.placeQuery()}`);
    if (cancelled()) return;
    if ((r.data.km ?? 99) > 15 && !chosen) return;
    const d = chosen && chosen !== r.data.spot.id ? (await api(`/api/sea?spot=${chosen}`)).data : r.data;
    if (cancelled()) return;
    const a = d.advice;
    const st = a.today.state;
    const h = seaHeadline(d);
    box.innerHTML = st === 'calm'
      ? `<div class="row"><span style="font-size:20px">🌊</span><h2 class="grow">البحر هادئ اليوم · ${esc(d.spot.name)}</h2><a class="link-btn" href="/sea" data-link>${icon('forward', 16)}</a></div>
        <p class="small" style="margin:0">موج ${m(a.now.wave)} م · رياح ${esc(a.now.dir)} ${a.now.wind ?? ''} كم/س${a.now.sst != null ? ` · الماء ${F.deg(a.now.sst)}` : ''}.${a.best?.date === d.days[0]?.date ? ` أفضل وقت للصيد حتى ${hm(a.best.to)}.` : ''}</p>`
      : `<div class="row"><span style="font-size:20px">🌊</span><h2 class="grow">${h.title} · موج ${m(a.today.waveMax)} م</h2><a class="link-btn" href="/sea" data-link>التفاصيل ${icon('forward', 16)}</a></div>
        <div class="sea-mini"><span>الموج <b>${m(a.now.wave)} م</b></span><span>الرياح <b>${a.now.wind ?? '—'}</b> ${esc(a.now.dir)}</span><span>الماء <b>${a.now.sst != null ? F.deg(a.now.sst) : '—'}</b></span></div>
        <p class="small" style="margin:0">${a.boats === 'no' ? 'لا يُنصح بالإبحار اليوم.' : 'أبحر بحذر.'}${h.calms ? ` ${esc(h.calms.replace('يهدأ', 'يهدأ البحر'))}.` : ''}</p>`;
    box.hidden = false;
  } catch { /* stays hidden */ }
}

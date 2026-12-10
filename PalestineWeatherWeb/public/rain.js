// «كميات الأمطار»: the totals the طقس الوطن reporters sent for each rain spell (approved ones
// only), on a map of the stations, ranked, by governorate, and added up for the season.
import { api } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { icon } from './icons.js';
import { OUTER, REGION_LINES, LAKES } from './shape.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';
import { COLORS, openPageShare, shareButton } from './pageshare.js';

const K = Math.cos((31.5 * Math.PI) / 180);
const X = (lon) => (lon - 34.1) * 92 * K;
const Y = (lat) => (33.4 - lat) * 92;
const f = (n) => n.toFixed(1);

// The colour of a spell's total; the season's sums use the same steps three times as wide.
const STEPS = [[10, '#BFE3FF'], [25, '#7CC4FF'], [40, '#3D8FE0'], [60, '#2459C8'], [Infinity, '#7B3FD6']];
const colour = (mm, k = 1) => STEPS.find(([top]) => mm < top * k)[1];
const legend = (k) => `<div class="rn-legend" aria-hidden="true">${STEPS.map(([top, c], i) => {
  const lo = i ? STEPS[i - 1][0] * k : 0;
  const text = i === 0 ? `&lt;${top * k}` : top === Infinity ? `${lo}+` : `${lo}–${top * k}`;
  return `<span><i style="background:${c}"></i>${F.ltr(text)}</span>`;
}).join('')}<span>ملم</span></div>`;

const mm = (v) => `${Math.round(v)} ملم`;
const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, s) => a + s.mm, 0) / xs.length) : 0);

/** The stations as coloured dots on the outline; the five biggest carry their number. */
function stationMap(list, k) {
  const pts = list.filter((s) => s.lat != null);
  // The West Bank by default, wider if a station lies outside it (Gaza, the north).
  let [x0, y0, x1, y1] = [50, 76, 126, 206];
  for (const s of pts) {
    const x = X(s.lon), y = Y(s.lat);
    x0 = Math.min(x0, x - 4); x1 = Math.max(x1, x + 4); y0 = Math.min(y0, y - 4); y1 = Math.max(y1, y + 4);
  }
  const dots = [...pts].reverse().map((s) => `<circle cx="${f(X(s.lon))}" cy="${f(Y(s.lat))}" r="1.7" fill="${colour(s.mm, k)}"><title>${esc(s.name)}: ${mm(s.mm)}</title></circle>`).join('');
  const tops = pts.slice(0, 5).map((s) => `<text x="${f(X(s.lon))}" y="${f(Y(s.lat) - 2.4)}">${Math.round(s.mm)}</text>`).join('');
  return `<div class="rn-map"><svg viewBox="${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}" role="img" aria-label="خريطة كميات الأمطار في المحطات">
    <path d="${OUTER}" class="land"/>${LAKES.map((d) => `<path d="${d}" class="lake"/>`).join('')}
    ${REGION_LINES.map((d) => `<path d="${d}" class="border"/>`).join('')}${dots}${tops}</svg></div>${legend(k)}`;
}

/** Ranked rows, each with a bar against the biggest. */
function rows(list, max, k, total) {
  return list.map((s, i) => `<div class="rn-row">
    <span class="rk">${i + 1}</span>
    <span class="nm"><b data-raw>${esc(s.name)}</b><small><span data-raw>${esc(s.gov)}</span>${total && s.n < total ? ` · ${s.n} من ${total}` : ''}</small></span>
    <span class="rn-track"><span class="rn-bar" style="width:${Math.max(4, (s.mm / max) * 100).toFixed(0)}%;background:${colour(s.mm, k)}"></span></span>
    <span class="mm">${mm(s.mm)}</span></div>`).join('');
}

function byGovernorate(list) {
  const m = new Map();
  for (const s of list) {
    const g = s.gov || '—';
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(s);
  }
  return [...m.entries()].sort((a, b) => avg(b[1]) - avg(a[1]));
}

/** The page as a picture to share: the spell (or the season) shown, its top station and the next ones. */
function rainShare(d, season, ev) {
  if (!d.events.length) return null;
  const spell = d.events[ev] ?? d.events[0];
  const list = [...(season ? d.season : spell.stations)].sort((a, b) => b.mm - a.mm);
  const top = list[0];
  if (!top) return null;
  const title = season ? 'مجموع الموسم' : spell.label.startsWith('منخفض') ? spell.label : `منخفض ${spell.label}`;
  return {
    kind: 'كميات الأمطار', title, sub: `${list.length} محطة`, big: `${Math.round(top.mm)}`, bigUnit: 'ملم',
    headline: `أعلى كمية: ${top.name}`,
    tiles: [...list.slice(1, 3).map((s) => ({ label: s.name, value: `${Math.round(s.mm)}` })), { label: 'المعدل', value: `${avg(list)}` }],
    footer: 'كل الكميات والخريطة', colors: COLORS.rain, path: 'rain',
    message: `كميات الأمطار · ${title}: الأعلى ${top.name} ${mm(top.mm)}${list.slice(1, 5).map((s) => `، ${s.name} ${mm(s.mm)}`).join('')} — طقس الوطن`,
  };
}

export async function rainPage(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('كميات الأمطار', 'قراءات مراسلي طقس الوطن', { back: '/', actions: shareButton() })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  const st = { mode: 'event', ev: 0, list: 'all', gov: null, all: false };
  let r = null;

  // A choice redraws the page without moving it: the tapped control stays where the finger is.
  const draw = (anchor) => {
    const y = window.scrollY;
    const tabsLeft = slot.querySelector('.rn-tabs')?.scrollLeft;
    const key = anchor ? ['action', 'v', 'i', 'g'].filter((k) => anchor.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(anchor.dataset[k])}"]`).join('') : null;
    const top = anchor?.getBoundingClientRect().top;
    render();
    const tabs = slot.querySelector('.rn-tabs');
    if (tabs) {
      if (tabsLeft != null) tabs.scrollLeft = tabsLeft;
      // The chosen spell comes into sight inside the strip only, never by scrolling the page.
      const on = tabs.querySelector('[aria-selected="true"]');
      if (on) {
        const a = on.getBoundingClientRect(), b = tabs.getBoundingClientRect();
        if (a.left < b.left || a.right > b.right) tabs.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
      }
    }
    const same = key && slot.querySelector(key);
    if (same) window.scrollTo({ top: y + same.getBoundingClientRect().top - top, behavior: 'instant' });
    else window.scrollTo({ top: y, behavior: 'instant' });
  };

  const render = () => {
    const { events, season } = r.data;
    if (!events.length) { slot.innerHTML = '<div class="empty">لا توجد قراءات معتمدة بعد لهذا الموسم</div>'; return; }
    const seg = `<div class="rn-seg" role="tablist">
      <button role="tab" data-action="mode" data-v="event" aria-selected="${st.mode === 'event'}">حسب المنخفض</button>
      <button role="tab" data-action="mode" data-v="season" aria-selected="${st.mode === 'season'}">مجموع الموسم</button></div>`;
    let body;
    if (st.mode === 'season') {
      const top = season[0];
      const shown = st.all ? season : season.slice(0, 12);
      body = `<section class="card"><div class="rn-stats">
          <div><b>${Math.round(top.mm)}</b><small>أعلى مجموع · <span data-raw>${esc(top.name)}</span></small></div>
          <div><b>${events.length}</b><small>منخفضات منذ بداية الموسم</small></div>
          <div><b>${season.length}</b><small>محطة</small></div></div></section>
        ${stationMap(season, 3)}
        <section class="card"><h2>مجموع الموسم حتى الآن</h2>${rows(shown, top.mm, 3, events.length)}
          ${season.length > shown.length ? `<button class="link-btn" data-action="all">عرض كل المحطات (${season.length})</button>` : ''}
          <p class="tiny muted">المجموع من القراءات المعتمدة؛ المحطة التي لم تُرسل في كل المنخفضات يُذكر عدد ما أرسلت فيه.</p></section>`;
    } else {
      const ev = events[st.ev] ?? events[0];
      const list = ev.stations;
      const max = list[0].mm;
      const tabs = `<div class="rn-tabs" role="tablist">${events.map((e, i) => `<button role="tab" data-action="ev" data-i="${i}" aria-selected="${i === st.ev}">${esc(e.label)}</button>`).join('')}</div>`;
      const listSeg = `<div class="rn-seg sm" role="tablist">
        <button role="tab" data-action="list" data-v="all" aria-selected="${st.list === 'all'}">الكل</button>
        <button role="tab" data-action="list" data-v="gov" aria-selected="${st.list === 'gov'}">حسب المحافظة</button></div>`;
      let ranked;
      if (st.list === 'gov') {
        ranked = byGovernorate(list).map(([g, xs]) => {
          const open = st.gov === g;
          return `<button class="rn-gov" data-action="gov" data-g="${esc(g)}" aria-expanded="${open}">
              <span class="grow"><bdi data-raw><b>${esc(g)}</b></bdi> <small class="muted">· ${xs.length} محطة</small></span>
              <span>المعدل <b>${avg(xs)}</b> ملم · أعلى ${Math.round(xs[0].mm)}</span>${icon(open ? 'minus' : 'plus', 16)}</button>
            ${open ? `<div class="rn-gov-list">${rows(xs, max, 1)}</div>` : ''}`;
        }).join('');
      } else {
        const shown = st.all ? list : list.slice(0, 10);
        ranked = rows(shown, max, 1) + (list.length > shown.length ? `<button class="link-btn" data-action="all">عرض كل المحطات (${list.length})</button>` : '');
      }
      body = `${tabs}
        <section class="card"><div class="small muted">منخفض ${esc(ev.label)}${ev.from ? ` · ${F.ltr(ev.from)}${ev.to && ev.to !== ev.from ? ` – ${F.ltr(ev.to)}` : ''}` : ''}</div>
          <div class="rn-stats">
            <div><b>${Math.round(max)}</b><small>أعلى كمية · <span data-raw>${esc(list[0].name)}</span></small></div>
            <div><b>${avg(list)}</b><small>المعدل (ملم)</small></div>
            <div><b>${list.length}</b><small>محطة</small></div></div></section>
        ${stationMap(list, 1)}
        <section class="card"><div class="row"><h2 class="grow">ترتيب المحطات</h2>${listSeg}</div>${ranked}</section>`;
    }
    slot.innerHTML = staleBanner(r) + seg + body
      + '<p class="tiny muted center">المصدر: مراسلو طقس الوطن · الكميات بالملم لكل منخفض كما أرسلها المراسل وراجعها الفريق</p>';
  };

  const load = async () => {
    try {
      r = await api('/api/rain-amounts');
      if (!cancelled()) draw();
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, {
    retry: load,
    'page-share': () => { const s = r && rainShare(r.data, st.mode === 'season', st.ev); if (s) openPageShare(s); },
    mode: (t) => { st.mode = t.dataset.v; st.all = false; draw(t); },
    ev: (t) => { st.ev = Number(t.dataset.i); st.all = false; st.gov = null; draw(t); },
    list: (t) => { st.list = t.dataset.v; st.gov = null; draw(t); },
    gov: (t) => { st.gov = st.gov === t.dataset.g ? null : t.dataset.g; draw(t); },
    all: (t) => { st.all = true; draw(t); },
  });
}

/** The home page's card: the latest spell's biggest totals, shown for ten days after it. */
export async function loadRainHome(box, cancelled) {
  if (!box) return;
  try {
    const r = await api('/api/rain-amounts');
    const ev = r.data?.events?.[0];
    if (cancelled() || !ev?.stations?.length) return;
    const end = new Date(`${ev.to ?? ev.from}T12:00:00`);
    if (Number.isFinite(end.getTime()) && Date.now() - end.getTime() > 10 * 86400000) return;
    const [top, ...rest] = ev.stations;
    box.innerHTML = `<div class="row">${icon('drop', 20)}<h2 class="grow">كميات الأمطار · منخفض ${esc(ev.label)}</h2></div>
      <div class="rn-big"><b>${Math.round(top.mm)}</b><span>ملم أعلى كمية — <bdi data-raw>${esc(top.name)}</bdi></span></div>
      <div class="rn-mini">${rest.slice(0, 2).map((s) => `<span><bdi data-raw>${esc(s.name)}</bdi> ${Math.round(s.mm)}</span>`).join('')}<span>المعدل ${avg(ev.stations)} ملم · ${ev.stations.length} محطة</span></div>
      <a class="link-btn" href="/rain" data-link>كل الكميات والخريطة ${icon('forward', 16)}</a>`;
    box.hidden = false;
  } catch { /* the card just stays hidden */ }
}

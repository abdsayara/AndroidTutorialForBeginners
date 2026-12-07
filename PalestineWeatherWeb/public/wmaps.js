// «خرائط الطقس»: the Israel Meteorological Service's forecast and observation maps, drawn in Arabic.
// The forecast pictures go under our own outline of Palestine, its city names and a legend in
// Arabic; the station readings and rain gauges are drawn by us; the pictures that come whole
// (the rain models, the synoptic maps) lose their English captions and get Arabic ones.
import { api, apiUrl } from './api.js';
import * as F from './format.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { LAKES, OUTER, REGION_LINES } from './shape.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';
import { decodeMm, drawTotal, totalsLegend } from './raintotal.js';

// The shape's own projection (shape.js): x = (lon − 34.1)·92·cos 31.5°, y = (33.4 − lat)·92.
const K = Math.cos((31.5 * Math.PI) / 180);
const px = (lat, lon) => [(lon - 34.1) * 92 * K, (33.4 - lat) * 92];
/** What the maps show: Palestine with a little sea (map units). */
const VIEW = { x: -2, y: 30, w: 134, h: 200 };
const inView = ([x, y]) => x > VIEW.x + 2 && x < VIEW.x + VIEW.w - 2 && y > VIEW.y + 3 && y < VIEW.y + VIEW.h - 2;

/** "2026-12-04T22:00:00Z" → Palestine's local "2026-12-05T00:00". */
const local = (iso) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Hebron' }).replace(' ', 'T').slice(0, 16);
const whenText = (iso) => { const l = local(iso); return `${F.relativeDay(l)} ${F.hourLabel(l)}`; };
const clockText = (iso) => F.ltr(new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' }));

/** The legend colour for a value: the last step it reaches. */
function colorFor(legend, v) {
  let c = legend.steps[0].color;
  for (const s of legend.steps) if (v >= s.from) c = s.color;
  return c;
}
/** Dark or light ink on a colour. */
function inkOn(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? '#0d1b2a' : '#fff';
}

function legendBar(legend) {
  return `<div class="wm-legend" aria-label="${esc(legend.title)}">
    <div class="wm-legend-title">${esc(legend.title)} <span>(${esc(legend.unit)})</span></div>
    <div class="wm-legend-bar" dir="ltr">${legend.steps.map((s) => `<span style="background:${s.color}"><i>${esc(String(s.from))}</i></span>`).join('')}</div>
  </div>`;
}

const LABELLED = ['ramallah', 'jenin', 'tulkarm', 'qalqilya', 'jericho', 'gaza', 'rafah', 'khanyounis', 'bethlehem', 'hebron'];
const labelled = (cities) => cities.filter((c) => c.major || LABELLED.includes(c.id));
/** The box a city's dot and name take (the name runs leftwards from the dot). */
const cityBox = (c) => { const [x, y] = px(c.lat, c.lon); return [x - 2.4 - c.name.length * 2.1, y - 2.6, x + 1.6, y + 2.2]; };
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Our outline, region lines and city names, over whatever is drawn under them. */
function overlay(cities) {
  const shown = labelled(cities);
  const labels = shown.map((c) => {
    const [x, y] = px(c.lat, c.lon);
    return `<g class="wm-city"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.1"/><text x="${(x - 1.8).toFixed(1)}" y="${(y + 1.3).toFixed(1)}">${esc(c.name)}</text></g>`;
  }).join('');
  return `<path class="wm-outer" d="${OUTER}"/>${REGION_LINES.map((d) => `<path class="wm-region" d="${d}"/>`).join('')}
    ${LAKES.map((d) => `<path class="wm-lake" d="${d}"/>`).join('')}${labels}`;
}

// The source, small in the map's bottom right corner (the maps' data is IMS's).
const MARK = `<text class="wm-mark" direction="ltr" text-anchor="end" x="${VIEW.x + VIEW.w - 1.5}" y="${VIEW.y + VIEW.h - 1.5}">IMS</text>`;
const svg = (inner, label) => `<svg class="wm-map" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">${inner}${MARK}</svg>`;

/** A forecast picture over its box, under our outline. */
function forecastMap(url, bbox, cities, label) {
  const [w, s, e, n] = bbox;
  const [x0, y0] = px(n, w);
  const [x1, y1] = px(s, e);
  return svg(`<rect x="${VIEW.x}" y="${VIEW.y}" width="${VIEW.w}" height="${VIEW.h}" class="wm-sea"/>
    <image id="wm-pic" href="${esc(apiUrl(url))}" x="${x0.toFixed(2)}" y="${y0.toFixed(2)}" width="${(x1 - x0).toFixed(2)}" height="${(y1 - y0).toFixed(2)}" preserveAspectRatio="none"/>
    ${overlay(cities)}`, label);
}

/**
 * Station values as coloured bubbles, the nearest ones thinned out so the numbers stay readable;
 * `value` picks the number, `text` how it reads.
 */
/** Where one of our stations may go when its own place is taken (east first: city names run west). */
const NUDGES = [[0, 0], [7, 0], [7, -4.4], [7, 4.4], [0, -4.4], [0, 4.4], [14, 0], [7, -8.8], [7, 8.8]];

function stationMap(stations, legend, value, text, cities, label, ours = []) {
  // City names stay readable: no bubble over them.
  const placed = labelled(cities).map(cityBox);
  const bubbles = [];
  // Our own stations first (outlined), then IMS's, the largest values first.
  const list = [
    ...ours.map((o) => ({ ...o, ours: true })),
    ...stations.map((s) => ({ s, v: value(s), p: px(s.lat, s.lon) })).filter((o) => o.v != null).sort((a, b) => b.v - a.v),
  ].filter((o) => inView(o.p));
  const boxAt = ([x, y]) => [x - 3.2, y - 2, x + 3.2, y + 2];
  for (const o of list) {
    // IMS's stations are thinned out; ours move beside a name or a neighbour instead, with a line to their place.
    const at = (o.ours ? NUDGES : [[0, 0]]).map(([dx, dy]) => [o.p[0] + dx, o.p[1] + dy])
      .find((q) => !placed.some((p) => overlaps(p, boxAt(q))));
    if (!at) continue;
    placed.push(boxAt(at));
    const c = colorFor(legend, o.v);
    const moved = at[0] !== o.p[0] || at[1] !== o.p[1];
    bubbles.push(`<g class="wm-st${o.ours ? ' wm-ours' : ''}">${moved ? `<line x1="${o.p[0].toFixed(1)}" y1="${o.p[1].toFixed(1)}" x2="${at[0].toFixed(1)}" y2="${at[1].toFixed(1)}"/><circle cx="${o.p[0].toFixed(1)}" cy="${o.p[1].toFixed(1)}" r=".7"/>` : ''}<rect x="${(at[0] - 3.1).toFixed(1)}" y="${(at[1] - 1.9).toFixed(1)}" width="6.2" height="3.8" rx="1.9" fill="${c}"/>
      <text x="${at[0].toFixed(1)}" y="${(at[1] + 0.95).toFixed(1)}" fill="${inkOn(c)}">${esc(text(o.v, o.s))}</text></g>`);
  }
  return svg(`<rect x="${VIEW.x}" y="${VIEW.y}" width="${VIEW.w}" height="${VIEW.h}" class="wm-sea"/>
    <path class="wm-land" d="${OUTER}"/>${overlay(cities)}${bubbles.join('')}`, label);
}

/** A picture with its English captions cut off (shares of its height at the top and bottom). */
/** `ratio` is the picture's height over its width. */
const cropped = (url, top, bottom, alt, ratio) => `<div class="wm-crop" style="aspect-ratio:1 / ${(ratio * (1 - top - bottom)).toFixed(4)}">
    <img src="${esc(apiUrl(url))}" alt="${esc(alt)}" loading="lazy" style="margin-top:${(-top * ratio * 100).toFixed(3)}%"><span class="wm-mark">IMS</span></div>`;

const fmt1 = (v) => (Math.round(v * 10) / 10).toString();

const OBS = [
  { id: 'temp', name: 'الحرارة', legend: 'temp', value: (s) => s.temp, text: (v) => `${Math.round(v)}°` },
  { id: 'rh', name: 'الرطوبة', legend: 'rh', value: (s) => s.rh, text: (v) => `${v}` },
  { id: 'wind', name: 'الرياح', legend: 'wind', value: (s) => s.wind, text: (v) => `${v}` },
  { id: 'gust', name: 'الهبّات', legend: 'wind', value: (s) => s.gust, text: (v) => `${v}` },
  { id: 'rain24', name: 'مطر 24 ساعة', legend: 'rain', value: (s) => (s.rain24h > 0 ? s.rain24h : null), text: (v) => fmt1(v), ours: (s) => (s.today > 0 ? s.today : null) },
  { id: 'rainDay', name: 'المطر اليومي', legend: 'rain', gauges: true, value: (s) => (s.day > 0 ? s.day : null), text: (v) => fmt1(v) },
  { id: 'season', name: 'منذ بداية الموسم', legend: 'season', gauges: true, value: (s) => s.season, text: (v) => `${Math.round(v)}` },
  { id: 'percent', name: 'من المعدل', legend: 'percent', gauges: true, value: (s) => s.percent, text: (v) => `${v}٪` },
  { id: 'synoptic', name: 'الخرائط السينوبتية' },
];

export async function weatherMaps(el, ctx, cancelled) {
  const q = new URLSearchParams(location.search);
  let tab = ['obs', 'ec'].includes(q.get('tab')) ? q.get('tab') : 'fc';
  let fcLayer = q.get('layer') ?? 'temp';
  let obsLayer = 'temp';
  let rainModel = 'icon';
  let frame = 0;
  let rainFrame = 0;
  // The rain models: each 6 hours, or added up over a period (and the three side by side).
  let rainMode = 'six';
  let rainPeriod = 'all';
  const totals = {};
  let timer = null;
  let fc = null;
  let obs = null;
  let fcStale = null;
  let obsStale = null;
  const cities = ctx.cities;

  el.innerHTML = `<div class="page wm-page">${header('خرائط الطقس', 'توقعات وقياسات', { back: '/' })}
    <div class="pills even" role="tablist" aria-label="نوع الخرائط">
      <button class="pill" role="tab" data-action="tab" data-tab="fc">خرائط التوقعات</button>
      <button class="pill" role="tab" data-action="tab" data-tab="obs">خرائط القياسات</button>
      <button class="pill" role="tab" data-action="tab" data-tab="ec">جداول النماذج</button>
    </div>
    <div id="wm-slot">${spinner}</div></div>`;
  const slot = el.querySelector('#wm-slot');
  const stop = () => { clearInterval(timer); timer = null; };
  const setTabs = () => el.querySelectorAll('[data-action="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));

  const layerPills = (list, current, action) => `<div class="pills wm-layers" role="tablist">${list.map((l) =>
    `<button class="pill" role="tab" data-action="${action}" data-id="${l.id}" aria-selected="${l.id === current}">${esc(l.name)}</button>`).join('')}</div>`;

  // ---------------------------------------------------------------- forecast

  const rainLayer = { id: 'rain6', name: 'المطر (كل 6 ساعات)' };
  function drawForecast() {
    const layers = [...fc.forecast.layers, ...(fc.rain?.frames?.length ? [rainLayer] : [])];
    if (!layers.some((l) => l.id === fcLayer)) fcLayer = layers[0]?.id;
    if (fcLayer === 'rain6') return drawRain(layers);
    const l = fc.forecast.layers.find((x) => x.id === fcLayer);
    frame = Math.min(frame, l.frames.length - 1);
    const f = l.frames[frame];
    slot.innerHTML = `${fcStale ?? ''}${layerPills(layers, fcLayer, 'fclayer')}
      <section class="card wm-card">
        <div class="wm-when"><b id="wm-when">${esc(whenText(f.time))}</b><span class="tiny">نموذج ICON · تشغيل ${esc(whenText(fc.forecast.run))}</span></div>
        <div class="wm-stage">${forecastMap(f.url, fc.forecast.bbox, cities, `${l.name}، ${whenText(f.time)}`)}</div>
        <div class="wm-player">
          <button class="icon-btn" data-action="play" aria-label="${timer ? 'إيقاف' : 'تشغيل'}">${icon(timer ? 'pause' : 'play', 20)}</button>
          <input type="range" id="wm-range" min="0" max="${l.frames.length - 1}" value="${frame}" aria-label="ساعة التوقع">
        </div>
        ${legendBar(fc.legends[l.legend])}
        <p class="tiny wm-src">توقعات كل ساعة لخمسة أيام</p>
      </section>`;
    slot.querySelector('#wm-range').addEventListener('input', (e) => { stop(); show(Number(e.target.value)); });
  }
  /** Move to another hour without redrawing the page; the next pictures load ahead. */
  function show(i) {
    const l = fc.forecast.layers.find((x) => x.id === fcLayer);
    if (!l) return;
    frame = i;
    const f = l.frames[i];
    slot.querySelector('#wm-pic')?.setAttribute('href', apiUrl(f.url));
    const w = slot.querySelector('#wm-when');
    if (w) w.textContent = whenText(f.time);
    const r = slot.querySelector('#wm-range');
    if (r && Number(r.value) !== i) r.value = String(i);
    for (const k of [1, 2]) { const n = l.frames[i + k]; if (n) { const im = new Image(); im.src = apiUrl(n.url); } }
  }

  function drawRain(layers) {
    const r = fc.rain;
    const y = window.scrollY;
    const shownModels = rainMode === 'total' ? [['icon', 'ICON'], ['cosmo', 'COSMO'], ['ifs', 'ECMWF']] : r.models;
    if (rainMode !== 'total' && !r.models.some(([m]) => m === rainModel)) rainModel = r.models[0][0];
    const modelPills = `<div class="pills even" role="tablist" aria-label="النموذج">${shownModels.map(([m, name]) =>
      `<button class="pill" role="tab" data-action="model" data-m="${m}" aria-selected="${m === rainModel}">${esc(name)}</button>`).join('')}</div>`;
    const modeSeg = `<div class="rt-seg" role="tablist" aria-label="طريقة العرض">
      <button role="tab" data-action="rmode" data-v="six" aria-selected="${rainMode === 'six'}">كل 6 ساعات</button>
      <button role="tab" data-action="rmode" data-v="total" aria-selected="${rainMode === 'total'}">المجموع التراكمي</button></div>`;
    if (rainMode === 'total') {
      slot.innerHTML = `${fcStale ?? ''}${layerPills(layers, 'rain6', 'fclayer')}
        <section class="card wm-card">${modelPills}${modeSeg}<div id="rt-one">${spinner}</div></section>
        <section class="card wm-card" id="rt-cmp" aria-label="مقارنة النماذج">${spinner}</section>`;
      window.scrollTo({ top: y, behavior: 'instant' });
      drawTotals(r);
      return;
    }
    rainFrame = Math.min(rainFrame, r.frames.length - 1);
    const f = r.frames[rainFrame];
    const url = f.maps[rainModel] ?? Object.values(f.maps)[0];
    const end = local(f.time);
    const start = local(new Date(Date.parse(f.time) - 6 * 3600_000).toISOString());
    slot.innerHTML = `${fcStale ?? ''}${layerPills(layers, 'rain6', 'fclayer')}
      <section class="card wm-card">
        ${modelPills}${modeSeg}
        <div class="wm-when"><b>المطر المتوقع ${esc(F.relativeDay(end))}</b><span class="tiny">من ${esc(F.hourLabel(start))} حتى ${esc(F.hourLabel(end))}</span></div>
        <div class="wm-stage wm-poster">${cropped(url, r.cropTop, 0, `المطر المتوقع حتى ${whenText(f.time)}`, 2)}</div>
        <div class="wm-player">
          <button class="icon-btn" data-action="rprev" aria-label="الفترة السابقة">${icon('forward', 20)}</button>
          <input type="range" id="wm-rrange" min="0" max="${r.frames.length - 1}" value="${rainFrame}" aria-label="فترة التوقع">
          <button class="icon-btn" data-action="rnext" aria-label="الفترة التالية">${icon('back', 20)}</button>
        </div>
        ${legendBar(fc.legends.rain)}
        <p class="tiny wm-src">كمية المطر المتجمعة خلال ست ساعات، بحسب ثلاثة نماذج: ICON وCOSMO وECMWF (المركز الأوروبي). تشغيل ${esc(whenText(r.run))}</p>
      </section>`;
    window.scrollTo({ top: y, behavior: 'instant' });
    slot.querySelector('#wm-rrange').addEventListener('input', (e) => { rainFrame = Number(e.target.value); drawForecast(); });
  }

  /** Each model's total over the chosen period, and the three over all they forecast, side by side. */
  async function drawTotals(r) {
    const names = { icon: 'ICON', cosmo: 'COSMO', ifs: 'ECMWF', ...Object.fromEntries(r.models) };
    const load = (p) => (totals[p] ??= api(`/api/ims-rain-total?period=${p}`).then((x) => x.data).catch((e) => { delete totals[p]; throw e; }));
    const ON_MAP = ['jenin', 'tulkarm', 'nablus', 'ramallah', 'jericho', 'jerusalem', 'hebron', 'gaza'];
    const span = (m) => (m.from ? `من ${whenText(m.from)} حتى ${whenText(m.to)}` : 'لا توقعات في هذه الفترة');
    try {
      const d = await load(rainPeriod);
      const one = slot.querySelector('#rt-one');
      if (!one) return;
      const m = d.models.find((x) => x.model === rainModel) ?? d.models[0];
      const periods = [['today', 'اليوم'], ['24', '24 ساعة'], ['48', '48 ساعة'], ['all', 'كل المدة']];
      one.innerHTML = `<div class="rt-chips" role="tablist" aria-label="المدة">${periods.map(([v, t]) =>
        `<button role="tab" data-action="rperiod" data-v="${v}" aria-selected="${v === rainPeriod}">${t}</button>`).join('')}</div>
        <div class="wm-when"><b>مجموع المطر المتوقع · ${esc(names[m.model] ?? m.model)}</b><span class="tiny">${esc(span(m))}</span></div>
        <canvas class="rt-map" role="img" aria-label="مجموع المطر المتوقع"></canvas>
        ${totalsLegend()}
        <p class="tiny wm-src">مجموع خرائط المطر كل 6 ساعات لنموذج ${esc(names[m.model] ?? m.model)} (تشغيل ${esc(whenText(m.run))})، محسوباً من خرائط الأرصاد (IMS). الخرائط تغطي من شمال النقب شمالاً.</p>`;
      const labels = d.cities.filter((c) => ON_MAP.includes(c.id)).map((c) => ({ ...c, mm: c.mm[m.model] }));
      drawTotal(one.querySelector('.rt-map'), d.grid, decodeMm(m.fine), labels);

      const all = await load('all');
      const cmp = slot.querySelector('#rt-cmp');
      if (!cmp) return;
      cmp.innerHTML = `<div class="wm-when"><b>مقارنة النماذج · المجموع حتى نهاية كل نموذج</b></div>
        <div class="rt-grid">${all.models.map((x) => `<figure><canvas class="rt-map sm" data-m="${x.model}" role="img" aria-label="${esc(names[x.model] ?? x.model)}"></canvas>
          <figcaption>${esc(names[x.model] ?? x.model)}<small>${x.to ? `حتى ${esc(whenText(x.to))}` : '—'}</small></figcaption></figure>`).join('')}</div>
        ${totalsLegend()}
        <table class="rt-table"><thead><tr><th>المدينة (ملم)</th>${all.models.map((x) => `<th>${esc(names[x.model] ?? x.model)}</th>`).join('')}</tr></thead>
        <tbody>${all.cities.map((c) => {
          const v = all.models.map((x) => c.mm[x.model]);
          const top = Math.max(...v.filter((x) => x != null).map(Math.round));
          return `<tr><td>${esc(c.name)}</td>${v.map((x) => `<td class="${x != null && Math.round(x) === top && top > 0 ? 'hi' : ''}">${x == null ? '—' : Math.round(x)}</td>`).join('')}</tr>`;
        }).join('')}</tbody></table>`;
      cmp.querySelectorAll('canvas[data-m]').forEach((cv) => {
        const x = all.models.find((y) => y.model === cv.dataset.m);
        drawTotal(cv, all.grid, decodeMm(x.fine));
      });
    } catch {
      const one = slot.querySelector('#rt-one');
      if (one) one.innerHTML = '<div class="empty">تعذّر حساب المجموع الآن. حاول بعد قليل.</div>';
      slot.querySelector('#rt-cmp')?.remove();
    }
  }

  // ---------------------------------------------------------------- observations

  function drawObs() {
    const o = OBS.find((x) => x.id === obsLayer) ?? OBS[0];
    if (o.id === 'synoptic') {
      const syn = fc?.synoptic ?? [];
      slot.innerHTML = `${layerPills(OBS, o.id, 'obslayer')}${syn.map((m) => `<section class="card wm-card">
          <div class="wm-when"><b>${esc(m.name)}</b><span class="tiny">تحليل ${esc(whenText(m.time))} · يُحدَّث مرة يومياً</span></div>
          <div class="wm-stage wm-synoptic">${cropped(m.url, m.cropTop, m.cropBottom, m.name, 591 / 829)}</div>
          <p class="tiny">${m.id === 'upper' ? 'خطوط الارتفاع المتساوي لسطح الضغط 500 ملّيبار (نحو 5.5 كم فوق سطح البحر)، بالديكامتر.' : 'خطوط الضغط المتساوي بالملّيبار.'} <b class="wm-h">H</b> مرتفع جوي · <b class="wm-l">L</b> منخفض جوي.</p></section>`).join('') || errorBox()}`;
      return;
    }
    const set = o.gauges ? obs.rain : obs.now;
    if (!set?.stations?.length) { slot.innerHTML = `${layerPills(OBS, o.id, 'obslayer')}<div class="empty">لا توجد قياسات متاحة الآن.</div>`; return; }
    const legend = obs.legends[o.legend];
    // Our own stations' readings, on the maps that take them.
    const ours = o.ours ? (obs.ours ?? []).map((s) => ({ s, v: o.ours(s), p: px(s.lat, s.lon), name: s.name })).filter((x) => x.v != null) : [];
    const next = set.date ? new Date(Date.parse(`${set.date}T12:00:00Z`) + 864e5).toISOString().slice(0, 10) : null;
    const when = !o.gauges ? `آخر قياس ${clockText(set.time)}`
      : o.id === 'rainDay' ? `من صباح ${F.arabicDate(set.date)} حتى صباح ${F.arabicDate(next)}`
        : `حتى صباح ${F.arabicDate(next)}`;
    const note = {
      temp: 'درجة الحرارة الآن بالدرجات المئوية.',
      rh: 'الرطوبة النسبية الآن (٪).',
      wind: 'متوسط سرعة الرياح في آخر عشر دقائق (كم/س).',
      gust: 'أقوى هبّة رياح في آخر عشر دقائق (كم/س).',
      rain24: 'كمية المطر في آخر 24 ساعة (ملم)، للمحطات التي سجّلت مطراً.',
      rainDay: 'كمية المطر في آخر يوم مكتمل (ملم).',
      season: `مجموع المطر منذ بداية الموسم${obs.rain?.seasonStart ? ` (${F.arabicDate(obs.rain.seasonStart)})` : ''} بالملّيمتر.`,
      percent: 'مجموع المطر حتى الآن نسبةً إلى المعدل العام للفترة نفسها.',
    }[o.id];
    slot.innerHTML = `${obsStale ?? ''}${layerPills(OBS, o.id, 'obslayer')}
      <section class="card wm-card">
        <div class="wm-when"><b>${esc(o.name)}</b><span class="tiny">${esc(when)}</span></div>
        <div class="wm-stage">${stationMap(set.stations, legend, o.value, o.text, cities, o.name, ours)}</div>
        ${legendBar(legend)}
        <p class="tiny">${esc(note)}</p>
        ${ours.length ? `<p class="tiny"><span class="wm-ours-key" aria-hidden="true"></span> محطات الطقس في التطبيق: مطر اليوم منذ منتصف الليل (${ours.map((x) => esc(x.name.replace(/^محطة /, ''))).join('، ')}).</p>` : ''}
        <p class="tiny wm-src">قياسات محطات الطقس</p>
      </section>`;
  }

  // ---------------------------------------------------------------- the ECMWF table

  // The tables of two models: the European (ECMWF) and the American (GFS).
  const TABLES = {
    ecmwf: { name: 'ECMWF', long: 'النموذج الأوروبي' },
    gfs: { name: 'GFS', long: 'النموذج الأمريكي' },
  };
  let model = q.get('model') === 'gfs' ? 'gfs' : 'ecmwf';
  const ec = {};
  const ecStale = {};
  function drawEcmwf() {
    const m = TABLES[model];
    const pills = `<div class="pills even" role="tablist" aria-label="النموذج">${Object.entries(TABLES).map(([id, t]) =>
      `<button class="pill" role="tab" data-action="ecmodel" data-m="${id}" aria-selected="${id === model}">${esc(t.name)}</button>`).join('')}</div>`;
    const rows = ec[model]?.rows ?? [];
    if (!rows.length) { slot.innerHTML = `${pills}<div class="empty">الجدول غير متاح الآن.</div>`; return; }
    const v = (x, d = '—') => (x == null ? d : esc(String(Math.round(x * 10) / 10)));
    let day = '';
    const body = rows.map((r) => {
      const l = local(r.time);
      const d = l.slice(0, 10);
      const rel = F.relativeDay(l);
      const name = ['اليوم', 'غداً'].includes(rel) ? `${rel}، ${F.arabicDate(d)}` : F.arabicDate(d);
      const head = d !== day ? `<tr class="ec-day"><th colspan="10">${esc(name)}</th></tr>` : '';
      day = d;
      const cold = r.thick != null && r.thick <= 540 ? ' class="ec-cold"' : '';
      return `${head}<tr><th scope="row">${esc(F.hourLabel(l))}</th><td>${v(r.t2m)}°</td><td>${v(r.t850)}°</td><td>${v(r.pressure)}</td><td>${v(r.rh)}</td><td>${v(r.rh700)}</td>
        <td${r.rain > 0 ? ' class="ec-wet"' : ''}>${r.rain == null ? '' : v(r.rain)}</td><td>${v(r.total)}</td><td>${v(r.h500)}</td><td${cold}>${v(r.thick)}</td></tr>`;
    }).join('');
    slot.innerHTML = `${ecStale[model] ?? ''}${pills}<section class="card wm-card">
      <div class="wm-when"><b>${esc(ctx.city?.name ?? '')}</b><span class="tiny">${esc(m.long)} (${esc(m.name)})، كل 6 ساعات لأسبوع</span></div>
      <div class="ec-wrap"><table class="ec-table">
        <thead><tr><th>الساعة</th><th>الحرارة</th><th>حرارة 850</th><th>الضغط</th><th>الرطوبة</th><th>رطوبة 700</th><th>مطر 6 س</th><th>مطر متراكم</th><th>ارتفاع 500</th><th>السماكة</th></tr>
        <tr class="ec-units"><th></th><th>2 م</th><th>~1.5 كم</th><th>ملّيبار</th><th>٪</th><th>~3 كم ٪</th><th>ملم</th><th>ملم</th><th>ديكامتر</th><th>1000–500</th></tr></thead>
        <tbody>${body}</tbody></table></div>
      <p class="tiny muted">اسحب الجدول يميناً ويساراً لرؤية بقية الأعمدة.</p>
      <p class="tiny"><b>الحرارة</b> على ارتفاع مترين، و<b>حرارة 850</b> على ارتفاع نحو 1.5 كم (مستوى 850 ملّيبار): هبوطها تحت الصفر يعني كتلة هوائية باردة. <b>الضغط</b> عند سطح البحر. <b>رطوبة 700</b> على ارتفاع نحو 3 كم: ارتفاعها مع المطر يعني منخفضاً نشطاً.</p>
      <p class="tiny"><b>المطر المتراكم</b> مجموع المطر منذ أول سطر في الجدول. <b>ارتفاع 500</b> ارتفاع مستوى 500 ملّيبار بالديكامتر (نحو 5.5 كم): انخفاضه يعني أن منخفضاً علوياً يقترب. <b>السماكة</b> بين مستويي 1000 و500 ملّيبار: كلما قلّت كان الجو أبرد، وما دون 540 تقريباً (بالأزرق) يدلّ على هواء بارد جداً قد يسمح بتساقط الثلج على المرتفعات.</p>
    </section>`;
  }

  // ---------------------------------------------------------------- loading

  async function draw() {
    stop();
    setTabs();
    history.replaceState(null, '', tab === 'ec' ? `/weather-maps?tab=ec&model=${model}` : tab === 'obs' ? '/weather-maps?tab=obs' : `/weather-maps?layer=${encodeURIComponent(fcLayer)}`);
    // The synoptic maps come with the forecast's data.
    const needFc = tab === 'fc' || obsLayer === 'synoptic';
    try {
      if (needFc && !fc) {
        slot.innerHTML = spinner;
        const r = await api('/api/weather-maps');
        if (cancelled()) return;
        fc = r.data; fcStale = staleBanner(r);
      }
      if (tab === 'ec' && !ec[model]) {
        slot.innerHTML = spinner;
        const r = await api(`/api/model-table?model=${model}&${ctx.placeQuery()}`);
        if (cancelled()) return;
        ec[model] = r.data; ecStale[model] = staleBanner(r);
      }
      if (tab === 'obs' && !obs) {
        slot.innerHTML = spinner;
        const r = await api('/api/weather-obs');
        if (cancelled()) return;
        obs = r.data; obsStale = staleBanner(r);
      }
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
      return;
    }
    if (tab === 'fc') drawForecast(); else if (tab === 'ec') drawEcmwf(); else drawObs();
  }

  const off = actions(el, {
    tab: (t) => { tab = t.dataset.tab; draw(); },
    fclayer: (t) => { fcLayer = t.dataset.id; draw(); },
    obslayer: (t) => { obsLayer = t.dataset.id; draw(); },
    model: (t) => {
      rainModel = t.dataset.m;
      // The totals' map changes in place: the page does not move.
      if (rainMode === 'total' && slot.querySelector('#rt-one')) {
        slot.querySelectorAll('[data-action="model"]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.m === rainModel)));
        drawTotals(fc.rain);
      } else drawForecast();
    },
    rmode: (t) => { rainMode = t.dataset.v; drawForecast(); },
    rperiod: (t) => {
      rainPeriod = t.dataset.v;
      slot.querySelectorAll('[data-action="rperiod"]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === rainPeriod)));
      drawTotals(fc.rain);
    },
    rprev: () => { rainFrame = Math.max(0, rainFrame - 1); drawForecast(); },
    rnext: () => { rainFrame = Math.min(fc.rain.frames.length - 1, rainFrame + 1); drawForecast(); },
    play: (t) => {
      if (timer) { stop(); t.innerHTML = icon('play', 20); t.setAttribute('aria-label', 'تشغيل'); return; }
      const l = fc.forecast.layers.find((x) => x.id === fcLayer);
      t.innerHTML = icon('pause', 20); t.setAttribute('aria-label', 'إيقاف');
      timer = setInterval(() => show((frame + 1) % l.frames.length), 700);
    },
    ecmodel: (t) => { model = t.dataset.m; draw(); },
    retry: () => { fc = null; obs = null; delete ec[model]; draw(); },
  });
  draw();
  return () => { stop(); off(); };
}

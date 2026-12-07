// Interactive map of Palestine: canvas rendering, pan / pinch / wheel zoom, six data layers.
import { api, apiUrl } from './api.js';
import * as F from './format.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { LAKES, OUTER, REGION_LINES } from './shape.js';

const K = Math.cos((31.5 * Math.PI) / 180);
const KM_PER_UNIT = 1.2086;
const FIT_HEIGHT = 372; // map units that fit the whole country vertically at zoom 1
const PLACES_ZOOM = 2.2; // villages and towns appear from this zoom level
const proj = (lat, lon) => [(lon - 34.1) * 92 * K, (33.4 - lat) * 92];

function parse(d) {
  const rings = [];
  let cur = null;
  for (const m of d.matchAll(/([MLZ])([^MLZ]*)/g)) {
    const n = m[2].trim().split(/[ ,]+/).filter(Boolean).map(Number);
    if (m[1] === 'M') { if (cur) rings.push(cur); cur = [[n[0], n[1]]]; } else if (m[1] === 'L') cur.push([n[0], n[1]]);
  }
  if (cur) rings.push(cur);
  return rings;
}
const SHAPE = { outer: parse(OUTER), regions: REGION_LINES.map(parse), lakes: LAKES.map(parse) };

const LAYERS = [
  ['temp', 'الحرارة', 'thermo'], ['wind', 'الرياح', 'wind'], ['rain', 'الأمطار', 'drop'],
  ['clouds', 'السحب', 'cloud'], ['storms', 'العواصف', 'bolt'], ['quakes', 'الزلازل', 'wave'],
];
const SUBTITLE = {
  temp: 'الحرارة الآن · اسحب وكبّر', wind: 'سرعة الرياح (كم/س)', rain: 'رادار الأمطار المباشر',
  clouds: 'السحب من القمر الصناعي', storms: 'البرق في الساعة الأخيرة', quakes: 'الهزات الأرضية',
};
const LEGEND = {
  rain: [['#0165EF', 'خفيف جداً'], ['#00B02C', 'خفيف'], ['#FEFD19', 'متوسط'], ['#FF7D01', 'غزير'], ['#E10A12', 'غزير جداً']],
  clouds: [['#E8EEF3', 'سحب'], ['#2E8BE6', 'قمم باردة ممطرة'], ['#9BE15D', 'سحب ركامية عالية']],
  storms: [['#FFFFFF', 'الآن'], ['#FFE14D', '15'], ['#FF9A1F', '30'], ['#F03A24', '45'], ['#A3122E', '60 د']],
  quakes: [['#D9452B', '3 فأكثر'], ['#C77700', 'أقل من 3']],
};
const THEME = {
  // Glass: the sea lets the page's sky through, the land is a frosted light shape.
  light: { sea: 'rgba(8, 24, 40, 0.30)', land: 'rgba(248, 246, 238, 0.93)', coast: '#6E8577', lake: '#9CC3DA' },
  clouds: { sea: '#1B3A55', land: '#5E7A4E', coast: '#8FA67F', lake: '#2C5878' },
};

/** The layers drawn from observed pictures (the radar, the satellite), each a series of frames. */
const IMAGERY = ['rain', 'clouds'];
/** A strike's colour by its age in minutes, as lightning maps show it: white when new, through yellow and orange to dark red. */
const strikeColor = (age) => (age < 5 ? '#FFFFFF' : age < 15 ? '#FFE14D' : age < 30 ? '#FF9A1F' : age < 45 ? '#F03A24' : '#A3122E');
/** Where the storms panel counts strikes: Palestine and its edges (west, south, east, north). */
const NEAR = [33.8, 29.3, 36, 33.6];
/** Web-map (Mercator) latitude scale, for the radar picture, which is laid out that way. */
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const fromMercY = (y) => (Math.atan(Math.exp(y)) - Math.PI / 4) * (360 / Math.PI);
const hebronClock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' });

function pinColors(layer, n) {
  if (!n) return ['#fff', '#12241B'];
  if (layer === 'wind') return n.wind >= 30 ? ['#12241B', '#fff'] : ['#fff', '#12241B'];
  if (n.temp >= 30) return ['#B4441C', '#fff'];
  if (n.temp >= 25) return ['#F2B84B', '#3B2600'];
  if (n.temp <= 8) return ['#1F5FA8', '#fff'];
  return ['#fff', '#12241B'];
}

export function mountMap(el, ctx, cancelled) {
  const st = {
    layer: 'temp', cx: 65, cy: 185, zoom: 1, regions: true,
    sel: ctx.city.region ? ctx.city.id : null, quake: null, frame: -1, playing: false, days: 7,
    // A selected village / GPS point (not one of the listed cities), its live values, and the GPS fix.
    place: ctx.city.region ? null : ctx.city, placeNow: null, gps: ctx.city.kind === 'gps' ? ctx.city : null,
    places: null, msg: '',
    now: null, grid: null, quakes: null, loading: {}, img: {},
  };

  el.innerHTML = `<div class="page wide map-page">
    <header class="header"><div class="titles"><h1>خريطة فلسطين</h1><div class="subtitle" id="sub"></div></div><button hidden data-ptr data-action="reload" aria-label="تحديث"></button></header>
    <div class="map-layout">
      <div class="map-wrap" id="wrap">
        <canvas id="cv" role="img"></canvas>
        <button class="layer-btn" id="layer-btn" data-action="sheet" aria-haspopup="dialog" aria-expanded="false"></button>
        <div class="map-controls">
          <button class="icon-btn" data-action="zin" aria-label="تكبير">${icon('plus')}</button>
          <button class="icon-btn" data-action="zout" aria-label="تصغير">${icon('minus')}</button>
          <button class="icon-btn" data-action="reset" aria-label="عرض فلسطين كاملة">${icon('expand')}</button>
          <button class="icon-btn" data-action="regions" id="reg-btn" aria-label="حدود المناطق">${icon('regions')}</button>
          <button class="icon-btn primary" data-action="locate" aria-label="موقعي الدقيق">${icon('locate')}</button>
        </div>
        <div class="map-legend" id="legend" hidden></div>
        <div class="scale" id="scale"><div class="bar"></div><span></span></div>
        <div class="map-credit" id="credit" hidden>IMS</div>
        <div class="map-loading" id="ml"></div>
      </div>
      <div class="map-time" id="timebar"></div>
      <div id="panel"></div>
    </div>
    <div class="layer-sheet" id="sheet" hidden>
      <div class="ls-dim" data-action="sheet"></div>
      <div class="ls-box" role="dialog" aria-label="اختر الخريطة"><div class="ls-grab"></div><div class="ls-h">اختر الخريطة</div><div class="ls-grid" id="layers"></div></div>
    </div>
  </div>`;

  const $ = (s) => el.querySelector(s) ?? sheet?.querySelector(s);
  // The layer sheet lives on the page's body, above the tab bar.
  const sheet = el.querySelector('#sheet');
  document.body.append(sheet);
  const wrap = $('#wrap');
  const cv = $('#cv');
  const g = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;

  const scale = () => (H / FIT_HEIGHT) * st.zoom;
  const toScreen = ([x, y]) => [(x - st.cx) * scale() + W / 2, (y - st.cy) * scale() + H / 2];
  // The main cities and the West Bank's governorate centres always; the rest once zoomed in a little.
  const ALWAYS = new Set(['jenin', 'tubas', 'tulkarm', 'qalqilya', 'salfit', 'ramallah', 'bethlehem', 'khanyunis', 'rafah', 'deirbalah']);
  const visibleCities = () => ctx.cities.filter((c) => c.major || ALWAYS.has(c.id) || st.zoom >= 1.8 || c.id === st.sel);
  // Places that are not already one of the listed cities (same name or within ~2 km).
  let placesCache = null;
  const visiblePlaces = () => {
    if (!st.places) return [];
    if (!placesCache) {
      placesCache = st.places.filter(([name, lat, lon]) => !ctx.cities.some((c) =>
        c.name === name || (Math.abs(c.lat - lat) < 0.018 && Math.abs(c.lon - lon) < 0.02)));
    }
    return placesCache;
  };
  const isImg = () => IMAGERY.includes(st.layer);
  /** The current layer's time series: the pictures' frames, or the model grid's hours. */
  const series = () => (isImg() ? st.img[st.layer] : st.grid);
  // The frame can be fractional while the timeline plays: pictures and values blend between frames.
  const frameIdx = () => {
    const sr = series();
    if (!sr || !sr.times?.length) return 0;
    const last = sr.times.length - 1;
    const now = sr.nowIndex ?? last;
    return st.frame < 0 || st.frame > last ? now : st.frame;
  };

  // ---------------------------------------------------------------- observed pictures

  const pics = new Map();
  /** A picture, loading once; the map redraws when it arrives. */
  function pic(path) {
    const url = apiUrl(path);
    let im = pics.get(url);
    if (!im) {
      im = new Image();
      im.decoding = 'async';
      im.onload = () => { if (!cancelled()) draw(); };
      im.src = url;
      pics.set(url, im);
      if (pics.size > 120) pics.delete(pics.keys().next().value);
    }
    return im;
  }
  let glowCanvas = null;
  /** Draws a picture that covers `bbox` (west, south, east, north) onto the map. */
  function drawPicture(im, [w, s, e, n], mercator, alpha, glow) {
    if (!im.complete || !im.naturalWidth || alpha <= 0) return;
    const [x0, y0] = toScreen(proj(n, w));
    const [x1, y1] = toScreen(proj(s, e));
    let target = g;
    if (glow) {
      // Lightning: the flashes are a few pixels each; spread them and light them up so they show.
      glowCanvas ??= document.createElement('canvas');
      glowCanvas.width = cv.width; glowCanvas.height = cv.height;
      target = glowCanvas.getContext('2d');
      target.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5]]) {
        target.drawImage(im, x0 + dx, y0 + dy, x1 - x0, y1 - y0);
      }
      target.globalCompositeOperation = 'source-in';
      target.fillStyle = '#FFE15A';
      target.fillRect(0, 0, W, H);
      target.globalCompositeOperation = 'source-over';
      g.save();
      g.globalAlpha = alpha;
      g.globalCompositeOperation = 'lighter';
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(glowCanvas, 0, 0);
      g.restore();
      return;
    }
    g.save();
    g.globalAlpha = alpha;
    if (!mercator) {
      g.drawImage(im, x0, y0, x1 - x0, y1 - y0);
    } else {
      // The radar picture's rows are evenly spaced in the web-map projection, the map's in latitude:
      // draw it in thin bands, each placed at its own latitudes.
      const bands = 48;
      const top = mercY(n); const bottom = mercY(s);
      const ih = im.naturalHeight;
      for (let k = 0; k < bands; k++) {
        const la = fromMercY(top - ((top - bottom) * k) / bands);
        const lb = fromMercY(top - ((top - bottom) * (k + 1)) / bands);
        const ya = toScreen(proj(la, w))[1];
        const yb = toScreen(proj(lb, w))[1];
        g.drawImage(im, 0, (ih * k) / bands, im.naturalWidth, ih / bands, x0, ya, x1 - x0, yb - ya + 0.5);
      }
    }
    g.restore();
  }
  /** The current frame of the pictures; between two frames, the two blend. */
  function drawImagery() {
    const sr = st.img[st.layer];
    if (!sr?.frames?.length) return;
    const f = frameIdx();
    const i = Math.floor(f);
    const t = f - i;
    const one = (k, a) => { for (const p of sr.frames[k] ?? []) drawPicture(pic(p.url), sr.bbox, sr.mercator, a * (p.alpha ?? 1), p.glow); };
    one(i, t > 0 && sr.frames[i + 1] ? 1 - t : 1);
    if (t > 0 && sr.frames[i + 1]) one(i + 1, t);
  }
  async function loadImagery(layer) {
    const have = st.img[layer];
    if (have && Date.now() - have.at < 4 * 60_000) return;
    st.loading.img = true; st.loading.imgError = false; refresh();
    try {
      const r = await api(`/api/imagery?layer=${layer}`);
      if (cancelled()) return;
      st.img[layer] = { ...r.data, at: Date.now() };
      // Fetch every frame now, so the timeline plays smoothly.
      for (const fr of r.data.frames) for (const p of fr) pic(p.url);
    } catch { st.loading.imgError = true; }
    st.loading.img = false;
    if (!cancelled()) refresh();
  }
  const at = (arr, f) => {
    if (!arr) return null;
    const i = Math.floor(f);
    const a = arr[i];
    const b = arr[Math.min(i + 1, arr.length - 1)];
    if (a == null || b == null) return a ?? b ?? null;
    return a + (b - a) * (f - i);
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- drawing

  function path(rings, close) {
    g.beginPath();
    for (const ring of rings) {
      ring.forEach((p, i) => { const [x, y] = toScreen(p); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      if (close) g.closePath();
    }
  }

  function label(text, x, y, { bg = 'rgba(255,255,255,0.85)', fg = '#12241B', font = '500 11px "MiSans Arabic", sans-serif', padX = 4, h = 16, radius = 4, align = 'center' } = {}) {
    g.font = font;
    const w = g.measureText(text).width + padX * 2;
    const left = align === 'center' ? x - w / 2 : x;
    if (isImg()) {
      // Over the radar and the satellite: no box, only a thin halo round the letters, so the
      // names do not hide the rain or the clouds beneath them.
      const dark = st.layer !== 'rain';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round'; g.lineWidth = 3;
      g.strokeStyle = dark ? 'rgba(10,20,30,0.75)' : 'rgba(255,255,255,0.85)';
      g.strokeText(text, left + w / 2, y + 1);
      g.fillStyle = dark ? '#fff' : fg;
      g.fillText(text, left + w / 2, y + 1);
      return w;
    }
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(left, y - h / 2, w, h, radius); g.fill();
    g.fillStyle = fg;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, left + w / 2, y + 1);
    return w;
  }

  /** Each strike as a small bolt, the oldest first so the newest lie on top; the newest also ringed. */
  function drawStrikes(strikes) {
    const sz = Math.min(11, 6 + st.zoom * 0.9);
    for (let i = strikes.length - 1; i >= 0; i--) {
      const [lat, lon, age] = strikes[i];
      const [x, y] = toScreen(proj(lat, lon));
      if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
      const k = sz / 7;
      g.beginPath();
      g.moveTo(x + 1.5 * k, y - 7 * k); g.lineTo(x - 3.5 * k, y + 1 * k); g.lineTo(x - 0.3 * k, y + 1 * k);
      g.lineTo(x - 1.5 * k, y + 7 * k); g.lineTo(x + 3.5 * k, y - 1 * k); g.lineTo(x + 0.3 * k, y - 1 * k); g.closePath();
      g.fillStyle = strikeColor(age); g.fill();
      g.lineWidth = 1; g.lineJoin = 'round'; g.strokeStyle = 'rgba(20,20,20,0.75)'; g.stroke();
      if (age < 5) { g.beginPath(); g.arc(x, y, sz * 1.25, 0, Math.PI * 2); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,225,77,0.9)'; g.stroke(); }
    }
  }

  function draw() {
    if (!W) return;
    const theme = THEME[st.layer] ?? THEME.light;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Cleared first: the sea is see-through, and the last layer must not show under it.
    g.clearRect(0, 0, W, H);
    g.fillStyle = theme.sea; g.fillRect(0, 0, W, H);
    g.direction = 'rtl';

    path(SHAPE.outer, true); g.fillStyle = theme.land; g.fill();
    g.lineJoin = 'round'; g.lineWidth = 1.5; g.strokeStyle = theme.coast; g.stroke();
    if (st.regions) {
      g.setLineDash([6, 4]); g.lineWidth = 1;
      SHAPE.regions.forEach((r) => { path(r, false); g.stroke(); });
      g.setLineDash([]);
    }
    g.fillStyle = theme.lake;
    SHAPE.lakes.forEach((r) => { path(r, true); g.fill(); });

    // Observed pictures, then the coast and the regions again over them.
    if (isImg()) {
      drawImagery();
      const dark = st.layer !== 'rain';
      g.lineJoin = 'round'; g.lineWidth = 1.5; g.strokeStyle = dark ? 'rgba(255,255,255,0.85)' : theme.coast;
      path(SHAPE.outer, true); g.stroke();
      if (st.regions) {
        g.setLineDash([6, 4]); g.lineWidth = 1; g.strokeStyle = dark ? 'rgba(255,255,255,0.6)' : theme.coast;
        SHAPE.regions.forEach((r) => { path(r, false); g.stroke(); });
        g.setLineDash([]);
      }
    }

    if (st.layer === 'storms' && st.lightning) drawStrikes(st.lightning.strikes);

    if (st.layer === 'quakes' && st.quakes) {
      for (const q of st.quakes) {
        const [x, y] = toScreen(proj(q.lat, q.lon));
        const r = (5 + q.mag * 4) / 2 + 2;
        const strong = q.mag >= 3;
        g.fillStyle = strong ? 'rgba(217,69,43,0.35)' : 'rgba(199,119,0,0.3)';
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        g.lineWidth = 2; g.strokeStyle = q.id === st.quake ? '#12241B' : strong ? '#D9452B' : '#C77700';
        g.stroke();
      }
    }

    // Villages and towns (OpenStreetMap), shown once zoomed in. Labels skip collisions.
    const taken = [];
    const free = (x, y, w, h) => {
      if (taken.some((r) => x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1])) return false;
      taken.push([x, y, w, h]);
      return true;
    };
    // Where each city's pin and name go: on the city if there is room, else the nearest free spot
    // around it (with a thin line back to the city), so close cities do not hide one another.
    const values = st.layer === 'temp' || st.layer === 'wind';
    const overlap = (b) => taken.reduce((a, r) => a + Math.max(0, Math.min(b[0] + b[2], r[0] + r[2]) - Math.max(b[0], r[0])) * Math.max(0, Math.min(b[1] + b[3], r[1] + r[3]) - Math.max(b[1], r[1])), 0);
    const order = [...visibleCities()].sort((a, b) => (b.id === st.sel) - (a.id === st.sel) || b.major - a.major);
    const cityPlaces = new Map();
    pinSpots = cityPlaces;
    const SHIFTS = [[0, 0], [0, -26], [0, 26], [-40, 0], [40, 0], [-40, -22], [40, -22], [-40, 22], [40, 22], [0, -48], [0, 48], [-70, 0], [70, 0], [-60, -40], [60, -40], [-60, 40], [60, 40], [-90, -20], [90, -20], [-90, 20], [90, 20], [0, -70], [0, 70], [-100, 0], [100, 0]];
    for (const c of order) {
      const [x, y] = toScreen(proj(c.lat, c.lon));
      g.font = '500 11px "MiSans Arabic", sans-serif';
      const nw = g.measureText(c.name).width + 8;
      let pick = null;
      if (values) {
        const n = st.now?.[c.id];
        const text = !n ? '…' : st.layer === 'wind' ? String(Math.round(n.wind ?? 0)) : (n.temp == null ? '—' : `${Math.round(n.temp)}°`);
        g.font = '600 12px "MiSans Arabic", sans-serif';
        const pw = Math.max(g.measureText(text).width + 12, 32);
        // The first spot with no overlap; failing that, the one that overlaps least.
        let least = Infinity;
        for (const [dx, dy] of SHIFTS) {
          const px = x + dx, py = y + dy;
          // The name under the pin, or beside it.
          for (const [lx, ly] of [[px - nw / 2, py + 12], [px + pw / 2 + 2, py - 8], [px - pw / 2 - 2 - nw, py - 8], [px - nw / 2, py - 28]]) {
            const pin = [px - pw / 2, py - 10, pw, 20], name = [lx, ly, nw, 16];
            const o = overlap(pin) + overlap(name) + (Math.abs(dx) + Math.abs(dy)) * 0.01;
            if (o < least) { least = o; pick = { x, y, px, py, pw, text, lx, ly, pin, name }; }
          }
          if (least < 1) break;
        }
      } else {
        let least = Infinity;
        for (const [lx, ly] of [[x - 7 - nw, y - 8], [x + 7, y - 8], [x - nw / 2, y - 24], [x - nw / 2, y + 7], [x - 7 - nw, y - 20], [x - 7 - nw, y + 4], [x + 7, y - 20], [x + 7, y + 4]]) {
          const name = [lx, ly, nw, 16];
          const o = overlap(name);
          if (o < least) { least = o; pick = { x, y, lx, ly, name }; }
          if (o < 1) break;
        }
      }
      if (pick.pin) taken.push(pick.pin);
      taken.push(pick.name, [x - 5, y - 5, 10, 10]);
      cityPlaces.set(c.id, pick);
    }
    if (st.places && st.zoom >= PLACES_ZOOM) {
      const dark = st.layer === 'storms' || st.layer === 'clouds';
      for (const [name, lat, lon, kind] of visiblePlaces()) {
        const [x, y] = toScreen(proj(lat, lon));
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
        const big = kind !== 'v';
        g.fillStyle = dark ? 'rgba(255,255,255,0.85)' : big ? '#12241B' : '#5C6B62';
        g.beginPath(); g.arc(x, y, big ? 3 : 2.2, 0, Math.PI * 2); g.fill();
        if (st.zoom >= (big ? 2.8 : 4.5)) {
          g.font = `${big ? 600 : 500} ${big ? 11 : 10}px "MiSans Arabic", sans-serif`;
          const w = g.measureText(name).width + 6;
          if (free(x - w - 5, y - 8, w, 16)) label(name, x - w - 5, y, { align: 'start', h: 15, padX: 3, font: g.font, bg: 'rgba(255,255,255,0.78)' });
        }
      }
    }

    // City markers, where the layout above put them: first the lines to pins moved off their
    // city (a thin line and a dot show where it is), so no line crosses a pin.
    if (values) for (const c of order) {
      const k = cityPlaces.get(c.id);
      if (k.px === k.x && k.py === k.y) continue;
      g.strokeStyle = 'rgba(18,36,27,0.55)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(k.x, k.y); g.lineTo(k.px, k.py); g.stroke();
      g.fillStyle = '#12241B'; g.beginPath(); g.arc(k.x, k.y, 2.5, 0, Math.PI * 2); g.fill();
    }
    for (const c of order) {
      const k = cityPlaces.get(c.id);
      const { x, y } = k;
      if (x < -60 || y < -60 || x > W + 60 || y > H + 60) continue;
      if (values) {
        const n = st.now?.[c.id];
        const [bg, fg] = pinColors(st.layer, n);
        g.font = '600 12px "MiSans Arabic", sans-serif';
        g.fillStyle = bg; g.beginPath(); g.roundRect(k.px - k.pw / 2, k.py - 10, k.pw, 20, 10); g.fill();
        g.lineWidth = 2; g.strokeStyle = c.id === st.sel ? '#1F74B0' : 'rgba(18,36,27,0.15)'; g.stroke();
        g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k.text, k.px, k.py + 1); // canvas: no bidi isolates
      } else {
        g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#12241B'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
      }
    }
    // The names over every pin, so a pin never hides a name.
    for (const c of order) {
      const k = cityPlaces.get(c.id);
      if (k.x < -60 || k.y < -60 || k.x > W + 60 || k.y > H + 60) continue;
      label(c.name, k.lx, k.ly + 8, { align: 'start' });
    }

    // GPS fix (blue dot with accuracy ring) and the selected village / point.
    if (st.gps) {
      const [x, y] = toScreen(proj(st.gps.lat, st.gps.lon));
      const r = ((st.gps.accuracy ?? 0) / 1000 / KM_PER_UNIT) * scale();
      if (r > 8) { g.fillStyle = 'rgba(31,95,168,0.15)'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1F5FA8'; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
    }
    if (st.place && st.place.kind !== 'gps') {
      const [x, y] = toScreen(proj(st.place.lat, st.place.lon));
      g.fillStyle = '#1F74B0';
      g.beginPath(); g.arc(x, y - 16, 9, Math.PI * 0.85, Math.PI * 0.15); g.lineTo(x, y); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y - 16, 3.5, 0, Math.PI * 2); g.fill();
      label(st.place.name, x, y + 12, { font: '600 12px "MiSans Arabic", sans-serif', h: 18 });
    }

    // Scale bar
    const pxPerKm = scale() / KM_PER_UNIT;
    const km = [100, 50, 20, 10, 5, 2, 1].find((k) => k * pxPerKm <= 110) ?? 1;
    $('#scale .bar').style.width = `${km * pxPerKm}px`;
    $('#scale span').textContent = `${km} كم`;
  }

  // ---------------------------------------------------------------- chrome

  function chrome() {
    $('#sub').textContent = SUBTITLE[st.layer];
    cv.setAttribute('aria-label', `خريطة فلسطين التفاعلية — ${SUBTITLE[st.layer]}`);
    const cur = LAYERS.find((x) => x[0] === st.layer);
    $('#layer-btn').innerHTML = `${icon(cur[2], 18)}<span>${cur[1]}</span><span class="lb-chev" aria-hidden="true">${icon('chevronDown', 18)}</span>`;
    $('#layer-btn').setAttribute('aria-label', `الخريطة: ${cur[1]}. اضغط للاختيار`);
    $('#layers').innerHTML = LAYERS.map(([k, v, ic]) =>
      `<button class="ls-cell" data-action="layer" data-k="${k}" aria-pressed="${k === st.layer}">${icon(ic, 24)}<span>${v}</span></button>`).join('');
    const reg = $('#reg-btn');
    reg.classList.toggle('on', st.regions);
    reg.setAttribute('aria-pressed', st.regions);
    const lg = LEGEND[st.layer];
    const legend = $('#legend');
    legend.hidden = !lg;
    // The radar comes from IMS: its name on the rain map.
    $('#credit').hidden = st.layer !== 'rain';
    // Small: a strip from light to heavy for the rain, a row of dots for the others.
    legend.innerHTML = !lg ? '' : st.layer === 'rain'
      ? `<span>خفيف</span><b class="strip" aria-label="${esc(lg.map((x) => x[1]).join('، '))}"></b><span>غزير</span>`
      : lg.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('');
    const busy = st.layer === 'quakes' ? st.loading.quakes : st.layer === 'storms' ? st.loading.lightning : isImg() ? st.loading.img : ['temp', 'wind'].includes(st.layer) ? st.loading.now : st.loading.grid;
    $('#ml').innerHTML = busy ? '<div class="spinner"></div>' : '';
    panel();
  }

  function panel() {
    const p = $('#panel');
    const msg = st.msg ? `<div class="banner" role="status">${esc(st.msg)}</div>` : '';
    if (!isImg()) $('#timebar').innerHTML = '';
    if (st.layer === 'storms') {
      const lt = st.lightning;
      if (!lt) {
        p.innerHTML = `${msg}<section class="card"><div class="muted small">${st.loading.lightningError ? 'تعذّر تحميل بيانات البرق. حاول بعد قليل.' : 'جارٍ تحميل البرق…'}</div></section>`;
        return;
      }
      const [w, so, e, n] = NEAR;
      const near = lt.strikes.filter(([la, lo]) => la >= so && la <= n && lo >= w && lo <= e);
      const recent = near.filter((x) => x[2] < 15).length;
      p.innerHTML = `${msg}<section class="card"><div class="row">
        <span class="lt-badge">${icon('bolt', 22)}</span>
        <div class="grow"><div class="bold">${near.length ? `${F.ltr(String(near.length))} موقع برق في فلسطين ومحيطها خلال الساعة الأخيرة` : 'لا برق في فلسطين ومحيطها خلال الساعة الأخيرة'}</div>
        <div class="muted tiny">${near.length ? (recent ? `منها ${F.ltr(String(recent))} في آخر 15 دقيقة · ` : 'لا برق في آخر 15 دقيقة · ') : ''}آخر رصد ${hebronClock(lt.at)} · اللون عمر الومضة</div></div>
      </div></section>`;
      return;
    }
    if ((st.layer === 'temp' || st.layer === 'wind') && st.place) {
      const pl = st.place;
      const n = st.placeNow;
      p.innerHTML = `${msg}<section class="card"><div class="row">
        <div class="grow"><div class="display" style="font-size:18px">${esc(pl.name)}</div>
          <div class="muted small">${esc([ctx.gpsLabel(pl), pl.area].filter(Boolean).join(' · '))}</div>
          <div class="muted small">${n ? `${F.weatherText(n.code)} · مطر ${n.precipProb}% · رياح ${F.round(n.wind)} كم/س` : n === null ? 'جارٍ تحميل الطقس…' : ''}</div></div>
        <div class="display" style="font-size:30px">${n ? F.deg(n.temp) : '—'}</div>
        <button class="icon-btn primary" data-action="open" aria-label="تفاصيل ${esc(pl.name)}">${icon('forward')}</button>
      </div></section>`;
      return;
    }
    if (st.layer === 'temp' || st.layer === 'wind') {
      const c = ctx.cities.find((x) => x.id === st.sel) ?? ctx.cities[0];
      const n = st.now?.[c.id];
      p.innerHTML = `<section class="card"><div class="row">
        <div class="grow"><div class="display" style="font-size:18px">${esc(c.name)}</div>
          <div class="muted small">${n ? `${F.weatherText(n.code)} · مطر ${n.precipProb}% · رياح ${F.round(n.wind)} كم/س` : esc(ctx.regions[c.region] ?? '')}</div></div>
        <div class="display" style="font-size:30px">${n ? F.deg(n.temp) : '—'}</div>
        <button class="icon-btn primary" data-action="open" aria-label="تفاصيل ${esc(c.name)}">${icon('forward')}</button>
      </div>${st.loading.nowError ? '<div class="banner">تعذّر تحميل قيم المدن</div>' : ''}</section>${msg}`;
    } else if (st.layer === 'quakes') {
      const list = st.quakes ?? [];
      const q = list.find((x) => x.id === st.quake) ?? list[0];
      p.innerHTML = `<section class="card">
        <div class="pills even">${[[1, '24 ساعة'], [7, 'أسبوع'], [30, 'شهر']].map(([d, l]) =>
          `<button class="pill" data-action="days" data-d="${d}" aria-pressed="${d === st.days}">${l}</button>`).join('')}</div>
        ${q ? `<div class="row">
          <div class="mag" style="background:${q.mag >= 3 ? '#D9452B' : '#FFE3B0'};color:${q.mag >= 3 ? '#fff' : 'var(--amber-ink)'}"><span class="num">${q.mag.toFixed(1)}</span></div>
          <div class="grow"><div class="bold">${esc(q.place)}</div>
            <div class="muted tiny">${new Date(q.time).toLocaleString('ar', { timeZone: 'Asia/Hebron', dateStyle: 'medium', timeStyle: 'short' })} · عمق ${Math.round(q.depthKm)} كم${q.felt ? ' · شُعر بها' : ''}</div></div>
        </div>
        <div class="muted tiny">${list.length} هزة في الفترة · اضغط على دائرة لعرض تفاصيلها</div>`
        : `<div class="muted small">${st.loading.quakesError ? 'تعذّر تحميل بيانات الزلازل' : st.loading.quakes ? 'جارٍ التحميل…' : 'لا توجد هزات مسجّلة في هذه الفترة'}</div>`}
      </section>`;
    } else {
      // The pictures' time floats over the foot of the map.
      p.innerHTML = msg;
      const tb = $('#timebar');
      const sr = st.img[st.layer];
      if (!sr?.frames?.length) {
        const why = st.loading.img ? 'جارٍ تحميل الصور…' : st.loading.imgError ? 'تعذّر تحميل الصور. حاول بعد قليل.'
          : st.layer === 'rain' ? 'لا تتوفر صور رادار حديثة الآن.' : 'لا تتوفر صور حديثة الآن.';
        tb.innerHTML = `<div class="mt-bar"><span class="grow small" style="padding:8px 0">${why}</span></div>`;
        return;
      }
      const f = frameIdx();
      const last = sr.times.length - 1;
      tb.innerHTML = `<div class="mt-bar">
          <button class="mt-play" data-action="play" id="play" aria-label="${st.playing ? 'إيقاف' : 'تشغيل'}">${icon(st.playing ? 'pause' : 'play', 18)}</button>
          <div class="timeline grow">
            <div class="tl-label" id="tl-label" aria-live="off">${esc(timeLabel(f))}</div>
            <input type="range" id="tl" min="0" max="${last}" step="0.01" value="${f}" aria-label="الوقت" aria-valuetext="${esc(timeLabel(f))}">
          </div>
        </div>`;
    }
  }

  /** "الآن", "بعد 3 س · 5:00", "قبل 2 س · 1:00" for a (fractional) frame. */
  function timeLabel(f) {
    if (isImg()) {
      const sr = st.img[st.layer];
      const last = sr.times.length - 1;
      const k = Math.round(f);
      const t = sr.times[k] ?? sr.times[last];
      const ago = Math.round((new Date(sr.times[last]) - new Date(t)) / 60000);
      return k >= last ? `آخر صورة · ${hebronClock(t)}` : `قبل ${ago} د · ${hebronClock(t)}`;
    }
    const gd = st.grid;
    const d = Math.round(f - gd.nowIndex);
    const t = gd.times[Math.round(f)] ?? gd.times[gd.nowIndex];
    return d === 0 ? `الآن · ${F.clock(t)}` : `${d > 0 ? 'بعد' : 'قبل'} ${Math.abs(d)} س · ${F.clock(t)}`;
  }
  function syncTimeline() {
    const tl = $('#tl');
    if (!tl || !series()) return;
    const f = frameIdx();
    tl.value = f;
    const text = timeLabel(f);
    tl.setAttribute('aria-valuetext', text);
    $('#tl-label').textContent = text;
  }

  // Wind streaks: short lines drifting with the wind at each point (now), redrawn with the map.
  const wind = { parts: [], last: 0 };
  function windAt(lat, lon) {
    const gd = st.grid;
    if (!gd?.wind) return null;
    if (wind.grid !== gd) {
      wind.grid = gd;
      wind.lats = [...new Set(gd.points.map((p) => p[0]))].sort((a, b) => a - b);
      wind.lons = [...new Set(gd.points.map((p) => p[1]))].sort((a, b) => a - b);
      wind.index = new Map(gd.points.map((p, i) => [`${p[0]},${p[1]}`, i]));
    }
    const { lats, lons, index } = wind;
    const cell = (arr, v) => Math.max(0, Math.min(arr.length - 2, arr.findIndex((x) => x > v) - 1));
    const i = cell(lats, lat); const j = cell(lons, lon);
    const ty = Math.max(0, Math.min(1, (lat - lats[i]) / (lats[i + 1] - lats[i])));
    const tx = Math.max(0, Math.min(1, (lon - lons[j]) / (lons[j + 1] - lons[j])));
    const f = gd.nowIndex;
    let u = 0; let v = 0; let s = 0;
    for (const [di, dj, w] of [[0, 0, (1 - ty) * (1 - tx)], [0, 1, (1 - ty) * tx], [1, 0, ty * (1 - tx)], [1, 1, ty * tx]]) {
      const k = index.get(`${lats[i + di]},${lons[j + dj]}`);
      const sp = gd.wind[k]?.[f]; const dir = gd.windDir[k]?.[f];
      if (sp == null || dir == null) continue;
      // Direction is where the wind comes from: it blows the other way. Screen y points south.
      const rad = (dir * Math.PI) / 180;
      u += -Math.sin(rad) * sp * w; v += Math.cos(rad) * sp * w; s += sp * w;
    }
    return { u, v, speed: s };
  }
  function seed(p) {
    const s = scale();
    p.x = st.cx + (Math.random() - 0.5) * (W / s);
    p.y = st.cy + (Math.random() - 0.5) * (H / s);
    p.age = 0; p.life = 1.5 + Math.random() * 2.5;
    return p;
  }
  function drawWind(dt) {
    const want = Math.round(Math.min(420, (W * H) / 1400));
    while (wind.parts.length < want) wind.parts.push(seed({}));
    wind.parts.length = want;
    g.lineCap = 'round'; g.lineWidth = 1.4;
    const s = scale();
    for (const p of wind.parts) {
      const w = windAt(33.4 - p.y / 92, p.x / (92 * K) + 34.1);
      if (!w || w.speed < 1) { seed(p); continue; }
      const pxPerSec = 6 + w.speed * 1.4;                   // screen speed grows with the wind
      const norm = Math.hypot(w.u, w.v) || 1;
      p.x += ((w.u / norm) * pxPerSec * dt) / s;
      p.y += ((w.v / norm) * pxPerSec * dt) / s;
      p.age += dt;
      const [x, y] = toScreen([p.x, p.y]);
      if (p.age > p.life || x < 0 || y < 0 || x > W || y > H) { seed(p); continue; }
      const len = 6 + w.speed * 0.5;
      const fade = Math.min(1, p.age / 0.4, (p.life - p.age) / 0.4);
      g.strokeStyle = `rgba(31,116,176,${(0.55 * fade).toFixed(2)})`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - (w.u / norm) * len, y - (w.v / norm) * len); g.stroke();
    }
  }

  // One animation loop: plays the timeline and moves the wind streaks.
  let raf = 0;
  function tick(ts) {
    raf = 0;
    if (cancelled()) return;
    const dt = Math.min(0.1, (ts - (wind.last || ts)) / 1000);
    wind.last = ts;
    if (st.playing && series()?.times?.length) {
      const last = series().times.length - 1;
      // Pictures: about three frames a second; the model's hours: about 0.8 s each.
      st.frame = frameIdx() + dt * (isImg() ? 3 : 1.25);
      if (st.frame > last) st.frame = 0;
      syncTimeline();
    }
    const windOn = st.layer === 'wind' && st.grid?.wind && !reducedMotion;
    if (st.playing || windOn) {
      draw();
      if (windOn) drawWind(dt);
      raf = requestAnimationFrame(tick);
    }
  }
  const animate = () => { if (!raf) { wind.last = 0; raf = requestAnimationFrame(tick); } };

  const refresh = () => { chrome(); draw(); animate(); };

  // ---------------------------------------------------------------- data

  async function fetchInto(key, path) {
    st.loading[key] = true; st.loading[`${key}Error`] = false; refresh();
    try { const r = await api(path); if (!cancelled()) st[key] = r.data; } catch { st.loading[`${key}Error`] = true; }
    st.loading[key] = false;
    if (!cancelled()) refresh();
  }
  fetchInto('now', '/api/now');
  fetchInto('places', '/api/places').then(() => { placesCache = null; });

  /** Current conditions for the selected village / point. */
  async function loadPlaceNow() {
    const pl = st.place;
    if (!pl) return;
    st.placeNow = null;
    refresh();
    try {
      const fc = (await api(`/api/forecast?lat=${pl.lat}&lon=${pl.lon}`)).data;
      if (cancelled() || st.place !== pl) return;
      const key = (fc.current.time ?? '').slice(0, 13);
      const h = fc.hours.find((x) => x.time.slice(0, 13) >= key) ?? fc.hours[0];
      st.placeNow = { temp: fc.current.temp, code: fc.current.code, wind: fc.current.wind, precipProb: h?.precipProb ?? 0 };
    } catch {
      st.placeNow = undefined;
    }
    if (!cancelled()) refresh();
  }
  if (st.place) {
    [st.cx, st.cy] = proj(st.place.lat, st.place.lon);
    st.zoom = 4;
    loadPlaceNow();
  }
  fetchInto('grid', '/api/grid');
  const loadQuakes = () => fetchInto('quakes', `/api/quakes?days=${st.days}`);
  let lightningAt = 0;
  const loadLightning = () => {
    if (st.lightning && Date.now() - lightningAt < 4 * 60_000) return;
    lightningAt = Date.now();
    fetchInto('lightning', '/api/lightning');
  };
  // The layer list opens as a sheet from the foot of the page and closes on a choice.
  function showSheet(open) {
    sheet.hidden = !open;
    $('#layer-btn').setAttribute('aria-expanded', String(open));
    if (open) $('#layers [aria-pressed="true"]')?.focus();
  }
  loadQuakes();

  // ---------------------------------------------------------------- size

  const ro = new ResizeObserver(() => {
    dpr = window.devicePixelRatio || 1;
    W = wrap.clientWidth; H = wrap.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    draw();
  });
  ro.observe(wrap);

  // ---------------------------------------------------------------- gestures

  const pointers = new Map();
  let moved = 0;
  let pinch = null;

  const zoomAt = (factor, px, py) => {
    const s0 = scale();
    const ux = st.cx + (px - W / 2) / s0;
    const uy = st.cy + (py - H / 2) / s0;
    st.zoom = Math.min(40, Math.max(0.8, st.zoom * factor));
    const s1 = scale();
    st.cx = ux - (px - W / 2) / s1;
    st.cy = uy - (py - H / 2) / s1;
    clampView();
  };
  const clampView = () => { st.cx = Math.min(150, Math.max(-20, st.cx)); st.cy = Math.min(380, Math.max(0, st.cy)); };
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
    }
    wrap.classList.add('dragging');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    const cur = local(e);
    pointers.set(e.pointerId, cur);
    if (pointers.size === 1) {
      const dx = cur[0] - prev[0], dy = cur[1] - prev[1];
      moved += Math.abs(dx) + Math.abs(dy);
      st.cx -= dx / scale(); st.cy -= dy / scale();
      clampView();
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      moved += 10;
      zoomAt(d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch.d = d;
    }
    draw();
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const pt = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) wrap.classList.remove('dragging');
    if (e.type === 'pointerup' && moved < 6 && !pointers.size) tap(pt);
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    zoomAt(e.deltaY > 0 ? 1 / 1.15 : 1.15, x, y);
    draw();
  }, { passive: false });

  // Where each city's pin was drawn last (it may sit beside the city), so a tap on it finds it.
  let pinSpots = new Map();
  function tap([px, py]) {
    const dist = ([x, y]) => Math.hypot(x - px, y - py);
    if (st.layer === 'quakes') {
      const best = (st.quakes ?? []).map((q) => [q, dist(toScreen(proj(q.lat, q.lon)))]).sort((a, b) => a[1] - b[1])[0];
      if (best && best[1] < 40) { st.quake = best[0].id; refresh(); }
    } else {
      const cands = visibleCities().map((c) => {
        const k = pinSpots.get(c.id);
        return [{ city: c }, Math.min(dist(toScreen(proj(c.lat, c.lon))), k?.px != null ? dist([k.px, k.py]) : Infinity)];
      });
      if (st.zoom >= PLACES_ZOOM) {
        for (const [name, lat, lon] of visiblePlaces()) cands.push([{ name, lat, lon }, dist(toScreen(proj(lat, lon)))]);
      }
      const best = cands.sort((a, b) => a[1] - b[1])[0];
      if (!best || best[1] >= 36) return;
      st.msg = '';
      if (best[0].city) {
        st.sel = best[0].city.id;
        st.place = null;
        refresh();
      } else {
        const { name, lat, lon } = best[0];
        st.place = { id: `p${lat}_${lon}`, kind: 'village', name, lat, lon, area: `قرب ${ctx.nearestCity(lat, lon).name}` };
        loadPlaceNow();
      }
    }
  }

  // ---------------------------------------------------------------- controls

  const stop = () => { st.playing = false; };
  const ac = new AbortController();
  const onClick = (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    switch (t.dataset.action) {
      case 'layer': stop(); st.layer = t.dataset.k; st.frame = -1; showSheet(false); if (isImg()) loadImagery(st.layer); if (st.layer === 'storms') loadLightning(); break;
      case 'sheet': showSheet(sheet.hidden); return;
      case 'zin': zoomAt(1.4, W / 2, H / 2); break;
      case 'zout': zoomAt(1 / 1.4, W / 2, H / 2); break;
      case 'reset': st.cx = 65; st.cy = 185; st.zoom = 1; break;
      case 'regions': st.regions = !st.regions; break;
      case 'open':
        if (st.place) ctx.setPlace(st.place);
        else ctx.setCity(st.sel);
        return;
      case 'locate':
        st.msg = 'جارٍ تحديد موقعك…';
        ctx.locate().then((pl) => {
          if (cancelled()) return;
          st.msg = '';
          st.gps = pl;
          st.place = pl;
          [st.cx, st.cy] = proj(pl.lat, pl.lon);
          st.zoom = Math.max(st.zoom, 6);
          if (st.layer !== 'temp' && st.layer !== 'wind') st.layer = 'temp';
          loadPlaceNow();
        }).catch((e) => { if (!cancelled()) { st.msg = e.message; refresh(); } });
        break;
      // A pull down refreshes the data and keeps the view, the layer and the chosen place.
      case 'reload':
        fetchInto('now', '/api/now');
        fetchInto('grid', '/api/grid');
        loadQuakes();
        if (isImg()) { delete st.img[st.layer]; loadImagery(st.layer); }
        if (st.layer === 'storms') { lightningAt = 0; loadLightning(); }
        if (st.place) loadPlaceNow();
        return;
      case 'days': st.days = Number(t.dataset.d); st.quake = null; loadQuakes(); return;
      case 'play':
        if (st.playing) stop();
        else if (series()?.times?.length) { st.frame = isImg() && frameIdx() >= series().times.length - 1 ? 0 : st.frame; st.playing = true; }
        break;
      default: return;
    }
    refresh();
  };
  el.addEventListener('click', onClick, { signal: ac.signal });
  sheet.addEventListener('click', onClick, { signal: ac.signal });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) showSheet(false); }, { signal: ac.signal });

  el.addEventListener('input', (e) => {
    if (e.target.id !== 'tl') return;
    if (st.playing) { stop(); const b = $('#play'); b.innerHTML = icon('play', 18); b.setAttribute('aria-label', 'تشغيل'); }
    st.frame = Number(e.target.value);
    syncTimeline();
    draw();
  }, { signal: ac.signal });

  // Keyboard: arrows pan, +/- zoom (when the map has focus).
  cv.tabIndex = 0;
  cv.addEventListener('keydown', (e) => {
    const step = 30 / scale();
    const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (keys[e.key]) { st.cx += keys[e.key][0]; st.cy += keys[e.key][1]; clampView(); }
    else if (e.key === '+' || e.key === '=') zoomAt(1.3, W / 2, H / 2);
    else if (e.key === '-') zoomAt(1 / 1.3, W / 2, H / 2);
    else return;
    e.preventDefault();
    draw();
  });

  refresh();
  return () => { stop(); cancelAnimationFrame(raf); ro.disconnect(); ac.abort(); sheet.remove(); };
}

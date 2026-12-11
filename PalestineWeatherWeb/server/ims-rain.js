// Rain from the IMS 6-hour rain maps of three models (ICON-IL, COSMO-IL, ECMWF IFS), read off the
// pictures themselves: each picture's colours are turned back into millimetres on a fine grid over
// Palestine, and a place's day is the sum of the four 6-hour pictures that fall in it.
// Where most of the models see rain on a day, the forecast's day says so too.

import { decodePng } from './png.js';
import { pictureUrl, isPicture } from './ims-maps.js';

export const MODELS = ['icon', 'cosmo', 'ifs'];
/** The geographic box the "il" rain pictures cover: west, south, east, north. */
export const PICTURE_BOX = [33.0, 29.0, 36.0, 34.5];
/** The grid kept for Palestine and around it: west, south, east, north, step (degrees). */
export const GRID = [34.0, 31.0, 35.8, 33.4, 0.05];
const COLS = Math.round((GRID[2] - GRID[0]) / GRID[4]) + 1;
const ROWS = Math.round((GRID[3] - GRID[1]) / GRID[4]) + 1;
/** A finer grid over the same box, for the rain totals drawn as a map (≈2 km). */
export const FINE_GRID = [34.0, 31.0, 35.8, 33.4, 0.02];
const dims = (g) => [Math.round((g[2] - g[0]) / g[4]) + 1, Math.round((g[3] - g[1]) / g[4]) + 1];

// The pictures' colours, lightest rain first, each with the millimetres it stands for in 6 hours.
// IMS publishes no legend with these pictures: the values were fitted against model totals drawn
// with a legend (the same COSMO and ECMWF runs summed over 12–15 pictures, 630 points each), and
// both runs gave the same values: about 0.3, 0.75, 2, 4, 7 and 15 mm up to the dark green. The
// rarer colours above it continue the same bands (20–30, 30–40, 40–50 … mm).
const PALETTE = [
  ['#02e8e6', 0.3], ['#029cf0', 0.75], ['#0302f1', 2], ['#03f802', 4], ['#01c602', 7], ['#038d03', 15],
  ['#faf602', 25], ['#e5bc01', 35], ['#f99303', 45], ['#f90603', 62], ['#ca0107', 87], ['#aa0b10', 125],
  ['#ff555a', 175], ['#ff339e', 250], ['#b000b0', 350], ['#ff00fd', 500],
].map(([hex, mm]) => [[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), mm]);
// Some areas are drawn shaded (the colours at 73%); they are read the same.
const SHADE = 0.73;
const COLOURS = [
  [[255, 255, 255], 0], ...PALETTE,
  [[186, 186, 186], 0], ...PALETTE.map(([c, mm]) => [c.map((v) => Math.round(v * SHADE)), mm]),
];
const NEAR = 30 * 30;

/** The millimetres a pixel stands for, or null for a line, a letter or anything else. */
export function pixelMm(r, g, b) {
  let best = null, dist = NEAR;
  for (const [[cr, cg, cb], mm] of COLOURS) {
    const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (d < dist) { dist = d; best = mm; }
  }
  return best;
}

/** The map's frame inside the picture (the dark lines around it), as the first and last pixels inside. */
export function frameOf({ width: w, height: h, rgba }) {
  const dark = (x, y) => { const i = (y * w + x) * 4; return rgba[i] < 60 && rgba[i + 1] < 60 && rgba[i + 2] < 60; };
  const cols = [], rows = [];
  for (let x = 0; x < w; x++) { let c = 0; for (let y = 0; y < h; y++) if (dark(x, y)) c++; if (c > h * 0.6) cols.push(x); }
  for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) if (dark(x, y)) c++; if (c > w * 0.6) rows.push(y); }
  if (cols.length < 2 || rows.length < 2) return null;
  return { x0: cols[0] + 1, x1: cols.at(-1) - 1, y0: rows[0] + 1, y1: rows.at(-1) - 1 };
}

/** One picture read onto the grid: mm in 6 hours per cell, rows north to south. */
export function readPicture(png, grid = GRID) {
  const [COLS, ROWS] = dims(grid);
  const f = frameOf(png);
  if (!f) throw new Error('no map frame');
  const [w, s, e, n] = PICTURE_BOX;
  const px = (lon) => f.x0 + ((lon - w) / (e - w)) * (f.x1 - f.x0);
  const py = (lat) => f.y0 + ((n - lat) / (n - s)) * (f.y1 - f.y0);
  const half = Math.max(1, Math.round(((f.x1 - f.x0) / (e - w)) * grid[4] / 2));
  const out = new Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) {
    const lat = grid[3] - r * grid[4];
    for (let c = 0; c < COLS; c++) {
      const lon = grid[0] + c * grid[4];
      const cx = Math.round(px(lon)), cy = Math.round(py(lat));
      let sum = 0, count = 0;
      for (let y = cy - half; y <= cy + half; y++) {
        for (let x = cx - half; x <= cx + half; x++) {
          if (x < f.x0 || x > f.x1 || y < f.y0 || y > f.y1) continue;
          const i = (y * png.width + x) * 4;
          const mm = pixelMm(png.rgba[i], png.rgba[i + 1], png.rgba[i + 2]);
          if (mm != null) { sum += mm; count++; }
        }
      }
      out[r * COLS + c] = count ? Math.round((sum / count) * 10) / 10 : 0;
    }
  }
  return out;
}

const utc = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(String(s ?? ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toISOString() : null;
};

/** Each model's latest run from IMS's model-maps page: the pictures, each with the time its 6 hours end. */
export function latestRuns(json) {
  const all = json?.data?.model_map ?? {};
  return MODELS.map((model) => {
    const runs = all[model] ?? {};
    for (const run of Object.keys(runs).sort().reverse()) {
      const pics = runs[run]?.il?.Surface?.precPoster?.['Z-2'] ?? {};
      const frames = Object.entries(pics)
        .map(([t, p]) => ({ time: utc(t), path: p }))
        .filter((x) => x.time && isPicture(x.path))
        .sort((a, b) => a.time.localeCompare(b.time));
      if (frames.length) return { model, run: utc(run), frames };
    }
    return null;
  }).filter(Boolean);
}

/**
 * All three models' pictures read onto the grid.
 * @param {(url: string) => Promise<Buffer>} fetchPng
 */
export async function rainGrid(json, fetchPng, limit = 6) {
  const runs = latestRuns(json);
  const jobs = runs.flatMap((r) => r.frames.map((f) => ({ r, f })));
  const read = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < jobs.length) {
      const { f } = jobs[next++];
      try {
        const png = decodePng(await fetchPng(pictureUrl(f.path)));
        read.set(f.path, { mm: readPicture(png), fine: encodeMm(readPicture(png, FINE_GRID)) });
      } catch { /* a missing picture is left out */ }
    }
  }));
  const models = runs.map((r) => ({
    model: r.model,
    run: r.run,
    frames: r.frames.filter((f) => read.has(f.path)).map((f) => ({ time: f.time, ...read.get(f.path) })),
  })).filter((m) => m.frames.length);
  if (!models.length) throw new Error('no IMS rain pictures');
  return { grid: GRID, models };
}

const localDate = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
/** A day with at least this much rain (mm) in a model counts as rainy in it. */
export const WET_DAY_MM = 1;

/**
 * A place's days from the grid: per model the day's millimetres, how many models see rain, and of how many.
 * Each 6 hours count on the day their middle falls on (Palestine time). Null outside the grid.
 */
export function daysAt(g, lat, lon) {
  if (!g?.models?.length) return null;
  const [w, s, e, n, step] = g.grid;
  if (lat < s || lat > n || lon < w || lon > e) return null;
  const cols = Math.round((e - w) / step) + 1;
  const cell = Math.round((n - lat) / step) * cols + Math.round((lon - w) / step);
  const byDate = new Map();
  for (const m of g.models) {
    for (const f of m.frames) {
      const date = localDate(Date.parse(f.time) - 3 * 3600_000);
      const day = byDate.get(date) ?? {};
      day[m.model] = Math.round(((day[m.model] ?? 0) + (f.mm[cell] ?? 0)) * 10) / 10;
      byDate.set(date, day);
    }
  }
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, models]) => {
    const mm = Object.values(models);
    return { date, models, wet: mm.filter((x) => x >= WET_DAY_MM).length, of: mm.length, mm: Math.round(median(mm) * 10) / 10 };
  });
}

/** A 6-hour window with at least this much rain (mm) in a model counts as rainy in it. */
export const WET_WINDOW_MM = 0.5;
const localHour = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
};

/**
 * A place's 6-hour windows from the grid, in Palestine time (start inclusive, end exclusive):
 * how many models see rain in each, of how many, and their median (mm). Null outside the grid.
 */
export function windowsAt(g, lat, lon) {
  if (!g?.models?.length) return null;
  const [w, s, e, n, step] = g.grid;
  if (lat < s || lat > n || lon < w || lon > e) return null;
  const cols = Math.round((e - w) / step) + 1;
  const cell = Math.round((n - lat) / step) * cols + Math.round((lon - w) / step);
  const byEnd = new Map();
  for (const m of g.models) for (const f of m.frames) {
    const x = byEnd.get(f.time) ?? [];
    x.push(f.mm[cell] ?? 0);
    byEnd.set(f.time, x);
  }
  return [...byEnd].sort(([a], [b]) => a.localeCompare(b)).map(([end, mm]) => {
    const ms = Date.parse(end);
    return { start: localHour(ms - 6 * 3600_000), end: localHour(ms), wet: mm.filter((x) => x >= WET_WINDOW_MM).length, of: mm.length, mm: Math.round(median(mm) * 10) / 10 };
  });
}

const wetCode = (code) => code >= 51;

/**
 * The forecast's days corrected by the IMS models: where most of them see rain the day gets a
 * rain probability and amount that say so and a rainy sky; where one of them does, at least 40%.
 * Dry IMS days leave the day as it was.
 */
export function blendDays(days, ims) {
  if (!ims?.length) return days;
  const byDate = new Map(ims.map((d) => [d.date, d]));
  return days.map((d) => {
    const m = byDate.get(d.date);
    if (!m) return d;
    const out = { ...d, ims: { wet: m.wet, of: m.of, mm: m.mm } };
    if (m.wet * 2 > m.of) {
      const prob = m.of === 1 ? 60 : m.wet === m.of ? 80 : 65;
      out.precipProbMax = Math.max(d.precipProbMax ?? 0, prob);
      out.precipSum = Math.max(d.precipSum ?? 0, m.mm);
      if (!wetCode(d.code) && out.precipSum >= 1) out.code = out.precipSum >= 5 ? 63 : 61;
    } else if (m.wet > 0) {
      out.precipProbMax = Math.max(d.precipProbMax ?? 0, 40);
    }
    return out;
  });
}

/**
 * The forecast's hours weighed with the IMS models' 6-hour windows: inside a window most of them
 * see rain in, the chance of rain is at least 60% (80% when all do); where one of them does, 30%.
 * The amount and the sky stay the forecast's: a window is six hours, not one.
 */
export function blendHours(hours, windows) {
  if (!windows?.length || !hours?.length) return hours;
  return hours.map((h) => {
    const w = windows.find((x) => h.time >= x.start && h.time < x.end);
    if (!w || !w.wet) return h;
    const prob = w.wet * 2 > w.of ? (w.wet === w.of ? 80 : 60) : 30;
    return prob > (h.precipProb ?? 0) ? { ...h, precipProb: prob } : h;
  });
}

// ---------------------------------------------------------------- rain totals

/** Millimetres as half-millimetre steps in two bytes each, base64 (a grid travels small). */
export function encodeMm(values) {
  const buf = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => buf.writeUInt16LE(Math.min(65535, Math.max(0, Math.round((v ?? 0) * 2))), i * 2));
  return buf.toString('base64');
}
export function decodeMm(b64) {
  const buf = Buffer.from(b64, 'base64');
  return Array.from({ length: buf.length / 2 }, (_, i) => buf.readUInt16LE(i * 2) / 2);
}

/** Midnight at the end of today in Palestine, as epoch ms. */
function endOfToday(now) {
  const day = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' });
  const noon = Date.parse(`${day}T12:00:00Z`);
  const off = new Date(noon).toLocaleString('en-US', { timeZone: 'Asia/Hebron', hour: 'numeric', hour12: false });
  return noon + (24 - Number(off)) * 3600_000;
}

export const PERIODS = ['today', '24', '48', 'all'];

/**
 * Each model's rain added up over a period from now: the 6-hour pictures that end after now and
 * by the period's end ('today' to midnight, '24' / '48' hours); 'all' is the model's whole run.
 * The fine grid, for the map and the places on it.
 */
export function totals(g, period = 'all', now = Date.now()) {
  if (!g?.models?.length) return null;
  const limit = period === 'today' ? endOfToday(now) : period === '24' ? now + 24 * 3600_000 : period === '48' ? now + 48 * 3600_000 : Infinity;
  return g.models.map((m) => {
    // The whole run for 'all' (as model totals are drawn), else what is still to come.
    const frames = period === 'all' ? m.frames : m.frames.filter((f) => { const t = Date.parse(f.time); return t > now && t <= limit; });
    const [fc, fr] = dims(FINE_GRID);
    const fine = new Array(fc * fr).fill(0);
    for (const f of frames) {
      if (f.fine) decodeMm(f.fine).forEach((v, i) => { fine[i] += v; });
    }
    return {
      model: m.model, run: m.run, frames: frames.length,
      from: frames.length ? new Date(Date.parse(frames[0].time) - 6 * 3600_000).toISOString() : null,
      to: frames.at(-1)?.time ?? null, fine: encodeMm(fine), values: fine,
    };
  });
}

/** A place's total from [totals]' fine grid (nearest cell, the one the map colours), or null outside it. */
export function totalAt(t, lat, lon) {
  const [w, s, e, n, step] = FINE_GRID;
  if (lat < s || lat > n || lon < w || lon > e) return null;
  const [cols] = dims(FINE_GRID);
  const v = t.values[Math.round((n - lat) / step) * cols + Math.round((lon - w) / step)];
  return v == null ? null : Math.round(v * 10) / 10;
}

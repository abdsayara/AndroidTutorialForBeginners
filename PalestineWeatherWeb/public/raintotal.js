// A model's rain added up over a period, drawn by us on the outline of Palestine: the fine grid the
// server builds from the IMS 6-hour pictures, coloured by the steps below, with the cities' totals.
import { LAKES, NEIGHBOURS, OUTER, REGION_LINES } from './shape.js';

const K = Math.cos((31.5 * Math.PI) / 180);
const X = (lon) => (lon - 34.1) * 92 * K;
const Y = (lat) => (33.4 - lat) * 92;

/** Totals' colours: each from its millimetres up (the IMS rain colours on wider steps). */
export const TOTAL_STEPS = [
  [1, '#02e8e6'], [3, '#029cf0'], [5, '#0302f1'], [10, '#03f802'], [15, '#01c602'], [20, '#038d03'],
  [30, '#faf602'], [40, '#e5bc01'], [50, '#f99303'], [75, '#f90603'], [100, '#ca0107'], [150, '#b000b0'],
];
const rgb = TOTAL_STEPS.map(([, c]) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const stepOf = (v) => {
  let i = -1;
  for (let k = 0; k < TOTAL_STEPS.length && v >= TOTAL_STEPS[k][0]; k++) i = k;
  return i;
};

export function totalsLegend() {
  return `<div class="rt-legend" dir="ltr">${TOTAL_STEPS.map(([from, c]) => `<span><i style="background:${c}"></i>${from}</span>`).join('')}<span class="u">ملم</span></div>`;
}

/** Two bytes per cell, little-endian, in half millimetres. */
export function decodeMm(b64) {
  const bin = atob(b64);
  const out = new Float32Array(bin.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) / 2;
  return out;
}

/** The window drawn: the grid's box (lat 31–33.4, lon 34–35.8), in map units. */
const box = (grid) => ({ x: X(grid[0]), y: Y(grid[3]), w: X(grid[2]) - X(grid[0]), h: Y(grid[1]) - Y(grid[3]) });
export const totalAspect = (grid) => { const b = box(grid); return b.w / b.h; };

/**
 * Draws one model's totals into [canvas] (sized by its CSS box).
 * @param {{name:string, lat:number, lon:number, mm:number|null}[]} labels cities and their totals
 */
export function drawTotal(canvas, grid, values, labels = []) {
  const [w, s, e, n, step] = grid;
  const cols = Math.round((e - w) / step) + 1, rows = Math.round((n - s) / step) + 1;
  const b = box(grid);
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 300;
  const cssH = cssW / totalAspect(grid);
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  canvas.style.height = `${cssH}px`;
  const g = canvas.getContext('2d');
  const k = (cssW * dpr) / b.w;
  g.setTransform(k, 0, 0, k, -b.x * k, -b.y * k);

  g.fillStyle = '#DCE8F2'; g.fillRect(b.x, b.y, b.w, b.h);
  g.lineJoin = 'round';
  for (const d of Object.values(NEIGHBOURS)) {
    const p = new Path2D(d);
    g.fillStyle = '#EEF1EC'; g.fill(p);
    g.setLineDash([1.5, 1]); g.lineWidth = 0.4; g.strokeStyle = '#9AA8A0'; g.stroke(p); g.setLineDash([]);
  }
  const land = new Path2D(OUTER);
  g.fillStyle = '#fff'; g.fill(land);

  // The grid twice as fine, each point the mean of its neighbours, so the colours' edges are not steps.
  const F = 2, W2 = (cols - 1) * F + 1, H2 = (rows - 1) * F + 1;
  const at = (r, c) => values[Math.min(rows - 1, r) * cols + Math.min(cols - 1, c)];
  const img = new ImageData(W2, H2);
  for (let R = 0; R < H2; R++) {
    const r = R / F, r0 = Math.floor(r), fr = r - r0;
    for (let C = 0; C < W2; C++) {
      const c = C / F, c0 = Math.floor(c), fc = c - c0;
      const v = at(r0, c0) * (1 - fr) * (1 - fc) + at(r0, c0 + 1) * (1 - fr) * fc + at(r0 + 1, c0) * fr * (1 - fc) + at(r0 + 1, c0 + 1) * fr * fc;
      const si = stepOf(v);
      if (si < 0) continue;
      const o = (R * W2 + C) * 4;
      img.data[o] = rgb[si][0]; img.data[o + 1] = rgb[si][1]; img.data[o + 2] = rgb[si][2]; img.data[o + 3] = 255;
    }
  }
  const off = document.createElement('canvas');
  off.width = W2; off.height = H2;
  off.getContext('2d').putImageData(img, 0, 0);
  g.save(); g.clip(land);
  g.imageSmoothingEnabled = false;
  const half = (step / F / 2);
  g.drawImage(off, X(w - half), Y(n + half), X(e + half) - X(w - half), Y(s - half) - Y(n + half));
  g.restore();

  g.fillStyle = '#9CC3DA';
  LAKES.forEach((d) => g.fill(new Path2D(d)));
  g.lineWidth = 0.5; g.strokeStyle = '#2B3A33'; g.stroke(land);
  g.setLineDash([1.2, 0.9]); g.lineWidth = 0.35;
  REGION_LINES.forEach((d) => g.stroke(new Path2D(d)));
  g.setLineDash([]);

  // The cities' totals: a dot and «name mm», outlined in white so they read on any colour.
  const fs = Math.max(3.2, 11 / (k / dpr));
  g.font = `700 ${fs}px "MiSans Arabic", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'bottom'; g.direction = 'rtl';
  for (const c of labels) {
    if (c.mm == null) continue;
    const x = X(c.lon), y = Y(c.lat);
    g.beginPath(); g.arc(x, y, 0.9, 0, 7); g.fillStyle = '#12241B'; g.fill();
    const text = `${c.name} ${Math.round(c.mm)}`;
    g.lineWidth = fs * 0.28; g.strokeStyle = '#fff'; g.strokeText(text, x, y - 1.2);
    g.fillStyle = '#12241B'; g.fillText(text, x, y - 1.2);
  }
}

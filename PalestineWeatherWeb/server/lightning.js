// Lightning as strikes on the map, the way lightning maps show it everywhere: a mark where the
// lightning was, coloured by how long ago. Made from EUMETSAT's Lightning Imager (Meteosat Third
// Generation), whose open map service gives a picture of the flashes every five minutes: each
// picture's lit spots become points, and the last hour's pictures give their ages.
import { decodePng } from './png.js';

const WMS = 'https://view.eumetsat.int/geoserver/ows';
/** The part of the world read: west, south, east, north (Palestine and around it). */
export const LIGHTNING_BBOX = [31, 28, 38, 35];
const SIZE = 700; // 0.01° a pixel
/** Lit pixels are gathered into cells of this many pixels a side (about 7 km), one strike each. */
const CELL = 7;
/** One hour of five-minute pictures. */
export const STEPS = 12;

export function frameUrl(time) {
  const q = new URLSearchParams({
    service: 'WMS', version: '1.1.1', request: 'GetMap', layers: 'mtg_fd:li_afa', styles: 'mtg_li_afa',
    srs: 'EPSG:4326', bbox: LIGHTNING_BBOX.join(','), width: String(SIZE), height: String(SIZE),
    format: 'image/png', transparent: 'true', time,
  });
  return `${WMS}?${q}`;
}

/** The pictures' times, newest first: every five minutes for the hour before [latest]. */
export function frameTimes(latest) {
  const end = Math.floor(new Date(latest).getTime() / 300000) * 300000;
  return Array.from({ length: STEPS }, (_, i) => new Date(end - i * 300000).toISOString());
}

/** The strikes in one picture: the middle of each cell's lit pixels, with how many lit up. */
export function strikesIn(png) {
  const { width, height, rgba } = decodePng(png);
  const cells = new Map();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < 40) continue;
      const k = Math.floor(y / CELL) * 10000 + Math.floor(x / CELL);
      const c = cells.get(k) ?? { sx: 0, sy: 0, n: 0 };
      c.sx += x; c.sy += y; c.n++;
      cells.set(k, c);
    }
  }
  const [w, s, e, n] = LIGHTNING_BBOX;
  return [...cells.values()].map((c) => ({
    lat: +(n - ((c.sy / c.n + 0.5) / height) * (n - s)).toFixed(3),
    lon: +(w + ((c.sx / c.n + 0.5) / width) * (e - w)).toFixed(3),
    n: c.n,
  }));
}

/**
 * The last hour's strikes, newest first, each as [lat, lon, age in minutes] (age 0: the newest picture).
 * [fetchPng] gets a picture's bytes (null when it cannot).
 */
export async function lightning(latest, fetchPng) {
  const times = frameTimes(latest);
  const pngs = await Promise.all(times.map((t) => fetchPng(frameUrl(t)).catch(() => null)));
  const strikes = [];
  // A spot that flashed in several pictures keeps only its newest mark (the pictures run newest first).
  const seen = new Set();
  pngs.forEach((png, i) => {
    if (!png) return;
    let found = [];
    try { found = strikesIn(png); } catch { return; }
    for (const p of found) {
      const k = `${Math.round(p.lat * 20)},${Math.round(p.lon * 20)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      strikes.push([p.lat, p.lon, i * 5]);
    }
  });
  return { at: times[0], bbox: LIGHTNING_BBOX, minutes: STEPS * 5, read: pngs.filter(Boolean).length, strikes: strikes.slice(0, 2500) };
}

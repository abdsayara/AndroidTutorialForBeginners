// Rain coming in the next two hours, read from the rain radar (IMS, a picture every five minutes).
//
// Only on unsettled days: when the forecast gives no chance of rain anywhere near, the radar is not
// read at all. Otherwise, for a place:
//  - "now": rain covers the ground around it in the latest picture;
//  - "soon": rain is moving towards it and, at the speed it moved over the last half hour, reaches
//    it within two hours (with the time it arrives, where it comes from and how fast);
// and either must also hold in the picture ten minutes earlier, so a single stray echo (or the
// radar's own interference) does not raise an alarm.

import { decodePng } from './png.js';
import { RADAR_BBOX } from './imagery.js';
import { CITIES } from './cities.js';

/** How far ahead to look (minutes). */
export const LEAD_MINUTES = 120;
/** Phones are told when the rain is this close (minutes). */
export const NOTIFY_MINUTES = 30;
/** A picture older than this means the radar is off or late: say nothing. */
const MAX_AGE_MIN = 25;
/** Around a place (km): rain "here" must cover at least this share of the disc. */
const HERE_KM = 3;
const UPWIND_KM = 4;
const COVER = 0.3;
/** Upwind of rain falling now, less than this share wet is a break in it. */
const DRY = 0.12;
/** Light rain at the tail of a front flickers on the radar: rain here this recently still counts… */
const TAIL_MINUTES = 20;
/** …while some is left within this distance (km) and share of it. */
const TAIL_KM = 8;
const TAIL_COVER = 0.05;

// ---------------------------------------------------------------- reading the pictures

/** A radar colour as rain: 0 none, 1 light (blue, cyan), 2 moderate (green), 3 heavy (yellow to red, purple). */
export function rainLevel(r, g, b, a) {
  if (a < 128) return 0;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 40 || max - min < 30) return 0; // dark or grey: not rain
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h >= 170 && h < 260) return 1;
  if (h >= 85 && h < 170) return 2;
  return 3;
}

/** A decoded radar picture as a map of rain levels, one byte a pixel. */
export function levels(png) {
  const { width, height, rgba } = png;
  const map = new Uint8Array(width * height);
  for (let i = 0; i < map.length; i++) {
    const o = i * 4;
    map[i] = rainLevel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]);
  }
  return { width, height, map };
}

export const radarLevels = (buf) => levels(decodePng(buf));

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** Where a place falls on the radar picture (pixels; may be outside it). */
export function toPixel(lat, lon, width, height, bbox = RADAR_BBOX) {
  const [w, s, e, n] = bbox;
  return {
    x: ((lon - w) / (e - w)) * width,
    y: ((mercY(n) - mercY(lat)) / (mercY(n) - mercY(s))) * height,
  };
}

/** Kilometres one pixel covers (east-west, at the picture's middle; the north-south size is the same in Mercator). */
export function kmPerPixel(width, bbox = RADAR_BBOX) {
  const [w, s, e, n] = bbox;
  return ((e - w) / width) * 111.32 * Math.cos((((s + n) / 2) * Math.PI) / 180);
}

/** Rain in a disc: the share of its pixels that are wet, and the level most of the wet ones have. */
export function around(frame, x, y, rPx) {
  const { width, height, map } = frame;
  let all = 0, wet = 0;
  const count = [0, 0, 0, 0];
  const r2 = rPx * rPx;
  for (let dy = -Math.ceil(rPx); dy <= rPx; dy++) {
    for (let dx = -Math.ceil(rPx); dx <= rPx; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const px = Math.round(x + dx), py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      all++;
      const v = map[py * width + px];
      if (v) { wet++; count[v]++; }
    }
  }
  if (!all) return { cover: 0, level: 0 };
  // The heaviest level that at least a quarter of the wet pixels reach.
  let level = 0, acc = 0;
  for (let v = 3; v >= 1; v--) { acc += count[v]; if (wet && acc >= wet * 0.25) { level = v; break; } }
  return { cover: wet / all, level };
}

// ---------------------------------------------------------------- the rain's movement

const BLOCK = 6;   // pixels a cell (about 3.7 km)
const SHIFT = 10;  // cells searched each way

function coarse(frame) {
  const { width, height, map } = frame;
  const w = Math.floor(width / BLOCK), h = Math.floor(height / BLOCK);
  const out = new Float32Array(w * h);
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      let n = 0;
      for (let y = 0; y < BLOCK; y++) {
        const row = (cy * BLOCK + y) * width + cx * BLOCK;
        for (let x = 0; x < BLOCK; x++) if (map[row + x]) n++;
      }
      out[cy * w + cx] = n / (BLOCK * BLOCK);
    }
  }
  return { w, h, g: out };
}

/**
 * How far the rain moved from `before` to `after` (pixels), by the shift that lines the two up
 * best; null when there is too little rain to tell, or nothing lines up. With `near` (pixels),
 * only shifts within `radius` cells of it are tried.
 */
export function motion(before, after, near = null, radius = SHIFT) {
  const a = coarse(before), b = coarse(after);
  const wetCells = (c) => c.g.reduce((n, v) => n + (v >= 0.3 ? 1 : 0), 0);
  if (wetCells(a) < 12 || wetCells(b) < 12) return null;
  const cx = near ? Math.round(near.dx / BLOCK) : 0, cy = near ? Math.round(near.dy / BLOCK) : 0;
  let best = null;
  for (let sy = cy - radius; sy <= cy + radius; sy++) {
    for (let sx = cx - radius; sx <= cx + radius; sx++) {
      let ab = 0, aa = 0, bb = 0;
      for (let y = Math.max(0, -sy); y < Math.min(a.h, a.h - sy); y++) {
        for (let x = Math.max(0, -sx); x < Math.min(a.w, a.w - sx); x++) {
          const va = a.g[y * a.w + x], vb = b.g[(y + sy) * b.w + x + sx];
          ab += va * vb; aa += va * va; bb += vb * vb;
        }
      }
      const score = aa && bb ? ab / Math.sqrt(aa * bb) : 0;
      if (!best || score > best.score) best = { score, dx: sx * BLOCK, dy: sy * BLOCK };
    }
  }
  return best && best.score >= 0.3 ? { dx: best.dx, dy: best.dy } : null;
}

// ---------------------------------------------------------------- one place

/**
 * Rain at a place in one picture: {state: 'now'|'soon'|'none', minutes, level}.
 * `velocity` is in pixels a minute ({vx, vy}), or null when the movement is unknown.
 */
export function rainAt(frame, lat, lon, velocity, lead = LEAD_MINUTES) {
  const km = kmPerPixel(frame.width);
  const p = toPixel(lat, lon, frame.width, frame.height);
  if (p.x < 0 || p.y < 0 || p.x >= frame.width || p.y >= frame.height) return { state: 'none' };
  const here = around(frame, p.x, p.y, HERE_KM / km);
  if (here.cover >= COVER) return { state: 'now', minutes: 0, level: here.level, ...after(frame, p, velocity, lead) };
  if (!velocity) return { state: 'none' };
  for (let t = 5; t <= lead; t += 5) {
    const up = around(frame, p.x - velocity.vx * t, p.y - velocity.vy * t, UPWIND_KM / km);
    if (up.cover >= COVER) return { state: 'soon', minutes: t, level: up.level };
  }
  return { state: 'none' };
}

/**
 * With rain falling now, what follows it upwind: when it clears (`clears`, minutes) and, after the
 * break, the next rain on its way (`next`: {minutes, level}). Nothing when the movement is unknown.
 */
function after(frame, p, velocity, lead) {
  if (!velocity) return {};
  const km = kmPerPixel(frame.width);
  let clears = null;
  for (let t = 5; t <= lead; t += 5) {
    const up = around(frame, p.x - velocity.vx * t, p.y - velocity.vy * t, UPWIND_KM / km);
    if (clears == null) { if (up.cover < DRY) clears = t; continue; }
    if (up.cover >= COVER) return { clears, next: { minutes: t, level: up.level } };
  }
  return clears == null ? {} : { clears };
}

const nearest = (list, time) => list.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a));

/**
 * The radar's view of a set of places.
 * @param {{time: number, frame: object}[]} frames pictures, oldest first (time in ms)
 * @param {{id: string, lat: number, lon: number}[]} places
 * @returns {{at: string|null, results: Record<string, {state, minutes?, level?}>}}
 */
export function assess(frames, places, now = Date.now()) {
  const results = {};
  const latest = frames.at(-1);
  if (!latest || now - latest.time > MAX_AGE_MIN * 60_000) {
    for (const p of places) results[p.id] = { state: 'off' };
    return { at: null, results };
  }
  // The picture ten minutes earlier (the check), and half an hour earlier (the movement).
  const earlier = nearest(frames.slice(0, -1).length ? frames.slice(0, -1) : [latest], latest.time - 10 * 60_000);
  const base = nearest(frames, latest.time - 30 * 60_000);
  const minutes = (latest.time - base.time) / 60_000;
  // Bands of rain line up with themselves at more than one shift, so over half an hour a wrong
  // one can win (rain moving east read as coming from the north-east). The last ten minutes,
  // too short for that, say roughly where it went; the half hour then only refines it.
  const short = earlier !== latest && (latest.time - earlier.time) / 60_000 >= 5 ? motion(earlier.frame, latest.frame, null, 4) : null;
  const scale = short ? minutes / ((latest.time - earlier.time) / 60_000) : 1;
  const guess = short && { dx: short.dx * scale, dy: short.dy * scale };
  const m = base !== latest && minutes >= 10 ? motion(base.frame, latest.frame, guess, guess ? 3 : SHIFT) : null;
  const velocity = m ? { vx: m.dx / minutes, vy: m.dy / minutes } : null;
  const gap = (latest.time - earlier.time) / 60_000;

  // The pictures of the last twenty minutes, for light rain the radar shows only now and then.
  const recent = frames.filter((f) => f !== latest && latest.time - f.time <= TAIL_MINUTES * 60_000);
  for (const p of places) {
    let now1 = rainAt(latest.frame, p.lat, p.lon, velocity);
    if (now1.state !== 'now') now1 = tail(latest, recent, p, now1) ?? now1;
    // Rain on its way to a place it rained on a little earlier: a break between showers.
    if (now1.state === 'soon' && frames.some((f) => f !== latest && wetAt(f, p))) now1 = { ...now1, lull: true };
    // Rain that has been dying out on its way, or that has kept vanishing before reaching this place
    // over the last hour or two: not said to be coming, or said with a weak chance.
    if (velocity && now1.state === 'soon') now1 = fading(frames, p, velocity, now1);
    if (velocity && now1.next) {
      const n = fading(frames, p, velocity, { state: 'soon', ...now1.next });
      now1 = n.state === 'soon' ? { ...now1, next: { ...now1.next, ...(n.weak ? { weak: true } : {}) } } : (({ next, ...rest }) => rest)(now1);
    }
    if (now1.state === 'none' || now1.tail || earlier === latest) { results[p.id] = withEta(now1, latest.time); continue; }
    // The same rain ten minutes earlier: here already, or on its way (a little further out).
    const before = rainAt(earlier.frame, p.lat, p.lon, velocity, LEAD_MINUTES + gap + 5);
    results[p.id] = before.state === 'none' ? { state: 'none' } : withEta(now1, latest.time);
  }
  const out = { at: new Date(latest.time).toISOString(), results };
  if (velocity) out.motion = movement(velocity, kmPerPixel(latest.frame.width));
  return out;
}

// ---------------------------------------------------------------- rain that dies out on the way

/** How much the approaching rain may shrink, as a share of what it was, before it counts as fading. */
const FADE_RATIO = 0.6;
/** Rain that headed here over the last two hours and arrived less often than this: it tends to die out on the way. */
const ARRIVE_SHARE = 0.34;

/**
 * Rain seen on its way to a place ({state: 'soon', minutes}), checked against the last hour or two:
 *  - its own trend: the same rain followed back along its track half an hour and an hour ago, and
 *    shrinking since (smaller, or lighter), carried forward to when it would arrive;
 *  - the place's record: rain that headed this way earlier in the pictures and whether it got here.
 * Both against it: the rain is said not to be coming ('none', `faded`). One of them: it stays, with
 * `weak` (a low chance it gets here).
 */
export function fading(frames, p, velocity, r) {
  const latest = frames.at(-1);
  const km = kmPerPixel(latest.frame.width);
  const at = (f) => toPixel(p.lat, p.lon, f.frame.width, f.frame.height);
  const disc = (f, x, y, rKm) => around(f.frame, x, y, rKm / km);
  const t = r.minutes;

  // Its own trend.
  const P = at(latest);
  const ux = P.x - velocity.vx * t, uy = P.y - velocity.vy * t;
  const nowUp = disc(latest, ux, uy, UPWIND_KM);
  let dying = false, gone = false;
  for (const back of [60, 30]) {
    const f = nearest(frames, latest.time - back * 60_000);
    const age = (latest.time - f.time) / 60_000;
    if (age < back - 10) continue;
    const then = disc(f, ux - velocity.vx * age, uy - velocity.vy * age, UPWIND_KM);
    if (then.cover < COVER) continue;
    const ratio = nowUp.cover / then.cover;
    const lighter = nowUp.level < then.level;
    if (ratio < FADE_RATIO || (lighter && ratio < 0.9)) {
      dying = true;
      // Shrinking at the same pace until it arrives: what is left of it then.
      if (nowUp.cover * ratio ** (t / age) < DRY) gone = true;
    }
    break;
  }

  // The place's record: each earlier picture with rain heading here, and whether it arrived.
  let tries = 0, arrived = 0;
  for (const a of frames) {
    for (const tau of [15, 30, 45, 60]) {
      const due = a.time + tau * 60_000;
      if (due > latest.time) break;
      const b = nearest(frames, due);
      if (Math.abs(b.time - due) > 4 * 60_000 || b === a) continue;
      const pa = at(a), pb = at(b);
      if (disc(a, pa.x - velocity.vx * tau, pa.y - velocity.vy * tau, UPWIND_KM).cover < COVER) continue;
      tries++;
      if (disc(b, pb.x, pb.y, HERE_KM + 2).cover >= COVER / 2) arrived++;
    }
  }
  const vanishes = tries >= 3 && arrived / tries < ARRIVE_SHARE;

  if ((dying && vanishes) || gone) return { state: 'none', faded: true };
  if (dying || vanishes) return { ...r, weak: true };
  return r;
}

/**
 * The end of a rainy spell: rain covered the place in a picture of the last twenty minutes and
 * some is still around it, though the latest picture shows none right on it. Light rain is still
 * falling then, more often than not; rain seen on its way stays as the next one. Null otherwise.
 */
/** Rain covers the ground around a place in a picture. */
function wetAt(f, p) {
  const q = toPixel(p.lat, p.lon, f.frame.width, f.frame.height);
  return around(f.frame, q.x, q.y, HERE_KM / kmPerPixel(f.frame.width)).cover >= COVER;
}

function tail(latest, recent, p, seen) {
  const fr = latest.frame;
  const km = kmPerPixel(fr.width);
  const at = toPixel(p.lat, p.lon, fr.width, fr.height);
  if (at.x < 0 || at.y < 0 || at.x >= fr.width || at.y >= fr.height) return null;
  if (around(fr, at.x, at.y, TAIL_KM / km).cover < TAIL_COVER) return null;
  if (!recent.some((f) => wetAt(f, p))) return null;
  return { state: 'now', minutes: 0, level: 1, tail: true, ...(seen.state === 'soon' ? { next: { minutes: seen.minutes, level: seen.level } } : {}) };
}

/** Rain on its way, with the time it arrives (ISO, from the picture's time); the same for the next rain after a break. */
function withEta(r, pictureMs) {
  const eta = (m) => new Date(pictureMs + m * 60_000).toISOString();
  if (r.state === 'soon') return { ...r, eta: eta(r.minutes) };
  if (r.next) return { ...r, next: { ...r.next, eta: eta(r.next.minutes) } };
  return r;
}

const FROM = ['الشمال', 'الشمال الشرقي', 'الشرق', 'الجنوب الشرقي', 'الجنوب', 'الجنوب الغربي', 'الغرب', 'الشمال الغربي'];

/**
 * The rain's movement in words: where it comes from and how fast (km/h).
 * `velocity` in pixels a minute, x east and y south.
 */
export function movement(velocity, km) {
  const speed = Math.round(Math.hypot(velocity.vx, velocity.vy) * km * 60);
  // The bearing it moves towards (clockwise from north), turned round: where it comes from.
  const towards = (Math.atan2(velocity.vx, -velocity.vy) * 180) / Math.PI;
  const from = (towards + 180 + 360) % 360;
  return { speed, from: FROM[Math.round(from / 45) % 8] };
}

// ---------------------------------------------------------------- unsettled weather

/** One request for every listed city: the chance of rain and the weather over the next 12 hours. */
export function unsettledUrl(cities = CITIES) {
  return 'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${cities.map((c) => c.lat).join(',')}&longitude=${cities.map((c) => c.lon).join(',')}` +
    '&hourly=precipitation_probability,precipitation,weather_code&forecast_hours=12&timezone=auto' +
    // Any of the three models seeing rain is reason enough to look at the radar.
    '&models=best_match,ecmwf_ifs025,gfs_seamless';
}

const RAINY_CODE = (c) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;

/** Hours that say the weather is unsettled: some chance of rain, some rain, or showers / storms. */
export function isUnsettledHours(hours) {
  return hours.some((h) => (h.precipProb ?? 0) >= 20 || (h.precip ?? 0) >= 0.1 || RAINY_CODE(h.code ?? 0));
}

/** City id → unsettled over the next 12 hours. */
export function parseUnsettled(o, cities = CITIES) {
  const arr = Array.isArray(o) ? o : [o];
  const out = {};
  cities.forEach((c, i) => {
    const h = arr[i]?.hourly ?? {};
    // One model's names are plain («precipitation»); several models' carry its name («precipitation_gfs_seamless»).
    const suffixes = [...new Set(Object.keys(h).filter((k) => k.startsWith('precipitation')).map((k) => k.replace(/^precipitation(_probability)?/, '')))];
    out[c.id] = suffixes.some((sfx) => isUnsettledHours((h.time ?? []).map((_, k) => ({
      precipProb: h[`precipitation_probability${sfx}`]?.[k], precip: h[`precipitation${sfx}`]?.[k], code: h[`weather_code${sfx}`]?.[k],
    }))));
  });
  return out;
}

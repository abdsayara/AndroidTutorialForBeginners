// Rain "now" is what the radar sees, not what a model guesses: a place shows rain at this moment
// only when the radar has rain over it. The hours ahead stay with the forecast (and its majority).

/** Rain, drizzle, showers, snow or thunder: a code that says it is falling. */
const wetCode = (code) => code >= 51;
/** The code for rain the radar sees, by its level (1 light, 2 moderate, 3 heavy). */
const radarCode = (level) => (level >= 3 ? 65 : level === 2 ? 63 : 61);
/** Overcast: what a wet code becomes when the radar sees nothing falling. */
const DRY_CODE = 3;
/** The most an hour's rain chance shows while the radar sees no rain over the place or on its way. */
const DRY_CHANCE = 30;

/** Did the radar give a reading for this place? ("off" and errors leave the forecast as it was.) */
export const radarRead = (r) => !!r && ['now', 'soon', 'none', 'stable'].includes(r.state);

/** A city's "now" on the map, corrected by the radar. */
export function radarCorrectNow(n, r) {
  if (!n || !radarRead(r)) return n;
  if (r.state === 'now') return { ...n, code: wetCode(n.code) ? n.code : radarCode(r.level), precipProb: Math.max(n.precipProb ?? 0, 90) };
  return {
    ...n,
    code: wetCode(n.code) ? DRY_CODE : n.code,
    precipProb: r.state === 'soon' ? n.precipProb : Math.min(n.precipProb ?? 0, DRY_CHANCE),
  };
}

/**
 * A forecast with its current reading, this hour, the 15-minute steps and the rain outlook
 * corrected by the radar at the place. Returns a new object; the cached one is left alone.
 */
export function radarCorrect(fc, r) {
  if (!fc || !radarRead(r)) return fc;
  const out = structuredClone(fc);
  const now = String(out.current?.time ?? '');
  const hourKey = now.slice(0, 13);
  const raining = r.state === 'now';
  const h = out.hours?.find((x) => x.time.slice(0, 13) === hourKey);
  if (raining) {
    if (!wetCode(out.current.code)) out.current.code = radarCode(r.level);
    if (h) {
      if (!wetCode(h.code)) h.code = radarCode(r.level);
      h.precipProb = Math.max(h.precipProb ?? 0, 90);
      h.precip = Math.max(h.precip ?? 0, 0.2);
    }
    return out;
  }
  if (wetCode(out.current.code)) out.current.code = DRY_CODE;
  if (h) {
    if (wetCode(h.code)) h.code = DRY_CODE;
    h.precip = 0;
    if (r.state !== 'soon') h.precipProb = Math.min(h.precipProb ?? 0, DRY_CHANCE);
  }
  // The 15-minute steps: dry until the radar's rain arrives (all of them with none on its way).
  const nowMs = Date.parse(`${now}Z`);
  const until = r.state === 'soon' ? nowMs + (r.minutes ?? 0) * 60e3 : Infinity;
  for (const m of out.minutely ?? []) if (Date.parse(`${m.time}Z`) < until) m.precip = 0;
  // The rain outlook no longer starts with this hour.
  const ol = out.rainOutlook;
  if (ol?.from && ol.from.slice(0, 13) <= hourKey) {
    const hours = ol.hours.filter((x) => x.time.slice(0, 13) > hourKey);
    if (!hours.length) {
      out.rainOutlook = { total: ol.total, hours: [] };
    } else {
      const peak = hours.reduce((a, b) => (b.precip > a.precip ? b : a));
      out.rainOutlook = {
        ...ol, hours, from: hours[0].time, peak: peak.time,
        amount: Math.round(hours.reduce((a, x) => a + x.precip, 0) * 10) / 10,
      };
    }
  }
  return out;
}

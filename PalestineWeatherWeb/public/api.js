// API client and per-browser settings.

/**
 * Where the API lives. On the website, the same server (a relative path). Inside the iPhone
 * app the pages are shipped with the app, so the API is the website's, over the internet.
 */
const native = typeof window !== 'undefined' && (window.Capacitor?.isNativePlatform?.() || location.protocol === 'capacitor:');
export const API_ORIGIN = native ? 'https://palestine-weather.vercel.app' : '';
/** A path on our API (e.g. «/api/now») as the address to fetch from here. */
export const apiUrl = (path) => (String(path).startsWith('/api') ? API_ORIGIN + path : path);

/** How long to wait for an answer: a weak connection gets an error to show, not an empty page. */
const WAIT_MS = 20000;

export async function api(path) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  let res;
  try {
    res = await fetch(apiUrl(path), { headers: { Accept: 'application/json' }, signal: stop.signal });
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body; // { data, fetchedAt, stale }
}

const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(`pw.${key}`);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try { localStorage.setItem(`pw.${key}`, JSON.stringify(value)); } catch { /* private mode */ }
};

export const settings = {
  get cityId() { return read('city', 'jerusalem'); },
  set cityId(v) { write('city', v); },
  /** A chosen village or GPS point ({id, name, lat, lon, area, kind}); null when a listed city is chosen. */
  get place() { return read('place', null); },
  set place(v) { write('place', v); },
  /**
   * Places people corrected after a location: [{lat, lon, name, area, plat, plon}], where lat/lon is
   * where the device said they were, and the rest the place they chose instead (newest first).
   */
  get placeFixes() { return read('placeFixes', []); },
  set placeFixes(v) { write('placeFixes', v.slice(0, 20)); },
  get favorites() { return read('favorites', ['jerusalem', 'gaza']); },
  set favorites(v) { write('favorites', v); },
  alertOn(type) { return read(`alert.${type}`, type !== 'heat'); },
  setAlertOn(type, on) { write(`alert.${type}`, on); },
  get notify() { return read('notify', false); },
  set notify(v) { write('notify', v); },
  /** Home sections in the order the person chose, and the ones they hid. */
  get homeOrder() { return read('homeOrder', null); },
  set homeOrder(v) { write('homeOrder', v); },
  get homeHidden() { return read('homeHidden', []); },
  set homeHidden(v) { write('homeHidden', v); },
  /** The light mode: 'light' when the visitor switched it on; otherwise the usual look over the living sky. */
  get theme() { return read('theme', null); },
  set theme(v) { write('theme', v); },
  /** When the alerts page was last opened: newer alerts light the bell's dot. */
  get alertsSeenAt() { return read('alertsSeenAt', 0); },
  set alertsSeenAt(v) { write('alertsSeenAt', v); },
  /** The sky of the chosen place, last seen on the home page; it colours every page. */
  get sky() { return read('sky', 'day'); },
  set sky(v) { write('sky', v); },
  /** The coming days as columns with a curve (true) or as a list. */
  /** «أنشطتي»: the activity last chosen on the home page. */
  get activity() { return read('activity', 'car'); },
  set activity(v) { write('activity', v); },
  /** «صحتي»: the health index last chosen, and which of the two tabs is open. */
  get healthKind() { return read('healthKind', 'asthma'); },
  set healthKind(v) { write('healthKind', v); },
  get lifeTab() { return read('lifeTab', 'act'); },
  set lifeTab(v) { write('lifeTab', v); },
  get weekColumns() { return read('weekColumns2', true); },
  set weekColumns(v) { write('weekColumns2', v); },
  /** «مزرعتي»: {name, lat, lon, topo, crops: [{crop, system}]}, kept on this browser only; null until set up. */
  get farm() { return read('farm', null); },
  set farm(v) { write('farm', v); },
  /** «الطاقة الشمسية»: {kw, facing, tilt, battery, price, place}, kept on this browser only; null until set up. */
  get solar() { return read('solar', null); },
  set solar(v) { write('solar', v); },
  /** «بئري»: {area, cap, level, setAt, people, use, roof, place}, on this browser only; null until set up. */
  get well() { return read('well', null); },
  set well(v) { write('well', v); },
  /** «البحر»: the beach last chosen (null: the one nearest the chosen place). */
  get seaSpot() { return read('seaSpot', null); },
  set seaSpot(v) { write('seaSpot', v); },
  /** As in the app: the 7:00 summary and «المطر قادم» on by default; prayer and currency off until chosen. */
  get morning() { return read('morning', true); },
  set morning(v) { write('morning', v); },
  get rainSoon() { return read('rainSoon', true); },
  set rainSoon(v) { write('rainSoon', v); },
  get prayer() { return read('prayer', false); },
  set prayer(v) { write('prayer', v); },
  get prayerChosen() { return read('prayerChosen', ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء']); },
  set prayerChosen(v) { write('prayerChosen', v); },
  get currency() { return read('currency', false); },
  set currency(v) { write('currency', v); },
  /** When each daily notification was last shown: one a day (or one a prayer, one a shower). */
  get sent() { return read('sent', {}); },
  set sent(v) { write('sent', v); },
  get seenAlerts() { return read('seenAlerts', []); },
  set seenAlerts(v) { write('seenAlerts', v.slice(0, 300)); },
};

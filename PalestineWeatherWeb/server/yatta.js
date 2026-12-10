// Road states for Hebron and Bethlehem from «نحن يطا» (yattacity.com): each entrance with its
// state and the time it was last updated. Merged with the other road sources: for a checkpoint
// both know, the newer report wins.

import { classify, normalize } from './roads.js';
import { worst } from './palhub.js';

export const YATTA_URL = 'https://yattacity.com/';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#039': "'" };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m);
const text = (s) => decode(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** One state's words → 'open' | 'busy' | 'closed' | null. A checkpoint manned or a warning sign is busy. */
function stateOf(s) {
  const c = classify(s);
  if (c === 'closed' || c === 'busy') return c;
  if (/حاجز|🚧/u.test(s)) return 'busy';
  if (c === 'open') return /⚠️|⚠|بحذر|حذر/u.test(s) ? 'busy' : 'open';
  return /⚠️|⚠/u.test(s) ? 'busy' : null;
}

/**
 * The two directions: "🚧 حاجز للخارج، كثافة مروريّة، ✅ سالك للداخل." → out busy, in open. A piece
 * without a direction belongs to the direction before it; with none at all, to both.
 */
export function directions(s) {
  const pieces = String(s).split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  if (!/للخارج|للداخل|خارج|داخل/.test(s)) {
    // The worst of its pieces, leaving out what is said of people on foot ("مغلق، سالك للمشاة").
    const st = pieces.filter((p) => !/مشاه|مشاة/.test(p)).map(stateOf).filter(Boolean).reduce((a, b) => (a ? worst(a, b) : b), null) ?? stateOf(s);
    return { into: st, out: st };
  }
  let dir = null;
  const got = { into: null, out: null };
  for (const p of pieces) {
    if (/خارج/.test(p)) dir = 'out'; else if (/داخل/.test(p)) dir = 'into';
    const st = stateOf(p);
    if (!st) continue;
    for (const d of dir ? [dir] : ['into', 'out']) got[d] = got[d] ? worst(got[d], st) : st;
  }
  return got;
}

/** The page → [{id, name, city, area, into, out, status, note, at}]. */
export function parseYatta(html) {
  const out = [];
  const s = String(html);
  const sections = s.split(/<section class="ypb-entrance\b/).slice(1);
  for (const sec of sections) {
    const area = decode(sec.match(/data-name="([^"]*)"/)?.[1] ?? '').trim();
    const city = /بيت لحم/.test(area) ? 'بيت لحم' : /الخليل|يطا/.test(area) ? 'الخليل' : null;
    for (const card of sec.split(/<article class="ypb-road-card"/).slice(1)) {
      const body = card.slice(0, card.indexOf('</article>') >>> 0);
      const name = decode(body.match(/data-name="([^"]*)"/)?.[1] ?? '').trim();
      const road = body.match(/data-road="(\d+)"/)?.[1];
      const at = body.match(/<time[^>]*datetime="([^"]+)"/)?.[1];
      const status = body.match(/<div class="ypb-card-status"[^>]*>([\s\S]*?)<\/div>/)?.[1];
      if (!name || !road || !at || !status) continue;
      const note = text(status);
      const d = directions(note);
      if (!d.into && !d.out) continue;
      const into = d.into ?? d.out, outward = d.out ?? d.into;
      out.push({ id: `yt-${road}`, name: name.replace(/[.،,\s]+$/, ''), city, area, into, out: outward, status: worst(into, outward), note: note.replace(/^[^\p{L}]+/u, ''), at: new Date(at).toISOString() });
    }
  }
  // The same road can sit in two sections; keep its newest report.
  const best = new Map();
  for (const r of out) if (!best.has(r.id) || best.get(r.id).at < r.at) best.set(r.id, r);
  return [...best.values()];
}

// ---------------------------------------------------------------- matching names

const FILLER = new Set(['حاجز', 'بوابه', 'مدخل', 'منطقه']);
/** Words of a name, spelled one way: no "ال", no marks, a final ى/ي/ا alike. */
export function nameKey(name) {
  const words = normalize(String(name)).replace(/[ـّ]/g, '').replace(/[()\[\]،,.\-–—/]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => w.replace(/^(?:وال|بال|لل|ال)(?=..)/, '').replace(/[يا]$/, 'ا'))
    .filter((w) => !FILLER.has(w));
  return [...new Set(words)].sort().join(' ');
}

/** Names the two sources write differently (ours ← theirs). */
const ALIASES = {
  'قصر نصار': 'نصار', 'دوار تقوع': 'تقوع', 'النبي يونس': 'النبي يونس – حلحول', 'الظاهرية، أبو العسجا': 'ابو العسجا',
  'العروب، فوق جسر بيت أمر': 'العروب – الجسر', 'عبدة الرئيسية': 'عبدة', 'سعير، واد الشرق': 'سعير',
};

/**
 * The road list with «نحن يطا»'s reports folded in: a checkpoint both know takes the newer
 * report; one only «نحن يطا» knows is added while its report is under `maxAgeH` hours old.
 */
export function mergeYatta(checkpoints, yatta, { now = Date.now(), maxAgeH = 72 } = {}) {
  const list = checkpoints.map((c) => ({ ...c }));
  const byKey = new Map();
  for (const c of list) if (!byKey.has(nameKey(c.name))) byKey.set(nameKey(c.name), c);
  for (const y of yatta) {
    const c = byKey.get(nameKey(ALIASES[y.name] ?? y.name)) ?? byKey.get(nameKey(y.name));
    if (c) {
      if (!c.at || y.at > c.at) Object.assign(c, { into: y.into, out: y.out, status: y.status, at: y.at, note: y.note, src: 'yatta' });
    } else if (now - Date.parse(y.at) <= maxAgeH * 3600e3) {
      list.push({ id: y.id, name: y.name, city: y.city, lat: null, lon: null, into: y.into, out: y.out, status: y.status, waitInto: null, waitOut: null, at: y.at, note: y.note, src: 'yatta' });
    }
  }
  return list;
}

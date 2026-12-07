// «أنشطتي»: how suited each part of a day is to everyday outdoor activities, from the place's
// forecast hours (Open-Meteo, corrected by the models' majority and by the radar) and the IMS
// models' 6-hour rain windows. The rules are our own, after the usual criteria for these indices:
// a car wash wants no rain for the next two days, washing dries in dry warm air with a breeze and
// daylight, and sport, outings and sitting outside want mild air, a light wind and no rain.
// The app (ui/home/Activities.kt) applies the same rules.

export const PERIODS = [
  ['morning', 'صباحاً', 6, 11],
  ['noon', 'ظهراً', 11, 14],
  ['afternoon', 'عصراً', 14, 17],
  ['evening', 'مساءً', 17, 20],
  ['night', 'ليلاً', 20, 24],
];

/** 3 excellent, 2 good, 1 so-so, 0 not suitable. */
export const LEVELS = ['غير مناسب', 'مقبول', 'جيد', 'ممتاز'];

const hourOf = (t) => Number(t.slice(11, 13));
const max = (xs) => (xs.length ? Math.max(...xs) : null);
const min = (xs) => (xs.length ? Math.min(...xs) : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nums = (xs) => xs.filter((x) => typeof x === 'number' && Number.isFinite(x));

/** IMS windows that overlap [from, to) (local "YYYY-MM-DDTHH:00" strings). */
const imsIn = (windows, from, to) => (windows ?? []).filter((w) => w.start < to && w.end > from);
const imsWet = (ws) => ws.some((w) => w.wet * 2 > w.of);
const imsMaybe = (ws) => ws.some((w) => w.wet > 0);

/** The weather over a stretch of hours, in the terms the rules need. */
export function stretch(hours, windows, from, to) {
  const hs = hours.filter((h) => h.time >= from && h.time < to);
  if (!hs.length) return null;
  const ws = imsIn(windows, from, to);
  const prob = max(hs.map((h) => h.precipProb ?? 0));
  const rain = hs.reduce((a, h) => a + (h.precip ?? 0), 0);
  return {
    temp: mean(nums(hs.map((h) => h.temp))),
    tMax: max(nums(hs.map((h) => h.temp))),
    tMin: min(nums(hs.map((h) => h.temp))),
    wind: max(nums(hs.map((h) => h.wind))) ?? 0,
    humidity: mean(nums(hs.map((h) => h.humidity))),
    day: hs.some((h) => h.isDay),
    storm: hs.some((h) => h.code >= 95),
    wet: prob >= 50 || rain >= 0.3 || hs.some((h) => h.code >= 51 && (h.precipProb ?? 0) >= 40) || imsWet(ws),
    maybe: prob >= 30 || imsMaybe(ws),
  };
}

const pad = (n) => String(n).padStart(2, '0');
const at = (date, hour) => (hour >= 24 ? `${nextDate(date)}T00:00` : `${date}T${pad(hour)}:00`);
function nextDate(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const plusHours = (date, hour, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCHours(hour + n);
  return d.toISOString().slice(0, 13) + ':00';
};

// Each rule: (the period's weather, the coming two days' weather from the period on) → [level, why].
const RULES = {
  car(p, ahead) {
    if (p.wet || p.storm) return [0, 'أمطار في هذا الوقت'];
    if (ahead?.wet) return [0, 'أمطار متوقعة خلال يومين، ستتّسخ السيارة'];
    if (p.tMin != null && p.tMin < 4) return [1, 'برد شديد'];
    if (!p.day) return [1, 'الإضاءة ضعيفة ليلاً'];
    if (ahead?.maybe) return [2, 'احتمال أمطار خلال يومين'];
    if (p.tMax != null && p.tMax >= 33) return [2, 'الحر يجفّف الصابون بسرعة'];
    return [3, 'لا أمطار خلال يومين'];
  },
  laundry(p) {
    if (p.wet || p.storm) return [0, 'أمطار'];
    if (p.wind >= 45) return [1, 'رياح قوية'];
    if (!p.day) return [1, 'يجفّ ببطء ليلاً'];
    if (p.maybe) return [1, 'احتمال أمطار'];
    const h = p.humidity ?? 70, t = p.temp ?? 15;
    if (h < 60 && (t >= 18 || p.wind >= 10)) return [3, 'هواء جاف ونسيم'];
    if (h < 75 && t >= 10) return [2, 'يجفّ في وقت معتدل'];
    return [1, 'رطوبة عالية، يجفّ ببطء'];
  },
  sport(p) {
    if (p.storm) return [0, 'عواصف رعدية'];
    if (p.wet) return [0, 'أمطار'];
    if (p.tMax >= 35) return [0, 'حر شديد'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    if (p.tMax >= 30) return [1, 'حار، اشرب الماء وتجنّب الشمس'];
    if (p.tMin < 3) return [1, 'برد شديد'];
    if (p.wind >= 25) return [1, 'رياح نشطة'];
    if (p.maybe) return [2, 'احتمال زخات'];
    if (p.temp >= 10 && p.temp <= 26 && p.wind < 20) return [3, 'جو معتدل'];
    return [2, 'مناسب'];
  },
  sitting(p) {
    if (p.wet || p.storm) return [0, 'أمطار'];
    if (p.wind >= 35) return [0, 'رياح قوية'];
    if (p.temp < 10) return [0, 'بارد'];
    if (p.temp < 15) return [1, 'بارد قليلاً، خذ معطفاً'];
    if (p.tMax > 34) return [1, 'حار'];
    if (p.maybe) return [1, 'احتمال أمطار'];
    if (p.temp >= 18 && p.temp <= 30 && p.wind < 20) return [3, 'جو لطيف'];
    return [2, 'مناسب'];
  },
  cycling(p) {
    if (p.wet || p.storm) return [0, 'أمطار'];
    if (p.wind >= 35) return [0, 'رياح قوية'];
    if (p.wind >= 22) return [1, 'رياح نشطة'];
    if (p.tMin < 5 || p.tMax > 34) return [1, p.tMax > 34 ? 'حر شديد' : 'برد شديد'];
    if (!p.day) return [1, 'الإضاءة ضعيفة ليلاً'];
    if (p.maybe) return [2, 'احتمال زخات'];
    if (p.temp >= 12 && p.temp <= 28 && p.wind < 15) return [3, 'جو معتدل ورياح خفيفة'];
    return [2, 'مناسب'];
  },
  outing(p) {
    if (p.storm) return [0, 'عواصف رعدية'];
    if (p.wet) return [0, 'أمطار وخطر السيول في الأودية'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    if (p.tMax > 35) return [0, 'حر شديد'];
    if (!p.day) return [1, 'الإضاءة ضعيفة ليلاً'];
    if (p.maybe) return [1, 'احتمال أمطار'];
    if (p.temp >= 14 && p.temp <= 28 && p.wind < 25) return [3, 'جو مناسب للتنزه'];
    return [2, 'مناسب'];
  },
  swim(p) {
    if (p.wet || p.storm) return [0, 'أمطار'];
    if ((p.tMax ?? 0) < 24) return [0, 'الجو بارد للسباحة'];
    if (p.wind >= 30) return [0, 'رياح وأمواج'];
    if (!p.day) return [1, 'ليلاً'];
    if (p.tMax >= 28 && p.wind < 20) return [3, 'جو حار ورياح خفيفة'];
    return [2, 'مناسب'];
  },
  field(p) {
    if (p.wet || p.storm) return [0, 'أمطار'];
    if (p.tMax >= 36) return [0, 'حر شديد'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    if (!p.day) return [1, 'ليلاً'];
    if (p.maybe) return [2, 'احتمال أمطار'];
    if (p.tMax >= 12 && p.tMax <= 32 && p.wind < 25) return [3, 'جو مناسب'];
    return [2, 'مناسب'];
  },
};

export const ACTIVITIES = [
  ['car', 'غسيل السيارة'],
  ['laundry', 'نشر الغسيل'],
  ['sport', 'الرياضة الخارجية'],
  ['sitting', 'الجلسات الخارجية'],
  ['outing', 'الرحلات والتنزه'],
  ['cycling', 'ركوب الدراجات'],
  ['field', 'العمل في الأرض'],
  ['swim', 'السباحة والبحر'],
];

/**
 * A day's periods for an activity: each with its level and the reason, or null when the
 * forecast has no hours for it. Periods already over (on today) are marked past.
 * @param {{hours: object[], imsWindows?: object[]}} fc
 * @param {string} date "YYYY-MM-DD"
 * @param {string} nowIso the place's local time now ("YYYY-MM-DDTHH:MM")
 */
export function activityDay(fc, kind, date, nowIso) {
  const rule = RULES[kind];
  return PERIODS.map(([id, label, a, b]) => {
    const from = at(date, a), to = at(date, b);
    const past = nowIso != null && to <= nowIso;
    const p = stretch(fc.hours ?? [], fc.imsWindows, from, to);
    if (!p) return { id, label, past, level: null, why: '' };
    const ahead = kind === 'car' ? stretch(fc.hours ?? [], fc.imsWindows, from, plusHours(date, a, 48)) : null;
    const [level, why] = rule(p, ahead);
    return { id, label, past, level, why };
  });
}

/** One line for the day: its best time, or why it does not suit. */
export function activityLine(periods) {
  const open = periods.filter((p) => !p.past && p.level != null);
  if (!open.length) return '';
  const best = Math.max(...open.map((p) => p.level));
  if (best === 0) return `لا يُنصح: ${open.find((p) => p.level === 0).why}`;
  const top = open.filter((p) => p.level === best);
  return `${best >= 2 ? 'أنسب وقت' : 'أفضل المتاح'}: ${top.map((p) => p.label).join('، ')} — ${top[0].why}`;
}

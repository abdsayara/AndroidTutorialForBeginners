// «أنشطتي» and «صحتي»: each part of a day rated for everyday outdoor activities, and for the
// weather's usual effects on health, from the place's forecast hours (Open-Meteo, corrected by the
// models' majority and by the radar), the IMS models' 6-hour rain windows, and the dust forecast.
// Everything that matters is weighed: rain and thunder, the temperature as it feels, wind, humidity,
// fog (visibility), dust and PM10, the sun's UV, daylight and the change in pressure.
// The rules are our own, after the usual criteria for such indices (a car wash wants two dry,
// dust-free days; washing dries in dry warm air with a breeze; the WHO's UV bands; heat stress by
// the felt temperature). The app (ui/screens/ActivitiesCard.kt) applies the same rules.

export const PERIODS = [
  ['morning', 'صباحاً', 6, 11],
  ['noon', 'ظهراً', 11, 14],
  ['afternoon', 'عصراً', 14, 17],
  ['evening', 'مساءً', 17, 20],
  ['night', 'ليلاً', 20, 24],
];

/** Activities: 3 excellent, 2 good, 1 so-so, 0 not suitable. */
export const LEVELS = ['غير مناسب', 'مقبول', 'جيد', 'ممتاز'];
/** Health: 0 low risk … 3 very high. */
export const RISKS = ['منخفض', 'متوسط', 'مرتفع', 'مرتفع جداً'];

const max = (xs) => (xs.length ? Math.max(...xs) : null);
const min = (xs) => (xs.length ? Math.min(...xs) : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nums = (xs) => xs.filter((x) => typeof x === 'number' && Number.isFinite(x));

/** IMS windows that overlap [from, to) (local "YYYY-MM-DDTHH:00" strings). */
const imsIn = (windows, from, to) => (windows ?? []).filter((w) => w.start < to && w.end > from);

const pad = (n) => String(n).padStart(2, '0');
const shift = (iso, hours) => {
  const d = new Date(`${iso.slice(0, 13)}:00:00Z`);
  d.setUTCHours(d.getUTCHours() + hours);
  return d.toISOString().slice(0, 13) + ':00';
};
const at = (date, hour) => shift(`${date}T00:00`, hour);

/** The weather over a stretch of hours, in the terms the rules need. */
export function stretch(src, from, to) {
  const hours = src.hours ?? [];
  const hs = hours.filter((h) => h.time >= from && h.time < to);
  if (!hs.length) return null;
  const ws = imsIn(src.imsWindows, from, to);
  const air = (src.air ?? []).filter((a) => a.time >= from && a.time < to);
  const prob = max(hs.map((h) => h.precipProb ?? 0));
  const rain = hs.reduce((a, h) => a + (h.precip ?? 0), 0);
  const temps = nums(hs.map((h) => h.temp));
  const feels = nums(hs.map((h) => h.feels ?? h.temp));
  // The pressure now against a day before, for the joints.
  const pNow = hs.at(-1).pressure;
  const pBefore = hours.find((h) => h.time === shift(hs.at(-1).time, -24))?.pressure;
  // The whole day's swing between night and afternoon, for colds.
  const dayTemps = nums(hours.filter((h) => h.time.slice(0, 10) === from.slice(0, 10)).map((h) => h.temp));
  return {
    temp: mean(temps),
    tMax: max(temps),
    tMin: min(temps),
    feelsMax: max(feels),
    feelsMin: min(feels),
    wind: max(nums(hs.map((h) => h.wind))) ?? 0,
    humidity: mean(nums(hs.map((h) => h.humidity))),
    humidityMin: min(nums(hs.map((h) => h.humidity))),
    uv: max(nums(hs.map((h) => h.uv))) ?? 0,
    visibility: min(nums(hs.map((h) => h.visibility))),
    fog: hs.some((h) => h.code === 45 || h.code === 48 || (h.visibility != null && h.visibility < 1000)),
    dust: max(nums(air.map((a) => a.dust))) ?? 0,
    pm10: max(nums(air.map((a) => a.pm10))) ?? 0,
    pressureDrop: pNow != null && pBefore != null ? pBefore - pNow : 0,
    swing: dayTemps.length ? max(dayTemps) - min(dayTemps) : 0,
    day: hs.some((h) => h.isDay),
    storm: hs.some((h) => h.code >= 95),
    wet: prob >= 50 || rain >= 0.3 || hs.some((h) => h.code >= 51 && (h.precipProb ?? 0) >= 40) || ws.some((w) => w.wet * 2 > w.of),
    maybe: prob >= 30 || ws.some((w) => w.wet > 0),
  };
}

// ---------------------------------------------------------------- activities

// What stops or limits any time outside, before each activity's own needs: [level, why] or null.
function common(p, { exertion = false, light = false, long = false } = {}) {
  if (p.storm) return [0, 'عواصف رعدية'];
  if (p.dust >= 300) return [0, 'غبار كثيف'];
  if (p.feelsMax >= 40) return [0, 'حر شديد'];
  if (light && p.visibility != null && p.visibility < 200) return [0, 'ضباب كثيف وانعدام الرؤية'];
  return null;
}
// Things that lower an otherwise good time; the lowest wins.
function caps(p, { exertion = false, light = false, long = false, sun = true } = {}) {
  const out = [];
  if (p.dust >= 100) out.push([1, 'غبار في الأجواء']);
  if (exertion && p.feelsMax >= 34) out.push([1, 'حار، اشرب الماء وتجنّب المجهود']);
  if (light && p.fog) out.push([1, 'ضباب وضعف الرؤية']);
  if (sun && long && p.day && p.uv >= 8) out.push([2, 'أشعة شمس قوية، احمِ نفسك']);
  if (exertion && p.dust >= 50 && p.dust < 100) out.push([2, 'غبار خفيف']);
  return out;
}
const lowest = (base, cs) => cs.reduce((a, c) => (c[0] < a[0] ? c : a), base);

const ACTIVITY_RULES = {
  car(p, ahead) {
    const stop = common(p);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار في هذا الوقت'];
    if (ahead?.wet) return [0, 'أمطار متوقعة خلال يومين، ستتّسخ السيارة'];
    if (p.dust >= 100 || ahead?.dust >= 100) return [0, 'غبار سيُعيد اتّساخ السيارة'];
    let r = [3, 'لا أمطار ولا غبار خلال يومين'];
    if (ahead?.maybe) r = [2, 'احتمال أمطار خلال يومين'];
    if (p.feelsMax >= 33) r = lowest(r, [[2, 'الحر يجفّف الصابون بسرعة ويترك بقعاً']]);
    if (p.tMin < 4) r = lowest(r, [[1, 'برد شديد']]);
    if (!p.day) r = lowest(r, [[1, 'الإضاءة ضعيفة ليلاً']]);
    return lowest(r, caps(p, { sun: false }));
  },
  laundry(p) {
    const stop = common(p);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار'];
    if (p.dust >= 100) return [0, 'الغبار يتّسخ الغسيل'];
    if (p.wind >= 45) return [1, 'رياح قوية'];
    if (p.fog) return [1, 'ضباب ورطوبة، لا يجفّ'];
    if (!p.day) return [1, 'يجفّ ببطء ليلاً'];
    if (p.maybe) return [1, 'احتمال أمطار'];
    const h = p.humidity ?? 70, t = p.temp ?? 15;
    if (h < 60 && (t >= 18 || p.wind >= 10)) return lowest([3, 'هواء جاف ونسيم'], p.dust >= 50 ? [[2, 'غبار خفيف']] : []);
    if (h < 75 && t >= 10) return [2, 'يجفّ في وقت معتدل'];
    return [1, 'رطوبة عالية، يجفّ ببطء'];
  },
  sport(p) {
    const o = { exertion: true, long: true };
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    let r;
    if (p.feelsMin < 3) r = [1, 'برد شديد'];
    else if (p.wind >= 25) r = [1, 'رياح نشطة'];
    else if (p.maybe) r = [2, 'احتمال زخات'];
    else if (p.feelsMax <= 26 && p.feelsMin >= 8 && p.wind < 20) r = [3, 'جو معتدل'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
  },
  sitting(p) {
    const o = {};
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار'];
    if (p.wind >= 35) return [0, 'رياح قوية'];
    if (p.feelsMin < 8) return [0, 'بارد'];
    let r;
    if (p.feelsMin < 14) r = [1, 'بارد قليلاً، خذ معطفاً'];
    else if (p.feelsMax > 34) r = [1, 'حار'];
    else if (p.maybe) r = [1, 'احتمال أمطار'];
    else if (p.feelsMax <= 30 && p.wind < 20 && (p.humidity ?? 50) < 85) r = [3, 'جو لطيف'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
  },
  cycling(p) {
    const o = { exertion: true, light: true, long: true };
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار والطرق زلقة'];
    if (p.wind >= 35) return [0, 'رياح قوية'];
    let r;
    if (p.wind >= 22) r = [1, 'رياح نشطة'];
    else if (p.feelsMin < 5) r = [1, 'برد شديد'];
    else if (!p.day) r = [1, 'الإضاءة ضعيفة ليلاً'];
    else if (p.maybe) r = [2, 'احتمال زخات'];
    else if (p.feelsMax <= 28 && p.feelsMin >= 10 && p.wind < 15) r = [3, 'جو معتدل ورياح خفيفة'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
  },
  outing(p) {
    const o = { light: true, long: true };
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار وخطر السيول في الأودية'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    let r;
    if (!p.day) r = [1, 'الإضاءة ضعيفة ليلاً'];
    else if (p.maybe) r = [1, 'احتمال أمطار'];
    else if (p.feelsMin < 8) r = [1, 'بارد'];
    else if (p.feelsMax <= 28 && p.feelsMin >= 12 && p.wind < 25) r = [3, 'جو مناسب للتنزه'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
  },
  swim(p) {
    const o = { long: true };
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار'];
    if ((p.tMax ?? 0) < 24) return [0, 'الجو بارد للسباحة'];
    if (p.wind >= 30) return [0, 'رياح وأمواج'];
    let r;
    if (!p.day) r = [1, 'ليلاً'];
    else if (p.tMax >= 28 && p.wind < 20) r = [3, 'جو حار ورياح خفيفة'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
  },
  field(p) {
    const o = { exertion: true, long: true };
    const stop = common(p, o);
    if (stop) return stop;
    if (p.wet) return [0, 'أمطار'];
    if (p.wind >= 40) return [0, 'رياح قوية'];
    let r;
    if (!p.day) r = [1, 'ليلاً'];
    else if (p.feelsMin < 3) r = [1, 'برد شديد'];
    else if (p.maybe) r = [2, 'احتمال أمطار'];
    else if (p.feelsMax <= 30 && p.wind < 25) r = [3, 'جو مناسب'];
    else r = [2, 'مناسب'];
    return lowest(r, caps(p, o));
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

// ---------------------------------------------------------------- health

// Each: (the period's weather) → [risk 0–3, why]. The highest reason wins.
const top = (...xs) => xs.filter(Boolean).reduce((a, x) => (x[0] > a[0] ? x : a), [0, 'لا تأثير يُذكر']);
const HEALTH_RULES = {
  asthma: (p) => top(
    (p.dust >= 300 || p.pm10 >= 300) && [3, 'غبار كثيف، ابقَ في الداخل'],
    (p.dust >= 100 || p.pm10 >= 150) && [2, 'غبار في الأجواء، تجنّب المجهود في الخارج'],
    (p.dust >= 50 || p.pm10 >= 75) && [1, 'غبار خفيف'],
    p.feelsMin < 5 && [1, 'هواء بارد قد يهيّج الصدر'],
    p.fog && [1, 'ضباب ورطوبة عالية'],
    p.storm && [2, 'عواصف رعدية قد تهيّج الربو'],
  ),
  cold: (p) => top(
    p.feelsMin <= -2 && [3, 'برد قارس'],
    p.feelsMin <= 4 && [2, 'برد، تدفّأ جيداً'],
    p.feelsMin <= 10 && (p.humidity ?? 0) >= 85 && [2, 'برد ورطوبة'],
    p.swing >= 13 && [2, 'فرق كبير بين حرارة النهار والليل'],
    p.feelsMin <= 10 && [1, 'جو بارد'],
    p.swing >= 10 && [1, 'تقلّب في الحرارة خلال اليوم'],
  ),
  heat: (p) => top(
    p.feelsMax >= 41 && [3, 'حر شديد، خطر ضربة الشمس'],
    p.feelsMax >= 36 && [2, 'حار جداً، اشرب الماء وتجنّب الشمس'],
    p.feelsMax >= 32 && [1, 'حار'],
  ),
  sun: (p) => (!p.day ? [0, 'لا شمس'] : top(
    p.uv >= 8 && [3, `أشعة فوق بنفسجية ${p.uv >= 11 ? 'شديدة جداً' : 'عالية جداً'}`],
    p.uv >= 6 && [2, 'أشعة عالية، استعمل واقي الشمس'],
    p.uv >= 3 && [1, 'أشعة متوسطة'],
  )),
  joints: (p) => top(
    p.feelsMin <= 8 && (p.humidity ?? 0) >= 80 && [2, 'برد ورطوبة'],
    p.pressureDrop >= 6 && [2, 'انخفاض في الضغط الجوي'],
    p.feelsMin <= 6 && [1, 'برد'],
    p.pressureDrop >= 3 && [1, 'تراجع في الضغط الجوي'],
    (p.humidity ?? 0) >= 90 && [1, 'رطوبة عالية'],
  ),
  skin: (p) => top(
    p.humidityMin != null && p.humidityMin < 20 && [3, 'هواء جاف جداً'],
    p.humidityMin != null && p.humidityMin < 30 && [2, 'هواء جاف، رطّب بشرتك'],
    p.wind >= 30 && p.feelsMin < 12 && [2, 'رياح باردة'],
    p.feelsMin < 8 && [1, 'برد'],
    p.dust >= 100 && [1, 'غبار'],
  ),
};

export const HEALTH = [
  ['asthma', 'الربو والحساسية'],
  ['cold', 'نزلات البرد'],
  ['heat', 'الإجهاد الحراري'],
  ['sun', 'حروق الشمس'],
  ['joints', 'آلام المفاصل'],
  ['skin', 'جفاف البشرة'],
];

// ---------------------------------------------------------------- a day

/**
 * A day's periods for an activity or a health index: each with its level (activities) or risk
 * (health) and the reason, or null when there are no hours for it. Periods already over (on today)
 * are marked past.
 * @param {{hours: object[], imsWindows?: object[], air?: object[]}} src
 * @param {string} date "YYYY-MM-DD"
 * @param {string|null} nowIso the place's local time now ("YYYY-MM-DDTHH:MM")
 */
export function ratingDay(src, kind, date, nowIso) {
  const health = HEALTH_RULES[kind];
  const rule = health ?? ACTIVITY_RULES[kind];
  return PERIODS.map(([id, label, a, b]) => {
    const from = at(date, a), to = at(date, b);
    const past = nowIso != null && to <= nowIso;
    const p = stretch(src, from, to);
    if (!p) return { id, label, past, level: null, why: '' };
    const ahead = kind === 'car' ? stretch(src, from, shift(from, 48)) : null;
    const [level, why] = rule(p, ahead);
    return { id, label, past, level, why };
  });
}
export const activityDay = ratingDay;
export const isHealth = (kind) => kind in HEALTH_RULES;

/** One line for the day: its best time (activities), its riskiest (health), or why it does not suit. */
export function ratingLine(periods, health = false) {
  const open = periods.filter((p) => !p.past && p.level != null);
  if (!open.length) return '';
  if (health) {
    const worst = Math.max(...open.map((p) => p.level));
    if (worst === 0) return 'لا تأثير يُذكر للطقس';
    const at = open.filter((p) => p.level === worst);
    return `${RISKS[worst]} ${at.map((p) => p.label).join('، ')} — ${at[0].why}`;
  }
  const best = Math.max(...open.map((p) => p.level));
  if (best === 0) return `لا يُنصح: ${open.find((p) => p.level === 0).why}`;
  const tops = open.filter((p) => p.level === best);
  return `${best >= 2 ? 'أنسب وقت' : 'أفضل المتاح'}: ${tops.map((p) => p.label).join('، ')} — ${tops[0].why}`;
}
export const activityLine = (periods) => ratingLine(periods, false);

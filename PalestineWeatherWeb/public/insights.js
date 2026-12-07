// Plain-language readings of a forecast: the rain nowcast, a one-line summary and the
// kind of sky (for the hero's background). Pure functions, shared by the page and tests.

import * as F from './format.js';

/** Rain this heavy in a 15-minute step counts as rain (mm). */
const WET = 0.1;

/** "ربع ساعة", "ساعة ونصف", "ساعتين" — a duration in minutes, in words. */
export function minutesText(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
  const part = m === 0 ? '' : m === 15 ? 'ربع' : m === 30 ? 'نصف' : m === 45 && !h ? '45 دقيقة' : `${m} دقيقة`;
  if (!hours) return m === 15 ? 'ربع ساعة' : m === 30 ? 'نصف ساعة' : part;
  return part ? `${hours} و${part}` : hours;
}

const intensity = (mm) => (mm >= 2 ? 'غزير' : mm >= 0.5 ? 'متوسط' : 'خفيف');

/**
 * What the rain does over the next hours, from 15-minute steps:
 * {kind: 'starts'|'raining', text, steps: [{time, precip}]} or null when it stays dry.
 */
export function rainNowcast(minutely, nowIso) {
  if (!minutely?.length) return null;
  const nowKey = String(nowIso ?? '').slice(0, 16);
  // The step that contains "now" and the ones after it.
  const first = minutely.findIndex((s, i) => (minutely[i + 1]?.time ?? '9999') > nowKey);
  if (first < 0) return null;
  const steps = minutely.slice(first, first + 8);
  const wet = steps.map((s) => s.precip >= WET);
  if (!wet.some(Boolean)) return null;
  const peak = Math.max(...steps.map((s) => s.precip));
  const kind = intensity(peak);
  const window = steps.length * 15;
  if (wet[0]) {
    const stop = wet.indexOf(false);
    const text = stop < 0
      ? `مطر ${kind} مستمر خلال ${minutesText(window)} القادمة`
      : `مطر ${kind} الآن، ويتوقف بعد ${minutesText(stop * 15)}`;
    return { kind: 'raining', text, steps };
  }
  const start = wet.indexOf(true);
  const after = wet.slice(start).indexOf(false);
  const lasts = after < 0 ? null : after * 15;
  const text = `يبدأ مطر ${kind} بعد ${minutesText(start * 15)}`
    + (lasts ? ` ويستمر ${minutesText(lasts)}` : '');
  return { kind: 'starts', text, steps };
}

// ---------------------------------------------------------------- rain on its way (the radar)

const RAIN_KIND = ['', 'خفيفة', 'متوسطة', 'غزيرة'];

/** Unsettled weather over the next 12 hours: only then is it worth asking about rain on its way. */
export function isUnsettled(fc, nowIso) {
  const key = String(nowIso ?? fc?.current?.time ?? '').slice(0, 13);
  const next = (fc?.hours ?? []).filter((h) => h.time.slice(0, 13) >= key).slice(0, 12);
  return next.some((h) => (h.precipProb ?? 0) >= 20 || (h.precip ?? 0) >= 0.1
    || (h.code >= 51 && h.code <= 67) || (h.code >= 80 && h.code <= 82) || h.code >= 95);
}

/**
 * The sentence for rain seen falling or moving in: «أمطار خفيفة تهطل الآن في منطقتك»,
 * «أمطار متوسطة تقترب من منطقتك خلال نحو 20 دقيقة». Null for anything else, or a reading
 * over half an hour old.
 */
export function rainWatchText(r, now = Date.now()) {
  if (!r || !r.at || now - Date.parse(r.at) > 30 * 60_000) return null;
  const kind = RAIN_KIND[r.level] ?? RAIN_KIND[1];
  if (r.state === 'now') {
    // At a front's tail light rain comes and goes on the radar: said as such, with what follows.
    const lead = r.tail ? 'زخات خفيفة متقطعة في منطقتك الآن' : `أمطار ${kind} تهطل الآن في منطقتك`;
    if (r.next) return `${lead}، وأمطار أخرى في الطريق ${arrivalWords(r.next)}`;
    if (r.clears && !r.tail) return `${lead}، وتنحسر ${arrivalWords({ minutes: r.clears })}`;
    return lead;
  }
  // What it is like now, then what comes: never how long ago it rained.
  if (r.state === 'soon') return `${r.lull ? 'هدوء مؤقت بين الزخات في منطقتك' : 'لا مطر الآن في منطقتك'}، وأمطار ${kind} تقترب ${arrivalWords(r)}`;
  return null;
}

/** «خلال نحو 20 دقيقة», «خلال نحو ساعة و10 دقائق (نحو 7:40)»: when rain on its way arrives. */
export function arrivalWords(r) {
  if (r.minutes <= 5) return 'خلال دقائق';
  const span = r.minutes <= 10 ? `${r.minutes} دقائق` : minutesText(r.minutes).replace(/(\d+) دقيقة$/, (m, n) => (Number(n) <= 10 ? `${n} دقائق` : m));
  // Past the half hour a clock time reads better than a count of minutes.
  return `خلال نحو ${span}${r.minutes > 30 && r.eta ? ` (نحو ${localClock(r.eta)})` : ''}`;
}

/** An ISO instant as Palestine's clock time: «7:40 م». */
export function localClock(iso) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const h = Number(parts.hour);
  return `${h % 12 === 0 ? 12 : h % 12}:${parts.minute} ${h < 12 ? 'ص' : 'م'}`;
}

const DAY_PART = (h) => (h < 5 ? 'فجراً' : h < 11 ? 'صباحاً' : h < 14 ? 'ظهراً' : h < 17 ? 'بعد الظهر' : h < 20 ? 'مساءً' : 'ليلاً');

const hour12 = (iso) => {
  const h = Number(String(iso).slice(11, 13));
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'ص' : 'م'}`;
};

/** When an hour falls, said the way people say it: "الليلة", "بعد منتصف الليل", "غداً صباحاً". */
export function whenWords(iso, nowIso) {
  const date = String(iso).slice(0, 10);
  const today = String(nowIso).slice(0, 10);
  const h = Number(String(iso).slice(11, 13));
  const nowH = Number(String(nowIso).slice(11, 13));
  if (date === today) return h >= 20 ? 'الليلة' : `اليوم ${DAY_PART(h)}`;
  // Early hours after an evening: still "tonight" to whoever is about to sleep.
  if (nowH >= 15 && h < 5) return h === 0 ? 'قرابة منتصف الليل' : 'بعد منتصف الليل';
  return `غداً ${DAY_PART(h)}`;
}

/** The hour after this one, as a local time string. */
const nextHour = (iso) => new Date(Date.parse(`${String(iso).slice(0, 13)}:00Z`) + 3600e3).toISOString().slice(0, 16);

/** How likely the rain is, said plainly. */
export const CHANCE = { high: 'احتمال عالٍ', medium: 'احتمال متوسط', low: 'احتمال ضعيف' };

/**
 * The majority's rain in words, or null when no hour has most models seeing rain.
 * `title`: "أمطار متوقعة الليلة"; `detail`: when it starts, peaks and stops, and how much.
 */
export function outlookText(ol, nowIso) {
  if (!ol?.from) return null;
  const started = ol.from.slice(0, 13) <= String(nowIso).slice(0, 13);
  const sure = ol.confidence === 'high';
  const title = started
    ? (sure ? 'أمطار في هذه الساعات' : 'أمطار محتملة في هذه الساعات')
    : `${sure ? 'أمطار متوقعة' : ol.confidence === 'low' ? 'زخات خفيفة محتملة' : 'مطر محتمل'} ${whenWords(ol.from, nowIso)}`;
  const steps = [started ? 'مستمرة الآن' : `تبدأ نحو ${hour12(ol.from)}`];
  if (ol.peak && ol.peak !== ol.from && ol.peak !== ol.to) steps.push(`وتشتد نحو ${hour12(ol.peak)}`);
  if (ol.to !== ol.from || started) steps.push(`وتتوقف قرابة ${hour12(nextHour(ol.to))}`);
  return {
    title,
    detail: `${steps.join('، ')} · نحو ${F.rain(ol.amount)}`,
    confidence: ol.confidence,
    chance: CHANCE[ol.confidence],
  };
}

/** One or two short sentences a person would say about the day. */
export function summarize(fc, nowIso, watch = null) {
  const today = fc.days?.[0];
  const parts = [];
  const nowKey = String(nowIso ?? fc.current?.time ?? '').slice(0, 13);
  const next = (fc.hours ?? []).filter((h) => h.time.slice(0, 13) >= nowKey).slice(0, 24);
  const rain = next.find((h) => h.precipProb >= 50 && h.precip >= 0.2);
  // Rain seen on its way (the radar) wins over the models: it is observed, not forecast.
  if (watch) {
    parts.push(watch);
  } else if (rain) {
    parts.push(rain.time.slice(0, 13) === nowKey ? 'أمطار في هذه الساعات' : `أمطار متوقعة ${whenWords(rain.time, nowIso ?? fc.current?.time)}`);
  } else {
    parts.push('لا أمطار متوقعة في الساعات القادمة');
  }
  if (today && fc.yesterday && today.max != null && fc.yesterday.max != null) {
    const diff = Math.round(today.max - fc.yesterday.max);
    if (Math.abs(diff) >= 2) {
      const n = Math.round(Math.abs(diff) * (F.units.temp === 'f' ? 1.8 : 1));
      const deg = n === 2 ? 'درجتين' : n <= 10 ? `${n} درجات` : `${n} درجة`;
      parts.push(`${diff < 0 ? 'أبرد' : 'أدفأ'} من أمس بـ${deg}`);
    }
  }
  if (today?.max >= 35) parts.push('حرارة مرتفعة نهاراً');
  else if (today?.min != null && today.min <= 3) parts.push('برد شديد ليلاً واحتمال صقيع');
  else if (today?.windMax >= 40) parts.push(`رياح نشطة تصل إلى ${F.wind(today.windMax)}`);
  return `${parts.slice(0, 3).join('، ')}.`;
}

/**
 * The kind of sky for the hero background:
 * day | night | cloudy | rain | storm | fog | snow.
 */
export function skyKind(fc, nowIso) {
  const c = fc.current ?? {};
  const code = c.code ?? 0;
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code === 45 || code === 48) return 'fog';
  if (code === 3) return 'cloudy';
  return c.isDay === false ? 'night' : 'day';
}

// ---------------------------------------------------------------- Palestinian touches

/** "7:00 ص", "3:30 م". */
const clock12 = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};

/** Khamaseen and dust: a warning when dust (µg/m³) passes 100 in the next 24 hours. */
export function dustAlert(air) {
  const peak = air?.dustMax;
  if (peak == null || peak < 100) return null;
  const heavy = peak >= 300;
  const nowBad = (air.dust ?? 0) >= 100;
  const at = String(air.dustMaxAt ?? '');
  const tomorrow = air.time && at.slice(0, 10) > String(air.time).slice(0, 10);
  const when = nowBad ? 'الآن' : at
    ? `${tomorrow ? 'غداً ' : ''}نحو الساعة ${clock12(at.slice(11, 16))}`
    : 'خلال الساعات القادمة';
  return {
    heavy,
    title: heavy ? 'موجة غبار كثيف' : 'غبار في الأجواء',
    text: `${heavy ? 'غبار كثيف' : 'غبار متوسط'} ${when}. ${heavy
      ? 'أغلق النوافذ وقلّل الخروج، خاصة لمرضى الربو والحساسية وكبار السن.'
      : 'يُفضّل لمرضى الربو والحساسية تجنّب المجهود في الخارج.'}`,
  };
}

/** "شو نلبس؟" for a day: what to wear from its high, low, rain and wind. */
export function clothingAdvice(day) {
  if (!day || day.max == null) return null;
  const { max, min } = day;
  let text;
  if (max >= 30) text = 'ملابس صيفية خفيفة وفاتحة، وقبعة للشمس';
  else if (max >= 24) text = min != null && min < 17 ? 'ملابس خفيفة نهاراً، وطبقة رقيقة للمساء' : 'ملابس خفيفة';
  else if (max >= 17) text = 'قميص بأكمام طويلة أو كنزة خفيفة';
  else if (max >= 10) text = 'كنزة وجاكيت';
  else text = 'معطف شتوي وطبقات دافئة';
  const extra = [];
  if ((day.precipProbMax ?? 0) >= 50) extra.push('مظلة أو جاكيت للمطر');
  if ((day.windMax ?? 0) >= 35) extra.push('شيء يقي من الرياح');
  return extra.length ? `${text}، و${extra.join(' و')}` : text;
}

const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };

/**
 * The next prayer and the weather at its hour: {name, time, minutes, tomorrow, hour},
 * hour being the forecast hour (or null). After the last prayer: tomorrow's Fajr.
 */
export function prayerWeather(times, hours, nowIso) {
  const prayers = (times ?? []).filter((t) => t.name !== 'الشروق');
  if (!prayers.length) return null;
  const now = String(nowIso);
  const nowMin = hm(now.slice(11, 16));
  const today = prayers.find((t) => hm(t.time) > nowMin);
  const next = today ?? prayers[0];
  let date = now.slice(0, 10);
  if (!today) {
    const [y, m, d] = date.split('-').map(Number);
    date = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  const hourKey = `${date}T${String(Math.floor(hm(next.time) / 60)).padStart(2, '0')}`;
  return {
    name: next.name,
    time: next.time,
    minutes: hm(next.time) - nowMin + (today ? 0 : 1440),
    tomorrow: !today,
    hour: (hours ?? []).find((h) => h.time.slice(0, 13) === hourKey) ?? null,
  };
}

/** A frost warning for the cold months (December to February), or null. */
export function seasonCard(days, dateIso, dayName) {
  const [, m] = String(dateIso).slice(0, 10).split('-').map(Number);
  const week = (days ?? []).slice(0, 7);
  if (m === 12 || m === 1 || m === 2) {
    const frost = week.slice(0, 3).filter((x) => x.min != null && x.min <= 3).map((x) => dayName(x.date));
    if (!frost.length) return null;
    return { title: 'تحذير صقيع', text: `ليالٍ باردة قد يتكوّن فيها الصقيع: ${frost.join('، ')}. غطِّ المزروعات الحساسة ليلاً.` };
  }
  return null;
}

// ---------------------------------------------------------------- sun and moon

const minutesOf = (iso) => { const t = String(iso).slice(11, 16); return hm(t); };

/**
 * The sun's day: {length: "10 س 52 د", progress: 0..1 between sunrise and sunset, up}.
 * progress < 0 before sunrise, > 1 after sunset.
 */
export function sunDay(sunrise, sunset, nowIso) {
  if (!sunrise || !sunset) return null;
  const rise = minutesOf(sunrise);
  const set = minutesOf(sunset);
  const now = minutesOf(nowIso);
  const len = set - rise;
  return {
    length: `${Math.floor(len / 60)} س ${len % 60} د`,
    progress: (now - rise) / len,
    up: now >= rise && now <= set,
  };
}

/** Days since a known new moon (6 Jan 2000, 18:14 UTC), over the synodic month. */
const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const PHASES = [
  [0.0339, 'محاق'], [0.2161, 'هلال متزايد'], [0.2839, 'تربيع أول'], [0.4661, 'أحدب متزايد'],
  [0.5339, 'بدر'], [0.7161, 'أحدب متناقص'], [0.7839, 'تربيع أخير'], [0.9661, 'هلال متناقص'], [1, 'محاق'],
];

/** The moon tonight: {name, age (days), fraction 0..1 of the cycle, lit 0..1}. */
export function moonPhase(when = new Date()) {
  const days = (when.getTime() - NEW_MOON) / 86400000;
  const fraction = (((days / SYNODIC) % 1) + 1) % 1;
  return {
    name: PHASES.find(([f]) => fraction < f)[1],
    age: Math.round(fraction * SYNODIC),
    fraction,
    lit: (1 - Math.cos(2 * Math.PI * fraction)) / 2,
  };
}

// ---------------------------------------------------------------- what to wear: the avatar

/** The avatar's outfit for a day: cold / cool / mild / warm, and whether it carries an umbrella. */
export function wearKind(day, night = false) {
  if (!day) return { kind: 'mild', rain: false };
  // By day the high decides; at night the low.
  const t = (night ? day.min : day.max) ?? 20;
  const kind = t < 12 ? 'cold' : t < 18 ? 'cool' : t < 26 ? 'mild' : 'warm';
  return { kind, rain: (day.precipProbMax ?? 0) >= 50 };
}

/** What the figure wears, as a short list for the card (same as the app). */
export function wearItems({ kind, rain }) {
  const items = {
    cold: ['معطف', 'وشاح', 'طاقية صوف', 'بنطال', 'حذاء مغلق'],
    cool: ['جاكيت', 'بنطال', 'حذاء'],
    mild: ['كنزة خفيفة', 'بنطال', 'حذاء'],
    warm: ['تيشيرت', 'بنطال خفيف', 'قبعة', 'نظارة شمسية'],
  }[kind] ?? [];
  return rain ? [...items, 'مظلة'] : items;
}

// ---------------------------------------------------------------- the IMS models' rain, four days

/** Names of the 6-hour windows by the Palestine hour they start at. */
const SLOT_PART = (h) => (h < 5 ? 'بعد منتصف الليل' : h < 11 ? 'صباحاً' : h < 17 ? 'بعد الظهر' : 'مساءً');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

/**
 * The rain of the IMS models' 6-hour maps (ICON, COSMO and ECMWF) for today and the next three
 * days: per day its four windows (how many models see rain, of how many, their median mm) and
 * the day's total; a sentence for the first rain. Null when none of the models sees any.
 */
export function imsOutlook(windows, nowIso, days = 4) {
  if (!windows?.length) return null;
  const now = String(nowIso).slice(0, 16);
  const today = now.slice(0, 10);
  const last = addDays(today, days - 1);
  // A window belongs to the day its middle falls on (02–08 counts on its own day).
  const dayOf = (w) => w.start.slice(0, 10);
  const shown = windows.filter((w) => dayOf(w) >= today && dayOf(w) <= last);
  const live = shown.filter((w) => w.end > now);
  if (!live.some((w) => w.wet > 0)) return null;
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    // Windows already over stay in their place, greyed, so each column is the same time of day.
    const slots = shown.filter((w) => dayOf(w) === date).map((w) => ({
      start: w.start, wet: w.wet, of: w.of, mm: w.end > now ? w.mm ?? 0 : 0,
      level: w.end <= now ? 'past' : w.wet * 2 > w.of ? 'wet' : w.wet > 0 ? 'maybe' : 'dry',
    }));
    if (!slots.length) continue;
    const mm = Math.round(slots.filter((s) => s.level === 'wet').reduce((a, s) => a + s.mm, 0) * 10) / 10;
    out.push({ date, label: i === 0 ? 'اليوم' : i === 1 ? 'غداً' : F.dayName(date), slots, mm });
  }
  const first = live.find((w) => w.wet * 2 > w.of) ?? live.find((w) => w.wet > 0);
  const sure = first.wet * 2 > first.of;
  const d = first.start.slice(0, 10);
  const day = d === today ? 'اليوم' : d === addDays(today, 1) ? 'غداً' : F.dayName(d);
  const started = first.start <= now;
  const total = Math.round(out.reduce((a, x) => a + x.mm, 0) * 10) / 10;
  const title = started
    ? (sure ? 'أمطار في هذه الساعات بحسب النماذج' : 'زخات محتملة في هذه الساعات')
    : `${sure ? 'أمطار متوقعة' : 'زخات محتملة'} ${day} ${SLOT_PART(Number(first.start.slice(11, 13)))}`;
  return { title, total, days: out };
}

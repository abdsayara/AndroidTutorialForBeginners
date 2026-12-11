// «النحّال»: the beekeeper's weather. When the bees fly today, the best hours this week to open
// the hives, the week's days as the bees see them, warnings for the apiary, what is in flower
// now in Palestine, and the month's task. The weather is the hourly forecast of three models
// (ECMWF, GFS and ICON, by Open-Meteo) read together, and the IMS models' rain maps for the days.

const FORECAST = 'https://api.open-meteo.com/v1/forecast';

export const beesUrl = (lat, lon) => `${FORECAST}?latitude=${lat}&longitude=${lon}`
  + '&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max'
  + '&timezone=Asia%2FHebron&forecast_days=8';

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const addDays = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);
/** «اليوم», «غداً» or the day's name. */
export const dayWord = (date, today) => (date === today ? 'اليوم' : date === addDays(today, 1) ? 'غداً' : DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]);

const wet = (code, mm) => (mm ?? 0) >= 0.3 || (code >= 51 && code <= 99 && (mm ?? 0) > 0);

/**
 * How an hour suits flying bees: 'good' (15° or warmer, calm, dry), 'some' (12–15°, or from 10°
 * in the sun, or a breeze, or a trace of drizzle), 'none' (colder than that, rain or a strong wind).
 */
export function flight(h) {
  if (h.temp == null) return 'none';
  const sunny = (h.code ?? 0) <= 2;
  if (h.temp < (sunny ? 10 : 12) || (h.rain ?? 0) >= 0.3 || (h.wind ?? 0) > 30 || (h.gust ?? 0) > 45) return 'none';
  if (h.temp < 15 || (h.wind ?? 0) > 20 || wet(h.code, h.rain)) return 'some';
  return 'good';
}

/** The answer → hours and days. */
export function parseBees(o) {
  const H = o?.hourly, D = o?.daily;
  if (!H?.time?.length || !D?.time?.length) throw new Error('no forecast');
  const hours = H.time.map((time, i) => ({
    time, temp: H.temperature_2m?.[i] ?? null, rain: H.precipitation?.[i] ?? 0, code: H.weather_code?.[i] ?? 0,
    wind: H.wind_speed_10m?.[i] ?? 0, gust: H.wind_gusts_10m?.[i] ?? 0,
  }));
  const days = D.time.map((date, i) => ({
    date, code: D.weather_code?.[i] ?? 0, max: D.temperature_2m_max?.[i] ?? null, min: D.temperature_2m_min?.[i] ?? null,
    rain: D.precipitation_sum?.[i] ?? 0, gust: D.wind_gusts_10m_max?.[i] ?? 0,
  }));
  return { hours, days };
}

/**
 * The days corrected by the IMS models' rain (as the main forecast is): where most of them see
 * rain the day gets that rain and a rainy sky; dry IMS days leave the day as it was.
 */
export function withImsRain(fc, ims) {
  if (!ims?.length) return fc;
  const byDate = new Map(ims.map((d) => [d.date, d]));
  const days = fc.days.map((d) => {
    const m = byDate.get(d.date);
    if (!m || m.wet * 2 <= m.of) return d;
    const rain = Math.max(d.rain ?? 0, m.mm ?? 0);
    return { ...d, rain, code: d.code >= 51 || rain < 1 ? d.code : rain >= 5 ? 63 : 61 };
  });
  return { ...fc, days };
}

const hourOf = (t) => +t.slice(11, 13);
const round = (v) => (v == null ? null : Math.round(v));

/** The day's flying hours, 6:00–17:00, and the span from the first to the last flying hour. */
export function flightDay(hours, date) {
  const hs = hours.filter((h) => h.time.startsWith(date) && hourOf(h.time) >= 6 && hourOf(h.time) <= 17)
    .map((h) => ({ h: hourOf(h.time), flight: flight(h) }));
  const flying = hs.filter((x) => x.flight !== 'none');
  return {
    hours: hs,
    from: flying.length ? `${String(flying[0].h).padStart(2, '0')}:00` : null,
    to: flying.length ? `${String(flying.at(-1).h + 1).padStart(2, '0')}:00` : null,
    good: hs.filter((x) => x.flight === 'good').length,
    some: flying.length,
  };
}

/**
 * The best time this week to open the hives: two hours or more between 10:00 and 15:00, 15° or
 * warmer, calm (under 15 km/h) and dry; the earliest day that has one, with its longest span.
 * 'good' when it is 18° or warmer throughout.
 */
export function inspection(hours, now) {
  const today = now.slice(0, 10);
  const byDay = new Map();
  for (const h of hours) {
    const d = h.time.slice(0, 10);
    if (d < today || h.time < now.slice(0, 13) || hourOf(h.time) < 10 || hourOf(h.time) > 14) continue;
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(h);
  }
  for (const [date, hs] of byDay) {
    let best = null, run = [];
    const close = () => { if (run.length >= 2 && (!best || run.length > best.length)) best = run; run = []; };
    for (const h of hs) {
      const ok = h.temp >= 15 && (h.wind ?? 0) < 15 && (h.gust ?? 0) < 30 && !wet(h.code, h.rain);
      if (ok && (!run.length || hourOf(h.time) === hourOf(run.at(-1).time) + 1)) run.push(h);
      else { close(); if (ok) run.push(h); }
    }
    close();
    if (best) {
      const temps = best.map((h) => h.temp);
      return {
        date, from: best[0].time.slice(11, 16), to: `${String(hourOf(best.at(-1).time) + 1).padStart(2, '0')}:00`,
        temp: round(Math.max(...temps)), wind: round(Math.max(...best.map((h) => h.wind))),
        code: best[Math.floor(best.length / 2)].code, status: Math.min(...temps) >= 18 ? 'good' : 'ok',
      };
    }
  }
  return null;
}

/** Warnings for the apiary in the coming week. */
export function warnings(days, today) {
  const out = [];
  const ahead = days.filter((d) => d.date >= today);
  const cold = ahead.find((d, i) => d.min != null && d.min <= 4 && (i === 0 ? false : Math.max(...ahead.slice(0, i).map((x) => x.max ?? 0)) >= 16));
  if (cold) out.push({ kind: 'cold', date: cold.date, text: `ليلة ${dayWord(cold.date, today)} باردة (${round(cold.min)}°) بعد أيام دافئة: تأكد أن العنقود الشتوي قريب من مخزون العسل.` });
  else {
    const frost = ahead.find((d) => d.min != null && d.min <= 1);
    if (frost) out.push({ kind: 'cold', date: frost.date, text: `صقيع محتمل ليلة ${dayWord(frost.date, today)} (${round(frost.min)}°): لا تفتح الخلايا، وتأكد من الأغطية والمخزون.` });
  }
  const hot = ahead.find((d) => (d.max ?? 0) >= 36);
  if (hot) out.push({ kind: 'heat', date: hot.date, text: `حرّ شديد ${dayWord(hot.date, today)} (${round(hot.max)}°): ظلّل الخلايا ووفّر ماءً نظيفاً قريباً.` });
  const windy = ahead.find((d) => (d.gust ?? 0) >= 50);
  if (windy) out.push({ kind: 'wind', date: windy.date, text: `رياح قوية ${dayWord(windy.date, today)} (هبّات ${round(windy.gust)} كم/س): ثبّت الأغطية بحجر أو حزام.` });
  let streak = 0, start = null;
  for (const d of ahead) {
    if ((d.rain ?? 0) >= 1) { streak += 1; start ??= d.date; if (streak >= 3) break; } else { streak = 0; start = null; }
  }
  if (streak >= 3) out.push({ kind: 'rain', date: start, text: `مطر متواصل ثلاثة أيام أو أكثر من ${dayWord(start, today)}: لا يسرح النحل، فتأكد من المخزون وقد تحتاج تغذية.` });
  return out;
}

/**
 * What bees forage in Palestine month by month (approximate; it varies between the coast, the
 * hills and the Jordan valley). value: 1–3; kind: nectar, pollen or both. Dates are [month, day].
 */
export const FORAGE = [
  { name: 'الكينا', icon: '🌳', from: [9, 1], to: [1, 31], value: 3, kind: 'both' },
  { name: 'إكليل الجبل', icon: '🌿', from: [11, 1], to: [4, 15], value: 2, kind: 'both', note: 'يزهر طوال الشتاء' },
  { name: 'الخردل البري والأقحوان', icon: '🌼', from: [12, 15], to: [4, 15], value: 1, kind: 'pollen', note: 'يبدأ بعد أمطار الشتاء' },
  { name: 'اللوز', icon: '🌸', from: [1, 25], to: [3, 5], value: 2, kind: 'both' },
  { name: 'المشمش والخوخ', icon: '🌸', from: [2, 20], to: [3, 31], value: 2, kind: 'both' },
  { name: 'الحمضيات', icon: '🍊', from: [3, 10], to: [4, 30], value: 3, kind: 'nectar', note: 'من أهم مواسم العسل' },
  { name: 'الميرمية والنفل البري', icon: '🌱', from: [3, 1], to: [5, 15], value: 2, kind: 'both' },
  { name: 'الزيتون', icon: '🫒', from: [4, 15], to: [5, 20], value: 1, kind: 'pollen' },
  { name: 'الصبر', icon: '🌵', from: [4, 20], to: [6, 15], value: 2, kind: 'both' },
  { name: 'الزعتر البري والعكوب', icon: '🌿', from: [5, 1], to: [7, 15], value: 3, kind: 'nectar', note: 'عسل الزعتر الجبلي' },
  { name: 'عباد الشمس', icon: '🌻', from: [6, 15], to: [8, 15], value: 2, kind: 'both' },
  { name: 'الخروب', icon: '🌳', from: [9, 1], to: [11, 15], value: 2, kind: 'both' },
  { name: 'السدر', icon: '🌳', from: [9, 10], to: [11, 20], value: 3, kind: 'nectar', note: 'عسل السدر' },
];

const KIND = { nectar: 'رحيق', pollen: 'حبوب لقاح', both: 'رحيق وحبوب لقاح' };
/** What is in flower on a date, and what comes next. */
export function forage(date) {
  const t = Date.parse(date);
  const year = +date.slice(0, 4);
  const now = [], soon = [];
  for (const f of FORAGE) {
    // The season this date might fall in: the one that began this year or last year.
    for (const y of [year - 1, year]) {
      const from = Date.UTC(y, f.from[0] - 1, f.from[1]);
      const to = Date.UTC(f.to[0] < f.from[0] ? y + 1 : y, f.to[0] - 1, f.to[1]);
      if (t >= from && t <= to) {
        const stage = t - from < 15 * 864e5 ? 'start' : to - t < 15 * 864e5 ? 'end' : 'peak';
        const word = stage === 'start' ? 'بدأ إزهاره' : stage === 'end' ? 'آخر إزهاره' : 'في ذروة إزهاره';
        now.push({ name: f.name, icon: f.icon, value: f.value, stage, line: `${f.note ?? word} · ${KIND[f.kind]}` });
      }
    }
    for (const y of [year, year + 1]) {
      const from = Date.UTC(y, f.from[0] - 1, f.from[1]);
      const days = Math.round((from - t) / 864e5);
      if (days > 0 && days <= 75) soon.push({ name: f.name, icon: f.icon, value: f.value, weeks: Math.max(1, Math.round(days / 7)), line: `القادم: ${f.from[1] <= 10 ? 'أوائل' : f.from[1] <= 20 ? 'أواسط' : 'أواخر'} ${MONTHS[f.from[0] - 1]}` });
    }
  }
  now.sort((a, b) => b.value - a.value);
  soon.sort((a, b) => a.weeks - b.weeks);
  return { now, next: soon[0] ?? null };
}

/** The beekeeper's task for each month. */
export const TIPS = [
  'أقل أشهر النشاط: لا تفتح الخلايا إلا لضرورة وفي يوم دافئ. زِن الخلية برفعها من الخلف، وأضف عجينة سكرية (كاندي) للخفيفة، وتأكد أن التهوية تمنع تكاثف الرطوبة.',
  'تزيد الملكة وضعها مع إزهار اللوز فيرتفع الاستهلاك: راقب المخزون جيداً، وقدّم بديل حبوب لقاح إن قلّت المراعي.',
  'بداية موسم النمو: افحص فحصاً كاملاً في يوم دافئ، ووسّع الخلايا القوية بإطارات شمع، وابدأ مراقبة بيوت الملكات لمنع التطريد.',
  'ذروة التطريد مع إزهار الحمضيات: افحص كل 7–9 أيام، وقسّم الخلايا القوية، وضع العاسلات قبل تدفّق الرحيق.',
  'اقطف عسل الربيع بعد ختم معظم الإطارات، واترك للنحل ما يكفيه، وقِس الفاروا بعد القطف.',
  'يبدأ الحرّ: ظلّل الخلايا ووفّر ماءً نظيفاً قريباً من المنحل، وراقب الدبابير.',
  'يقلّ الرحيق: ضيّق المداخل ضد السرقة والدبابير، ولا تترك عسلاً أو شمعاً مكشوفاً قرب المنحل.',
  'أهم شهر لمكافحة الفاروا قبل تربية نحل الشتاء، وواصل التظليل والماء.',
  'موسم السدر والخروب: قوِّ الخلايا الضعيفة أو ادمجها، وابدأ تغذية تحفيزية إن قلّ الرحيق.',
  'تحضير الشتاء: استبدل الملكات المسنّة، وغذِّ الخلايا الخفيفة بمحلول سكري كثيف (2 سكر : 1 ماء).',
  'ضيّق المداخل، وارفع الخلايا عن الأرض الرطبة، وثبّت الأغطية ضد الريح والمطر. وعالج الفاروا في فترة غياب الحضنة.',
  'اطمئن على المخزون بوزن الخلية من الخلف (خلية قوية تحتاج نحو 12–15 كغ عسل للشتاء). ضيّق المداخل ضد البرد والدبابير، وارفع الخلايا عن الأرض الرطبة.',
];

/** Everything the page shows, for a moment `now` (local, "YYYY-MM-DDTHH:MM"). */
export function beesReport({ hours, days }, now) {
  const today = now.slice(0, 10);
  const d0 = days.find((d) => d.date === today) ?? days[0];
  const fl = flightDay(hours, d0.date);
  const week = days.filter((d) => d.date >= today).slice(0, 7).map((d) => {
    const f = flightDay(hours, d.date);
    return { date: d.date, word: dayWord(d.date, today), code: d.code, max: round(d.max), min: round(d.min), flight: f.good >= 4 ? 'good' : f.some >= 2 ? 'some' : 'none' };
  });
  const todayHours = hours.filter((h) => h.time.startsWith(d0.date) && hourOf(h.time) >= 9 && hourOf(h.time) <= 16);
  const m = +today.slice(5, 7);
  return {
    today: {
      date: d0.date, max: round(d0.max), min: round(d0.min), rain: Math.round((d0.rain ?? 0) * 10) / 10,
      wind: round(Math.max(0, ...todayHours.map((h) => h.wind))), hours: fl.hours, from: fl.from, to: fl.to,
      headline: fl.from ? `النحل يسرح اليوم من ${fl.from} إلى ${fl.to}` : 'لا يسرح النحل اليوم',
    },
    inspect: inspection(hours, now),
    week, warnings: warnings(days, today), forage: forage(today),
    tip: { month: MONTHS[m - 1], text: TIPS[m - 1] },
  };
}

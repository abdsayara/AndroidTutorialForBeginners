// «المواسم الشعبية»: the winter of the Palestinian folk calendar (المربعانية and the four سعود),
// each with its sayings, and how it has really been at a place: its 30-year normal, last year's,
// and this year's so far, from ERA5 (Open-Meteo's archive) and the forecast's last days.

const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';

/** The seasons, in order; dates are month-day, and a season starting in December belongs to the winter that ends the next spring. */
export const SEASONS = [
  {
    id: 'marbaniyeh', name: 'المربعانية', icon: '❄️', start: '12-22', end: '01-30',
    sayings: ['المربعانية يا بتربّع يا بتقطّع', 'في المربعانية الحطب تحت السرير والفروة على الكتف'],
    short: 'يا بتربّع يا بتقطّع',
    about: 'أربعون يوماً هي قلب الشتاء: أطول الليالي وأبرد الأيام، وفيها يسقط نحو ثلث مطر الموسم في المرتفعات. يكثر فيها الصقيع ليلاً في الأغوار الشمالية والمرتفعات، وقد يتساقط الثلج على القدس والخليل. «تربّع» أي تأتي بالمطر الغزير والبرد، و«تقطّع» أي تمضي جافة.',
    tips: ['🌳 أفضل وقت لزراعة الأشجار المثمرة وتقليم الزيتون والعنب.', '🔥 تأكد من تهوية الغرفة عند استعمال الصوبة أو الكانون.', '🚰 غطِّ عدادات وأنابيب المياه المكشوفة في ليالي الصقيع.'],
  },
  {
    id: 'dhabeh', name: 'سعد ذابح', icon: '🌬️', start: '02-01', end: '02-13',
    sayings: ['سعد ذابح، الكلب فيه ما بينبح'],
    short: 'الكلب فيه ما بينبح',
    about: 'أول السعود الأربعة (الخمسينية). سُمّي «ذابحاً» لشدة برده القارس، حتى إن الكلب من البرد لا ينبح.',
    tips: ['🐑 أدفئ حظائر المواشي وغطِّ فتحاتها ليلاً.', '🌱 احمِ الأشتال الصغيرة من الصقيع بالأغطية.', '🧥 لا تغترّ بشمس الظهيرة، فالليالي ما زالت قارسة.'],
  },
  {
    id: 'bala', name: 'سعد بلع', icon: '💧', start: '02-14', end: '02-26',
    sayings: ['في سعد بلع، بتنزل النقطة وبتنبلع'],
    short: 'بتنزل النقطة وبتنبلع',
    about: 'الأرض فيه عطشى تشرب كل قطرة تنزل عليها فلا تجري السيول بسهولة. يبدأ البرد بالانكسار قليلاً.',
    tips: ['🌾 وقت مناسب لتسميد القمح والشعير بعد المطر.', '🫒 ابدأ بتنظيف أرض الزيتون من الأعشاب.', '💧 افحص آبار الجمع وقنواتها قبل آخر أمطار الموسم.'],
  },
  {
    id: 'saud', name: 'سعد السعود', icon: '🌱', start: '02-27', end: '03-11',
    sayings: ['في سعد السعود، بتدبّ الميّ في العود، وبيدفى كل مبرود'],
    short: 'بتدبّ الميّ في العود',
    about: 'تسري العصارة في الأغصان ويبدأ الدفء بالعودة، فتورق الأشجار ويدفأ كل من برد.',
    tips: ['🌳 آخر فرصة لتقليم الأشجار قبل أن تزهر.', '🥬 ابدأ بتجهيز المشاتل للخضار الصيفية.', '🐝 افحص خلايا النحل مع أول الدفء.'],
  },
  {
    id: 'khabaya', name: 'سعد الخبايا', icon: '🐍', start: '03-12', end: '03-24',
    sayings: ['في سعد الخبايا، بتطلع الحيايا وبتتفتّل الصبايا'],
    short: 'بتطلع الحيايا وبتتفتّل الصبايا',
    about: 'آخر السعود: تخرج الزواحف والحشرات من مخابئها مع الدفء، ويخرج الناس إلى الطبيعة. ينتهي معه الشتاء في التقويم الشعبي.',
    tips: ['🐍 انتبه عند العمل في الأرض والحجارة، فالأفاعي تخرج من مخابئها.', '🌼 موسم الربيع والرحلات والزعتر والعكوب.', '🌧️ قد تأتي «زخات آذار» قوية ومفاجئة.'],
  },
  {
    id: 'mustaqridat', name: 'المستقرضات', icon: '🌀', start: '02-26', end: '03-04', extra: true,
    sayings: ['شباط ما على كلامه رباط', 'شباط الخبّاط، إن شبط وإن لبط، ريحة الصيف فيه'],
    short: 'أيام برد يستعيرها شباط',
    about: 'آخر أيام شباط وأول أيام آذار: تقول الحكاية إن شباط استقرضها من آذار ليطيل البرد، فكثيراً ما تأتي باردة عاصفة بعد أيام دافئة.',
    tips: ['🌬️ لا تستعجل في نقل الأشتال إلى الأرض المكشوفة.', '🧣 أبقِ الملابس الشتوية في متناول اليد.'],
  },
];

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 864e5;

/** A season's first and last day (YYYY-MM-DD) in the winter that ends in spring `year`. */
export function seasonDates(s, year) {
  const startYear = s.start.startsWith('12') ? year - 1 : year;
  return [`${startYear}-${s.start}`, `${year}-${s.end}`];
}

/** The year whose spring ends the winter `date` (YYYY-MM-DD) is in or heading for (Aug–Jul). */
export function winterOf(date) {
  const y = +date.slice(0, 4);
  return +date.slice(5, 7) >= 8 ? y + 1 : y;
}

const spanDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1;

export function archiveUrl(lat, lon, from, to) {
  return `${ARCHIVE}?latitude=${lat}&longitude=${lon}&start_date=${from}&end_date=${to}&daily=${DAILY}&timezone=Asia%2FHebron`;
}
export function recentUrl(lat, lon) {
  return `${FORECAST}?latitude=${lat}&longitude=${lon}&daily=${DAILY}&past_days=14&forecast_days=7&timezone=Asia%2FHebron`;
}

/**
 * Long-term average yearly rain (mm) at the cities, as published for their stations. ERA5's grid is
 * too coarse for the hills and the coast (it gives Jerusalem about 330 mm a year), so its rain is
 * scaled to these before anything is shown.
 */
export const ANNUAL_RAIN = {
  jerusalem: 550, ramallah: 615, nablus: 640, jenin: 470, tulkarm: 600, qalqilya: 590, hebron: 540, bethlehem: 500,
  jericho: 160, tubas: 400, salfit: 640, gaza: 380, khanyunis: 280, rafah: 240, deirbalah: 330, haifa: 540, akka: 560,
  jaffa: 530, lydd: 500, nazareth: 620, safad: 700, tiberias: 420, beersheba: 200, umrashrash: 25,
};

/** How much to multiply ERA5's rain by at a city: its known yearly rain over ERA5's yearly average. */
export function rainScale(a, cityId) {
  const want = ANNUAL_RAIN[cityId];
  const d = a?.daily;
  if (!want || !d?.time?.length) return 1;
  const total = d.precipitation_sum.reduce((t, v) => t + (v ?? 0), 0);
  const years = d.time.length / 365.25;
  const have = total / years;
  return have > 0 ? Math.min(3, Math.max(0.5, Math.round((want / have) * 100) / 100)) : 1;
}

/** Only the winter months (December to March) of an Open-Meteo daily answer: all the seasons need, at a third of the size. */
export function winterOnly(a) {
  const d = a?.daily ?? {};
  const keep = (d.time ?? []).map((t, i) => (/-(12|01|02|03)-/.test(t) ? i : -1)).filter((i) => i >= 0);
  return { daily: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? keep.map((i) => v[i]) : v])) };
}

/** Open-Meteo daily answers → Map date → {max, min, rain}; later answers win. An answer may carry `scale` for its rain. */
export function parseDaily(...answers) {
  const out = new Map();
  for (const a of answers) {
    const k = a?.scale ?? 1;
    const d = a?.daily;
    for (let i = 0; i < (d?.time?.length ?? 0); i++) {
      const max = d.temperature_2m_max?.[i], min = d.temperature_2m_min?.[i], rain = d.precipitation_sum?.[i];
      if (max == null && min == null && rain == null) continue;
      out.set(d.time[i], { max, min, rain: (rain ?? 0) * k });
    }
  }
  return out;
}

function daysIn(map, from, to) {
  const out = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    const date = iso(t);
    const v = map.get(date);
    if (v) out.push({ date, ...v });
  }
  return out;
}

const r1 = (v) => Math.round(v * 10) / 10;
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

/** A season's average over the winters ending in `from`..`to` (the 30-year normal), and its rain by day of the season. */
export function normalOf(map, s, from = 1991, to = 2020) {
  const max = [], min = [], rain = [], wet = [];
  let byDay = null;
  for (let y = from; y <= to; y++) {
    const [a, b] = seasonDates(s, y);
    const days = daysIn(map, a, b);
    if (days.length < spanDays(a, b) * 0.9) continue;
    days.forEach((d) => { if (d.max != null) max.push(d.max); if (d.min != null) min.push(d.min); });
    rain.push(days.reduce((t, d) => t + d.rain, 0));
    wet.push(days.filter((d) => d.rain >= 1).length);
    let run = 0;
    const cum = days.map((d) => (run += d.rain));
    byDay = byDay ? byDay.map((v, i) => v + (cum[i] ?? cum.at(-1))) : cum;
  }
  if (!rain.length) return null;
  return {
    max: Math.round(mean(max)), min: Math.round(mean(min)), rain: Math.round(mean(rain)), wet: Math.round(mean(wet)),
    byDay: byDay.map((v) => r1(v / rain.length)),
  };
}

/** How a season went (or is going) in the winter ending `year`: rain, wet days, the coldest night. */
export function actualOf(map, s, year, today) {
  const [a, b] = seasonDates(s, year);
  const end = b < today ? b : iso(Date.parse(today) - DAY);
  if (end < a) return null;
  const days = daysIn(map, a, end);
  if (!days.length) return null;
  const coldest = days.filter((d) => d.min != null).reduce((c, d) => (!c || d.min < c.min ? d : c), null);
  return {
    year, from: a, to: end, days: days.length, complete: b < today && days.length >= spanDays(a, b) - 1,
    rain: r1(days.reduce((t, d) => t + d.rain, 0)), wet: days.filter((d) => d.rain >= 1).length,
    coldest: coldest ? { t: Math.round(coldest.min), date: coldest.date } : null,
  };
}

/**
 * The seasons for a place on `today`: each with its dates this winter, its normal, last winter's,
 * and (while it runs) this one's so far; which one runs now and which is next.
 */
export function seasonsReport({ normals, recent, today }) {
  const year = winterOf(today);
  const seasons = SEASONS.map((s) => {
    const [start, end] = seasonDates(s, year);
    const length = spanDays(start, end);
    const normal = normalOf(normals, s);
    const running = today >= start && today <= end;
    const day = running ? spanDays(start, today) : null;
    const now = running ? actualOf(recent, s, year, today) : null;
    const coming = daysIn(recent, today, end).filter((d) => d.date >= today).reduce((t, d) => t + d.rain, 0);
    const { byDay, ...norm } = normal ?? {};
    return {
      ...s, startDate: start, endDate: end, length,
      startsIn: today < start ? spanDays(today, start) - 1 : null,
      over: today > end,
      normal: normal ? norm : null,
      last: actualOf(recent, s, year - 1, today),
      now: running ? {
        day, rain: now?.rain ?? 0, wet: now?.wet ?? 0, coldest: now?.coldest ?? null,
        normalSoFar: byDay?.[Math.min(day, byDay.length) - 2] ?? 0,
        coming: r1(coming),
      } : null,
    };
  });
  const main = seasons.filter((s) => !s.extra);
  const current = main.find((s) => s.now) ?? null;
  const next = main.find((s) => s.startsIn != null) ?? null;
  return { today, winter: year, current: current?.id ?? null, next: next?.id ?? null, seasons };
}

/** The date range of ERA5 the normals need, and of recent days (two winters back to today). */
export function ranges(today) {
  const year = winterOf(today);
  const lastArchive = iso(Date.parse(today) - 6 * DAY);
  return { normals: ['1990-08-01', '2020-07-31'], recent: [`${year - 2}-12-01`, lastArchive] };
}

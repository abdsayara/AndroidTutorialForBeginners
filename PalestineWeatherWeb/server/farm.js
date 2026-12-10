// Farm alerts (مزرعتي): frost, heat, wind and heavy rain on one farmer's land and crops, and the
// best times for irrigation, spraying and fertilising, from the next day and a half of forecast.
//
// Frost: the temperature at the plants is the air temperature, lower on clear calm nights
// (the ground loses heat to the sky), lower still in a valley where cold air settles or in a
// cold wind, and higher inside a greenhouse or a tunnel. A crop is at risk when that falls to
// the crop's own limit. From the «مرصد المزارع» prototype, with its numbers kept; they are
// estimates to be checked against readings on real farms.

import { TOPOGRAPHY_OPTIONS, FARMING_SYSTEMS, CROP_CATEGORY_LABELS, CROP_CATALOG } from './farm-data.js';

/** Hours ahead that count. */
const AHEAD = 36;
/** A crop this close above its limit (°C) is worth watching. */
const WATCH_MARGIN = 1.5;

const byId = (list) => new Map(list.map((x) => [x.id, x]));
const TOPO = byId(TOPOGRAPHY_OPTIONS);
const SYSTEMS = byId(FARMING_SYSTEMS);
const CROPS = byId(CROP_CATALOG);
export const isTopo = (id) => TOPO.has(id);
export const isSystem = (id) => SYSTEMS.has(id);
export const isCrop = (id) => CROPS.has(id);

/** What the setup screen offers: land types, farming systems, crops (without their steps). */
export function catalog() {
  return {
    topography: TOPOGRAPHY_OPTIONS.map(({ id, label, hint }) => ({ id, label, hint })),
    systems: FARMING_SYSTEMS.map(({ id, label, shortLabel }) => ({ id, label, short: shortLabel })),
    categories: CROP_CATEGORY_LABELS,
    crops: CROP_CATALOG.map((c) => ({ id: c.id, name: c.name, category: c.category, limit: c.criticalTempC, systems: c.recommendedSystems })),
  };
}

// ---------------------------------------------------------------- the forecast

export function farmUrl(lat, lon) {
  return 'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation` +
    '&hourly=temperature_2m,relative_humidity_2m,cloud_cover,wind_speed_10m,wind_gusts_10m,precipitation,precipitation_probability,is_day,soil_moisture_9_to_27cm' +
    // The week before too: rain that has already fallen counts as much as rain to come.
    '&timezone=Asia%2FHebron&forecast_hours=48&past_hours=168';
}

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** The hours from now on (local times, as "YYYY-MM-DDTHH:MM"). */
export function parseFarmHours(o) {
  const h = o.hourly ?? {};
  const now = String(o.current?.time ?? '').slice(0, 13);
  const hours = (h.time ?? []).map((t, i) => ({
    time: t,
    temp: num(h.temperature_2m?.[i], 15),
    rh: num(h.relative_humidity_2m?.[i], 65),
    cloud: num(h.cloud_cover?.[i], 25),
    wind: num(h.wind_speed_10m?.[i], 8),
    gust: num(h.wind_gusts_10m?.[i], num(h.wind_speed_10m?.[i], 8) * 1.35),
    precip: num(h.precipitation?.[i], 0),
    prob: num(h.precipitation_probability?.[i], 0),
    day: h.is_day?.[i] === 1,
    soil: num(h.soil_moisture_9_to_27cm?.[i], null),
  }));
  const past = now ? hours.filter((x) => x.time.slice(0, 13) < now) : [];
  return {
    now: String(o.current?.time ?? ''), elevation: num(o.elevation, null),
    hours: now ? hours.filter((x) => x.time.slice(0, 13) >= now) : hours,
    // Rain in the last 24 hours, as the model has it (the stations' own readings are better when near).
    rainPast24: Math.round(past.slice(-24).reduce((a, x) => a + x.precip, 0) * 10) / 10,
    rainNow: num(o.current?.precipitation, 0),
    // The last week's rain, each day counting less as the ground drains and dries (×0.8 a day).
    rainWeek: Math.round(past.slice(-168).reduce((a, x, i, all) => a + x.precip * 0.8 ** Math.floor((all.length - 1 - i) / 24), 0) * 10) / 10,
    rainWeekTotal: Math.round(past.slice(-168).reduce((a, x) => a + x.precip, 0) * 10) / 10,
    // Water in the root zone (9–27 cm, m³/m³) now, as the model has it.
    soil: hours.find((x) => x.time.slice(0, 13) >= now)?.soil ?? null,
  };
}

// ---------------------------------------------------------------- the models

function dewPoint(t, rh) {
  const a = 17.27, b = 237.7;
  const al = (a * t) / (b + t) + Math.log(Math.max(10, Math.min(100, rh)) / 100);
  return (b * al) / (a - al);
}

/** The temperature at the plants in one hour (°C). */
export function plantTemp(h, topoId, systemId) {
  const topo = TOPO.get(topoId), sys = SYSTEMS.get(systemId);
  const spread = Math.max(0, h.temp - dewPoint(h.temp, h.rh));
  const windy = h.wind >= 13;
  // Clear, calm and dry nights lose the most heat to the sky.
  const clear = Math.max(0, (100 - h.cloud) / 100);
  const calm = h.wind <= 4 ? 1 : h.wind <= 12 ? (12 - h.wind) / 8 : 0.1;
  const radiative = h.day ? 0 : 2.6 * clear * calm * (spread > 3 ? 1.15 : 0.9);
  // A cold wind takes heat away too.
  const chill = windy && h.temp <= 5 ? (Math.min(20, h.wind - 12) / 20) * 1.4 * (spread >= 4 ? 1.3 : 0.85) : 0;
  // Cold air settles in valleys on calm nights; in a wind, the exposed tops are the coldest.
  let ground = windy ? (topoId === 'peak' ? -0.9 : topoId === 'slope' ? -0.5 : -0.2) : (h.day ? 0 : topo.thermalOffsetC);
  if (!h.day && !windy && (topoId === 'valley' || topoId === 'plain')) ground -= 0.35;
  const cover = h.wind >= 18 ? sys.insulationOffsetC * 0.6 : sys.insulationOffsetC;
  return h.temp - radiative - chill + ground + cover;
}

const HEAT_BASE = { leafy_herbs: 30, winter_protected: 33, winter_open: 34, legumes_field: 35, orchards: 37 };
const heatLimit = (category, systemId) => (HEAT_BASE[category] ?? 34) - (systemId === 'greenhouse' ? 2 : 0);
const WIND_LIMIT = { greenhouse: 42, low_tunnel: 38, orchard: 48, open_field: 46 };
const WIND_MULT = { peak: 1.24, slope: 1.1, plain: 1.05, valley: 0.88 };
const rainLimit = (topoId, systemId) => (topoId === 'valley' ? (systemId === 'open_field' ? 22 : 26) : topoId === 'plain' ? 28 : 34);
const gustAt = (h, topoId) => Math.max(h.gust, h.wind * 1.25) * WIND_MULT[topoId];

// ---------------------------------------------------------------- words

const hourOf = (t) => Number(t.slice(11, 13));
/** "2:00 فجراً", "6:00 صباحاً", "4:00 عصراً". */
export function hourLabel(t) {
  const h = hourOf(t);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const part = h < 4 ? (h === 0 ? 'ليلاً' : 'فجراً') : h < 12 ? 'صباحاً' : h === 12 ? 'ظهراً' : h < 15 ? 'بعد الظهر' : h < 18 ? 'عصراً' : h < 20 ? 'مساءً' : 'ليلاً';
  return `${h12}:00 ${part}`;
}
const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** The night an hour belongs to (the evening's date: 2 a.m. belongs to the night before). */
const nightOf = (t) => (hourOf(t) < 12 ? addDays(t.slice(0, 10), -1) : t.slice(0, 10));
function nightName(t, now) {
  const today = now.slice(0, 10);
  const n = nightOf(t);
  return n <= today ? 'الليلة' : n === addDays(today, 1) ? 'ليلة الغد' : 'بعد غد';
}
function dayName(t, now) {
  const d = t.slice(0, 10), today = now.slice(0, 10);
  return d === today ? 'اليوم' : d === addDays(today, 1) ? 'غداً' : 'بعد غد';
}
const at = (t, now) => `${dayName(t, now)} ${hourLabel(t)}`;
/** The end of a span whose last hour starts at t: "غداً 6:00 صباحاً", or "منتصف الليل" rather than "غداً 12:00 ليلاً". */
function until(t, now) {
  const end = addHours(t, 1);
  if (hourOf(end) !== 0) return at(end, now);
  const d = dayName(t, now);
  return d === 'اليوم' ? 'منتصف الليل' : d === 'غداً' ? 'منتصف ليل الغد' : 'منتصف ليل بعد غد';
}

// ---------------------------------------------------------------- steps for other hazards

function hazardSteps(hazard, name, sys, topoId) {
  if (hazard === 'heat') {
    if (sys === 'greenhouse' || sys === 'low_tunnel') return [
      `افتح أبواب وجوانب وفتحات السقف لبيت ${name} باكراً عند الساعة 7 صباحاً قبل أن ترتفع الحرارة بالداخل.`,
      'رش طبقة خفيفة من الجير الزراعي أو الكاولين الأبيض على السطح الخارجي للنايلون لتخفيف حدة الشمس.',
      'قسّم الري إلى دفعات قصيرة في الفجر الباكر وعند الغروب، وتجنب الري أو الرش وقت الظهيرة تماماً.',
    ];
    if (sys === 'orchard') return [
      `اسقِ أشجار ${name} رية مشبعة فجراً قبل ذروة الحر لتعويض التبخر وحماية الثمار والأزهار من التساقط.`,
      'ادهن السيقان المكشوفة بالشيد (الجير) أو استخدم شبك تظليل خفيف للشتلات الصغيرة لحماية اللحاء والثمار.',
      'أجّل أي رش ورقي أو تسميد نيتروجيني ليوم معتدل حتى لا تحترق الأوراق مع الحرارة العالية.',
    ];
    return [
      `أعطِ محصول ${name} رية مبكرة عند الفجر أو بعد العصر مباشرة، وتجنب سقي الأرض في عز الظهر.`,
      'غطِّ التربة حول النباتات بالقش أو المهاد الزراعي لحفظ رطوبة الجذور ومنع تشقق الأرض.',
      'أوقف الرش الكيماوي والتسميد الورقي طوال ساعات الحر الشديد واكتفِ بالري المتوازن.',
    ];
  }
  if (hazard === 'wind') {
    if (sys === 'greenhouse') return [
      `شدّ أربطة وخيوط التثبيت لبيت ${name} وتأكد من إغلاق الفتحات الجانبية المواجهة للريح.`,
      'افتح فتحة تنفيس بسيطة جداً من الجهة المعاكسة للريح إذا لزم الأمر لتفادي انتفاخ النايلون وتمزقه كالشراع.',
      'تأكد من تثبيت دعائم الأسلاك والأنابيب داخل البيت البلاستيكي وأجّل أي عمليات رش أو تعقيم.',
    ];
    if (sys === 'low_tunnel') return [
      `اضغط أطراف النايلون بالتراب الكثيف وأكياس الرمل على طول أنفاق ${name} حتى لا يرفعها الهواء.`,
      'زد من ثبات الأقواس المعدنية عند بدايات ونهايات الخطوط لأنها أول نقطة تتعرض للاقتلاع.',
      'تجنب فتح الأنفاق للتهوية أثناء ذروة الهبات الشديدة وانتظر هدوء الريح.',
    ];
    if (sys === 'orchard') return [
      `اربط الغراس الفتية وأغصان ${name} المحمّلة بالثمار بدعامات خشبية أو خيوط متينة قبل اشتداد الهبات.`,
      'أوقف أي عمليات رش للمبيدات أو الأسمدة الورقية فوراً لأن الريح تهدر المحلول وتنحرف به.',
      'افحص مصدات الريح أو السياج المحيط بالبستان وأبعد أي ألواح أو أدوات حرة قد تتطاير.',
    ];
    return [
      `توقف عن رش ${name} بالمبيدات أو الأسمدة الورقية الآن لتفادي تطاير الرذاذ وإيذاء المحصول.`,
      'افحص أنابيب التنقيط والمثبتات الميدانية وأعد تغطية أي خطوط شبك أو قماش زراعي مرفوعة.',
      'بادر بعد هدوء العاصفة لريّة خفيفة لغسل الغبار عن الأوراق إن كانت الريح جافة ومغبرة.',
    ];
  }
  if (sys === 'greenhouse' || sys === 'low_tunnel') return [
    `نظّف ووسّع قنوات تصريف المطر حول بيت ${name} فوراً حتى لا تتسرب السيول إلى داخل المصاطب${topoId === 'valley' ? ' (مهم جداً لأن أرضك منخفضة وتجمع مياه السيول)' : ''}.`,
    'أغلق خطوط الري وتأكد من إحكام إغلاق السقف والجوانب ومنع تجمع جيوب ماء ثقيلة فوق النايلون.',
    'بعد توقف المطر وهدوء الجو، افتح للتهوية لتفادي أعفان الجذور والبياض الزغبي.',
  ];
  return [
    `افتح مصارف المياه وقنوات التصريف عند أطراف حقل ${name} لتفادي ركود الماء وتجمع البرك حول الجذور.`,
    'أوقف الري والتسميد طوال فترة الهطول، وتجنب دخول التربة الثقيلة بالآليات لتفادي انضغاطها.',
    'جهّز برنامج وقاية فطري خفيف بعد جفاف الأوراق وتوقف المطر لحماية المحصول من اللفحة والأعفان.',
  ];
}

function hazardAction(hazard, name, sys) {
  const covered = sys === 'greenhouse' || sys === 'low_tunnel';
  if (hazard === 'heat') return sys === 'greenhouse' ? 'افتح البيوت باكراً وظلّل السطح واسقِ فجراً وتجنّب رش الظهيرة.' : `اسقِ ${name} فجراً أو عند الغروب وأجّل الرش والتسميد في الحر.`;
  if (hazard === 'wind') return covered ? 'ثبّت النايلون وأغلق جهة الريح بإحكام وأوقف الرش حتى تهدأ.' : 'ثبّت الغراس والدعائم وأوقف الرش حتى تهدأ الريح.';
  return covered ? 'افتح مصارف المطر حول البلاستيك وأوقف الري وامنع تجمّع الماء على السقف.' : 'أوقف الري وافتح مصارف السيول لتجنّب غرق الجذور.';
}

// ---------------------------------------------------------------- field work

function fieldWork(hours, now, sys, found, topoId, wet) {
  const next24 = hours.slice(0, 24);
  const rain24 = next24.reduce((s, h) => s + h.precip, 0);
  const { past24, raining, lastRain } = wet;
  // When the ground will have drained: a day after the last rain, two in a valley.
  const dryAt = lastRain ? at(addHours(lastRain, topoId === 'valley' ? 48 : 24), now) : null;
  const maxT = Math.max(...hours.map((h) => h.temp));
  const minT = Math.min(...hours.map((h) => h.temp));
  const frost = found.has('frost'), heat = found.has('heat'), wind = found.has('wind'), heavy = found.has('rain');

  let water;
  if (raining || past24 >= 5 || past24 + rain24 >= 6) {
    // The whole low's total from the reporters when it is more than the last day's.
    const fell = wet.spell && wet.spell.mm > past24 ? `سقط نحو ${Math.round(wet.spell.mm)} ملم في المنخفض الأخير` : past24 >= 0.5 ? `سقط نحو ${fmtMm(past24)} ملم خلال 24 ساعة الماضية` : null;
    const parts = [fell, raining ? 'وتمطر الآن' : null, rain24 >= 0.5 ? `ويُتوقع نحو ${fmtMm(rain24)} ملم أخرى` : null].filter(Boolean);
    water = {
      status: 'postpone', when: dryAt ? `لا حاجة للري حتى ${dryAt} على الأقل، وافحص التربة أولاً` : 'حتى يجفّ سطح التربة',
      headline: `${parts.join('، ')}: الأرض مرويّة`,
      reasons: [topoId === 'valley' ? 'أرضك منخفضة وتبقى رطبة مدة أطول بعد المطر.' : 'الري فوق تربة مبتلّة يهدر الماء ويخنق الجذور ويشجّع أمراض الجذور.'],
    };
  } else if ((wet.soil ?? 0) >= 0.3 || wet.week >= 12) {
    // Days of rain before: the root zone stays wet for days after the last drop.
    water = {
      status: 'postpone', when: 'لا حاجة للري في الأيام القادمة، وافحص التربة على عمق 10 سم قبل أي رية',
      headline: wet.spell ? `سقط نحو ${Math.round(wet.spell.mm)} ملم في المنخفض الأخير: التربة ما زالت رطبة` : wet.weekTotal >= 1 ? `سقط نحو ${Math.round(wet.weekTotal)} ملم خلال الأسبوع الماضي: التربة ما زالت رطبة` : 'التربة ما زالت رطبة في منطقة الجذور',
      reasons: ['الري فوق تربة رطبة يهدر الماء ويخنق الجذور ويشجّع أمراض الجذور.'],
    };
  } else if (heavy || rain24 >= 8) water = { status: 'postpone', when: 'أوقف الري حتى ينتهي المطر ويجفّ سطح التربة', headline: `أمطار بنحو ${Math.round(rain24)} ملم خلال 24 ساعة تكفي الأرض`, reasons: [topoId === 'valley' ? 'أرضك منخفضة وتبقى رطبة مدة أطول بعد المطر.' : 'الري الإضافي الآن يهدر الماء ويقلّل تهوية الجذور.'] };
  else if (frost) water = { status: 'caution', when: `${nightName(hours[0].time, now) === 'الليلة' ? 'اليوم' : 'غداً'} عصراً، قبل الغروب بساعتين`, headline: 'رية ترطيب خفيفة قبل الغروب تحفظ دفء التربة ليلاً', reasons: ['لا تسقِ ليلاً أو فجراً في الصقيع حتى لا يتجمّد الماء على السيقان.'] };
  else if ((wet.soil ?? 0) >= 0.24 || wet.week >= 5) water = {
    status: 'caution', when: 'خفّف الري إلى النصف أو أقل، وافحص رطوبة التربة أولاً',
    headline: wet.weekTotal >= 1 ? `أمطار الأسبوع الماضي (نحو ${Math.round(wet.weekTotal)} ملم) ما زالت في التربة` : 'في التربة رطوبة تكفي جزءاً من حاجة الأرض',
    reasons: ['اغرز إصبعك 10 سم في التربة: إن كانت رطبة فلا تسقِ.'],
  };
  else if (past24 + rain24 >= 2) water = { status: 'caution', when: 'خفّف كمية الري إلى النصف وافحص رطوبة التربة أولاً', headline: `مطر خفيف${rain24 >= 0.5 ? ` متوقع (نحو ${fmtMm(rain24)} ملم)` : ' سقط مؤخراً'} يكفي جزءاً من حاجة الأرض`, reasons: ['اغرز إصبعك 10 سم في التربة: إن كانت رطبة فلا تسقِ.'] };
  else if (heat || maxT >= 30) water = { status: 'optimal', when: 'فجراً (5:00 – 7:30) أو بعد الغروب', headline: 'اسقِ فجراً أو بعد الغروب لتقليل التبخر', reasons: ['الري وقت الظهيرة يضيّع كثيراً من الماء بالتبخر ويجهد النبات.'] };
  else water = { status: 'optimal', when: 'الصباح الباكر (6:00 – 9:00)', headline: 'الأجواء مناسبة للري الصباحي المنتظم', reasons: ['افحص رطوبة التربة على عمق 10 سم قبل التشغيل.'] };

  // The first calm, dry, mild hour in the morning or late afternoon, with no rain in the four hours after.
  let spray = null;
  for (let i = 0; i < Math.min(AHEAD, hours.length - 4); i++) {
    const h = hours[i], hr = hourOf(h.time);
    if (h.time < now) continue; // the hour already under way
    const windOk = sys === 'greenhouse' ? h.wind <= 26 : h.wind <= 12 && h.gust <= 18;
    if (((hr >= 6 && hr <= 10) || (hr >= 16 && hr <= 18)) && windOk && hours.slice(i, i + 5).every((s) => s.precip < 0.3 && s.prob < 50) && h.temp >= 11 && h.temp <= 26) { spray = h; break; }
  }
  let sprayOp;
  const wetSpray = heavy || raining || rain24 >= 1;
  if (wind || wetSpray) sprayOp = {
    status: 'postpone',
    when: spray ? `أقرب وقت مناسب: ${at(spray.time, now)}` : 'لا وقت مناسب خلال اليوم والنصف القادمين: رياح أو مطر في أغلب الساعات',
    headline: wind && wetSpray ? 'الريح تبعثر الرذاذ والمطر يغسل المحلول' : wetSpray ? 'المطر يغسل محلول الرش ويهدر تكلفته' : 'الرياح الشديدة تبعثر الرذاذ', reasons: ['يلزم 6 ساعات جفاف على الأقل بعد الرش، ورياح أقل من 12 كم/س.'] };
  else if (frost || minT <= 3) sprayOp = { status: 'caution', when: 'منتصف النهار الدافئ (10:00 – 2:30)', headline: 'لا ترشّ عصراً أو مساءً حتى لا يتجمّد البلل على الأوراق', reasons: ['احرص على جفاف الأوراق تماماً قبل المساء.'] };
  else if (heat) sprayOp = { status: 'caution', when: 'فجراً (5:30 – 8:00) أو بعد الغروب', headline: 'لا ترشّ بين 10 صباحاً و5 عصراً لتفادي حرق الأوراق', reasons: ['الرش فوق 28° يتبخّر سريعاً وقد يحرق الأوراق الغضّة.'] };
  else if (spray) sprayOp = { status: 'optimal', when: `${at(spray.time, now)}: رياح هادئة ولا مطر بعده`, headline: 'توقيت مناسب للرش الوقائي', reasons: ['يثبت المحلول على الأوراق دون تطاير أو غسل بالمطر.'] };
  else sprayOp = { status: 'caution', when: 'لا وقت هادئ وجافّ تماماً في اليوم والنصف القادمين', headline: 'رياح أو رطوبة أو برد في أغلب الساعات', reasons: ['إن اضطررت، فاختر أهدأ ساعة صباحية.'] };

  let feed;
  if (heavy || raining || rain24 >= 4 || past24 >= 10) feed = {
    status: 'postpone', when: dryAt ? `ابتداءً من ${dryAt}، حين تصبح التربة رطبة غير مشبعة` : 'بعد توقف المطر بيوم، حين تستقرّ رطوبة التربة',
    headline: rain24 >= 4 || raining ? 'المطر يغسل السماد (خاصة النيتروجين) بعيداً عن الجذور' : 'التربة مشبعة بالماء ولا تمتصّ الجذور السماد جيداً',
    reasons: ['التسميد مع الري يحتاج رية، والأرض لا تحتاجها الآن.'],
  };
  else if (rain24 >= 1) feed = { status: 'caution', when: 'السماد الحبيبي نثراً قبل المطر الخفيف مقبول، وأجّل التسميد مع الري', headline: `مطر خفيف متوقع (نحو ${fmtMm(rain24)} ملم)`, reasons: ['المطر الخفيف يذيب السماد الحبيبي، أما الغزير فيغسله.'] };
  else if (frost) feed = { status: 'caution', when: 'البوتاسيوم والأحماض الأمينية صباحاً، وتجنّب اليوريا الآن', headline: 'النيتروجين يدفع نموات طرية يضرّها الصقيع', reasons: ['البوتاسيوم قبل موجات البرد يقوّي النبات.'] };
  else if (heat) feed = { status: 'caution', when: 'مع رية الفجر، بنصف الجرعة المعتادة', headline: 'خفّف تركيز السماد في الحر لمنع ملوحة الجذور', reasons: ['اغسل الخطوط بماء نقي في آخر 10 دقائق من الري.'] };
  else feed = { status: 'optimal', when: 'مع رية الصباح (6:30 – 9:00)', headline: 'الحرارة والرطوبة مناسبتان لامتصاص السماد', reasons: ['أضف السماد في الثلث الأوسط من زمن الرية ثم اغسل بماء نظيف.'] };

  const PILL = { optimal: 'مناسب', caution: 'بحذر', postpone: 'أجّل' };
  return [['water', 'الري', water], ['spray', 'الرش', sprayOp], ['feed', 'التسميد', feed]]
    .map(([key, title, o]) => ({ key, title, ...o, pill: PILL[o.status] }));
}

// ---------------------------------------------------------------- the farm

/**
 * @param {{now: string, hours: object[]}} fc  from parseFarmHours
 * @param {{name?: string, topo: string, crops: {crop: string, system: string}[]}} farm
 */
/** The farm's hours brought to its own height (the forecast is for a point about a kilometre off). */
export function atHeight(fc, elevation) {
  if (elevation == null || fc?.elevation == null || Math.abs(elevation - fc.elevation) < 15) return fc;
  const k = -0.0065 * (elevation - fc.elevation);
  return { ...fc, elevation, hours: fc.hours.map((h) => ({ ...h, temp: h.temp == null ? h.temp : Math.round((h.temp + k) * 10) / 10 })) };
}

/**
 * The rain the IMS stations near a farm measured: the middle of the readings within 15 km
 * (two at least), when the readings are less than three hours old. Null otherwise.
 */
export function nearbyRain(obs, lat, lon, nowMs = Date.now()) {
  const d = obs?.data ?? obs;
  if (!d?.time || nowMs - Date.parse(d.time) > 3 * 3600_000) return null;
  const km = (s) => Math.hypot((s.lat - lat) * 111, (s.lon - lon) * 111 * Math.cos((lat * Math.PI) / 180));
  const near = (d.stations ?? []).filter((s) => s.rain24h != null && km(s) <= 15);
  if (near.length < 2) return null;
  const mid = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
  return { rain24h: mid(near.map((s) => s.rain24h)), rain1h: mid(near.map((s) => s.rain1h)), stations: near.length };
}

/**
 * @param spell the latest rain spell at the place from the reporters' stations ({mm, from, to, station}),
 *   when it ended within the week: the models miss much of the hills' rain.
 */
export function assess(fc, farm, observed = null, spell = null) {
  const now = fc.now || fc.hours[0]?.time || '';
  const hours = fc.hours.slice(0, AHEAD);
  const topoId = farm.topo, topo = TOPO.get(topoId);
  const place = farm.name || 'أرضك';
  if (!hours.length) throw new Error('no forecast hours');

  const found = new Set();
  const rain24 = hours.slice(0, 24).reduce((s, h) => s + h.precip, 0);
  // Rain already fallen and falling now: the nearest stations' readings when there are any, else the model's.
  const stationRain = observed?.rain24h != null;
  const wet = {
    past24: stationRain ? observed.rain24h : (fc.rainPast24 ?? 0),
    raining: (stationRain ? (observed.rain1h ?? 0) >= 0.3 : false) || (fc.rainNow ?? 0) >= 0.2 || (hours[0]?.precip ?? 0) >= 0.3,
    fromStations: stationRain,
    week: fc.rainWeek ?? 0, weekTotal: fc.rainWeekTotal ?? 0, soil: fc.soil ?? null,
  };
  const today = now.slice(0, 10);
  const ago = spell ? Math.round((Date.parse(today) - Date.parse(spell.to ?? spell.from)) / 864e5) : null;
  if (spell && ago != null && ago >= 0 && ago <= (spell.mm >= 30 ? 10 : 7)) {
    wet.spell = { ...spell, ago };
    wet.weekTotal = Math.max(wet.weekTotal, spell.mm);
    wet.week = Math.max(wet.week, spell.mm * 0.8 ** ago);
  }
  const lastWet = [...hours].reverse().find((h) => h.precip >= 0.3);
  wet.lastRain = lastWet?.time ?? (wet.raining || wet.past24 >= 2 ? now : null);
  const maxRainHour = Math.max(...hours.map((h) => h.precip));
  let frostFrom = null, frostTo = null, frostMin = null, windyFrost = false;
  let gustMax = 0, heatPeak = null, windFrom = null, windTo = null, windPeak = null;

  const crops = farm.crops.map(({ crop, system }) => {
    const def = CROPS.get(crop), sys = SYSTEMS.get(system);
    const temps = hours.map((h) => plantTemp(h, topoId, system));
    const low = Math.min(...temps);
    let frost = false, heat = false, wind = false;
    temps.forEach((t, i) => {
      const h = hours[i];
      if (t <= def.criticalTempC) {
        frost = true;
        if (!frostFrom || h.time < frostFrom) frostFrom = h.time;
        if (!frostTo || h.time > frostTo) frostTo = h.time;
        if (h.wind >= 13) windyFrost = true;
      }
      if (h.temp + (system === 'greenhouse' && h.cloud < 45 ? 4.5 : 0) >= heatLimit(def.category, system)) {
        heat = true;
        if (!heatPeak || h.temp > heatPeak.temp) heatPeak = h;
      }
      const g = gustAt(h, topoId);
      if (g >= WIND_LIMIT[system]) {
        wind = true;
        if (g > gustMax) { gustMax = g; windPeak = h.time; }
        if (!windFrom || h.time < windFrom) windFrom = h.time;
        if (!windTo || h.time > windTo) windTo = h.time;
      }
    });
    if (frost) { found.add('frost'); frostMin = frostMin === null ? low : Math.min(frostMin, low); }
    if (heat) found.add('heat');
    if (wind) found.add('wind');
    const rain = rain24 >= rainLimit(topoId, system) || maxRainHour >= 9;
    if (rain) found.add('rain');
    const threat = frost ? 'frost' : wind ? 'wind' : rain ? 'rain' : heat ? 'heat' : null;
    let steps = null, note = null, state = threat ? 'risk' : 'safe';
    if (threat === 'frost') {
      steps = [...def.stepsBySystem[system]];
      if (windyFrost) steps[2] = system === 'greenhouse' || system === 'low_tunnel'
        ? 'شدّ أوتاد النايلون وأغلق الجهة الشرقية والشمالية بقوة لأن الريح الباردة تضاعف فقدان الدفء.'
        : 'ثبّت الشوادر بالحجارة والتراب من جهة الريح حتى لا يخلع الهواء البارد الغطاء.';
    } else if (threat) steps = hazardSteps(threat, def.name, system, topoId);
    else if (low <= def.criticalTempC + WATCH_MARGIN) {
      state = 'watch';
      note = `قد تقترب الحرارة عند النبات من حدّه (${fmt(def.criticalTempC)}°)، فتصل نحو ${fmt(low)}°. جهّز الأغطية وراقب الليل.`;
    }
    return { crop, name: def.name, system, systemLabel: sys.shortLabel, limit: def.criticalTempC, low: Math.round(low * 10) / 10, state, threat, steps, note };
  });

  const hazards = [];
  if (found.has('frost')) {
    const night = nightName(frostFrom, now);
    hazards.push({
      type: 'frost', level: 'high', title: `صقيع ${night} على أرضك`,
      text: `من نحو ${hourLabel(frostFrom)} حتى ${hourLabel(addHour(frostTo))}. أدنى حرارة متوقعة عند النبات ${fmt(frostMin)}°${windyFrost ? '، مع ريح باردة تزيد التبريد' : ''}.`,
      from: frostFrom, to: frostTo,
    });
  }
  const rainSpan = rainWindow(hours, now);
  if (found.has('rain')) hazards.push({ type: 'rain', level: 'high', title: 'أمطار غزيرة على أرضك', text: `نحو ${Math.round(rain24)} ملم خلال 24 ساعة${rainSpan ? `، ${rainSpan}` : ''}. جهّز المصارف${topoId === 'valley' ? '، فأرضك منخفضة تجمع السيول' : ''}.` });
  if (found.has('wind')) {
    const span = windFrom === windTo ? `نحو ${at(windFrom, now)}` : `من ${at(windFrom, now)} حتى ${until(windTo, now)}`;
    hazards.push({
      type: 'wind', level: 'high', title: 'رياح شديدة على أرضك',
      text: `${span}، وأقوى الهبّات نحو ${Math.round(gustMax)} كم/س ${at(windPeak, now)}${topoId === 'peak' ? '، وأرضك على قمة مكشوفة' : ''}. تضرّ البلاستيك والغراس وتمنع الرش.`,
      from: windFrom, to: windTo,
    });
  }
  if (found.has('heat')) hazards.push({ type: 'heat', level: 'warn', title: 'حرّ شديد على محاصيلك', text: `ذروة الحرارة نحو ${Math.round(heatPeak.temp)}° ${at(heatPeak.time, now)}، مع تبخّر عالٍ وإجهاد للأزهار.` });

  // Rainy weather that is not heavy enough to be a danger still changes the field work.
  if (!found.has('rain') && (wet.raining || wet.past24 + rain24 >= 3)) {
    const fell = wet.spell && wet.spell.ago <= 1 && wet.spell.mm > wet.past24
      ? `سقط نحو ${Math.round(wet.spell.mm)} ملم منذ بداية المنخفض${wet.spell.station ? ` (محطة ${wet.spell.station})` : ''}`
      : wet.past24 >= 0.5 ? `سقط نحو ${fmtMm(wet.past24)} ملم خلال 24 ساعة الماضية${wet.fromStations ? ' (بحسب أقرب محطات الرصد)' : ''}` : null;
    const coming = rain24 >= 0.5 ? `ويُتوقع نحو ${fmtMm(rain24)} ملم${rainSpan ? ` ${rainSpan}` : ' خلال 24 ساعة'}` : 'ولا مطر يُذكر في الساعات القادمة';
    hazards.push({ type: 'rain', level: 'warn', title: wet.raining ? 'تمطر الآن على أرضك' : 'أجواء ماطرة على أرضك', text: `${[fell, coming].filter(Boolean).join('، ')}. لا حاجة للري، وأجّل الرش والتسميد.` });
  }

  // The night's curve of the plant temperature for the most sensitive crop at risk (or watched).
  let curve = null;
  const lead = crops.filter((c) => c.state !== 'safe').sort((a, b) => (a.low - a.limit) - (b.low - b.limit))[0];
  if (lead && (lead.state === 'watch' || lead.threat === 'frost')) {
    // The night of the first frost, or else of the coldest hour for that crop.
    const temps = hours.map((h) => plantTemp(h, topoId, lead.system));
    const night = nightOf(frostFrom ?? hours[temps.indexOf(Math.min(...temps))].time);
    const pts = hours.filter((h) => `${night}T18` <= h.time.slice(0, 13) && h.time.slice(0, 13) <= `${addDays(night, 1)}T09`);
    curve = { crop: lead.name, limit: lead.limit, points: pts.map((h) => ({ t: h.time.slice(11, 16), c: Math.round(plantTemp(h, topoId, lead.system) * 10) / 10 })) };
  }

  // The notification: the first hazard, once per hazard and night / day.
  let notify = null;
  // Rainy weather that is no danger does not send a notification.
  const first = hazards.find((h) => !(h.type === 'rain' && h.level === 'warn'));
  if (first) {
    const hit = crops.find((c) => c.threat === first.type) ?? crops.find((c) => c.threat);
    const def = CROPS.get(hit.crop);
    const icon = { frost: '❄️', rain: '🌧️', wind: '💨', heat: '🔥' }[first.type];
    const body = first.type === 'frost'
      ? `${hit.name} (${hit.systemLabel}) مهدَّد من الساعة ${hourLabel(frostFrom)}. ${def.smsActionBySystem[hit.system].replace(/^يرجى /, '')}`
      : `${first.text} ${hazardAction(first.type, hit.name, hit.system)}`;
    const when = first.type === 'frost' ? nightOf(frostFrom) : now.slice(0, 10);
    notify = { key: `farm_${first.type}_${when}`, type: first.type, title: `${icon} ${first.title.replace('على أرضك', `على أرضك في ${place}`).replace('على محاصيلك', `على محاصيلك في ${place}`)}`, body };
  }

  return {
    checkedAt: now,
    topo: { id: topoId, label: topo.label },
    elevation: fc.elevation,
    status: hazards.length ? 'alert' : 'safe',
    hazards,
    curve,
    crops,
    work: fieldWork(hours, now, farm.crops[0]?.system ?? 'open_field', found, topoId, wet),
    rain: { past24: Math.round(wet.past24 * 10) / 10, next24: Math.round(rain24 * 10) / 10, raining: wet.raining, fromStations: wet.fromStations, spell: wet.spell ? { mm: Math.round(wet.spell.mm), from: wet.spell.from, to: wet.spell.to } : null },
    notify,
  };
}

/** One decimal; below zero with a true minus kept left-to-right inside Arabic text («‎−1.5»). */
const fmt = (v) => { const r = Math.round(v * 10) / 10; return r < 0 ? `\u200E\u2212${-r}` : String(r); };
const fmtMm = (v) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
/** "2026-12-05T00:00" + n hours, as a local "YYYY-MM-DDTHH:00". */
const addHours = (t, n) => new Date(Date.parse(`${t.slice(0, 13)}:00:00Z`) + n * 3600_000).toISOString().slice(0, 13) + ':00';
/** When the coming rain falls: "من اليوم 2:00 فجراً حتى غداً 6:00 صباحاً". */
function rainWindow(hours, now) {
  const wet = hours.filter((h) => h.precip >= 0.3);
  if (!wet.length) return null;
  const a = wet[0].time, b = wet.at(-1).time;
  return a === b ? `نحو ${at(a, now)}` : `من ${at(a, now)} حتى ${until(b, now)}`;
}
const addHour = (t) => {
  const d = new Date(Date.parse(`${t.slice(0, 13)}:00:00Z`) + 3600_000).toISOString();
  return `${d.slice(0, 13)}:00`;
};

/** "cucumber.greenhouse,potato.open_field" → [{crop, system}], unknown or repeated ones dropped. */
export function parseCrops(s) {
  const seen = new Set();
  return String(s ?? '').split(',').slice(0, 12).map((x) => {
    const [crop, system] = x.split('.');
    return { crop, system };
  }).filter((c) => isCrop(c.crop) && isSystem(c.system) && !seen.has(`${c.crop}.${c.system}`) && seen.add(`${c.crop}.${c.system}`));
}

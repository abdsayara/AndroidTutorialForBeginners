package ps.weather.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.Forecast
import ps.weather.data.HourPoint
import ps.weather.data.ImsWindow
import ps.weather.data.AirHour
import ps.weather.data.AirInfo
import ps.weather.data.Prefs
import ps.weather.ui.components.SectionCard
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import java.time.LocalDateTime

// «أنشطتي» and «صحتي»: how suited each part of a day is to everyday outdoor activities, from the forecast
// hours (corrected by the models' majority and the radar) and the IMS models' 6-hour rain windows.
// The same rules as the website's (public/activities.js): keep the two in step.

private data class Period(val label: String, val from: Int, val to: Int)

private val PERIODS = listOf(
    Period("صباحاً", 6, 11), Period("ظهراً", 11, 14), Period("عصراً", 14, 17), Period("مساءً", 17, 20), Period("ليلاً", 20, 24),
)
private val LEVELS = listOf("غير مناسب", "مقبول", "جيد", "ممتاز")
private val RISKS = listOf("منخفض", "متوسط", "مرتفع", "مرتفع جداً")

private class Stretch(
    val temp: Double, val tMax: Double, val tMin: Double, val feelsMax: Double, val feelsMin: Double,
    val wind: Double, val humidity: Double?, val humidityMin: Double?, val uv: Double, val visibility: Double?, val fog: Boolean,
    val dust: Double, val pm10: Double, val pressureDrop: Double, val swing: Double,
    val day: Boolean, val storm: Boolean, val wet: Boolean, val maybe: Boolean,
)

private class Source(val hours: List<HourPoint>, val windows: List<ImsWindow>, val air: List<AirHour>)

private fun stretch(src: Source, from: LocalDateTime, to: LocalDateTime): Stretch? {
    val hs = src.hours.filter { !it.time.isBefore(from) && it.time.isBefore(to) }
    if (hs.isEmpty()) return null
    val ws = src.windows.filter { it.start.isBefore(to) && it.end.isAfter(from) }
    val air = src.air.filter { !it.time.isBefore(from) && it.time.isBefore(to) }
    val prob = hs.maxOf { it.precipProb }
    val rain = hs.sumOf { it.precip }
    val hum = hs.mapNotNull { it.humidity }
    val feels = hs.map { it.feels ?: it.temp }
    val last = hs.last()
    val before = src.hours.firstOrNull { it.time == last.time.minusHours(24) }?.pressure
    val dayTemps = src.hours.filter { it.time.toLocalDate() == from.toLocalDate() }.map { it.temp }
    val vis = hs.mapNotNull { it.visibility }
    return Stretch(
        temp = hs.map { it.temp }.average(), tMax = hs.maxOf { it.temp }, tMin = hs.minOf { it.temp },
        feelsMax = feels.max(), feelsMin = feels.min(),
        wind = hs.maxOf { it.wind },
        humidity = if (hum.isEmpty()) null else hum.average(), humidityMin = hum.minOrNull(),
        uv = hs.mapNotNull { it.uv }.maxOrNull() ?: 0.0,
        visibility = vis.minOrNull(),
        fog = hs.any { it.code == 45 || it.code == 48 || (it.visibility != null && it.visibility < 1000) },
        dust = air.mapNotNull { it.dust }.maxOrNull() ?: 0.0,
        pm10 = air.mapNotNull { it.pm10 }.maxOrNull() ?: 0.0,
        pressureDrop = if (last.pressure != null && before != null) before - last.pressure else 0.0,
        swing = if (dayTemps.isEmpty()) 0.0 else dayTemps.max() - dayTemps.min(),
        day = hs.any { it.isDay },
        storm = hs.any { it.code >= 95 },
        wet = prob >= 50 || rain >= 0.3 || hs.any { it.code >= 51 && it.precipProb >= 40 } || ws.any { it.wet * 2 > it.of },
        maybe = prob >= 30 || ws.any { it.wet > 0 },
    )
}

private typealias R = Pair<Int, String>

/** What stops any time outside, before each activity's own needs. */
private fun common(p: Stretch, light: Boolean = false): R? = when {
    p.storm -> 0 to "عواصف رعدية"
    p.dust >= 300 -> 0 to "غبار كثيف"
    p.feelsMax >= 40 -> 0 to "حر شديد"
    light && p.visibility != null && p.visibility < 200 -> 0 to "ضباب كثيف وانعدام الرؤية"
    else -> null
}

/** Things that lower an otherwise good time; the lowest wins. */
private fun caps(p: Stretch, exertion: Boolean = false, light: Boolean = false, long: Boolean = false, sun: Boolean = true): List<R> = buildList {
    if (p.dust >= 100) add(1 to "غبار في الأجواء")
    if (exertion && p.feelsMax >= 34) add(1 to "حار، اشرب الماء وتجنّب المجهود")
    if (light && p.fog) add(1 to "ضباب وضعف الرؤية")
    if (sun && long && p.day && p.uv >= 8) add(2 to "أشعة شمس قوية، احمِ نفسك")
    if (exertion && p.dust >= 50 && p.dust < 100) add(2 to "غبار خفيف")
}

private fun lowest(base: R, cs: List<R>): R = cs.fold(base) { a, c -> if (c.first < a.first) c else a }

private typealias Rule = (p: Stretch, ahead: Stretch?) -> R

private val RULES: Map<String, Rule> = mapOf(
    "car" to { p, ahead ->
        common(p) ?: when {
            p.wet -> 0 to "أمطار في هذا الوقت"
            ahead?.wet == true -> 0 to "أمطار متوقعة خلال يومين، ستتّسخ السيارة"
            p.dust >= 100 || (ahead?.dust ?: 0.0) >= 100 -> 0 to "غبار سيُعيد اتّساخ السيارة"
            else -> {
                var r: R = if (ahead?.maybe == true) 2 to "احتمال أمطار خلال يومين" else 3 to "لا أمطار ولا غبار خلال يومين"
                if (p.feelsMax >= 33) r = lowest(r, listOf(2 to "الحر يجفّف الصابون بسرعة ويترك بقعاً"))
                if (p.tMin < 4) r = lowest(r, listOf(1 to "برد شديد"))
                if (!p.day) r = lowest(r, listOf(1 to "الإضاءة ضعيفة ليلاً"))
                lowest(r, caps(p, sun = false))
            }
        }
    },
    "laundry" to { p, _ ->
        val h = p.humidity ?: 70.0
        common(p) ?: when {
            p.wet -> 0 to "أمطار"
            p.dust >= 100 -> 0 to "الغبار يتّسخ الغسيل"
            p.wind >= 45 -> 1 to "رياح قوية"
            p.fog -> 1 to "ضباب ورطوبة، لا يجفّ"
            !p.day -> 1 to "يجفّ ببطء ليلاً"
            p.maybe -> 1 to "احتمال أمطار"
            h < 60 && (p.temp >= 18 || p.wind >= 10) -> lowest(3 to "هواء جاف ونسيم", if (p.dust >= 50) listOf(2 to "غبار خفيف") else emptyList())
            h < 75 && p.temp >= 10 -> 2 to "يجفّ في وقت معتدل"
            else -> 1 to "رطوبة عالية، يجفّ ببطء"
        }
    },
    "sport" to { p, _ ->
        common(p) ?: when {
            p.wet -> 0 to "أمطار"
            p.wind >= 40 -> 0 to "رياح قوية"
            else -> lowest(
                when {
                    p.feelsMin < 3 -> 1 to "برد شديد"
                    p.wind >= 25 -> 1 to "رياح نشطة"
                    p.maybe -> 2 to "احتمال زخات"
                    p.feelsMax <= 26 && p.feelsMin >= 8 && p.wind < 20 -> 3 to "جو معتدل"
                    else -> 2 to "مناسب"
                },
                caps(p, exertion = true, long = true),
            )
        }
    },
    "sitting" to { p, _ ->
        common(p) ?: when {
            p.wet -> 0 to "أمطار"
            p.wind >= 35 -> 0 to "رياح قوية"
            p.feelsMin < 8 -> 0 to "بارد"
            else -> lowest(
                when {
                    p.feelsMin < 14 -> 1 to "بارد قليلاً، خذ معطفاً"
                    p.feelsMax > 34 -> 1 to "حار"
                    p.maybe -> 1 to "احتمال أمطار"
                    p.feelsMax <= 30 && p.wind < 20 && (p.humidity ?: 50.0) < 85 -> 3 to "جو لطيف"
                    else -> 2 to "مناسب"
                },
                caps(p),
            )
        }
    },
    "cycling" to { p, _ ->
        common(p, light = true) ?: when {
            p.wet -> 0 to "أمطار والطرق زلقة"
            p.wind >= 35 -> 0 to "رياح قوية"
            else -> lowest(
                when {
                    p.wind >= 22 -> 1 to "رياح نشطة"
                    p.feelsMin < 5 -> 1 to "برد شديد"
                    !p.day -> 1 to "الإضاءة ضعيفة ليلاً"
                    p.maybe -> 2 to "احتمال زخات"
                    p.feelsMax <= 28 && p.feelsMin >= 10 && p.wind < 15 -> 3 to "جو معتدل ورياح خفيفة"
                    else -> 2 to "مناسب"
                },
                caps(p, exertion = true, light = true, long = true),
            )
        }
    },
    "outing" to { p, _ ->
        common(p, light = true) ?: when {
            p.wet -> 0 to "أمطار وخطر السيول في الأودية"
            p.wind >= 40 -> 0 to "رياح قوية"
            else -> lowest(
                when {
                    !p.day -> 1 to "الإضاءة ضعيفة ليلاً"
                    p.maybe -> 1 to "احتمال أمطار"
                    p.feelsMin < 8 -> 1 to "بارد"
                    p.feelsMax <= 28 && p.feelsMin >= 12 && p.wind < 25 -> 3 to "جو مناسب للتنزه"
                    else -> 2 to "مناسب"
                },
                caps(p, light = true, long = true),
            )
        }
    },
    "swim" to { p, _ ->
        common(p) ?: when {
            p.wet -> 0 to "أمطار"
            p.tMax < 24 -> 0 to "الجو بارد للسباحة"
            p.wind >= 30 -> 0 to "رياح وأمواج"
            else -> lowest(
                when {
                    !p.day -> 1 to "ليلاً"
                    p.tMax >= 28 && p.wind < 20 -> 3 to "جو حار ورياح خفيفة"
                    else -> 2 to "مناسب"
                },
                caps(p, long = true),
            )
        }
    },
    "field" to { p, _ ->
        common(p) ?: when {
            p.wet -> 0 to "أمطار"
            p.wind >= 40 -> 0 to "رياح قوية"
            else -> lowest(
                when {
                    !p.day -> 1 to "ليلاً"
                    p.feelsMin < 3 -> 1 to "برد شديد"
                    p.maybe -> 2 to "احتمال أمطار"
                    p.feelsMax <= 30 && p.wind < 25 -> 3 to "جو مناسب"
                    else -> 2 to "مناسب"
                },
                caps(p, exertion = true, long = true),
            )
        }
    },
)

/** The highest reason wins; none, low risk. */
private fun top(vararg xs: R?): R = xs.filterNotNull().fold(0 to "لا تأثير يُذكر") { a, x -> if (x.first > a.first) x else a }
private fun R.given(b: Boolean): R? = if (b) this else null

private val HEALTH_RULES: Map<String, (Stretch) -> R> = mapOf(
    "asthma" to { p ->
        top(
            (3 to "غبار كثيف، ابقَ في الداخل").given(p.dust >= 300 || p.pm10 >= 300),
            (2 to "غبار في الأجواء، تجنّب المجهود في الخارج").given(p.dust >= 100 || p.pm10 >= 150),
            (1 to "غبار خفيف").given(p.dust >= 50 || p.pm10 >= 75),
            (1 to "هواء بارد قد يهيّج الصدر").given(p.feelsMin < 5),
            (1 to "ضباب ورطوبة عالية").given(p.fog),
            (2 to "عواصف رعدية قد تهيّج الربو").given(p.storm),
        )
    },
    "cold" to { p ->
        top(
            (3 to "برد قارس").given(p.feelsMin <= -2),
            (2 to "برد، تدفّأ جيداً").given(p.feelsMin <= 4),
            (2 to "برد ورطوبة").given(p.feelsMin <= 10 && (p.humidity ?: 0.0) >= 85),
            (2 to "فرق كبير بين حرارة النهار والليل").given(p.swing >= 13),
            (1 to "جو بارد").given(p.feelsMin <= 10),
            (1 to "تقلّب في الحرارة خلال اليوم").given(p.swing >= 10),
        )
    },
    "heat" to { p ->
        top(
            (3 to "حر شديد، خطر ضربة الشمس").given(p.feelsMax >= 41),
            (2 to "حار جداً، اشرب الماء وتجنّب الشمس").given(p.feelsMax >= 36),
            (1 to "حار").given(p.feelsMax >= 32),
        )
    },
    "sun" to { p ->
        if (!p.day) 0 to "لا شمس" else top(
            (3 to "أشعة فوق بنفسجية ${if (p.uv >= 11) "شديدة جداً" else "عالية جداً"}").given(p.uv >= 8),
            (2 to "أشعة عالية، استعمل واقي الشمس").given(p.uv >= 6),
            (1 to "أشعة متوسطة").given(p.uv >= 3),
        )
    },
    "joints" to { p ->
        top(
            (2 to "برد ورطوبة").given(p.feelsMin <= 8 && (p.humidity ?: 0.0) >= 80),
            (2 to "انخفاض في الضغط الجوي").given(p.pressureDrop >= 6),
            (1 to "برد").given(p.feelsMin <= 6),
            (1 to "تراجع في الضغط الجوي").given(p.pressureDrop >= 3),
            (1 to "رطوبة عالية").given((p.humidity ?: 0.0) >= 90),
        )
    },
    "skin" to { p ->
        top(
            (3 to "هواء جاف جداً").given(p.humidityMin != null && p.humidityMin < 20),
            (2 to "هواء جاف، رطّب بشرتك").given(p.humidityMin != null && p.humidityMin < 30),
            (2 to "رياح باردة").given(p.wind >= 30 && p.feelsMin < 12),
            (1 to "برد").given(p.feelsMin < 8),
            (1 to "غبار").given(p.dust >= 100),
        )
    },
)

private val ACTIVITIES = listOf(
    "car" to "غسيل السيارة", "laundry" to "نشر الغسيل", "sport" to "الرياضة الخارجية", "sitting" to "الجلسات الخارجية",
    "outing" to "الرحلات والتنزه", "cycling" to "ركوب الدراجات", "field" to "العمل في الأرض", "swim" to "السباحة والبحر",
)
private val HEALTH = listOf(
    "asthma" to "الربو والحساسية", "cold" to "نزلات البرد", "heat" to "الإجهاد الحراري",
    "sun" to "حروق الشمس", "joints" to "آلام المفاصل", "skin" to "جفاف البشرة",
)

private data class PeriodRating(val label: String, val past: Boolean, val level: Int?, val why: String)

private fun ratingDay(src: Source, kind: String, date: LocalDate, now: LocalDateTime?): List<PeriodRating> {
    val health = HEALTH_RULES[kind]
    return PERIODS.map { p ->
        val from = date.atTime(p.from, 0)
        val to = date.atStartOfDay().plusHours(p.to.toLong())
        val past = now != null && !to.isAfter(now)
        val s = stretch(src, from, to) ?: return@map PeriodRating(p.label, past, null, "")
        val (level, why) = if (health != null) health(s) else {
            val ahead = if (kind == "car") stretch(src, from, from.plusHours(48)) else null
            RULES.getValue(kind)(s, ahead)
        }
        PeriodRating(p.label, past, level, why)
    }
}

private fun ratingLine(periods: List<PeriodRating>, health: Boolean): String {
    val open = periods.filter { !it.past && it.level != null }
    if (open.isEmpty()) return ""
    if (health) {
        val worst = open.maxOf { it.level!! }
        if (worst == 0) return "لا تأثير يُذكر للطقس"
        val at = open.filter { it.level == worst }
        return "${RISKS[worst]} ${at.joinToString("، ") { it.label }} — ${at.first().why}"
    }
    val best = open.maxOf { it.level!! }
    if (best == 0) return "لا يُنصح: ${open.first { it.level == 0 }.why}"
    val top = open.filter { it.level == best }
    return "${if (best >= 2) "أنسب وقت" else "أفضل المتاح"}: ${top.joinToString("، ") { it.label }} — ${top.first().why}"
}

private val LEVEL_COLORS = listOf(
    Color(0xFFFF6E60).copy(alpha = 0.26f) to Color(0xFFFF6E60),
    Color(0xFFFFC44D).copy(alpha = 0.26f) to Color(0xFFE0A100),
    Color(0xFF3FCF8A).copy(alpha = 0.28f) to Color(0xFF3FCF8A),
    Color(0xFF3FCF8A) to Color(0xFF0B3B24),
)
private val LEVEL_MARKS = listOf("✕", "!", "✓", "✓")

// Health risks read the other way round: low is green, very high strong red.
private val RISK_COLORS = listOf(LEVEL_COLORS[3], LEVEL_COLORS[1], LEVEL_COLORS[0], Color(0xFFFF6E60) to Color(0xFF3B0B06))
private val RISK_MARKS = listOf("✓", "!", "!", "✕")

@Composable
private fun Seg(options: List<Pair<Boolean, String>>, selected: Boolean, onPick: (Boolean) -> Unit) {
    Row(Modifier.clip(RoundedCornerShape(12.dp)).background(Pw.Line).padding(3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        options.forEach { (t, label) ->
            Text(
                label, fontSize = 13.sp, fontWeight = if (t == selected) FontWeight.SemiBold else FontWeight.Normal,
                modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(if (t == selected) Pw.Card else Color.Transparent)
                    .clickable(role = Role.Tab) { onPick(t) }.padding(horizontal = 12.dp, vertical = 5.dp),
            )
        }
    }
}

/** «أنشطتي» and «صحتي»: the chosen activity or health index over the day's five parts, today or tomorrow. */
@Composable
fun ActivitiesCard(fc: Forecast, air: AirInfo?, prefs: Prefs, now: LocalDateTime) {
    var health by remember { mutableStateOf(prefs.lifeHealth) }
    var activity by remember { mutableStateOf(prefs.activity.takeIf { k -> ACTIVITIES.any { it.first == k } } ?: "car") }
    var healthKind by remember { mutableStateOf(prefs.healthKind.takeIf { k -> HEALTH.any { it.first == k } } ?: "asthma") }
    var tomorrow by remember { mutableStateOf(false) }
    val date = fc.days.getOrNull(if (tomorrow) 1 else 0)?.date ?: return
    val kind = if (health) healthKind else activity
    val periods = ratingDay(Source(fc.hours, fc.imsWindows, air?.hourly.orEmpty()), kind, date, if (tomorrow) null else now)
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Seg(listOf(false to "أنشطتي", true to "صحتي"), health) { health = it; prefs.lifeHealth = it }
            Box(Modifier.weight(1f))
            Seg(listOf(false to "اليوم", true to "غداً"), tomorrow) { tomorrow = it }
        }
        // The chosen chip is brought into sight when the card opens and when the tab changes.
        val list = if (health) HEALTH else ACTIVITIES
        val chips = androidx.compose.foundation.lazy.rememberLazyListState()
        androidx.compose.runtime.LaunchedEffect(health) {
            val i = list.indexOfFirst { it.first == kind }
            if (i > 0) chips.scrollToItem(i)
        }
        androidx.compose.foundation.lazy.LazyRow(state = chips, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(list.size) { idx -> val (k, name) = list[idx]
                val on = k == kind
                Text(
                    name, fontSize = 13.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (on) Color(0xFF0B3B24) else Color.Unspecified,
                    modifier = Modifier.clip(CircleShape)
                        .then(if (on) Modifier.background(Color(0xFF3FCF8A)) else Modifier.border(1.dp, Pw.Line, CircleShape))
                        .clickable(role = Role.Tab) {
                            if (health) { healthKind = k; prefs.healthKind = k } else { activity = k; prefs.activity = k }
                        }
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
        Row(Modifier.padding(top = 4.dp)) {
            periods.forEach { p ->
                Column(Modifier.weight(1f).alpha(if (p.past) 0.45f else 1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(p.label, fontSize = 12.sp, color = Pw.Muted)
                    val lv = p.level?.takeIf { !p.past }
                    val (bg, fg) = lv?.let { (if (health) RISK_COLORS else LEVEL_COLORS)[it] } ?: (Pw.Line to Pw.Muted)
                    Box(Modifier.size(42.dp).clip(CircleShape).background(bg), contentAlignment = Alignment.Center) {
                        Text(lv?.let { (if (health) RISK_MARKS else LEVEL_MARKS)[it] } ?: "–", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = fg)
                    }
                    Text(if (p.past) "مضى" else lv?.let { (if (health) RISKS else LEVELS)[it] } ?: "—", fontSize = 12.sp)
                }
            }
        }
        val line = ratingLine(periods, health)
        if (line.isNotEmpty()) Text(line, fontSize = 13.sp)
        if (health) Text("إرشادات عامة من الطقس، وليست بديلاً عن استشارة الطبيب.", fontSize = 11.sp, color = Pw.Muted)
    }
}

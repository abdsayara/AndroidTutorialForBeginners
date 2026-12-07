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
import ps.weather.data.Prefs
import ps.weather.ui.components.SectionCard
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import java.time.LocalDateTime

// «أنشطتي»: how suited each part of a day is to everyday outdoor activities, from the forecast
// hours (corrected by the models' majority and the radar) and the IMS models' 6-hour rain windows.
// The same rules as the website's (public/activities.js): keep the two in step.

private data class Period(val label: String, val from: Int, val to: Int)

private val PERIODS = listOf(
    Period("صباحاً", 6, 11), Period("ظهراً", 11, 14), Period("عصراً", 14, 17), Period("مساءً", 17, 20), Period("ليلاً", 20, 24),
)
private val LEVELS = listOf("غير مناسب", "مقبول", "جيد", "ممتاز")

private class Stretch(
    val temp: Double, val tMax: Double, val tMin: Double, val wind: Double, val humidity: Double?,
    val day: Boolean, val storm: Boolean, val wet: Boolean, val maybe: Boolean,
)

private fun stretch(hours: List<HourPoint>, windows: List<ImsWindow>, from: LocalDateTime, to: LocalDateTime): Stretch? {
    val hs = hours.filter { !it.time.isBefore(from) && it.time.isBefore(to) }
    if (hs.isEmpty()) return null
    val ws = windows.filter { it.start.isBefore(to) && it.end.isAfter(from) }
    val prob = hs.maxOf { it.precipProb }
    val rain = hs.sumOf { it.precip }
    val hum = hs.mapNotNull { it.humidity }
    return Stretch(
        temp = hs.map { it.temp }.average(),
        tMax = hs.maxOf { it.temp },
        tMin = hs.minOf { it.temp },
        wind = hs.maxOf { it.wind },
        humidity = if (hum.isEmpty()) null else hum.average(),
        day = hs.any { it.isDay },
        storm = hs.any { it.code >= 95 },
        wet = prob >= 50 || rain >= 0.3 || hs.any { it.code >= 51 && it.precipProb >= 40 } || ws.any { it.wet * 2 > it.of },
        maybe = prob >= 30 || ws.any { it.wet > 0 },
    )
}

private typealias Rule = (p: Stretch, ahead: Stretch?) -> Pair<Int, String>

private val RULES: Map<String, Rule> = mapOf(
    "car" to { p, ahead ->
        when {
            p.wet || p.storm -> 0 to "أمطار في هذا الوقت"
            ahead?.wet == true -> 0 to "أمطار متوقعة خلال يومين، ستتّسخ السيارة"
            p.tMin < 4 -> 1 to "برد شديد"
            !p.day -> 1 to "الإضاءة ضعيفة ليلاً"
            ahead?.maybe == true -> 2 to "احتمال أمطار خلال يومين"
            p.tMax >= 33 -> 2 to "الحر يجفّف الصابون بسرعة"
            else -> 3 to "لا أمطار خلال يومين"
        }
    },
    "laundry" to { p, _ ->
        val h = p.humidity ?: 70.0
        when {
            p.wet || p.storm -> 0 to "أمطار"
            p.wind >= 45 -> 1 to "رياح قوية"
            !p.day -> 1 to "يجفّ ببطء ليلاً"
            p.maybe -> 1 to "احتمال أمطار"
            h < 60 && (p.temp >= 18 || p.wind >= 10) -> 3 to "هواء جاف ونسيم"
            h < 75 && p.temp >= 10 -> 2 to "يجفّ في وقت معتدل"
            else -> 1 to "رطوبة عالية، يجفّ ببطء"
        }
    },
    "sport" to { p, _ ->
        when {
            p.storm -> 0 to "عواصف رعدية"
            p.wet -> 0 to "أمطار"
            p.tMax >= 35 -> 0 to "حر شديد"
            p.wind >= 40 -> 0 to "رياح قوية"
            p.tMax >= 30 -> 1 to "حار، اشرب الماء وتجنّب الشمس"
            p.tMin < 3 -> 1 to "برد شديد"
            p.wind >= 25 -> 1 to "رياح نشطة"
            p.maybe -> 2 to "احتمال زخات"
            p.temp in 10.0..26.0 && p.wind < 20 -> 3 to "جو معتدل"
            else -> 2 to "مناسب"
        }
    },
    "sitting" to { p, _ ->
        when {
            p.wet || p.storm -> 0 to "أمطار"
            p.wind >= 35 -> 0 to "رياح قوية"
            p.temp < 10 -> 0 to "بارد"
            p.temp < 15 -> 1 to "بارد قليلاً، خذ معطفاً"
            p.tMax > 34 -> 1 to "حار"
            p.maybe -> 1 to "احتمال أمطار"
            p.temp in 18.0..30.0 && p.wind < 20 -> 3 to "جو لطيف"
            else -> 2 to "مناسب"
        }
    },
    "cycling" to { p, _ ->
        when {
            p.wet || p.storm -> 0 to "أمطار"
            p.wind >= 35 -> 0 to "رياح قوية"
            p.wind >= 22 -> 1 to "رياح نشطة"
            p.tMin < 5 || p.tMax > 34 -> 1 to (if (p.tMax > 34) "حر شديد" else "برد شديد")
            !p.day -> 1 to "الإضاءة ضعيفة ليلاً"
            p.maybe -> 2 to "احتمال زخات"
            p.temp in 12.0..28.0 && p.wind < 15 -> 3 to "جو معتدل ورياح خفيفة"
            else -> 2 to "مناسب"
        }
    },
    "outing" to { p, _ ->
        when {
            p.storm -> 0 to "عواصف رعدية"
            p.wet -> 0 to "أمطار وخطر السيول في الأودية"
            p.wind >= 40 -> 0 to "رياح قوية"
            p.tMax > 35 -> 0 to "حر شديد"
            !p.day -> 1 to "الإضاءة ضعيفة ليلاً"
            p.maybe -> 1 to "احتمال أمطار"
            p.temp in 14.0..28.0 && p.wind < 25 -> 3 to "جو مناسب للتنزه"
            else -> 2 to "مناسب"
        }
    },
    "swim" to { p, _ ->
        when {
            p.wet || p.storm -> 0 to "أمطار"
            p.tMax < 24 -> 0 to "الجو بارد للسباحة"
            p.wind >= 30 -> 0 to "رياح وأمواج"
            !p.day -> 1 to "ليلاً"
            p.tMax >= 28 && p.wind < 20 -> 3 to "جو حار ورياح خفيفة"
            else -> 2 to "مناسب"
        }
    },
    "field" to { p, _ ->
        when {
            p.wet || p.storm -> 0 to "أمطار"
            p.tMax >= 36 -> 0 to "حر شديد"
            p.wind >= 40 -> 0 to "رياح قوية"
            !p.day -> 1 to "ليلاً"
            p.maybe -> 2 to "احتمال أمطار"
            p.tMax in 12.0..32.0 && p.wind < 25 -> 3 to "جو مناسب"
            else -> 2 to "مناسب"
        }
    },
)

private val ACTIVITIES = listOf(
    "car" to "غسيل السيارة", "laundry" to "نشر الغسيل", "sport" to "الرياضة الخارجية", "sitting" to "الجلسات الخارجية",
    "outing" to "الرحلات والتنزه", "cycling" to "ركوب الدراجات", "field" to "العمل في الأرض", "swim" to "السباحة والبحر",
)

private data class PeriodRating(val label: String, val past: Boolean, val level: Int?, val why: String)

private fun activityDay(fc: Forecast, kind: String, date: LocalDate, now: LocalDateTime?): List<PeriodRating> {
    val rule = RULES.getValue(kind)
    return PERIODS.map { p ->
        val from = date.atTime(p.from, 0)
        val to = date.atStartOfDay().plusHours(p.to.toLong())
        val past = now != null && !to.isAfter(now)
        val s = stretch(fc.hours, fc.imsWindows, from, to) ?: return@map PeriodRating(p.label, past, null, "")
        val ahead = if (kind == "car") stretch(fc.hours, fc.imsWindows, from, from.plusHours(48)) else null
        val (level, why) = rule(s, ahead)
        PeriodRating(p.label, past, level, why)
    }
}

private fun activityLine(periods: List<PeriodRating>): String {
    val open = periods.filter { !it.past && it.level != null }
    if (open.isEmpty()) return ""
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

@Composable
fun ActivitiesCard(fc: Forecast, prefs: Prefs, now: LocalDateTime) {
    var kind by remember { mutableStateOf(prefs.activity.takeIf { k -> ACTIVITIES.any { it.first == k } } ?: "car") }
    var tomorrow by remember { mutableStateOf(false) }
    val date = fc.days.getOrNull(if (tomorrow) 1 else 0)?.date ?: return
    val periods = activityDay(fc, kind, date, if (tomorrow) null else now)
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("أنشطتي", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Row(Modifier.clip(RoundedCornerShape(12.dp)).background(Pw.Line).padding(3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                listOf(false to "اليوم", true to "غداً").forEach { (t, label) ->
                    Text(
                        label, fontSize = 13.sp, fontWeight = if (t == tomorrow) FontWeight.SemiBold else FontWeight.Normal,
                        modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(if (t == tomorrow) Pw.Card else Color.Transparent)
                            .clickable(role = Role.Tab) { tomorrow = t }.padding(horizontal = 12.dp, vertical = 5.dp),
                    )
                }
            }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ACTIVITIES.forEach { (k, name) ->
                val on = k == kind
                Text(
                    name, fontSize = 13.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (on) Color(0xFF0B3B24) else Color.Unspecified,
                    modifier = Modifier.clip(CircleShape)
                        .then(if (on) Modifier.background(Color(0xFF3FCF8A)) else Modifier.border(1.dp, Pw.Line, CircleShape))
                        .clickable(role = Role.Tab) { kind = k; prefs.activity = k }
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
        Row(Modifier.padding(top = 4.dp)) {
            periods.forEach { p ->
                Column(Modifier.weight(1f).alpha(if (p.past) 0.45f else 1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(p.label, fontSize = 12.sp, color = Pw.Muted)
                    val lv = p.level?.takeIf { !p.past }
                    val (bg, fg) = lv?.let { LEVEL_COLORS[it] } ?: (Pw.Line to Pw.Muted)
                    Box(Modifier.size(42.dp).clip(CircleShape).background(bg), contentAlignment = Alignment.Center) {
                        Text(lv?.let { LEVEL_MARKS[it] } ?: "–", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = fg)
                    }
                    Text(if (p.past) "مضى" else lv?.let { LEVELS[it] } ?: "—", fontSize = 12.sp)
                }
            }
        }
        val line = activityLine(periods)
        if (line.isNotEmpty()) Text(line, fontSize = 13.sp)
    }
}

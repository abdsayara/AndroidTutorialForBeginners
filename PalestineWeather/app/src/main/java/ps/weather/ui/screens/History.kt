package ps.weather.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.City
import ps.weather.data.History
import ps.weather.data.HistoryRepository
import ps.weather.data.Units
import ps.weather.ui.Text
import ps.weather.ui.arabicDate
import ps.weather.ui.components.Load
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.deg
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.material3.Text as RawText

// «هذا اليوم عبر السنين»: today against the same date in every year since 1950.

private val MONTHS = listOf("كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول")
private fun dayMonth(iso: String) = "${iso.substring(8, 10).toInt()} ${MONTHS[iso.substring(5, 7).toInt() - 1]}"
private val HistNight = Brush.linearGradient(listOf(Color(0xFF2C5578), Color(0xFF1A3550)))
private val WarmBar = Color(0xFFF2B155)
private val ColdBar = Color(0xFF7FB3E0)

/** A temperature difference in the chosen unit: «4°» (or «+4°» / «−4°» when signed). */
private fun delta(c: Double, signed: Boolean = false): String {
    val v = abs(if (Units.temp == "f") c * 1.8 else c).roundToInt()
    val sign = if (!signed) "" else if (c > 0) "+" else if (c < 0) "−" else ""
    return "⁦$sign$v°⁩"
}
private fun degI(v: Int) = deg(v.toDouble())

private fun headline(h: History): String {
    val a = h.anomaly ?: return ""
    return when {
        a >= 1 -> "أدفأ من المعدل بـ ${delta(a.toDouble())}" + if (a >= 3) " 🔥" else ""
        a <= -1 -> "أبرد من المعدل بـ ${delta(a.toDouble())}" + if (a <= -3) " 🥶" else ""
        else -> "قريب من المعدل لهذا اليوم"
    }
}

private fun rankLine(h: History): String {
    val day = dayMonth(h.date)
    val c = h.rankCold ?: return ""
    val w = h.rankWarm ?: return ""
    return when {
        c == 1 -> "الأبرد بين كل أيام $day في السجل."
        w == 1 -> "الأدفأ بين كل أيام $day في السجل."
        c <= 10 -> "من أبرد 10 أيام $day في السجل."
        w <= 10 -> "من أدفأ 10 أيام $day في السجل."
        else -> "أدفأ من ${h.percentile}% من السنوات."
    }
}

private fun trendLine(t: Double?): String = when {
    t == null -> ""
    t >= 0.5 -> "الأيام تزداد دفئاً: ${delta(t, true)} منذ التسعينات"
    t <= -0.5 -> "الأيام أبرد مما كانت: ${delta(t, true)} منذ التسعينات"
    else -> "لا تغيّر يُذكر منذ التسعينات"
}

/** The page as a picture to share: how today compares, and the records for this date. */
private fun historyShare(h: History, where: String): ps.weather.ui.PageShare {
    val a = h.anomaly
    val word = when {
        a == null -> null
        a >= 1 -> "أدفأ من المعدل لهذا اليوم"
        a <= -1 -> "أبرد من المعدل لهذا اليوم"
        else -> "قريب من المعدل لهذا اليوم"
    }
    val tiles = buildList {
        h.today?.let { add(ps.weather.ui.ShareTile("المتوقعة", degI(it.max))) }
        h.normalMax?.let { add(ps.weather.ui.ShareTile("المعدل", degI(it))) }
        h.warm?.let { add(ps.weather.ui.ShareTile("الأدفأ", degI(it.value), "${it.year}")) }
        h.cold?.let { add(ps.weather.ui.ShareTile("الأبرد", degI(it.value), "${it.year}")) }
    }
    val rain = h.rainyShare?.let { "في $it% من السنوات أمطرت $where في ${dayMonth(h.date)}." }
    return ps.weather.ui.PageShare(
        kind = "هذا اليوم عبر السنين", title = where, sub = arabicDate(LocalDate.parse(h.date)),
        big = a?.takeIf { it != 0 }?.let { delta(it.toDouble(), true) }, headline = word ?: headline(h),
        tiles = tiles, text = listOfNotNull(rankLine(h).takeIf { it.isNotBlank() }, rain).joinToString(" "),
        footer = h.firstYear?.let { "منذ $it حتى اليوم" } ?: "هذا اليوم عبر السنين",
        colors = ps.weather.ui.PageShare.NIGHT, path = "history",
        message = "هذا اليوم في $where: ${plainHeadline(h)}" + (h.normalMax?.let { "، والمعدل ${degI(it)}" } ?: "") + " — طقس الوطن",
    )
}

private fun plainHeadline(h: History) = ps.weather.ui.plainText(headline(h)).replace(" 🔥", "").replace(" 🥶", "")

@Composable
fun HistoryScreen(city: City, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad(city.id) { HistoryRepository.history(city.lat, city.lon) }
    val h = (load as? Load.Ok)?.value
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                val sub = h?.let { "${dayMonth(it.date)} · ${it.place ?: city.name} · سجل ${it.firstYear}–${it.lastYear}" } ?: city.name
                ScreenHeader("هذا اليوم عبر السنين", sub, onBack) {
                    ps.weather.ui.PageShareButton { h?.let { historyShare(it, it.place ?: city.name) } }
                }
            }
            item { LoadBox(load, refresh) { HistoryBody(it, it.place ?: city.name) } }
        }
    }
}

@Composable
private fun HistoryBody(h: History, where: String) {
    val day = dayMonth(h.date)
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(HistNight).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides Color.White) {
                Text("اليوم، ${arabicDate(LocalDate.parse(h.date))}", fontSize = 12.sp)
                Text(headline(h), fontSize = 20.sp, fontWeight = FontWeight.Bold)
                val t = h.today
                if (t != null && h.normalMax != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Tile("العظمى اليوم", degI(t.max), null)
                        Tile("المعدل لهذا اليوم", degI(h.normalMax), null)
                        Tile("الصغرى اليوم", degI(t.min), h.normalMin?.let { "المعدل ${degI(it)}" })
                    }
                }
                if (h.rankCold != null) {
                    Text("أين يقع اليوم بين كل $day منذ ${h.firstYear}:", fontSize = 13.sp)
                    Gauge(h.percentile ?: 50)
                    Text(rankLine(h), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        if (h.chart.isNotEmpty()) SectionCard {
            Text("العظمى في $day، آخر ${h.chart.size} سنة", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Bars(h)
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("- - المعدل ${h.normalMax?.let { degI(it) } ?: "—"}", fontSize = 12.sp, color = Pw.Muted)
                h.today?.let { Text("■ اليوم ${degI(it.max)}", fontSize = 12.sp, color = Pw.Muted) }
            }
            Text(trendLine(h.trend), fontSize = 13.sp)
        }
        SectionCard {
            Text("الأرقام القياسية لهذا اليوم", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            h.warm?.let { Record("🔥", Pw.AmberTint, "الأدفأ", "$day ${it.year}", degI(it.value)) }
            h.cold?.let { Record("❄️", Pw.BlueTint, "الأبرد", "$day ${it.year}", degI(it.value)) }
            h.wet?.let { Record("🌧️", Pw.BlueTint, "الأغزر مطراً", "$day ${it.year}", Units.rainText(it.value.toDouble())) }
            if (h.snowCount > 0) {
                val times = when (h.snowCount) { 1 -> "مرة واحدة"; 2 -> "مرتين"; else -> "${h.snowCount} مرات" }
                Record("🌨️", Pw.BlueTint, "ثلج", "تساقط في هذا اليوم $times منذ ${h.firstYear}", "${h.snowLast ?: ""}")
            }
            h.rainyShare?.let { Text("في $it% من السنوات أمطرت $where في $day.", fontSize = 13.sp, color = Pw.Muted) }
        }
        if (h.recent.isNotEmpty()) SectionCard {
            Text("السنوات الأخيرة", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            YearRow("السنة", "الطقس", "العظمى", "المطر", head = true)
            h.recent.forEach { y -> YearRow("${y.year}", "${y.icon} ${y.word}", degI(y.max), if (y.rain > 0) Units.rainText(y.rain.toDouble()) else "—") }
        }
        h.season?.let { s ->
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("الموسم حتى اليوم", fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    Text("منذ 1 أيلول", fontSize = 12.sp, color = Pw.Muted)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Stat("هذا الموسم", Units.rainText(s.total.toDouble()))
                    Stat("المعدل حتى اليوم", s.normal?.let { Units.rainText(it.toDouble()) } ?: "—")
                    s.last?.let { Stat("الموسم الماضي", Units.rainText(it.toDouble())) }
                }
                val note = when (s.sinceKind) {
                    "wettest" -> if (s.sinceYear != null) "أغزر بداية موسم منذ ${s.sinceYear}." else "أغزر بداية موسم في السجل."
                    "driest" -> if (s.sinceYear != null) "أقل بداية موسم مطراً منذ ${s.sinceYear}." else "أقل بداية موسم مطراً في السجل."
                    else -> null
                }
                note?.let { Text(it, fontSize = 13.sp) }
            }
        }
        Text(
            "الأرقام تقريبية لأقرب مدينة: $where. المعدل: 1991–2020.",
            fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Tile(label: String, value: String, sub: String?) {
    Column(
        Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.1f)).padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(label, fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center)
        RawText(value, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White)
        sub?.let { Text(it, fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f)) }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Stat(label: String, value: String) {
    Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Pw.BlueTint).padding(horizontal = 10.dp, vertical = 8.dp)) {
        Text(label, fontSize = 12.sp, color = Pw.BlueInk)
        Text(value, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Pw.BlueInk)
    }
}

/** Coldest on the left, warmest on the right, today marked: drawn left to right in either language. */
@Composable
private fun Gauge(percentile: Int) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            BoxWithConstraints(Modifier.fillMaxWidth().height(22.dp)) {
                Box(
                    Modifier.align(Alignment.CenterStart).fillMaxWidth().height(12.dp).clip(RoundedCornerShape(6.dp))
                        .background(Brush.horizontalGradient(listOf(Color(0xFF5FB0FF), Color(0xFF9FD6FF), Color(0xFFFFE08A), Color(0xFFF5A04A)))),
                )
                val x = maxWidth * (percentile.coerceIn(2, 98) / 100f) - 2.dp
                Box(Modifier.offset(x = x).width(4.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(Color.White))
            }
            Row(Modifier.fillMaxWidth()) {
                Text("الأبرد", fontSize = 12.sp, color = Color.White.copy(alpha = 0.85f), modifier = Modifier.weight(1f))
                Text("الأدفأ", fontSize = 12.sp, color = Color.White.copy(alpha = 0.85f))
            }
        }
    }
}

/** The last 30 years' highs on this date, oldest on the right, today last; a line at the normal. */
@Composable
private fun Bars(h: History) {
    val all = h.chart.map { it.second } + listOfNotNull(h.normalMax, h.today?.max)
    val lo = all.min() - 3f
    val hi = all.max() + 2f
    val frac = { t: Int -> ((t - lo) / (hi - lo)).coerceIn(0.03f, 1f) }
    val height = 130.dp
    Column {
        Box(Modifier.fillMaxWidth().height(height)) {
            Row(Modifier.fillMaxWidth().fillMaxHeight(), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.Bottom) {
                h.chart.forEach { (_, max) ->
                    val warm = h.normalMax != null && max >= h.normalMax
                    Box(Modifier.weight(1f).fillMaxHeight(frac(max)).clip(RoundedCornerShape(topStart = 2.dp, topEnd = 2.dp)).background(if (warm) WarmBar else ColdBar))
                }
                h.today?.let { Box(Modifier.weight(1.2f).fillMaxHeight(frac(it.max)).clip(RoundedCornerShape(topStart = 2.dp, topEnd = 2.dp)).background(Pw.Ink)) }
            }
            h.normalMax?.let { n ->
                Box(Modifier.align(Alignment.BottomStart).padding(bottom = height * frac(n)).fillMaxWidth().height(1.5.dp).background(Pw.Ink.copy(alpha = 0.6f)))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 2.dp)) {
            Text("${h.chart.first().first}", fontSize = 10.sp, color = Pw.Muted, modifier = Modifier.weight(1f))
            Text("${h.chart.last().first}", fontSize = 10.sp, color = Pw.Muted)
        }
    }
}

@Composable
private fun Record(icon: String, tint: Color, title: String, sub: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.size(36.dp).clip(RoundedCornerShape(12.dp)).background(tint), contentAlignment = Alignment.Center) { RawText(icon, fontSize = 18.sp) }
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Text(sub, fontSize = 12.sp, color = Pw.Muted)
        }
        Text(value, fontSize = 16.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun YearRow(year: String, weather: String, max: String, rain: String, head: Boolean = false) {
    val color = if (head) Pw.Muted else Pw.Ink
    val size = if (head) 12.sp else 14.sp
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(year, fontSize = size, color = color, fontWeight = if (head) FontWeight.Normal else FontWeight.Bold, modifier = Modifier.width(52.dp))
        Text(weather, fontSize = size, color = color, modifier = Modifier.weight(1f))
        Text(max, fontSize = size, color = color, modifier = Modifier.width(52.dp))
        Text(rain, fontSize = size, color = color, modifier = Modifier.width(64.dp))
    }
}

/** The home card: one line, only when today stands out against the years. */
@Composable
fun HistoryHomeCard(city: City, onOpen: () -> Unit) {
    val (load, _) = rememberLoad("history_home", city.id) { HistoryRepository.history(city.lat, city.lon) }
    val h = (load as? Load.Ok)?.value ?: return
    val n = h.notable ?: return
    val t = h.today ?: return
    val day = dayMonth(h.date)
    val facts = "العظمى المتوقعة ${degI(t.max)} والمعدل ${h.normalMax?.let { degI(it) } ?: "—"}." +
        if (h.warm != null && h.cold != null) " أدفأ $day كان ${degI(h.warm.value)} (${h.warm.year})، وأبرده ${degI(h.cold.value)} (${h.cold.year})." else ""
    val a = (h.anomaly ?: 0).toDouble()
    val (title, body) = when (n.kind) {
        "record-warm" -> "الأدفأ $day منذ ${h.firstYear}" to facts
        "record-cold" -> "الأبرد $day منذ ${h.firstYear}" to facts
        "warm" -> when {
            h.rankWarm == 1 -> "أدفأ $day منذ ${h.firstYear}"
            n.since != null -> "أدفأ $day منذ ${n.since}"
            else -> "${delta(a, true)} أدفأ من المعدل" + if ((h.rankWarm ?: 99) <= 10) " · من أدفأ 10" else ""
        } to facts
        "cold" -> when {
            h.rankCold == 1 -> "أبرد $day منذ ${h.firstYear}"
            n.since != null -> "أبرد $day منذ ${n.since}"
            else -> "${delta(a, true)} أبرد من المعدل" + if ((h.rankCold ?: 99) <= 10) " · من أبرد 10" else ""
        } to facts
        "year-ago" -> "قبل عام بالضبط" to
            "في $day ${n.year} ${if (n.word == "ثلج") "تساقط الثلج" else "هطل ${Units.rainText((n.rain ?: 0).toDouble())}"} وكانت العظمى ${degI(n.max ?: 0)}. اليوم: ${degI(t.max)} و${t.word}."
        else -> return
    }
    HomeCard(onOpen) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RawText("📅", fontSize = 18.sp)
            Text("هذا اليوم عبر السنين", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("التفاصيل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RawText(n.icon, fontSize = 18.sp)
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Pw.Ink)
        }
        Text(body, fontSize = 13.sp)
    }
}

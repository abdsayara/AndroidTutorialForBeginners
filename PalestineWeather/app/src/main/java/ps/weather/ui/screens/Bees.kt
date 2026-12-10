package ps.weather.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.Bees
import ps.weather.data.BeesRepository
import ps.weather.data.City
import ps.weather.data.Units
import ps.weather.ui.Text
import ps.weather.ui.arabicDate
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.WeatherIcon
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.deg
import ps.weather.ui.relativeDayName
import ps.weather.ui.theme.Pw
import ps.weather.ui.weatherText
import java.time.LocalDate
import androidx.compose.material3.Text as RawText

// «النحّال»: when the bees fly, when to open the hives, the week, warnings, forage and the month's task.

private val Hero = Brush.linearGradient(listOf(Color(0xFF8A6414), Color(0xFF4D3708)))
private val FLY = mapOf("good" to Color(0xFF6FD08C), "some" to Color(0xFFFFD27A), "none" to Color(0x59808080))
private val WARN = mapOf("cold" to "❄️", "heat" to "🔥", "wind" to "💨", "rain" to "🌧️")
private fun degI(v: Int?) = v?.let { deg(it.toDouble()) } ?: "—"

@Composable
fun BeesScreen(city: City, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad("bees", city.id) { BeesRepository.bees(city.lat, city.lon) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item { ScreenHeader("النحّال 🐝", city.name, onBack) }
            item { LoadBox(load, refresh) { b -> BeesBody(b) } }
        }
    }
}

@Composable
private fun Dot(color: Color, size: Int = 10) = Box(Modifier.size(size.dp).clip(CircleShape).background(color))

@Composable
private fun BeesBody(b: Bees) {
    val t = b.today
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Hero).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            CompositionLocalProvider(LocalContentColor provides Color.White) {
                val day = LocalDate.parse(t.date)
                Text("${relativeDayName(day)}، ${arabicDate(day)}", fontSize = 12.sp)
                Text(t.headline, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        "العظمى" to degI(t.max),
                        "الرياح" to (t.wind?.let { Units.windText(it.toDouble()) } ?: "—"),
                        "المطر" to if (t.rain >= 0.5) "${"%.1f".format(java.util.Locale.US, t.rain)} ملم" else "لا",
                    ).forEach { (l, v) ->
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.1f)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(l, fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f))
                            RawText(v, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Color.White)
                        }
                    }
                }
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        t.hours.forEach { h ->
                            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                                Box(Modifier.fillMaxWidth().height(26.dp).clip(RoundedCornerShape(5.dp)).background(FLY.getValue(h.flight)))
                                RawText("${h.h}", fontSize = 10.sp, color = Color.White.copy(alpha = 0.85f))
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    listOf("good" to "طيران جيد", "some" to "محدود", "none" to "لا طيران").forEach { (k, l) ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) { Dot(FLY.getValue(k)); Text(l, fontSize = 11.sp) }
                    }
                }
            }
        }

        SectionCard {
            Text("🔍 أفضل وقت لفحص الخلايا", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            val i = b.inspect
            if (i != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("${relativeDayName(LocalDate.parse(i.date))} ⁦${i.from}–${i.to}⁩", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Text("${degI(i.temp)} · ${weatherText(i.code)} · رياح ${i.wind?.let { Units.windText(it.toDouble()) } ?: "—"}", fontSize = 12.sp, color = Pw.Muted)
                    }
                    FarmTag(if (i.status == "good") "ممتاز" else "مناسب", if (i.status == "good") "ok" else "caution")
                }
            } else {
                Text("لا يوم مناسب لفتح الخلايا هذا الأسبوع: الجو بارد أو ماطر أو عاصف. اكتفِ بوزن الخلايا من الخلف.", fontSize = 13.sp)
            }
            Text("لا تفتح الخلية تحت 15° ولا في الريح والمطر: تبرد الحضنة.", fontSize = 12.sp, color = Pw.Muted)
        }

        SectionCard {
            Text("الأسبوع للنحل", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                b.week.forEach { d ->
                    Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.07f)).padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text(d.word, fontSize = 10.sp, maxLines = 1)
                        WeatherIcon(d.code, size = 20.dp)
                        RawText(degI(d.max), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        Dot(FLY.getValue(d.flight))
                    }
                }
            }
        }

        if (b.warnings.isNotEmpty()) SectionCard {
            Text("تنبيهات النحّال", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            b.warnings.forEach { Text("${WARN[it.kind] ?: "⚠️"} ${it.text}", fontSize = 13.sp) }
        }

        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("المراعي والأزهار الآن", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("تقريبي لمنطقتك", fontSize = 11.sp, color = Pw.Muted)
            }
            (b.forage + listOfNotNull(b.next)).forEach { f ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.size(34.dp).clip(RoundedCornerShape(12.dp)).background(Color(0x2EFFD27A)), contentAlignment = Alignment.Center) { RawText(f.icon, fontSize = 17.sp) }
                    Column(Modifier.weight(1f)) {
                        Text(f.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text(f.line, fontSize = 12.sp, color = Pw.Muted)
                    }
                    val w = f.weeks
                    if (w != null) Text("بعد " + when (w) { 1 -> "أسبوع"; 2 -> "أسبوعين"; else -> "$w أسابيع" }, fontSize = 11.sp, color = Pw.Muted)
                    else Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { (1..3).forEach { Dot(if (it <= f.value) Color(0xFFE0A030) else Color(0x4D808080), 8) } }
                }
            }
        }

        SectionCard {
            Text("📋 نصيحة الشهر: ${b.tipMonth}", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text(b.tip, fontSize = 13.sp)
        }
        Text("حدود الطيران تقريبية، ومواعيد الإزهار تختلف بين الساحل والجبال والأغوار.", fontSize = 11.sp, color = Pw.Muted, modifier = Modifier.fillMaxWidth())
    }
}

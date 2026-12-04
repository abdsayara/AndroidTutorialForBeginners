package ps.weather.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.BEST_MATCH
import ps.weather.data.City
import ps.weather.data.RainOutlook
import ps.weather.data.WeatherRepository
import ps.weather.data.outlookText
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.hourLabel
import ps.weather.ui.relativeDayName
import ps.weather.ui.theme.Pw
import java.time.LocalDateTime

// «متى يبدأ المطر؟»: each model's next 24 hours of rain side by side, and what they agree on.

private val LIGHT = Color(0xFF8FD3FF)
private val MODERATE = Color(0xFF3C9BEA)
private val HEAVY = Color(0xFF1D5FC4)
private val BAND = Color(0xFFF2B33D)

private fun rainColor(mm: Double?): Color? = when {
    mm == null -> null
    mm >= 2 -> HEAVY
    mm >= 0.7 -> MODERATE
    mm >= 0.2 -> LIGHT
    else -> Color(0x24808080)
}

private fun num(x: Double) = if (x == x.toLong().toDouble()) x.toLong().toString() else x.toString()

@Composable
fun ConfidencePill(confidence: String, text: String) {
    val bg = when (confidence) { "high" -> Color(0x382FBF71); "medium" -> Color(0x3DE0A020); else -> Color(0x38D0503A) }
    Text(text, fontSize = 12.sp, modifier = Modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal = 10.dp, vertical = 3.dp))
}

@Composable
fun RainModelsScreen(city: City, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad(city.id) { WeatherRepository.forecast(city.lat, city.lon) }
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item { ScreenHeader("متى يبدأ المطر؟", city.name, onBack) }
        item {
            LoadBox(load, refresh) { fc ->
                val ol = fc.rainOutlook
                if (ol == null) {
                    Card { Text("مقارنة النماذج غير متاحة الآن. جرّب بعد قليل.", color = Pw.Muted) }
                    return@LoadBox
                }
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ModelsCard(ol, fc.currentTime ?: LocalDateTime.now())
                    SummaryCard(ol, fc.currentTime ?: LocalDateTime.now())
                    Card {
                        Text(
                            "نقارن توقع التطبيق بنموذجين عالميين آخرين: الأوروبي والأمريكي (بيانات Open-Meteo). عندما يتفق اثنان أو أكثر على المطر ننبّهك، حتى لو بقي التوقع الأساسي جافاً. وعندما يقترب المطر فعلاً، يتولى الرادار التوقيت الدقيق.",
                            fontSize = 13.sp, color = Pw.Muted, lineHeight = 21.sp,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Card(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) { content() }
}

@Composable
internal fun ModelsCard(ol: RainOutlook, now: LocalDateTime) {
    val ot = outlookText(ol, now)
    Card {
        Text("كل نموذج ومتى يرى المطر", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        Text(
            "الساعات الـ${ol.times.size} القادمة · المربع الأزرق = ساعة ممطرة" + if (ot != null) " · الإطار الأصفر = بداية المطر حسب أغلب النماذج" else "",
            fontSize = 12.sp, color = Pw.Muted, lineHeight = 19.sp,
        )
        ol.models.forEach { m ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val dim = if (m.sees) 1f else 0.6f
                Text(
                    if (m.id == BEST_MATCH) m.label else m.label.substringBefore(' '),
                    fontSize = 12.sp, maxLines = 1, softWrap = false, color = Pw.Ink.copy(alpha = dim), modifier = Modifier.width(84.dp),
                )
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(1.5.dp)) {
                    m.precip.forEachIndexed { i, mm ->
                        val t = ol.times[i]
                        val band = ot != null && ol.from != null && ol.to != null && !t.isBefore(ol.from) && !t.isAfter(ol.to)
                        val c = rainColor(mm)
                        Box(
                            Modifier.weight(1f).height(18.dp).clip(RoundedCornerShape(3.dp))
                                .background(c ?: Color.Transparent)
                                .then(if (band) Modifier.border(2.dp, BAND, RoundedCornerShape(3.dp)) else Modifier),
                        )
                    }
                }
                Text("${num(m.total)} ملم", fontSize = 11.sp, color = Pw.Muted, modifier = Modifier.width(44.dp), textAlign = TextAlign.End)
            }
        }
        // Every sixth hour named along the bottom.
        Row(Modifier.fillMaxWidth().padding(start = 90.dp, end = 50.dp)) {
            ol.times.forEachIndexed { i, t ->
                Box(Modifier.weight(1f)) {
                    if (i % 6 == 0) Text(hourLabel(t), fontSize = 10.sp, color = Pw.Muted, maxLines = 1, softWrap = false, modifier = Modifier.wrapContentWidth(Alignment.Start, unbounded = true))
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(LIGHT to "خفيف", MODERATE to "متوسط", HEAVY to "غزير").forEach { (c, label) ->
                Box(Modifier.size(width = 14.dp, height = 10.dp).clip(RoundedCornerShape(3.dp)).background(c))
                Text(label, fontSize = 12.sp, color = Pw.Muted)
            }
        }
    }
}

@Composable
internal fun SummaryCard(ol: RainOutlook, now: LocalDateTime) {
    val ot = outlookText(ol, now)
    Card {
        Text("الخلاصة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        if (ot == null || ol.from == null || ol.to == null || ol.peak == null) {
            Text(
                if (ol.agree == 1) "نموذج واحد فقط يرى مطراً، والبقية لا — لا نتوقع مطراً يُذكر."
                else "لا يرى أي نموذج مطراً يُذكر في الساعات القادمة.",
                fontSize = 14.sp,
            )
            return@Card
        }
        val start = ot.title.removePrefix("مطر محتمل ").removePrefix("أمطار متوقعة ")
        val range = if (ol.from == ol.to) hourLabel(ol.from) else "${hourLabel(ol.from)} – ${hourLabel(ol.to)}"
        Line("البداية", "$start ($range)")
        Line("الأغزر", "نحو ${hourLabel(ol.peak)} ${relativeDayName(ol.peak.toLocalDate())}")
        Line("الكمية", if (ol.amountMin == ol.amountMax) "${num(ol.amountMin)} ملم" else "${num(ol.amountMin)} – ${num(ol.amountMax)} ملم")
        Line("الاتفاق", "${ol.agree} من ${ol.total} نماذج")
        ConfidencePill(ot.confidence, ot.confidenceText)
    }
}

@Composable
private fun Line(key: String, value: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(key, fontSize = 13.sp, color = Pw.Muted, modifier = Modifier.width(72.dp))
        Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
    }
}

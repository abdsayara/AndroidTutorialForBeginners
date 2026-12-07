package ps.weather.ui.screens

import ps.weather.push.Push
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.AlertType
import ps.weather.data.City
import ps.weather.data.DayPoint
import ps.weather.data.Prefs
import ps.weather.data.WeatherRepository
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.StatTile
import ps.weather.ui.components.Toggle
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.relativeDayName
import ps.weather.ui.theme.Pw
import kotlin.math.roundToInt

private enum class Suitability(val label: String, val bg: Color, val fg: Color) {
    GREAT("ممتاز", Color(0xFF3FCF8A), Color(0xFF0B3B24)),
    OK("جيد", Color(0xFF3FCF8A).copy(alpha = 0.22f), Color.White),
    RAINY("ماطر", Color(0xFFAED7FF).copy(alpha = 0.24f), Color.White),
    HARSH("غير مناسب", Color(0xFFFF9F90).copy(alpha = 0.26f), Color.White),
}

/** Rough rule for outdoor field work. */
private fun suitability(d: DayPoint): Suitability = when {
    d.precipProbMax >= 50 -> Suitability.RAINY
    d.max >= 36 || d.windMax >= 40 -> Suitability.HARSH
    d.precipProbMax < 25 && d.windMax < 25 && d.max in 12.0..32.0 -> Suitability.GREAT
    else -> Suitability.OK
}

@Composable
fun FarmingScreen(city: City, prefs: Prefs, onOpenFarm: () -> Unit, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad(city.id) { WeatherRepository.forecast(city.lat, city.lon) }

    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item { ScreenHeader("الزراعة", city.name, onBack) }
            item { FarmCard(prefs, onOpenFarm) }
            item { ps.weather.ui.components.AdSlot("farm", place = city) }
            item {
                LoadBox(load, refresh) { fc ->
                    val days = fc.days
                    val nextRain = days.drop(1).firstOrNull { it.precipProbMax >= 60 }
                    val nextFrost = days.firstOrNull { it.min <= 3 }

                    if (nextRain != null || nextFrost != null) {
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Pw.AmberTint).padding(14.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(PwIcons.Bell, null, tint = Pw.AmberInk, modifier = Modifier.size(24.dp))
                            Column {
                                if (nextRain != null) {
                                    Text("أمطار متوقعة ${relativeDayName(nextRain.date)}", fontWeight = FontWeight.SemiBold, color = Pw.AmberInk)
                                    Text("احتمال ${nextRain.precipProbMax}% — أنجز أعمالك الحقلية وغطِّ المحاصيل قبلها.", fontSize = 13.sp, color = Pw.AmberInk)
                                }
                                if (nextFrost != null) {
                                    Text("خطر صقيع ${relativeDayName(nextFrost.date)}", fontWeight = FontWeight.SemiBold, color = Pw.AmberInk)
                                    Text("الصغرى ${nextFrost.min.roundToInt()}° — احمِ الشتلات والمزروعات الحساسة.", fontSize = 13.sp, color = Pw.AmberInk)
                                }
                            }
                        }
                    }

                    SectionCard {
                        Text("ملاءمة الأيام للعمل في الأرض", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Text("الأعمال الحقلية: مطر قليل ورياح هادئة وحرارة معتدلة", fontSize = 12.sp, color = Pw.Muted)
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            days.take(5).forEach { d ->
                                val s = suitability(d)
                                Column(
                                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(s.bg).padding(vertical = 8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(relativeDayName(d.date), fontSize = 12.sp, color = s.fg, maxLines = 1)
                                    Text(s.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = s.fg, textAlign = TextAlign.Center, maxLines = 1)
                                }
                            }
                        }
                    }

                    val rain3 = days.take(3).sumOf { it.precipSum }
                    val sprayDay = days.take(4).firstOrNull { it.precipProbMax < 20 && it.windMax < 15 }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StatTile(
                            "الري",
                            if (rain3 >= 5) "أجّل الري — ${rain3.roundToInt()} ملم متوقعة" else "الري مناسب — لا أمطار مؤثرة",
                            Modifier.weight(1f),
                        )
                        StatTile(
                            "الرش والمبيدات",
                            sprayDay?.let { "مناسب ${relativeDayName(it.date)}" } ?: "رياح أو أمطار — انتظر",
                            Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun NotificationsScreen(prefs: Prefs, onBack: () -> Unit) {
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { ScreenHeader("الإشعارات", "اختر ما يصلك من تنبيهات", onBack) }
        item {
            val context = androidx.compose.ui.platform.LocalContext.current
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text("نغمة طقس الوطن", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text("تُسمع مع كل إشعار من التطبيق", fontSize = 12.sp, color = Pw.Muted)
                }
                ps.weather.ui.components.PillButton("▶ استمع", selected = true) { ps.weather.work.Tone.play(context) }
            }
        }
        item { AlertToggles(prefs) }
    }
}

/** Every notification switch, on «الإشعارات». */
@Composable
private fun AlertToggles(prefs: Prefs) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val hints = mapOf(
        AlertType.RAIN to "قبل وصول المنخفضات",
        AlertType.FROST to "لحماية المزروعات ليلاً",
        AlertType.HEAT to "حرارة فوق 35°",
        AlertType.WIND to "رياح قوية وغبار",
        AlertType.QUAKE to "هزات بقوة 3 فأكثر",
        AlertType.EARLY to "إنذارات عاجلة قبل الحالات الخطرة",
        AlertType.GENERAL to "أخبار وتنويهات عامة",
    )
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text("إشعارات أريد استلامها", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(vertical = 8.dp))
        var morning by remember { mutableStateOf(prefs.morningEnabled) }
        var rainSoon by remember { mutableStateOf(prefs.rainSoonEnabled) }
        HorizontalDivider(color = Pw.Line)
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("الملخص الصباحي", fontSize = 14.sp, fontWeight = FontWeight.Medium)
                Text("كل يوم نحو الساعة 7 صباحاً", fontSize = 12.sp, color = Pw.Muted)
            }
            Toggle(morning, "الملخص الصباحي") { morning = it; prefs.morningEnabled = it }
        }
        HorizontalDivider(color = Pw.Line)
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("المطر قادم", fontSize = 14.sp, fontWeight = FontWeight.Medium)
                Text("قبل نزوله بدقائق، لمكانك المختار", fontSize = 12.sp, color = Pw.Muted)
            }
            Toggle(rainSoon, "المطر قادم") { rainSoon = it; prefs.rainSoonEnabled = it }
        }
        HorizontalDivider(color = Pw.Line)
        PrayerToggle(prefs)
        HorizontalDivider(color = Pw.Line)
        CurrencyToggle(prefs)
        AlertType.entries.filter { it != AlertType.MORNING }.forEach { type ->
            var on by remember { mutableStateOf(prefs.alertEnabled(type)) }
            HorizontalDivider(color = Pw.Line)
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(type.label, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                    Text(hints[type] ?: "", fontSize = 12.sp, color = Pw.Muted)
                }
                Toggle(on, type.label) { on = it; prefs.setAlertEnabled(type, it); Push.sync(context) }
            }
        }
    }
}

/** «أوقات الصلاة» notification switch with the choice of prayers; in the alerts settings and on the prayer screen. */
@Composable
fun PrayerToggle(prefs: Prefs) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var prayer by remember { mutableStateOf(prefs.prayerEnabled) }
    var chosen by remember { mutableStateOf(prefs.prayerChosen) }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("أوقات الصلاة", fontSize = 14.sp, fontWeight = FontWeight.Medium)
            Text("قبل كل صلاة بربع ساعة", fontSize = 12.sp, color = Pw.Muted)
        }
        Toggle(prayer, "أوقات الصلاة") {
            prayer = it; prefs.prayerEnabled = it
            ps.weather.work.PrayerAlarms.schedule(context)
            // Android 12+: the person allows alarms on the minute (otherwise they may come a few minutes late).
            if (it && !ps.weather.work.PrayerAlarms.exact(context) && android.os.Build.VERSION.SDK_INT >= 31) {
                runCatching {
                    context.startActivity(
                        android.content.Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, android.net.Uri.parse("package:${context.packageName}")),
                    )
                }
            }
        }
    }
    if (prayer) Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        ps.weather.work.PrayerAlarms.PRAYERS.forEach { name ->
            val on = name in chosen
            Text(
                name, fontSize = 12.sp, color = if (on) Color.White else Pw.Ink,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(if (on) Pw.Blue else Pw.Muted.copy(alpha = 0.15f))
                    .clickable(role = androidx.compose.ui.semantics.Role.Checkbox) {
                        chosen = if (on) chosen - name else chosen + name
                        prefs.prayerChosen = chosen
                        ps.weather.work.PrayerAlarms.schedule(context)
                    }
                    .padding(horizontal = 10.dp, vertical = 5.dp),
            )
        }
    }
}

/** «أسعار العملات» notification switch; in the alerts settings and on the currency screen. */
@Composable
fun CurrencyToggle(prefs: Prefs) {
    var currency by remember { mutableStateOf(prefs.currencyEnabled) }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("أسعار العملات", fontSize = 14.sp, fontWeight = FontWeight.Medium)
            Text("الدولار والدينار مقابل الشيكل، كل يوم الساعة 9 صباحاً", fontSize = 12.sp, color = Pw.Muted)
        }
        Toggle(currency, "أسعار العملات") { currency = it; prefs.currencyEnabled = it }
    }
}

/** One notification switch in its own card, for the prayer and currency screens. */
@Composable
fun NotifyCard(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 4.dp)) { content() }
}

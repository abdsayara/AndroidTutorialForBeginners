package ps.weather.ui.screens

import android.content.Intent
import ps.weather.ui.components.Load
import kotlin.math.roundToInt
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.IntrinsicSize
import android.net.Uri
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import ps.weather.data.AlertLevel
import ps.weather.data.AlertRecord
import ps.weather.data.AlertType
import ps.weather.data.City
import ps.weather.data.CurrencyRepository
import ps.weather.data.PrayerRepository
import ps.weather.data.Prefs
import ps.weather.ui.components.Toggle
import ps.weather.work.AlertWorker
import ps.weather.ui.ago
import ps.weather.ui.arabicDate
import ps.weather.ui.clock
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PillRow
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.theme.Pw
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

enum class Sub { RAIN, BEES, SOLAR, SOLAR_SETUP, SEASONS, WELL, WELL_SETUP, SEA, HISTORY, LANGUAGE, UNITS, FAVORITES, NOTIFICATIONS, FARMING, FARM, FARM_SETUP, HOURLY, PRAYER, ALERTS, REPORTS, REPORT, STATIONS, CURRENCY, SATELLITE, WEATHER_MAPS, ABOUT, DIRECTORY, PLACE }

// ---------------------------------------------------------------- "More" hub

/** A «More» tile: what it opens, its icon and accent, its name and a short line under it. */
private data class Tile(val sub: Sub, val icon: ImageVector, val accent: Color, val title: String, val line: String, val newId: String? = null)

private val Blue = Color(0xFF5FA8E8)
private val Amber = Color(0xFFE0A030)
private val Green = Color(0xFF4CB676)
private val Violet = Color(0xFF9C7BE0)

@Composable
fun MoreScreen(prefs: Prefs, city: City, onOpen: (Sub) -> Unit) {
    val groups = listOf(
        "الطقس" to listOf(
            Tile(Sub.HOURLY, PwIcons.Clock, Blue, "ساعة بساعة", "تفاصيل اليوم"),
            Tile(Sub.RAIN, PwIcons.Drop, Blue, "كميات الأمطار", "من المراسلين"),
            Tile(Sub.HISTORY, PwIcons.Calendar, Blue, "عبر السنين", "المعدل والأرقام القياسية", newId = "history"),
            Tile(Sub.ALERTS, PwIcons.Bell, Blue, "التنبيهات", "السابقة"),
            Tile(Sub.REPORTS, PwIcons.News, Blue, "التقارير", "اليومية"),
            Tile(Sub.STATIONS, PwIcons.Thermometer, Blue, "المحطات", "قراءات حيّة"),
        ),
        "بيتي وأرضي" to listOf(
            Tile(Sub.SOLAR, PwIcons.Sun, Amber, "الطاقة الشمسية", "إنتاج ألواحك"),
            Tile(Sub.WELL, PwIcons.Drop, Blue, "بئري", "حصاد المطر"),
            Tile(Sub.FARMING, PwIcons.Leaf, Green, "الزراعة", "مزرعتي ونصائح"),
            Tile(Sub.BEES, PwIcons.Leaf, Amber, "النحّال", "طيران النحل والمراعي", newId = "bees"),
            Tile(Sub.SEA, PwIcons.Sea, Blue, "البحر", "الموج والرياح"),
            Tile(Sub.SEASONS, PwIcons.Calendar, Amber, "المواسم الشعبية", "المربعانية والسعود"),
            Tile(Sub.PRAYER, PwIcons.Moon, Violet, "الصلاة", "الأوقات والقبلة"),
        ),
        "دليل وخدمات" to listOf(
            Tile(Sub.DIRECTORY, PwIcons.Book, Violet, "دليل فلسطين", "مطاعم، محلات، وزارات"),
            Tile(Sub.CURRENCY, PwIcons.Coins, Amber, "العملات", "والذهب"),
            Tile(Sub.ABOUT, PwIcons.Info, Green, "عن التطبيق", "NexEra"),
        ),
    )
    val badges = moreBadges(prefs, city)
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Column {
                Text("المزيد", fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Text("كل الخدمات في مكان واحد", fontSize = 13.sp, color = Pw.Muted)
            }
        }
        groups.forEach { (title, tiles) ->
            item { Text(title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Pw.Muted, modifier = Modifier.padding(top = 8.dp, start = 4.dp)) }
            tiles.chunked(3).forEach { row ->
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.height(IntrinsicSize.Min)) {
                        row.forEach { t ->
                            val badge = badges[t.sub] ?: if (t.newId != null && prefs.isNew(t.newId)) "جديد" else null
                            MoreTile(t, badge, Modifier.weight(1f).fillMaxHeight()) { t.newId?.let(prefs::markSeen); onOpen(t.sub) }
                        }
                        repeat(3 - row.size) { Box(Modifier.weight(1f)) }
                    }
                }
            }
        }
        item { ps.weather.ui.components.AdSlot("more") }
        item { SettingsGroups(prefs, onNotifications = { onOpen(Sub.NOTIFICATIONS) }, onFavorites = { onOpen(Sub.FAVORITES) }, onUnits = { onOpen(Sub.UNITS) }, onLanguage = { onOpen(Sub.LANGUAGE) }) }
        item { DeveloperLine { onOpen(Sub.ABOUT) } }
    }
}

/** Live numbers on the tiles of what the person has set up: today's solar output and the well's level. */
@Composable
private fun moreBadges(prefs: Prefs, city: City): Map<Sub, String> {
    val out = mutableMapOf<Sub, String>()
    prefs.solar?.let { s ->
        val (load, _) = rememberLoad("solar_home", city.id, s) { ps.weather.data.SolarSeasonsRepository.solar(city.lat, city.lon, s) }
        (load as? Load.Ok)?.value?.days?.firstOrNull()?.let { d ->
            val v = d.kwh * s.kw
            out[Sub.SOLAR] = (if (v >= 10) "${v.roundToInt()}" else String.format(java.util.Locale.US, "%.1f", v)) + " ك.و.س"
        }
    }
    prefs.well?.let { w ->
        val (load, _) = rememberLoad("well_home", city.id, w) { ps.weather.data.WellsSeaRepository.wells(city.lat, city.lon) }
        (load as? Load.Ok)?.value?.let { d -> ps.weather.data.wellState(w, d).pct?.let { out[Sub.WELL] = "$it%" } }
    }
    return out
}

@Composable
private fun MoreTile(t: Tile, badge: String?, modifier: Modifier, onClick: () -> Unit) {
    Box(modifier.clip(RoundedCornerShape(20.dp)).background(Pw.Card).clickable(role = Role.Button, onClick = onClick)) {
        Column(
            Modifier.fillMaxWidth().heightIn(min = 108.dp).padding(horizontal = 6.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(t.accent.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                Icon(t.icon, null, tint = t.accent, modifier = Modifier.size(24.dp))
            }
            Text(t.title, fontSize = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, lineHeight = 17.sp)
            Text(t.line, fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, lineHeight = 14.sp)
        }
        if (badge != null) {
            Text(
                badge, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color(0xFF3B2A00),
                modifier = Modifier.align(Alignment.TopEnd).padding(6.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFFFFD27A)).padding(horizontal = 6.dp, vertical = 1.dp),
            )
        }
    }
}

// ---------------------------------------------------------------- Prayer times

/** The page as a picture to share: the next prayer large, the other times and the qibla in tiles. */
private fun prayerShare(day: ps.weather.data.PrayerDay, city: City, now: LocalTime): ps.weather.ui.PageShare {
    val prayers = day.times.filter { it.first != "الشروق" }
    val next = prayers.firstOrNull { it.second.isAfter(now) } ?: prayers.first()
    val tiles = day.times.filter { it.first != next.first }.map { ps.weather.ui.ShareTile(it.first, clock(it.second)) } +
        ps.weather.ui.ShareTile("القبلة", "${PrayerRepository.qiblaBearing(city.lat, city.lon).roundToInt()}°")
    return ps.weather.ui.PageShare(
        kind = "أوقات الصلاة", title = city.name, sub = "${arabicDate(LocalDate.now())} · ${day.hijri}",
        headline = "${next.first} ${clock(next.second)}", tiles = tiles, text = "الصلاة القادمة: ${next.first}",
        footer = "أوقات الصلاة لكل بلدة", colors = ps.weather.ui.PageShare.NIGHT, path = "prayer",
        message = "أوقات الصلاة في ${city.name} اليوم: " + day.times.joinToString(" · ") { "${it.first} ${clock(it.second)}" } + " — طقس الوطن",
    )
}

@Composable
fun PrayerScreen(city: City, prefs: Prefs, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad("prayer") { PrayerRepository.today() }
    var now by remember { mutableStateOf(LocalTime.now()) }
    LaunchedEffect(Unit) { while (true) { delay(30_000); now = LocalTime.now() } }

    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                ScreenHeader("أوقات الصلاة", "${city.name} · ${arabicDate(LocalDate.now())}", onBack) {
                    ps.weather.ui.PageShareButton { (load as? Load.Ok)?.value?.let { prayerShare(it, city, LocalTime.now()) } }
                }
            }
            item {
                LoadBox(load, refresh) { day ->
                    val prayers = day.times.filter { it.first != "الشروق" }
                    val next = prayers.firstOrNull { it.second.isAfter(now) } ?: prayers.first()
                    val untilMin = Duration.between(now, next.second).toMinutes().let { if (it < 0) it + 24 * 60 else it }

                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(Pw.Panel).padding(22.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(day.hijri, color = Color.White.copy(alpha = 0.85f), fontSize = 14.sp)
                        Text("الصلاة القادمة", color = Color.White, fontSize = 15.sp)
                        Text("${next.first} · ${clock(next.second)}", color = Color.White, fontSize = 36.sp, fontWeight = FontWeight.ExtraBold)
                        Text(
                            "بعد ${untilMin / 60} ساعة و ${untilMin % 60} دقيقة",
                            color = Color.White, fontSize = 14.sp,
                            modifier = Modifier.clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.14f)).padding(horizontal = 14.dp, vertical = 6.dp),
                        )
                    }

                    ps.weather.ui.components.AdSlot("prayer", place = city)

                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp)) {
                        day.times.forEachIndexed { i, (name, t) ->
                            if (i > 0) HorizontalDivider(color = Pw.Line)
                            val isNext = name == next.first
                            val past = t.isBefore(now) && !isNext
                            Row(Modifier.fillMaxWidth().heightIn(min = 54.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(8.dp).clip(CircleShape).background(if (isNext) Pw.Link else Color.Transparent))
                                Text(
                                    name, fontSize = 16.sp, modifier = Modifier.weight(1f).padding(start = 12.dp),
                                    fontWeight = if (isNext) FontWeight.Bold else FontWeight.Medium,
                                    color = if (past) Pw.Faint else Pw.Ink,
                                )
                                Text(
                                    clock(t), fontSize = 17.sp,
                                    fontWeight = if (isNext) FontWeight.Bold else FontWeight.Medium,
                                    color = if (past) Pw.Faint else Pw.Ink,
                                )
                            }
                        }
                    }
                }
            }
            item {
                SectionCard {
                    ps.weather.ui.components.QiblaCompass(PrayerRepository.qiblaBearing(city.lat, city.lon), city.lat, city.lon)
                }
            }
            item { NotifyCard { PrayerToggle(prefs) } }
        }
    }
}

// ---------------------------------------------------------------- Alert history

@Composable
fun AlertsScreen(prefs: Prefs, onBack: () -> Unit) {
    val context = LocalContext.current
    var all by remember { mutableStateOf(prefs.alerts()) }
    var checkedAt by remember { mutableStateOf(prefs.lastAlertCheck) }
    var checking by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        // The website's alerts for all of Palestine join the list at once.
        runCatching { ps.weather.data.ServerAlerts.fetch() }.getOrNull()?.forEach { prefs.addAlert(it) }
        all = prefs.alerts()
        // Opening the history marks everything in it as seen (the home bell's dot goes out).
        prefs.alertsSeenAt = System.currentTimeMillis()
    }
    // «افحص الآن»: run the check, then show what it found once it reports back.
    LaunchedEffect(checking) {
        if (!checking) return@LaunchedEffect
        val before = prefs.lastAlertCheck
        repeat(40) {
            delay(1500)
            if (prefs.lastAlertCheck != before) { all = prefs.alerts(); checkedAt = prefs.lastAlertCheck; checking = false; return@LaunchedEffect }
        }
        checking = false
    }
    var filter by rememberSaveable { mutableStateOf<AlertType?>(null) }
    val list = all.filter { filter == null || it.type == filter }
    val dateFmt = DateTimeFormatter.ofPattern("d/M", Locale.US)

    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            ScreenHeader("التنبيهات السابقة", "آخر 30 يوماً · ${list.size} تنبيه", onBack) {
                if (all.isNotEmpty()) {
                    Box(
                        Modifier.size(44.dp).clip(CircleShape).background(Pw.Card)
                            .clickable(role = Role.Button, onClickLabel = "مسح السجل") { prefs.clearAlerts(); all = emptyList() },
                        contentAlignment = Alignment.Center,
                    ) { Icon(PwIcons.Trash, "مسح السجل", tint = Pw.Ink, modifier = Modifier.size(20.dp)) }
                }
            }
        }
        item {
            // The watch, made visible: when it last looked, and a way to look now.
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Pw.Card).padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        if (checkedAt == 0L) "لم يجرِ فحص بعد" else "آخر فحص ${ago(Instant.ofEpochMilli(checkedAt).atZone(ZoneId.systemDefault()))}",
                        fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                    )
                    Text("يفحص التطبيق المطر والصقيع والحر والرياح والغبار والزلازل كل 3 ساعات", fontSize = 12.sp, color = Pw.Muted)
                }
                Text(
                    if (checking) "جارٍ الفحص…" else "افحص الآن", color = Pw.Link, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable(enabled = !checking, role = Role.Button) {
                        AlertWorker.runNow(context); checking = true
                    }.padding(8.dp),
                )
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                PillButton("الكل", filter == null) { filter = null }
                // What the owner sends by hand comes first.
                (listOf(AlertType.EARLY, AlertType.GENERAL) + AlertType.entries.filter { it != AlertType.EARLY && it != AlertType.GENERAL })
                    .forEach { t -> PillButton(t.label, filter == t) { filter = t } }
            }
        }
        if (list.isEmpty()) item {
            Text(
                "لا توجد تنبيهات بعد. يفحص التطبيق التوقعات والزلازل كل 3 ساعات ويسجّل التنبيهات هنا.",
                color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp),
            )
        }
        var lastDate = ""
        list.forEach { a ->
            val date = Instant.ofEpochMilli(a.time).atZone(ZoneId.systemDefault()).toLocalDate()
            val label = when (date) {
                LocalDate.now() -> "اليوم"
                LocalDate.now().minusDays(1) -> "أمس"
                else -> date.format(dateFmt)
            }
            if (label != lastDate) {
                lastDate = label
                item { Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Pw.Muted, modifier = Modifier.padding(top = 4.dp)) }
            }
            item { AlertCard(a) }
        }
    }
}

@Composable
private fun AlertCard(a: AlertRecord) {
    val (tint, ink) = when (a.type) {
        AlertType.RAIN -> Pw.BlueTint to Pw.BlueInk
        AlertType.FROST -> Color(0xFFE4F1F5) to Color(0xFF1C5566)
        AlertType.HEAT -> Color(0xFFFBE7DF) to Color(0xFF8C2F12)
        AlertType.WIND -> Color(0xFFF3ECDD) to Color(0xFF6A4B12)
        AlertType.QUAKE -> Color(0xFFF1E6F3) to Color(0xFF5E2A6B)
        AlertType.EARLY -> Color(0xFFFDE2E0) to Color(0xFF8A1C12)
        AlertType.GENERAL -> Color(0xFFE3ECF7) to Color(0xFF1D3F6B)
        AlertType.MORNING -> Color(0xFFFFF1D6) to Color(0xFF7A4B00)
    }
    val (lvlBg, lvlFg) = when (a.level) {
        AlertLevel.INFO -> Color(0xFFEEF1EE) to Color(0xFF3A4A40)
        AlertLevel.WARN -> Pw.AmberTint to Pw.AmberInk
        AlertLevel.HIGH -> Pw.RedTint to Color(0xFF8C1D0E)
    }
    val icon = when (a.type) {
        AlertType.RAIN -> PwIcons.Drop
        AlertType.FROST -> PwIcons.Snowflake
        AlertType.HEAT -> PwIcons.Thermometer
        AlertType.WIND -> PwIcons.Wind
        AlertType.QUAKE -> PwIcons.Wave
        AlertType.EARLY -> PwIcons.Bell
        AlertType.GENERAL -> PwIcons.Info
        AlertType.MORNING -> PwIcons.Bell
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Pw.Card).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(tint), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = ink, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row {
                Text(a.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(
                    Instant.ofEpochMilli(a.time).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm", Locale.US)),
                    fontSize = 12.sp, color = Pw.Muted,
                )
            }
            Text("${a.cityName} · ${a.body}", fontSize = 13.sp, color = Pw.Muted)
            Text(
                a.level.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = lvlFg,
                modifier = Modifier.padding(top = 2.dp).clip(RoundedCornerShape(8.dp)).background(lvlBg).padding(horizontal = 8.dp, vertical = 2.dp),
            )
        }
    }
}

// ---------------------------------------------------------------- Currency

/** Which day the dollar and dinar are of: the bulletin's own date, and why it is not today's. */
@Composable
private fun RateDate(bulletin: String?) {
    val today = LocalDate.now(ZoneId.of("Asia/Hebron"))
    val day = bulletin?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val (title, note) = when {
        day == null -> "سعر مرجعي للدولار والدينار" to "ليس من نشرة سلطة النقد: تعذّر الوصول إليها الآن"
        day == today -> "أسعار اليوم، ${arabicDate(day)} ${day.year}" to "نشرة سلطة النقد الفلسطينية"
        else -> {
            val weekend = today.dayOfWeek == java.time.DayOfWeek.FRIDAY || today.dayOfWeek == java.time.DayOfWeek.SATURDAY
            "أسعار يوم ${arabicDate(day).replace("،", "")} ${day.year}" to
                "نشرة سلطة النقد الفلسطينية · " + if (weekend) "لا تصدر نشرة يومي الجمعة والسبت" else "لم تُنشر نشرة اليوم بعد"
        }
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = 0.14f))
            .border(1.dp, Color.White.copy(alpha = 0.22f), RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(PwIcons.Calendar, null, tint = Color.White, modifier = Modifier.size(22.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text(note, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
        }
    }
}

@Composable
fun CurrencyScreen(prefs: Prefs, onBack: () -> Unit) {
    val (load, refresh) = rememberLoad("rates") { CurrencyRepository.latest() }
    var amount by rememberSaveable { mutableStateOf("100") }
    var from by rememberSaveable { mutableStateOf("USD") }

    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item { ScreenHeader("أسعار العملات", "الذهب والمحروقات", onBack) }
            item {
                LoadBox(load, refresh) { rates ->
                    if (rates.usd != null && rates.jod != null) RateDate(rates.bulletinDate)
                    if (rates.usd != null && rates.jod != null) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        ShekelTile("الدولار", rates.usd, rates.usdBefore, Modifier.weight(1f))
                        ShekelTile("الدينار", rates.jod, rates.jodBefore, Modifier.weight(1f))
                    }
                    rates.gold?.let { GoldCard(it) }
                    rates.fuel?.let { FuelCard(it) }
                    val rate = rates.ilsPer[from]
                    val n = amount.replace(',', '.').toDoubleOrNull() ?: 0.0
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Pw.Panel).padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        OutlinedTextField(
                            value = amount, onValueChange = { amount = it.filter { c -> c.isDigit() || c == '.' || c == ',' } },
                            label = { Text("المبلغ") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            textStyle = androidx.compose.ui.text.TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold, textDirection = TextDirection.Ltr),
                            modifier = Modifier.fillMaxWidth(),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White, unfocusedTextColor = Color.White,
                                focusedLabelColor = Color.White, unfocusedLabelColor = Color.White.copy(alpha = 0.8f),
                                focusedBorderColor = Color.White, unfocusedBorderColor = Color.White.copy(alpha = 0.4f),
                                cursorColor = Color.White,
                            ),
                        )
                        CurrencyRepository.CODES.map { it.first }.chunked(4).forEach { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                row.forEach { code ->
                                    val sel = code == from
                                    Box(
                                        Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp))
                                            .background(if (sel) Color.White else Color.White.copy(alpha = 0.12f))
                                            .clickable(role = Role.RadioButton) { from = code },
                                        contentAlignment = Alignment.Center,
                                    ) { Text(code, color = if (sel) Color(0xFF17324A) else Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp) }
                                }
                            }
                        }
                        HorizontalDivider(color = Color.White.copy(alpha = 0.2f))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val name = CurrencyRepository.CODES.firstOrNull { it.first == from }?.second ?: from
                            Text("$amount $name =", color = Color.White.copy(alpha = 0.85f), fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Text(
                                if (rate == null) "—" else String.format(Locale.US, "%,.2f ₪", n * rate),
                                color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold,
                            )
                        }
                    }

                    ps.weather.ui.components.AdSlot("currency")

                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 4.dp)) {
                        CurrencyRepository.CODES.forEachIndexed { i, (code, name) ->
                            if (i > 0) HorizontalDivider(color = Pw.Line)
                            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(name, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                                    Text(code, fontSize = 12.sp, color = Pw.Muted)
                                }
                                val r = rates.ilsPer[code]
                                Text(
                                    if (r == null) "—" else String.format(Locale.US, if (r < 1) "%.3f ₪" else "%.2f ₪", r),
                                    fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(96.dp),
                                    textAlign = TextAlign.End,
                                )
                            }
                        }
                    }
                    Text(
                        (rates.bulletinDate?.let { "الدولار والدينار: نشرة سلطة النقد الفلسطينية ($it). بقية العملات أسعار مرجعية يومية." }
                            ?: "أسعار مرجعية يومية (${rates.updated.take(16)}).") + " أسعار الصرافين تختلف قليلاً.",
                        fontSize = 11.sp, color = Pw.Muted,
                    )
                }
            }
            item { NotifyCard { CurrencyToggle(prefs) } }
        }
    }
}


private fun money(x: Double, digits: Int = 2) = String.format(Locale.US, "%,.${digits}f", x)

/** ▲ red for dearer, ▼ green for cheaper; nothing for no change. */
@Composable
private fun Change(diff: Double, digits: Int = 2) {
    if (kotlin.math.abs(diff) < 0.005) return
    Text(
        "${if (diff > 0) "▲" else "▼"} ${money(kotlin.math.abs(diff), digits)}",
        fontSize = 12.sp, color = if (diff > 0) Color(0xFFD0503A) else Color(0xFF2FA36B),
    )
}

@Composable
private fun ShekelTile(name: String, r: ps.weather.data.ShekelRate, before: Double?, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(18.dp)).background(Pw.Card).padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(name, fontSize = 13.sp, color = Pw.Muted)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${money(r.mid)} ₪", fontSize = 22.sp, fontWeight = FontWeight.Bold)
            if (before != null) Change(r.mid - before)
        }
        if (r.buy != null && r.sell != null) Text("شراء ${money(r.buy, 3)} · بيع ${money(r.sell, 3)}", fontSize = 11.sp, color = Pw.Muted)
    }
}

@Composable
private fun GoldCard(g: ps.weather.data.Gold) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("الذهب", fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text("يتحدّث كل 15 دقيقة", fontSize = 11.sp, color = Pw.Muted)
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("$${money(g.usdOz, 0)}", fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Text("للأونصة عالمياً", fontSize = 13.sp, color = Pw.Muted)
        }
        @Composable
        fun line(a: String, b: String, c: String, head: Boolean = false) {
            HorizontalDivider(color = Pw.Line)
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                val size = if (head) 12.sp else 15.sp
                val color = if (head) Pw.Muted else Pw.Ink
                Text(a, fontSize = size, color = color, fontWeight = if (head) FontWeight.Normal else FontWeight.Bold, modifier = Modifier.width(56.dp))
                Text(b, fontSize = size, color = color, modifier = Modifier.weight(1f))
                Text(c, fontSize = size, color = color, modifier = Modifier.weight(1f))
            }
        }
        line("العيار", "غرام بالشيكل", "غرام بالدينار", head = true)
        g.karats.forEach { k -> line("${k.karat}", k.ils?.let { "${money(it, 1)} ₪" } ?: "—", k.jod?.let { "${money(it, 1)} د.أ" } ?: "—") }
        Text(
            "سعر الذهب الخام محلياً، محسوب من السعر العالمي وسعر صرف سلطة النقد. محلات الصاغة تضيف أجرة الصياغة (المصنعية) فوقه.",
            fontSize = 11.sp, color = Pw.Muted, lineHeight = 18.sp,
        )
    }
}

private val MONTHS_AR = listOf("كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول")

@Composable
private fun FuelCard(f: ps.weather.data.Fuel) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 4.dp)) {
            Text("المحروقات", fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            val m = f.month.drop(5).toIntOrNull()
            if (m != null && m in 1..12) Text("تسعيرة ${MONTHS_AR[m - 1]} ${f.month.take(4)}", fontSize = 11.sp, color = Pw.Muted)
        }
        f.items.forEach { i ->
            HorizontalDivider(color = Pw.Line)
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(i.name, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text("لكل ${i.unit}", fontSize = 12.sp, color = Pw.Muted)
                }
                i.previous?.let { Change(i.price - it) }
                Text("${money(i.price, if (i.price % 1.0 == 0.0) 0 else 2)} ₪", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Text("في الضفة الغربية، حسب ${f.source}. الأسهم: الفرق عن الشهر الماضي.", fontSize = 11.sp, color = Pw.Muted, modifier = Modifier.padding(top = 6.dp))
    }
}

package ps.weather.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.City
import ps.weather.data.FolkSeason
import ps.weather.data.FolkSeasons
import ps.weather.data.Prefs
import ps.weather.data.SolarForecast
import ps.weather.data.SolarSeasonsRepository
import ps.weather.data.SolarSystem
import ps.weather.ui.Text
import ps.weather.ui.arabicDate
import ps.weather.ui.arabicDayName
import ps.weather.ui.components.Load
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.RoundIconButton
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.Toggle
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt
import androidx.compose.material3.Text as RawText

// ---------------------------------------------------------------- «الطاقة الشمسية»

private fun kwh(v: Double): String = if (v >= 10) v.roundToInt().toString() else String.format(Locale.US, "%.1f", v)
private fun one(v: Double): String = String.format(Locale.US, "%.1f", v)

private fun dayKind(clear: Int?): String = when {
    clear == null -> ""
    clear >= 80 -> "يوم مشمس"
    clear >= 55 -> "يوم متوسط"
    clear >= 30 -> "يوم غائم جزئياً"
    else -> "يوم غائم"
}

private fun dayEmoji(code: Int?, clear: Int?): String {
    val c = code ?: 0
    val k = clear ?: 0
    return when {
        c >= 95 -> "⛈️"; c >= 61 -> "🌧️"; c >= 51 -> "🌦️"; k >= 80 -> "☀️"; k >= 50 -> "⛅"; else -> "☁️"
    }
}

/** Fill the battery today when tomorrow makes under 60% of today's. */
private fun batteryTip(fc: SolarForecast, s: SolarSystem): String? {
    val today = fc.days.getOrNull(0) ?: return null
    val tomorrow = fc.days.getOrNull(1) ?: return null
    if (!s.battery || today.kwh <= 0 || tomorrow.kwh >= today.kwh * 0.6) return null
    val sky = if ((tomorrow.code ?: 0) >= 51) "غائم وماطر" else "غائم"
    return "غداً $sky (${kwh(tomorrow.kwh * s.kw)} ك.و.س فقط): اشحن البطارية كاملة اليوم، وخفّف الأحمال غداً بعد العصر."
}

private val Gold = Color(0xFFF5A623)
private val GoldLight = Color(0xFFFFD27A)
private val Cloud = Color(0xFF8FA5B8)

@Composable
fun SolarScreen(city: City, prefs: Prefs, onEdit: () -> Unit, onBack: () -> Unit) {
    val s = prefs.solar ?: SolarSystem()
    val (load, refresh) = rememberLoad(city.id, s) { SolarSeasonsRepository.solar(city.lat, city.lon, s) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                ScreenHeader("الطاقة الشمسية", "إنتاج ألواحك المتوقع · ${city.name}", onBack) {
                    RoundIconButton(PwIcons.Edit, "تعديل منظومتي", onEdit)
                }
            }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("☀️ منظومتك: ${one(s.kw).removeSuffix(".0")} كيلوواط · باتجاه ${SolarSystem.FACING[s.facing]} · ميل ${SolarSystem.TILT_DEG[s.tilt]}°", fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Text("تعديل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clickable(onClick = onEdit).padding(6.dp))
                }
            }
            item { LoadBox(load, refresh) { fc -> SolarBody(fc, s) } }
        }
    }
}

@Composable
private fun SolarBody(fc: SolarForecast, s: SolarSystem) {
    val today = fc.days.firstOrNull() ?: return
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("اليوم، ${arabicDate(LocalDate.parse(today.date))}", fontSize = 12.sp, color = Pw.Muted)
                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        RawText(kwh(today.kwh * s.kw), fontSize = 34.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 36.sp)
                        Text("ك.و.س متوقعة", fontSize = 14.sp, modifier = Modifier.padding(bottom = 5.dp))
                    }
                    Text(dayKind(today.clear), fontSize = 13.sp)
                }
                ClearRing(today.clear ?: 0)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("الإنتاج ساعة بساعة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("ك.و", fontSize = 12.sp, color = Pw.Muted)
            }
            HourBars(fc, today.date, today.best?.from, today.best?.to)
        }
        today.best?.let { b ->
            SectionCard {
                Text("أفضل وقت للأجهزة الثقيلة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    KeyValue("من", b.from, Modifier.weight(1f))
                    KeyValue("حتى", b.to, Modifier.weight(1f))
                    KeyValue("الذروة", "${one(b.peak * s.kw)} ك.و", Modifier.weight(1f))
                }
                Text("الغسالة، السخان، المضخة، المكواة: شغّلها في هذه الساعات لتأخذ من الشمس لا من الشبكة أو البطارية.", fontSize = 13.sp)
            }
        }
        batteryTip(fc, s)?.let { tip ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Pw.AmberTint).padding(14.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                RawText("🔋", fontSize = 22.sp)
                Text(tip, fontSize = 13.sp, color = Pw.AmberInk)
            }
        }
        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("الأيام القادمة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("ك.و.س في اليوم", fontSize = 12.sp, color = Pw.Muted)
            }
            val top = max(0.01, fc.days.maxOf { it.kwh })
            fc.days.forEachIndexed { i, d ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (i == 0) "اليوم" else arabicDayName(LocalDate.parse(d.date)), fontSize = 14.sp, modifier = Modifier.width(64.dp))
                    RawText(dayEmoji(d.code, d.clear), fontSize = 15.sp, modifier = Modifier.width(24.dp))
                    Box(Modifier.weight(1f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(Pw.Line)) {
                        Box(Modifier.fillMaxWidth((d.kwh / top).toFloat().coerceIn(0.04f, 1f)).fillMaxHeight().clip(RoundedCornerShape(5.dp)).background(Brush.horizontalGradient(listOf(GoldLight, Gold))))
                    }
                    RawText(kwh(d.kwh * s.kw), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Pw.Ink, modifier = Modifier.width(40.dp), textAlign = TextAlign.End)
                }
            }
            val week = fc.days.sumOf { it.kwh } * s.kw
            Text(
                "مجموع الأسبوع ${kwh(week)} ك.و.س" + (s.price?.let { " ≈ ${(week * it).roundToInt()} ₪ توفير" } ?: ""),
                fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
            )
        }
        SectionCard {
            Text("في الشتاء والصيف", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text("الألواح في الشتاء تنتج نحو نصف إنتاج الصيف: نهار أقصر وشمس أخفض. نظّف الألواح بعد المطر المغبّر، ولا تتركها مظلّلة بشجرة أو خزان.", fontSize = 13.sp)
        }
        Text("التقدير تقريبي ويعتمد على كفاءة منظومتك وتظليلها.", fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun KeyValue(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier.clip(RoundedCornerShape(14.dp)).background(Pw.AmberTint).padding(horizontal = 10.dp, vertical = 8.dp)) {
        Text(label, fontSize = 12.sp, color = Pw.AmberInk)
        RawText(value, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Pw.AmberInk)
    }
}

@Composable
private fun ClearRing(pct: Int) {
    Box(Modifier.size(92.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(progress = { pct / 100f }, modifier = Modifier.size(92.dp), color = Pw.Sun, trackColor = Pw.Line, strokeWidth = 10.dp)
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            RawText("$pct%", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Pw.Ink)
            Text("من يوم صافٍ", fontSize = 10.sp)
        }
    }
}

/** Hour by hour from 6 to 17, left to right; cloudy hours grey, the best hours outlined. */
@Composable
private fun HourBars(fc: SolarForecast, date: String, from: String?, to: String?) {
    val hours = fc.hours.filter { it.time.startsWith(date) && it.time.substring(11, 13).toInt() in 6..17 }
    if (hours.isEmpty()) return
    val top = max(0.01, hours.maxOf { it.kw })
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column {
            Row(Modifier.fillMaxWidth().height(110.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                hours.forEach { h ->
                    val t = h.time.substring(11, 16)
                    val best = from != null && to != null && t >= from && t < to
                    val cloudy = h.kw < top * 0.35
                    Box(
                        Modifier.weight(1f).fillMaxHeight((h.kw / top).toFloat().coerceIn(0.03f, 1f))
                            .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp, bottomStart = 2.dp, bottomEnd = 2.dp))
                            .background(Brush.verticalGradient(if (cloudy) listOf(Color(0xFFC9D6E2), Cloud) else listOf(GoldLight, Gold)))
                            .then(if (best) Modifier.border(2.dp, Pw.Ink, RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp, bottomStart = 2.dp, bottomEnd = 2.dp)) else Modifier),
                    )
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                hours.filter { it.time.substring(11, 13).toInt() % 2 == 0 }.forEach {
                    RawText("${it.time.substring(11, 13).toInt()}", fontSize = 11.sp, color = Pw.Muted)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SolarSetupScreen(prefs: Prefs, city: City, onSaved: () -> Unit, onBack: () -> Unit) {
    val saved = prefs.solar
    var s by remember { mutableStateOf(saved ?: SolarSystem()) }
    var other by rememberSaveable { mutableStateOf(if (saved != null && saved.kw !in SolarSystem.SIZES) one(saved.kw) else "") }
    var price by rememberSaveable { mutableStateOf(saved?.price?.let { String.format(Locale.US, "%.2f", it) } ?: "0.55") }
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { ScreenHeader("منظومتي الشمسية", "تُحفظ على جهازك فقط", onBack) }
        item {
            SectionCard {
                Text("قدرة الألواح", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SolarSystem.SIZES.forEach { k -> PillButton("${one(k).removeSuffix(".0")} ك.و", other.isBlank() && s.kw == k) { other = ""; s = s.copy(kw = k) } }
                }
                OutlinedTextField(
                    value = other, onValueChange = { v -> other = v.filter { it.isDigit() || it == '.' }.take(5); other.toDoubleOrNull()?.takeIf { it in 0.5..100.0 }?.let { s = s.copy(kw = it) } },
                    label = { Text("رقم آخر (ك.و)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text("تجده على فاتورة التركيب أو العاكس (Inverter). أو: عدد الألواح × قدرة اللوح (مثلاً 10 × 550 واط = 5.5 ك.و).", fontSize = 12.sp, color = Pw.Muted)
            }
        }
        item {
            SectionCard {
                Text("اتجاه الألواح", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SolarSystem.FACING.forEach { (id, label) -> PillButton(label, s.facing == id) { s = s.copy(facing = id) } }
                }
                Text("الميل", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SolarSystem.TILT.forEach { (id, label) -> PillButton(label, s.tilt == id) { s = s.copy(tilt = id) } }
                }
            }
        }
        item {
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("عندي بطارية", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Toggle(s.battery, "عندي بطارية") { s = s.copy(battery = it) }
                }
                OutlinedTextField(
                    value = price, onValueChange = { v -> price = v.filter { it.isDigit() || it == '.' }.take(5) },
                    label = { Text("سعر الكيلوواط ساعة (₪)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text("المكان: ${city.name} (مكانك المختار في التطبيق)", fontSize = 13.sp, color = Pw.Muted)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                Box(
                    Modifier.fillMaxWidth().height(52.dp).clip(RoundedCornerShape(26.dp)).background(Pw.Selected)
                        .clickable(role = Role.Button) { prefs.solar = s.copy(price = price.toDoubleOrNull()?.takeIf { it in 0.0..5.0 }); onSaved() },
                    contentAlignment = Alignment.Center,
                ) { Text("حفظ", color = Pw.OnSelected, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
                if (saved != null) Text("احذف منظومتي من هذا الجهاز", color = Color(0xFFFF8A80), fontSize = 13.sp, modifier = Modifier.clickable { prefs.solar = null; onBack() }.padding(6.dp))
                Text("تُحفظ الإعدادات على هاتفك فقط.", fontSize = 11.sp, color = Pw.Muted)
            }
        }
    }
}

/** The home card, for those who set up their panels: today's output and the best hours. */
@Composable
fun SolarHomeCard(city: City, prefs: Prefs, onOpen: () -> Unit) {
    val s = prefs.solar ?: return
    val (load, _) = rememberLoad("solar_home", city.id, s) { SolarSeasonsRepository.solar(city.lat, city.lon, s) }
    val fc = (load as? Load.Ok)?.value ?: return
    val today = fc.days.firstOrNull() ?: return
    HomeCard(onOpen) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RawText("☀️", fontSize = 18.sp)
            Text("ألواحك الشمسية اليوم", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("التفاصيل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RawText(kwh(today.kwh * s.kw), fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 30.sp)
            Text("ك.و.س · ${dayKind(today.clear)} · ${today.clear ?: "—"}%", fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
        }
        val best = today.best?.let { "أفضل وقت للغسالة والسخان: ${it.from}–${it.to}" } ?: "لا شمس تُذكر اليوم."
        Text(best + if (batteryTip(fc, s) != null) " · غداً أضعف، اشحن البطارية اليوم." else "", fontSize = 13.sp)
    }
}

@Composable
internal fun HomeCard(onOpen: () -> Unit, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).clickable(role = Role.Button, onClick = onOpen).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

// ---------------------------------------------------------------- «المواسم الشعبية»

private val MONTHS_AR = listOf("كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول")
private fun dm(iso: String) = "${iso.substring(8, 10).toInt()} ${MONTHS_AR[iso.substring(5, 7).toInt() - 1]}"
private fun span(s: FolkSeason) = if (s.startDate.substring(5, 7) == s.endDate.substring(5, 7))
    "${s.startDate.substring(8, 10).toInt()}–${dm(s.endDate)}" else "${dm(s.startDate)} – ${dm(s.endDate)}"
private fun days(n: Int) = when { n == 1 -> "يوم واحد"; n == 2 -> "يومان"; n <= 10 -> "$n أيام"; else -> "$n يوماً" }
private val SEASON_COLORS = mapOf(
    "marbaniyeh" to Color(0xFF3D6D99), "dhabeh" to Color(0xFF5A7FA3), "bala" to Color(0xFF4F8FB3),
    "saud" to Color(0xFF5B9A6B), "khabaya" to Color(0xFF9A8A4F), "mustaqridat" to Color(0xFF6B5A8A),
)
private val Night = Brush.linearGradient(listOf(Color(0xFF2C5578), Color(0xFF1A3550)))
private val Quote = Color(0xFFFFD27A)

/** The page as a picture to share: the season now (its days left and rain), or the next one on its way. */
private fun seasonsShare(d: FolkSeasons, where: String): ps.weather.ui.PageShare? {
    val cur = d.seasons.find { it.id == d.current }
    val next = d.seasons.find { it.id == d.next }
    val date = arabicDate(LocalDate.parse(d.today))
    fun base(title: String, big: String, unit: String, tiles: List<ps.weather.ui.ShareTile>, saying: String?, message: String) = ps.weather.ui.PageShare(
        kind = "المواسم الشعبية", title = title, sub = "$where · $date", big = big, bigUnit = unit, tiles = tiles,
        text = saying?.let { "«$it»" }, footer = "كما عدّها أجدادنا", colors = ps.weather.ui.PageShare.WINTER, path = "seasons", message = message,
    )
    if (cur?.now != null) {
        val n = cur.now
        val left = cur.length - n.day
        return base(
            "${cur.name} · اليوم ${n.day} من ${cur.length}", "$left", "يوماً باقية",
            listOf(
                ps.weather.ui.ShareTile("المطر حتى الآن", "${n.rain.roundToInt()} ملم"),
                ps.weather.ui.ShareTile("المعدل حتى اليوم", "${n.normalSoFar.roundToInt()} ملم"),
                ps.weather.ui.ShareTile("تنتهي", dm(cur.endDate)),
            ),
            cur.sayings.firstOrNull(),
            "${cur.name} في $where: اليوم ${n.day} من ${cur.length}، وباقي ${days(left)}" + (cur.sayings.firstOrNull()?.let { " · «$it»" } ?: "") + " — طقس الوطن",
        )
    }
    if (next != null && next.startsIn != null) {
        val after = d.seasons.getOrNull(d.seasons.indexOf(next) + 1)
        return base(
            "${next.name} ${if (next.startsIn <= 21) "على الأبواب" else "القادمة"}", "${next.startsIn}", "يوماً حتى تبدأ",
            listOfNotNull(
                ps.weather.ui.ShareTile("أول أيامها", "${next.startDate.substring(8, 10).toInt()}/${next.startDate.substring(5, 7).toInt()}"),
                ps.weather.ui.ShareTile("مدتها", days(next.length)),
                after?.let { ps.weather.ui.ShareTile("بعدها", it.name) },
            ),
            next.sayings.firstOrNull(),
            "${next.name} بعد ${days(next.startsIn)} (${dm(next.startDate)})" + (next.sayings.firstOrNull()?.let { " · «$it»" } ?: "") + " — طقس الوطن",
        )
    }
    return null
}

@Composable
fun SeasonsScreen(city: City, onBack: () -> Unit, start: String? = null) {
    var open by rememberSaveable { mutableStateOf(start) }
    BackHandler(enabled = open != null) { open = null }
    val (load, refresh) = rememberLoad(city.id) { SolarSeasonsRepository.seasons(city.lat, city.lon) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                ScreenHeader("المواسم الشعبية", "كما عدّها أجدادنا · ${city.name}", { if (open != null) open = null else onBack() }) {
                    ps.weather.ui.PageShareButton { (load as? Load.Ok)?.value?.let { seasonsShare(it, it.place ?: city.name) } }
                }
            }
            item {
                LoadBox(load, refresh) { d ->
                    val s = d.seasons.find { it.id == open }
                    if (s != null) SeasonDetail(s, d.place ?: city.name) else SeasonsList(d, d.place ?: city.name) { open = it }
                }
            }
        }
    }
}

@Composable
private fun Hero(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Night).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) { CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides Color.White) { content() } }
}

@Composable
private fun Saying(text: String) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Color.White.copy(alpha = 0.07f))) {
        Box(Modifier.width(3.dp).height(40.dp).background(Quote))
        RawText("«$text»", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color.White, modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp))
    }
}

@Composable
private fun Counts(vararg items: Pair<String, String>) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items.forEach { (v, label) ->
            Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.1f)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                RawText(v, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White)
                Text(label, fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun SeasonsList(d: FolkSeasons, where: String, onOpen: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val cur = d.seasons.find { it.id == d.current }
        val next = d.seasons.find { it.id == d.next }
        if (cur?.now != null) {
            val n = cur.now
            Hero {
                Text(arabicDate(LocalDate.parse(d.today)), fontSize = 12.sp)
                Text("${cur.icon} ${cur.name} · اليوم ${n.day} من ${cur.length}", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Counts("${n.rain.roundToInt()}" to "ملم حتى الآن", "${n.normalSoFar.roundToInt()}" to "المعدل حتى اليوم", "${cur.length - n.day}" to "يوماً باقية")
                Saying(cur.sayings.first())
                Text(cur.about, fontSize = 13.sp)
            }
        } else if (next != null && next.startsIn != null) {
            Hero {
                Text(arabicDate(LocalDate.parse(d.today)), fontSize = 12.sp)
                Text("${next.name} ${if (next.startsIn <= 21) "على الأبواب" else "القادمة"}", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Counts(
                    "${next.startsIn}" to "يوماً حتى تبدأ", "${next.length}" to "يوماً مدتها",
                    "${next.startDate.substring(8, 10).toInt()}/${next.startDate.substring(5, 7).toInt()}" to "أول أيامها",
                )
                Saying(next.sayings.first())
                Text(next.about.substringBefore('.') + ".", fontSize = 13.sp)
            }
        }
        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("الشتاء في التقويم الشعبي", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("تقريبي", fontSize = 12.sp, color = Pw.Muted)
            }
            Timeline(d)
            Text("الخمسينية = السعود الأربعة (50 يوماً بعد المربعانية)", fontSize = 11.sp, color = Pw.Muted)
        }
        SectionCard {
            Text("المواسم", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            d.seasons.forEach { s ->
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).clickable(role = Role.Button) { onOpen(s.id) }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(Modifier.size(42.dp).clip(RoundedCornerShape(14.dp)).background(SEASON_COLORS[s.id] ?: Color.Gray), contentAlignment = Alignment.Center) {
                        RawText(s.icon, fontSize = 20.sp)
                    }
                    Column(Modifier.weight(1f)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(s.name, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            if (s.id == d.current) Text("الآن", fontSize = 11.sp, color = Pw.AmberInk, modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Pw.AmberTint).padding(horizontal = 6.dp, vertical = 1.dp))
                        }
                        Text("${if (s.extra) "آخر شباط وأول آذار" else span(s)} · «${s.short}»", fontSize = 12.sp, color = Pw.Muted)
                    }
                    Icon(PwIcons.Forward, null, tint = Pw.Muted, modifier = Modifier.size(18.dp))
                }
            }
        }
        Text(
            "المواعيد تقريبية بحسب التقويم الشعبي المتداول في فلسطين، وتختلف قليلاً بين منطقة وأخرى.",
            fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
        )
    }
}

/** 1 December to the end of سعد الخبايا, as coloured bands; today is marked. */
@Composable
private fun Timeline(d: FolkSeasons) {
    val main = d.seasons.filter { !it.extra }
    if (main.size < 2) return
    val first = LocalDate.parse(main[0].startDate).withDayOfMonth(1)
    val last = LocalDate.parse(main.last().endDate)
    val total = (last.toEpochDay() - first.toEpochDay() + 1).toFloat()
    fun w(a: LocalDate, b: LocalDate) = (b.toEpochDay() - a.toEpochDay() + 1) / total
    val short = mapOf("marbaniyeh" to "المربعانية", "dhabeh" to "ذابح", "bala" to "بلع", "saud" to "السعود", "khabaya" to "الخبايا")
    val bands = mutableListOf(Triple(w(first, LocalDate.parse(main[0].startDate).minusDays(1)), "أواخر الخريف", Color(0xFF7A6A55)))
    val m0s = LocalDate.parse(main[0].startDate); val m0e = LocalDate.parse(main[0].endDate)
    bands += Triple(w(m0s, m0e), short.getValue("marbaniyeh"), SEASON_COLORS.getValue("marbaniyeh"))
    val m1s = LocalDate.parse(main[1].startDate)
    if (m0e.plusDays(1).isBefore(m1s)) bands += Triple(w(m0e.plusDays(1), m1s.minusDays(1)), "", SEASON_COLORS.getValue("marbaniyeh"))
    main.drop(1).forEach { s -> bands += Triple(w(LocalDate.parse(s.startDate), LocalDate.parse(s.endDate)), short[s.id] ?: s.name, SEASON_COLORS[s.id] ?: Color.Gray) }
    val pos = (LocalDate.parse(d.today).toEpochDay() - first.toEpochDay()) / total
    Column {
        Box(Modifier.fillMaxWidth().height(44.dp)) {
            Row(Modifier.fillMaxWidth().height(44.dp).clip(RoundedCornerShape(12.dp))) {
                bands.forEach { (weight, label, color) ->
                    Box(Modifier.weight(weight).fillMaxHeight().background(color), contentAlignment = Alignment.Center) {
                        Text(label, fontSize = 10.sp, color = Color.White, textAlign = TextAlign.Center, lineHeight = 12.sp)
                    }
                }
            }
            if (pos in 0f..1f) {
                Row(Modifier.fillMaxWidth().height(44.dp)) {
                    if (pos > 0f) Box(Modifier.weight(pos))
                    Box(Modifier.width(3.dp).fillMaxHeight().background(Pw.Amber))
                    if (pos < 1f) Box(Modifier.weight(1f - pos))
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            listOf("كانون الأول", "كانون الثاني", "شباط", "آذار").forEach { Text(it, fontSize = 11.sp, color = Pw.Muted) }
        }
    }
}

@Composable
private fun SubRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 13.sp, color = Pw.Muted, modifier = Modifier.weight(1f))
        Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun SeasonDetail(s: FolkSeason, where: String) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Hero {
            Text("${s.icon} ${s.name}", fontSize = 19.sp, fontWeight = FontWeight.Bold)
            Text("${span(s)} · ${days(s.length)}", fontSize = 13.sp)
            s.sayings.forEach { Saying(it) }
            Text(s.about, fontSize = 13.sp)
        }
        s.now?.let { n ->
            SectionCard {
                Text("${s.name} هذا العام في $where", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                SubRow("اليوم", "${n.day} من ${s.length}")
                SubRow("المطر حتى الآن", "${n.rain.roundToInt()} ملم من معدل ${n.normalSoFar.roundToInt()} حتى اليوم")
                if (n.coming >= 1) SubRow("متوقع في الأيام القادمة", "≈ ${n.coming.roundToInt()} ملم")
                n.coldest?.let { SubRow("أبرد ليلة حتى الآن", "${it.t}° · ${dm(it.date)}") }
            }
        }
        s.normal?.let { nm ->
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${s.name} في $where عادةً", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Text("معدل 30 سنة", fontSize = 12.sp, color = Pw.Muted)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("العظمى" to "${nm.max}°", "الصغرى" to "${nm.min}°", "المطر" to "≈ ${nm.rain} ملم").forEach { (l, v) ->
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Pw.BlueTint).padding(horizontal = 10.dp, vertical = 8.dp)) {
                            Text(l, fontSize = 12.sp, color = Pw.BlueInk)
                            Text(v, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Pw.BlueInk)
                        }
                    }
                }
                SubRow("أيام ماطرة في المتوسط", days(nm.wet))
            }
        }
        s.last?.takeIf { it.complete }?.let { l ->
            SectionCard {
                Text("${s.name} الماضية (${l.year - 1}–${l.year})", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                val pct = s.normal?.rain?.takeIf { it > 0 }?.let { ((l.rain - it) / it * 100).roundToInt() }
                val verdict = when {
                    pct == null -> ""
                    pct >= 10 -> " · أكثر من المعدل $pct%"
                    pct <= -10 -> " · أقل من المعدل ${-pct}%"
                    else -> " · قريب من المعدل"
                }
                SubRow("المطر في $where", "${l.rain.roundToInt()} ملم$verdict")
                l.coldest?.let { SubRow("أبرد ليلة", "${it.t}° · ${dm(it.date)}") }
                if (s.id == "marbaniyeh" && pct != null) Text(if (pct >= -10) "«ربّعت» العام الماضي 🌧️" else "«قطّعت» العام الماضي ☀️", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        SectionCard {
            Text("نصائح الموسم", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            s.tips.forEach { Text(it, fontSize = 13.sp) }
        }
        Text("المواعيد والأرقام تقريبية.", fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

/** The home card: during a season, or in the three weeks before the المربعانية. */
@Composable
fun SeasonsHomeCard(city: City, onOpen: () -> Unit) {
    // The folk seasons are winter's: the card shows from 15 October to the end of March.
    val md = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Hebron")).let { it.monthValue * 100 + it.dayOfMonth }
    if (md in 401..1014) return
    val (load, _) = rememberLoad("seasons_home", city.id) { SolarSeasonsRepository.seasons(city.lat, city.lon) }
    val d = (load as? Load.Ok)?.value ?: return
    val cur = d.seasons.find { it.id == d.current }
    val next = d.seasons.find { it.id == d.next }
    if (cur?.now != null) {
        val n = cur.now
        HomeCard(onOpen) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText(cur.icon, fontSize = 18.sp)
                Text("${cur.name} · اليوم ${n.day} من ${cur.length}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("التفاصيل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("${n.rain.roundToInt()}", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 30.sp)
                Text("ملم المطر حتى الآن" + (cur.normal?.let { " من معدل ${it.rain}" } ?: ""), fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
            }
            Text("«${cur.short}»" + if (n.coming >= 5) ": والتوقعات تُظهر نحو ${n.coming.roundToInt()} ملم في الأيام القادمة." else "", fontSize = 13.sp)
        }
    } else if (next?.id == "marbaniyeh" && next.startsIn != null && next.startsIn <= 21) {
        HomeCard(onOpen) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("❄️", fontSize = 18.sp)
                Text("المربعانية بعد ${days(next.startsIn)}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("المواسم", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            Text("«${next.sayings.firstOrNull() ?: next.short}» · ${span(next)}", fontSize = 13.sp)
        }
    }
}

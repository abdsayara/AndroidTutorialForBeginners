package ps.weather.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.LocalContentColor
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.City
import ps.weather.data.Prefs
import ps.weather.data.Sea
import ps.weather.data.Well
import ps.weather.data.WellNext
import ps.weather.data.WellRain
import ps.weather.data.WellsSeaRepository
import ps.weather.data.wellState
import ps.weather.ui.Text
import ps.weather.ui.arabicDayName
import ps.weather.ui.clockWithPeriod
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
import ps.weather.ui.relativeDayName
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt
import androidx.compose.material3.Text as RawText

private val MONTHS_W = listOf("كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول")
private fun dmW(iso: String) = "${iso.substring(8, 10).toInt()} ${MONTHS_W[iso.substring(5, 7).toInt() - 1]}"
private fun m3(v: Double) = if (v >= 10) v.roundToInt().toString() else String.format(Locale.US, "%.1f", v).removeSuffix(".0")
private fun litres(v: Double) = String.format(Locale.US, "%,d", (v * 1000).roundToInt())
private fun spellDates(from: String?, to: String?, label: String) = when {
    from == null -> label
    to != null && to != from -> if (from.substring(5, 7) == to.substring(5, 7)) "${from.substring(8, 10).toInt()}–${dmW(to)}" else "${dmW(from)} – ${dmW(to)}"
    else -> dmW(from)
}
private fun whenDays(n: WellNext) = when {
    n.from == null -> "في الأيام القادمة"
    n.to != null && n.to != n.from -> "${relativeDayName(LocalDate.parse(n.from))}–${relativeDayName(LocalDate.parse(n.to))}"
    else -> relativeDayName(LocalDate.parse(n.from))
}
private val WaterTop = Color(0xFF5FB0FF)
private val WaterBottom = Color(0xFF1F74B0)

@Composable
private fun SubLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 13.sp, color = Pw.Muted, modifier = Modifier.weight(1f))
        Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}

// ---------------------------------------------------------------- «بئري»

@Composable
fun WellScreen(city: City, prefs: Prefs, onEdit: () -> Unit, onBack: () -> Unit) {
    val w = prefs.well ?: Well()
    val (load, refresh) = rememberLoad(city.id, w) { WellsSeaRepository.wells(city.lat, city.lon) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item { ScreenHeader("بئري", "حصاد مياه الأمطار · ${city.name}", onBack) { RoundIconButton(PwIcons.Edit, "تعديل البئر", onEdit) } }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("🏠 سطح ${w.area} م²" + (w.cap?.let { " · بئر $it م³" } ?: ""), fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Text("تعديل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clickable(onClick = onEdit).padding(6.dp))
                }
            }
            item { LoadBox(load, refresh) { d -> WellBody(w, d) } }
        }
    }
}

@Composable
private fun Tank(pct: Int) {
    Box(
        Modifier.size(96.dp, 124.dp).clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 22.dp, bottomEnd = 22.dp))
            .border(3.dp, Pw.Line, RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 22.dp, bottomEnd = 22.dp)),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Box(Modifier.fillMaxWidth().fillMaxHeight((pct / 100f).coerceIn(0f, 1f)).background(Brush.verticalGradient(listOf(WaterTop, WaterBottom))))
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { RawText("$pct%", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White) }
    }
}

@Composable
private fun WellBody(w: Well, d: WellRain) {
    val s = wellState(w, d)
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        if (s.vol != null && s.pct != null) {
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Tank(s.pct)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("في البئر تقريباً", fontSize = 12.sp, color = Pw.Muted)
                        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            RawText(m3(s.vol), fontSize = 32.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 34.sp)
                            Text("م³ من ${w.cap}", fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
                        }
                        Text("≈ ${litres(s.vol)} لتر" + (s.lasts?.let { " · تكفي عائلتك نحو $it يوماً" } ?: ""), fontSize = 13.sp)
                        s.last?.let { (_, g) ->
                            Text("+${m3(g)} م³ من المنخفض الأخير", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Pw.BlueInk,
                                modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Pw.BlueTint).padding(horizontal = 8.dp, vertical = 2.dp))
                        }
                    }
                }
                Text("تقدير من المطر على سطحك منذ آخر مرة ضبطت فيها المستوى (${dmW(w.setAt)})، ناقص الاستهلاك.", fontSize = 11.sp, color = Pw.Muted)
            }
        }
        val next = d.next
        if (next != null && s.nextLo != null && s.nextHi != null) {
            SectionCard {
                Text("🌧️ المنخفض القادم · ${whenDays(next)}", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                SubLine("مطر متوقع", "${next.min.roundToInt()}–${next.max.roundToInt()} ملم")
                SubLine("يجمع سطحك", "${m3(s.nextLo)}–${m3(s.nextHi)} م³")
                s.after?.let { Text("البئر سيصل نحو $it%.", fontSize = 12.sp, color = Pw.Muted) }
            }
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Pw.BlueTint).padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RawText("🧹", fontSize = 22.sp)
                Text("نظّف المزاريب قبل المطر وحوّل أول 10 دقائق منه بعيداً عن البئر: تغسل الغبار عن السطح.", fontSize = 13.sp, color = Pw.BlueInk)
            }
        }
        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("هذا الموسم", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("منذ ${dmW(d.seasonStart)}", fontSize = 12.sp, color = Pw.Muted)
            }
            SubLine("مطر الموسم في منطقتك", "${s.seasonMm.roundToInt()} ملم" + (d.normal?.let { " · المعدل السنوي $it" } ?: ""))
            SubLine("ما جمعه سطحك", "${m3(s.season)} م³")
            s.normal?.takeIf { it > 0 }?.let { n ->
                Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)).background(Pw.Line)) {
                    Box(Modifier.fillMaxWidth((s.season / n).toFloat().coerceIn(0.03f, 1f)).fillMaxHeight().clip(RoundedCornerShape(5.dp)).background(Brush.horizontalGradient(listOf(WaterBottom, WaterTop))))
                }
                Text("${(s.season / n * 100).roundToInt()}% من موسم كامل عادي (≈ ${m3(n)} م³)", fontSize = 12.sp, color = Pw.Muted)
            }
        }
        if (s.spells.isNotEmpty()) {
            SectionCard {
                Text("المنخفضات هذا الموسم", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                val top = max(1.0, s.spells.maxOf { it.first.mm })
                s.spells.forEach { (sp, g) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text(spellDates(sp.from, sp.to, sp.label), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            if (sp.station != null) RawText("محطة ${sp.station}", fontSize = 12.sp, color = Pw.Muted)
                            else Text("تقدير النموذج (لا محطة قريبة)", fontSize = 12.sp, color = Pw.Muted)
                        }
                        Box(Modifier.width(64.dp).height(10.dp).clip(RoundedCornerShape(5.dp)).background(Pw.Line)) {
                            Box(Modifier.fillMaxWidth((sp.mm / top).toFloat().coerceIn(0.04f, 1f)).fillMaxHeight().clip(RoundedCornerShape(5.dp)).background(Brush.horizontalGradient(listOf(WaterBottom, WaterTop))))
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text("${sp.mm.roundToInt()} ملم", fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            Text("جمع ${m3(g)} م³", fontSize = 12.sp, color = Pw.Muted)
                        }
                    }
                }
            }
        }
        val lost = ((1 - (Well.KEEP[w.roof] ?: 0.8)) * 100).roundToInt()
        Text("الحساب: كل 1 ملم مطر على 1 م² = 1 لتر، ناقص نحو $lost% تضيع (تبخّر، رشح، تسرّب).",
            fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WellSetupScreen(prefs: Prefs, city: City, onSaved: () -> Unit, onBack: () -> Unit) {
    val saved = prefs.well
    var w by remember { mutableStateOf(saved ?: Well()) }
    var other by rememberSaveable { mutableStateOf(if (saved != null && saved.area !in Well.AREAS) saved.area.toString() else "") }
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { ScreenHeader("إعداد البئر", "تُحفظ على جهازك فقط", onBack) }
        item {
            SectionCard {
                Text("مساحة السطح الذي يصبّ في البئر", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Well.AREAS.forEach { a -> PillButton("$a م²", other.isBlank() && w.area == a) { other = ""; w = w.copy(area = a) } }
                }
                OutlinedTextField(
                    value = other, onValueChange = { v -> other = v.filter { it.isDigit() }.take(4); other.toIntOrNull()?.takeIf { it in 10..5000 }?.let { w = w.copy(area = it) } },
                    label = { Text("رقم آخر (م²)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(),
                )
                Text("طول × عرض السطح (مثلاً 12 × 12.5 = 150 م²). أضف ساحة البيت إن كانت تصبّ فيه.", fontSize = 12.sp, color = Pw.Muted)
            }
        }
        item {
            SectionCard {
                Text("سعة البئر", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Well.CAPS.forEach { c -> PillButton("$c م³", w.cap == c) { w = w.copy(cap = c) } }
                    PillButton("لا أعرف", w.cap == null) { w = w.copy(cap = null) }
                }
                if (w.cap != null) {
                    Text("كم فيه الآن تقريباً؟", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Well.LEVELS.forEach { (v, label) -> PillButton(label, w.level == v) { w = w.copy(level = v) } }
                    }
                }
            }
        }
        item {
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("عدد أفراد الأسرة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    RoundIconButton(PwIcons.Minus, "أقل", { w = w.copy(people = max(1, w.people - 1)) }, size = 38.dp)
                    RawText("${w.people}", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Pw.Ink)
                    RoundIconButton(PwIcons.Plus, "أكثر", { w = w.copy(people = minOf(30, w.people + 1)) }, size = 38.dp)
                }
                Text("تستعمل مياه البئر لـ", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Well.USES.forEach { (id, label) -> PillButton(label, w.use == id) { w = w.copy(use = id) } }
                }
                Text("نوع السطح", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Well.ROOFS.forEach { (id, label) -> PillButton(label, w.roof == id) { w = w.copy(roof = id) } }
                }
                Text("المكان: ${city.name} (مكانك المختار في التطبيق)", fontSize = 13.sp, color = Pw.Muted)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                Box(
                    Modifier.fillMaxWidth().height(52.dp).clip(RoundedCornerShape(26.dp)).background(Pw.Selected).clickable(role = Role.Button) {
                        // A new level (or a first setup) starts the count from today; other changes keep it.
                        val fresh = saved == null || saved.level != w.level || saved.cap != w.cap
                        prefs.well = if (fresh) w.copy(setAt = LocalDate.now().toString()) else w
                        onSaved()
                    },
                    contentAlignment = Alignment.Center,
                ) { Text("حفظ", color = Pw.OnSelected, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
                if (saved != null) Text("احذف البئر من هذا الجهاز", color = Color(0xFFFF8A80), fontSize = 13.sp, modifier = Modifier.clickable { prefs.well = null; onBack() }.padding(6.dp))
                Text("تُحفظ الإعدادات على هاتفك فقط. اضبط المستوى من جديد متى عرفته بالضبط.", fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center)
            }
        }
    }
}

/** After a spell (within a week) or before one, for those who set up their well. */
@Composable
fun WellHomeCard(city: City, prefs: Prefs, onOpen: () -> Unit) {
    val w = prefs.well ?: return
    val (load, _) = rememberLoad("well_home", city.id, w) { WellsSeaRepository.wells(city.lat, city.lon) }
    val d = (load as? Load.Ok)?.value ?: return
    val s = wellState(w, d)
    val last = s.last
    val recent = last != null && runCatching { ChronoUnit.DAYS.between(LocalDate.parse(last.first.to ?: last.first.from), LocalDate.parse(d.today)) <= 7 }.getOrDefault(false)
    val next = d.next
    if (!recent && next == null) return
    HomeCard(onOpen) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RawText("💧", fontSize = 18.sp)
            Text(if (recent) "بئرك بعد المنخفض" else "بئرك والمنخفض القادم", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("التفاصيل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        if (recent && last != null) {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("+${m3(last.second)}", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 30.sp)
                Text("م³ (${litres(last.second)} لتر)" + (s.pct?.let { " · البئر ≈ $it%" } ?: ""), fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
            }
        } else s.pct?.let {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("$it%", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = Pw.Ink, lineHeight = 30.sp)
                Text("في البئر تقريباً", fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
            }
        }
        if (next != null && s.nextLo != null && s.nextHi != null) {
            Text("${if (recent) "والمنخفض القادم" else "المنخفض القادم"} ${whenDays(next)} قد يضيف ${m3(s.nextLo)}–${m3(s.nextHi)} م³.", fontSize = 13.sp)
        }
    }
}

// ---------------------------------------------------------------- «البحر»

private val STATE = mapOf("calm" to "هادئ", "moderate" to "متوسط", "rough" to "مضطرب")
private val STATE_ICON = mapOf("calm" to "✅", "moderate" to "〰️", "rough" to "🌊")
private val STATE_COLOR = mapOf("calm" to Color(0xFF4FB3A9), "moderate" to Color(0xFFE0B040), "rough" to Color(0xFFE07040))
private val STATE_BG = mapOf(
    "calm" to listOf(Color(0xFF2F8F86), Color(0xFF1D5F6A)),
    "moderate" to listOf(Color(0xFFA07A1F), Color(0xFF6E5216)),
    "rough" to listOf(Color(0xFF9A5B1F), Color(0xFF6E3D16)),
)
private val FROM = listOf("الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي")
private fun mm1(v: Double) = String.format(Locale.US, "%.1f", v)
private fun range(a: Double, b: Double) = if (kotlin.math.abs(a - b) < 0.15) "${mm1(b)} م" else "${mm1(a)}–${mm1(b)} م"
private fun hm(t: String) = clockWithPeriod(LocalTime.parse(t))

/** «مساء الخميس», «صباح الغد»… */
private fun partOfDay(iso: String): String {
    val h = iso.substring(11, 13).toInt()
    val date = LocalDate.parse(iso.substring(0, 10))
    val part = when { h < 5 -> "ليل"; h < 12 -> "صباح"; h < 17 -> "بعد ظهر"; else -> "مساء" }
    return when (date) {
        LocalDate.now() -> "$part اليوم"
        LocalDate.now().plusDays(1) -> "$part الغد"
        else -> "$part ${arabicDayName(date)}"
    }
}

private fun headline(s: Sea): Pair<String, String> {
    val from = s.now.waveDir?.let { " من ${FROM[(((it % 360) + 360) % 360 / 45).roundToInt() % 8]}" } ?: ""
    val risk = when (s.state) { "rough" -> " خطر على القوارب الصغيرة والسباحة."; "moderate" -> " انتبه للقوارب الصغيرة والسباحة."; else -> " مناسب للصيد والشاطئ." }
    return "البحر ${STATE[s.state]}" to "موج ${range(s.todayMin, s.todayMax)}$from.$risk"
}

private val BOATS = mapOf(
    "no" to "لا يُنصح بالإبحار بالقوارب الصغيرة (الحسكة): الموج عالٍ أو الرياح قوية.",
    "careful" to "الإبحار ممكن بحذر: تابع الموج والرياح قبل الخروج.",
    "yes" to "البحر مناسب للإبحار والصيد.",
)
private val SWIM = mapOf(
    "no" to "ممنوعة اليوم: تيارات ساحبة قوية مع هذا الموج.",
    "careful" to "بحذر وقرب الشاطئ فقط: الموج متوسط.",
    "yes" to "البحر هادئ ومناسب للسباحة.",
)

/** The page as a picture to share: the sea's state, wave, wind and water, and the best time to go out. */
private fun seaShare(s: Sea): ps.weather.ui.PageShare {
    val (title, line) = headline(s)
    val b = s.best
    val best = b?.let {
        val day = if (it.date == s.days.firstOrNull()?.date) "اليوم" else relativeDayName(LocalDate.parse(it.date))
        "$day أفضل نافذة: ${hm(it.from)} – ${hm(it.to)}."
    }
    return ps.weather.ui.PageShare(
        kind = "البحر", title = s.spot.name, sub = ps.weather.ui.shareDate(), headline = "🌊 $title",
        tiles = listOf(
            ps.weather.ui.ShareTile("الموج", "${mm1(s.now.wave)} م"),
            ps.weather.ui.ShareTile("الرياح", "${s.now.wind ?: "—"} كم/س"),
            ps.weather.ui.ShareTile("الماء", s.now.sst?.let { "${it.roundToInt()}°" } ?: "—"),
        ),
        text = listOfNotNull(line, best).joinToString("\n"), footer = "الموج والرياح لكل شاطئ",
        colors = ps.weather.ui.PageShare.SEA, path = "sea",
        message = "البحر في ${s.spot.name}: $title، موج ${mm1(s.now.wave)} م ورياح ${s.now.wind ?: "—"} كم/س" + (s.now.sst?.let { "، الماء ${it.roundToInt()}°" } ?: "") + " — طقس الوطن",
    )
}

@Composable
fun SeaScreen(city: City, prefs: Prefs, onBack: () -> Unit) {
    var spot by rememberSaveable { mutableStateOf(prefs.seaSpot) }
    val (load, refresh) = rememberLoad(city.id, spot) { WellsSeaRepository.sea(spot, city.lat, city.lon) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                ScreenHeader("البحر", "الموج والرياح وحرارة الماء", onBack) {
                    ps.weather.ui.PageShareButton { (load as? Load.Ok)?.value?.let { seaShare(it) } }
                }
            }
            item { LoadBox(load, refresh) { s -> SeaBody(s, prefs) { spot = it; prefs.seaSpot = it } } }
        }
    }
}

@Composable
private fun SeaBody(s: Sea, prefs: Prefs, onSpot: (String) -> Unit) {
    val (title, line) = headline(s)
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            s.spots.forEach { sp -> PillButton(sp.name, sp.id == s.spot.id) { onSpot(sp.id) } }
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(STATE_BG[s.state] ?: STATE_BG.getValue("calm"))).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            CompositionLocalProvider(LocalContentColor provides Color.White) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("🌊 $title", fontSize = 19.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    s.calms?.let { Text("يهدأ ${partOfDay(it)}", fontSize = 12.sp) }
                }
                Text(line, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        Triple("ارتفاع الموج", "${mm1(s.now.wave)} م", null),
                        Triple("الرياح", "${s.now.wind ?: "—"} كم/س", "${s.now.dir} · هبّات ${s.now.gust ?: "—"}"),
                        Triple("حرارة الماء", s.now.sst?.let { "${it.roundToInt()}°" } ?: "—", null),
                    ).forEach { (l, v, sub) ->
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.1f)).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(l, fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f))
                            RawText(v, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            if (sub != null) Text(sub, fontSize = 10.sp, color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center)
                        }
                    }
                }
            }
        }
        SectionCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("الموج خلال 48 ساعة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("متر", fontSize = 12.sp, color = Pw.Muted)
            }
            val top = max(2.5, s.chart.maxOfOrNull { it.wave } ?: 0.0)
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Column {
                    Row(Modifier.fillMaxWidth().height(90.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        s.chart.forEach { p ->
                            val st = if (p.wave < 1) "calm" else if (p.wave <= 1.5) "moderate" else "rough"
                            Box(Modifier.weight(1f).fillMaxHeight((p.wave / top).toFloat().coerceIn(0.04f, 1f)).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)).background(STATE_COLOR.getValue(st)))
                        }
                    }
                    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("الآن", fontSize = 11.sp, color = Pw.Muted)
                        s.chart.getOrNull(8)?.let { Text(partOfDay(it.time), fontSize = 11.sp, color = Pw.Muted) }
                        s.chart.getOrNull(15)?.let { Text(partOfDay(it.time), fontSize = 11.sp, color = Pw.Muted) }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                listOf("calm" to "هادئ (<1 م)", "moderate" to "متوسط", "rough" to "مضطرب (>1.5 م)").forEach { (k, l) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(STATE_COLOR.getValue(k)))
                        Text(l, fontSize = 11.sp, color = Pw.Muted)
                    }
                }
            }
        }
        SectionCard {
            Text("🎣 للصيادين", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text("اليوم: ${BOATS[s.boats] ?: ""}", fontSize = 13.sp)
            val b = s.best
            val today = s.days.firstOrNull()
            if (b != null) {
                val whenText = if (b.date == today?.date) "اليوم من ${hm(b.from)} حتى ${hm(b.to)}" else "${relativeDayName(LocalDate.parse(b.date))} أفضل نافذة: من ${hm(b.from)} حتى ${hm(b.to)}"
                Text("$whenText، موج ${mm1(b.wave)} م ورياح ${b.wind} كم/س.", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            } else Text("لا نافذة هادئة واضحة صباحاً في الأيام الثلاثة القادمة.", fontSize = 13.sp)
            if (today?.sunrise != null && today.sunset != null) SubLine("الشروق / الغروب", "${hm(today.sunrise)} · ${hm(today.sunset)}")
        }
        SectionCard {
            Text("🏖️ للسباحة والمشي على الشاطئ", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text((SWIM[s.swim] ?: "") + (s.now.sst?.let { " حرارة الماء ${it.roundToInt()}°." } ?: ""), fontSize = 13.sp)
        }
        SectionCard {
            Text("الأيام القادمة", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            s.days.forEachIndexed { i, d ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (i == 0) "اليوم" else arabicDayName(LocalDate.parse(d.date)), fontSize = 14.sp, modifier = Modifier.width(58.dp))
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(STATE[d.state] ?: "", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = STATE_COLOR[d.state] ?: Pw.Ink)
                        RawText(STATE_ICON[d.state] ?: "", fontSize = 13.sp)
                    }
                    Text(range(d.waveMin, d.waveMax), fontSize = 13.sp, modifier = Modifier.width(78.dp))
                    Text("${d.dir} ${d.wind ?: ""}", fontSize = 12.sp, color = Pw.Muted, modifier = Modifier.width(100.dp))
                }
            }
        }
        SectionCard {
            Text("تنبيهات البحر", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            var rough by remember { mutableStateOf(prefs.seaRoughAlert) }
            var calm by remember { mutableStateOf(prefs.seaCalmAlert) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("نبّهني حين يضطرب البحر", fontSize = 14.sp, modifier = Modifier.weight(1f))
                Toggle(rough, "نبّهني حين يضطرب البحر") { rough = it; prefs.seaRoughAlert = it; prefs.seaSpot = prefs.seaSpot ?: s.spot.id }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("نبّهني بأيام الصيد الهادئة", fontSize = 14.sp, modifier = Modifier.weight(1f))
                Toggle(calm, "نبّهني بأيام الصيد الهادئة") { calm = it; prefs.seaCalmAlert = it; prefs.seaSpot = prefs.seaSpot ?: s.spot.id }
            }
            RawText("📍 ${s.spot.name}", fontSize = 13.sp, color = Pw.Muted)
        }
        Text("للإرشاد فقط: اتّبع تعليمات الجهات الرسمية والدفاع المدني.",
            fontSize = 11.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

/** For places near the coast (a beach within 15 km), or once a beach was chosen. */
@Composable
fun SeaHomeCard(city: City, prefs: Prefs, onOpen: () -> Unit) {
    val chosen = prefs.seaSpot
    val (load, _) = rememberLoad("sea_home", city.id, chosen) { WellsSeaRepository.sea(chosen, city.lat, city.lon) }
    val s = (load as? Load.Ok)?.value ?: return
    if (chosen == null && (s.km ?: 99) > 15) return
    HomeCard(onOpen) {
        if (s.state == "calm") {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("🌊", fontSize = 18.sp)
                Text("البحر هادئ اليوم · ${s.spot.name}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            }
            val best = s.best?.takeIf { it.date == s.days.firstOrNull()?.date }?.let { " أفضل وقت للصيد حتى ${hm(it.to)}." } ?: ""
            Text("موج ${mm1(s.now.wave)} م · رياح ${s.now.dir} ${s.now.wind ?: ""} كم/س" + (s.now.sst?.let { " · الماء ${it.roundToInt()}°" } ?: "") + "." + best, fontSize = 13.sp)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RawText("🌊", fontSize = 18.sp)
                Text("البحر ${STATE[s.state]} · موج ${mm1(s.todayMax)} م", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("التفاصيل", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("الموج ${mm1(s.now.wave)} م", "الرياح ${s.now.wind ?: "—"} ${s.now.dir}", "الماء ${s.now.sst?.roundToInt() ?: "—"}°").forEach {
                    Text(it, fontSize = 12.sp, color = Pw.BlueInk, modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Pw.BlueTint).padding(horizontal = 8.dp, vertical = 3.dp))
                }
            }
            Text((if (s.boats == "no") "لا يُنصح بالإبحار اليوم." else "أبحر بحذر.") + (s.calms?.let { " يهدأ البحر ${partOfDay(it)}." } ?: ""), fontSize = 13.sp)
        }
    }
}

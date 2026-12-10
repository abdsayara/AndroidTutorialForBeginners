package ps.weather.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import ps.weather.data.City
import ps.weather.data.Farm
import ps.weather.data.FarmCatalog
import ps.weather.data.FarmCrop
import ps.weather.data.FarmCurve
import ps.weather.data.FarmRepository
import ps.weather.data.FarmReport
import ps.weather.data.Locator
import ps.weather.data.Prefs
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.RoundIconButton
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.SectionCard
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.theme.Pw

private val HAZ_ICON = mapOf("frost" to "❄️", "rain" to "🌧️", "wind" to "💨", "heat" to "🔥")
private val TOPO_SHORT = mapOf("valley" to "وادٍ", "plain" to "سهل", "slope" to "سفح", "peak" to "قمة")

/** A small status pill, with fixed colours that read on every sky. */
@Composable
internal fun FarmTag(text: String, kind: String) {
    val (bg, fg) = when (kind) {
        "risk", "postpone", "bad" -> Color(0xFFFFD9D2) to Color(0xFF8C1D0E)
        "watch", "caution", "warn" -> Color(0xFFFFE9C2) to Color(0xFF5C3800)
        else -> Color(0xFFCFF5E1) to Color(0xFF0B5E39)
    }
    Text(text, color = fg, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal = 10.dp, vertical = 2.dp))
}

private val STATE_LABEL = mapOf("risk" to "مهدَّد", "watch" to "انتبه", "safe" to "آمن")

@Composable
private fun Badge(icon: ImageVector) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = Pw.Link, modifier = Modifier.size(22.dp))
    }
}

// ---------------------------------------------------------------- the card on the farming page

/** An invitation to set up the farm, or the farm's state at a glance. */
@Composable
fun FarmCard(prefs: Prefs, onOpen: () -> Unit) {
    val farm = remember { prefs.farm }
    val (load, _) = rememberLoad(farm) { FarmRepository.report(farm ?: error("no farm")) }
    SectionCard(Modifier.clickable(role = Role.Button, onClick = onOpen)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Badge(PwIcons.Leaf)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("مزرعتي", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                if (farm == null) {
                    Text("أضف أرضك ومحاصيلك، فنحذّرك قبل الصقيع والحر والرياح على أرضك أنت، لا على المدينة فقط.", fontSize = 13.sp, color = Pw.Muted)
                } else {
                    val h = (load as? ps.weather.ui.components.Load.Ok<FarmReport>)?.value?.hazards?.firstOrNull()
                    if (h != null) FarmTag("${HAZ_ICON[h.type] ?: ""} ${h.title}", "bad")
                    else Text(
                        if (load is ps.weather.ui.components.Load.Ok) "محاصيلك بأمان خلال اليوم والنصف القادمين" else "${farm.name} · ${farm.crops.size} محاصيل",
                        fontSize = 13.sp, color = Pw.Muted,
                    )
                }
            }
            if (farm != null) Icon(PwIcons.Forward, null, tint = Pw.Muted, modifier = Modifier.size(20.dp))
        }
        if (farm == null) {
            Text(
                "أضف مزرعتي", color = Pw.OnAction, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Pw.Action).padding(vertical = 12.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
            Text("بلا تسجيل ولا رقم هاتف · تُحفظ على جهازك فقط", fontSize = 11.sp, color = Pw.Faint,
                modifier = Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
    }
}

// ---------------------------------------------------------------- the farm

/**
 * The page as a picture to share: the field work and what is said about it. Only the nearest town
 * is named, never the farm's own name or where exactly it is.
 */
private fun farmShare(r: FarmReport, farm: Farm): ps.weather.ui.PageShare {
    val town = ps.weather.data.nearestCity(farm.lat, farm.lon).name
    val first = r.hazards.firstOrNull()
    val lines = buildList {
        add(first?.let { "${it.title}: ${it.text}" } ?: "محاصيلك بأمان: لا صقيع ولا حرّ ولا رياح شديدة على الأرض في اليوم والنصف القادمين.")
        r.work.take(2).forEach { add("${it.title}: ${it.headline}") }
    }
    return ps.weather.ui.PageShare(
        kind = "مزرعتي · أعمال الحقل", title = town, sub = ps.weather.ui.shareDate(),
        tiles = r.work.take(4).map { ps.weather.ui.ShareTile(it.title, it.pill) },
        text = lines.joinToString("\n"), footer = "تنبيهات زراعية لأرضك", colors = ps.weather.ui.PageShare.FARM, path = "farming",
        message = "أعمال الحقل اليوم قرب $town: " + r.work.joinToString(" · ") { "${it.title} ${it.pill}" } + " — طقس الوطن",
    )
}

@Composable
fun FarmScreen(prefs: Prefs, onEdit: () -> Unit, onBack: () -> Unit) {
    val farm = remember { prefs.farm }
    if (farm == null) { androidx.compose.runtime.LaunchedEffect(Unit) { onEdit() }; return }
    val (load, refresh) = rememberLoad(farm) { FarmRepository.report(farm) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                ScreenHeader("مزرعتي", "${farm.name} · ${TOPO_SHORT[farm.topo] ?: ""}", onBack) {
                    ps.weather.ui.PageShareButton { (load as? ps.weather.ui.components.Load.Ok)?.value?.let { farmShare(it, farm) } }
                    RoundIconButton(PwIcons.Edit, "تعديل مزرعتي", onEdit)
                }
            }
            item {
                LoadBox(load, refresh) { r -> FarmReportView(r) }
            }
        }
    }
}

@Composable
private fun FarmReportView(r: FarmReport) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val first = r.hazards.firstOrNull()
        if (first != null) {
            val shape = RoundedCornerShape(22.dp)
            Column(
                Modifier.fillMaxWidth().clip(shape)
                    .background(if (first.level == "high") Color(0xFF78140A).copy(alpha = 0.42f) else Color(0xFF462800).copy(alpha = 0.42f))
                    .border(1.dp, if (first.level == "high") Color(0xFFFF9F90).copy(alpha = 0.55f) else Color(0xFFFFC870).copy(alpha = 0.55f), shape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                FarmTag(if (first.level == "high") "خطر" else "تحذير", "bad")
                Text("${HAZ_ICON[first.type] ?: ""} ${first.title}", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Color.White)
                Text(first.text, fontSize = 14.sp, color = Color.White.copy(alpha = 0.92f))
                if (first.type == "frost") r.curve?.let { NightCurve(it) }
            }
        } else {
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Badge(PwIcons.Leaf)
                    Column(Modifier.weight(1f)) {
                        Text("محاصيلك بأمان", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Text("لا صقيع ولا حرّ ولا رياح شديدة ولا أمطار غزيرة على أرضك خلال اليوم والنصف القادمين.", fontSize = 13.sp, color = Pw.Muted)
                    }
                }
                r.curve?.let { NightCurve(it) }
            }
        }
        r.hazards.drop(1).forEach { h ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Pw.AmberTint).padding(14.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(HAZ_ICON[h.type] ?: "", fontSize = 18.sp)
                Column {
                    Text(h.title, fontWeight = FontWeight.SemiBold, color = Pw.AmberInk)
                    Text(h.text, fontSize = 13.sp, color = Pw.AmberInk)
                }
            }
        }
        r.crops.forEach { c ->
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        androidx.compose.ui.text.buildAnnotatedString {
                            withStyle(androidx.compose.ui.text.SpanStyle(fontWeight = FontWeight.SemiBold, fontSize = 15.sp)) { append(c.name) }
                            withStyle(androidx.compose.ui.text.SpanStyle(color = Pw.Muted, fontSize = 12.sp)) { append(" · ${c.systemLabel}") }
                        },
                        modifier = Modifier.weight(1f),
                    )
                    FarmTag(STATE_LABEL[c.state] ?: c.state, c.state)
                }
                c.steps.forEachIndexed { i, s ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("${i + 1}.", fontSize = 13.sp, color = Pw.Link, fontWeight = FontWeight.SemiBold)
                        Text(s, fontSize = 13.sp, color = Pw.Muted)
                    }
                }
                c.note?.let { Text(it, fontSize = 13.sp, color = Pw.Muted) }
            }
        }
        SectionCard {
            Text("أعمال الحقل", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            r.work.forEachIndexed { i, w ->
                if (i > 0) HorizontalDivider(color = Pw.Line)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    Badge(when (w.key) { "water" -> PwIcons.Drop; "spray" -> PwIcons.Wind; else -> PwIcons.Leaf })
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(w.title, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            FarmTag(w.pill, w.status)
                        }
                        Text(w.headline, fontSize = 13.sp)
                        Text(w.whenText, fontSize = 12.sp, color = Pw.Muted)
                    }
                }
            }
        }
        Text(
            "تقدير تقريبي لحرارة النبات من التوقعات وطبيعة أرضك وطريقة زراعتك. آخر فحص ${r.checkedAt.substringAfter('T').take(5)}.",
            fontSize = 11.sp, color = Pw.Faint, modifier = Modifier.fillMaxWidth(),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
    }
}

/** The night's temperature at the plants against the crop's limit; time runs right to left. */
@Composable
private fun NightCurve(c: FarmCurve) {
    if (c.points.size < 3) return
    val tm = rememberTextMeasurer()
    val min = c.points.minBy { it.second }
    val ink = Color.White
    val limitColor = Color(0xFFFF9F90)
    Canvas(
        Modifier.fillMaxWidth().height(110.dp).semantics { contentDescription = "حرارة ${c.crop} خلال الليل، أدناها ${min.second}° عند ${min.first}" },
    ) {
        val padX = 18.dp.toPx(); val top = 8.dp.toPx(); val bottom = 22.dp.toPx()
        val w = size.width - 2 * padX; val h = size.height - top - bottom
        val vals = c.points.map { it.second } + c.limit
        val lo = vals.min() - 1; val hi = vals.max() + 1
        fun x(i: Int) = padX + w - i.toFloat() / (c.points.size - 1) * w
        fun y(v: Double) = top + ((1 - (v - lo) / (hi - lo)) * h).toFloat()
        drawLine(limitColor, Offset(padX, y(c.limit)), Offset(padX + w, y(c.limit)), 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 9f)))
        val label = tm.measure(ps.weather.i18n.tr("حدّ ${c.crop.substringBefore(" (")} ${c.limit}°"), TextStyle(color = limitColor, fontSize = 10.sp))
        drawText(label, topLeft = Offset(padX + w - label.size.width, y(c.limit) + 3))
        val path = Path().apply { c.points.forEachIndexed { i, p -> if (i == 0) moveTo(x(i), y(p.second)) else lineTo(x(i), y(p.second)) } }
        drawPath(path, ink, style = Stroke(2.5.dp.toPx()))
        val mi = c.points.indexOf(min)
        drawCircle(ink, 3.5.dp.toPx(), Offset(x(mi), y(min.second)))
        val ml = tm.measure(ps.weather.i18n.tr("${min.second}°"), TextStyle(color = ink, fontSize = 11.sp, fontWeight = FontWeight.SemiBold))
        drawText(ml, topLeft = Offset(x(mi) - ml.size.width / 2, y(min.second) - ml.size.height - 4))
        c.points.forEachIndexed { i, p ->
            if (i % 3 != 0) return@forEachIndexed
            val t = tm.measure(ps.weather.i18n.tr(p.first), TextStyle(color = ink.copy(alpha = 0.75f), fontSize = 10.sp))
            drawText(t, topLeft = Offset(x(i) - t.size.width / 2, size.height - t.size.height))
        }
    }
}

// ---------------------------------------------------------------- setting up

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FarmSetupScreen(prefs: Prefs, city: City, onSaved: () -> Unit, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val saved = remember { prefs.farm }
    var name by remember { mutableStateOf(saved?.name ?: city.name) }
    var lat by remember { mutableStateOf(saved?.lat ?: city.lat) }
    var lon by remember { mutableStateOf(saved?.lon ?: city.lon) }
    var topo by remember { mutableStateOf(saved?.topo ?: "plain") }
    val crops = remember { mutableStateListOf<FarmCrop>().apply { saved?.crops?.let { addAll(it) } } }
    var message by remember { mutableStateOf<String?>(null) }
    var locating by remember { mutableStateOf(false) }
    val (load, refresh) = rememberLoad(Unit) { FarmRepository.catalog() }

    fun locate() {
        locating = true; message = null
        scope.launch {
            Locator.locatePlace(context)
                .onSuccess { name = it.name; lat = it.lat; lon = it.lon }
                .onFailure { message = it.message }
            locating = false
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.any { it }) locate() else message = "لم يُسمح بالوصول إلى موقعك"
    }

    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { ScreenHeader("إعداد مزرعتي", "تُحفظ على جهازك فقط", onBack) }
        item {
            LoadBox(load, refresh) { cat ->
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SectionCard {
                        Text("أين أرضك؟", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(PwIcons.Pin, null, tint = Pw.Link, modifier = Modifier.size(18.dp))
                            Text(name, fontWeight = FontWeight.Medium)
                        }
                        ActionButton(if (locating) "جارٍ تحديد موقعك…" else "استخدم موقعي الآن (وأنا في الأرض)", PwIcons.Locate, primary = false) {
                            if (locating) return@ActionButton
                            val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                                ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                            if (ok) locate() else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                        }
                        Text(
                            "أو مكاني المختار في التطبيق: ${city.name}", color = Pw.Link, fontSize = 14.sp,
                            modifier = Modifier.clickable(role = Role.Button) { name = city.name; lat = city.lat; lon = city.lon }.padding(vertical = 6.dp),
                        )
                        message?.let { Text(it, fontSize = 13.sp, color = Pw.Red) }
                    }
                    SectionCard {
                        Text("طبيعة الأرض", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        cat.topography.chunked(2).forEach { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                row.forEach { t ->
                                    val on = t.id == topo
                                    Column(
                                        Modifier.weight(1f).heightIn(min = 72.dp).clip(RoundedCornerShape(16.dp))
                                            .background(if (on) Color.White else Color.White.copy(alpha = 0.06f))
                                            .border(1.dp, if (on) Color.White else Pw.Border, RoundedCornerShape(16.dp))
                                            .clickable(role = Role.RadioButton) { topo = t.id }.padding(10.dp),
                                    ) {
                                        Text(t.label, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = if (on) Color(0xFF17324A) else Pw.Ink)
                                        Text(t.hint, fontSize = 11.sp, color = if (on) Color(0xFF3A4F63) else Pw.Muted)
                                    }
                                }
                            }
                        }
                    }
                    CropsCard(cat, crops)
                    ActionButton("احفظ مزرعتي", null, primary = true, enabled = crops.isNotEmpty()) {
                        prefs.farm = Farm(name, lat, lon, topo, crops.toList())
                        onSaved()
                    }
                    if (saved != null) Text(
                        "احذف مزرعتي من هذا الجهاز", color = Pw.Red, fontSize = 14.sp,
                        modifier = Modifier.align(Alignment.CenterHorizontally).clickable(role = Role.Button) { prefs.farm = null; onBack() }.padding(10.dp),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CropsCard(cat: FarmCatalog, crops: MutableList<FarmCrop>) {
    var category by remember { mutableStateOf(cat.categories.first().first) }
    var crop by remember { mutableStateOf<String?>(null) }
    var system by remember { mutableStateOf<String?>(null) }
    SectionCard {
        Text("محاصيلك", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        if (crops.isEmpty()) Text("لم تضف محاصيل بعد.", fontSize = 13.sp, color = Pw.Muted)
        crops.toList().forEach { c ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${cat.crop(c.crop)?.name ?: c.crop} · ${cat.systemShort(c.system)}", modifier = Modifier.weight(1f), fontSize = 14.sp)
                RoundIconButton(PwIcons.Trash, "احذف ${cat.crop(c.crop)?.name ?: ""}", { crops.remove(c) }, size = 38.dp)
            }
        }
        HorizontalDivider(color = Pw.Line)
        Text("أضف محصولاً", fontSize = 13.sp, color = Pw.Muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            cat.categories.forEach { (id, label) ->
                PillButton(label.substringBefore(" ("), selected = id == category) { category = id; crop = null; system = null }
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            cat.crops.filter { it.category == category }.forEach { c ->
                PillButton(c.name, selected = c.id == crop) { crop = c.id; system = c.systems.firstOrNull() }
            }
        }
        val def = crop?.let { cat.crop(it) }
        if (def != null) {
            Text("طريقة زراعة ${def.name}", fontSize = 13.sp, color = Pw.Muted)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                (def.systems + cat.systems.map { it.id }.filter { it !in def.systems }).forEach { s ->
                    PillButton(cat.systems.first { it.id == s }.label, selected = s == system) { system = s }
                }
            }
            ActionButton("أضف ${def.name}", PwIcons.Plus, primary = false, enabled = system != null) {
                val fc = FarmCrop(def.id, system ?: return@ActionButton)
                if (fc !in crops && crops.size < 12) crops.add(fc)
                crop = null; system = null
            }
        }
    }
}

@Composable
private fun ActionButton(text: String, icon: ImageVector?, primary: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(shape)
            .background(if (primary) Pw.Action.copy(alpha = if (enabled) 1f else 0.5f) else Color(0xFF041424).copy(alpha = 0.35f))
            .border(1.dp, if (primary) Color.Transparent else Color.White.copy(alpha = 0.3f), shape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        if (icon != null) Icon(icon, null, tint = if (primary) Pw.OnAction else Color.White, modifier = Modifier.size(18.dp))
        Text(text, fontWeight = FontWeight.SemiBold, color = if (primary) Pw.OnAction else Color.White)
    }
}

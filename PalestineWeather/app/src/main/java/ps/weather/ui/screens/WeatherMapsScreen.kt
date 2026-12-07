package ps.weather.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import ps.weather.data.CITIES
import ps.weather.data.WeatherMapsRepository
import ps.weather.data.WeatherMapsRepository.Legend
import ps.weather.data.WeatherMapsRepository.Station
import ps.weather.ui.arabicDate
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PillRow
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.RoundIconButton
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.fetchImage
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.hourLabel
import ps.weather.ui.map.PalestineShape
import ps.weather.ui.relativeDayName
import ps.weather.ui.theme.Pw
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.cos
import kotlin.math.roundToInt

// «خرائط الطقس»: IMS's forecast and observation maps, under our own outline, Arabic city names and legends.

private val Hebron: ZoneId = ZoneId.of("Asia/Hebron")

/** The shape's projection (PalestineShape): x = (lon − 34.1)·92·cos 31.5°, y = (33.4 − lat)·92. */
private val K = cos(Math.toRadians(31.5))
private fun px(lat: Double, lon: Double) = Offset(((lon - 34.1) * 92 * K).toFloat(), ((33.4 - lat) * 92).toFloat())
/** What the maps show: Palestine with a little sea (map units). */
private const val VX = -2f
private const val VY = 30f
private const val VW = 134f
private const val VH = 200f
private val LABELLED = setOf("ramallah", "jenin", "tulkarm", "qalqilya", "jericho", "gaza", "rafah", "khanyounis", "bethlehem", "hebron")

private fun localTime(iso: String): LocalDateTime? = runCatching { LocalDateTime.ofInstant(Instant.parse(iso), Hebron) }.getOrNull()
private fun whenText(iso: String?): String = iso?.let(::localTime)?.let { "${relativeDayName(it.toLocalDate())} ${hourLabel(it)}" } ?: ""

private fun colorFor(legend: Legend, v: Double): Color {
    var c = legend.steps.firstOrNull()?.color ?: 0xFF888888
    for (s in legend.steps) if (v >= s.from) c = s.color
    return Color(c)
}
private fun inkOn(c: Color) = if (0.299f * c.red + 0.587f * c.green + 0.114f * c.blue > 0.59f) Color(0xFF0D1B2A) else Color.White

private enum class WmTab(val label: String) { FORECAST("خرائط التوقعات"), OBS("خرائط القياسات"), TABLES("جداول النماذج") }

private data class ObsLayer(val id: String, val name: String, val legend: String, val gauges: Boolean, val value: (Station) -> Double?, val text: (Double) -> String)
private fun one(v: Double) = if (v >= 10) v.roundToInt().toString() else String.format(Locale.US, "%.1f", v).removeSuffix(".0")
private val OBS = listOf(
    ObsLayer("temp", "الحرارة", "temp", false, { it.temp }) { "${it.roundToInt()}°" },
    ObsLayer("rh", "الرطوبة", "rh", false, { it.rh }) { "${it.roundToInt()}" },
    ObsLayer("wind", "الرياح", "wind", false, { it.wind }) { "${it.roundToInt()}" },
    ObsLayer("gust", "الهبّات", "wind", false, { it.gust }) { "${it.roundToInt()}" },
    ObsLayer("rain24", "مطر 24 ساعة", "rain", false, { s -> s.rain24h?.takeIf { it > 0 } }, ::one),
    ObsLayer("rainDay", "المطر اليومي", "rain", true, { s -> s.day?.takeIf { it > 0 } }, ::one),
    ObsLayer("season", "منذ بداية الموسم", "season", true, { it.season }) { "${it.roundToInt()}" },
    ObsLayer("percent", "من المعدل", "percent", true, { it.percent }) { "${it.roundToInt()}٪" },
    ObsLayer("synoptic", "الخرائط السينوبتية", "", false, { null }) { "" },
)
private val OBS_NOTES = mapOf(
    "temp" to "درجة الحرارة الآن بالدرجات المئوية.",
    "rh" to "الرطوبة النسبية الآن (٪).",
    "wind" to "متوسط سرعة الرياح في آخر عشر دقائق (كم/س).",
    "gust" to "أقوى هبّة رياح في آخر عشر دقائق (كم/س).",
    "rain24" to "كمية المطر في آخر 24 ساعة (ملم)، للمحطات التي سجّلت مطراً.",
    "rainDay" to "كمية المطر في آخر يوم مكتمل (ملم).",
    "season" to "مجموع المطر منذ بداية الموسم بالملّيمتر.",
    "percent" to "مجموع المطر حتى الآن نسبةً إلى المعدل العام للفترة نفسها.",
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WeatherMapsScreen(city: ps.weather.data.City, onBack: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf(WmTab.FORECAST) }
    var fcLayer by rememberSaveable { mutableStateOf("temp") }
    var obsLayer by rememberSaveable { mutableStateOf("temp") }
    var frame by rememberSaveable { mutableIntStateOf(0) }
    var rainFrame by rememberSaveable { mutableIntStateOf(0) }
    var rainModel by rememberSaveable { mutableStateOf("icon") }
    var rainMode by rememberSaveable { mutableStateOf("six") }
    var rainPeriod by rememberSaveable { mutableStateOf("all") }
    var playing by remember { mutableStateOf(false) }
    val (mapsLoad, mapsRetry) = rememberLoad("weather_maps") { WeatherMapsRepository.maps() }
    val needObs = tab == WmTab.OBS && obsLayer != "synoptic"
    val (obsLoad, obsRetry) = rememberLoad("weather_obs", needObs) {
        if (needObs) WeatherMapsRepository.observations().map<WeatherMapsRepository.Obs?> { it } else ps.weather.data.Fetched(null, false, 0L)
    }

    val needEc = tab == WmTab.TABLES
    var model by rememberSaveable { mutableStateOf("ecmwf") }
    val (ecLoad, ecRetry) = rememberLoad("model_table", city.id, needEc, model) {
        if (needEc) WeatherMapsRepository.modelTable(model, city.lat, city.lon) else ps.weather.data.Fetched(emptyList(), false, 0L)
    }

    PullRefresh(
        when { needEc -> ecLoad; needObs -> obsLoad; else -> mapsLoad },
        { if (needEc) ecRetry() else { mapsRetry(); if (needObs) obsRetry() } },
    ) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { ScreenHeader("خرائط الطقس", "توقعات وقياسات", onBack) }
            item {
                PillRow(WmTab.entries, tab, { it.label }) { tab = it; playing = false }
            }
            item { ps.weather.ui.components.AdSlot("weather-maps") }
            if (tab == WmTab.FORECAST) item {
                LoadBox(mapsLoad, mapsRetry) { m ->
                    val names = m.layers.map { it.id to it.name } + (if (m.rain != null) listOf("rain6" to "المطر (كل 6 ساعات)") else emptyList())
                    if (names.none { it.first == fcLayer }) fcLayer = names.firstOrNull()?.first ?: "temp"
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        names.forEach { (id, name) -> PillButton(name, id == fcLayer) { fcLayer = id; playing = false } }
                    }
                    val layer = m.layers.firstOrNull { it.id == fcLayer }
                    if (layer != null) {
                        val i = frame.coerceIn(0, layer.frames.lastIndex)
                        LaunchedEffect(playing, layer.id) {
                            while (playing) { delay(800); frame = (frame + 1) % layer.frames.size }
                        }
                        MapCard {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(whenText(layer.frames[i].time), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                                Text("نموذج ICON · تشغيل ${whenText(m.run)}", fontSize = 12.sp, color = Pw.Muted)
                            }
                            val pic by produceState<ImageBitmap?>(null, layer.frames[i].url) { value = fetchImage(layer.frames[i].url, 1600) }
                            // The next hours load ahead, so the motion runs smoothly.
                            LaunchedEffect(layer.id, i) { for (k in 1..2) layer.frames.getOrNull(i + k)?.let { fetchImage(it.url, 1600) } }
                            PalestineCanvas(under = { drawPicture(pic, m.bbox) })
                            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                RoundIconButton(if (playing) PwIcons.Pause else PwIcons.Play, if (playing) "إيقاف" else "تشغيل", onClick = { playing = !playing })
                                Slider(
                                    value = i.toFloat(), onValueChange = { playing = false; frame = it.roundToInt() },
                                    valueRange = 0f..layer.frames.lastIndex.toFloat().coerceAtLeast(1f),
                                    colors = SliderDefaults.colors(thumbColor = Pw.Link, activeTrackColor = Pw.Link),
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            m.legends[layer.legend]?.let { LegendBar(it) }
                            Text("توقعات كل ساعة لخمسة أيام", fontSize = 12.sp, color = Pw.Muted)
                        }
                    } else m.rain?.let { r ->
                        val total = rainMode == "total"
                        // The totals always have the three models; the 6-hour list can lack one.
                        val models = if (total) TOTAL_MODEL_NAMES else r.models
                        if (models.none { it.first == rainModel }) rainModel = models.first().first
                        val i = rainFrame.coerceIn(0, r.frames.lastIndex)
                        val f = r.frames[i]
                        val url = f.maps[rainModel] ?: f.maps.values.first()
                        MapCard {
                            PillRow(models.map { it.first }, rainModel, { id -> models.first { it.first == id }.second }) { rainModel = it }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                PillButton("كل 6 ساعات", !total) { rainMode = "six" }
                                PillButton("المجموع التراكمي", total) { rainMode = "total" }
                            }
                            if (total) {
                                RainTotalSection(rainModel, rainPeriod, ::whenText) { rainPeriod = it }
                                return@MapCard
                            }
                            val end = localTime(f.time)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("المطر المتوقع ${end?.let { relativeDayName(it.toLocalDate()) } ?: ""}", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                                if (end != null) Text("من ${hourLabel(end.minusHours(6))} حتى ${hourLabel(end)}", fontSize = 12.sp, color = Pw.Muted)
                            }
                            CroppedPicture(url, r.cropTop, 0f, maxWidthFraction = 0.85f)
                            Slider(
                                value = i.toFloat(), onValueChange = { rainFrame = it.roundToInt() },
                                valueRange = 0f..r.frames.lastIndex.toFloat().coerceAtLeast(1f), steps = (r.frames.size - 2).coerceAtLeast(0),
                                colors = SliderDefaults.colors(thumbColor = Pw.Link, activeTrackColor = Pw.Link),
                            )
                            m.legends["rain"]?.let { LegendBar(it) }
                            Text("كمية المطر المتجمعة خلال ست ساعات، بحسب ثلاثة نماذج: ICON وCOSMO وECMWF (المركز الأوروبي). تشغيل ${whenText(r.run)}", fontSize = 12.sp, color = Pw.Muted)
                        }
                        if (total) {
                            Box(Modifier.height(12.dp))
                            MapCard { RainTotalsCompare(::whenText) }
                        }
                    }
                }
            }
            if (tab == WmTab.OBS) item {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OBS.forEach { o -> PillButton(o.name, o.id == obsLayer) { obsLayer = o.id } }
                }
            }
            if (tab == WmTab.OBS && obsLayer == "synoptic") item {
                LoadBox(mapsLoad, mapsRetry) { m ->
                    m.synoptic.forEach { s ->
                        MapCard {
                            Text(s.name, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                            Text("تحليل ${whenText(s.time)} · يُحدَّث مرة يومياً", fontSize = 12.sp, color = Pw.Muted)
                            CroppedPicture(s.url, s.cropTop, s.cropBottom)
                            Text(
                                (if (s.id == "upper") "خطوط الارتفاع المتساوي لسطح الضغط 500 ملّيبار (نحو 5.5 كم فوق سطح البحر)، بالديكامتر."
                                else "خطوط الضغط المتساوي بالملّيبار.") + " H مرتفع جوي · L منخفض جوي.",
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
            }
            if (needObs) item {
                LoadBox(obsLoad, obsRetry) { obs ->
                    if (obs == null) return@LoadBox
                    val o = OBS.first { it.id == obsLayer }
                    val stations = if (o.gauges) obs.gauges else obs.stations
                    val legend = obs.legends[o.legend]
                    // Our own stations' rain today, on the 24-hour rain map.
                    val ours = if (o.id == "rain24") obs.ours.mapNotNull { s -> s.today?.takeIf { it > 0 }?.let { s to it } } else emptyList()
                    MapCard {
                        val next = obs.rainDate?.let { runCatching { LocalDate.parse(it).plusDays(1) }.getOrNull() }
                        val day = obs.rainDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                        val sub = when {
                            !o.gauges -> obs.time?.let { t -> "آخر قياس " + DateTimeFormatter.ofPattern("HH:mm", Locale.US).withZone(Hebron).format(Instant.parse(t)) } ?: ""
                            o.id == "rainDay" && day != null && next != null -> "من صباح ${arabicDate(day)} حتى صباح ${arabicDate(next)}"
                            next != null -> "حتى صباح ${arabicDate(next)}"
                            else -> ""
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(o.name, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                            Text(sub, fontSize = 12.sp, color = Pw.Muted)
                        }
                        if (stations.isEmpty() || legend == null) {
                            Text("لا توجد قياسات متاحة الآن.", color = Pw.Muted)
                        } else {
                            val measurer = rememberTextMeasurer()
                            PalestineCanvas(land = true) { cityBoxes, pxToUnits ->
                                val placed = cityBoxes.toMutableList()
                                val inView = { p: Offset -> p.x > VX + 2 && p.x < VX + VW - 2 && p.y > VY + 3 && p.y < VY + VH - 2 }
                                // Our own stations first (outlined in white), then IMS's, the largest values first.
                                val list = ours.map { (s, v) -> Triple(true, v, px(s.lat, s.lon)) } +
                                    stations.mapNotNull { s -> o.value(s)?.let { Triple(false, it, px(s.lat, s.lon)) } }.sortedByDescending { it.second }
                                list.filter { inView(it.third) }.forEach { (mine, v, p) ->
                                    // IMS's stations are thinned out; ours move beside a name or a neighbour, with a line to their place.
                                    val at = (if (mine) NUDGES else NUDGES.take(1)).map { Offset(p.x + it.first, p.y + it.second) }
                                        .firstOrNull { q -> placed.none { overlaps(it, floatArrayOf(q.x - 3.2f, q.y - 2f, q.x + 3.2f, q.y + 2f)) } }
                                        ?: return@forEach
                                    placed += floatArrayOf(at.x - 3.2f, at.y - 2f, at.x + 3.2f, at.y + 2f)
                                    val c = colorFor(legend, v)
                                    if (mine && at != p) {
                                        drawLine(Color.White, p, at, strokeWidth = 0.35f)
                                        drawCircle(Color.White, 0.7f, p)
                                    }
                                    drawRoundRect(c, Offset(at.x - 3.1f, at.y - 1.9f), Size(6.2f, 3.8f), androidx.compose.ui.geometry.CornerRadius(1.9f))
                                    if (mine) drawRoundRect(Color.White, Offset(at.x - 3.1f, at.y - 1.9f), Size(6.2f, 3.8f), androidx.compose.ui.geometry.CornerRadius(1.9f), style = androidx.compose.ui.graphics.drawscope.Stroke(0.6f))
                                    val label = measurer.measure(ps.weather.i18n.tr(o.text(v)), TextStyle(fontSize = 9.sp, fontWeight = FontWeight.Bold, color = inkOn(c)))
                                    // Text is measured in pixels; the map is drawn in map units.
                                    withTransform({ scale(pxToUnits, pxToUnits, at) }) {
                                        drawText(label, topLeft = Offset(at.x - label.size.width / 2f, at.y - label.size.height / 2f))
                                    }
                                }
                            }
                            LegendBar(legend)
                        }
                        Text(OBS_NOTES[o.id] ?: "", fontSize = 12.sp)
                        if (ours.isNotEmpty()) Text(
                            "محطات الطقس في التطبيق (بإطار أبيض): مطر اليوم منذ منتصف الليل (" + ours.joinToString("، ") { it.first.name.removePrefix("محطة ") } + ").",
                            fontSize = 12.sp,
                        )
                        Text("قياسات محطات الطقس", fontSize = 12.sp, color = Pw.Muted)
                    }
                }
            }
            if (needEc) item {
                PillRow(listOf("ecmwf", "gfs"), model, { it.uppercase() }) { model = it }
            }
            if (needEc) item {
                LoadBox(ecLoad, ecRetry) { rows -> MapCard { EcmwfTable(city.name, model, rows) } }
            }
        }
    }
}

/** Where one of our stations may go when its own place is taken (east first: city names run west). */
private val NUDGES = listOf(0f to 0f, 7f to 0f, 7f to -4.4f, 7f to 4.4f, 0f to -4.4f, 0f to 4.4f, 14f to 0f, 7f to -8.8f, 7f to 8.8f)

private fun overlaps(a: FloatArray, b: FloatArray) = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

@Composable
private fun MapCard(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) { content() }
}

/**
 * Palestine in map units: `under` draws first (a picture or the land), then the outline, region
 * lines, lakes and city names; `over` draws on top and gets the boxes the city names take.
 */
@Composable
private fun PalestineCanvas(land: Boolean = false, under: DrawScope.() -> Unit = {}, over: DrawScope.(boxes: List<FloatArray>, pxToUnits: Float) -> Unit = { _, _ -> }) {
    val outer = remember { PathParser().parsePathString(PalestineShape.OUTER).toPath() }
    val regions = remember { PalestineShape.REGION_LINES.map { PathParser().parsePathString(it).toPath() } }
    val lakes = remember { PalestineShape.LAKES.map { PathParser().parsePathString(it).toPath() } }
    val cities = remember { CITIES.filter { it.major || it.id in LABELLED } }
    val measurer = rememberTextMeasurer()
    val ink = Color(0xFF0D1B2A)
    val labels = remember(measurer) {
        cities.map { it to measurer.measure(ps.weather.i18n.tr(it.name), TextStyle(fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = ink)) }
    }
    Box(Modifier.fillMaxWidth().aspectRatio(VW / VH).clip(RoundedCornerShape(16.dp)).background(Color(0xFF16324C)).clipToBounds()) {
        Canvas(Modifier.fillMaxSize()) {
            val s = size.width / VW
            withTransform({ translate(-VX * s, -VY * s); scale(s, s, Offset.Zero) }) {
                if (land) drawPath(outer, Color(0xFF2A4560))
                under()
                drawPath(outer, ink, style = Stroke(0.7f))
                regions.forEach { drawPath(it, ink.copy(alpha = 0.8f), style = Stroke(0.45f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(1.4f, 1f)))) }
                lakes.forEach { drawPath(it, Color(0xFF6FA8D6)); drawPath(it, ink, style = Stroke(0.3f)) }
                val boxes = labels.map { (c, t) ->
                    val p = px(c.lat, c.lon)
                    drawCircle(Color.White, 1.5f, p)
                    drawCircle(ink, 1.1f, p)
                    val w = t.size.width / s
                    val h = t.size.height / s
                    withTransform({ scale(1f / s, 1f / s, Offset(p.x - 2f - w, p.y - h / 2)) }) {
                        drawText(t, topLeft = Offset(p.x - 2f - w, p.y - h / 2))
                    }
                    floatArrayOf(p.x - 2.4f - w, p.y - h / 2 - 0.4f, p.x + 1.6f, p.y + h / 2 + 0.4f)
                }
                over(boxes, 1f / s)
            }
        }
        MapMark(Color.White)
    }
}

/** The source, small in the map's bottom right corner (the maps' data is IMS's). */
@Composable
private fun androidx.compose.foundation.layout.BoxScope.MapMark(color: Color) {
    Text(
        "IMS", fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = color.copy(alpha = 0.7f),
        modifier = Modifier.align(androidx.compose.ui.AbsoluteAlignment.BottomRight).padding(horizontal = 6.dp, vertical = 3.dp),
    )
}

/** A forecast picture stretched over its box (west, south, east, north). */
private fun DrawScope.drawPicture(pic: ImageBitmap?, bbox: List<Double>) {
    if (pic == null || bbox.size < 4) return
    val tl = px(bbox[3], bbox[0])
    val br = px(bbox[1], bbox[2])
    withTransform({ translate(tl.x, tl.y); scale((br.x - tl.x) / pic.width, (br.y - tl.y) / pic.height, Offset.Zero) }) {
        drawImage(pic)
    }
}

/** A picture with its English captions cut off (shares of its height at the top and bottom). */
@Composable
private fun CroppedPicture(url: String, top: Float, bottom: Float, maxWidthFraction: Float = 1f) {
    val pic by produceState<ImageBitmap?>(null, url) { value = fetchImage(url, 1600) }
    val p = pic
    val ratio = if (p != null) p.height.toFloat() / p.width else 0.7f
    Box(Modifier.fillMaxWidth(), contentAlignment = androidx.compose.ui.Alignment.Center) {
        Box(
            Modifier.fillMaxWidth(maxWidthFraction).aspectRatio(1f / (ratio * (1f - top - bottom)))
                .clip(RoundedCornerShape(12.dp)).background(Color.White),
        ) {
            if (p != null) Canvas(Modifier.fillMaxSize()) {
                val y0 = (p.height * top).roundToInt()
                val h = (p.height * (1f - top - bottom)).roundToInt()
                drawImage(p, srcOffset = IntOffset(0, y0), srcSize = IntSize(p.width, h), dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()))
            }
            MapMark(Color(0xFF333333))
        }
    }
}

/** The colour scale, low to high from left to right, with every other value written under it. */
@Composable
private fun LegendBar(legend: Legend) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("${legend.title} (${legend.unit})", fontSize = 13.sp)
        androidx.compose.runtime.CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Column {
                Row(Modifier.fillMaxWidth().height(14.dp).clip(RoundedCornerShape(6.dp))) {
                    legend.steps.forEach { Box(Modifier.weight(1f).height(14.dp).background(Color(it.color))) }
                }
                Row(Modifier.fillMaxWidth()) {
                    legend.steps.forEachIndexed { k, st ->
                        Text(
                            if (k % 2 == 0) (if (st.from % 1.0 == 0.0) st.from.toInt().toString() else st.from.toString()) else "",
                            fontSize = 10.sp, color = Pw.Muted, maxLines = 1, softWrap = false, modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- «جداول النماذج»: ECMWF and GFS

private val EC_COLUMNS = listOf(
    "الحرارة" to "2 م", "حرارة 850" to "~1.5 كم", "الضغط" to "ملّيبار", "الرطوبة" to "٪", "رطوبة 700" to "~3 كم ٪",
    "مطر 6 س" to "ملم", "مطر متراكم" to "ملم", "ارتفاع 500" to "ديكامتر", "السماكة" to "1000–500",
)

/** The ECMWF table: the hour column stays put, the values scroll sideways together (one scroll for every day). */
@Composable
private fun EcmwfTable(place: String, model: String, rows: List<WeatherMapsRepository.EcRow>) {
    val gfs = model == "gfs"
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(place, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        Text("${if (gfs) "النموذج الأمريكي (GFS)" else "النموذج الأوروبي (ECMWF)"}، كل 6 ساعات لأسبوع", fontSize = 12.sp, color = Pw.Muted)
    }
    if (rows.isEmpty()) { Text("الجدول غير متاح الآن.", color = Pw.Muted); return }
    val scroll = androidx.compose.foundation.rememberScrollState()
    val hourW = 52.dp
    val cellW = 62.dp
    fun v(x: Double?) = x?.let { if (it == Math.rint(it)) it.toLong().toString() else String.format(Locale.US, "%.1f", it) } ?: "—"
    @Composable fun cell(text: String, color: Color = Color.White, bold: Boolean = false, size: Int = 13) =
        Text(text, Modifier.width(cellW), fontSize = size.sp, color = color, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, textAlign = androidx.compose.ui.text.style.TextAlign.Center, maxLines = 1)
    // Header: names and units.
    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Text("الساعة", Modifier.width(hourW), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        Column(Modifier.horizontalScroll(scroll)) {
            Row { EC_COLUMNS.forEach { cell(it.first, bold = true, size = 11) } }
            Row { EC_COLUMNS.forEach { cell(it.second, Pw.Muted, size = 10) } }
        }
    }
    val days = rows.groupBy { it.time.atZone(Hebron).toLocalDate() }
    days.forEach { (date, list) ->
        val rel = ps.weather.ui.relativeDayName(date)
        Text(
            if (rel == "اليوم" || rel == "غداً") "$rel، ${arabicDate(date)}" else arabicDate(date),
            fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Pw.Muted, modifier = Modifier.padding(top = 4.dp),
        )
        Row {
            Column(Modifier.width(hourW)) {
                list.forEach { r -> Text(ps.weather.ui.hourLabel(r.time.atZone(Hebron).toLocalDateTime()), Modifier.padding(vertical = 5.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
            }
            Column(Modifier.horizontalScroll(scroll)) {
                list.forEach { r ->
                    Row(Modifier.padding(vertical = 5.dp)) {
                        cell(r.t2m?.let { "${v(it)}°" } ?: "—"); cell(r.t850?.let { "${v(it)}°" } ?: "—")
                        cell(v(r.pressure)); cell(v(r.rh)); cell(v(r.rh700))
                        cell(r.rain?.let { v(it) } ?: "", if ((r.rain ?: 0.0) > 0) Color(0xFF4FB3FF) else Color.White, bold = (r.rain ?: 0.0) > 0)
                        cell(v(r.total)); cell(v(r.h500))
                        cell(v(r.thick), if ((r.thick ?: 999.0) <= 540) Color(0xFF8FD0FF) else Color.White, bold = (r.thick ?: 999.0) <= 540)
                    }
                }
            }
        }
    }
    Text("اسحب الجدول يميناً ويساراً لرؤية بقية الأعمدة.", fontSize = 12.sp, color = Pw.Muted)
    Text("الحرارة على ارتفاع مترين، وحرارة 850 على ارتفاع نحو 1.5 كم (مستوى 850 ملّيبار): هبوطها تحت الصفر يعني كتلة هوائية باردة. الضغط عند سطح البحر. رطوبة 700 على ارتفاع نحو 3 كم: ارتفاعها مع المطر يعني منخفضاً نشطاً.", fontSize = 12.sp)
    Text("المطر المتراكم مجموع المطر منذ أول سطر في الجدول. ارتفاع 500 ارتفاع مستوى 500 ملّيبار بالديكامتر (نحو 5.5 كم): انخفاضه يعني أن منخفضاً علوياً يقترب. السماكة بين مستويي 1000 و500 ملّيبار: كلما قلّت كان الجو أبرد، وما دون 540 تقريباً (بالأزرق) يدلّ على هواء بارد جداً قد يسمح بتساقط الثلج على المرتفعات.", fontSize = 12.sp)
}

package ps.weather.ui.map

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.graphics.Path
import ps.weather.data.Strike
import ps.weather.data.LightningRepository
import ps.weather.data.Lightning
import androidx.compose.ui.semantics.selected
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Slider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.graphics.ImageBitmap
import ps.weather.data.ImageryRepository
import ps.weather.data.MapImagery
import ps.weather.ui.components.fetchImage
import kotlin.math.atan
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.tan
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.core.content.ContextCompat
import ps.weather.data.CITIES
import ps.weather.data.City
import ps.weather.data.CityNow
import ps.weather.data.GridData
import ps.weather.data.Locator
import ps.weather.data.gpsLabel
import ps.weather.data.PlaceKind
import ps.weather.data.PlacePoint
import ps.weather.data.PlacesRepository
import ps.weather.data.placeAt
import ps.weather.data.Quake
import ps.weather.data.QuakeRepository
import ps.weather.data.WeatherRepository
import ps.weather.ui.components.Load
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PillRow
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.RoundIconButton
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.deg
import ps.weather.ui.theme.Pw
import ps.weather.ui.weatherText
import java.time.Duration
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/** [imagery] names the observed pictures a layer is drawn from (the website's /api/imagery). */
enum class MapLayer(val label: String, val imagery: String? = null) {
    TEMP("الحرارة"), WIND("الرياح"), RAIN("الأمطار", "rain"),
    CLOUDS("السحب", "clouds"), STORMS("العواصف"), QUAKES("الزلازل");

    val icon get() = when (this) {
        TEMP -> PwIcons.Thermometer; WIND -> PwIcons.Wind; RAIN -> PwIcons.Drop
        CLOUDS -> PwIcons.Cloud; STORMS -> PwIcons.Bolt; QUAKES -> PwIcons.Wave
    }
    /** The layers drawn from timed pictures, with the time bar over the map. */
    val timed get() = this == RAIN || this == CLOUDS
}

/** A strike's colour by its age in minutes, as lightning maps show it: white when new, through yellow and orange to dark red. */
private fun strikeColor(age: Int) = when {
    age < 5 -> Color.White
    age < 15 -> Color(0xFFFFE14D)
    age < 30 -> Color(0xFFFF9A1F)
    age < 45 -> Color(0xFFF03A24)
    else -> Color(0xFFA3122E)
}

/** Where the storms panel counts strikes: Palestine and its edges. */
private fun nearPalestine(s: Strike) = s.lat in 29.3..33.6 && s.lon in 33.8..36.0

/** The dark glass of the controls over the map. */
private val GLASS = Color(0xE013263A)

/** Web-map (Mercator) latitude scale, for the radar picture, which is laid out that way. */
private fun mercY(lat: Double) = ln(tan(Math.PI / 4 + Math.toRadians(lat) / 2))
private fun fromMercY(y: Double) = Math.toDegrees(2 * atan(exp(y)) - Math.PI / 2)

/** Dark ink for everything drawn on the light land, whatever the theme. */
private val MAP_INK = Color(0xFF12241B)

private val OUTER = MapProjection.parse(PalestineShape.OUTER)
private val REGIONS = PalestineShape.REGION_LINES.map(MapProjection::parse)
private val LAKES = PalestineShape.LAKES.map(MapProjection::parse)

/** Map units that fit the whole country vertically at zoom 1. */
private const val FIT_HEIGHT = 372f
private const val MAX_ZOOM = 40f
/** Villages and towns appear from this zoom level. */
private const val PLACES_ZOOM = 2.2f

private val ALWAYS_SHOWN = setOf("jenin", "tubas", "tulkarm", "qalqilya", "salfit", "ramallah", "bethlehem", "khanyunis", "rafah", "deirbalah")
/** Where a city's pin may move (dp) when it has no room on the city, nearest first. */
private val SHIFTS = listOf(
    0 to 0, 0 to -26, 0 to 26, -40 to 0, 40 to 0, -40 to -22, 40 to -22, -40 to 22, 40 to 22, 0 to -48, 0 to 48,
    -70 to 0, 70 to 0, -60 to -40, 60 to -40, -60 to 40, 60 to 40, -90 to -20, 90 to -20, -90 to 20, 90 to 20, 0 to -70, 0 to 70, -100 to 0, 100 to 0,
)

@Composable
fun MapScreen(initialCity: City, onOpenCity: (City) -> Unit, startLayer: MapLayer = MapLayer.TEMP) {
    var layer by rememberSaveable { mutableStateOf(startLayer) }
    val (citiesLoad, citiesRetry) = rememberLoad("citiesNow") { WeatherRepository.citiesNow(CITIES) }
    val (gridLoad, gridRetry) = rememberLoad("grid") { WeatherRepository.grid() }
    // A pull down fetches everything again and keeps the view, the layer and the chosen place.
    var reloads by remember { mutableIntStateOf(0) }
    var quakeDays by rememberSaveable { mutableIntStateOf(7) }
    val (quakeLoad, quakeRetry) = rememberLoad("quakes", quakeDays) { QuakeRepository.recent(quakeDays) }
    // Villages and towns (Arabic names only), shown once zoomed in; skip ones that are listed cities.
    val (placesLoad, _) = rememberLoad("places") { PlacesRepository.places() }
    val places: List<PlacePoint> = (placesLoad as? Load.Ok)?.value ?: emptyList()
    val villages = remember(places) {
        places.filter { p -> CITIES.none { c -> c.name == p.name || (abs(c.lat - p.lat) < 0.018 && abs(c.lon - p.lon) < 0.02) } }
    }

    val cityNow: Map<String, CityNow> = (citiesLoad as? Load.Ok)?.value ?: emptyMap()
    val grid: GridData? = (gridLoad as? Load.Ok)?.value
    val quakes: List<Quake> = (quakeLoad as? Load.Ok)?.value ?: emptyList()

    // Observed pictures for the rain radar, the clouds and the lightning: the frames' list, then the pictures.
    val imageryLoad by androidx.compose.runtime.produceState<Load<MapImagery>>(Load.Loading, layer, reloads) {
        val kind = layer.imagery ?: return@produceState
        value = Load.Loading
        value = runCatching { ImageryRepository.imagery(kind) }
            .fold({ Load.Ok(it.value, it.fromCache, it.savedAt) }, { Load.Error(it.message ?: "") })
    }
    val imagery: MapImagery? = if (layer.imagery != null) (imageryLoad as? Load.Ok)?.value else null
    // The last hour's lightning strikes, for the storms layer.
    val lightningLoad by androidx.compose.runtime.produceState<Load<Lightning>>(Load.Loading, layer, reloads) {
        if (layer != MapLayer.STORMS) return@produceState
        value = runCatching { LightningRepository.recent() }
            .fold({ Load.Ok(it.value, it.fromCache, it.savedAt) }, { Load.Error(it.message ?: "") })
    }
    val lightning: Lightning? = if (layer == MapLayer.STORMS) (lightningLoad as? Load.Ok)?.value else null
    var sheetOpen by remember { mutableStateOf(false) }
    val pictures = remember(imagery) { androidx.compose.runtime.mutableStateMapOf<String, ImageBitmap>() }
    LaunchedEffect(imagery) {
        val im = imagery ?: return@LaunchedEffect
        // The newest frame first, then the rest, so the map shows something at once.
        for (fr in im.frames.reversed()) for (p in fr) if (p.url !in pictures) fetchImage(p.url, 1200)?.let { pictures[p.url] = it }
    }

    // The frame is fractional while the timeline plays: values and pictures blend between frames.
    val frames = if (layer.imagery != null) imagery?.times?.size ?: 0 else grid?.times?.size ?: 0
    val nowFrame = if (layer.imagery != null) frames - 1 else grid?.nowIndex ?: 0
    var frame by remember { mutableFloatStateOf(-1f) }
    val frameIdx: Float = when {
        frames == 0 -> 0f
        frame < 0f || frame > frames - 1 -> nowFrame.toFloat()
        else -> frame
    }
    var playing by remember { mutableStateOf(false) }
    LaunchedEffect(playing, frames, nowFrame) {
        if (frames < 2) return@LaunchedEffect
        // Pictures: about three frames a second; the model's hours: about 0.8 s each.
        val speed = if (layer.imagery != null) 3f else 1.25f
        var last = 0L
        while (playing) {
            withFrameNanos { t ->
                if (last != 0L) {
                    val dt = ((t - last) / 1e9f).coerceAtMost(0.1f)
                    val cur = if (frame < 0f || frame > frames - 1) nowFrame.toFloat() else frame
                    frame = (cur + dt * speed).let { if (it > frames - 1) 0f else it }
                }
                last = t
            }
        }
    }

    // Wind streaks: short lines drifting with the wind (now), moved on every frame.
    val context0 = LocalContext.current
    val animationsOn = remember {
        android.provider.Settings.Global.getFloat(context0.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
    }
    val windOn = layer == MapLayer.WIND && grid != null && grid.wind.isNotEmpty() && animationsOn
    val streaks = remember { ArrayList<Streak>() }
    var windClock by remember { mutableLongStateOf(0L) }
    var windDt by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(windOn) {
        var last = 0L
        while (windOn) {
            withFrameNanos { t ->
                windDt = if (last == 0L) 0f else ((t - last) / 1e9f).coerceAtMost(0.1f)
                last = t
                windClock = t
            }
        }
    }

    var selected by remember { mutableStateOf(initialCity) }
    // Exact GPS fix and live values for a selected village / point (cities use cityNow).
    var gps by remember { mutableStateOf(initialCity.takeIf { it.kind == PlaceKind.GPS }) }
    var placeNow by remember { mutableStateOf<CityNow?>(null) }
    var mapMessage by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(selected, reloads) {
        placeNow = null
        if (selected.isListed) return@LaunchedEffect
        runCatching { WeatherRepository.forecast(selected.lat, selected.lon) }.getOrNull()?.value?.let { fc ->
            placeNow = CityNow(fc.current.temp, fc.current.windSpeed, fc.current.code, fc.hours.getOrNull(fc.nowIndex)?.precipProb ?: 0)
        }
    }
    var selectedQuake by remember { mutableStateOf<Quake?>(null) }
    var showRegions by rememberSaveable { mutableStateOf(true) }

    // Viewport: centre in map units, zoom relative to "fit the whole country".
    // A selected village / GPS point opens the map zoomed in on it.
    val startOnPlace = !initialCity.isListed
    var cx by rememberSaveable { mutableFloatStateOf(if (startOnPlace) MapProjection.x(initialCity.lon) else 65f) }
    var cy by rememberSaveable { mutableFloatStateOf(if (startOnPlace) MapProjection.y(initialCity.lat) else 185f) }
    var zoom by rememberSaveable { mutableFloatStateOf(if (startOnPlace) 4f else 1f) }
    var box by remember { mutableStateOf(IntSize.Zero) }
    val scale = if (box.height > 0) box.height / FIT_HEIGHT * zoom else 1f
    fun toScreen(u: Offset) = Offset((u.x - cx) * scale + box.width / 2f, (u.y - cy) * scale + box.height / 2f)

    // The main cities and the West Bank's governorate centres always; the rest once zoomed in a little.
    val visibleCities = CITIES.filter { it.major || it.id in ALWAYS_SHOWN || zoom >= 1.8f || it.id == selected.id }
    // Where each city's pin was drawn last (it may sit beside the city), so a tap on it finds it.
    val pinSpots = remember { HashMap<String, Offset>() }
    val currentLayer by rememberUpdatedState(layer)
    val currentQuakes by rememberUpdatedState(quakes)
    val currentCities by rememberUpdatedState(visibleCities)
    val currentVillages by rememberUpdatedState(villages)

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locate: () -> Unit = {
        mapMessage = "جارٍ تحديد موقعك…"
        scope.launch {
            Locator.locatePlace(context)
                .onSuccess { p ->
                    mapMessage = null
                    gps = p
                    selected = p
                    cx = MapProjection.x(p.lon); cy = MapProjection.y(p.lat)
                    zoom = maxOf(zoom, 6f)
                    if (layer != MapLayer.TEMP && layer != MapLayer.WIND) layer = MapLayer.TEMP
                }
                .onFailure { mapMessage = it.message }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.any { it }) locate() else mapMessage = "لم يُسمح بالوصول إلى موقعك"
    }

    val tm = rememberTextMeasurer()
    val dark = layer == MapLayer.CLOUDS
    // Glass: on the light layers the sea lets the screen's sky through and the land is a frosted light shape.
    val sea = when (layer) { MapLayer.CLOUDS -> Color(0xFF1B3A55); else -> Color(0xFF08182A).copy(alpha = 0.30f) }
    val land = when (layer) { MapLayer.CLOUDS -> Color(0xFF5E7A4E); else -> Color(0xFFF8F6EE).copy(alpha = 0.93f) }
    val coast = if (dark) Color(0xFF8FA67F) else Color(0xFF6E8577)
    val lake = if (dark) Color(0xFF2C5878) else Color(0xFF9CC3DA)

    // The map takes its drags for itself; a pull down from the panel under it (or the gaps) refreshes.
    ps.weather.ui.components.PullRefresh(citiesLoad, { citiesRetry(); gridRetry(); quakeRetry(); reloads++ }) {
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize()) {
    val fullHeight = maxHeight
    // Scrollable by nothing (the page is exactly the screen's height), only so a pull reaches the refresh.
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
    Column(
        Modifier.fillMaxWidth().height(fullHeight).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (sheetOpen) LayerSheet(layer, onDismiss = { sheetOpen = false }) { l ->
            sheetOpen = false
            layer = l; playing = false; frame = -1f
        }

        ps.weather.ui.components.AdSlot("map", place = initialCity)

        Box(
            Modifier.fillMaxWidth().weight(1f).clip(RoundedCornerShape(20.dp)).background(sea)
                .onSizeChanged { box = it }
        ) {
            Canvas(
                Modifier.fillMaxSize()
                    .semantics { contentDescription = "خريطة فلسطين التفاعلية — ${layer.label}" }
                    .pointerInput(Unit) {
                        detectTransformGestures { centroid, pan, z, _ ->
                            val base = size.height / FIT_HEIGHT
                            val s0 = base * zoom
                            val newZoom = (zoom * z).coerceIn(0.8f, MAX_ZOOM)
                            val s1 = base * newZoom
                            val ux = cx + (centroid.x - size.width / 2f) / s0
                            val uy = cy + (centroid.y - size.height / 2f) / s0
                            zoom = newZoom
                            cx = (ux - (centroid.x - size.width / 2f) / s1 - pan.x / s1).coerceIn(-20f, 150f)
                            cy = (uy - (centroid.y - size.height / 2f) / s1 - pan.y / s1).coerceIn(0f, 380f)
                        }
                    }
                    .pointerInput(Unit) {
                        detectTapGestures { p ->
                            val s = size.height / FIT_HEIGHT * zoom
                            fun scr(u: Offset) = Offset((u.x - cx) * s + size.width / 2f, (u.y - cy) * s + size.height / 2f)
                            if (currentLayer == MapLayer.QUAKES) {
                                currentQuakes.minByOrNull { (scr(MapProjection.point(it.lat, it.lon)) - p).getDistance() }
                                    ?.takeIf { (scr(MapProjection.point(it.lat, it.lon)) - p).getDistance() < 48.dp.toPx() }
                                    ?.let { selectedQuake = it }
                            } else {
                                // Nearest listed city, or village once villages are shown.
                                val cands = currentCities.map {
                                    it to minOf((scr(MapProjection.point(it.lat, it.lon)) - p).getDistance(), pinSpots[it.id]?.let { k -> (k - p).getDistance() } ?: Float.MAX_VALUE)
                                } +
                                    (if (zoom >= PLACES_ZOOM) currentVillages.map { v ->
                                        placeAt(v.name, v.lat, v.lon, PlaceKind.VILLAGE) to (scr(MapProjection.point(v.lat, v.lon)) - p).getDistance()
                                    } else emptyList())
                                cands.minByOrNull { it.second }?.takeIf { it.second < 40.dp.toPx() }?.let { selected = it.first }
                            }
                        }
                    }
            ) {
                val tf: (Offset) -> Offset = ::toScreen
                drawPath(MapProjection.toPath(OUTER, true, tf), land)
                drawPath(MapProjection.toPath(OUTER, true, tf), coast, style = Stroke(1.5.dp.toPx(), join = StrokeJoin.Round))
                if (showRegions) REGIONS.forEach {
                    drawPath(
                        MapProjection.toPath(it, false, tf), coast.copy(alpha = 0.8f),
                        style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 7f))),
                    )
                }
                LAKES.forEach { drawPath(MapProjection.toPath(it, true, tf), lake) }

                // Lightning: a small bolt at each strike, the oldest first so the newest lie on top.
                lightning?.let { lt ->
                    val k = (6f + zoom * 0.9f).coerceAtMost(11f).dp.toPx() / 7f
                    for (i in lt.strikes.indices.reversed()) {
                        val st = lt.strikes[i]
                        val p = toScreen(MapProjection.point(st.lat, st.lon))
                        if (p.x < -20f || p.y < -20f || p.x > size.width + 20f || p.y > size.height + 20f) continue
                        val bolt = Path().apply {
                            moveTo(p.x + 1.5f * k, p.y - 7f * k); lineTo(p.x - 3.5f * k, p.y + 1f * k); lineTo(p.x - 0.3f * k, p.y + 1f * k)
                            lineTo(p.x - 1.5f * k, p.y + 7f * k); lineTo(p.x + 3.5f * k, p.y - 1f * k); lineTo(p.x + 0.3f * k, p.y - 1f * k); close()
                        }
                        drawPath(bolt, strikeColor(st.age))
                        drawPath(bolt, Color(0xBF141414), style = Stroke(1.dp.toPx() / 1.5f, join = StrokeJoin.Round))
                        if (st.age < 5) drawCircle(Color(0xE6FFE14D), 9f * k, p, style = Stroke(1.5.dp.toPx() / 1.5f))
                    }
                }

                // Observed pictures (the radar, the satellite), then the coast and the regions again over them.
                if (imagery != null && imagery.frames.isNotEmpty()) {
                    val i0 = frameIdx.toInt().coerceIn(0, imagery.frames.size - 1)
                    val t = frameIdx - i0
                    val next = imagery.frames.getOrNull(i0 + 1)
                    fun drawFrame(k: Int, a: Float) {
                        for (p in imagery.frames[k]) {
                            val bmp = pictures[p.url] ?: continue
                            drawPicture(bmp, imagery.bbox, imagery.mercator, a * p.alpha, p.glow, tf)
                        }
                    }
                    drawFrame(i0, if (t > 0f && next != null) 1f - t else 1f)
                    if (t > 0f && next != null) drawFrame(i0 + 1, t)
                    val over = if (layer == MapLayer.RAIN) coast else Color.White.copy(alpha = 0.85f)
                    drawPath(MapProjection.toPath(OUTER, true, tf), over, style = Stroke(1.5.dp.toPx(), join = StrokeJoin.Round))
                    if (showRegions) REGIONS.forEach {
                        drawPath(
                            MapProjection.toPath(it, false, tf), over.copy(alpha = 0.7f),
                            style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 7f))),
                        )
                    }
                }

                if (windOn && grid != null) {
                    windClock // read so each frame redraws
                    val want = (size.width * size.height / 1400f).roundToInt().coerceAtMost(420)
                    val seed = { s: Streak ->
                        s.x = cx + (Random.nextFloat() - 0.5f) * size.width / scale
                        s.y = cy + (Random.nextFloat() - 0.5f) * size.height / scale
                        s.age = 0f; s.life = 1.5f + Random.nextFloat() * 2.5f
                    }
                    while (streaks.size < want) streaks += Streak().also(seed)
                    while (streaks.size > want) streaks.removeAt(streaks.size - 1)
                    for (s in streaks) {
                        val w = windAt(grid, MapProjection.lat(s.y), MapProjection.lon(s.x))
                        if (w == null || w.third < 1f) { seed(s); continue }
                        val (u, v, speed) = w
                        val norm = hypot(u, v).takeIf { it > 0f } ?: 1f
                        val pxPerSec = (6f + speed * 1.4f) * density
                        s.x += u / norm * pxPerSec * windDt / scale
                        s.y += v / norm * pxPerSec * windDt / scale
                        s.age += windDt
                        val p = toScreen(Offset(s.x, s.y))
                        if (s.age > s.life || p.x < 0 || p.y < 0 || p.x > size.width || p.y > size.height) { seed(s); continue }
                        val len = (6f + speed * 0.5f) * density
                        val fade = minOf(1f, s.age / 0.4f, (s.life - s.age) / 0.4f)
                        drawLine(
                            Pw.Brand.copy(alpha = 0.55f * fade), p, Offset(p.x - u / norm * len, p.y - v / norm * len),
                            strokeWidth = 1.4.dp.toPx(), cap = StrokeCap.Round,
                        )
                    }
                }

                if (layer == MapLayer.QUAKES) {
                    quakes.forEach { q ->
                        val c = toScreen(MapProjection.point(q.lat, q.lon))
                        val r = (5 + q.mag * 4).dp.toPx() / 2
                        val strong = q.mag >= 3
                        drawCircle(if (strong) Color(0x59D9452B) else Color(0x4DC77700), r, c)
                        drawCircle(
                            if (q == selectedQuake) MAP_INK else if (strong) Color(0xFFD9452B) else Pw.Amber, r, c,
                            style = Stroke(2.dp.toPx()),
                        )
                    }
                }

                // Villages and towns, with labels that never overlap each other or city pins.
                val taken = ArrayList<Rect>()
                fun free(r: Rect): Boolean = if (taken.any { it.overlaps(r) }) false else { taken += r; true }
                // Where each city's pin and name go: on the city if there is room, else the nearest free
                // spot around it (with a thin line back to the city), so close cities do not hide one another.
                val valueStyle = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Bold)
                val nameStyle = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = MAP_INK)
                val showValues = layer == MapLayer.TEMP || layer == MapLayer.WIND
                fun overlap(r: Rect) = taken.sumOf { t -> val i = t.intersect(r); if (i.width > 0 && i.height > 0) (i.width * i.height).toDouble() else 0.0 }
                val dp1 = 1.dp.toPx()
                val order = visibleCities.sortedWith(compareByDescending<ps.weather.data.City> { it.id == selected.id }.thenByDescending { it.major })
                class Spot(val c: Offset, val pin: Offset, val pinW: Float, val text: String, val name: Offset, val nameLayout: androidx.compose.ui.text.TextLayoutResult)
                val spots = HashMap<String, Spot>()
                pinSpots.clear()
                order.forEach { city ->
                    val c = toScreen(MapProjection.point(city.lat, city.lon))
                    val name = tm.measure(city.name, nameStyle)
                    val nw = name.size.width + 6 * dp1
                    val nh = name.size.height.toFloat()
                    var best: Spot? = null
                    var least = Double.MAX_VALUE
                    if (showValues) {
                        val now = cityNow[city.id]
                        val text = when { now == null -> "…"; layer == MapLayer.WIND -> now.wind.roundToInt().toString(); else -> deg(now.temp) }
                        val pw = maxOf(tm.measure(text, valueStyle).size.width + 12 * dp1, 32 * dp1)
                        val ph = 22 * dp1
                        for ((dx, dy) in SHIFTS) {
                            val p = Offset(c.x + dx * dp1, c.y + dy * dp1)
                            val pinR = Rect(p.x - pw / 2, p.y - ph / 2, p.x + pw / 2, p.y + ph / 2)
                            for (n in listOf(
                                Offset(p.x - nw / 2, p.y + ph / 2 + dp1), Offset(p.x + pw / 2 + 2 * dp1, p.y - nh / 2),
                                Offset(p.x - pw / 2 - 2 * dp1 - nw, p.y - nh / 2), Offset(p.x - nw / 2, p.y - ph / 2 - nh - dp1),
                            )) {
                                val o = overlap(pinR) + overlap(Rect(n, Size(nw, nh))) + (kotlin.math.abs(dx) + kotlin.math.abs(dy)) * 0.01
                                if (o < least) { least = o; best = Spot(c, p, pw, text, n, name) }
                            }
                            if (least < 1) break
                        }
                        val b = best!!
                        taken += Rect(b.pin.x - pw / 2, b.pin.y - ph / 2, b.pin.x + pw / 2, b.pin.y + ph / 2)
                    } else {
                        for (n in listOf(
                            Offset(c.x + 6 * dp1, c.y - nh / 2), Offset(c.x - 6 * dp1 - nw, c.y - nh / 2), Offset(c.x - nw / 2, c.y - nh - 5 * dp1),
                            Offset(c.x - nw / 2, c.y + 5 * dp1), Offset(c.x + 6 * dp1, c.y - nh), Offset(c.x + 6 * dp1, c.y),
                            Offset(c.x - 6 * dp1 - nw, c.y - nh), Offset(c.x - 6 * dp1 - nw, c.y),
                        )) {
                            val o = overlap(Rect(n, Size(nw, nh)))
                            if (o < least) { least = o; best = Spot(c, c, 0f, "", n, name) }
                            if (o < 1) break
                        }
                    }
                    val b = best!!
                    taken += Rect(b.name, Size(nw, nh))
                    taken += Rect(c.x - 5 * dp1, c.y - 5 * dp1, c.x + 5 * dp1, c.y + 5 * dp1)
                    spots[city.id] = b
                    pinSpots[city.id] = b.pin
                }
                // Names sit on small white boxes, over the pictures too (the owner's choice).
                val overPictures = false
                fun nameLabel(lbl: androidx.compose.ui.text.TextLayoutResult, text: String, style: TextStyle, tl: Offset, box: Color) {
                    if (!overPictures) {
                        drawRoundRect(box, tl - Offset(3.dp.toPx(), 0f), Size(lbl.size.width + 6.dp.toPx(), lbl.size.height.toFloat()), CornerRadius(4.dp.toPx()))
                        drawText(lbl, topLeft = tl)
                        return
                    }
                    val darkPic = layer != MapLayer.RAIN
                    val halo = tm.measure(text, style.copy(color = if (darkPic) Color(0xBF0A141E) else Color(0xD9FFFFFF), drawStyle = Stroke(3.dp.toPx(), join = StrokeJoin.Round)))
                    drawText(halo, topLeft = tl)
                    drawText(tm.measure(text, style.copy(color = if (darkPic) Color.White else MAP_INK)), topLeft = tl)
                }
                if (zoom >= PLACES_ZOOM) {
                    val townStyle = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = MAP_INK)
                    val villageStyle = TextStyle(fontSize = 10.sp, fontWeight = FontWeight.Medium, color = MAP_INK)
                    villages.forEach { v ->
                        val pt = toScreen(MapProjection.point(v.lat, v.lon))
                        if (pt.x < -10 || pt.y < -10 || pt.x > size.width + 10 || pt.y > size.height + 10) return@forEach
                        drawCircle(
                            if (dark) Color(0xD9FFFFFF) else if (v.isTown) MAP_INK else Color(0xFF5C6B62),
                            (if (v.isTown) 3f else 2.2f).dp.toPx(), pt,
                        )
                        if (zoom >= (if (v.isTown) 2.8f else 4.5f)) {
                            val lbl = tm.measure(v.name, if (v.isTown) townStyle else villageStyle)
                            val tl = Offset(pt.x + 5.dp.toPx(), pt.y - lbl.size.height / 2f)
                            if (free(Rect(tl, Size(lbl.size.width + 6.dp.toPx(), lbl.size.height.toFloat())))) {
                                nameLabel(lbl, v.name, if (v.isTown) townStyle else villageStyle, tl, Color(0xC7FFFFFF))
                            }
                        }
                    }
                }

                // City markers, where the layout above put them: the lines to pins moved off their city
                // first (a thin line and a dot show where it is), then the pins, then every name on top.
                fun inView(c: Offset) = !(c.x < -60 || c.y < -60 || c.x > size.width + 60 || c.y > size.height + 60)
                if (showValues) order.forEach { city ->
                    val k = spots.getValue(city.id)
                    if (!inView(k.c) || k.pin == k.c) return@forEach
                    drawLine(Color(0x8C12241B), k.c, k.pin, 1.2f * dp1)
                    drawCircle(MAP_INK, 2.5f * dp1, k.c)
                }
                order.forEach { city ->
                    val k = spots.getValue(city.id)
                    if (!inView(k.c)) return@forEach
                    if (showValues) {
                        val (bg, fg) = pinColors(layer, cityNow[city.id])
                        val label = tm.measure(k.text, valueStyle.copy(color = fg))
                        val h = 22 * dp1
                        val tl = Offset(k.pin.x - k.pinW / 2, k.pin.y - h / 2)
                        drawRoundRect(bg, tl, Size(k.pinW, h), CornerRadius(h / 2))
                        drawRoundRect(
                            if (city.id == selected.id) Pw.Brand else Color(0x2612241B), tl, Size(k.pinW, h), CornerRadius(h / 2),
                            style = Stroke(2.dp.toPx()),
                        )
                        drawText(label, topLeft = Offset(k.pin.x - label.size.width / 2f, k.pin.y - label.size.height / 2f))
                    } else {
                        drawCircle(Color.White, 4.dp.toPx(), k.c)
                        drawCircle(MAP_INK, 2.5.dp.toPx(), k.c)
                    }
                }
                order.forEach { city ->
                    val k = spots.getValue(city.id)
                    if (!inView(k.c)) return@forEach
                    nameLabel(k.nameLayout, city.name, nameStyle, k.name + Offset(3 * dp1, 0f), Color(0xD9FFFFFF))
                }

                // GPS fix (blue dot, accuracy ring) and the selected village / point.
                gps?.let { g ->
                    val pt = toScreen(MapProjection.point(g.lat, g.lon))
                    val r = ((g.accuracyM ?: 0) / 1000f / MapProjection.KM_PER_UNIT) * scale
                    if (r > 8.dp.toPx()) drawCircle(Color(0x261F5FA8), r, pt)
                    drawCircle(Color.White, 9.dp.toPx(), pt)
                    drawCircle(Pw.Blue, 6.dp.toPx(), pt)
                }
                if (!selected.isListed && selected.kind != PlaceKind.GPS) {
                    val pt = toScreen(MapProjection.point(selected.lat, selected.lon))
                    drawCircle(Pw.Brand, 8.dp.toPx(), pt - Offset(0f, 14.dp.toPx()))
                    drawLine(Pw.Brand, pt - Offset(0f, 8.dp.toPx()), pt, 3.dp.toPx())
                    drawCircle(Color.White, 3.dp.toPx(), pt - Offset(0f, 14.dp.toPx()))
                    val selStyle = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Bold, color = MAP_INK)
                    val lbl = tm.measure(selected.name, selStyle)
                    val tl = Offset(pt.x - lbl.size.width / 2f, pt.y + 4.dp.toPx())
                    nameLabel(lbl, selected.name, selStyle, tl, Color(0xEBFFFFFF))
                }
            }

            // Controls (TopEnd is the left side in RTL)
            Column(Modifier.align(Alignment.TopEnd).padding(10.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                RoundIconButton(PwIcons.Plus, "تكبير", { zoom = (zoom * 1.4f).coerceAtMost(MAX_ZOOM) }, background = GLASS, tint = Color.White, size = 38.dp)
                RoundIconButton(PwIcons.Minus, "تصغير", { zoom = (zoom / 1.4f).coerceAtLeast(0.8f) }, background = GLASS, tint = Color.White, size = 38.dp)
                RoundIconButton(PwIcons.Expand, "عرض فلسطين كاملة", { cx = 65f; cy = 185f; zoom = 1f }, background = GLASS, tint = Color.White, size = 38.dp)
                RoundIconButton(
                    PwIcons.Regions, "حدود المناطق", { showRegions = !showRegions },
                    background = if (showRegions) Color.White else GLASS, tint = if (showRegions) MAP_INK else Color.White, size = 38.dp,
                )
                RoundIconButton(PwIcons.Locate, "موقعي الدقيق", {
                    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    if (granted) locate()
                    else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                }, background = Color.White, tint = MAP_INK, size = 38.dp)
            }
            // The layer's name on the map (it opens the list of all six), the colour key at the map's foot.
            LayerButton(layer, Modifier.align(Alignment.TopStart).padding(10.dp)) { sheetOpen = true }
            Legend(layer, Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp))
            val above = 10.dp
            ScaleBar(scale, Modifier.align(Alignment.BottomEnd).padding(start = 10.dp, end = 10.dp, bottom = above))
            // The radar comes from IMS: its name on the rain map, bottom right.
            if (layer == MapLayer.RAIN) Text(
                "IMS", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = MAP_INK,
                modifier = Modifier.align(Alignment.BottomStart).padding(start = 10.dp, end = 10.dp, bottom = above).clip(RoundedCornerShape(5.dp))
                    .background(Color(0xD0FFFFFF)).padding(horizontal = 6.dp, vertical = 1.dp),
            )
            val loading = when (layer) {
                MapLayer.TEMP, MapLayer.WIND -> citiesLoad is Load.Loading
                MapLayer.QUAKES -> quakeLoad is Load.Loading
                MapLayer.STORMS -> lightningLoad is Load.Loading
                else -> gridLoad is Load.Loading
            }
            if (loading) CircularProgressIndicator(Modifier.align(Alignment.Center), color = if (Pw.glass) Color.White else Pw.Brand)
        }

        mapMessage?.let {
            Text(
                it, fontSize = 13.sp, color = Pw.AmberInk,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Pw.AmberTint).padding(10.dp),
            )
        }

        // Bottom panel for the active layer
        when (layer) {
            MapLayer.TEMP, MapLayer.WIND ->
                CityPanel(selected, if (selected.isListed) cityNow[selected.id] else placeNow) { onOpenCity(selected) }
            MapLayer.RAIN, MapLayer.CLOUDS -> TimeBar(
                layer, imagery, imageryLoad is Load.Error, frameIdx, playing,
                onPlay = { playing = !playing },
                onFrame = { playing = false; frame = it },
            )
            MapLayer.STORMS -> StormPanel(lightning, lightningLoad is Load.Error)
            MapLayer.QUAKES -> QuakePanel(quakeDays, quakes, selectedQuake) { quakeDays = it; selectedQuake = null }
        }
    }
    }
    }
    }
}

/**
 * Draws a picture covering [bbox] (west, south, east, north) onto the map. The radar's rows are
 * evenly spaced in the web-map projection, the map's in latitude: it goes in thin bands, each at
 * its own latitudes. Lightning is lit up: tinted gold and spread a little so a flash shows.
 */
private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawPicture(
    bmp: ImageBitmap, bbox: List<Double>, mercator: Boolean, alpha: Float, glow: Boolean, tf: (Offset) -> Offset,
) {
    if (alpha <= 0f || bbox.size < 4) return
    val (w, s, e, n) = bbox
    val tl = tf(MapProjection.point(n, w))
    val br = tf(MapProjection.point(s, e))
    val x0 = tl.x.roundToInt(); val width = (br.x - tl.x).roundToInt().coerceAtLeast(1)
    if (glow) {
        val tint = androidx.compose.ui.graphics.ColorFilter.tint(Color(0xFFFFE15A), androidx.compose.ui.graphics.BlendMode.SrcIn)
        val spread = 2.dp.toPx().roundToInt()
        for ((dx, dy) in listOf(0 to 0, spread to 0, -spread to 0, 0 to spread, 0 to -spread)) {
            drawImage(
                bmp, dstOffset = IntOffset(x0 + dx, tl.y.roundToInt() + dy),
                dstSize = IntSize(width, (br.y - tl.y).roundToInt().coerceAtLeast(1)),
                alpha = alpha, colorFilter = tint, blendMode = androidx.compose.ui.graphics.BlendMode.Plus,
            )
        }
        return
    }
    if (!mercator) {
        drawImage(bmp, dstOffset = IntOffset(x0, tl.y.roundToInt()), dstSize = IntSize(width, (br.y - tl.y).roundToInt().coerceAtLeast(1)), alpha = alpha)
        return
    }
    val bands = 48
    val top = mercY(n); val bottom = mercY(s)
    for (k in 0 until bands) {
        val la = fromMercY(top - (top - bottom) * k / bands)
        val lb = fromMercY(top - (top - bottom) * (k + 1) / bands)
        val ya = tf(MapProjection.point(la, w)).y
        val yb = tf(MapProjection.point(lb, w)).y
        val r0 = bmp.height * k / bands
        val r1 = bmp.height * (k + 1) / bands
        drawImage(
            bmp, srcOffset = IntOffset(0, r0), srcSize = IntSize(bmp.width, (r1 - r0).coerceAtLeast(1)),
            dstOffset = IntOffset(x0, ya.roundToInt()), dstSize = IntSize(width, (yb - ya).roundToInt().coerceAtLeast(1)), alpha = alpha,
        )
    }
}

private fun pinColors(layer: MapLayer, now: CityNow?): Pair<Color, Color> {
    if (now == null) return Color.White to MAP_INK
    return if (layer == MapLayer.WIND) {
        if (now.wind >= 30) MAP_INK to Color.White else Color.White to MAP_INK
    } else when {
        now.temp >= 30 -> Color(0xFFB4441C) to Color.White
        now.temp >= 25 -> Color(0xFFF2B84B) to Color(0xFF3B2600)
        now.temp <= 8 -> Color(0xFF1F5FA8) to Color.White
        else -> Color.White to MAP_INK
    }
}

/** The colour key, small: a strip for the rain, a row of dots for the others. */
@Composable
private fun Legend(layer: MapLayer, modifier: Modifier) {
    val box = modifier.clip(RoundedCornerShape(10.dp)).background(GLASS).padding(horizontal = 8.dp, vertical = 5.dp)
    if (layer == MapLayer.RAIN) {
        Row(box, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("خفيف", fontSize = 10.sp, color = Color.White)
            // Light to heavy runs the way the words read (right to left).
            Box(
                Modifier.width(96.dp).height(7.dp).clip(RoundedCornerShape(4.dp)).background(
                    Brush.horizontalGradient(listOf(Color(0xFFE10A12), Color(0xFFFF7D01), Color(0xFFFEFD19), Color(0xFF00B02C), Color(0xFF0165EF))),
                ),
            )
            Text("غزير", fontSize = 10.sp, color = Color.White)
        }
        return
    }
    val items: List<Pair<Color, String>> = when (layer) {
        MapLayer.CLOUDS -> listOf(Color.White to "سحب", Color(0xFF2E8BE6) to "قمم ممطرة", Color(0xFF9BE15D) to "ركامية")
        MapLayer.STORMS -> listOf(Color.White to "الآن", Color(0xFFFFE14D) to "15", Color(0xFFFF9A1F) to "30", Color(0xFFF03A24) to "45", Color(0xFFA3122E) to "60 د")
        MapLayer.QUAKES -> listOf(Color(0xFFD9452B) to "3 فأكثر", Pw.Amber to "أقل من 3")
        else -> emptyList()
    }
    if (items.isEmpty()) return
    Row(box, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items.forEach { (c, t) ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(c))
                Text(t, fontSize = 10.sp, color = Color.White)
            }
        }
    }
}

@Composable
private fun ScaleBar(pxPerUnit: Float, modifier: Modifier) {
    // Pick a round distance whose bar fits in ~260 px.
    val pxPerKm = pxPerUnit / MapProjection.KM_PER_UNIT
    val km = listOf(100, 50, 20, 10, 5, 2, 1).firstOrNull { it * pxPerKm <= 260f } ?: 1
    Column(modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xE6FFFFFF)).padding(horizontal = 8.dp, vertical = 4.dp)) {
        Canvas(Modifier.width(with(androidx.compose.ui.platform.LocalDensity.current) { (km * pxPerKm).toDp() }).height(6.dp)) {
            drawLine(MAP_INK, Offset(0f, size.height), Offset(size.width, size.height), 2.dp.toPx())
            drawLine(MAP_INK, Offset(0f, 0f), Offset(0f, size.height), 2.dp.toPx())
            drawLine(MAP_INK, Offset(size.width, 0f), Offset(size.width, size.height), 2.dp.toPx())
        }
        Text("$km كم", fontSize = 11.sp, color = MAP_INK)
    }
}

@Composable
private fun CityPanel(city: City, now: CityNow?, onOpen: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(city.name, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            if (!city.isListed) {
                Text(
                    listOfNotNull(
                        gpsLabel(city),
                        city.area,
                    ).joinToString(" · "),
                    fontSize = 13.sp, color = Pw.Muted,
                )
            }
            Text(
                if (now == null) (if (city.isListed) city.region.label else "جارٍ تحميل الطقس…")
                else "${weatherText(now.code)} · مطر ${now.precipProb}% · رياح ${now.wind.roundToInt()} كم/س",
                fontSize = 13.sp, color = Pw.Muted,
            )
        }
        Text(now?.let { deg(it.temp) } ?: "—", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold)
        RoundIconButton(PwIcons.Forward, "تفاصيل ${city.name}", onOpen, background = Pw.Action, tint = Pw.OnAction)
    }
}

private val HEBRON_CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.US).withZone(java.time.ZoneId.of("Asia/Hebron"))

/** The layer's name, with ▾: opens the list of layers. */
@Composable
private fun LayerButton(l: MapLayer, modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier.height(38.dp).clip(RoundedCornerShape(14.dp)).background(Color.White)
            .clickable(role = Role.Button, onClickLabel = "اختيار الخريطة", onClick = onClick)
            .semantics { contentDescription = "الخريطة: ${l.label}. اضغط للاختيار" }
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(l.icon, null, tint = MAP_INK, modifier = Modifier.size(18.dp))
        Text(l.label, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = MAP_INK)
        Box(Modifier.size(24.dp).clip(CircleShape).background(MAP_INK.copy(alpha = 0.1f)), contentAlignment = Alignment.Center) {
            Icon(PwIcons.ChevronDown, null, tint = MAP_INK, modifier = Modifier.size(18.dp))
        }
    }
}

/** The six layers in a sheet from the foot of the screen; a choice closes it. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun LayerSheet(current: MapLayer, onDismiss: () -> Unit, onPick: (MapLayer) -> Unit) {
    androidx.compose.material3.ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color(0xFFF6F8FA),
    ) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("اختر الخريطة", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MAP_INK)
            MapLayer.entries.chunked(3).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { l ->
                        val on = l == current
                        Column(
                            Modifier.weight(1f).clip(RoundedCornerShape(14.dp))
                                .background(if (on) Color(0xFFE8F2FA) else Color.White)
                                .border(BorderStroke(if (on) 2.dp else 1.dp, if (on) Color(0xFF1F74B0) else Color(0xFFDDE3E9)), RoundedCornerShape(14.dp))
                                .clickable(role = Role.Button) { onPick(l) }
                                .semantics { selected = on }
                                .padding(vertical = 12.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(l.icon, null, tint = MAP_INK, modifier = Modifier.size(24.dp))
                            Text(l.label, fontSize = 13.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = MAP_INK)
                        }
                    }
                }
            }
        }
    }
}

/** Under the map: play, and the slider with the shown time on it; the note on the pictures as one line beneath. */
@Composable
private fun TimeBar(
    layer: MapLayer,
    imagery: MapImagery?,
    failed: Boolean,
    frameIdx: Float,
    playing: Boolean,
    onPlay: () -> Unit,
    onFrame: (Float) -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Pw.Card).padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (imagery == null || imagery.frames.isEmpty()) {
                Text(
                    when {
                        failed -> "تعذّر تحميل الصور. حاول بعد قليل."
                        imagery == null -> "جارٍ تحميل الصور…"
                        layer == MapLayer.RAIN -> "لا تتوفر صور رادار حديثة الآن."
                        else -> "لا تتوفر صور حديثة الآن."
                    },
                    color = Pw.Muted, fontSize = 13.sp, modifier = Modifier.weight(1f).padding(vertical = 8.dp),
                )
            } else {
                val last = imagery.times.size - 1
                val k = frameIdx.roundToInt().coerceIn(0, last)
                val ago = java.time.Duration.between(imagery.times[k], imagery.times[last]).toMinutes()
                RoundIconButton(if (playing) PwIcons.Pause else PwIcons.Play, if (playing) "إيقاف" else "تشغيل", onPlay, background = Pw.Action, tint = Pw.OnAction, size = 38.dp)
                Column(Modifier.weight(1f)) {
                    Text(
                        if (k >= last) "${HEBRON_CLOCK.format(imagery.times[k])} · آخر صورة" else "${HEBRON_CLOCK.format(imagery.times[k])} · قبل $ago د",
                        fontSize = 12.sp, fontWeight = FontWeight.Bold,
                    )
                    Slider(
                        value = frameIdx, onValueChange = onFrame, valueRange = 0f..last.toFloat().coerceAtLeast(0.01f),
                        colors = if (Pw.glass) SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = Pw.Link, inactiveTrackColor = Color.White.copy(alpha = 0.35f)) else SliderDefaults.colors(thumbColor = Pw.Brand, activeTrackColor = Pw.Brand, inactiveTrackColor = Color(0xFF17324A).copy(alpha = 0.25f)),
                        modifier = Modifier.height(24.dp).semantics { contentDescription = "الوقت" },
                    )
                }
            }
        }
    }
}

/** Under the storms map: how much lightning there was around Palestine in the last hour. */
@Composable
private fun StormPanel(lt: Lightning?, failed: Boolean) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Pw.Card).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFFFFE14D)), contentAlignment = Alignment.Center) {
            Icon(PwIcons.Bolt, null, tint = Color(0xFF3B2A00), modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f)) {
            if (lt == null) {
                Text(if (failed) "تعذّر تحميل بيانات البرق. حاول بعد قليل." else "جارٍ تحميل البرق…", fontSize = 13.sp, color = Pw.Muted)
            } else {
                val near = lt.strikes.filter(::nearPalestine)
                val recent = near.count { it.age < 15 }
                Text(
                    if (near.isEmpty()) "لا برق في فلسطين ومحيطها خلال الساعة الأخيرة" else "${near.size} موقع برق في فلسطين ومحيطها خلال الساعة الأخيرة",
                    fontSize = 14.sp, fontWeight = FontWeight.Bold,
                )
                Text(
                    (if (near.isEmpty()) "" else if (recent > 0) "منها $recent في آخر 15 دقيقة · " else "لا برق في آخر 15 دقيقة · ") +
                        "آخر رصد ${HEBRON_CLOCK.format(lt.at)} · اللون عمر الومضة",
                    fontSize = 12.sp, color = Pw.Muted,
                )
            }
        }
    }
}

@Composable
private fun QuakePanel(days: Int, quakes: List<Quake>, selected: Quake?, onDays: (Int) -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Pw.Card).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        PillRow(listOf(1, 7, 30), days, { mapOf(1 to "24 ساعة", 7 to "أسبوع", 30 to "شهر")[it]!! }, onDays)
        val q = selected ?: quakes.maxByOrNull { it.time }
        if (q == null) {
            Text("لا توجد هزات مسجّلة في هذه الفترة", color = Pw.Muted, fontSize = 13.sp)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                val strong = q.mag >= 3
                Box(
                    Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(if (strong) Color(0xFFD9452B) else Color(0xFFFFE3B0)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(String.format(Locale.US, "%.1f", q.mag), fontWeight = FontWeight.Bold, color = if (strong) Color.White else Color(0xFF5C3800))
                }
                Column(Modifier.weight(1f)) {
                    Text(q.placeAr, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    val t = q.time.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d/M HH:mm", Locale.US))
                    Text("$t · عمق ${q.depthKm.roundToInt()} كم · ${quakes.size} هزة في الفترة${if (q.felt) " · شُعر بها" else ""}", fontSize = 12.sp, color = Pw.Muted)
                }
            }
        }
    }
}

/** One wind streak, in map units. */
private class Streak(var x: Float = 0f, var y: Float = 0f, var age: Float = 0f, var life: Float = 1f)

/**
 * The wind (now) at a point, interpolated on the 0.25° grid: (east, south, speed km/h).
 * The direction is where the wind comes from, so it blows the opposite way.
 */
private fun windAt(grid: GridData, lat: Double, lon: Double): Triple<Float, Float, Float>? {
    if (grid.wind.isEmpty()) return null
    val lat0 = grid.lats.min(); val lon0 = grid.lons.min()
    val nLon = grid.lons.distinct().size
    val nLat = grid.lats.size / nLon
    val fy = ((lat - lat0) / 0.25).coerceIn(0.0, nLat - 1.0001)
    val fx = ((lon - lon0) / 0.25).coerceIn(0.0, nLon - 1.0001)
    val i = fy.toInt(); val j = fx.toInt()
    val ty = fy - i; val tx = fx - j
    val f = grid.nowIndex
    var u = 0.0; var v = 0.0; var sp = 0.0
    for ((di, dj, w) in listOf(Triple(0, 0, (1 - ty) * (1 - tx)), Triple(0, 1, (1 - ty) * tx), Triple(1, 0, ty * (1 - tx)), Triple(1, 1, ty * tx))) {
        val k = (i + di) * nLon + (j + dj)
        val speed = grid.wind.getOrNull(k)?.getOrNull(f) ?: continue
        val dir = grid.windDir.getOrNull(k)?.getOrNull(f) ?: continue
        if (speed.isNaN() || dir.isNaN()) continue
        val rad = Math.toRadians(dir)
        u += -sin(rad) * speed * w; v += cos(rad) * speed * w; sp += speed * w
    }
    return Triple(u.toFloat(), v.toFloat(), sp.toFloat())
}

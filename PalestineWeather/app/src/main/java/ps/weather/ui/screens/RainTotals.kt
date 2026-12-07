package ps.weather.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.WeatherMapsRepository
import ps.weather.data.WeatherMapsRepository.RainTotalModel
import ps.weather.data.WeatherMapsRepository.RainTotals
import ps.weather.ui.Text
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.map.PalestineShape
import ps.weather.ui.theme.Pw
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.roundToInt

// Each IMS model's rain added up over a period, drawn by us on the outline of Palestine (as on the site).

private val K = cos(Math.toRadians(31.5))
private fun mx(lon: Double) = ((lon - 34.1) * 92 * K).toFloat()
private fun my(lat: Double) = ((33.4 - lat) * 92).toFloat()

/** Totals' colours, each from its millimetres up. */
private val TOTAL_STEPS = listOf(
    1 to 0xFF02E8E6, 3 to 0xFF029CF0, 5 to 0xFF0302F1, 10 to 0xFF03F802, 15 to 0xFF01C602, 20 to 0xFF038D03,
    30 to 0xFFFAF602, 40 to 0xFFE5BC01, 50 to 0xFFF99303, 75 to 0xFFF90603, 100 to 0xFFCA0107, 150 to 0xFFB000B0,
)
private fun stepColor(v: Float): Int? = TOTAL_STEPS.lastOrNull { v >= it.first }?.second?.toInt()

val TOTAL_MODEL_NAMES = listOf("icon" to "ICON", "cosmo" to "COSMO", "ifs" to "ECMWF")
private fun modelName(id: String) = TOTAL_MODEL_NAMES.firstOrNull { it.first == id }?.second ?: id.uppercase()
private val PERIODS = listOf("today" to "اليوم", "24" to "24 ساعة", "48" to "48 ساعة", "all" to "كل المدة")
private val ON_MAP = setOf("jenin", "tulkarm", "nablus", "ramallah", "jericho", "jerusalem", "hebron", "gaza")

/** The grid twice as fine (each point the mean of its neighbours), coloured; clear where under 1 mm. */
private fun totalBitmap(grid: List<Double>, values: FloatArray): ImageBitmap {
    val step = grid[4]
    val cols = ((grid[2] - grid[0]) / step).roundToInt() + 1
    val rows = ((grid[3] - grid[1]) / step).roundToInt() + 1
    val f = 2
    val w2 = (cols - 1) * f + 1
    val h2 = (rows - 1) * f + 1
    fun at(r: Int, c: Int) = values.getOrElse(minOf(rows - 1, r) * cols + minOf(cols - 1, c)) { 0f }
    val px = IntArray(w2 * h2)
    for (rr in 0 until h2) {
        val r = rr.toFloat() / f; val r0 = floor(r).toInt(); val fr = r - r0
        for (cc in 0 until w2) {
            val c = cc.toFloat() / f; val c0 = floor(c).toInt(); val fc = c - c0
            val v = at(r0, c0) * (1 - fr) * (1 - fc) + at(r0, c0 + 1) * (1 - fr) * fc + at(r0 + 1, c0) * fr * (1 - fc) + at(r0 + 1, c0 + 1) * fr * fc
            stepColor(v)?.let { px[rr * w2 + cc] = it }
        }
    }
    return android.graphics.Bitmap.createBitmap(px, w2, h2, android.graphics.Bitmap.Config.ARGB_8888).asImageBitmap()
}

/** One model's totals on Palestine, with the cities' totals written on it when [labels] are given. */
@Composable
private fun TotalMap(grid: List<Double>, m: RainTotalModel, labels: List<Pair<WeatherMapsRepository.RainTotalCity, Double>>, modifier: Modifier = Modifier) {
    val outer = remember { PathParser().parsePathString(PalestineShape.OUTER).toPath() }
    val regions = remember { PalestineShape.REGION_LINES.map { PathParser().parsePathString(it).toPath() } }
    val lakes = remember { PalestineShape.LAKES.map { PathParser().parsePathString(it).toPath() } }
    val neighbours = remember { PalestineShape.NEIGHBOURS.map { PathParser().parsePathString(it).toPath() } }
    val bmp = remember(m) { totalBitmap(grid, m.fine) }
    val measurer = rememberTextMeasurer()
    val ink = Color(0xFF12241B)
    val bx = mx(grid[0]); val by = my(grid[3])
    val bw = mx(grid[2]) - bx; val bh = my(grid[1]) - by
    Box(modifier.fillMaxWidth().aspectRatio(bw / bh).clip(RoundedCornerShape(12.dp)).background(Color(0xFFDCE8F2))) {
        Canvas(Modifier.matchParentSize()) {
            val s = size.width / bw
            withTransform({ translate(-bx * s, -by * s); scale(s, s, Offset.Zero) }) {
                neighbours.forEach {
                    drawPath(it, Color(0xFFEEF1EC))
                    drawPath(it, Color(0xFF9AA8A0), style = Stroke(0.4f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(1.5f, 1f))))
                }
                drawPath(outer, Color.White)
                val half = (grid[4] / 4)
                val x0 = mx(grid[0] - half); val y0 = my(grid[3] + half)
                val x1 = mx(grid[2] + half); val y1 = my(grid[1] - half)
                clipPath(outer) {
                    withTransform({ translate(x0, y0); scale((x1 - x0) / bmp.width, (y1 - y0) / bmp.height, Offset.Zero) }) {
                        drawImage(bmp, IntOffset.Zero, IntSize(bmp.width, bmp.height), IntOffset.Zero, IntSize(bmp.width, bmp.height), filterQuality = FilterQuality.None)
                    }
                }
                lakes.forEach { drawPath(it, Color(0xFF9CC3DA)) }
                drawPath(outer, Color(0xFF2B3A33), style = Stroke(0.5f, join = StrokeJoin.Round))
                regions.forEach { drawPath(it, Color(0xFF2B3A33), style = Stroke(0.35f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(1.2f, 0.9f)))) }
                labels.forEach { (c, mm) ->
                    val p = Offset(mx(c.lon), my(c.lat))
                    drawCircle(ink, 0.9f, p)
                    val text = "${ps.weather.i18n.tr(c.name)} ${mm.roundToInt()}"
                    val style = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    val halo = measurer.measure(text, style.copy(color = Color.White, drawStyle = Stroke(3.5f, join = StrokeJoin.Round)))
                    val body = measurer.measure(text, style.copy(color = ink))
                    val w = body.size.width / s; val h = body.size.height / s
                    val at = Offset(p.x - w / 2, p.y - 1.2f - h)
                    withTransform({ scale(1f / s, 1f / s, at) }) {
                        drawText(halo, topLeft = at)
                        drawText(body, topLeft = at)
                    }
                }
            }
        }
    }
}

@Composable
private fun TotalsLegend() {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TOTAL_STEPS.forEach { (from, c) ->
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.fillMaxWidth().height(10.dp).background(Color(c)))
                    androidx.compose.material3.Text("$from", fontSize = 9.sp, color = Pw.Muted, maxLines = 1)
                }
            }
            Text("ملم", fontSize = 10.sp, color = Pw.Muted, modifier = Modifier.padding(start = 4.dp))
        }
    }
}

/** The chosen model's total over [period], with period chips. Sits inside the rain map card. */
@Composable
fun RainTotalSection(model: String, period: String, whenText: (String?) -> String, onPeriod: (String) -> Unit) {
    val (load, retry) = rememberLoad("ims_rain_total", period) { WeatherMapsRepository.rainTotals(period) }
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        PERIODS.forEach { (v, t) -> PillButton(t, v == period) { onPeriod(v) } }
    }
    LoadBox(load, retry) { d: RainTotals ->
        val m = d.models.firstOrNull { it.model == model } ?: d.models.firstOrNull()
        if (m == null) { Text("تعذّر حساب المجموع الآن. حاول بعد قليل.", color = Pw.Muted); return@LoadBox }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("مجموع المطر المتوقع · ${modelName(m.model)}", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            Text(if (m.from != null) "من ${whenText(m.from)} حتى ${whenText(m.to)}" else "لا توقعات في هذه الفترة", fontSize = 12.sp, color = Pw.Muted)
        }
        TotalMap(d.grid, m, d.cities.filter { it.id in ON_MAP }.mapNotNull { c -> c.mm[m.model]?.let { c to it } })
        TotalsLegend()
        Text(
            "مجموع خرائط المطر كل 6 ساعات لنموذج ${modelName(m.model)} (تشغيل ${whenText(m.run)})، محسوباً من خرائط الأرصاد (IMS). الخرائط تغطي من شمال النقب شمالاً.",
            fontSize = 12.sp, color = Pw.Muted,
        )
    }
}

/** The three models over all they forecast: three small maps and the cities' totals, the highest marked. */
@Composable
fun RainTotalsCompare(whenText: (String?) -> String) {
    val (load, retry) = rememberLoad("ims_rain_total", "all") { WeatherMapsRepository.rainTotals("all") }
    Text("مقارنة النماذج · المجموع حتى نهاية كل نموذج", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
    LoadBox(load, retry) { d: RainTotals ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            d.models.forEach { m ->
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    TotalMap(d.grid, m, emptyList())
                    Text(modelName(m.model), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Text(m.to?.let { "حتى ${whenText(it)}" } ?: "—", fontSize = 10.sp, color = Pw.Muted, textAlign = TextAlign.Center)
                }
            }
        }
        TotalsLegend()
        Column {
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                Text("المدينة (ملم)", Modifier.weight(1.4f), fontSize = 12.sp, color = Pw.Muted)
                d.models.forEach { Text(modelName(it.model), Modifier.weight(1f), fontSize = 12.sp, color = Pw.Muted, textAlign = TextAlign.Center) }
            }
            d.cities.forEach { c ->
                val v = d.models.map { c.mm[it.model]?.roundToInt() }
                val top = v.filterNotNull().maxOrNull() ?: 0
                Box(Modifier.fillMaxWidth().height(1.dp).background(Pw.Muted.copy(alpha = 0.2f)))
                Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(c.name, Modifier.weight(1.4f), fontSize = 14.sp)
                    v.forEach { x ->
                        val hi = x != null && x == top && top > 0
                        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                            androidx.compose.material3.Text(
                                x?.toString() ?: "—", fontSize = 14.sp,
                                fontWeight = if (hi) FontWeight.Bold else FontWeight.Normal,
                                color = if (hi) Color(0xFF12241B) else Pw.Ink,
                                modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(if (hi) Pw.Sun else Color.Transparent).padding(horizontal = 8.dp, vertical = 1.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
